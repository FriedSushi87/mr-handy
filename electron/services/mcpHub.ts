import { ChildProcessWithoutNullStreams, execFile, spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export type McpTransport = 'stdio' | 'http';

export interface McpServerConfig {
  id: string;
  name: string;
  transport?: McpTransport; // default 'stdio'
  command: string;
  args: string[];
  url?: string; // for 'http' (Streamable HTTP / JSON-RPC MCP endpoint)
  bearerToken?: string; // optional Bearer token for HTTP MCP servers
  env?: Record<string, string>;
  readOnly?: boolean;
  presetId?: string;
  setupHint?: string;
  enabled: boolean;
}

export interface ExternalMcpToolDef {
  serverId: string;
  serverName: string;
  presetId?: string;
  name: string;
  qualifiedName: string; // e.g. mcp_<serverId>_<toolName>
  description: string;
  inputSchema: Record<string, unknown>;
  requiresConfirmation?: boolean;
  isDestructive?: boolean;
}

export interface McpToolCallResult {
  ok: boolean;
  output: string;
  images?: Array<{ data: string; mimeType: string }>;
}

export interface McpPresetEnvField {
  key: string;
  label: string;
  placeholder: string;
  secret?: boolean;
  defaultValue?: string;
}

export interface McpAppPreset {
  id: string;
  name: string;
  category: 'creative' | 'media' | 'productivity' | 'smarthome';
  tagline: string;
  transport: McpTransport;
  command: string;
  args: string[];
  url?: string;
  needsBearerToken?: boolean;
  bearerPlaceholder?: string;
  envFields?: McpPresetEnvField[];
  detectBinaries?: string[];
  detectPaths?: string[];
  setupSteps: string;
  keywords: string[];
}

export interface DetectedMcpPreset extends McpAppPreset {
  detectedInstalled: boolean;
  detectedPath?: string;
}

export const MCP_APP_PRESETS: McpAppPreset[] = [
  {
    id: 'spotify',
    name: 'Spotify (Web API)',
    category: 'media',
    tagline: 'Instant Play, Queue, Playlists & Device Transfer on PC + Phone (zero UI clicking)',
    transport: 'stdio',
    command: 'npx',
    args: ['-y', '@marcelmarais/spotify-mcp'],
    envFields: [
      { key: 'SPOTIFY_CLIENT_ID', label: 'Spotify Client ID', placeholder: 'Paste Client ID from Spotify Developer Dashboard', secret: true },
      { key: 'SPOTIFY_CLIENT_SECRET', label: 'Spotify Client Secret', placeholder: 'Paste Client Secret', secret: true },
      { key: 'SPOTIFY_REDIRECT_URI', label: 'Redirect URI', placeholder: 'http://127.0.0.1:8888/callback', defaultValue: 'http://127.0.0.1:8888/callback' },
    ],
    detectPaths: [
      path.join(process.env.APPDATA || '', 'Spotify', 'Spotify.exe'),
      path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'WindowsApps', 'Spotify.exe'),
    ],
    setupSteps:
      'In Spotify Developer Dashboard (developer.spotify.com/dashboard), create an app, add Redirect URI http://127.0.0.1:8888/callback, and paste your Client ID & Secret here. Unlocks instant playback without UI clicking!',
    keywords: ['spotify', 'music', 'song', 'artist', 'album', 'playlist', 'queue', 'track', 'play'],
  },
  {
    id: 'artcraft-photocraft',
    name: 'ArtCraft PhotoCraft',
    category: 'creative',
    tagline: 'Open-source Rust Photoshop alternative — 20+ native canvas, layer, batch & render MCP tools',
    transport: 'stdio',
    command: 'photocraft-cli',
    args: ['mcp'],
    detectBinaries: ['photocraft-cli', 'photocraft'],
    detectPaths: [
      'C:\\Program Files\\ArtCraft\\PhotoCraft\\photocraft-cli.exe',
      path.join(process.env.LOCALAPPDATA || '', 'Programs', 'ArtCraft', 'PhotoCraft', 'photocraft-cli.exe'),
    ],
    setupSteps:
      'Open PhotoCraft → Edit → Preferences → Integrations (or ArtCraft Launcher → Settings → AI agents) and toggle ON "Allow agent control". Runs directly against your open PhotoCraft window with zero port or token!',
    keywords: ['photocraft', 'artcraft', 'photo', 'image', 'layer', 'filter', 'crop', 'retouch', 'canvas', 'psd', 'sketch', 'draw'],
  },
  {
    id: 'artcraft-vectorcraft',
    name: 'ArtCraft VectorCraft',
    category: 'creative',
    tagline: 'Open-source Rust Illustrator alternative — native SVG, path & vector MCP tools',
    transport: 'stdio',
    command: 'vectorcraft-cli',
    args: ['mcp'],
    detectBinaries: ['vectorcraft-cli', 'vectorcraft'],
    detectPaths: [
      'C:\\Program Files\\ArtCraft\\VectorCraft\\vectorcraft-cli.exe',
      path.join(process.env.LOCALAPPDATA || '', 'Programs', 'ArtCraft', 'VectorCraft', 'vectorcraft-cli.exe'),
    ],
    setupSteps:
      'Open VectorCraft → Edit → Preferences → Integrations (or ArtCraft Launcher → Settings → AI agents) and toggle ON "Allow agent control". Enables instant vector path, logo, and SVG editing by voice.',
    keywords: ['vectorcraft', 'artcraft', 'vector', 'svg', 'logo', 'illustration', 'path', 'shape'],
  },
  {
    id: 'artcraft-wordcraft',
    name: 'ArtCraft WordCraft',
    category: 'productivity',
    tagline: 'Native ArtCraft document editor — fast MCP document creation & formatting',
    transport: 'stdio',
    command: 'wordcraft-cli',
    args: ['mcp'],
    detectBinaries: ['wordcraft-cli'],
    detectPaths: [
      'C:\\Program Files\\ArtCraft\\WordCraft\\wordcraft-cli.exe',
      path.join(process.env.LOCALAPPDATA || '', 'Programs', 'ArtCraft', 'WordCraft', 'wordcraft-cli.exe'),
    ],
    setupSteps: 'Enable AI agent control in ArtCraft Launcher → Settings → AI agents.',
    keywords: ['wordcraft', 'artcraft', 'document', 'docx', 'report', 'letter'],
  },
  {
    id: 'artcraft-gridcraft',
    name: 'ArtCraft GridCraft',
    category: 'productivity',
    tagline: 'Native ArtCraft spreadsheet editor — fast MCP tables, formulas & charts',
    transport: 'stdio',
    command: 'gridcraft-cli',
    args: ['mcp'],
    detectBinaries: ['gridcraft-cli'],
    detectPaths: [
      'C:\\Program Files\\ArtCraft\\GridCraft\\gridcraft-cli.exe',
      path.join(process.env.LOCALAPPDATA || '', 'Programs', 'ArtCraft', 'GridCraft', 'gridcraft-cli.exe'),
    ],
    setupSteps: 'Enable AI agent control in ArtCraft Launcher → Settings → AI agents.',
    keywords: ['gridcraft', 'artcraft', 'spreadsheet', 'excel', 'xlsx', 'csv', 'table'],
  },
  {
    id: 'artcraft-pdfcraft',
    name: 'ArtCraft PdfCraft',
    category: 'productivity',
    tagline: 'Native ArtCraft PDF studio — fast MCP OCR, merging, annotation & PDF editing',
    transport: 'stdio',
    command: 'pdfcraft-cli',
    args: ['mcp'],
    detectBinaries: ['pdfcraft-cli'],
    detectPaths: [
      'C:\\Program Files\\ArtCraft\\PdfCraft\\pdfcraft-cli.exe',
      path.join(process.env.LOCALAPPDATA || '', 'Programs', 'ArtCraft', 'PdfCraft', 'pdfcraft-cli.exe'),
    ],
    setupSteps: 'Enable AI agent control in ArtCraft Launcher → Settings → AI agents.',
    keywords: ['pdfcraft', 'artcraft', 'pdf', 'ocr', 'merge', 'annotate'],
  },
  {
    id: 'artcraft-studio',
    name: 'ArtCraft Studio',
    category: 'creative',
    tagline: 'ArtCraft 3D / multi-modal creative studio — up to 99 native scene & render tools',
    transport: 'stdio',
    command: 'artcraft-mcp',
    args: [],
    detectBinaries: ['artcraft-mcp', 'artcraft'],
    setupSteps:
      'Open ArtCraft Studio → Settings → AI / MCP Integrations → enable MCP control. Mr. Handy automatically routes only the relevant tools for each request so chat stays fast.',
    keywords: ['artcraft', 'studio', '3d', 'scene', 'render', 'material', 'texture', 'video'],
  },
  {
    id: 'blender',
    name: 'Blender 3D',
    category: 'creative',
    tagline: 'Build 3D objects, studio lighting, materials & renders live via Python (bpy)',
    transport: 'stdio',
    command: 'uvx',
    args: ['blender-mcp'],
    detectBinaries: ['blender'],
    detectPaths: ['C:\\Program Files\\Blender Foundation'],
    setupSteps:
      'In Blender, install the BlenderMCP addon, open the 3D Viewport sidebar (press N → BlenderMCP), and click "Connect to MCP server". Requires uv (winget install astral-sh.uv).',
    keywords: ['blender', '3d', 'mesh', 'render', 'material', 'lighting', 'camera', 'scene', 'model'],
  },
  {
    id: 'figma',
    name: 'Figma (Official MCP)',
    category: 'creative',
    tagline: 'Read & update UI frames, components, auto-layout, and design tokens',
    transport: 'http',
    command: '',
    args: [],
    url: 'https://mcp.figma.com/mcp',
    needsBearerToken: true,
    bearerPlaceholder: 'Figma Personal Access Token (or leave blank for local http://127.0.0.1:3845/mcp)',
    setupSteps:
      'In Figma Desktop, go to Preferences → enable "Local MCP Server" (use http://127.0.0.1:3845/mcp), OR paste a Figma Personal Access Token for the official remote MCP endpoint.',
    keywords: ['figma', 'ui', 'ux', 'design', 'frame', 'component', 'wireframe', 'prototype', 'tokens'],
  },
  {
    id: 'canva',
    name: 'Canva (Remote MCP)',
    category: 'creative',
    tagline: 'Search, create, resize, brand-check, and export editable Canva designs',
    transport: 'http',
    command: '',
    args: [],
    url: 'https://mcp.canva.com/mcp',
    needsBearerToken: true,
    bearerPlaceholder: 'Canva MCP Bearer / OAuth Token',
    setupSteps:
      'Connect your Canva MCP endpoint and access token to generate posters, thumbnails, social posts, and export PNG/PDFs directly by voice.',
    keywords: ['canva', 'poster', 'thumbnail', 'banner', 'slide', 'social', 'template', 'design'],
  },
  {
    id: 'gimp',
    name: 'GIMP / Inkscape / Krita',
    category: 'creative',
    tagline: 'Open-source image & vector automation via local GIMP-MCP socket bridge',
    transport: 'stdio',
    command: 'uvx',
    args: ['gimp-mcp'],
    detectBinaries: ['gimp', 'gimp-2.10', 'gimp-3.0', 'inkscape', 'krita'],
    detectPaths: [
      'C:\\Program Files\\GIMP 3\\bin\\gimp-3.exe',
      'C:\\Program Files\\GIMP 2\\bin\\gimp-2.10.exe',
      'C:\\Program Files\\Inkscape\\bin\\inkscape.exe',
      'C:\\Program Files\\Krita (x64)\\bin\\krita.exe',
    ],
    setupSteps:
      'Install the GIMP-MCP plugin in GIMP and start it via Filters → Start MCP Server (or use Inkscape/Krita CLI bridges) for instant batch filters, layers & exports.',
    keywords: ['gimp', 'inkscape', 'krita', 'image', 'photo', 'edit', 'filter', 'layer', 'crop', 'svg'],
  },
  {
    id: 'photoshop',
    name: 'Adobe Photoshop Bridge',
    category: 'creative',
    tagline: 'Automate Photoshop layers, resizing, filters, and batch exports via UXP bridge',
    transport: 'stdio',
    command: 'npx',
    args: ['-y', 'photoshop-mcp-server'],
    detectPaths: ['C:\\Program Files\\Adobe'],
    setupSteps:
      'Install the Photoshop MCP UXP plugin in Adobe Creative Cloud / UXP Developer Tool and enable the local bridge in Photoshop for direct layer & export control.',
    keywords: ['photoshop', 'adobe', 'psd', 'layer', 'photo', 'retouch', 'export', 'filter'],
  },
  {
    id: 'ffmpeg',
    name: 'FFmpeg Media Studio',
    category: 'media',
    tagline: 'Instant voice commands to trim video, create GIFs, compress & convert formats',
    transport: 'stdio',
    command: 'npx',
    args: ['-y', 'ffmpeg-mcp'],
    detectBinaries: ['ffmpeg'],
    setupSteps:
      'Install FFmpeg (winget install Gyan.FFmpeg) — no app settings needed! Say "trim that video to 30 seconds" or "convert this clip to a GIF".',
    keywords: ['ffmpeg', 'video', 'gif', 'trim', 'compress', 'convert', 'mp4', 'audio', 'mp3', 'resize'],
  },
  {
    id: 'agent-desktop',
    name: 'Vercel Agent Desktop (Rust UIA)',
    category: 'productivity',
    tagline: 'Headless native Windows UI Automation via @ref IDs & STALE_REF safety — zero Python or cursor hijacking',
    transport: 'stdio',
    command: 'agent-desktop',
    args: ['mcp'],
    detectBinaries: ['agent-desktop'],
    setupSteps:
      'Install once via: npm install -g agent-desktop (no Python or venv needed!). Gives Mr. Handy ultra-fast headless Windows UIA control without moving your mouse cursor.',
    keywords: ['desktop', 'window', 'uia', 'accessibility', 'headless', 'click', 'app', 'agent-desktop'],
  },
  {
    id: 'agent-browser',
    name: 'Vercel Agent Browser (Fast Web)',
    category: 'productivity',
    tagline: 'Compact accessibility-tree web automation (@e1/@e2 refs) — ~10x fewer tokens than screenshots',
    transport: 'stdio',
    command: 'npx',
    args: ['-y', 'agent-browser-mcp'],
    detectBinaries: ['agent-browser'],
    setupSteps:
      'Install CLI via: npm install -g agent-browser. Lets Mr. Handy inspect & interact with live web pages via lightweight accessibility snapshots instead of slow screenshots.',
    keywords: ['browser', 'web', 'website', 'form', 'scrape', 'agent-browser', 'tab', 'url'],
  },
  {
    id: 'playwright',
    name: 'Chrome / Playwright Browser',
    category: 'productivity',
    tagline: 'Real DOM web automation — click, fill forms & scrape pages faster than screenshots',
    transport: 'stdio',
    command: 'npx',
    args: ['-y', '@playwright/mcp@latest'],
    setupSteps:
      'No extra app setup required — uses Node/npx to open a real DOM-accessible browser so Mr. Handy can interact with websites accurately without slow screenshot guessing.',
    keywords: ['browser', 'web', 'website', 'form', 'click', 'scrape', 'checkout', 'playwright', 'chrome'],
  },
  {
    id: 'github',
    name: 'GitHub',
    category: 'productivity',
    tagline: 'Read repos, triage issues, review PRs & check GitHub Actions by voice',
    transport: 'stdio',
    command: 'npx',
    args: ['-y', '@modelcontextprotocol/server-github'],
    envFields: [
      { key: 'GITHUB_PERSONAL_ACCESS_TOKEN', label: 'GitHub Personal Access Token', placeholder: 'ghp_… or github_pat_…', secret: true },
    ],
    setupSteps:
      'Create a Personal Access Token at github.com/settings/tokens and paste it above. Enable Read-Only mode if you only want Mr. Handy to inspect issues & PRs.',
    keywords: ['github', 'repo', 'issue', 'pull request', 'pr', 'commit', 'branch', 'release', 'actions'],
  },
  {
    id: 'filesystem',
    name: 'Obsidian / Local Folder',
    category: 'productivity',
    tagline: 'Fast, scoped read/write access to your Obsidian vault or Documents folder',
    transport: 'stdio',
    command: 'npx',
    args: ['-y', '@modelcontextprotocol/server-filesystem', path.join(os.homedir(), 'Documents')],
    setupSteps:
      'Replace the folder path in Arguments with your Obsidian vault or project folder. No extra plugin required inside Obsidian!',
    keywords: ['obsidian', 'note', 'notes', 'vault', 'markdown', 'document', 'folder', 'file'],
  },
  {
    id: 'home-assistant',
    name: 'Home Assistant',
    category: 'smarthome',
    tagline: 'Control smart lights, thermostat, switches & home scenes from PC or Android',
    transport: 'http',
    command: '',
    args: [],
    url: 'http://homeassistant.local:8123/mcp_server/sse',
    needsBearerToken: true,
    bearerPlaceholder: 'Home Assistant Long-Lived Access Token',
    setupSteps:
      'In Home Assistant, open Settings → Devices & Services → Add Integration → "Model Context Protocol Server", then copy a Long-Lived Access Token from your Profile page.',
    keywords: ['lights', 'lamp', 'thermostat', 'temperature', 'switch', 'home assistant', 'smart home', 'scene', 'fan'],
  },
];

