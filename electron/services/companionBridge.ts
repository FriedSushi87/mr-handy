import { app } from 'electron';
import { ChildProcessWithoutNullStreams, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { WebSocket, WebSocketServer } from 'ws';
import { ActivityLogStore } from './activityLog';
import { atomicWriteFileAsync } from './atomicStore';
import { BackgroundAgentKind, BackgroundAgentManager } from './backgroundAgents';
import { askGeminiTieredChat, searchLiveWeb } from './mediaAndSearch';
import { MemoryStore } from './memoryStore';
import { synthesizeNeuralTts } from './neuralTts';
import { transcribeOfflinePcm16k } from './offlineSpeech';
import { QuickActionKind, runQuickSystemAction, tryInstantFastPath } from './quickActions';
import {
  queryExternalMainAgent,
  queryLocalLmStudio,
  selectExternalModelForPrompt,
  selectLocalModelForPrompt,
} from './router';
import { SettingsStore } from './settingsStore';
import {
  CompanionChatRequest,
  CompanionChatResponse,
  CompanionSyncPayload,
  CompanionWsEnvelope,
  PairedDeviceRecord,
  PublicPairedDevice,
  SharedChatMessage,
  SharedEcosystemConfig,
  SharedFileTransferItem,
} from './sharedProtocol';
import { TimerManager } from './timerManager';
import { uiaWorker } from './uiaEngine';
import { WarRoomCardKind, WarRoomManager } from './warRoomManager';

const MAX_BODY_BYTES = 26 * 1024 * 1024; // 26 MB (supports ~18 MB file transfers + voice/images)
const PAIRING_TTL_MS = 10 * 60 * 1000;
const MAX_PAIR_ATTEMPTS = 5;
const BLOCKED_UPLOAD_EXTS = new Set([
  '.exe', '.bat', '.cmd', '.ps1', '.vbs', '.vbe', '.js', '.jse', '.wsf', '.wsh',
  '.scr', '.msi', '.msp', '.lnk', '.com', '.pif', '.jar', '.hta', '.dll', '.reg',
]);
const ALLOWED_REMOTE_PC_ACTIONS = new Set<QuickActionKind>([
  'current_time',
  'now_playing',
  'play_music',
  'volume_up',
  'volume_down',
  'volume_mute',
  'volume_mute_on',
  'volume_mute_off',
  'set_volume',
  'mute_app',
  'unmute_app',
  'set_app_volume',
  'windows_notifications',
  'close_app',
  'set_brightness',
  'toggle_dark_mode',
  'media_play_pause',
  'media_next',
  'media_prev',
  'launch_app',
  'open_url',
  'system_vitals',
  'show_desktop',
  'minimize_window',
  'maximize_window',
  'lock_pc',
]);

interface PersistedBridgeState {
  enabled: boolean;
  port: number;
  shareApiKeysWithPaired: boolean;
  cloudflareTunnelToken?: string;
  cloudflareTunnelHostname?: string;
  devices: PairedDeviceRecord[];
}

// eslint-disable-next-line @typescript-eslint/no-var-requires
const QRCode = require('qrcode') as {
  toDataURL: (text: string, opts?: Record<string, unknown>) => Promise<string>;
};

function sha256Hex(raw: string): string {
  return crypto.createHash('sha256').update(raw, 'utf8').digest('hex');
}

function timingSafeHexEqual(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
  } catch {
    return false;
  }
}

function isTailscaleIp(ip: string): boolean {
  const parts = ip.split('.').map((n) => Number(n));
  return parts.length === 4 && parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127;
}

function getLocalNetworkIps(): { lanIps: string[]; tailscaleIps: string[] } {
  const lanIps: string[] = [];
  const tailscaleIps: string[] = [];
  const nets = os.networkInterfaces();
  for (const list of Object.values(nets)) {
    if (!list) continue;
    for (const iface of list) {
      if (iface.family === 'IPv4' && !iface.internal && !iface.address.startsWith('169.254.')) {
        if (isTailscaleIp(iface.address)) tailscaleIps.push(iface.address);
        else lanIps.push(iface.address);
      }
    }
  }
  return {
    lanIps: Array.from(new Set(lanIps)),
    tailscaleIps: Array.from(new Set(tailscaleIps)),
  };
}

function getLocalLanIps(): string[] {
  return getLocalNetworkIps().lanIps;
}

function sanitizeFilename(raw: string): string {
  const base = path.basename(String(raw || 'file.bin')).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim();
  return (base || 'file.bin').slice(0, 140);
}

