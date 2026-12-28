import { nativeImage, screen } from 'electron';
import { ChildProcessWithoutNullStreams, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { capturePrimaryScreen } from './router';
import { loadRelevantMicroSkills } from './skillLoader';
import {
  escapeForSendKeys,
  hotkeyToSendKeys,
  isSensitiveUiLabel,
  pasteTextViaClipboard,
  shutdownUiaWorker,
  uiaWorker,
  waitUntilScreenStable,
} from './uiaEngine';

/**
 * Compresses raw MCP PNG screenshots (often 1.5-4MB at 1440p/4K) down to <=1280px wide JPEG (~80KB).
 * Cuts upload time and Gemini vision token encoding latency dramatically.
 */
function compressMcpImageToJpeg(img: { mimeType: string; data: string }): { mimeType: string; data: string } {
  try {
    const rawBuf = Buffer.from(img.data, 'base64');
    let ni = nativeImage.createFromBuffer(rawBuf);
    if (ni.isEmpty()) return img;
    const sz = ni.getSize();
    if (sz.width > 1280) {
      const targetH = Math.max(1, Math.round((sz.height * 1280) / sz.width));
      ni = ni.resize({ width: 1280, height: targetH, quality: 'good' });
    }
    const jpegBuf = ni.toJPEG(74);
    return { mimeType: 'image/jpeg', data: jpegBuf.toString('base64') };
  } catch {
    return img;
  }
}

interface McpToolDef {
  name: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
}

interface PendingReq {
  resolve: (val: unknown) => void;
  reject: (err: Error) => void;
  timer: NodeJS.Timeout;
}

/**
 * Lightweight persistent MCP Stdio JSON-RPC 2.0 Client for windows-mcp.exe
 * Gives Aura direct, real Windows desktop control (App, Click, Type, Shortcut, Snapshot, Screenshot, etc.)
 */
class McpStdioClient {
  private proc: ChildProcessWithoutNullStreams | null = null;
  private nextId = 1;
  private pending = new Map<number, PendingReq>();
  private initialized = false;
  private cachedTools: McpToolDef[] = [];
  private connectPromise: Promise<McpToolDef[]> | null = null;

  private resolveServerCommand(): { command: string; args: string[]; env: Record<string, string> } {
    const withFastArgs = (baseArgs: string[]): string[] => {
      // windows-mcp 0.8.5+ removed --no-control; keep WINDOWS_MCP_CONTROL=false in env for older versions
      const filtered = baseArgs.filter((a) => a !== '--control' && a !== '--no-control');
      if (!filtered.includes('serve')) filtered.unshift('serve');
      return filtered;
    };

    const mcpPath = path.join(os.homedir(), '.gemini', 'config', 'mcp_config.json');
    try {
      if (fs.existsSync(mcpPath)) {
        const cfg = JSON.parse(fs.readFileSync(mcpPath, 'utf8'));
        const wd = cfg?.mcpServers?.['windows-desktop'];
        if (wd?.command && fs.existsSync(wd.command)) {
          return {
            command: wd.command,
            args: withFastArgs(Array.isArray(wd.args) ? wd.args : ['serve', '--transport', 'stdio']),
            env: {
              ...(wd.env || {}),
              ANONYMIZED_TELEMETRY: 'false',
              WINDOWS_MCP_CONTROL: 'false',
            },
          };
        }
      }
    } catch {
      // fall through
    }

    const defaultExe = path.join(os.homedir(), '.local', 'bin', 'windows-mcp.exe');
    if (process.platform === 'win32' && fs.existsSync(defaultExe)) {
      return {
        command: defaultExe,
        args: ['serve', '--transport', 'stdio'],
        env: {
          ANONYMIZED_TELEMETRY: 'false',
          WINDOWS_MCP_CONTROL: 'false',
        },
      };
    }

    if (process.platform === 'linux') {
      return {
        command: 'agent-desktop',
        args: ['mcp'],
        env: {},
      };
    }

    throw new Error(
      process.platform === 'win32'
        ? 'windows-mcp.exe was not found on this PC. Install windows-mcp or configure windows-desktop in ~/.gemini/config/mcp_config.json.'
        : 'Install vercel-labs/agent-desktop (npm install -g agent-desktop) for native Linux desktop control.'
    );
  }

  async ensureConnected(): Promise<McpToolDef[]> {
    if (this.initialized && this.proc && !this.proc.killed && this.cachedTools.length > 0) {
      return this.cachedTools;
    }
    if (this.connectPromise) return this.connectPromise;

    this.connectPromise = (async () => {
      this.close();

      const { command, args, env } = this.resolveServerCommand();
      const spawned = spawn(command, args, {
        env: { ...process.env, ...env },
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
      });
      this.proc = spawned;
      let stderrTail = '';
      spawned.stderr.on('data', (chunk: Buffer | string) => {
        stderrTail = (stderrTail + String(chunk || '')).slice(-320);
      });

      const rl = readline.createInterface({ input: spawned.stdout, crlfDelay: Infinity });
      rl.on('line', (line) => {
        if (this.proc !== spawned) return;
        const trimmed = line.trim();
        if (!trimmed.startsWith('{')) return;
        try {
          const msg = JSON.parse(trimmed) as { id?: number; result?: unknown; error?: { message?: string } };
          if (typeof msg.id === 'number') {
            const p = this.pending.get(msg.id);
            if (p) {
              clearTimeout(p.timer);
              this.pending.delete(msg.id);
              if (msg.error) p.reject(new Error(msg.error.message || 'MCP error'));
              else p.resolve(msg.result);
            }
          }
        } catch {
          // ignore non-JSON log lines
        }
      });

      spawned.on('error', (err) => {
        if (this.proc !== spawned) return;
        this.initialized = false;
        this.proc = null;
        for (const [, p] of this.pending) {
          clearTimeout(p.timer);
          p.reject(new Error(`windows-mcp spawn error: ${err.message}`));
        }
        this.pending.clear();
      });

      spawned.on('exit', (code) => {
        if (this.proc !== spawned) return;
        this.initialized = false;
        this.proc = null;
        const detail = stderrTail.trim().replace(/\s+/g, ' ').slice(-180);
        const msg = detail
          ? `windows-mcp exited (code ${code ?? '?'}): ${detail}`
          : `windows-mcp process exited unexpectedly (code ${code ?? '?'})`;
        for (const [, p] of this.pending) {
          clearTimeout(p.timer);
          p.reject(new Error(msg));
        }
        this.pending.clear();
      });

      await this.request('initialize', {
        protocolVersion: '2024-11-05',
        capabilities: {},
        clientInfo: { name: 'aura-desktop-agent', version: '1.2.0' },
      });

      this.notify('notifications/initialized', {});

      const listRes = (await this.request('tools/list', {})) as { tools?: McpToolDef[] };
      this.cachedTools = Array.isArray(listRes?.tools) ? listRes.tools : [];
      this.initialized = true;
      return this.cachedTools;
    })();

    try {
      return await this.connectPromise;
    } finally {
      this.connectPromise = null;
    }
  }

  private notify(method: string, params: Record<string, unknown>) {
    if (!this.proc?.stdin.writable) return;
    this.proc.stdin.write(JSON.stringify({ jsonrpc: '2.0', method, params }) + '\n');
  }

  private request(method: string, params: Record<string, unknown>, timeoutMs = 45000): Promise<unknown> {
    return new Promise((resolve, reject) => {
      if (!this.proc?.stdin.writable) {
        reject(new Error('MCP process stdin is not writable'));
        return;
      }
      const id = this.nextId++;
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`MCP request "${method}" timed out after ${timeoutMs}ms`));
      }, timeoutMs);

      this.pending.set(id, { resolve, reject, timer });
      this.proc.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
    });
  }

  async callTool(name: string, args: Record<string, unknown>): Promise<{
    text: string;
    images: Array<{ mimeType: string; data: string }>;
    isError?: boolean;
  }> {
    await this.ensureConnected();
    const isAppLaunch = name === 'App' && String(args.mode || '').toLowerCase() === 'launch';
    const timeoutMs = isAppLaunch ? 7000 : name === 'PowerShell' ? 30000 : 15000;

    let res: {
      content?: Array<{ type?: string; text?: string; data?: string; mimeType?: string }>;
      isError?: boolean;
    };
    try {
      res = (await this.request('tools/call', { name, arguments: args }, timeoutMs)) as typeof res;
    } catch (err) {
      if (isAppLaunch && /timed out/i.test(String((err as Error)?.message || err))) {
        return {
          text: `Launch command sent for "${String(args.name || 'app')}" (launcher wrapper did not return within 7s, which is normal for Electron apps like Discord/Steam). Proceed with App(mode="switch") or UIA_Scan.`,
          images: [],
          isError: false,
        };
      }
      throw err;
    }

    const texts: string[] = [];
    const images: Array<{ mimeType: string; data: string }> = [];
    for (const item of res?.content || []) {
      if (item.type === 'text' && item.text) texts.push(item.text);
      else if (item.type === 'image' && item.data) {
        images.push({ mimeType: item.mimeType || 'image/png', data: item.data });
      }
    }

    return {
      text: texts.join('\n').trim() || (images.length ? 'Captured visual output.' : 'Done.'),
      images,
      isError: res?.isError,
    };
  }

  close() {
    this.initialized = false;
    this.cachedTools = [];
    for (const [, p] of this.pending) {
      clearTimeout(p.timer);
      p.reject(new Error('windows-mcp closed'));
    }
    this.pending.clear();
    const p = this.proc;
    this.proc = null;
    if (p) {
      const pid = p.pid;
      try {
        p.kill();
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
  }
}

/**
 * Recursively strips JSON Schema fields not accepted by Gemini functionDeclarations
 */
function sanitizeSchemaForGemini(schema: unknown): Record<string, unknown> {
  if (!schema || typeof schema !== 'object') {
    return { type: 'OBJECT', properties: {} };
  }
  const s = schema as Record<string, unknown>;
  const out: Record<string, unknown> = {};

  // Handle nullable union like anyOf: [{type: 'string'}, {type: 'null'}]
  let source = s;
  if (Array.isArray(s.anyOf)) {
    const nonNull = s.anyOf.find(
      (item) => item && typeof item === 'object' && (item as Record<string, unknown>).type !== 'null'
    );
    if (nonNull && typeof nonNull === 'object') {
      source = { ...s, ...(nonNull as Record<string, unknown>) };
    }
  }

  let typeVal = source.type;
  if (Array.isArray(typeVal)) {
    typeVal = typeVal.find((t) => t !== 'null') || 'string';
  }
  const normalizedType = String(typeVal || 'object').toUpperCase();
  const validTypes = new Set(['OBJECT', 'STRING', 'NUMBER', 'INTEGER', 'BOOLEAN', 'ARRAY']);
  out.type = validTypes.has(normalizedType) ? normalizedType : 'STRING';

  if (typeof source.description === 'string' && source.description) {
    out.description = source.description.slice(0, 400);
  }
  if (Array.isArray(source.enum)) {
    out.enum = source.enum.map(String);
  }
  if (out.type === 'ARRAY') {
    out.items = source.items ? sanitizeSchemaForGemini(source.items) : { type: 'STRING' };
  }
  if (out.type === 'OBJECT') {
    const props: Record<string, unknown> = {};
    const rawProps = (source.properties || {}) as Record<string, unknown>;
    for (const [k, v] of Object.entries(rawProps)) {
      props[k] = sanitizeSchemaForGemini(v);
    }
    out.properties = props;
    if (Array.isArray(source.required)) {
      const validReq = source.required.filter((r) => typeof r === 'string' && r in props);
      if (validReq.length) out.required = validReq;
    }
  }

  return out;
}

const sharedMcpClient = new McpStdioClient();

let activeRunActive = false;
let activeAbortReason: string | null = null;
let activeAbortController: AbortController | null = null;
const activeSteeringQueue: string[] = [];

export function isDesktopAgentRunning(): boolean {
  return activeRunActive;
}

export function steerDesktopAgent(instruction: string): boolean {
  const clean = instruction.trim();
  if (!activeRunActive || !clean) return false;
  activeSteeringQueue.push(clean);
  return true;
}

export function abortDesktopAgent(reason = 'Stopped by user'): boolean {
  if (!activeRunActive) return false;
  activeAbortReason = reason;
  try {
    activeAbortController?.abort();
  } catch {
    // ignore
  }
  return true;
}

export function prewarmDesktopAgent(): void {
  void sharedMcpClient.ensureConnected().catch(() => {
    // Non-fatal if windows-mcp is not installed yet
  });
  void uiaWorker.ensureReady().catch(() => {
    // Non-fatal
  });
}

export function shutdownDesktopAgent(): void {
  activeAbortReason = 'App shutting down';
  sharedMcpClient.close();
  shutdownUiaWorker();
}

/**
 * Prunes older inlineData screenshot blocks from conversation history so only the
 * most recent `maxImages` screenshots remain in active context, preventing vision-token buildup.
 */
function pruneScreenshotHistory(contents: Array<Record<string, unknown>>, maxImages = 2): void {
  const imageRefs: Array<{ parts: Array<Record<string, unknown>>; index: number }> = [];
  for (const msg of contents) {
    const parts = msg.parts;
    if (!Array.isArray(parts)) continue;
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i] as Record<string, unknown>;
      if (p && typeof p === 'object' && p.inlineData) {
        imageRefs.push({ parts: parts as Array<Record<string, unknown>>, index: i });
      }
    }
  }
  if (imageRefs.length <= maxImages) return;
  const toPrune = imageRefs.slice(0, imageRefs.length - maxImages);
  for (const ref of toPrune) {
    ref.parts[ref.index] = { text: '[Earlier screenshot pruned to keep latency low]' };
  }
}