const DESTRUCTIVE_MCP_TOOL_RE =
  /(?:delete|remove|uninstall|install_apk|wipe|format|reboot|factory|reset|shell|write_file|push_file|clear_data|send_email|send_message|post_|publish|merge|close_issue)/i;

const MAX_TOOLS_PER_SERVER = 120;

interface PendingRpc {
  resolve: (v: unknown) => void;
  reject: (e: Error) => void;
  timer: NodeJS.Timeout;
}

function killProcessTree(proc: ChildProcessWithoutNullStreams | null): void {
  if (!proc) return;
  const pid = proc.pid;
  try {
    proc.kill();
  } catch {
    // ignore
  }
  if (process.platform === 'win32' && pid) {
    try {
      spawn('taskkill.exe', ['/PID', String(pid), '/T', '/F'], {
        windowsHide: true,
        stdio: 'ignore',
      }).unref();
    } catch {
      // ignore
    }
  }
}

interface McpClientAdapter {
  readonly config: McpServerConfig;
  getStatus(): {
    id: string;
    name: string;
    transport: McpTransport;
    enabled: boolean;
    readOnly: boolean;
    presetId?: string;
    setupHint?: string;
    connected: boolean;
    toolCount: number;
    tools: string[];
    lastError?: string;
  };
  getTools(): ExternalMcpToolDef[];
  connect(): Promise<ExternalMcpToolDef[]>;
  callTool(
    toolName: string,
    args: Record<string, unknown>
  ): Promise<{ output: string; images: Array<{ data: string; mimeType: string }> }>;
  close(): void;
}

