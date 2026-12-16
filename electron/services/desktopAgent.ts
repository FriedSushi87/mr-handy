import { screen } from 'electron';
import { ChildProcessWithoutNullStreams, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';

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

  private resolveServerCommand(): { command: string; args: string[]; env: Record<string, string> } {
    const withFastArgs = (baseArgs: string[]): string[] => {
      const filtered = baseArgs.filter((a) => a !== '--control' && a !== '--no-control');
      if (!filtered.includes('serve')) filtered.unshift('serve');
      filtered.push('--no-control');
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
    if (fs.existsSync(defaultExe)) {
      return {
        command: defaultExe,
        args: ['serve', '--transport', 'stdio', '--no-control'],
        env: {
          ANONYMIZED_TELEMETRY: 'false',
          WINDOWS_MCP_CONTROL: 'false',
        },
      };
    }

    throw new Error(
      'windows-mcp.exe was not found on this PC. Install windows-mcp or configure windows-desktop in ~/.gemini/config/mcp_config.json.'
    );
  }

  async ensureConnected(): Promise<McpToolDef[]> {
    if (this.initialized && this.proc && !this.proc.killed && this.cachedTools.length > 0) {
      return this.cachedTools;
    }
    this.close();

    const { command, args, env } = this.resolveServerCommand();
    this.proc = spawn(command, args, {
      env: { ...process.env, ...env },
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });

    const rl = readline.createInterface({ input: this.proc.stdout, crlfDelay: Infinity });
    rl.on('line', (line) => {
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

    this.proc.on('exit', () => {
      this.initialized = false;
      for (const [, p] of this.pending) {
        clearTimeout(p.timer);
        p.reject(new Error('windows-mcp process exited unexpectedly'));
      }
      this.pending.clear();
    });

    await this.request('initialize', {
      protocolVersion: '2024-11-05',
      capabilities: {},
      clientInfo: { name: 'aura-desktop-agent', version: '1.1.0' },
    });

    this.notify('notifications/initialized', {});

    const listRes = (await this.request('tools/list', {})) as { tools?: McpToolDef[] };
    this.cachedTools = Array.isArray(listRes?.tools) ? listRes.tools : [];
    this.initialized = true;
    return this.cachedTools;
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
    const res = (await this.request('tools/call', { name, arguments: args }, 60000)) as {
      content?: Array<{ type?: string; text?: string; data?: string; mimeType?: string }>;
      isError?: boolean;
    };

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
    if (this.proc && !this.proc.killed) {
      try {
        this.proc.kill();
      } catch {
        // ignore
      }
    }
    this.proc = null;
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
  return true;
}

export function prewarmDesktopAgent(): void {
  void sharedMcpClient.ensureConnected().catch(() => {
    // Non-fatal if windows-mcp is not installed yet
  });
}

export function shutdownDesktopAgent(): void {
  activeAbortReason = 'App shutting down';
  sharedMcpClient.close();
}

export interface DesktopAgentRunResult {
  status: 'completed' | 'aborted' | 'error';
  summary: string;
  tierUsed: string;
  stepsExecuted: number;
  lastScreenshotDataUrl?: string;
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
  onProgress?: (msg: string) => void;
}): Promise<DesktopAgentRunResult> {
  const model =
    options.preferredModel || (options.complexity === 'advanced' ? 'gemini-4-neon' : 'gemini-4-neon');
  const tierLabel =
    model === 'gemini-4-neon'
      ? 'Direct Windows-MCP • Gemini 4 Neon'
      : 'Direct Windows-MCP • Gemini 4 Hydrogen';

  const tools = await sharedMcpClient.ensureConnected();
  if (!tools.length) {
    throw new Error('windows-mcp connected but exposed 0 tools.');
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

  const functionDeclarations = activeTools.map((t) => ({
    name: t.name,
    description: (t.description || `Windows desktop tool ${t.name}`).slice(0, 420),
    parameters: sanitizeSchemaForGemini(t.inputSchema),
  }));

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

  const ai = new genaiMod.GoogleGenAI({ apiKey: options.apiKey });

  const contents: Array<Record<string, unknown>> = [
    {
      role: 'user',
      parts: [
        {
          text: `Execute this task on the user's Windows PC as FAST and DIRECTLY as possible using the Windows MCP tools:\n\n"${options.task}"\n\nSkydive-Speed Execution Rules:\n- INSTANT DIRECT NAVIGATION FIRST: For ANY website, subreddit, YouTube search, or Steam Store page, skip clicking through menus and immediately call PowerShell \`Start-Process\`! Examples:\n  • Subreddit: \`Start-Process "https://www.reddit.com/r/AmItheAsshole/"\`\n  • Steam Store: \`Start-Process "steam://openurl/https://store.steampowered.com/search/?term=..."\`\n  • Any website/URL: \`Start-Process "https://..."\`\n  Once \`Start-Process\` returns OK for a direct URL/subreddit/app launch, you do NOT need extra confirmation screenshots unless the user asked you to read or click something inside the page!\n- NO SLOW WAITS OR REDUNDANT SNAPSHOTS: Never call Wait > 1 second unless an installer is running. If you only need to focus an app or navigate, don't take a full Snapshot first—use \`App(mode='switch')\` + \`Shortcut\` / \`Type\` directly. When inspecting UI, prefer fast \`Screenshot\` or scoped \`Snapshot\` over full multi-monitor crawls.\n- LIVE STEERING: If the user sends a [LIVE USER STEERING] update mid-task, obey it immediately.\n- ACCURACY: Distinguish Store vs Library, verify exact titles when searching inside apps, and finish immediately once done with a crisp 1-sentence summary.`,
        },
      ],
    },
  ];

  activeRunActive = true;
  activeAbortReason = null;
  activeSteeringQueue.length = 0;

  let stepsExecuted = 0;
  let lastScreenshotDataUrl: string | undefined;
  const maxSteps = 14;
  let mouseWatchTimer: NodeJS.Timeout | null = null;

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
          options.onProgress?.('Paused: you grabbed the mouse!');
        }
      } catch {
        // ignore
      }
    }, 160);
  };

  const stopMouseWatch = () => {
    if (mouseWatchTimer) {
      clearInterval(mouseWatchTimer);
      mouseWatchTimer = null;
    }
  };

  try {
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

      startMouseWatch();
      let response;
      try {
        response = await ai.models.generateContent({
          model,
          contents,
          config: {
            thinkingConfig: {
              thinkingLevel: 'low',
            },
            systemInstruction:
              'You are Mr. Handy’s ultra-fast Skydive-speed Windows desktop control agent (powered by windows-mcp). Prefer 1-step direct commands (PowerShell Start-Process for URLs/subreddits/search pages/Steam URIs, direct shortcuts, FileSystem) over slow multi-step clicking. Take screenshots only when clicking unknown UI. Immediately obey any [LIVE USER STEERING] updates and finish in the fewest steps possible.',
            tools: [{ functionDeclarations }],
          },
        });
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
        return {
          status: 'completed',
          summary: (response.text || 'Completed the desktop task.').trim(),
          tierUsed: tierLabel,
          stepsExecuted,
          lastScreenshotDataUrl,
        };
      }

      const responseParts: Array<Record<string, unknown>> = [];
      let fastDirectUrlLaunched = '';

      for (const call of calls) {
        if (activeAbortReason) break;

        const toolName = call.name || '';
        const toolArgs = (call.args || {}) as Record<string, unknown>;
        stepsExecuted++;
        options.onProgress?.(`Step ${stepsExecuted}: ${toolName}(${JSON.stringify(toolArgs).slice(0, 72)})`);

        try {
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
          for (const img of toolOut.images.slice(0, 1)) {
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
          tierUsed: tierLabel,
          stepsExecuted,
          lastScreenshotDataUrl,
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
      status: 'completed',
      summary: `Executed ${stepsExecuted} desktop steps toward your request. Check your screen to confirm the final state.`,
      tierUsed: tierLabel,
      stepsExecuted,
      lastScreenshotDataUrl,
    };
  } finally {
    stopMouseWatch();
    activeRunActive = false;
    activeAbortReason = null;
    activeSteeringQueue.length = 0;
  }
}