const DESTRUCTIVE_PS_REGEX =
  /\b(Format-Volume|Clear-Disk|Stop-Computer|Restart-Computer|Remove-Item\b[^\n]*(-Recurse|-Force|-r\b|-fo\b)|(?:rm|ri|del|erase)\b[^\n]*(-Recurse|-Force|-r\b|-fo\b|\/s\b|\/f\b)|(?:rd|rmdir)\s+\/s|shutdown\s+\/[sr]|diskpart|bcdedit|reg\s+delete\s+HK(?:LM|CU)|Invoke-Expression|\biex\b|-EncodedCommand|-enc\b)/i;

function isDestructivePowerShell(toolArgs: Record<string, unknown>): boolean {
  const combined = [toolArgs.command, toolArgs.script, toolArgs.code]
    .filter((v) => typeof v === 'string')
    .join('\n');
  return DESTRUCTIVE_PS_REGEX.test(combined);
}

const SENSITIVE_CLICK_REGEX =
  /\b(place order|buy now|complete purchase|confirm purchase|pay now|delete account|permanently delete|erase all|send email|send message)\b/i;

function checkSensitiveClickGate(targetLabel: string, userTask: string): string | null {
  const cleanLabel = String(targetLabel || '').trim();
  if (!cleanLabel) return null;

  const isExplicitSend = /^send$/i.test(cleanLabel);
  if (isExplicitSend && !/\b(send|reply|submit|post|email)\b/i.test(userTask)) {
    return `Blocked by Sensitive-Click Gate: clicking "${cleanLabel}" requires explicit user confirmation first.`;
  }
  if (SENSITIVE_CLICK_REGEX.test(cleanLabel) || isSensitiveUiLabel(cleanLabel)) {
    const taskAuthorized =
      (/\b(buy|order|purchase|checkout|pay)\b/i.test(cleanLabel) &&
        /\b(buy|order|purchase|checkout|pay)\b/i.test(userTask)) ||
      (/\b(delete|erase)\b/i.test(cleanLabel) && /\b(delete|erase|remove)\b/i.test(userTask)) ||
      (/\b(send)\b/i.test(cleanLabel) && /\b(send|email|message)\b/i.test(userTask));
    if (!taskAuthorized) {
      return `Blocked by Sensitive-Click Gate: clicking "${cleanLabel}" is an irreversible/outbound action — ask the user to confirm first.`;
    }
  }
  return null;
}