function mapRawTools(
  config: McpServerConfig,
  rawTools: Array<{
    name?: string;
    description?: string;
    inputSchema?: Record<string, unknown>;
    annotations?: { destructiveHint?: boolean };
  }>
): ExternalMcpToolDef[] {
  const safeServerSlug = config.id.replace(/[^a-zA-Z0-9_]/g, '_').slice(0, 18);
  return (rawTools || [])
    .filter((t) => Boolean(t?.name))
    .slice(0, MAX_TOOLS_PER_SERVER)
    .map((t) => {
      const rawName = String(t.name);
      const safeToolSlug = rawName.replace(/[^a-zA-Z0-9_]/g, '_').slice(0, 36);
      const isDestructive =
        t.annotations?.destructiveHint === true || DESTRUCTIVE_MCP_TOOL_RE.test(rawName);
      return {
        serverId: config.id,
        serverName: config.name,
        presetId: config.presetId,
        name: rawName,
        qualifiedName: `mcp_${safeServerSlug}_${safeToolSlug}`,
        description: `[MCP: ${config.name}] ${String(t.description || rawName).slice(0, 260)}`,
        inputSchema: t.inputSchema || { type: 'object', properties: {} },
        requiresConfirmation: isDestructive,
        isDestructive,
      };
    });
}

