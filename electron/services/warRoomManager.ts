import { app, BrowserWindow, shell } from 'electron';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { atomicWriteFileAsync } from './atomicStore';

export type WarRoomCardKind = 'html' | 'note' | 'image' | 'widget';

export interface WarRoomCard {
  id: string;
  kind: WarRoomCardKind;
  title: string;
  content: string; // HTML, plain text, image dataUrl/URL, or widget srcdoc HTML
  x: number;
  y: number;
  w: number;
  h: number;
  createdAt: number;
}

export interface WarRoomBoard {
  id: string;
  name: string;
  cards: WarRoomCard[];
  updatedAt: number;
}

export interface WarRoomState {
  activeBoardId: string;
  boards: Array<{ id: string; name: string; count: number }>;
  cards: WarRoomCard[];
}

function safeFinite(v: unknown, fallback: number, min: number, max: number): number {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function escapeHtmlAttr(s: string): string {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function isSafeImageSrc(src: string): boolean {
  const s = String(src || '').trim();
  return /^https?:\/\//i.test(s) || /^data:image\/(png|jpe?g|webp|gif|bmp);base64,[A-Za-z0-9+/=]+$/i.test(s);
}

/**
 * API-Driven Infinite Visual Stage ("The Workshop") with Named Project Boards.
 * - Uses a dedicated sandboxed `warroom-preload.js` (zero privileged system IPC exposure)
 * - Authenticated local HTTP API (127.0.0.1:17890) with per-session Bearer token + strict Host/Origin/Content-Type checks
 * - Non-blocking atomic JSON persistence and stable board dropdown ordering
 */
export class WarRoomManager {
  private win: BrowserWindow | null = null;
  private filePath: string;
  private tokenPath: string;
  private boards: WarRoomBoard[] = [];
  private activeBoardId = 'default';
  private server: http.Server | null = null;
  private readonly port = 17890;
  private readonly apiToken: string;

  constructor() {
    const dir = app.getPath('userData');
    fs.mkdirSync(dir, { recursive: true });
    this.filePath = path.join(dir, 'warroom-board.json');
    this.tokenPath = path.join(dir, 'workshop-api-token.txt');
    this.apiToken = crypto.randomBytes(24).toString('hex');
    try {
      fs.writeFileSync(this.tokenPath, this.apiToken, { encoding: 'utf8', mode: 0o600 });
    } catch {
      // ignore
    }
    this.load();
    this.startLocalApi();
  }

  getApiToken(): string {
    return this.apiToken;
  }

  private ensureDefaultBoard(): WarRoomBoard {
    if (!this.boards.length) {
      const def: WarRoomBoard = {
        id: 'default',
        name: 'Default Board',
        cards: [],
        updatedAt: Date.now(),
      };
      this.boards.push(def);
      this.activeBoardId = def.id;
      return def;
    }
    const found = this.boards.find((b) => b.id === this.activeBoardId) || this.boards[0];
    this.activeBoardId = found.id;
    return found;
  }

  private load(): void {
    try {
      if (fs.existsSync(this.filePath)) {
        const parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
        if (Array.isArray(parsed)) {
          this.boards = [
            {
              id: 'default',
              name: 'Default Board',
              cards: parsed.slice(-40),
              updatedAt: Date.now(),
            },
          ];
          this.activeBoardId = 'default';
        } else if (parsed && Array.isArray(parsed.boards) && parsed.boards.length) {
          this.boards = parsed.boards.slice(0, 25).map((b: Partial<WarRoomBoard>) => ({
            id: String(b.id || crypto.randomUUID()),
            name: String(b.name || 'Untitled Board').slice(0, 60),
            cards: Array.isArray(b.cards) ? b.cards.slice(-40) : [],
            updatedAt: Number(b.updatedAt) || Date.now(),
          }));
          this.activeBoardId = String(parsed.activeBoardId || this.boards[0].id);
        }
      }
    } catch {
      this.boards = [];
    }
    this.ensureDefaultBoard();
  }

  private save(): void {
    // Only trim if exceeding 25 boards; preserve dropdown ordering instead of mutating this.boards on every save!
    if (this.boards.length > 25) {
      const keepIds = new Set(
        [...this.boards]
          .sort((a, b) => {
            if (a.id === this.activeBoardId) return -1;
            if (b.id === this.activeBoardId) return 1;
            return (b.updatedAt || 0) - (a.updatedAt || 0);
          })
          .slice(0, 25)
          .map((b) => b.id)
      );
      this.boards = this.boards.filter((b) => keepIds.has(b.id));
    }
    void atomicWriteFileAsync(
      this.filePath,
      JSON.stringify({ activeBoardId: this.activeBoardId, boards: this.boards }, null, 2)
    );
  }

  getState(): WarRoomState {
    const active = this.ensureDefaultBoard();
    return {
      activeBoardId: active.id,
      boards: this.boards.map((b) => ({
        id: b.id,
        name: b.name,
        count: b.cards.length,
      })),
      cards: [...active.cards],
    };
  }

  private broadcast(): void {
    if (this.win && !this.win.isDestroyed()) {
      this.win.webContents.send('warroom:updated', this.getState());
    }
  }

  private startLocalApi(): void {
    try {
      this.server = http.createServer((req, res) => {
        res.setHeader('Content-Type', 'application/json');

        // 1. Prevent DNS rebinding: require localhost Host header
        const host = String(req.headers.host || '').toLowerCase();
        if (host !== `127.0.0.1:${this.port}` && host !== `localhost:${this.port}`) {
          res.statusCode = 403;
          res.end(JSON.stringify({ ok: false, error: 'Forbidden host' }));
          return;
        }

        // 2. Reject cross-site browser requests (CSRF protection)
        if (req.headers.origin) {
          res.statusCode = 403;
          res.end(JSON.stringify({ ok: false, error: 'Cross-origin browser requests are blocked' }));
          return;
        }

        // 3. Require per-session Bearer token (prevents unauthorized local/browser pinning)
        const auth = String(req.headers.authorization || '');
        if (auth !== `Bearer ${this.apiToken}`) {
          res.statusCode = 401;
          res.end(JSON.stringify({ ok: false, error: 'Missing or invalid Bearer token' }));
          return;
        }

        if (req.method === 'GET' && req.url === '/items') {
          res.end(JSON.stringify({ ok: true, ...this.getState() }));
          return;
        }
        if (req.method === 'POST' && req.url === '/clear') {
          this.clear();
          res.end(JSON.stringify({ ok: true }));
          return;
        }
        if (req.method === 'POST' && req.url === '/pin') {
          const ct = String(req.headers['content-type'] || '').toLowerCase();
          if (!ct.includes('application/json')) {
            res.statusCode = 415;
            res.end(JSON.stringify({ ok: false, error: 'Content-Type must be application/json' }));
            return;
          }
          const MAX_BODY = 512_000;
          let size = 0;
          const chunks: Buffer[] = [];
          let aborted = false;

          req.setTimeout(10_000, () => {
            if (aborted) return;
            aborted = true;
            res.statusCode = 408;
            res.end(JSON.stringify({ ok: false, error: 'Request timeout' }));
            req.destroy();
          });

          req.on('data', (chunk: Buffer) => {
            if (aborted) return;
            size += chunk.length;
            if (size > MAX_BODY) {
              aborted = true;
              res.statusCode = 413;
              res.end(JSON.stringify({ ok: false, error: 'Payload too large (max 512KB)' }));
              req.destroy();
              return;
            }
            chunks.push(chunk);
          });
          req.on('end', () => {
            if (aborted) return;
            try {
              const rawBody = Buffer.concat(chunks).toString('utf8');
              const payload = JSON.parse(rawBody || '{}') as Partial<WarRoomCard> & { boardName?: string };
              const card = this.pinCard({
                kind: payload.kind || 'html',
                title: payload.title || 'Pinned Item',
                content: payload.content || '',
                boardName: payload.boardName,
                x: payload.x,
                y: payload.y,
                w: payload.w,
                h: payload.h,
              });
              this.open();
              res.end(JSON.stringify({ ok: true, card }));
            } catch (err) {
              res.statusCode = 400;
              res.end(JSON.stringify({ ok: false, error: String((err as Error)?.message || err) }));
            }
          });
          return;
        }
        res.statusCode = 404;
        res.end(JSON.stringify({ ok: false, error: 'Not found' }));
      });
      this.server.on('error', () => {
        // Ignore if port 17890 is already taken
      });
      this.server.listen(this.port, '127.0.0.1');
    } catch {
      // non-fatal
    }
  }

  open(boardName?: string): void {
    if (boardName && boardName.trim()) {
      this.switchOrCreateBoard(boardName.trim(), false);
    }
    if (this.win && !this.win.isDestroyed()) {
      this.win.show();
      this.win.focus();
      this.broadcast();
      return;
    }

    this.win = new BrowserWindow({
      width: 1180,
      height: 760,
      minWidth: 680,
      minHeight: 460,
      title: 'Mr. Handy — The Workshop',
      backgroundColor: '#090e1a',
      autoHideMenuBar: true,
      webPreferences: {
        preload: path.join(__dirname, '..', 'warroom-preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    });

    const htmlPath = path.join(__dirname, '..', '..', '..', 'renderer', 'warroom.html');
    void this.win.loadFile(htmlPath);
    this.win.on('closed', () => {
      this.win = null;
    });
  }

  list(): WarRoomCard[] {
    return [...this.ensureDefaultBoard().cards];
  }

  createBoard(name: string, quiet = false): WarRoomState {
    if (this.boards.length >= 25) {
      throw new Error('Maximum of 25 Workshop project boards reached. Delete an unused board before creating another.');
    }
    const clean = String(name || 'New Project').trim().slice(0, 60) || 'New Project';
    const board: WarRoomBoard = {
      id: crypto.randomUUID(),
      name: clean,
      cards: [],
      updatedAt: Date.now(),
    };
    this.boards.push(board);
    this.activeBoardId = board.id;
    if (!quiet) {
      this.save();
      this.broadcast();
    }
    return this.getState();
  }

  switchBoard(boardIdOrName: string): WarRoomState {
    const q = String(boardIdOrName || '').trim().toLowerCase();
    if (!q) return this.getState();
    // Exact ID or name match first, then unambiguous substring match
    const match =
      this.boards.find((b) => b.id.toLowerCase() === q) ||
      this.boards.find((b) => b.name.toLowerCase() === q) ||
      this.boards.find((b) => b.name.toLowerCase().includes(q));
    if (match) {
      this.activeBoardId = match.id;
      this.save();
      this.broadcast();
    }
    return this.getState();
  }

  switchOrCreateBoard(name: string, quiet = false): WarRoomState {
    const clean = String(name || '').trim().slice(0, 60);
    if (!clean) return this.getState();
    const existing = this.boards.find((b) => b.name.toLowerCase() === clean.toLowerCase());
    if (existing) {
      this.activeBoardId = existing.id;
      if (!quiet) {
        this.save();
        this.broadcast();
      }
      return this.getState();
    }
    return this.createBoard(clean, quiet);
  }

  deleteBoard(boardId?: string): WarRoomState {
    const targetId = boardId || this.activeBoardId;
    const exists = this.boards.some((b) => b.id === targetId);
    if (!exists) return this.getState();
    // Protect the last surviving board — never wipe its cards on deleteBoard (use explicit clear() instead)
    if (this.boards.length <= 1) {
      return this.getState();
    }
    this.boards = this.boards.filter((b) => b.id !== targetId);
    this.ensureDefaultBoard();
    this.save();
    this.broadcast();
    return this.getState();
  }

  pinCard(input: {
    kind?: WarRoomCardKind;
    title: string;
    content: string;
    boardName?: string;
    x?: number;
    y?: number;
    w?: number;
    h?: number;
  }): WarRoomCard {
    if (input.boardName && input.boardName.trim()) {
      this.switchOrCreateBoard(input.boardName.trim(), true);
    }
    const board = this.ensureDefaultBoard();
    if (board.cards.length >= 40) {
      throw new Error(`Workshop board "${board.name}" is full (max 40 cards). Remove a card or switch boards first.`);
    }
    const idx = board.cards.length;
    const col = idx % 3;
    const row = Math.floor(idx / 3);
    const kind: WarRoomCardKind =
      input.kind === 'note' || input.kind === 'image' || input.kind === 'widget' ? input.kind : 'html';
    const defaultW = kind === 'widget' ? 420 : 340;
    const defaultH = kind === 'widget' ? 320 : 240;

    const card: WarRoomCard = {
      id: crypto.randomUUID(),
      kind,
      title: String(input.title || 'Pinned Card').slice(0, 100),
      content: String(input.content || ''),
      x: safeFinite(input.x, 60 + col * 380, -4000, 8000),
      y: safeFinite(input.y, 60 + row * 290, -4000, 8000),
      w: safeFinite(input.w, defaultW, 220, 1100),
      h: safeFinite(input.h, defaultH, 140, 900),
      createdAt: Date.now(),
    };
    board.cards.push(card);
    board.updatedAt = Date.now();
    this.save();
    this.broadcast();
    return card;
  }

  moveCard(id: string, x: number, y: number): boolean {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
    const board = this.ensureDefaultBoard();
    const card = board.cards.find((c) => c.id === id);
    if (!card) return false;
    card.x = safeFinite(x, card.x, -4000, 8000);
    card.y = safeFinite(y, card.y, -4000, 8000);
    board.updatedAt = Date.now();
    this.save();
    return true;
  }

  resizeCard(id: string, w: number, h: number): boolean {
    if (!Number.isFinite(w) || !Number.isFinite(h)) return false;
    const board = this.ensureDefaultBoard();
    const card = board.cards.find((c) => c.id === id);
    if (!card) return false;
    card.w = safeFinite(w, card.w, 220, 1100);
    card.h = safeFinite(h, card.h, 140, 900);
    board.updatedAt = Date.now();
    this.save();
    return true;
  }

  updateCardContent(id: string, content: string, title?: string): boolean {
    const board = this.ensureDefaultBoard();
    const card = board.cards.find((c) => c.id === id);
    if (!card) return false;
    card.content = String(content ?? '');
    if (title && title.trim()) card.title = title.trim().slice(0, 100);
    board.updatedAt = Date.now();
    this.save();
    this.broadcast();
    return true;
  }

  async exportBoardHtml(): Promise<{ ok: boolean; filePath: string }> {
    const board = this.ensureDefaultBoard();
    const outDir = path.join(os.homedir(), 'Documents', 'MrHandy-Workshop');
    fs.mkdirSync(outDir, { recursive: true });
    const slug =
      board.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 36) || 'workshop';
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const filePath = path.join(outDir, `${slug}-${stamp}.html`);

    const sections = board.cards
      .map((c) => {
        let body = '';
        if (c.kind === 'image') {
          body = isSafeImageSrc(c.content)
            ? `<img src="${escapeHtmlAttr(c.content)}" style="max-width:100%;border-radius:8px"/>`
            : `<p style="opacity:.7">(Blocked unsafe image URL)</p>`;
        } else if (c.kind === 'html' || c.kind === 'widget') {
          // Isolate both HTML cards and Widgets inside sandboxed iframes (zero file:// XSS!)
          const h = c.kind === 'widget' ? c.h : Math.max(220, Math.min(600, c.h || 280));
          const wrappedDoc =
            c.kind === 'widget'
              ? c.content
              : `<!doctype html><html><head><meta charset="utf-8"><style>body{margin:10px;background:#0f172a;color:#e2e8f0;font-family:'Segoe UI',system-ui,sans-serif;font-size:13px;line-height:1.45}table{border-collapse:collapse;width:100%}th,td{border:1px solid #334155;padding:6px 8px;text-align:left}pre{background:#020617;padding:8px;border-radius:6px;overflow:auto}</style></head><body>${c.content}</body></html>`;
          body = `<iframe sandbox="${c.kind === 'widget' ? 'allow-scripts' : ''}" srcdoc="${escapeHtmlAttr(wrappedDoc)}" style="width:100%;height:${h}px;border:1px solid #334155;border-radius:8px;background:#0b1220"></iframe>`;
        } else {
          body = `<pre style="white-space:pre-wrap;font-family:inherit;margin:0">${escapeHtmlAttr(c.content)}</pre>`;
        }
        return `<section style="background:#0f172a;border:1px solid #334155;border-radius:12px;padding:16px;margin-bottom:16px"><h2 style="margin:0 0 10px;font-size:16px;color:#38bdf8">${escapeHtmlAttr(c.title)} <small style="opacity:.6;font-size:11px">[${escapeHtmlAttr(c.kind)}]</small></h2><div>${body}</div></section>`;
      })
      .join('\n');

    const html = `<!doctype html><html><head><meta charset="utf-8"><title>Mr. Handy Workshop — ${escapeHtmlAttr(board.name)}</title></head><body style="background:#060a14;color:#e2e8f0;font-family:'Segoe UI',system-ui,sans-serif;max-width:960px;margin:28px auto;padding:0 18px"><h1>🛠 Mr. Handy Workshop — ${escapeHtmlAttr(board.name)}</h1><p style="opacity:.7;font-size:13px">Exported ${new Date().toLocaleString()} • ${board.cards.length} item(s)</p>${sections || '<p>No cards on this board.</p>'}</body></html>`;
    await fs.promises.writeFile(filePath, html, 'utf8');
    await shell.openPath(filePath);
    return { ok: true, filePath };
  }

  async openBuildsFolder(): Promise<boolean> {
    const outDir = path.join(os.homedir(), 'Documents', 'MrHandy-Builds');
    fs.mkdirSync(outDir, { recursive: true });
    await shell.openPath(outDir);
    return true;
  }

  removeCard(id: string): boolean {
    const board = this.ensureDefaultBoard();
    const before = board.cards.length;
    board.cards = board.cards.filter((c) => c.id !== id);
    if (board.cards.length !== before) {
      board.updatedAt = Date.now();
      this.save();
      this.broadcast();
      return true;
    }
    return false;
  }

  clear(boardId?: string): boolean {
    const board = boardId
      ? this.boards.find((b) => b.id === boardId)
      : this.ensureDefaultBoard();
    if (!board) return false;
    board.cards = [];
    board.updatedAt = Date.now();
    this.save();
    this.broadcast();
    return true;
  }

  shutdown(): void {
    try {
      this.server?.close();
    } catch {
      // ignore
    }
    if (this.win && !this.win.isDestroyed()) {
      this.win.close();
    }
  }
}