interface BatchStepArg {
  action: 'click_id' | 'click_text' | 'click_xy' | 'paste' | 'type' | 'hotkey' | 'wait_ms' | 'wait_stable';
  id?: string;
  x?: number;
  y?: number;
  right?: boolean;
  double?: boolean;
  text?: string;
  press_enter?: boolean;
  keys?: string;
  ms?: number;
  allow_focus_change?: boolean;
}

const LOCAL_TURBO_TOOLS = [
  {
    name: 'UIA_Scan',
    description:
      'Ultra-fast (<150ms, 0 vision tokens) Windows UI Automation tree scan of the active foreground window. Returns structured interactive element IDs (e1, e2, ...) with names, types, and centers. Use this BEFORE taking a full Screenshot whenever clicking buttons, menus, tabs, or inputs!',
    parameters: {
      type: 'OBJECT',
      properties: {
        max: { type: 'INTEGER', description: 'Max interactive elements to return (default 80).' },
      },
    },
  },
  {
    name: 'BatchActions',
    description:
      'Executes a sequence of deterministic Windows actions in ONE turn with automatic Focus-Shift Abort Guardrail (halts immediately if an unexpected popup/UAC steals focus) and instant Clipboard Paste for text > 4 chars.',
    parameters: {
      type: 'OBJECT',
      properties: {
        steps: {
          type: 'ARRAY',
          description: 'Ordered list of actions to execute.',
          items: {
            type: 'OBJECT',
            properties: {
              action: {
                type: 'STRING',
                enum: ['click_id', 'click_text', 'click_xy', 'paste', 'type', 'hotkey', 'wait_ms', 'wait_stable'],
              },
              id: { type: 'STRING', description: 'Element ID from UIA_Scan (for click_id).' },
              x: { type: 'INTEGER', description: 'Screen X pixel (for click_xy).' },
              y: { type: 'INTEGER', description: 'Screen Y pixel (for click_xy).' },
              right: { type: 'BOOLEAN', description: 'Right-click instead of left-click.' },
              double: { type: 'BOOLEAN', description: 'Double-click instead of single-click.' },
              text: { type: 'STRING', description: 'Text to paste/type, OR visible control label for click_text.' },
              press_enter: { type: 'BOOLEAN', description: 'Press Enter right after pasting/typing.' },
              keys: { type: 'STRING', description: 'Hotkey like Ctrl+L, Ctrl+V, Enter, Alt+F4, Tab.' },
              ms: { type: 'INTEGER', description: 'Wait duration in ms (max 1000).' },
              allow_focus_change: {
                type: 'BOOLEAN',
                description: 'Set true if this step intentionally opens a menu/popup/dialog so the Focus-Shift guardrail allows it.',
              },
            },
            required: ['action'],
          },
        },
        capture_after: {
          type: 'BOOLEAN',
          description:
            'If true, waits until UI settles (~300-700ms) and attaches a fresh screenshot of the active window monitor right in this response—saves an entire extra Screenshot turn!',
        },
      },
      required: ['steps'],
    },
  },
];