function parseMcpToolResult(
  toolName: string,
  res: {
    content?: Array<{ type?: string; text?: string; data?: string; mimeType?: string }>;
    isError?: boolean;
  }
): { output: string; images: Array<{ data: string; mimeType: string }> } {
  const text = (res?.content || [])
    .map((c) => (c?.type !== 'image' && typeof c?.text === 'string' ? c.text : ''))
    .filter(Boolean)
    .join('\n')
    .trim();
  const images = (res?.content || [])
    .filter((c) => c?.type === 'image' && typeof c?.data === 'string' && c.data.length > 0)
    .slice(0, 2)
    .map((c) => ({
      data: String(c.data),
      mimeType:
        typeof c.mimeType === 'string' && /^image\/(png|jpeg|jpg|webp)$/i.test(c.mimeType)
          ? c.mimeType
          : 'image/png',
    }));
  if (res?.isError) {
    throw new Error(text || `Tool "${toolName}" returned an error.`);
  }
  return {
    output: text || (images.length ? `Returned ${images.length} image(s).` : JSON.stringify(res || { ok: true })),
    images,
  };
}

class StdioMcpClient implements McpClientAdapter {
  readonly config: McpServerConfig;
  private proc: ChildProcessWithoutNullStreams | null = null;
  private buffer = '';
  private nextId = 1;
  private pending = new Map<number, PendingRpc>();
  private initialized = false;
  private connectPromise: Promise<void> | null = null;
  private tools: ExternalMcpToolDef[] = [];
  private lastError = '';