function readJsonBody(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    const timer = setTimeout(() => {
      reject(new Error('Request body timed out'));
    }, 15_000);

    req.on('data', (chunk: Buffer) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        clearTimeout(timer);
        reject(new Error('PAYLOAD_TOO_LARGE'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      clearTimeout(timer);
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) return resolve({});
      try {
        const parsed = JSON.parse(raw);
        resolve(parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {});
      } catch {
        reject(new Error('Invalid JSON body'));
      }
    });
    req.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

function sendJson(res: http.ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(payload);
}

/**
 * Authenticated Bidirectional Companion Bridge (HTTP + WebSocket) for Mr. Handy.
 * Enables Android (and future mobile/web companions) to:
 * - Pair securely via single-use 6-digit codes -> per-device SHA-256-hashed Bearer tokens
 * - Sync Persistent Memory, User Profile, Voice Routines, Active Timers, & Shared Non-Secret Config
 * - Route prompts to Windows Local LM Studio (Qwen4/Qwen3 $0) or External/Gemini models
 * - Use Windows Voice Bridge (faster-whisper STT + Edge/Piper British Neural TTS)
 * - Execute safe Windows Quick Actions / Workshop pins / Background Agents
 * - Optionally expose an ephemeral zero-UAC HTTPS/WSS tunnel (user-space cloudflared) for remote testing
 */
export class CompanionBridgeServer extends EventEmitter {
  private filePath: string;
  private state: PersistedBridgeState = {
    enabled: false,
    port: 17892,
    shareApiKeysWithPaired: true,
    devices: [],
  };

  private httpServer: http.Server | null = null;
  private wss: WebSocketServer | null = null;
  private liveSockets = new Map<string, Set<WebSocket>>(); // deviceId -> sockets
  private pendingRpc = new Map<string, { resolve: (v: unknown) => void; reject: (e: Error) => void; timer: NodeJS.Timeout }>();

  private activePairingCode = '';
  private pairingExpiresAt = 0;
  private pairingFailedAttempts = 0;
  private activeQrPayload = '';
  private activeQrDataUrl = '';

  private tunnelProc: ChildProcessWithoutNullStreams | null = null;
  private tunnelUrl = '';
  private tunnelError = '';
  private transferItems: SharedFileTransferItem[] = [];
  private transfersPath: string;
  private inboxDir: string;
  private outboxDir: string;

  constructor(
    private settingsStore: SettingsStore,
    private memoryStore: MemoryStore,
    private timerManager: TimerManager,
    private agentManager: BackgroundAgentManager,
    private warRoom: WarRoomManager,
    private activityLog: ActivityLogStore
  ) {
    super();
    const dir = app.getPath('userData');
    fs.mkdirSync(dir, { recursive: true });
    this.filePath = path.join(dir, 'companion-bridge.json');
    this.transfersPath = path.join(dir, 'companion-transfers.json');
    const dlRoot = path.join(os.homedir(), 'Downloads');
    this.inboxDir = path.join(dlRoot, 'MrHandy-Inbox');
    this.outboxDir = path.join(dlRoot, 'MrHandy-Outbox');
    this.load();
    this.loadTransfers();

    // Forward live Mr. Handy state changes to all connected companion devices over WebSocket
    this.memoryStore.on('updated', () => {
      this.broadcastWs('event:memory-updated', {
        profile: this.memoryStore.getProfile(),
        memories: this.memoryStore.list(),
      });
    });
    this.timerManager.on('updated', (timers) => {
      this.broadcastWs('event:timers-updated', { timers });
    });
    this.agentManager.on('updated', (agents) => {
      this.broadcastWs('event:agents-updated', { agents });
    });

    if (this.state.enabled) {
      void this.start();
    }
  }

  private load(): void {
    try {
      if (fs.existsSync(this.filePath)) {
        const parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf8')) as Partial<PersistedBridgeState>;
        this.state = {
          enabled: Boolean(parsed.enabled),
          port: Number(parsed.port) >= 1024 && Number(parsed.port) <= 65535 ? Number(parsed.port) : 17892,
          shareApiKeysWithPaired: parsed.shareApiKeysWithPaired !== false,
          cloudflareTunnelToken: typeof parsed.cloudflareTunnelToken === 'string' ? parsed.cloudflareTunnelToken.trim() : '',
          cloudflareTunnelHostname: typeof parsed.cloudflareTunnelHostname === 'string' ? parsed.cloudflareTunnelHostname.trim() : '',
          devices: Array.isArray(parsed.devices) ? parsed.devices.slice(0, 20) : [],
        };
      }
    } catch {
      this.state = { enabled: false, port: 17892, shareApiKeysWithPaired: true, devices: [] };
    }
  }

  private save(): void {
    void atomicWriteFileAsync(this.filePath, JSON.stringify(this.state, null, 2));
  }

  private loadTransfers(): void {
    try {
      if (!fs.existsSync(this.transfersPath)) return;
      const parsed = JSON.parse(fs.readFileSync(this.transfersPath, 'utf8'));
      if (!Array.isArray(parsed)) return;
      this.transferItems = parsed
        .filter((f) => f && typeof f.id === 'string' && typeof f.filename === 'string' && (!f.localPath || fs.existsSync(String(f.localPath))))
        .slice(0, 30);
    } catch {
      this.transferItems = [];
    }
  }

  private saveTransfers(): void {
    void atomicWriteFileAsync(this.transfersPath, JSON.stringify(this.transferItems.slice(0, 30), null, 2));
  }

  getStatus() {
    const running = Boolean(this.httpServer && this.httpServer.listening);
    const port = this.state.port;
    const { lanIps, tailscaleIps } = getLocalNetworkIps();
    const now = Date.now();
    if (this.activePairingCode && now > this.pairingExpiresAt) {
      this.activePairingCode = '';
      this.pairingExpiresAt = 0;
      this.activeQrPayload = '';
      this.activeQrDataUrl = '';
    }

    const devices: PublicPairedDevice[] = this.state.devices.map((d) => ({
      id: d.id,
      name: d.name,
      platform: d.platform,
      createdAt: d.createdAt,
      lastSeenAt: d.lastSeenAt,
      online: (this.liveSockets.get(d.id)?.size || 0) > 0,
      permissions: { ...d.permissions },
    }));

    return {
      enabled: this.state.enabled,
      running,
      port,
      shareApiKeysWithPaired: this.state.shareApiKeysWithPaired,
      hasCloudflareToken: Boolean(this.state.cloudflareTunnelToken),
      cloudflareTunnelHostname: this.state.cloudflareTunnelHostname || '',
      lanUrls: lanIps.map((ip) => `http://${ip}:${port}`),
      tailscaleUrls: tailscaleIps.map((ip) => `http://${ip}:${port}`),
      localUrl: `http://127.0.0.1:${port}`,
      activePairingCode: this.activePairingCode || undefined,
      pairingExpiresAt: this.pairingExpiresAt || undefined,
      qrPayload: this.activeQrPayload || undefined,
      qrDataUrl: this.activeQrDataUrl || undefined,
      devices,
      transferCount: this.transferItems.length,
      tunnelRunning: Boolean(this.tunnelProc && !this.tunnelProc.killed),
      tunnelUrl: this.tunnelUrl || undefined,
      tunnelError: this.tunnelError || undefined,
    };
  }

  setNamedTunnelConfig(token: string, hostname: string): ReturnType<CompanionBridgeServer['getStatus']> {
    this.state.cloudflareTunnelToken = String(token || '').trim();
    const cleanHost = String(hostname || '').trim().replace(/\/+$/, '');
    this.state.cloudflareTunnelHostname = cleanHost && !/^https?:\/\//i.test(cleanHost) ? `https://${cleanHost}` : cleanHost;
    this.save();
    const st = this.getStatus();
    this.emit('updated', st);
    return st;
  }

  notifyLocalChatUpdated(): void {
    const history = this.buildSharedChatHistory();
    this.broadcastWs('event:chat-updated', { chatHistory: history });
  }

  queueFileForPhone(sourcePath: string): { ok: boolean; item?: SharedFileTransferItem; error?: string } {
    try {
      const cleanPath = String(sourcePath || '').trim();
      if (!cleanPath || !fs.existsSync(cleanPath)) return { ok: false, error: 'File not found.' };
      const stat = fs.statSync(cleanPath);
      if (!stat.isFile()) return { ok: false, error: 'Only single files can be transferred.' };
      if (stat.size > 20 * 1024 * 1024) return { ok: false, error: 'File exceeds 20 MB bridge transfer limit.' };

      fs.mkdirSync(this.outboxDir, { recursive: true });
      const id = `file-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const safeName = sanitizeFilename(cleanPath);
      const destPath = path.join(this.outboxDir, `${id}-${safeName}`);
      fs.copyFileSync(cleanPath, destPath);

      const ext = path.extname(safeName).toLowerCase();
      const mimeMap: Record<string, string> = {
        '.png': 'image/png',
        '.jpg': 'image/jpeg',
        '.jpeg': 'image/jpeg',
        '.webp': 'image/webp',
        '.pdf': 'application/pdf',
        '.txt': 'text/plain',
        '.md': 'text/markdown',
        '.json': 'application/json',
        '.zip': 'application/zip',
        '.apk': 'application/vnd.android.package-archive',
        '.mp3': 'audio/mpeg',
        '.mp4': 'video/mp4',
      };
      const item: SharedFileTransferItem = {
        id,
        filename: safeName,
        mimeType: mimeMap[ext] || 'application/octet-stream',
        sizeBytes: stat.size,
        direction: 'pc_to_phone',
        createdAt: Date.now(),
        localPath: destPath,
      };
      this.transferItems.unshift(item);
      this.transferItems = this.transferItems.slice(0, 30);
      this.saveTransfers();
      this.activityLog.record({
        level: 'info',
        category: 'action',
        source: 'File Bridge',
        summary: `Queued "${safeName}" (${Math.round(stat.size / 1024)} KB) for paired Android device`,
      });
      this.broadcastWs('event:file-received', {
        id: item.id,
        filename: item.filename,
        mimeType: item.mimeType,
        sizeBytes: item.sizeBytes,
        direction: item.direction,
        createdAt: item.createdAt,
      });
      this.emit('updated', this.getStatus());
      return { ok: true, item };
    } catch (err) {
      return { ok: false, error: String((err as Error)?.message || err) };
    }
  }

  listTransfers(): SharedFileTransferItem[] {
    return this.transferItems.map(({ localPath: _omit, ...pub }) => pub);
  }

  setShareApiKeys(enable: boolean): ReturnType<CompanionBridgeServer['getStatus']> {
    this.state.shareApiKeysWithPaired = Boolean(enable);
    this.save();
    const st = this.getStatus();
    this.emit('updated', st);
    return st;
  }

  private async refreshPairingQr(): Promise<void> {
    if (!this.activePairingCode || Date.now() > this.pairingExpiresAt) {
      this.activeQrPayload = '';
      this.activeQrDataUrl = '';
      return;
    }
    const { lanIps, tailscaleIps } = getLocalNetworkIps();
    const lanUrl = lanIps[0] ? `http://${lanIps[0]}:${this.state.port}` : '';
    const tsUrl = tailscaleIps[0] ? `http://${tailscaleIps[0]}:${this.state.port}` : '';
    const remoteBest = this.tunnelUrl || this.state.cloudflareTunnelHostname || tsUrl;
    const primaryUrl = remoteBest || lanUrl || `http://127.0.0.1:${this.state.port}`;
    const params = new URLSearchParams({ url: primaryUrl, code: this.activePairingCode });
    if (lanUrl && lanUrl !== primaryUrl) params.set('lan', lanUrl);
    if (remoteBest) params.set('remote', remoteBest);
    this.activeQrPayload = `mrhandy://pair?${params.toString()}`;
    try {
      this.activeQrDataUrl = await QRCode.toDataURL(this.activeQrPayload, {
        width: 220,
        margin: 1,
        color: { dark: '#0B1120', light: '#FFFFFF' },
      });
    } catch {
      this.activeQrDataUrl = '';
    }
  }

  async setEnabled(enable: boolean): Promise<ReturnType<CompanionBridgeServer['getStatus']>> {
    this.state.enabled = Boolean(enable);
    this.save();
    if (this.state.enabled) {
      await this.start();
    } else {
      this.stopQuickTunnel();
      this.stop();
    }
    const st = this.getStatus();
    this.emit('updated', st);
    return st;
  }

  async generatePairingCode(): Promise<{
    code: string;
    expiresAt: number;
    urls: string[];
    qrPayload?: string;
    qrDataUrl?: string;
  }> {
    const code = String(crypto.randomInt(100000, 1000000));
    this.activePairingCode = code;
    this.pairingExpiresAt = Date.now() + PAIRING_TTL_MS;
    this.pairingFailedAttempts = 0;
    await this.refreshPairingQr();
    const st = this.getStatus();
    this.emit('updated', st);
    return {
      code,
      expiresAt: this.pairingExpiresAt,
      urls: [st.tunnelUrl, ...st.lanUrls, st.localUrl].filter(Boolean) as string[],
      qrPayload: st.qrPayload,
      qrDataUrl: st.qrDataUrl,
    };
  }

  revokeDevice(deviceId: string): boolean {
    const before = this.state.devices.length;
    this.state.devices = this.state.devices.filter((d) => d.id !== deviceId);
    const sockets = this.liveSockets.get(deviceId);
    if (sockets) {
      for (const ws of sockets) {
        try {
          ws.close(4003, 'Device revoked');
        } catch {
          // ignore
        }
      }
      this.liveSockets.delete(deviceId);
    }
    if (this.state.devices.length !== before) {
      this.save();
      this.activityLog.record({
        level: 'info',
        category: 'system',
        source: 'Companion Bridge',
        summary: `Revoked paired device ${deviceId}`,
      });
      this.emit('updated', this.getStatus());
      return true;
    }
    return false;
  }

  async start(): Promise<void> {
    if (this.httpServer && this.httpServer.listening) return;

    await new Promise<void>((resolve, reject) => {
      const server = http.createServer((req, res) => {
        void this.handleHttpRequest(req, res);
      });

      const wss = new WebSocketServer({ noServer: true });
      server.on('upgrade', (req, socket, head) => {
        const url = new URL(req.url || '/', `http://127.0.0.1:${this.state.port}`);
        if (url.pathname !== '/ws') {
          socket.destroy();
          return;
        }
        const rawAuth = req.headers.authorization || '';
        const headerToken = rawAuth.startsWith('Bearer ') ? rawAuth.slice(7).trim() : '';
        const queryToken = url.searchParams.get('token') || '';
        const device = this.authenticateToken(headerToken || queryToken);
        if (!device) {
          socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
          socket.destroy();
          return;
        }
        wss.handleUpgrade(req, socket, head, (ws) => {
          this.handleWsConnection(ws, device);
        });
      });

      server.on('error', (err) => {
        this.activityLog.record({
          level: 'error',
          category: 'error',
          source: 'Companion Bridge',
          summary: `Failed to listen on port ${this.state.port}: ${err.message}`,
        });
        reject(err);
      });

      server.listen(this.state.port, '0.0.0.0', () => {
        this.httpServer = server;
        this.wss = wss;
        this.activityLog.record({
          level: 'info',
          category: 'system',
          source: 'Companion Bridge',
          summary: `Companion Bridge listening on port ${this.state.port}`,
        });
        this.emit('updated', this.getStatus());
        resolve();
      });
    }).catch(() => {
      // keep app alive even if port busy
    });
  }

  stop(): void {
    for (const [, p] of this.pendingRpc) {
      clearTimeout(p.timer);
      p.reject(new Error('Companion Bridge stopped'));
    }
    this.pendingRpc.clear();

    for (const set of this.liveSockets.values()) {
      for (const ws of set) {
        try {
          ws.close(1001, 'Server shutting down');
        } catch {
          // ignore
        }
      }
    }
    this.liveSockets.clear();

    if (this.wss) {
      try {
        this.wss.close();
      } catch {
        // ignore
      }
      this.wss = null;
    }
    if (this.httpServer) {
      try {
        this.httpServer.close();
      } catch {
        // ignore
      }
      this.httpServer = null;
    }
    this.emit('updated', this.getStatus());
  }

  shutdown(): void {
    this.stopQuickTunnel();
    this.stop();
  }

  // ==================== ZERO-UAC USER-SPACE REMOTE TUNNEL (CLOUDFLARED) ====================
  private getCloudflaredBinPath(): string {
    return path.join(app.getPath('userData'), 'bin', process.platform === 'win32' ? 'cloudflared.exe' : 'cloudflared');
  }

  async startQuickTunnel(): Promise<{ ok: boolean; url?: string; error?: string }> {
    if (!this.httpServer || !this.httpServer.listening) {
      await this.setEnabled(true);
    }
    if (this.tunnelProc && !this.tunnelProc.killed && this.tunnelUrl) {
      return { ok: true, url: this.tunnelUrl };
    }
    this.stopQuickTunnel();
    this.tunnelError = '';

    const binPath = this.getCloudflaredBinPath();
    if (!fs.existsSync(binPath)) {
      try {
        fs.mkdirSync(path.dirname(binPath), { recursive: true });
        const isWin = process.platform === 'win32';
        const dlUrl = isWin
          ? 'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe'
          : 'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64';
        const res = await fetch(dlUrl, { redirect: 'follow', signal: AbortSignal.timeout(60_000) });
        if (!res.ok) throw new Error(`Download failed (HTTP ${res.status})`);
        const arr = Buffer.from(await res.arrayBuffer());
        const validMagic = isWin
          ? arr[0] === 0x4d && arr[1] === 0x5a // PE MZ
          : arr[0] === 0x7f && arr[1] === 0x45 && arr[2] === 0x4c && arr[3] === 0x46; // ELF
        if (arr.length < 5_000_000 || !validMagic) {
          throw new Error('Downloaded cloudflared binary failed verification.');
        }
        const tmp = `${binPath}.tmp`;
        fs.writeFileSync(tmp, arr);
        fs.renameSync(tmp, binPath);
        if (!isWin) {
          fs.chmodSync(binPath, 0o755);
        }
      } catch (err) {
        this.tunnelError = String((err as Error)?.message || err);
        this.emit('updated', this.getStatus());
        return { ok: false, error: this.tunnelError };
      }
    }

    return new Promise((resolve) => {
      let settled = false;
      const done = (result: { ok: boolean; url?: string; error?: string }) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        this.emit('updated', this.getStatus());
        resolve(result);
      };

      const timeout = setTimeout(() => {
        this.tunnelError = 'Timed out waiting for temporary tunnel URL.';
        this.stopQuickTunnel();
        done({ ok: false, error: this.tunnelError });
      }, 25_000);

      const useNamed = Boolean(this.state.cloudflareTunnelToken && this.state.cloudflareTunnelHostname);
      const cfArgs = useNamed
        ? ['tunnel', 'run', '--token', this.state.cloudflareTunnelToken!, '--no-autoupdate']
        : ['tunnel', '--url', `http://127.0.0.1:${this.state.port}`, '--no-autoupdate'];

      const proc = spawn(binPath, cfArgs, { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
      this.tunnelProc = proc;

      if (useNamed && this.state.cloudflareTunnelHostname) {
        this.tunnelUrl = this.state.cloudflareTunnelHostname;
        void this.refreshPairingQr();
        setTimeout(() => done({ ok: true, url: this.tunnelUrl }), 2500);
      }

      const scanText = (text: string) => {
        const m = text.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/i);
        if (m && !this.tunnelUrl) {
          this.tunnelUrl = m[0];
          void this.refreshPairingQr();
          this.activityLog.record({
            level: 'info',
            category: 'system',
            source: 'Companion Tunnel',
            summary: `Temporary remote HTTPS tunnel active: ${this.tunnelUrl}`,
          });
          done({ ok: true, url: this.tunnelUrl });
        }
      };

      proc.stdout.on('data', (c: Buffer) => scanText(c.toString('utf8')));
      proc.stderr.on('data', (c: Buffer) => scanText(c.toString('utf8')));
      proc.on('error', (err) => {
        if (this.tunnelProc !== proc) return;
        this.tunnelError = String(err?.message || err);
        this.tunnelProc = null;
        this.tunnelUrl = '';
        done({ ok: false, error: this.tunnelError });
      });
      proc.on('exit', () => {
        if (this.tunnelProc !== proc) return;
        this.tunnelProc = null;
        this.tunnelUrl = '';
        this.emit('updated', this.getStatus());
      });
    });
  }

  stopQuickTunnel(): void {
    const p = this.tunnelProc;
    this.tunnelProc = null;
    this.tunnelUrl = '';
    if (p) {
      try {
        p.kill();
      } catch {
        // ignore
      }
      if (process.platform === 'win32' && p.pid) {
        try {
          spawn('taskkill.exe', ['/PID', String(p.pid), '/T', '/F'], {
            windowsHide: true,
            stdio: 'ignore',
          }).unref();
        } catch {
          // ignore
        }
      }
    }
    this.emit('updated', this.getStatus());
  }

  // ==================== AUTH & SYNC HELPERS ====================
  private authenticateToken(token: string): PairedDeviceRecord | null {
    const clean = String(token || '').trim();
    if (!clean || clean.length < 16) return null;
    const hash = sha256Hex(clean);
    for (const dev of this.state.devices) {
      if (timingSafeHexEqual(dev.tokenHash, hash)) {
        dev.lastSeenAt = Date.now();
        return dev;
      }
    }
    return null;
  }

  private buildSharedConfig(): SharedEcosystemConfig {
    const s = this.settingsStore.getRaw();
    return {
      persona: s.customPersona,
      voiceBrevity: s.voiceBrevity,
      geminiVoice: s.geminiVoice,
      geminiAccent: s.geminiAccent,
      offlineVoiceName: s.offlineVoiceName,
      memoryAutoInject: s.memoryAutoInject,
      externalProvider: s.externalProvider,
      externalBaseUrl: s.externalBaseUrl,
      externalFastModel: s.externalFastModel,
      externalBalancedModel: s.externalBalancedModel || '',
      externalModel: s.externalModel,
      externalDesktopModel: s.externalDesktopModel || '',
      externalVisionModel: s.externalVisionModel || '',
      externalSearchModel: s.externalSearchModel || '',
      externalImageModel: s.externalImageModel || '',
      externalAutoRoute: s.externalAutoRoute,
      deepThinkerModel: s.deepThinkerModel,
      commandPacks: s.commandPacks,
      updatedAt: Date.now(),
    };
  }

  private buildSharedChatHistory(): SharedChatMessage[] {
    return this.settingsStore
      .loadHistory()
      .slice(-50)
      .map((entry, idx) => ({
        id: `pc-${entry.timestamp || 0}-${idx}`,
        role: entry.role,
        text: entry.text,
        source: entry.source,
        timestamp: typeof entry.timestamp === 'number' ? entry.timestamp : Date.now(),
      }));
  }

  private buildSyncPayload(): CompanionSyncPayload {
    const s = this.settingsStore.getRaw();
    const { lanIps, tailscaleIps } = getLocalNetworkIps();
    return {
      profile: this.memoryStore.getProfile(),
      profileTimestamps: this.memoryStore.getProfileTimestamps(),
      memories: this.memoryStore.list(),
      deletedIds: this.memoryStore.getDeletedIds(),
      routines: s.voiceRoutines || [],
      config: this.buildSharedConfig(),
      timers: this.timerManager.list(),
      chatHistory: this.buildSharedChatHistory(),
      pendingFiles: this.listTransfers().filter((f) => f.direction === 'pc_to_phone').slice(0, 15),
      lanUrls: lanIps.map((ip) => `http://${ip}:${this.state.port}`),
      tailscaleUrls: tailscaleIps.map((ip) => `http://${ip}:${this.state.port}`),
      tunnelUrl: this.tunnelUrl || this.state.cloudflareTunnelHostname || (tailscaleIps[0] ? `http://${tailscaleIps[0]}:${this.state.port}` : undefined),
      shareApiKeysEnabled: this.state.shareApiKeysWithPaired,
      serverVersion: app.getVersion(),
      syncedAt: Date.now(),
    };
  }

  private buildPropagatedKeys(): {
    geminiApiKey: string;
    externalApiKey: string;
    externalProvider: string;
    externalBaseUrl: string;
    externalFastModel: string;
    externalBalancedModel: string;
    externalModel: string;
    externalDesktopModel: string;
    externalVisionModel: string;
    externalSearchModel: string;
    externalImageModel: string;
  } {
    const s = this.settingsStore.getRaw();
    return {
      geminiApiKey: this.settingsStore.getGeminiApiKey() || '',
      externalApiKey: this.settingsStore.getExternalApiKey() || '',
      externalProvider: s.externalProvider || 'none',
      externalBaseUrl: s.externalBaseUrl || 'https://openrouter.ai/api/v1',
      externalFastModel: s.externalFastModel || 'openrouter/free',
      externalBalancedModel: s.externalBalancedModel || '',
      externalModel: s.externalModel || 'anthropic/claude-sonnet-4',
      externalDesktopModel: s.externalDesktopModel || '',
      externalVisionModel: s.externalVisionModel || '',
      externalSearchModel: s.externalSearchModel || '',
      externalImageModel: s.externalImageModel || '',
    };
  }

  // ==================== WEBSOCKET CHANNEL ====================
  private handleWsConnection(ws: WebSocket, device: PairedDeviceRecord): void {
    let set = this.liveSockets.get(device.id);
    if (!set) {
      set = new Set();
      this.liveSockets.set(device.id, set);
    }
    set.add(ws);
    this.emit('updated', this.getStatus());

    this.sendWs(ws, {
      type: 'hello',
      payload: { deviceId: device.id, sync: this.buildSyncPayload() },
      ts: Date.now(),
    });

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString('utf8')) as CompanionWsEnvelope;
        if (msg.type === 'ping') {
          this.sendWs(ws, { type: 'pong', ts: Date.now() });
        } else if (msg.type === 'rpc:tool-result' && msg.id) {
          const pending = this.pendingRpc.get(msg.id);
          if (pending) {
            clearTimeout(pending.timer);
            this.pendingRpc.delete(msg.id);
            pending.resolve(msg.payload);
          }
        }
      } catch {
        // ignore malformed frames
      }
    });

    ws.on('close', () => {
      const s = this.liveSockets.get(device.id);
      if (s) {
        s.delete(ws);
        if (!s.size) this.liveSockets.delete(device.id);
      }
      this.emit('updated', this.getStatus());
    });
  }

  private sendWs(ws: WebSocket, env: CompanionWsEnvelope): void {
    if (ws.readyState === WebSocket.OPEN) {
      try {
        ws.send(JSON.stringify(env));
      } catch {
        // ignore
      }
    }
  }

  private broadcastWs(type: CompanionWsEnvelope['type'], payload: unknown): void {
    const env: CompanionWsEnvelope = { type, payload, ts: Date.now() };
    for (const set of this.liveSockets.values()) {
      for (const ws of set) {
        this.sendWs(ws, env);
      }
    }
  }

  /**
   * Reverse RPC: Windows Mr. Handy invokes a tool directly on a connected native Android Companion app!
   */
  async invokeRemoteDeviceTool(
    deviceId: string,
    toolName: string,
    args: Record<string, unknown> = {},
    timeoutMs = 25_000
  ): Promise<unknown> {
    const sockets = this.liveSockets.get(deviceId);
    const ws = sockets ? Array.from(sockets).find((s) => s.readyState === WebSocket.OPEN) : undefined;
    if (!ws) throw new Error(`Companion device "${deviceId}" is not currently connected.`);

    const id = `rpc-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pendingRpc.delete(id);
        reject(new Error(`Remote Android tool "${toolName}" timed out.`));
      }, timeoutMs);
      this.pendingRpc.set(id, { resolve, reject, timer });
      this.sendWs(ws, {
        type: 'rpc:tool-call',
        id,
        payload: { name: toolName, args },
        ts: Date.now(),
      });
    });
  }

  // ==================== HTTP API ROUTER ====================
  private async handleHttpRequest(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const url = new URL(req.url || '/', `http://127.0.0.1:${this.state.port}`);
    const pathname = url.pathname;
    const method = (req.method || 'GET').toUpperCase();

    // Block cross-origin browser requests (CSRF defense); native mobile/CLI clients send no Origin
    if (req.headers.origin) {
      sendJson(res, 403, { ok: false, error: 'Cross-origin browser requests are not permitted.' });
      return;
    }

    if (method === 'GET' && pathname === '/api/v1/health') {
      sendJson(res, 200, {
        ok: true,
        app: 'mr-handy',
        version: app.getVersion(),
        bridge: 'companion-v1',
      });
      return;
    }

    // Pairing endpoint (exchanges single-use 6-digit code for per-device Bearer token)
    if (method === 'POST' && pathname === '/api/v1/pair') {
      try {
        const body = await readJsonBody(req);
        const submittedCode = String(body.code || '').replace(/\D/g, '');
        if (!this.activePairingCode || Date.now() > this.pairingExpiresAt) {
          sendJson(res, 401, { ok: false, error: 'No active pairing code. Generate a fresh 6-digit code on Windows.' });
          return;
        }
        const expectedBuf = Buffer.from(this.activePairingCode, 'utf8');
        const actualBuf = Buffer.from(submittedCode, 'utf8');
        if (expectedBuf.length !== actualBuf.length || !crypto.timingSafeEqual(expectedBuf, actualBuf)) {
          this.pairingFailedAttempts += 1;
          if (this.pairingFailedAttempts >= MAX_PAIR_ATTEMPTS) {
            this.activePairingCode = '';
            this.pairingExpiresAt = 0;
            this.activeQrPayload = '';
            this.activeQrDataUrl = '';
            this.emit('updated', this.getStatus());
            sendJson(res, 429, { ok: false, error: 'Too many failed pairing attempts — pairing code invalidated. Generate a fresh code on Windows.' });
            return;
          }
          sendJson(res, 401, { ok: false, error: `Invalid pairing code (${MAX_PAIR_ATTEMPTS - this.pairingFailedAttempts} attempts remaining).` });
          return;
        }

        // Single-use code: clear immediately upon successful pairing
        this.activePairingCode = '';
        this.pairingExpiresAt = 0;
        this.pairingFailedAttempts = 0;
        this.activeQrPayload = '';
        this.activeQrDataUrl = '';

        const rawToken = crypto.randomBytes(32).toString('hex');
        const platformRaw = String(body.platform || 'android').toLowerCase();
        const platform: PairedDeviceRecord['platform'] =
          platformRaw === 'ios' || platformRaw === 'web' || platformRaw === 'other' ? platformRaw : 'android';
        const device: PairedDeviceRecord = {
          id: `dev-${crypto.randomUUID().slice(0, 8)}`,
          name: String(body.deviceName || 'Android Phone').trim().slice(0, 50) || 'Android Phone',
          platform,
          tokenHash: sha256Hex(rawToken),
          createdAt: Date.now(),
          lastSeenAt: Date.now(),
          permissions: { sync: true, localLlm: true, voiceBridge: true, pcControl: true },
        };
        this.state.devices.unshift(device);
        this.state.devices = this.state.devices.slice(0, 20);
        this.save();
        const keysBundle = this.state.shareApiKeysWithPaired ? this.buildPropagatedKeys() : undefined;
        this.activityLog.record({
          level: 'info',
          category: 'system',
          source: 'Companion Bridge',
          summary: `Paired new ${device.platform} device: "${device.name}" (${device.id})${keysBundle ? ` • API keys transferred (Gemini: ${keysBundle.geminiApiKey ? 'yes' : 'no'}, External: ${keysBundle.externalApiKey ? 'yes' : 'no'})` : ''}`,
        });
        this.emit('updated', this.getStatus());

        sendJson(res, 200, {
          ok: true,
          deviceId: device.id,
          token: rawToken,
          lanUrls: getLocalLanIps().map((ip) => `http://${ip}:${this.state.port}`),
          tunnelUrl: this.tunnelUrl || undefined,
          keys: keysBundle,
          sync: this.buildSyncPayload(),
        });
      } catch (err) {
        const msg = String((err as Error)?.message || err);
        sendJson(res, msg === 'PAYLOAD_TOO_LARGE' ? 413 : 400, { ok: false, error: msg });
      }
      return;
    }

    // All remaining routes require a valid paired device Bearer token
    const rawAuth = req.headers.authorization || '';
    const token = rawAuth.startsWith('Bearer ') ? rawAuth.slice(7).trim() : '';
    const device = this.authenticateToken(token);
    if (!device) {
      sendJson(res, 401, { ok: false, error: 'Unauthorized — valid paired device Bearer token required.' });
      return;
    }

    try {
      // 1. Bidirectional Sync
      if (pathname === '/api/v1/sync') {
        if (!device.permissions.sync) {
          sendJson(res, 403, { ok: false, error: 'Sync permission disabled for this device.' });
          return;
        }
        if (method === 'GET') {
          sendJson(res, 200, { ok: true, ...this.buildSyncPayload() });
          return;
        }
        if (method === 'POST') {
          const body = await readJsonBody(req);
          const merged = this.memoryStore.mergeFromRemote({
            profile: body.profile as Record<string, string> | undefined,
            profileTimestamps: body.profileTimestamps as Record<string, number> | undefined,
            memories: body.memories as Array<Record<string, unknown>> | undefined,
            deletedIds: body.deletedIds as Record<string, number> | undefined,
          });
          if (Array.isArray(body.chatHistory) && body.chatHistory.length > 0) {
            const mergedChat = this.settingsStore.mergeRemoteHistory(
              body.chatHistory as Array<{ id?: string; role: string; text: string; source?: string; timestamp?: number }>
            );
            this.emit('chat-synced', mergedChat);
          }
          if (body.config && typeof body.config === 'object') {
            const c = body.config as Partial<SharedEcosystemConfig>;
            // Never accept API keys over sync; only safe non-secret preferences
            const safePatch: Record<string, unknown> = {};
            if (typeof c.persona === 'string' && c.persona.trim()) safePatch.customPersona = c.persona.trim();
            if (c.voiceBrevity === 'classic' || c.voiceBrevity === 'terse') safePatch.voiceBrevity = c.voiceBrevity;
            if (typeof c.geminiVoice === 'string') safePatch.geminiVoice = c.geminiVoice;
            if (typeof c.geminiAccent === 'string') safePatch.geminiAccent = c.geminiAccent;
            if (typeof c.memoryAutoInject === 'boolean') safePatch.memoryAutoInject = c.memoryAutoInject;
            if (Object.keys(safePatch).length) {
              this.settingsStore.update(safePatch);
            }
          }
          const payload = this.buildSyncPayload();
          this.broadcastWs('event:sync-updated', payload);
          sendJson(res, 200, { ok: true, merged, ...payload });
          return;
        }
      }

      // 1b. Authenticated API Key Propagation (for paired devices to unlock standalone Android mode)
      if (method === 'POST' && pathname === '/api/v1/keys/pull') {
        if (!this.state.shareApiKeysWithPaired) {
          sendJson(res, 403, {
            ok: false,
            error: 'API key sharing is disabled in Windows Mr. Handy Settings -> Companion Bridge.',
          });
          return;
        }
        const bundle = this.buildPropagatedKeys();
        this.activityLog.record({
          level: 'info',
          category: 'system',
          source: 'Companion Bridge',
          summary: `Propagated API keys to paired device "${device.name}" (Gemini: ${bundle.geminiApiKey ? 'yes' : 'no'}, External: ${bundle.externalApiKey ? 'yes' : 'no'})`,
        });
        sendJson(res, 200, { ok: true, ...bundle });
        return;
      }

      // 1c. Bidirectional File Transfer Bridge (Phone -> PC Inbox & PC -> Phone Outbox)
      if (method === 'POST' && pathname === '/api/v1/files/upload') {
        const body = await readJsonBody(req);
        const filename = sanitizeFilename(String(body.filename || 'upload.bin'));
        const ext = path.extname(filename).toLowerCase();
        if (BLOCKED_UPLOAD_EXTS.has(ext)) {
          sendJson(res, 400, { ok: false, error: `Uploading executable/script files (${ext}) is blocked for safety.` });
          return;
        }
        const mimeType = String(body.mimeType || 'application/octet-stream').slice(0, 120);
        const dataBase64 = String(body.dataBase64 || '');
        if (!dataBase64) {
          sendJson(res, 400, { ok: false, error: 'dataBase64 is required.' });
          return;
        }
        const buf = Buffer.from(dataBase64, 'base64');
        if (buf.length > 20 * 1024 * 1024) {
          sendJson(res, 413, { ok: false, error: 'File exceeds 20 MB limit.' });
          return;
        }
        fs.mkdirSync(this.inboxDir, { recursive: true });
        const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
        const destPath = path.join(this.inboxDir, `${stamp}-${filename}`);
        fs.writeFileSync(destPath, buf);

        const item: SharedFileTransferItem = {
          id: `in-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          filename,
          mimeType,
          sizeBytes: buf.length,
          direction: 'phone_to_pc',
          createdAt: Date.now(),
          localPath: destPath,
        };
        this.transferItems.unshift(item);
        this.transferItems = this.transferItems.slice(0, 30);
        this.saveTransfers();
        this.activityLog.record({
          level: 'info',
          category: 'action',
          source: `File Bridge (${device.name})`,
          summary: `Received "${filename}" (${Math.round(buf.length / 1024)} KB) -> ${destPath}`,
        });
        this.emit('file-received', { ...item, fromDevice: device.name });
        sendJson(res, 200, { ok: true, id: item.id, filename, savedPath: destPath, sizeBytes: buf.length });
        return;
      }

      if (method === 'GET' && pathname === '/api/v1/files/list') {
        sendJson(res, 200, { ok: true, files: this.listTransfers() });
        return;
      }

      if (method === 'GET' && pathname === '/api/v1/files/download') {
        const id = url.searchParams.get('id') || '';
        const item = this.transferItems.find((f) => f.id === id && f.localPath && fs.existsSync(f.localPath));
        if (!item || !item.localPath) {
          sendJson(res, 404, { ok: false, error: 'Transfer file not found or expired.' });
          return;
        }
        const data = fs.readFileSync(item.localPath);
        res.writeHead(200, {
          'Content-Type': item.mimeType || 'application/octet-stream',
          'Content-Disposition': `attachment; filename="${item.filename}"`,
          'Content-Length': String(data.length),
          'Cache-Control': 'no-store',
        });
        res.end(data);
        return;
      }

      // 2. Remote Model & Local LM Studio Routing
      if (method === 'POST' && pathname === '/api/v1/chat') {
        if (!device.permissions.localLlm) {
          sendJson(res, 403, { ok: false, error: 'Remote model routing permission disabled for this device.' });
          return;
        }
        const body = (await readJsonBody(req)) as unknown as CompanionChatRequest;
        const prompt = String(body.prompt || '').trim();
        if (!prompt) {
          sendJson(res, 400, { ok: false, error: 'Prompt is empty.' });
          return;
        }
        const reply = await this.handleRemoteChat(device, body);
        if (reply.ok && reply.text) {
          const now = Date.now();
          const mergedChat = this.settingsStore.mergeRemoteHistory([
            { role: 'user', text: prompt, source: device.name, timestamp: now - 500 },
            { role: 'assistant', text: reply.text, source: reply.source, timestamp: now },
          ]);
          this.emit('chat-synced', mergedChat);
          this.broadcastWs('event:chat-updated', { chatHistory: this.buildSharedChatHistory() });
        }
        sendJson(res, 200, reply);
        return;
      }

      // 3. Windows Voice Bridge: Speech-to-Text (faster-whisper)
      if (method === 'POST' && pathname === '/api/v1/voice/transcribe') {
        if (!device.permissions.voiceBridge) {
          sendJson(res, 403, { ok: false, error: 'Voice bridge permission disabled.' });
          return;
        }
        const body = await readJsonBody(req);
        const pcm = String(body.pcm16kBase64 || '');
        if (!pcm) {
          sendJson(res, 400, { ok: false, error: 'pcm16kBase64 is required.' });
          return;
        }
        const stt = await transcribeOfflinePcm16k(pcm);
        sendJson(res, 200, stt);
        return;
      }

      // 4. Windows Voice Bridge: Neural British TTS (Edge / 100% Offline Piper)
      if (method === 'POST' && pathname === '/api/v1/voice/tts') {
        if (!device.permissions.voiceBridge) {
          sendJson(res, 403, { ok: false, error: 'Voice bridge permission disabled.' });
          return;
        }
        const body = await readJsonBody(req);
        const text = String(body.text || '').trim();
        if (!text) {
          sendJson(res, 400, { ok: false, error: 'text is required.' });
          return;
        }
        const raw = this.settingsStore.getRaw();
        const engine =
          body.engine === 'edge' || body.engine === 'piper' || body.engine === 'sapi' || body.engine === 'auto'
            ? body.engine
            : raw.offlineTtsEngine || 'auto';
        const speed = typeof body.speed === 'number' && Number.isFinite(body.speed) ? body.speed : undefined;
        const tts = await synthesizeNeuralTts(text, typeof body.voice === 'string' ? body.voice : raw.offlineVoiceName, engine, speed);
        sendJson(res, 200, tts);
        return;
      }

      // 5. Bidirectional PC Action (Android -> Windows safe actions)
      if (method === 'POST' && pathname === '/api/v1/pc/action') {
        if (!device.permissions.pcControl) {
          sendJson(res, 403, { ok: false, error: 'PC control permission disabled for this device.' });
          return;
        }
        const body = await readJsonBody(req);
        const kind = String(body.kind || 'quick_action');

        if (kind === 'routine') {
          const trig = String(body.trigger || '').trim();
          const fast = await tryInstantFastPath(
            trig,
            this.memoryStore.getProfile(),
            (p) => this.memoryStore.updateProfile(p),
            {
              timerManager: this.timerManager,
              routines: this.settingsStore.getRaw().voiceRoutines,
              runAiStep: async (aiPrompt: string) => {
                const aiReply = await this.handleRemoteChat(device, { prompt: aiPrompt, provider: 'auto' });
                return aiReply.text || '';
              },
            }
          );
          sendJson(res, 200, { ok: fast.handled, message: fast.text || `No routine matched "${trig}".` });
          return;
        }

        if (kind === 'pin_workshop') {
          const card = this.warRoom.pinCard({
            kind: (body.cardKind as WarRoomCardKind) || 'note',
            title: String(body.title || `From ${device.name}`),
            content: String(body.content || ''),
            boardName: typeof body.boardName === 'string' ? body.boardName : undefined,
          });
          sendJson(res, 200, { ok: true, cardId: card.id, message: `Pinned "${card.title}" to The Workshop.` });
          return;
        }

        const action = String(body.action || '') as QuickActionKind;
        if (!ALLOWED_REMOTE_PC_ACTIONS.has(action)) {
          sendJson(res, 403, { ok: false, error: `Action "${action}" is not allowed over Companion Bridge.` });
          return;
        }
        const resAct = await runQuickSystemAction(action, body.value !== undefined ? String(body.value) : undefined);
        this.activityLog.record({
          level: resAct.ok ? 'info' : 'warn',
          category: 'action',
          source: `Companion (${device.name})`,
          summary: `PC ${action}: ${resAct.message}`,
        });
        sendJson(res, 200, resAct);
        return;
      }

      // 6. Background Agents Inspection & Creation
      if (pathname === '/api/v1/agents') {
        if (method === 'GET') {
          sendJson(res, 200, { ok: true, agents: this.agentManager.list() });
          return;
        }
        if (method === 'POST') {
          const body = await readJsonBody(req);
          const kindRaw = String(body.kind || 'research');
          const kind: BackgroundAgentKind =
            kindRaw === 'builder' || kindRaw === 'watcher' || kindRaw === 'reminder' ? kindRaw : 'research';
          const rec = this.agentManager.create({
            kind,
            title: String(body.title || body.prompt || 'Mobile Agent').slice(0, 80),
            prompt: String(body.prompt || body.title || '').slice(0, 1200),
            intervalMinutes: typeof body.intervalMinutes === 'number' ? body.intervalMinutes : undefined,
            delayMinutes: typeof body.delayMinutes === 'number' ? body.delayMinutes : undefined,
            useLocalQwen: Boolean(body.useLocalQwen),
          });
          sendJson(res, 200, { ok: true, agent: rec });
          return;
        }
      }

      // 7. Live Web Search via Home PC (Google-grounded Search + $0 DuckDuckGo fallback)
      if (method === 'POST' && pathname === '/api/v1/web/search') {
        const body = await readJsonBody(req);
        const query = String(body.query || '').trim();
        if (!query) {
          sendJson(res, 400, { ok: false, error: 'query is required.' });
          return;
        }
        const gemKey = this.settingsStore.getGeminiApiKey();
        const prof = this.memoryStore.getProfile();
        const resWeb = await searchLiveWeb({
          apiKey: gemKey || '',
          query,
          units: prof.units,
          defaultLocation: prof.location,
        });
        sendJson(res, 200, {
          ok: true,
          answer: resWeb.answer,
          sources: resWeb.sources,
          modelUsed: resWeb.modelUsed,
        });
        return;
      }

      sendJson(res, 404, { ok: false, error: `Unknown Companion Bridge endpoint: ${method} ${pathname}` });
    } catch (err) {
      const msg = String((err as Error)?.message || err);
      sendJson(res, msg === 'PAYLOAD_TOO_LARGE' ? 413 : 500, { ok: false, error: msg });
    }
  }

  private async executeRemotePcTool(
    device: PairedDeviceRecord,
    name: string,
    args: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    try {
      switch (name) {
        case 'pc_mute_app': {
          const appName = String(args.app || '').trim();
          const mute = args.mute !== false;
          const res = await runQuickSystemAction(mute ? 'mute_app' : 'unmute_app', appName);
          this.activityLog.record({
            level: res.ok ? 'info' : 'warn',
            category: 'action',
            source: `Companion (${device.name})`,
            summary: `PC ${mute ? 'mute_app' : 'unmute_app'} "${appName}": ${res.message}`,
          });
          return res;
        }
        case 'pc_set_app_volume': {
          const appName = String(args.app || '').trim();
          const pct = Math.max(0, Math.min(100, Math.round(Number(args.percent ?? 50))));
          const res = await runQuickSystemAction('set_app_volume', `${appName}|${pct}`);
          return res;
        }
        case 'pc_list_audio_apps': {
          const res = await uiaWorker.controlAppAudio('', {});
          return { ok: true, sessions: res.sessions };
        }
        case 'pc_windows_notifications': {
          const mode = String(args.mode || 'disable_all').toLowerCase();
          const appName = String(args.app || '').trim();
          let spec = 'disable all';
          if (appName && (mode.includes('mute') || mode.includes('disable'))) spec = `mute_app:${appName}`;
          else if (appName && (mode.includes('unmute') || mode.includes('enable'))) spec = `enable_app:${appName}`;
          else if (mode === 'disable_sounds') spec = 'disable sounds';
          else if (mode === 'enable_sounds') spec = 'enable sounds';
          else if (mode === 'enable_all') spec = 'enable all';
          const res = await runQuickSystemAction('windows_notifications', spec);
          this.activityLog.record({
            level: res.ok ? 'info' : 'warn',
            category: 'action',
            source: `Companion (${device.name})`,
            summary: `PC notifications (${spec}): ${res.message}`,
          });
          return res;
        }
        case 'pc_quick_action': {
          const action = String(args.action || '') as QuickActionKind;
          if (!ALLOWED_REMOTE_PC_ACTIONS.has(action)) {
            return { ok: false, error: `Action "${action}" is not allowed.` };
          }
          const res = await runQuickSystemAction(action, args.value !== undefined ? String(args.value) : undefined);
          this.activityLog.record({
            level: res.ok ? 'info' : 'warn',
            category: 'action',
            source: `Companion (${device.name})`,
            summary: `PC ${action}: ${res.message}`,
          });
          return res;
        }
        case 'pc_list_windows': {
          const wins = await uiaWorker.listVisibleWindows();
          return { ok: true, count: wins.length, windows: wins };
        }
        case 'pc_focus_window': {
          return await uiaWorker.focusWindow(String(args.query || ''));
        }
        case 'pc_close_app': {
          const res = await runQuickSystemAction('close_app', String(args.app || ''));
          return res;
        }
        case 'pc_timer': {
          const act = String(args.action || 'list').toLowerCase();
          if (act === 'set') {
            const added = this.timerManager.add(Math.max(5, Number(args.seconds || 60)), String(args.label || 'Timer'));
            return { ok: true, timer: added };
          }
          if (act === 'extend') {
            const ext = this.timerManager.extend(args.label ? String(args.label) : undefined, Number(args.seconds || 300));
            return ext ? { ok: true, timer: ext } : { ok: false, error: 'No matching active timer.' };
          }
          if (act === 'cancel') {
            const target = args.label ? String(args.label).trim() : '';
            const res = this.timerManager.cancel(target);
            return { ok: res.removed > 0, ...res };
          }
          return { ok: true, timers: this.timerManager.list() };
        }
        case 'pc_web_search': {
          const gemKey = this.settingsStore.getGeminiApiKey();
          const prof = this.memoryStore.getProfile();
          const resWeb = await searchLiveWeb({
            apiKey: gemKey || '',
            query: String(args.query || ''),
            units: prof.units,
            defaultLocation: prof.location,
          });
          return { ok: true, answer: resWeb.answer, sources: resWeb.sources };
        }
        default:
          return { ok: false, error: `Unknown PC tool: ${name}` };
      }
    } catch (err) {
      return { ok: false, error: String((err as Error)?.message || err) };
    }
  }

  private async runRemoteGeminiWithPcTools(
    device: PairedDeviceRecord,
    apiKey: string,
    systemPrompt: string,
    prompt: string,
    history: Array<{ role: string; text: string }>,
    imageBase64?: string
  ): Promise<{ text: string; model: string; usedTools: boolean; latencyMs: number } | null> {
    const t0 = Date.now();
    const toolDecls = [
      {
        name: 'pc_mute_app',
        description: 'Mute or unmute a specific running Windows app in the Windows Volume Mixer (e.g., Discord, Spotify, Chrome) strictly on this PC without affecting Android or other apps.',
        parameters: {
          type: 'OBJECT',
          properties: {
            app: { type: 'STRING', description: 'App/process name (e.g., Discord, Spotify, chrome, firefox)' },
            mute: { type: 'BOOLEAN', description: 'true to mute, false to unmute' },
          },
          required: ['app'],
        },
      },
      {
        name: 'pc_set_app_volume',
        description: 'Set the Windows Volume Mixer volume percentage (0-100) for a specific running app.',
        parameters: {
          type: 'OBJECT',
          properties: {
            app: { type: 'STRING', description: 'App/process name' },
            percent: { type: 'NUMBER', description: 'Volume 0-100' },
          },
          required: ['app', 'percent'],
        },
      },
      {
        name: 'pc_list_audio_apps',
        description: 'List all apps currently registered in the Windows Volume Mixer with their volume % and mute status.',
        parameters: { type: 'OBJECT', properties: {} },
      },
      {
        name: 'pc_windows_notifications',
        description: 'Disable or enable Windows notification sounds or all Windows toast notifications strictly on this PC (globally or for a specific app like Discord). NEVER tell the user to set account-wide Discord Do Not Disturb.',
        parameters: {
          type: 'OBJECT',
          properties: {
            mode: { type: 'STRING', description: 'disable_all | enable_all | disable_sounds | enable_sounds | mute_app | unmute_app' },
            app: { type: 'STRING', description: 'Optional specific app name when mode is mute_app or unmute_app' },
          },
          required: ['mode'],
        },
      },
      {
        name: 'pc_quick_action',
        description: 'Execute a Windows PC system action: volume_up, volume_down, set_volume, volume_mute_on, volume_mute_off, set_brightness, media_play_pause, media_next, media_prev, play_music (value="spotify|Artist"), now_playing, launch_app, open_url, system_vitals, toggle_dark_mode, show_desktop, minimize_window, maximize_window, lock_pc.',
        parameters: {
          type: 'OBJECT',
          properties: {
            action: { type: 'STRING', description: 'QuickActionKind name' },
            value: { type: 'STRING', description: 'Optional action parameter' },
          },
          required: ['action'],
        },
      },
      {
        name: 'pc_list_windows',
        description: 'List currently open visible Windows applications and window titles on the PC.',
        parameters: { type: 'OBJECT', properties: {} },
      },
      {
        name: 'pc_focus_window',
        description: 'Restore and bring an open PC window to the foreground by app name or title.',
        parameters: {
          type: 'OBJECT',
          properties: { query: { type: 'STRING', description: 'App or window title fragment' } },
          required: ['query'],
        },
      },
      {
        name: 'pc_close_app',
        description: 'Gracefully close an open Windows application by name (e.g., Discord, Spotify, Notepad).',
        parameters: {
          type: 'OBJECT',
          properties: { app: { type: 'STRING', description: 'App/process name' } },
          required: ['app'],
        },
      },
      {
        name: 'pc_timer',
        description: 'Create, extend, cancel, or list countdown timers on the Home PC.',
        parameters: {
          type: 'OBJECT',
          properties: {
            action: { type: 'STRING', description: 'set | extend | cancel | list' },
            seconds: { type: 'NUMBER', description: 'Duration in seconds for set/extend' },
            label: { type: 'STRING', description: 'Optional timer label' },
          },
          required: ['action'],
        },
      },
      {
        name: 'pc_web_search',
        description: 'Search the live web using Google Search grounding from the Home PC.',
        parameters: {
          type: 'OBJECT',
          properties: { query: { type: 'STRING', description: 'Search query' } },
          required: ['query'],
        },
      },
    ];

    const pcToolGuidance =
      '\n[PC Control Rules: You have live Windows PC tools right here! When the user asks to silence/mute an app (like Discord), disable PC notifications/sounds, adjust volume, play media, check windows, or control the PC, ALWAYS call the appropriate pc_* tool directly instead of telling them how to click settings manually. NEVER suggest account-wide Discord Do Not Disturb because that would silence their Android phone too — always silence locally on Windows using pc_mute_app or pc_windows_notifications!]';

    const contents: Array<Record<string, unknown>> = [];
    for (const h of history.slice(-6)) {
      if (h.role === 'user' || h.role === 'assistant') {
        contents.push({
          role: h.role === 'user' ? 'user' : 'model',
          parts: [{ text: String(h.text || '') }],
        });
      }
    }
    const userParts: Array<Record<string, unknown>> = [{ text: prompt }];
    if (imageBase64) {
      userParts.push({ inlineData: { mimeType: 'image/jpeg', data: imageBase64.replace(/^data:image\/\w+;base64,/, '') } });
    }
    contents.push({ role: 'user', parts: userParts });

    const candidates = ['gemini-3.8-flash', 'gemini-4-neon', 'gemini-3.5-flash-lite'];
    let usedTools = false;

    for (const model of candidates) {
      const working = JSON.parse(JSON.stringify(contents)) as Array<Record<string, unknown>>;
      let failed = false;
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;

      for (let step = 0; step < 5; step++) {
        try {
          const res = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              systemInstruction: { parts: [{ text: `${systemPrompt}${pcToolGuidance}` }] },
              contents: working,
              tools: [{ functionDeclarations: toolDecls }],
            }),
            signal: AbortSignal.timeout(22_000),
          });
          if (!res.ok) {
            failed = true;
            break;
          }
          const data = (await res.json()) as {
            candidates?: Array<{
              content?: {
                role?: string;
                parts?: Array<{ text?: string; functionCall?: { name: string; args?: Record<string, unknown> } }>;
              };
            }>;
          };
          const content = data.candidates?.[0]?.content;
          const parts = content?.parts || [];
          const calls = parts.filter((p) => p.functionCall).map((p) => p.functionCall!);
          const texts = parts.filter((p) => typeof p.text === 'string').map((p) => p.text!);

          if (!calls.length) {
            const finalTxt = texts.join('\n').trim();
            if (finalTxt) {
              return { text: finalTxt, model, usedTools, latencyMs: Date.now() - t0 };
            }
            failed = true;
            break;
          }

          usedTools = true;
          working.push(content as Record<string, unknown>);
          const respParts: Array<Record<string, unknown>> = [];
          for (const fc of calls) {
            const out = await this.executeRemotePcTool(device, fc.name, fc.args || {});
            respParts.push({ functionResponse: { name: fc.name, response: out } });
          }
          working.push({ role: 'user', parts: respParts });
        } catch {
          failed = true;
          break;
        }
      }

      if (!failed && usedTools) {
        // Guaranteed tool-free final synthesis turn so we never stall!
        try {
          const res = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              systemInstruction: { parts: [{ text: `${systemPrompt}\nSummarize the completed PC actions concisely in character.` }] },
              contents: working,
            }),
            signal: AbortSignal.timeout(15_000),
          });
          if (res.ok) {
            const data = (await res.json()) as {
              candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
            };
            const txt = (data.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('\n').trim();
            if (txt) return { text: txt, model, usedTools: true, latencyMs: Date.now() - t0 };
          }
        } catch {
          // fall through
        }
      }
    }
    return null;
  }

  private async handleRemoteChat(
    device: PairedDeviceRecord,
    req: CompanionChatRequest
  ): Promise<CompanionChatResponse> {
    const t0 = Date.now();
    const fmtSec = () => `${((Date.now() - t0) / 1000).toFixed(1)}s`;
    const s = this.settingsStore.getRaw();
    const prompt = String(req.prompt || '').trim();
    const provider = req.provider || 'auto';

    // Tier 0: Instant deterministic fast-path ($0, <300ms) for weather/time/timers/routines/audio/notifications
    if (!req.clientTools?.length) {
      const fast = await tryInstantFastPath(
        prompt,
        this.memoryStore.getProfile(),
        (patch) => this.memoryStore.updateProfile(patch),
        {
          timerManager: this.timerManager,
          routines: s.voiceRoutines,
          runAiStep: async (aiPrompt: string) => {
            const gemKey = this.settingsStore.getGeminiApiKey();
            if (gemKey) {
              const t = await askGeminiTieredChat({ apiKey: gemKey, systemPrompt: s.customPersona, prompt: aiPrompt });
              return t.answer;
            }
            return '';
          },
        }
      );
      if (fast.handled && fast.text) {
        return {
          ok: true,
          text: fast.text,
          model: 'fast-path',
          source: `${fast.source || 'Instant Fast-Path ($0)'} • ${fmtSec()}`,
        };
      }
    }

    const cleanHistory = (req.history || []).filter(
      (h) => !/couldn't reach your home pc|trycloudflare\.com|unable to resolve host/i.test(String(h?.text || ''))
    );

    const memDigest =
      req.includeMemory !== false && s.memoryAutoInject !== false ? this.memoryStore.buildCompactInjection(700) : '';
    const sysPrompt = `${s.customPersona}${memDigest}\n[Serving paired ${device.platform} device "${device.name}" via Mr. Handy Companion Bridge — the PC is ONLINE right now and actively answering this request.]`;

    // Option 1: Explicit or auto Local Windows LM Studio (Two-Tier Fast/Heavy Qwen $0)
    const extKey = this.settingsStore.getExternalApiKey();
    const gemKey = this.settingsStore.getGeminiApiKey();

    // If device has PC control permission and prompt asks to control/inspect/silence something on Windows,
    // use Gemini WITH live PC tools first so natural requests like "silence Discord on my PC" actually execute!
    const looksLikePcAction =
      device.permissions.pcControl &&
      /\b(mute|unmute|silence|quiet|disable|enable|turn off|turn on|volume|notification|sound|chime|discord|spotify|chrome|firefox|steam|window|open|close|quit|kill|launch|play|pause|skip|timer|alarm|brightness|dark mode|lock|pc|computer|desktop|windows)\b/i.test(
        prompt
      );

    if (looksLikePcAction && gemKey && provider !== 'local-qwen') {
      const pcToolRes = await this.runRemoteGeminiWithPcTools(
        device,
        gemKey,
        sysPrompt,
        prompt,
        cleanHistory,
        req.imageBase64
      );
      if (pcToolRes) {
        return {
          ok: true,
          text: pcToolRes.text,
          model: pcToolRes.model,
          source: `PC Gemini${pcToolRes.usedTools ? ' • PC Tools' : ''} (${pcToolRes.model}) • ${(pcToolRes.latencyMs / 1000).toFixed(1)}s`,
        };
      }
    }

    if (provider === 'local-qwen' || (provider === 'auto' && s.mode === 'offline-local')) {
      const pick = selectLocalModelForPrompt({
        prompt,
        fastModel: s.lmStudioFastModel,
        heavyModel: s.lmStudioModel,
        includeScreen: Boolean(req.imageBase64),
      });
      const reply = await queryLocalLmStudio({
        prompt,
        systemPrompt: sysPrompt,
        imageBase64: req.imageBase64,
        baseUrl: s.lmStudioBaseUrl,
        model: pick.model,
        history: cleanHistory,
      });
      return {
        ok: true,
        text: reply.text,
        model: reply.model,
        source: `PC Local ${pick.tier} (${reply.model}) • ${fmtSec()} • $0`,
      };
    }

    // Option 2: External Provider (OpenRouter / OpenAI)
    if (
      (provider === 'external' || (provider === 'auto' && s.mode === 'external-api')) &&
      extKey &&
      s.externalProvider !== 'none'
    ) {
      const routed = selectExternalModelForPrompt({
        prompt,
        fastModel: s.externalFastModel,
        balancedModel: s.externalBalancedModel,
        smartModel: s.externalModel,
        desktopModel: s.externalDesktopModel,
        visionModel: s.externalVisionModel,
        searchModel: s.externalSearchModel,
        imageModel: s.externalImageModel,
        autoRoute: s.externalAutoRoute !== false,
        intelligencePreset: s.intelligencePreset,
        includeScreen: Boolean(req.imageBase64),
      });
      const reply = await queryExternalMainAgent({
        baseUrl: s.externalBaseUrl,
        apiKey: extKey,
        model: routed.model,
        systemPrompt: sysPrompt,
        prompt,
        imageBase64: req.imageBase64,
        history: cleanHistory,
        enabledPacks: s.commandPacks,
      });
      return {
        ok: true,
        text: reply.text,
        model: reply.model,
        source: `PC External ${routed.tier} (${reply.model}) • ${fmtSec()}`,
      };
    }

    // Option 3: Smart Tiered Gemini (Flash for everyday chat -> Hydrogen for reasoning -> Neon for MCP -> Carbon only if requested)
    if (gemKey) {
      const tiered = await askGeminiTieredChat({
        apiKey: gemKey,
        systemPrompt: sysPrompt,
        prompt,
        history: cleanHistory,
        imageBase64: req.imageBase64,
        requiresTools: Boolean(req.clientTools?.length),
      });
      return {
        ok: true,
        text: tiered.answer,
        model: tiered.modelUsed,
        source: `PC Gemini ${tiered.tier} (${tiered.modelUsed}) • ${(tiered.latencyMs / 1000).toFixed(1)}s`,
      };
    }

    // Final fallback: Local LM Studio
    const fallbackPick = selectLocalModelForPrompt({
      prompt,
      fastModel: s.lmStudioFastModel,
      heavyModel: s.lmStudioModel,
      includeScreen: Boolean(req.imageBase64),
    });
    const fallback = await queryLocalLmStudio({
      prompt,
      systemPrompt: sysPrompt,
      imageBase64: req.imageBase64,
      baseUrl: s.lmStudioBaseUrl,
      model: fallbackPick.model,
      history: cleanHistory,
    });
    return {
      ok: true,
      text: fallback.text,
      model: fallback.model,
      source: `PC Local ${fallbackPick.tier} (${fallback.model}) • ${fmtSec()} • $0`,
    };
  }
}