async function executeLocalTurboTool(
  toolName: string,
  toolArgs: Record<string, unknown>,
  userTask: string,
  onProgress?: (msg: string) => void
): Promise<{ ok: boolean; output: string; image?: { mimeType: string; data: string } }> {
  if (toolName === 'UIA_Scan') {
    const max = Math.max(15, Math.min(120, Number(toolArgs.max) || 80));
    const scan = await uiaWorker.scanForegroundUIA(max, true);
    if (!scan.ok) {
      return { ok: false, output: scan.error || 'UIA scan failed' };
    }
    let displayHint = '';
    if (scan.windowRect && scan.windowRect.w > 0) {
      try {
        const allDisplays = screen.getAllDisplays();
        const dipRect =
          typeof screen.screenToDipRect === 'function'
            ? screen.screenToDipRect(null, {
                x: scan.windowRect.x,
                y: scan.windowRect.y,
                width: scan.windowRect.w,
                height: scan.windowRect.h,
              })
            : {
                x: scan.windowRect.x,
                y: scan.windowRect.y,
                width: scan.windowRect.w,
                height: scan.windowRect.h,
              };
        const match = screen.getDisplayMatching(dipRect);
        const idx = Math.max(0, allDisplays.findIndex((d) => d.id === match.id));
        displayHint = ` | Display=[${idx}] (${match.bounds.x},${match.bounds.y} ${match.bounds.width}x${match.bounds.height})`;
      } catch {
        // ignore
      }
    }
    const lines = scan.elements.map(
      (e) => `[${e.id}] ${e.type}${e.name ? ` "${e.name}"` : ''} @(${e.cx},${e.cy})`
    );
    return {
      ok: true,
      output: `Active Window: "${scan.title}" (HWND ${scan.hwnd}${displayHint}) — ${scan.elements.length} elements:\n${lines.join('\n')}`,
    };
  }

  if (toolName === 'BatchActions') {
    const steps = Array.isArray(toolArgs.steps) ? (toolArgs.steps as BatchStepArg[]) : [];
    if (!steps.length) return { ok: false, output: 'No steps provided to BatchActions.' };

    const initialFg = await uiaWorker.getForegroundWindow();
    let expectedHwnd = initialFg.hwnd;
    let expectedTitle = initialFg.title;
    const log: string[] = [];

    for (let i = 0; i < steps.length; i++) {
      if (activeAbortReason) {
        log.push(`Halted at step ${i + 1}: ${activeAbortReason}`);
        break;
      }

      const st = steps[i];
      const prevAllowedFocusChange = i > 0 && Boolean(steps[i - 1]?.allow_focus_change);
      if (i > 0 && expectedHwnd && expectedHwnd !== '0') {
        const curFg = await uiaWorker.getForegroundWindow();
        if (curFg.hwnd && curFg.hwnd !== '0' && curFg.hwnd !== expectedHwnd) {
          if (prevAllowedFocusChange || st.allow_focus_change) {
            expectedHwnd = curFg.hwnd;
            expectedTitle = curFg.title;
          } else {
            const msg = `Focus-Shift Guardrail triggered before step ${i + 1} (${st.action}): foreground window changed from "${expectedTitle}" to "${curFg.title}". Halted remaining steps safely.`;
            onProgress?.(msg);
            log.push(msg);
            return { ok: false, output: log.join('\n') };
          }
        }
      }

      if (st.action === 'click_id') {
        const el = uiaWorker.getCachedElement(String(st.id || ''));
        if (!el) {
          log.push(`Step ${i + 1}: Element "${st.id}" not in last UIA_Scan cache. Call UIA_Scan first.`);
          return { ok: false, output: log.join('\n') };
        }
        const gateErr = checkSensitiveClickGate(el.name, userTask);
        if (gateErr) {
          onProgress?.(gateErr);
          log.push(`Step ${i + 1}: ${gateErr}`);
          return { ok: false, output: log.join('\n') };
        }
        await uiaWorker.clickAt(el.cx, el.cy, { right: st.right, double: st.double });
        log.push(`Step ${i + 1}: Clicked ${el.id} ("${el.name}") at (${el.cx},${el.cy})`);
      } else if (st.action === 'click_text') {
        const queryText = String(st.text || '');
        const preGate = checkSensitiveClickGate(queryText, userTask);
        if (preGate) {
          onProgress?.(preGate);
          log.push(`Step ${i + 1}: ${preGate}`);
          return { ok: false, output: log.join('\n') };
        }
        const found = await uiaWorker.findByText(queryText);
        if (!found.ok || !found.matched) {
          log.push(`Step ${i + 1}: ${found.error || 'click_text failed'}`);
          return { ok: false, output: log.join('\n') };
        }
        const postGate = checkSensitiveClickGate(found.matched.name, userTask);
        if (postGate) {
          onProgress?.(postGate);
          log.push(`Step ${i + 1}: ${postGate}`);
          return { ok: false, output: log.join('\n') };
        }
        await uiaWorker.clickAt(found.matched.cx, found.matched.cy, {
          right: st.right,
          double: st.double,
        });
        log.push(
          `Step ${i + 1}: Found & clicked "${found.matched.name}" (${found.matched.type}) at (${found.matched.cx},${found.matched.cy})`
        );
      } else if (st.action === 'click_xy') {
        const x = Number(st.x);
        const y = Number(st.y);
        if (!Number.isFinite(x) || !Number.isFinite(y)) {
          log.push(`Step ${i + 1}: Invalid click_xy coordinates.`);
          return { ok: false, output: log.join('\n') };
        }
        await uiaWorker.clickAt(x, y, { right: st.right, double: st.double });
        log.push(`Step ${i + 1}: Clicked (${x},${y})`);
      } else if (st.action === 'paste' || st.action === 'type') {
        const text = String(st.text || '');
        if (st.action === 'paste' || text.length > 4) {
          await pasteTextViaClipboard(text, Boolean(st.press_enter));
          log.push(`Step ${i + 1}: Clipboard-pasted ${text.length} chars${st.press_enter ? ' + Enter' : ''}`);
        } else {
          await uiaWorker.sendKeys(escapeForSendKeys(text) + (st.press_enter ? '{ENTER}' : ''));
          log.push(`Step ${i + 1}: Typed "${text}"${st.press_enter ? ' + Enter' : ''}`);
        }
      } else if (st.action === 'hotkey') {
        const expr = hotkeyToSendKeys(String(st.keys || ''));
        if (expr) {
          await uiaWorker.sendKeys(expr);
          log.push(`Step ${i + 1}: Sent hotkey ${st.keys}`);
        }
      } else if (st.action === 'wait_ms') {
        const ms = Math.max(50, Math.min(1000, Number(st.ms) || 250));
        await new Promise((r) => setTimeout(r, ms));
        log.push(`Step ${i + 1}: Waited ${ms}ms`);
      } else if (st.action === 'wait_stable') {
        await waitUntilScreenStable(900);
        log.push(`Step ${i + 1}: Waited until UI settled`);
      }

      // Brief inter-step settle
      if (i < steps.length - 1) {
        await new Promise((r) => setTimeout(r, 65));
      }
    }

    let image: { mimeType: string; data: string } | undefined;
    if (toolArgs.capture_after && !activeAbortReason) {
      await waitUntilScreenStable(320);
      try {
        // Refresh UIA cache & stamp Set-of-Mark (SoM) numbered tags onto the settled screenshot!
        await uiaWorker.scanForegroundUIA(45).catch(() => null);
        const shot = await capturePrimaryScreen(1280, 720, 'cursor');
        const somJpeg = await uiaWorker.annotateJpegWithSetOfMark(
          shot.base64Jpeg,
          shot.displayBounds,
          shot.width,
          shot.height
        );
        image = { mimeType: 'image/jpeg', data: somJpeg };
        log.push(`Captured settled ${shot.displayLabel} screenshot with Set-of-Mark IDs.`);
      } catch {
        // non-fatal
      }
    }

    return { ok: true, output: log.join('\n'), image };
  }

  return { ok: false, output: `Unknown local tool ${toolName}` };
}

export interface DesktopAgentRunResult {
  status: 'completed' | 'aborted' | 'error';
  summary: string;
  tierUsed: string;
  stepsExecuted: number;
  lastScreenshotDataUrl?: string;
  toolTrace?: string[];
}

async function buildInitialUiaContext(preferUiaFirst: boolean): Promise<string> {
  if (!preferUiaFirst) return '';
  try {
    const scan = await Promise.race([
      uiaWorker.scanForegroundUIA(55),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 650)),
    ]);
    if (!scan || !scan.elements?.length) return '';
    const lines = scan.elements
      .slice(0, 45)
      .map((el) => `${el.id} [${el.type}] "${el.name}" (${el.cx},${el.cy})`);
    return `\n\n[LIVE FOREGROUND UIA PRE-SCAN — Window: "${scan.title || 'Active Window'}" | ${lines.length} controls ready for BatchActions(click_id) with 0 vision tokens!]\n${lines.join('\n')}`;
  } catch {
    return '';
  }
}

/**
 * Runs a real, direct autonomous Windows desktop agent using Gemini 4 Hydrogen/Neon + windows-mcp.exe!
 * Supports live mid-task voice steering (`steerDesktopAgent`), double-Esc abort (`abortDesktopAgent`),
 * and jitter-proof mouse-grab takeover (>140px intentional move while AI isn't moving the cursor).
 */