  constructor(config: McpServerConfig) {
    this.config = config;
  }

  getStatus() {
    return {
      id: this.config.id,
      name: this.config.name,
      transport: 'stdio' as McpTransport,
      enabled: this.config.enabled,
      readOnly: Boolean(this.config.readOnly),
      presetId: this.config.presetId,
      setupHint: this.config.setupHint,
      connected: this.initialized && Boolean(this.proc && !this.proc.killed),
      toolCount: this.tools.length,
      tools: this.tools.map((t) => t.name),
      lastError: this.lastError || undefined,
    };
  }

  getTools(): ExternalMcpToolDef[] {
    return [...this.tools];
  }

  async connect(): Promise<ExternalMcpToolDef[]> {
    if (!this.config.enabled) return [];
    if (this.initialized && this.proc && !this.proc.killed) return this.tools;
    if (this.connectPromise) {
      await this.connectPromise;
      return this.tools;
    }

    this.connectPromise = (async () => {
      this.close();
      this.lastError = '';
      let cmd = String(this.config.command || '').trim();
      if (!cmd) throw new Error('MCP server command is empty.');
      let spawnArgs = Array.isArray(this.config.args) ? [...this.config.args] : [];

      // Auto-resolve ArtCraft suite CLIs installed outside Windows PATH (e.g. C:\Program Files\ArtCraft\PhotoCraft\photocraft-cli.exe)
      // and strip legacy `--bridge 127.0.0.1:7878` so `photocraft-cli.exe mcp` connects straight to the open window!
      if (/^(photocraft|vectorcraft|wordcraft|gridcraft|pdfcraft)-cli(?:\.exe)?$/i.test(cmd)) {
        const presetMatch = MCP_APP_PRESETS.find(
          (p) => p.id === this.config.presetId || p.command.toLowerCase() === cmd.toLowerCase().replace(/\.exe$/i, '')
        );
        const foundPath = (presetMatch?.detectPaths || []).find((p) => p && fs.existsSync(p));
        if (foundPath) cmd = foundPath;
        const bIdx = spawnArgs.indexOf('--bridge');
        if (bIdx >= 0 && /^127\.0\.0\.1:787[89]$/.test(String(spawnArgs[bIdx + 1] || ''))) {
          spawnArgs.splice(bIdx, 2);
        }
      }

      const spawned = spawn(cmd, spawnArgs, {
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
        shell: process.platform === 'win32' && /^(npx|uvx|npm|pnpm)$/i.test(cmd),
        env: { ...process.env, ...(this.config.env || {}) },
      });
      this.proc = spawned;

      spawned.stderr.on('data', (chunk: Buffer) => {
        const line = chunk.toString('utf8').trim();
        if (line) this.lastError = line.slice(0, 260);
      });

      spawned.stdout.on('data', (chunk: Buffer) => {
        if (this.proc !== spawned) return;
        this.buffer += chunk.toString('utf8');
        let idx = this.buffer.indexOf('\n');
        while (idx !== -1) {
          const line = this.buffer.slice(0, idx).trim();
          this.buffer = this.buffer.slice(idx + 1);
          if (line.startsWith('{')) this.handleLine(line);
          idx = this.buffer.indexOf('\n');
        }
      });

      spawned.on('error', (err) => {
        if (this.proc !== spawned) return;
        this.lastError = String(err?.message || err);
        this.initialized = false;
        this.rejectAll(new Error(`MCP "${this.config.name}" error: ${this.lastError}`));
      });

      spawned.on('exit', (code) => {
        if (this.proc !== spawned) return;
        this.proc = null;
        this.initialized = false;
        this.rejectAll(new Error(`MCP "${this.config.name}" exited (code ${code ?? 'unknown'})`));
      });

      await this.sendRequest('initialize', {
        protocolVersion: '2024-11-05',
        capabilities: {},
        clientInfo: { name: 'mr-handy-mcp-hub', version: '0.9.0' },
      });
      this.sendNotification('notifications/initialized', {});
      this.initialized = true;

      const listRes = (await this.sendRequest('tools/list', {}, 15_000)) as {
        tools?: Array<{
          name?: string;
          description?: string;
          inputSchema?: Record<string, unknown>;
          annotations?: { destructiveHint?: boolean };
        }>;
      };
      this.tools = mapRawTools(this.config, listRes?.tools || []);
    })();

    try {
      await this.connectPromise;
      return this.tools;
    } catch (err) {
      this.lastError = String((err as Error)?.message || err);
      this.close();
      return [];
    } finally {
      this.connectPromise = null;
    }
  }

