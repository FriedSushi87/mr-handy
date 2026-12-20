import { app, BrowserWindow } from 'electron';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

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

/**
 * API-Driven Infinite Visual Stage ("War Room") with Named Project Boards.
 * - Supports multiple saved project boards (e.g. "Default Board", "Mr. Handy Dev", "PC Upgrade").
 * - Persists all boards automatically to `%APPDATA%/.../warroom-board.json` across restarts.
 * - Exposes a local-only HTTP API (127.0.0.1:17890) so Builder scripts can push updates live.
 */
export class WarRoomManager {
  private win: BrowserWindow | null = null;
  private filePath: string;
  private boards: WarRoomBoard[] = [];
  private activeBoardId = 'default';
  private server: http.Server | null = null;
  private readonly port = 17890;

  constructor() {
    const dir = app.getPath('userData');
    fs.mkdirSync(dir, { recursive: true });
    this.filePath = path.join(dir, 'warroom-board.json');
    this.load();
    this.startLocalApi();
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
          // Migrate legacy flat cards[] array cleanly into Default Board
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
    try {
      fs.writeFileSync(
        this.filePath,
        JSON.stringify(
          {
            activeBoardId: this.activeBoardId,
            boards: this.boards.slice(0, 25),
          },
          null,
          2
        ),
        'utf8'
      );
    } catch {
      // ignore
    }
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
          let body = '';
          req.on('data', (chunk) => {
            if (body.length < 512_000) body += String(chunk);
          });
          req.on('end', () => {
            try {
              const payload = JSON.parse(body || '{}') as Partial<WarRoomCard> & { boardName?: string };
              if (payload.boardName) this.switchOrCreateBoard(payload.boardName);
              const card = this.pinCard({
                kind: payload.kind || 'html',
                title: payload.title || 'Pinned Item',
                content: payload.content || '',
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
      this.switchOrCreateBoard(boardName.trim());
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
        preload: path.join(__dirname, '..', 'preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
      },
    });

    const htmlPath = path.join(__dirname, '..', '..', '..', 'renderer', 'warroom.html');
    void this.win.loadFile(htmlPath);
    this.win.webContents.once('did-finish-load', () => this.broadcast());
    this.win.on('closed', () => {
      this.win = null;
    });
  }

  list(): WarRoomCard[] {
    return [...this.ensureDefaultBoard().cards];
  }

  createBoard(name: string): WarRoomState {
    const clean = String(name || 'New Project').trim().slice(0, 60) || 'New Project';
    const board: WarRoomBoard = {
      id: crypto.randomUUID(),
      name: clean,
      cards: [],
      updatedAt: Date.now(),
    };
    this.boards.push(board);
    this.activeBoardId = board.id;
    this.save();
    this.broadcast();
    return this.getState();
  }

  switchBoard(boardIdOrName: string): WarRoomState {
    const q = String(boardIdOrName || '').trim().toLowerCase();
    const match = this.boards.find(
      (b) => b.id.toLowerCase() === q || b.name.toLowerCase() === q || b.name.toLowerCase().includes(q)
    );
    if (match) {
      this.activeBoardId = match.id;
      this.save();
      this.broadcast();
    }
    return this.getState();
  }

  switchOrCreateBoard(name: string): WarRoomState {
    const clean = String(name || '').trim();
    if (!clean) return this.getState();
    const existing = this.boards.find((b) => b.name.toLowerCase() === clean.toLowerCase());
    if (existing) {
      this.activeBoardId = existing.id;
      this.save();
      this.broadcast();
      return this.getState();
    }
    return this.createBoard(clean);
  }

  deleteBoard(boardId?: string): WarRoomState {
    const targetId = boardId || this.activeBoardId;
    if (this.boards.length <= 1) {
      this.clear();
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
      this.switchOrCreateBoard(input.boardName.trim());
    }
    const board = this.ensureDefaultBoard();
    const idx = board.cards.length;
    const col = idx % 3;
    const row = Math.floor(idx / 3);
    const defaultW = input.kind === 'widget' ? 420 : 340;
    const defaultH = input.kind === 'widget' ? 320 : 240;

    const card: WarRoomCard = {
      id: crypto.randomUUID(),
      kind: input.kind || 'html',
      title: String(input.title || 'Pinned Card').slice(0, 100),
      content: String(input.content || ''),
      x: typeof input.x === 'number' ? input.x : 60 + col * 380,
      y: typeof input.y === 'number' ? input.y : 60 + row * 290,
      w: typeof input.w === 'number' ? input.w : defaultW,
      h: typeof input.h === 'number' ? input.h : defaultH,
      createdAt: Date.now(),
    };
    board.cards.push(card);
    if (board.cards.length > 40) board.cards = board.cards.slice(-40);
    board.updatedAt = Date.now();
    this.save();
    this.broadcast();
    return card;
  }

  moveCard(id: string, x: number, y: number): boolean {
    const board = this.ensureDefaultBoard();
    const card = board.cards.find((c) => c.id === id);
    if (!card) return false;
    card.x = Math.round(x);
    card.y = Math.round(y);
    board.updatedAt = Date.now();
    this.save();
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

  clear(): void {
    const board = this.ensureDefaultBoard();
    board.cards = [];
    board.updatedAt = Date.now();
    this.save();
    this.broadcast();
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