export async function runDirectDesktopAgent(options: {
  apiKey: string;
  task: string;
  complexity: 'fast' | 'advanced';
  preferredModel?: 'gemini-4-neon' | 'gemini-4-hydrogen';
  mouseGrabAbort?: boolean;
  preferUiaFirst?: boolean;
  includeLearnedSkills?: boolean;
  onProgress?: (msg: string) => void;
}): Promise<DesktopAgentRunResult> {
  if (activeRunActive) {
    return {
      status: 'error',
      summary: 'Another desktop control task is already running. Wait for it to finish or double-tap Esc to stop it.',
      tierUsed: 'Desktop Control Guard',
      stepsExecuted: 0,
    };
  }

  // Reserve single-run lock BEFORE async MCP connection so stop/concurrent calls never race!
  activeRunActive = true;
  activeAbortReason = null;
  activeAbortController = new AbortController();
  activeSteeringQueue.length = 0;

  const model =
    options.preferredModel || (options.complexity === 'advanced' ? 'gemini-4-neon' : 'gemini-4-hydrogen');
  const tierLabel =
    model === 'gemini-4-neon'
      ? 'Direct Windows-MCP • Gemini 4 Neon'
      : 'Direct Windows-MCP • Gemini 4 Hydrogen';

  let stepsExecuted = 0;
  let lastScreenshotDataUrl: string | undefined;
  const toolTrace: string[] = [];
  const maxSteps = 28;
  const runStartMs = Date.now();
  const formatTierWithTelemetry = () => {
    const sec = Math.max(0.1, (Date.now() - runStartMs) / 1000).toFixed(1);
    return `${tierLabel} • ${stepsExecuted} step${stepsExecuted === 1 ? '' : 's'} in ${sec}s`;
  };
  let mouseWatchTimer: NodeJS.Timeout | null = null;
  const stopMouseWatch = () => {
    if (mouseWatchTimer) {
      clearInterval(mouseWatchTimer);
      mouseWatchTimer = null;
    }
  };

  try {
    let tools: McpToolDef[] = [];
    try {
      tools = await sharedMcpClient.ensureConnected();
    } catch (err) {
      if (activeAbortReason) {
        return {
          status: 'aborted',
          summary: activeAbortReason,
          tierUsed: tierLabel,
          stepsExecuted: 0,
        };
      }
      // Graceful zero-dependency fallback: run with Mr. Handy's built-in Win32/UIA + Vision tools!
      options.onProgress?.(
        `Using built-in native Windows UIA engine (windows-mcp unavailable: ${String((err as Error)?.message || err).slice(0, 90)})`
      );
      tools = [];
    }
    if (activeAbortReason) {
      return {
        status: 'aborted',
        summary: activeAbortReason,
        tierUsed: tierLabel,
        stepsExecuted: 0,
      };
    }

    // Keep only the high-value core desktop tools to cut token bloat & speed up every LLM turn by ~2x
    const CORE_TOOLS = new Set([
      'PowerShell',
      'App',
      'Click',
      'Type',
      'Shortcut',
      'Scroll',
      'Screenshot',
      'Snapshot',
      'FileSystem',
      'Wait',
      'Clipboard',
      'Process',
    ]);
    const selectedTools = tools.filter((t) => CORE_TOOLS.has(t.name));
    const activeTools = selectedTools.length >= 4 ? selectedTools : tools;

    const functionDeclarations = [
      ...LOCAL_TURBO_TOOLS,
      ...activeTools.map((t) => ({
        name: t.name,
        description: (t.description || `Windows desktop tool ${t.name}`).slice(0, 320),
        parameters: sanitizeSchemaForGemini(t.inputSchema),
      })),
    ];

    const genaiMod = await (Function('return import("@google/genai")')() as Promise<{
      GoogleGenAI: new (opts: Record<string, unknown>) => {
        models: {
          generateContent: (opts: Record<string, unknown>) => Promise<{
            text?: string;
            functionCalls?: Array<{ name?: string; args?: Record<string, unknown> }>;
            candidates?: Array<{ content?: Record<string, unknown> }>;
          }>;
        };
      };
    }>);

    const ai = new genaiMod.GoogleGenAI({
      apiKey: options.apiKey,
      httpOptions: { timeout: 45_000 },
    });

    const dynamicSkills = loadRelevantMicroSkills(options.task, {
      includeLearned: options.includeLearnedSkills !== false,
    });
    const initialUia = await buildInitialUiaContext(options.preferUiaFirst !== false);
    const contents: Array<Record<string, unknown>> = [
      {
        role: 'user',
        parts: [
          {
            text: `Execute this task on the user's Windows PC as FAST and DIRECTLY as possible:\n\n"${options.task}"\n\nMCP Turbo v0.7 Core Playbook:\n1. CLI / URL SHORTCUTS FIRST: For websites, subreddits, Gmail, Steam, or Windows Settings, immediately call PowerShell \`Start-Process\`. For desktop apps, try \`App(mode="switch")\` first before \`launch\`.\n2. UIA + BATCHED ACTIONS SECOND (0 vision tokens!): Use the pre-scanned UIA element IDs below or call \`UIA_Scan\` for interactive IDs (\`e1\`, \`e2\`, ...) and active monitor (\`Display=[i]\`). Chain clicks/paste/hotkeys in ONE \`BatchActions\` call with \`capture_after: true\` to get a settled screenshot in the SAME turn (halves latency!).\n3. VISUAL FALLBACK LAST: Only call \`Screenshot\` when UIA cannot see the target. NEVER call \`Screenshot\` twice in a row, and never wait > 1s.\n4. SAFETY & STEERING: Obey any [LIVE USER STEERING] update immediately. Never execute destructive deletes, outbound email sends, or purchases without explicit confirmation. Finish with a crisp 1-sentence summary.${dynamicSkills}${initialUia}`,
          },
        ],
      },
    ];

    const startMouseWatch = () => {
      if (options.mouseGrabAbort === false) return;
      stopMouseWatch();
      let origin = screen.getCursorScreenPoint();
      // 140px deadzone completely ignores optical gaming mouse micro-jitter (unlike 1-5px triggers!)
      const THRESHOLD_PX = 140;
      mouseWatchTimer = setInterval(() => {
        if (activeAbortReason) return;
      try {
        const cur = screen.getCursorScreenPoint();
        const dist = Math.hypot(cur.x - origin.x, cur.y - origin.y);
        if (dist >= THRESHOLD_PX) {
          activeAbortReason = 'Mouse grabbed by user — you have control!';
          try {
            activeAbortController?.abort();
          } catch {
            // ignore
          }
          options.onProgress?.('Paused: you grabbed the mouse!');
        }
      } catch {
        // ignore
      }
    }, 160);
  };

  const recentToolSigs: string[] = [];
  for (let step = 0; step < maxSteps; step++) {
      if (activeAbortReason) {
        return {
          status: 'aborted',
          summary: activeAbortReason,
          tierUsed: tierLabel,
          stepsExecuted,
          lastScreenshotDataUrl,
        };
      }

      // Inject any live voice steering updates spoken by the user while the previous step ran
      if (activeSteeringQueue.length) {
        const updates = activeSteeringQueue.splice(0, activeSteeringQueue.length);
        const merged = updates.join(' | ');
        options.onProgress?.(`Live steering received: "${merged}"`);
        contents.push({
          role: 'user',
          parts: [
            {
              text: `[LIVE USER STEERING MID-TASK — OBEY IMMEDIATELY]: "${merged}"`,
            },
          ],
        });
      }

      // Keep only the last 2 screenshots in active context so vision encoding latency never snowballs
      pruneScreenshotHistory(contents, 2);

      startMouseWatch();
      let response;
      try {
        const abortPromise = new Promise<never>((_, reject) => {
          if (activeAbortController?.signal.aborted) {
            reject(new Error('ABORTED'));
            return;
          }
          activeAbortController?.signal.addEventListener('abort', () => reject(new Error('ABORTED')), { once: true });
        });
        response = await Promise.race([
          ai.models.generateContent({
            model,
            contents,
            config: {
              thinkingConfig: {
                thinkingLevel: model === 'gemini-4-hydrogen' ? 'minimal' : 'low',
              },
              systemInstruction:
                'You are Mr. Handy’s ultra-fast Skydive-speed Windows desktop control agent (powered by windows-mcp). Prefer 1-step direct commands (PowerShell Start-Process for URLs/subreddits/search pages/Steam URIs, direct shortcuts, FileSystem) over slow multi-step clicking. Take screenshots only when clicking unknown UI. Immediately obey any [LIVE USER STEERING] updates and finish in the fewest steps possible.',
              tools: [{ functionDeclarations }],
            },
          }),
          abortPromise,
        ]);
      } catch (err) {
        if (activeAbortReason) {
          return {
            status: 'aborted',
            summary: activeAbortReason,
            tierUsed: tierLabel,
            stepsExecuted,
            lastScreenshotDataUrl,
          };
        }
        throw err;
      } finally {
        stopMouseWatch();
      }

      if (activeAbortReason) {
        return {
          status: 'aborted',
          summary: activeAbortReason,
          tierUsed: tierLabel,
          stepsExecuted,
          lastScreenshotDataUrl,
        };
      }

      const candidateContent = response.candidates?.[0]?.content;
      if (candidateContent) {
        contents.push(candidateContent);
      }

      const calls = response.functionCalls || [];
      if (!calls.length) {
        const cleanText = String(response.text || '').trim();
        if (!cleanText && !candidateContent) {
          return {
            status: 'error',
            summary: 'Desktop control model returned an empty response without completing the task.',
            tierUsed: formatTierWithTelemetry(),
            stepsExecuted,
            lastScreenshotDataUrl,
          };
        }
        return {
          status: 'completed',
          summary: cleanText || 'Completed the desktop task.',
          tierUsed: formatTierWithTelemetry(),
          stepsExecuted,
          lastScreenshotDataUrl,
          toolTrace,
        };
      }

      const responseParts: Array<Record<string, unknown>> = [];
      let fastDirectUrlLaunched = '';
      let tookScreenshotThisTurn = false;

      for (const call of calls) {
        if (activeAbortReason) break;

        const toolName = call.name || '';
        const toolArgs = (call.args || {}) as Record<string, unknown>;
        // Atomic-Agent-style Loop Detector: catch identical 3x repeated actions and force a new strategy!
        const sig = `${toolName}:${JSON.stringify(toolArgs).slice(0, 180)}`;
        recentToolSigs.push(sig);
        if (recentToolSigs.length > 6) recentToolSigs.shift();
        const isStuckLoop =
          recentToolSigs.length >= 3 &&
          recentToolSigs[recentToolSigs.length - 1] === recentToolSigs[recentToolSigs.length - 2] &&
          recentToolSigs[recentToolSigs.length - 2] === recentToolSigs[recentToolSigs.length - 3];
        if (isStuckLoop) {
          options.onProgress?.(`Loop detector paused repeated ${toolName} — pivoting strategy…`);
          responseParts.push({
            functionResponse: {
              name: toolName,
              response: {
                ok: false,
                loopDetected: true,
                note: `LOOP DETECTOR: You called ${toolName} with identical arguments 3 times in a row. Do NOT repeat it again—try a completely different approach (Snapshot/UIA/Shortcut/PowerShell) or explain what is blocking you to the user.`,
              },
            },
          });
          continue;
        }
        stepsExecuted++;
        const traceEntry = `${toolName}(${JSON.stringify(toolArgs).slice(0, 110)})`;
        if (toolName !== 'Wait' && toolName !== 'Screenshot') toolTrace.push(traceEntry);
        options.onProgress?.(`Step ${stepsExecuted}: ${toolName}(${JSON.stringify(toolArgs).slice(0, 72)})`);

        try {
          // Intercept slow Wait calls and settle dynamically in <= 1s
          if (toolName === 'Wait') {
            const reqSec = Number(toolArgs.duration || toolArgs.seconds || 1);
            const capMs = Math.max(150, Math.min(1000, Math.round(reqSec * 1000)));
            await waitUntilScreenStable(capMs);
            responseParts.push({
              functionResponse: {
                name: toolName,
                response: { ok: true, output: `UI settled (capped at ${capMs}ms max).` },
              },
            });
            continue;
          }

          // Prevent redundant back-to-back Screenshot calls in the same turn
          if (toolName === 'Screenshot') {
            if (tookScreenshotThisTurn) {
              responseParts.push({
                functionResponse: {
                  name: toolName,
                  response: { ok: true, output: 'Skipped duplicate Screenshot in same turn — use the screenshot already captured or UIA_Scan.' },
                },
              });
              continue;
            }
            tookScreenshotThisTurn = true;
          }

          if (toolName === 'UIA_Scan' || toolName === 'BatchActions') {
            const localRes = await executeLocalTurboTool(toolName, toolArgs, options.task, options.onProgress);
            responseParts.push({
              functionResponse: {
                name: toolName,
                response: {
                  ok: localRes.ok,
                  output: localRes.output.slice(0, 12000),
                },
              },
            });
            if (localRes.image) {
              lastScreenshotDataUrl = `data:${localRes.image.mimeType};base64,${localRes.image.data}`;
              responseParts.push({
                inlineData: {
                  mimeType: localRes.image.mimeType,
                  data: localRes.image.data,
                },
              });
            }
            continue;
          }

          // Hard Destructive Action Guardrail for PowerShell
          if (toolName === 'PowerShell' && isDestructivePowerShell(toolArgs)) {
            responseParts.push({
              functionResponse: {
                name: toolName,
                response: {
                  ok: false,
                  error:
                    'Blocked by Safety Guardrail: destructive PowerShell command (delete/format/reboot) requires explicit user confirmation first.',
                },
              },
            });
            continue;
          }

          const toolOut = await sharedMcpClient.callTool(toolName, toolArgs);
          if (
            step === 0 &&
            calls.length === 1 &&
            toolName === 'PowerShell' &&
            !toolOut.isError
          ) {
            const cmdStr = String(toolArgs.command || '');
            const urlMatch = cmdStr.match(/Start-Process\s+["']?((?:https?|steam|ms-settings):\/\/[^\s"']+|ms-settings:[^\s"']+)/i);
            if (urlMatch) {
              const needsFollowupAction =
                /\b(click|toggle|turn on|turn off|disable|enable|change|download|install|buy|add to cart|post|comment|type|fill|login|sign in|read|tell me what)\b/i.test(
                  options.task
                );
              if (!needsFollowupAction) {
                fastDirectUrlLaunched = urlMatch[1];
              }
            }
          }
          responseParts.push({
            functionResponse: {
              name: toolName,
              response: {
                ok: !toolOut.isError,
                output: toolOut.text.slice(0, 12000),
              },
            },
          });
          for (const rawImg of toolOut.images.slice(0, 1)) {
            const img = compressMcpImageToJpeg(rawImg);
            lastScreenshotDataUrl = `data:${img.mimeType};base64,${img.data}`;
            responseParts.push({
              inlineData: {
                mimeType: img.mimeType,
                data: img.data,
              },
            });
          }
        } catch (err) {
          responseParts.push({
            functionResponse: {
              name: toolName,
              response: {
                ok: false,
                error: String((err as Error)?.message || err),
              },
            },
          });
        }
      }

      if (fastDirectUrlLaunched && !activeAbortReason && !activeSteeringQueue.length) {
        return {
          status: 'completed',
          summary: `Opened ${fastDirectUrlLaunched} directly on your PC.`,
          tierUsed: formatTierWithTelemetry(),
          stepsExecuted,
          lastScreenshotDataUrl,
          toolTrace,
        };
      }

      if (activeAbortReason) {
        return {
          status: 'aborted',
          summary: activeAbortReason,
          tierUsed: tierLabel,
          stepsExecuted,
          lastScreenshotDataUrl,
        };
      }

      contents.push({
        role: 'user',
        parts: responseParts,
      });
    }

    return {
      status: 'error',
      summary: `Reached the ${maxSteps}-step desktop control limit (${stepsExecuted} steps executed) without finishing. Check your screen to confirm the current state.`,
      tierUsed: formatTierWithTelemetry(),
      stepsExecuted,
      lastScreenshotDataUrl,
    };
  } finally {
    stopMouseWatch();
    activeRunActive = false;
    activeAbortReason = null;
    activeAbortController = null;
    activeSteeringQueue.length = 0;
  }
}