  async callTool(
    toolName: string,
    args: Record<string, unknown>
  ): Promise<{ output: string; images: Array<{ data: string; mimeType: string }> }> {
    if (!this.initialized || !this.proc || this.proc.killed) {
      await this.connect();
    }
    if (!this.initialized) {
      throw new Error(this.lastError || `MCP server "${this.config.name}" is not connected.`);
    }
    const res = (await this.sendRequest('tools/call', { name: toolName, arguments: args || {} }, 45_000)) as {
      content?: Array<{ type?: string; text?: string; data?: string; mimeType?: string }>;
      isError?: boolean;
    };
    return parseMcpToolResult(toolName, res);
  }

  private handleLine(line: string): void {
    try {
      const msg = JSON.parse(line) as { id?: number; result?: unknown; error?: { message?: string } };
      if (typeof msg.id === 'number') {
        const p = this.pending.get(msg.id);
        if (p) {
          clearTimeout(p.timer);
          this.pending.delete(msg.id);
          if (msg.error) p.reject(new Error(msg.error.message || JSON.stringify(msg.error)));
          else p.resolve(msg.result);
        }
      }
    } catch {
      // ignore non-JSON output
    }
  }

  private sendNotification(method: string, params: Record<string, unknown>): void {
    if (!this.proc || this.proc.killed) return;
    try {
      this.proc.stdin.write(JSON.stringify({ jsonrpc: '2.0', method, params }) + '\n');
    } catch {
      // ignore
    }
  }

  private sendRequest(method: string, params: Record<string, unknown>, timeoutMs = 15_000): Promise<unknown> {
    return new Promise((resolve, reject) => {
      if (!this.proc || this.proc.killed) {
        reject(new Error(`MCP "${this.config.name}" is not running.`));
        return;
      }
      const id = this.nextId++;
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`MCP "${this.config.name}" timed out on ${method}`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      try {
        this.proc.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
      } catch (err) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(err as Error);
      }
    });
  }

  private rejectAll(err: Error): void {
    for (const [, p] of this.pending) {
      clearTimeout(p.timer);
      p.reject(err);
    }
    this.pending.clear();
  }

  close(): void {
    this.initialized = false;
    this.rejectAll(new Error('MCP client closed'));
    const p = this.proc;
    this.proc = null;
    killProcessTree(p);
  }
}

/**
 * Streamable HTTP / JSON-RPC MCP client (supports modern remote & LAN HTTP MCP servers
 * such as Figma, Canva, Home Assistant, Notion, Zapier, Linear, etc.).
 */
class HttpMcpClient implements McpClientAdapter {
  readonly config: McpServerConfig;
  private initialized = false;
  private sessionId = '';
  private nextId = 1;
  private tools: ExternalMcpToolDef[] = [];
  private lastError = '';
  private connectPromise: Promise<void> | null = null;

  constructor(config: McpServerConfig) {
    this.config = config;
  }

  getStatus() {
    return {
      id: this.config.id,
      name: this.config.name,
      transport: 'http' as McpTransport,
      enabled: this.config.enabled,
      readOnly: Boolean(this.config.readOnly),
      presetId: this.config.presetId,
      setupHint: this.config.setupHint,
      connected: this.initialized,
      toolCount: this.tools.length,
      tools: this.tools.map((t) => t.name),
      lastError: this.lastError || undefined,
    };
  }

  getTools(): ExternalMcpToolDef[] {
    return [...this.tools];
  }

