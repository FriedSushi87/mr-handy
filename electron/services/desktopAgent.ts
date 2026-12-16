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
    const mcpPath = path.join(os.homedir(), '.gemini', 'config', 'mcp_config.json');
    try {
      if (fs.existsSync(mcpPath)) {
        const cfg = JSON.parse(fs.readFileSync(mcpPath, 'utf8'));
        const wd = cfg?.mcpServers?.['windows-desktop'];
        if (wd?.command && fs.existsSync(wd.command)) {
          return {
            command: wd.command,
            args: Array.isArray(wd.args) ? wd.args : ['serve', '--transport', 'stdio'],
            env: { ...(wd.env || {}), ANONYMIZED_TELEMETRY: 'false' },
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
        args: ['serve', '--transport', 'stdio'],
        env: { ANONYMIZED_TELEMETRY: 'false' },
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

export function shutdownDesktopAgent(): void {
  sharedMcpClient.close();
}

export interface DesktopAgentRunResult {
  status: 'completed' | 'error';
  summary: string;
  tierUsed: string;
  stepsExecuted: number;
  lastScreenshotDataUrl?: string;
}

/**
 * Runs a real, direct autonomous Windows desktop agent using Gemini 4 Hydrogen/Neon + windows-mcp.exe!
 */
export async function runDirectDesktopAgent(options: {
  apiKey: string;
  task: string;
  complexity: 'fast' | 'advanced';
  preferredModel?: 'gemini-4-neon' | 'gemini-4-hydrogen';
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

  // Filter out destructive registry/control-status noise if not needed, keep full desktop toolset
  const functionDeclarations = tools.map((t) => ({
    name: t.name,
    description: (t.description || `Windows desktop tool ${t.name}`).slice(0, 500),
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
          text: `Execute this task on the user's Windows PC right now using the Windows MCP tools:\n\n"${options.task}"\n\nStrict Execution Rules:\n- FAST & DIRECT: Do NOT insert long Wait delays (keep Wait <= 2 seconds unless an installer is actively running). When opening a Steam Store page or URL, prefer PowerShell \`Start-Process\` with direct URIs (for example \`Start-Process "steam://openurl/https://store.steampowered.com/search/?term=..."\`) so it lands directly on the Store without misclicking Library!\n- ACCURACY FIRST: Distinguish carefully between Store vs Library, and verify exact titles. NEVER report success if the wrong game, wrong tab, or wrong page is shown—take a visual Snapshot/Screenshot to confirm the exact requested target, and honestly report if an exact match doesn't exist.\n- Be concise in your final summary because it will be spoken back to the user.`,
        },
      ],
    },
  ];

  let stepsExecuted = 0;
  let lastScreenshotDataUrl: string | undefined;
  const maxSteps = 12;

  for (let step = 0; step < maxSteps; step++) {
    const response = await ai.models.generateContent({
      model,
      contents,
      config: {
        systemInstruction:
          'You are Aura’s autonomous Windows desktop control agent (powered by windows-mcp). Actually perform the requested actions step by step using the provided tools, inspect UI coordinates carefully via Snapshot/Screenshot before clicking, and stop once the user’s goal is achieved.',
        tools: [{ functionDeclarations }],
      },
    });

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

    for (const call of calls) {
      const toolName = call.name || '';
      const toolArgs = (call.args || {}) as Record<string, unknown>;
      stepsExecuted++;
      options.onProgress?.(`Step ${stepsExecuted}: ${toolName}(${JSON.stringify(toolArgs).slice(0, 80)})`);

      try {
        const toolOut = await sharedMcpClient.callTool(toolName, toolArgs);
        responseParts.push({
          functionResponse: {
            name: toolName,
            response: {
              ok: !toolOut.isError,
              output: toolOut.text.slice(0, 12000),
            },
          },
        });
        // Attach any screenshots returned by windows-mcp so Gemini visually sees the UI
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
}