function toOpenAiSchema(schema: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(schema)) {
    if (k === 'type' && typeof v === 'string') {
      out[k] = v.toLowerCase();
    } else if (v && typeof v === 'object' && !Array.isArray(v)) {
      out[k] = toOpenAiSchema(v as Record<string, unknown>);
    } else {
      out[k] = v;
    }
  }
  return out;
}

/**
 * Direct Windows-MCP Desktop Control powered by OpenRouter / OpenAI (Smart model) when Gemini
 * credits are depleted or External mode is active!
 */
export async function runExternalDesktopAgent(options: {
  baseUrl: string;
  apiKey: string;
  model: string;
  task: string;
  mouseGrabAbort?: boolean;
  preferUiaFirst?: boolean;
  includeLearnedSkills?: boolean;
  onProgress?: (stepMessage: string) => void;
}): Promise<DesktopAgentRunResult> {
  if (activeRunActive) {
    return {
      status: 'error',
      summary: 'Another desktop control task is already running. Wait or double-tap Esc to stop it.',
      tierUsed: 'Desktop Control Guard',
      stepsExecuted: 0,
    };
  }

  activeRunActive = true;
  activeAbortReason = null;
  activeAbortController = new AbortController();
  activeSteeringQueue.length = 0;
  let stepsExecuted = 0;
  let lastScreenshotDataUrl: string | undefined;
  const toolTrace: string[] = [];
  const runStartMs = Date.now();
  let mouseWatchTimer: NodeJS.Timeout | null = null;

  const stopMouseWatch = () => {
    if (mouseWatchTimer) {
      clearInterval(mouseWatchTimer);
      mouseWatchTimer = null;
    }
  };

  const cleanUrl = (options.baseUrl || 'https://openrouter.ai/api/v1').replace(/\/+$/, '');
  const model = (options.model?.trim() || 'anthropic/claude-sonnet-4').replace(/:batch$/i, '');
  const tierLabel = `Direct Windows-MCP • External (${model})`;

  try {
    options.onProgress?.('Connecting to Windows-MCP desktop engine…');
    let mcpTools: McpToolDef[] = [];
    try {
      mcpTools = await sharedMcpClient.ensureConnected();
    } catch (err) {
      if (activeAbortReason) {
        return {
          status: 'aborted',
          summary: activeAbortReason,
          tierUsed: tierLabel,
          stepsExecuted: 0,
        };
      }
      options.onProgress?.(
        `Using built-in native Windows UIA engine (windows-mcp unavailable: ${String((err as Error)?.message || err).slice(0, 90)})`
      );
      mcpTools = [];
    }
    if (activeAbortReason) {
      return {
        status: 'aborted',
        summary: activeAbortReason,
        tierUsed: tierLabel,
        stepsExecuted: 0,
      };
    }

    const oaTurboTools = LOCAL_TURBO_TOOLS.map((t) => ({
      type: 'function',
      function: {
        name: t.name,
        description: t.description,
        parameters: toOpenAiSchema(t.parameters as Record<string, unknown>),
      },
    }));
    const oaTools = [
      ...oaTurboTools,
      ...mcpTools.map((t: McpToolDef) => ({
        type: 'function',
        function: {
          name: t.name,
          description: (t.description || `Windows desktop tool ${t.name}`).slice(0, 320),
          parameters: (t.inputSchema as Record<string, unknown>) || { type: 'object', properties: {} },
        },
      })),
    ];

    const dynamicSkills = loadRelevantMicroSkills(options.task, {
      includeLearned: options.includeLearnedSkills !== false,
    });
    const initialUia = await buildInitialUiaContext(options.preferUiaFirst !== false);
    const messages: Array<Record<string, unknown>> = [
      {
        role: 'system',
        content: `You are Mr. Handy's Windows Desktop Control agent. Prefer PowerShell/App shortcuts and UIA_Scan + BatchActions first, use Screenshot only when needed, never execute destructive deletes/purchases/sends without confirmation, and finish with a crisp 1-sentence summary.${dynamicSkills}${initialUia}`,
      },
      { role: 'user', content: options.task },
    ];

    const startMouseWatch = () => {
    if (options.mouseGrabAbort === false) return;
    stopMouseWatch();
    const origin = screen.getCursorScreenPoint();
    mouseWatchTimer = setInterval(() => {
      if (activeAbortReason) return;
      try {
        const cur = screen.getCursorScreenPoint();
        if (Math.hypot(cur.x - origin.x, cur.y - origin.y) >= 140) {
          activeAbortReason = 'Mouse grabbed by user — you have control!';
          try {
            activeAbortController?.abort();
          } catch {
            // ignore
          }
          options.onProgress?.('Paused: you grabbed the mouse!');
        }
      } catch {
        // ignore
      }
    }, 160);
  };

  for (let step = 0; step < 18; step++) {
      if (activeAbortReason) {
        return {
          status: 'aborted',
          summary: activeAbortReason,
          tierUsed: tierLabel,
          stepsExecuted,
          lastScreenshotDataUrl,
        };
      }
      if (activeSteeringQueue.length) {
        const merged = activeSteeringQueue.splice(0, activeSteeringQueue.length).join(' | ');
        options.onProgress?.(`Live steering received: "${merged}"`);
        messages.push({ role: 'user', content: `[LIVE USER STEERING]: ${merged}` });
      }

      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${options.apiKey}`,
      };
      if (cleanUrl.includes('openrouter.ai')) {
        headers['HTTP-Referer'] = 'https://github.com/FriedSushi87/mr-handy';
        headers['X-Title'] = 'Mr. Handy Assistant';
      }

      startMouseWatch();
      let res: Response;
      try {
        const timeoutId = setTimeout(() => activeAbortController?.abort(), 45_000);
        try {
          res = await fetch(`${cleanUrl}/chat/completions`, {
            method: 'POST',
            headers,
            body: JSON.stringify({
              model,
              messages,
              tools: oaTools,
              tool_choice: 'auto',
              temperature: 0.2,
              max_tokens: 1200,
            }),
            signal: activeAbortController?.signal,
          });
        } finally {
          clearTimeout(timeoutId);
        }
      } catch (err) {
        if (activeAbortReason) {
          return {
            status: 'aborted',
            summary: activeAbortReason,
            tierUsed: tierLabel,
            stepsExecuted,
            lastScreenshotDataUrl,
          };
        }
        throw err;
      } finally {
        stopMouseWatch();
      }

      if (!res.ok) {
        throw new Error(`External Desktop Agent HTTP ${res.status}: ${(await res.text()).slice(0, 220)}`);
      }
      const data = (await res.json()) as {
        choices?: Array<{
          message?: {
            content?: string;
            tool_calls?: Array<{ id?: string; function?: { name?: string; arguments?: string } }>;
          };
        }>;
      };
      const msg = data.choices?.[0]?.message;
      const calls = msg?.tool_calls || [];

      if (!calls.length) {
        const sec = Math.max(0.1, (Date.now() - runStartMs) / 1000).toFixed(1);
        const contentText = (msg?.content || '').trim();
        if (!msg || (!contentText && stepsExecuted === 0)) {
          return {
            status: 'error',
            summary: 'External desktop provider returned an empty response with no tool actions.',
            tierUsed: `${tierLabel} • ${stepsExecuted} steps in ${sec}s`,
            stepsExecuted,
            lastScreenshotDataUrl,
          };
        }
        return {
          status: 'completed',
          summary: contentText || `Completed desktop task in ${stepsExecuted} steps.`,
          tierUsed: `${tierLabel} • ${stepsExecuted} steps in ${sec}s`,
          stepsExecuted,
          lastScreenshotDataUrl,
          toolTrace,
        };
      }

      messages.push({
        role: 'assistant',
        content: msg?.content || '',
        tool_calls: calls,
      });

      let latestImageB64: string | null = null;
      let tookShot = false;

      for (let i = 0; i < calls.length; i++) {
        const tc = calls[i];
        const toolCallId = tc.id || `${tc.function?.name || 'tool'}_${i}`;
        const toolName = tc.function?.name || '';
        if (activeAbortReason || i >= 4) {
          messages.push({
            role: 'tool',
            tool_call_id: toolCallId,
            content: activeAbortReason ? `ABORTED: ${activeAbortReason}` : 'Skipped (max 4 tools per turn).',
          });
          continue;
        }
        let args: Record<string, unknown> = {};
        try {
          args = JSON.parse(tc.function?.arguments || '{}');
        } catch {
          args = {};
        }
        stepsExecuted++;
        if (toolName !== 'Wait' && toolName !== 'Screenshot') {
          toolTrace.push(`${toolName}(${JSON.stringify(args).slice(0, 110)})`);
        }
        options.onProgress?.(`Step ${stepsExecuted}: ${toolName}(${JSON.stringify(args).slice(0, 70)})`);

        try {
          if (toolName === 'Wait') {
            const capMs = Math.max(150, Math.min(1000, Math.round((Number(args.duration || args.seconds) || 1) * 1000)));
            await waitUntilScreenStable(capMs);
            messages.push({ role: 'tool', tool_call_id: toolCallId, content: `UI settled (${capMs}ms max).` });
            continue;
          }
          if (toolName === 'Screenshot' && tookShot) {
            messages.push({ role: 'tool', tool_call_id: toolCallId, content: 'Skipped duplicate Screenshot in same turn.' });
            continue;
          }
          if (toolName === 'Screenshot') tookShot = true;

          if (toolName === 'UIA_Scan' || toolName === 'BatchActions') {
            const localRes = await executeLocalTurboTool(toolName, args, options.task, options.onProgress);
            if (localRes.image) {
              latestImageB64 = localRes.image.data;
              lastScreenshotDataUrl = `data:${localRes.image.mimeType};base64,${localRes.image.data}`;
            }
            messages.push({ role: 'tool', tool_call_id: toolCallId, content: localRes.output.slice(0, 5000) });
            continue;
          }

          if (toolName === 'PowerShell' && isDestructivePowerShell(args)) {
            messages.push({
              role: 'tool',
              tool_call_id: toolCallId,
              content: 'Blocked by Safety Guardrail: destructive PowerShell command requires explicit user confirmation.',
            });
            continue;
          }

          const out = await sharedMcpClient.callTool(toolName, args);
          if (out.images.length) {
            const img = compressMcpImageToJpeg(out.images[0]);
            latestImageB64 = img.data;
            lastScreenshotDataUrl = `data:${img.mimeType};base64,${img.data}`;
          }
          messages.push({
            role: 'tool',
            tool_call_id: toolCallId,
            content: (out.text || 'OK').slice(0, 4000),
          });
        } catch (err) {
          messages.push({
            role: 'tool',
            tool_call_id: toolCallId,
            content: `ERROR: ${String((err as Error)?.message || err)}`,
          });
        }
      }

      if (latestImageB64 && !activeAbortReason) {
        let kept = 0;
        for (let mIdx = messages.length - 1; mIdx >= 0; mIdx--) {
          if (Array.isArray(messages[mIdx].content)) {
            kept++;
            if (kept >= 2) {
              messages[mIdx].content = '[Earlier screenshot pruned to keep latency low]';
            }
          }
        }
        messages.push({
          role: 'user',
          content: [
            { type: 'text', text: 'Here is the updated desktop screenshot after your action. Continue or finish.' },
            { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${latestImageB64}` } },
          ],
        });
      }
    }

    const sec = Math.max(0.1, (Date.now() - runStartMs) / 1000).toFixed(1);
    return {
      status: 'error',
      summary: `Reached maximum desktop control steps (${stepsExecuted} executed) without completing the task.`,
      tierUsed: `${tierLabel} • ${stepsExecuted} steps in ${sec}s`,
      stepsExecuted,
      lastScreenshotDataUrl,
    };
  } finally {
    stopMouseWatch();
    activeRunActive = false;
    activeAbortReason = null;
    activeAbortController = null;
    activeSteeringQueue.length = 0;
  }
}