  private buildHeaders(): Record<string, string> {
    const h: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
    };
    if (this.config.bearerToken?.trim()) {
      const tok = this.config.bearerToken.trim();
      h.Authorization = /^Bearer\s+/i.test(tok) ? tok : `Bearer ${tok}`;
    }
    if (this.sessionId) {
      h['Mcp-Session-Id'] = this.sessionId;
    }
    return h;
  }

  private async rpc(method: string, params: Record<string, unknown>, isNotification = false, timeoutMs = 20_000): Promise<unknown> {
    const endpoint = String(this.config.url || '').trim();
    if (!endpoint) throw new Error('HTTP MCP URL is empty.');
    const body: Record<string, unknown> = {
      jsonrpc: '2.0',
      method,
      params,
    };
    if (!isNotification) body.id = this.nextId++;

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: this.buildHeaders(),
        body: JSON.stringify(body),
        signal: ctrl.signal,
      });
      const sid = res.headers.get('mcp-session-id');
      if (sid) this.sessionId = sid;

      if (!res.ok) {
        const errText = (await res.text().catch(() => '')).slice(0, 220);
        throw new Error(`HTTP ${res.status}${errText ? `: ${errText}` : ''}`);
      }
      if (isNotification || res.status === 202 || res.status === 204) return null;

      const ct = (res.headers.get('content-type') || '').toLowerCase();
      const raw = await res.text();
      if (ct.includes('text/event-stream')) {
        // Parse last JSON-RPC data frame from Streamable HTTP SSE reply
        let lastObj: { result?: unknown; error?: { message?: string } } | null = null;
        for (const line of raw.split(/\r?\n/)) {
          const trimmed = line.trim();
          if (!trimmed.startsWith('data:')) continue;
          const payload = trimmed.slice(5).trim();
          if (!payload || payload === '[DONE]') continue;
          try {
            const parsed = JSON.parse(payload) as { result?: unknown; error?: { message?: string } };
            if (parsed && (parsed.result !== undefined || parsed.error)) {
              lastObj = parsed;
            }
          } catch {
            // ignore non-JSON SSE keepalives
          }
        }
        if (!lastObj) return {};
        if (lastObj.error) throw new Error(lastObj.error.message || JSON.stringify(lastObj.error));
        return lastObj.result;
      }

      const parsed = JSON.parse(raw || '{}') as { result?: unknown; error?: { message?: string } };
      if (parsed.error) throw new Error(parsed.error.message || JSON.stringify(parsed.error));
      return parsed.result;
    } finally {
      clearTimeout(timer);
    }
  }

  async connect(): Promise<ExternalMcpToolDef[]> {
    if (!this.config.enabled) return [];
    if (this.initialized) return this.tools;
    if (this.connectPromise) {
      await this.connectPromise;
      return this.tools;
    }
    this.connectPromise = (async () => {
      this.lastError = '';
      this.sessionId = '';
      await this.rpc('initialize', {
        protocolVersion: '2024-11-05',
        capabilities: {},
        clientInfo: { name: 'mr-handy-mcp-hub', version: '0.9.0' },
      });
      await this.rpc('notifications/initialized', {}, true).catch(() => {});
      this.initialized = true;
      const listRes = (await this.rpc('tools/list', {}, false, 15_000)) as {
        tools?: Array<{
          name?: string;
          description?: string;
          inputSchema?: Record<string, unknown>;
          annotations?: { destructiveHint?: boolean };
        }>;
      };
      this.tools = mapRawTools(this.config, listRes?.tools || []);
    })();

    try {
      await this.connectPromise;
      return this.tools;
    } catch (err) {
      this.lastError = String((err as Error)?.message || err);
      this.initialized = false;
      return [];
    } finally {
      this.connectPromise = null;
    }
  }

  async callTool(
    toolName: string,
    args: Record<string, unknown>
  ): Promise<{ output: string; images: Array<{ data: string; mimeType: string }> }> {
    if (!this.initialized) await this.connect();
    if (!this.initialized) {
      throw new Error(this.lastError || `HTTP MCP "${this.config.name}" is not connected.`);
    }
    const res = (await this.rpc('tools/call', { name: toolName, arguments: args || {} }, false, 45_000)) as {
      content?: Array<{ type?: string; text?: string; data?: string; mimeType?: string }>;
      isError?: boolean;
    };
    return parseMcpToolResult(toolName, res);
  }

  close(): void {
    this.initialized = false;
    this.sessionId = '';
  }
}

async function binaryExistsOnPath(bin: string): Promise<string | null> {
  if (!bin) return null;
  try {
    const cmd = process.platform === 'win32' ? 'where.exe' : 'which';
    const { stdout } = await execFileAsync(cmd, [bin], { timeout: 2500, windowsHide: true });
    const first = String(stdout || '')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .find(Boolean);
    return first || null;
  } catch {
    return null;
  }
}

/**
 * Scans local PATH and standard Windows app folders to detect which MCP-capable apps
 * (ArtCraft PhotoCraft/VectorCraft, Blender, GIMP, Inkscape, Krita, Spotify, FFmpeg, Photoshop)
 * are installed on this machine so the UI can show 1-click "Detected ✓" setup badges.
 */
export async function detectInstalledMcpApps(): Promise<DetectedMcpPreset[]> {
  const results = await Promise.all(
    MCP_APP_PRESETS.map(async (preset): Promise<DetectedMcpPreset> => {
      let detectedPath: string | undefined;
      for (const bin of preset.detectBinaries || []) {
        const hit = await binaryExistsOnPath(bin);
        if (hit) {
          detectedPath = hit;
          break;
        }
      }
      if (!detectedPath && preset.detectPaths) {
        for (const p of preset.detectPaths) {
          if (p && fs.existsSync(p)) {
            detectedPath = p;
            break;
          }
        }
      }
      return {
        ...preset,
        detectedInstalled: Boolean(detectedPath),
        detectedPath,
      };
    })
  );
  return results;
}

/**
 * Universal Stdio + Streamable HTTP MCP Server Hub for Mr. Handy.
 * Supports 1-click app presets, encrypted tokens/env vars, Read-Only mode,
 * and smart prompt-based tool routing so attaching large creative suites stays fast.
 */
export class McpHubManager extends EventEmitter {
  private clients = new Map<string, McpClientAdapter>();
  private toolIndex = new Map<string, ExternalMcpToolDef>();

  syncServers(configs: McpServerConfig[]): void {
    const cleanList = Array.isArray(configs) ? configs.slice(0, 16) : [];
    const wantedIds = new Set(cleanList.map((c) => c.id));

    for (const [id, client] of this.clients) {
      if (!wantedIds.has(id)) {
        client.close();
        this.clients.delete(id);
      }
    }

    for (const cfg of cleanList) {
      const existing = this.clients.get(cfg.id);
      const nextTransport: McpTransport = cfg.transport === 'http' || (!cfg.command && cfg.url) ? 'http' : 'stdio';
      const normalized: McpServerConfig = { ...cfg, transport: nextTransport };
      const changed =
        !existing ||
        existing.config.transport !== normalized.transport ||
        existing.config.command !== normalized.command ||
        existing.config.url !== normalized.url ||
        existing.config.bearerToken !== normalized.bearerToken ||
        existing.config.enabled !== normalized.enabled ||
        existing.config.readOnly !== normalized.readOnly ||
        JSON.stringify(existing.config.args) !== JSON.stringify(normalized.args) ||
        JSON.stringify(existing.config.env || {}) !== JSON.stringify(normalized.env || {});
      if (changed) {
        existing?.close();
        this.clients.set(
          normalized.id,
          nextTransport === 'http' ? new HttpMcpClient(normalized) : new StdioMcpClient(normalized)
        );
      }
    }

    this.rebuildIndex();
    void this.connectEnabled();
  }

