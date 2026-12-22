import { ChildProcessWithoutNullStreams, spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';

export interface McpServerConfig {
  id: string;
  name: string;
  command: string;
  args: string[];
  env?: Record<string, string>;
  enabled: boolean;
}

export interface ExternalMcpToolDef {
  serverId: string;
  serverName: string;
  name: string;
  qualifiedName: string; // e.g. mcp_<serverId>_<toolName>
  description: string;
  inputSchema: Record<string, unknown>;
  requiresConfirmation?: boolean;
}

export interface McpToolCallResult {
  ok: boolean;
  output: string;
  images?: Array<{ data: string; mimeType: string }>;
}

const DESTRUCTIVE_MCP_TOOL_RE =
  /(?:delete|remove|uninstall|install_apk|wipe|format|reboot|factory|reset|shell|write_file|push_file|clear_data)/i;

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

class GenericMcpClient {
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

  getStatus(): {
    id: string;
    name: string;
    enabled: boolean;
    connected: boolean;
    toolCount: number;
    tools: string[];
    lastError?: string;
  } {
    return {
      id: this.config.id,
      name: this.config.name,
      enabled: this.config.enabled,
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
      const cmd = String(this.config.command || '').trim();
      if (!cmd) throw new Error('MCP server command is empty.');

      const spawned = spawn(cmd, Array.isArray(this.config.args) ? this.config.args : [], {
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
        env: { ...process.env, ...(this.config.env || {}) },
      });
      this.proc = spawned;

      // Always drain stderr so Windows pipe buffer never deadlocks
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
      const safeServerSlug = this.config.id.replace(/[^a-zA-Z0-9_]/g, '_').slice(0, 18);
      this.tools = (listRes?.tools || [])
        .filter((t) => Boolean(t?.name))
        .slice(0, 32)
        .map((t) => {
          const rawName = String(t.name);
          const safeToolSlug = rawName.replace(/[^a-zA-Z0-9_]/g, '_').slice(0, 36);
          const requiresConfirmation =
            t.annotations?.destructiveHint === true || DESTRUCTIVE_MCP_TOOL_RE.test(rawName);
          return {
            serverId: this.config.id,
            serverName: this.config.name,
            name: rawName,
            qualifiedName: `mcp_${safeServerSlug}_${safeToolSlug}`,
            description: `[MCP: ${this.config.name}] ${String(t.description || rawName).slice(0, 260)}`,
            inputSchema: t.inputSchema || { type: 'object', properties: {} },
            requiresConfirmation,
          };
        });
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
 * General-purpose Stdio MCP Server Hub for Mr. Handy.
 * Allows users to attach any standard MCP server (Obsidian, GitHub, Filesystem, Notion, etc.)
 * and automatically bridges their tools into Online, External, and Local workflows.
 */
export class McpHubManager extends EventEmitter {
  private clients = new Map<string, GenericMcpClient>();
  private toolIndex = new Map<string, ExternalMcpToolDef>();

  syncServers(configs: McpServerConfig[]): void {
    const cleanList = Array.isArray(configs) ? configs.slice(0, 12) : [];
    const wantedIds = new Set(cleanList.map((c) => c.id));

    for (const [id, client] of this.clients) {
      if (!wantedIds.has(id)) {
        client.close();
        this.clients.delete(id);
      }
    }

    for (const cfg of cleanList) {
      const existing = this.clients.get(cfg.id);
      const changed =
        !existing ||
        existing.config.command !== cfg.command ||
        existing.config.enabled !== cfg.enabled ||
        JSON.stringify(existing.config.args) !== JSON.stringify(cfg.args) ||
        JSON.stringify(existing.config.env || {}) !== JSON.stringify(cfg.env || {});
      if (changed) {
        existing?.close();
        this.clients.set(cfg.id, new GenericMcpClient(cfg));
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