  async connectEnabled(): Promise<void> {
    const jobs: Promise<unknown>[] = [];
    for (const client of this.clients.values()) {
      if (client.config.enabled) {
        jobs.push(client.connect());
      } else {
        client.close();
      }
    }
    await Promise.allSettled(jobs);
    this.rebuildIndex();
    this.emit('updated', this.listStatus());
  }

  private rebuildIndex(): void {
    this.toolIndex.clear();
    for (const client of this.clients.values()) {
      if (!client.config.enabled) continue;
      for (const t of client.getTools()) {
        this.toolIndex.set(t.qualifiedName, t);
      }
    }
  }

  listStatus() {
    return Array.from(this.clients.values()).map((c) => c.getStatus());
  }

  listTools(): ExternalMcpToolDef[] {
    return Array.from(this.toolIndex.values());
  }

  /**
   * Smart MCP Tool Router:
   * Keeps chat responses fast when large creative suites (e.g. ArtCraft Studio's 99 tools +
   * Spotify + Blender + GitHub) are attached by injecting only the top prompt-relevant tools.
   */
  selectToolsForPrompt(prompt: string, maxTools = 18): ExternalMcpToolDef[] {
    const all = this.listTools();
    if (all.length <= maxTools) return all;

    const lower = String(prompt || '').toLowerCase();
    const tokens = Array.from(new Set(lower.split(/[^a-z0-9]+/).filter((w) => w.length >= 3)));
    const presetKeywordMap = new Map(MCP_APP_PRESETS.map((p) => [p.id, p.keywords]));

    const scored = all.map((tool) => {
      let score = 0;
      const srvLower = tool.serverName.toLowerCase();
      const nameLower = tool.name.toLowerCase();
      const descLower = tool.description.toLowerCase();

      if (lower.includes(srvLower)) score += 12;
      const pKeys = tool.presetId ? presetKeywordMap.get(tool.presetId) || [] : [];
      for (const kw of pKeys) {
        if (lower.includes(kw)) score += 6;
      }
      for (const tok of tokens) {
        if (srvLower.includes(tok)) score += 5;
        if (nameLower.includes(tok)) score += 4;
        if (descLower.includes(tok)) score += 1.5;
      }
      return { tool, score };
    });

    scored.sort((a, b) => b.score - a.score);
    const positive = scored.filter((s) => s.score > 0).slice(0, maxTools).map((s) => s.tool);
    if (positive.length >= Math.min(6, maxTools)) return positive;

    // Include a balanced fallback slice across connected servers so the model still knows what's available
    const seen = new Set(positive.map((t) => t.qualifiedName));
    for (const s of scored) {
      if (positive.length >= maxTools) break;
      if (!seen.has(s.tool.qualifiedName)) {
        seen.add(s.tool.qualifiedName);
        positive.push(s.tool);
      }
    }
    return positive;
  }

  /**
   * Compact 1-paragraph summary of connected MCP servers for system prompt awareness.
   */
  buildConnectedSummary(): string {
    const connected = this.listStatus().filter((s) => s.connected && s.toolCount > 0);
    if (!connected.length) return '';
    const lines = connected.map(
      (s) =>
        `- ${s.name} (${s.toolCount} tools${s.readOnly ? ', read-only' : ''}): ${s.tools.slice(0, 8).join(', ')}${s.tools.length > 8 ? ', …' : ''}`
    );
    return `\nConnected MCP App Servers (prefer these fast native APIs over slow screen-clicking!):\n${lines.join('\n')}`;
  }

  hasTool(qualifiedName: string): boolean {
    return this.toolIndex.has(qualifiedName);
  }

  getTool(qualifiedName: string): ExternalMcpToolDef | undefined {
    return this.toolIndex.get(qualifiedName);
  }

  async callTool(qualifiedName: string, args: Record<string, unknown>): Promise<McpToolCallResult> {
    const def = this.toolIndex.get(qualifiedName);
    if (!def) return { ok: false, output: `Unknown MCP tool: ${qualifiedName}` };
    const client = this.clients.get(def.serverId);
    if (!client) return { ok: false, output: `MCP server not found: ${def.serverName}` };
    if (client.config.readOnly && def.isDestructive) {
      return {
        ok: false,
        output: `Blocked: "${def.serverName}" is set to Read-Only Safe Mode, so destructive tool "${def.name}" was not executed.`,
      };
    }
    try {
      const res = await client.callTool(def.name, args || {});
      return {
        ok: true,
        output: res.output.slice(0, 6000),
        images: res.images.length ? res.images : undefined,
      };
    } catch (err) {
      return { ok: false, output: String((err as Error)?.message || err) };
    }
  }

  shutdown(): void {
    for (const client of this.clients.values()) {
      client.close();
    }
    this.clients.clear();
    this.toolIndex.clear();
  }
}
