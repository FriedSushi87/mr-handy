import { app } from 'electron';
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import { atomicWriteFileAsync } from './atomicStore';

export type MemoryCategory = 'preference' | 'project' | 'note';
export type MemoryStatus = 'confirmed' | 'suggested';
export type MemoryTier = 'core' | 'archival';

export interface UserProfileDefaults {
  location: string;
  browser: string;
  musicService: string;
  units: string;
  editor: string;
}

export interface MemoryEntry {
  id: string;
  title: string;
  category: MemoryCategory;
  details: string;
  status: MemoryStatus;
  updatedAt: number;
  tier?: MemoryTier;
  validAt?: number;
  invalidAt?: number | null;
  supersededBy?: string;
}

export interface ReconcileFactInput {
  action: 'ADD' | 'UPDATE' | 'DELETE' | 'NOOP';
  title: string;
  category?: MemoryCategory;
  details?: string;
  targetTitleOrId?: string;
  tier?: MemoryTier;
  status?: MemoryStatus;
}

interface SqliteDbLike {
  exec: (sql: string) => void;
  prepare: (sql: string) => {
    run: (...args: unknown[]) => unknown;
    all: (...args: unknown[]) => Array<Record<string, unknown>>;
  };
}

function escapeMdCell(s: string): string {
  return String(s || '')
    .replace(/\|/g, '\\|')
    .replace(/\r?\n/g, ' ')
    .trim();
}

/**
 * Structured, file-backed persistent memory for Mr. Handy.
 * - Isolated JSON loading (`memories.json` and `profile.json` never wipe each other)
 * - Atomic async persistence mirrored to `memory.md`
 * - Protects confirmed preferences/projects from being evicted by unapproved suggestions
 */
export class MemoryStore extends EventEmitter {
  private dirPath: string;
  private jsonPath: string;
  private profilePath: string;
  private tombstonePath: string;
  private mdPath: string;
  private sqliteDb: SqliteDbLike | null = null;
  private items: MemoryEntry[] = [];
  private deletedIds: Record<string, number> = {};
  private profileTimestamps: Partial<Record<keyof UserProfileDefaults, number>> = {};
  private profile: UserProfileDefaults = {
    location: '',
    browser: '',
    musicService: '',
    units: '°F / mph',
    editor: '',
  };

  constructor(customDir?: string) {
    super();
    this.dirPath = customDir || path.join(app.getPath('userData'), 'memory');
    this.jsonPath = path.join(this.dirPath, 'memories.json');
    this.profilePath = path.join(this.dirPath, 'profile.json');
    this.tombstonePath = path.join(this.dirPath, 'memories-tombstones.json');
    this.mdPath = path.join(this.dirPath, 'memory.md');
    this.initSqliteIndex();
    this.load();
  }

  private initSqliteIndex(): void {
    try {
      // Built-in Node 22.5+ / Node 24 in-memory SQLite FTS5 index (backed durably by atomic memories.json + memory.md):
      // Zero Windows file-lock issues, <1ms startup, full FTS5 BM25 ranking, graceful JS fallback if unavailable.
      const mod = require('node:sqlite') as { DatabaseSync?: new (p: string) => SqliteDbLike };
      if (!mod?.DatabaseSync) return;
      const db = new mod.DatabaseSync(':memory:');
      db.exec(`
        CREATE VIRTUAL TABLE IF NOT EXISTS memories_fts USING fts5(
          id UNINDEXED,
          title,
          category,
          details,
          tier UNINDEXED,
          is_active UNINDEXED
        );
      `);
      this.sqliteDb = db;
    } catch {
      this.sqliteDb = null;
    }
  }

  private rebuildSqliteIndex(): void {
    if (!this.sqliteDb) return;
    try {
      this.sqliteDb.exec('DELETE FROM memories_fts;');
      const ins = this.sqliteDb.prepare(
        'INSERT INTO memories_fts (id, title, category, details, tier, is_active) VALUES (?, ?, ?, ?, ?, ?)'
      );
      for (const m of this.items) {
        ins.run(
          m.id,
          m.title,
          m.category,
          m.details,
          m.tier || 'core',
          m.invalidAt ? '0' : '1'
        );
      }
    } catch {
      // Non-fatal; fallback search still works
    }
  }

  getMemoryDir(): string {
    try {
      fs.mkdirSync(this.dirPath, { recursive: true });
    } catch {
      // ignore
    }
    return this.dirPath;
  }

  private load(): void {
    try {
      fs.mkdirSync(this.dirPath, { recursive: true });
    } catch {
      // ignore
    }

    // Isolated load #1: memories.json
    try {
      if (fs.existsSync(this.jsonPath)) {
        const parsed = JSON.parse(fs.readFileSync(this.jsonPath, 'utf8'));
        if (Array.isArray(parsed)) {
          this.items = parsed
            .filter((x) => x && typeof x.title === 'string')
            .map((x) => ({
              id: String(x.id || crypto.randomUUID()),
              title: String(x.title).trim().slice(0, 90),
              category:
                x.category === 'preference' || x.category === 'project' ? x.category : 'note',
              details: String(x.details || '').trim().slice(0, 1200),
              status: x.status === 'suggested' ? 'suggested' : 'confirmed',
              updatedAt: Number(x.updatedAt) || Date.now(),
              tier: x.tier === 'archival' ? ('archival' as MemoryTier) : ('core' as MemoryTier),
              validAt: Number(x.validAt) || Number(x.updatedAt) || Date.now(),
              invalidAt: typeof x.invalidAt === 'number' ? x.invalidAt : null,
              supersededBy: typeof x.supersededBy === 'string' ? x.supersededBy : undefined,
            }));
        }
      }
    } catch {
      this.items = [];
    }

    // Isolated load #2: profile.json (corrupt profile NEVER wipes memories!)
    try {
      if (fs.existsSync(this.profilePath)) {
        const p = JSON.parse(fs.readFileSync(this.profilePath, 'utf8'));
        if (p && typeof p === 'object') {
          this.profile = {
            location: String(p.location || '').trim().slice(0, 80),
            browser: String(p.browser || '').trim().slice(0, 40),
            musicService: String(p.musicService || '').trim().slice(0, 40),
            units: String(p.units || '°F / mph').trim().slice(0, 24),
            editor: String(p.editor || '').trim().slice(0, 40),
          };
          if (p._timestamps && typeof p._timestamps === 'object') {
            this.profileTimestamps = { ...p._timestamps };
          }
        }
      }
    } catch {
      // Keep default profile
    }

    // Isolated load #3: deletion tombstones (prevents deleted memories resurrecting on sync!)
    try {
      if (fs.existsSync(this.tombstonePath)) {
        const rawT = JSON.parse(fs.readFileSync(this.tombstonePath, 'utf8'));
        if (rawT && typeof rawT === 'object') {
          const cutoff = Date.now() - 90 * 86_400_000;
          for (const [k, v] of Object.entries(rawT as Record<string, unknown>)) {
            const ts = Number(v);
            if (k && Number.isFinite(ts) && ts > cutoff) this.deletedIds[k] = ts;
          }
        }
      }
    } catch {
      this.deletedIds = {};
    }

    if (this.hydrateProfileFromItems()) {
      this.save();
    } else {
      this.rebuildSqliteIndex();
    }
  }

  private hydrateProfileFromItems(): boolean {
    let hydrated = false;
    for (const m of this.items) {
      if (m.status !== 'confirmed' || m.category !== 'preference') continue;
      const lowT = m.title.toLowerCase();
      if (!this.profile.location && /^(?:user\s+|my\s+)?(?:location|city|hometown|weather location)$/i.test(lowT)) {
        const cleanLoc = m.details
          .replace(/^user\s+(?:is\s+located\s+in|lives\s+in)\s+/i, '')
          .replace(/\.$/, '')
          .trim();
        if (cleanLoc) {
          this.profile.location = cleanLoc.slice(0, 80);
          hydrated = true;
        }
      }
      if (!this.profile.browser && /^(?:preferred\s+|default\s+|my\s+)?browser$/i.test(lowT)) {
        const bMatch = m.details.match(/\b(Firefox|Chrome|Edge|Brave|Arc|Opera|Vivaldi)\b/i);
        if (bMatch) {
          this.profile.browser = bMatch[1];
          hydrated = true;
        }
      }
      if (!this.profile.musicService && /^(?:preferred\s+|default\s+|my\s+)?(?:music|music service|streaming service)$/i.test(lowT)) {
        const mMatch = m.details.match(/\b(Spotify|YouTube Music|YouTube|Apple Music|Amazon Music)\b/i);
        if (mMatch) {
          this.profile.musicService = mMatch[1];
          hydrated = true;
        }
      }
    }
    return hydrated;
  }

  getProfile(): UserProfileDefaults {
    return { ...this.profile };
  }

  getProfileTimestamps(): Partial<Record<keyof UserProfileDefaults, number>> {
    return { ...this.profileTimestamps };
  }

  getDeletedIds(): Record<string, number> {
    return { ...this.deletedIds };
  }

  updateProfile(patch: Partial<UserProfileDefaults>): UserProfileDefaults {
    const now = Date.now();
    if (patch.location !== undefined) {
      this.profile.location = String(patch.location).trim().slice(0, 80);
      this.profileTimestamps.location = now;
    }
    if (patch.browser !== undefined) {
      this.profile.browser = String(patch.browser).trim().slice(0, 40);
      this.profileTimestamps.browser = now;
    }
    if (patch.musicService !== undefined) {
      this.profile.musicService = String(patch.musicService).trim().slice(0, 40);
      this.profileTimestamps.musicService = now;
    }
    if (patch.units !== undefined) {
      this.profile.units = String(patch.units).trim().slice(0, 24);
      this.profileTimestamps.units = now;
    }
    if (patch.editor !== undefined) {
      this.profile.editor = String(patch.editor).trim().slice(0, 40);
      this.profileTimestamps.editor = now;
    }
    this.save();
    this.emit('updated');
    return this.getProfile();
  }

  private trimItemsWithPriority(): void {
    if (this.items.length <= 60) return;
    // Always protect confirmed preferences/projects over unapproved suggestions & stale notes
    const score = (m: MemoryEntry) => {
      if (m.status === 'suggested') return 0;
      if (m.category === 'preference') return 3;
      if (m.category === 'project') return 2;
      return 1;
    };
    this.items.sort((a, b) => {
      const sDiff = score(b) - score(a);
      return sDiff !== 0 ? sDiff : b.updatedAt - a.updatedAt;
    });
    this.items = this.items.slice(0, 60);
  }

  private save(): void {
    this.trimItemsWithPriority();
    void atomicWriteFileAsync(this.jsonPath, JSON.stringify(this.items, null, 2));
    void atomicWriteFileAsync(
      this.profilePath,
      JSON.stringify({ ...this.profile, _timestamps: this.profileTimestamps }, null, 2)
    );
    void atomicWriteFileAsync(this.tombstonePath, JSON.stringify(this.deletedIds, null, 2));

    const grouped: Record<MemoryCategory, MemoryEntry[]> = {
      preference: [],
      project: [],
      note: [],
    };
    for (const item of this.items) {
      if (item.status === 'suggested') continue;
      grouped[item.category].push(item);
    }

    const sections: string[] = ['# Mr. Handy Persistent Memory\n'];
    const profRows: string[] = [];
    if (this.profile.location) profRows.push(`| Location | ${escapeMdCell(this.profile.location)} |`);
    if (this.profile.browser) profRows.push(`| Preferred Browser | ${escapeMdCell(this.profile.browser)} |`);
    if (this.profile.musicService) profRows.push(`| Music Service | ${escapeMdCell(this.profile.musicService)} |`);
    if (this.profile.units) profRows.push(`| Units | ${escapeMdCell(this.profile.units)} |`);
    if (this.profile.editor) profRows.push(`| Code Editor | ${escapeMdCell(this.profile.editor)} |`);
    if (profRows.length) {
      sections.push('## User Profile & Defaults', '| Setting | Value |', '|---|---|', ...profRows, '');
    }
    const labels: Array<[MemoryCategory, string]> = [
      ['preference', '## Preferences'],
      ['project', '## Active Projects'],
      ['note', '## Notes & Context'],
    ];
    for (const [cat, heading] of labels) {
      if (!grouped[cat].length) continue;
      sections.push(heading);
      for (const m of grouped[cat]) {
        sections.push(`- **${escapeMdCell(m.title)}**: ${escapeMdCell(m.details)}`);
      }
      sections.push('');
    }
    void atomicWriteFileAsync(this.mdPath, sections.join('\n'));
  }

  list(includeSuperseded = false): MemoryEntry[] {
    const filtered = includeSuperseded ? this.items : this.items.filter((m) => !m.invalidAt);
    return [...filtered].sort((a, b) => {
      if (a.status !== b.status) return a.status === 'suggested' ? -1 : 1;
      return b.updatedAt - a.updatedAt;
    });
  }

  /**
   * Mem0 + Graphiti-style fact reconciliation (ADD / UPDATE / DELETE / NOOP).
   * On UPDATE, marks the superseded fact with `invalidAt` + `supersededBy` instead of erasing history!
   */
  reconcileFact(input: ReconcileFactInput): { applied: boolean; action: string; entry?: MemoryEntry } {
    const action = input.action || 'NOOP';
    const cleanTitle = String(input.title || '').trim().slice(0, 90);
    const cleanDetails = String(input.details || '').trim().slice(0, 1200);
    if (action === 'NOOP' || !cleanTitle) {
      return { applied: false, action: 'NOOP' };
    }
    if (action === 'DELETE') {
      const ok = this.remove(input.targetTitleOrId || cleanTitle);
      return { applied: ok, action: 'DELETE' };
    }

    const cat: MemoryCategory =
      input.category === 'preference' || input.category === 'project' ? input.category : 'note';
    const tier: MemoryTier = input.tier === 'archival' ? 'archival' : 'core';
    const status: MemoryStatus = input.status === 'suggested' ? 'suggested' : 'confirmed';

    const targetKey = String(input.targetTitleOrId || cleanTitle).trim().toLowerCase();
    const existingActive = this.items.find(
      (m) => !m.invalidAt && (m.id.toLowerCase() === targetKey || m.title.toLowerCase() === targetKey)
    );

    if (action === 'ADD') {
      if (
        existingActive &&
        existingActive.details.trim().toLowerCase() === cleanDetails.toLowerCase()
      ) {
        return { applied: false, action: 'NOOP', entry: { ...existingActive } };
      }
      if (!existingActive) {
        const now = Date.now();
        const created: MemoryEntry = {
          id: crypto.randomUUID(),
          title: cleanTitle,
          category: cat,
          details: cleanDetails,
          status,
          updatedAt: now,
          tier,
          validAt: now,
          invalidAt: null,
        };
        delete this.deletedIds[cleanTitle.toLowerCase()];
        this.items.unshift(created);
        this.save();
        this.rebuildSqliteIndex();
        this.emit('updated');
        return { applied: true, action: 'ADD', entry: { ...created } };
      }
      // Existing active entry with different details -> fall through to Graphiti temporal UPDATE
    }

    // UPDATE with Graphiti-style temporal invalidation (validAt / invalidAt / supersededBy)
    const now = Date.now();
    const newId = crypto.randomUUID();
    if (existingActive) {
      if (existingActive.details.trim().toLowerCase() === cleanDetails.toLowerCase()) {
        return { applied: false, action: 'NOOP', entry: { ...existingActive } };
      }
      existingActive.invalidAt = now;
      existingActive.supersededBy = newId;
      existingActive.tier = 'archival';
    }
    const replacement: MemoryEntry = {
      id: newId,
      title: cleanTitle,
      category: cat,
      details: cleanDetails,
      status,
      updatedAt: now,
      tier,
      validAt: now,
      invalidAt: null,
    };
    delete this.deletedIds[cleanTitle.toLowerCase()];
    this.items.unshift(replacement);
    this.save();
    this.rebuildSqliteIndex();
    this.emit('updated');
    return { applied: true, action: 'UPDATE', entry: { ...replacement } };
  }

  /**
   * Hybrid Archival Search powered by SQLite FTS5 (when available) + BM25-weighted token fallback.
   * Excludes temporally invalidated (superseded) facts by default unless `includeSuperseded: true`.
   */
  searchArchival(
    query: string,
    opts?: { includeSuperseded?: boolean; limit?: number }
  ): Array<MemoryEntry & { score: number }> {
    const clean = String(query || '').trim();
    const limit = Math.max(1, Math.min(25, Number(opts?.limit) || 8));
    const includeSuperseded = Boolean(opts?.includeSuperseded);
    if (!clean) {
      return this.list(includeSuperseded)
        .slice(0, limit)
        .map((m) => ({ ...m, score: 1 }));
    }

    const byId = new Map(this.items.map((m) => [m.id, m]));
    const hits = new Map<string, number>();

    // 1. SQLite FTS5 MATCH (fast indexed search)
    if (this.sqliteDb) {
      const ftsTokens = clean
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, ' ')
        .split(/\s+/)
        .filter((t) => t.length >= 2)
        .slice(0, 8);
      if (ftsTokens.length) {
        const ftsExpr = ftsTokens.map((t) => `${t}*`).join(' OR ');
        try {
          const rows = this.sqliteDb
            .prepare(
              `SELECT id, bm25(memories_fts) AS rank FROM memories_fts WHERE memories_fts MATCH ? ${
                includeSuperseded ? '' : "AND is_active = '1'"
              } ORDER BY rank LIMIT ?`
            )
            .all(ftsExpr, limit * 2);
          for (const row of rows) {
            const id = String(row.id || '');
            const rank = Number(row.rank);
            if (id && byId.has(id)) {
              hits.set(id, Math.max(0.5, 10 - (Number.isFinite(rank) ? rank : 0)));
            }
          }
        } catch {
          // fall through to JS BM25
        }
      }
    }

    // 2. Pure-TypeScript BM25/token scoring (always runs to enrich/backstop SQLite)
    const qTokens = clean
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((t) => t.length >= 2);
    for (const m of this.items) {
      if (!includeSuperseded && m.invalidAt) continue;
      const titleLow = m.title.toLowerCase();
      const detLow = m.details.toLowerCase();
      const catLow = m.category.toLowerCase();
      let score = hits.get(m.id) || 0;
      if (titleLow.includes(clean.toLowerCase())) score += 6;
      if (detLow.includes(clean.toLowerCase())) score += 4;
      for (const tok of qTokens) {
        if (titleLow.includes(tok)) score += 2.5;
        if (detLow.includes(tok)) score += 1.4;
        if (catLow.includes(tok)) score += 0.8;
      }
      if (score > 0) hits.set(m.id, score);
    }

    return Array.from(hits.entries())
      .map(([id, score]) => {
        const entry = byId.get(id)!;
        return { ...entry, score: +score.toFixed(2) };
      })
      .filter((e) => includeSuperseded || !e.invalidAt)
      .sort((a, b) => b.score - a.score || b.updatedAt - a.updatedAt)
      .slice(0, limit);
  }

  /**
   * Sleep-time compaction: prunes old superseded entries beyond 60 entries so disk & index stay tiny.
   */
  compactArchivalHistory(maxSuperseded = 60): number {
    const superseded = this.items
      .filter((m) => Boolean(m.invalidAt))
      .sort((a, b) => (b.invalidAt || 0) - (a.invalidAt || 0));
    if (superseded.length <= maxSuperseded) return 0;
    const dropIds = new Set(superseded.slice(maxSuperseded).map((m) => m.id));
    this.items = this.items.filter((m) => !dropIds.has(m.id));
    this.save();
    this.rebuildSqliteIndex();
    return dropIds.size;
  }

  approve(id: string): MemoryEntry | null {
    const found = this.items.find((m) => m.id === id);
    if (!found) return null;
    found.status = 'confirmed';
    found.updatedAt = Date.now();
    this.hydrateProfileFromItems();
    this.save();
    this.emit('updated');
    return { ...found };
  }

  upsert(input: {
    id?: string;
    title: string;
    category?: MemoryCategory;
    details: string;
    status?: MemoryStatus;
  }): MemoryEntry {
    const cleanTitle = String(input.title || 'Untitled Memory').trim().slice(0, 90);
    const cleanDetails = String(input.details || '').trim().slice(0, 1200);
    const cat: MemoryCategory =
      input.category === 'preference' || input.category === 'project' ? input.category : 'note';
    const nextStatus: MemoryStatus = input.status === 'suggested' ? 'suggested' : 'confirmed';

    // Route ONLY explicit preference defaults (strict exact title match) into User Profile
    // so projects/notes like "NAS IP address" or "Browser extension" are NEVER hijacked!
    if (nextStatus === 'confirmed' && !input.id && cat === 'preference') {
      const tLow = cleanTitle.toLowerCase();
      if (/^(?:user\s+|my\s+)?(?:location|city|hometown|weather location|home location)$/i.test(tLow)) {
        this.profile.location = cleanDetails.slice(0, 80);
        this.save();
        this.emit('updated');
        return {
          id: 'profile-location',
          title: 'User Profile → Location',
          category: 'preference',
          details: this.profile.location,
          status: 'confirmed',
          updatedAt: Date.now(),
        };
      }
      if (/^(?:preferred\s+|default\s+|my\s+)?browser$/i.test(tLow)) {
        this.profile.browser = cleanDetails.slice(0, 40);
        this.save();
        this.emit('updated');
        return {
          id: 'profile-browser',
          title: 'User Profile → Browser',
          category: 'preference',
          details: this.profile.browser,
          status: 'confirmed',
          updatedAt: Date.now(),
        };
      }
      if (/^(?:preferred\s+|default\s+|my\s+)?(?:music|music service|streaming service)$/i.test(tLow)) {
        this.profile.musicService = cleanDetails.slice(0, 40);
        this.save();
        this.emit('updated');
        return {
          id: 'profile-music',
          title: 'User Profile → Music Service',
          category: 'preference',
          details: this.profile.musicService,
          status: 'confirmed',
          updatedAt: Date.now(),
        };
      }
    }

    let existing: MemoryEntry | undefined;
    if (input.id) {
      existing = this.items.find((m) => m.id === input.id);
    }
    if (!existing) {
      existing = this.items.find((m) => m.title.toLowerCase() === cleanTitle.toLowerCase());
    }

    if (existing) {
      existing.title = cleanTitle;
      existing.category = cat;
      existing.details = cleanDetails;
      if (nextStatus === 'confirmed') existing.status = 'confirmed';
      existing.updatedAt = Date.now();
      this.save();
      this.emit('updated');
      return { ...existing };
    }

    const created: MemoryEntry = {
      id: crypto.randomUUID(),
      title: cleanTitle,
      category: cat,
      details: cleanDetails,
      status: nextStatus,
      updatedAt: Date.now(),
    };
    delete this.deletedIds[cleanTitle.toLowerCase()];
    this.items.unshift(created);
    this.save();
    this.emit('updated');
    return { ...created };
  }

  remove(idOrTitle: string): boolean {
    const q = String(idOrTitle || '').trim().toLowerCase();
    if (!q) return false;
    const now = Date.now();
    const removedItems = this.items.filter(
      (m) => m.id.toLowerCase() === q || m.title.toLowerCase() === q
    );
    if (removedItems.length) {
      const removedIds = new Set(removedItems.map((m) => m.id));
      for (const rm of removedItems) {
        this.deletedIds[rm.id] = now;
        this.deletedIds[rm.title.toLowerCase()] = now;
      }
      this.items = this.items.filter((m) => !removedIds.has(m.id));
      this.save();
      this.emit('updated');
      return true;
    }
    const matches = this.items.filter((m) => m.title.toLowerCase().includes(q));
    if (matches.length === 1) {
      this.deletedIds[matches[0].id] = now;
      this.deletedIds[matches[0].title.toLowerCase()] = now;
      this.items = this.items.filter((m) => m.id !== matches[0].id);
      this.save();
      this.emit('updated');
      return true;
    }
    return false;
  }

  search(query?: string): MemoryEntry[] {
    const q = String(query || '').trim().toLowerCase();
    if (!q) return this.list();
    return this.list().filter(
      (m) =>
        m.title.toLowerCase().includes(q) ||
        m.details.toLowerCase().includes(q) ||
        m.category.toLowerCase().includes(q)
    );
  }

  /**
   * Bidirectional last-write-wins (LWW) merge for Android/Companion synchronization.
   * Preserves local entries and updates/inserts incoming entries strictly when newer.
   */
  mergeFromRemote(input: {
    profile?: Partial<UserProfileDefaults>;
    profileTimestamps?: Partial<Record<keyof UserProfileDefaults, number>>;
    memories?: Array<Partial<MemoryEntry>>;
    deletedIds?: Record<string, number>;
  }): { mergedCount: number; profileUpdated: boolean } {
    let profileUpdated = false;
    let mergedCount = 0;

    // 1. Merge incoming deletion tombstones first
    if (input.deletedIds && typeof input.deletedIds === 'object') {
      for (const [k, rawTs] of Object.entries(input.deletedIds)) {
        const delTs = Number(rawTs);
        if (!k || !Number.isFinite(delTs)) continue;
        if ((this.deletedIds[k] || 0) < delTs) {
          this.deletedIds[k] = delTs;
        }
        const before = this.items.length;
        this.items = this.items.filter(
          (m) => !((m.id === k || m.title.toLowerCase() === k.toLowerCase()) && m.updatedAt < delTs)
        );
        if (this.items.length !== before) mergedCount += 1;
      }
    }

    // 2. Merge Profile fields with per-field timestamps (never let stale remote profile overwrite newer local!)
    if (input.profile && typeof input.profile === 'object') {
      const fields: Array<keyof UserProfileDefaults> = ['location', 'browser', 'musicService', 'units', 'editor'];
      for (const k of fields) {
        const val = input.profile[k];
        if (typeof val !== 'string' || !val.trim() || val.trim() === this.profile[k]) continue;
        const localTs = Number(this.profileTimestamps[k] || 0);
        const remoteTs = Number(input.profileTimestamps?.[k] || 0);
        // Only overwrite non-empty local profile if remote explicitly has a newer timestamp (or local is blank)
        const localIsBlank = !this.profile[k];
        if (localIsBlank || (remoteTs > 0 && remoteTs > localTs)) {
          this.profile[k] = val.trim().slice(0, k === 'location' ? 80 : 40);
          this.profileTimestamps[k] = remoteTs || Date.now();
          profileUpdated = true;
        }
      }
    }

    // 3. Merge memories respecting deletion tombstones
    if (Array.isArray(input.memories)) {
      for (const raw of input.memories.slice(0, 60)) {
        if (!raw || typeof raw.title !== 'string' || !raw.title.trim()) continue;
        const cleanTitle = raw.title.trim().slice(0, 90);
        const cleanDetails = String(raw.details || '').trim().slice(0, 1200);
        const cat: MemoryCategory =
          raw.category === 'preference' || raw.category === 'project' ? raw.category : 'note';
        const status: MemoryStatus = raw.status === 'suggested' ? 'suggested' : 'confirmed';
        const updatedAt = Number(raw.updatedAt) || Date.now();
        const delTs = Math.max(
          raw.id ? Number(this.deletedIds[raw.id] || 0) : 0,
          Number(this.deletedIds[cleanTitle.toLowerCase()] || 0)
        );
        if (delTs > 0 && updatedAt <= delTs) {
          continue; // Deleted more recently — do not resurrect!
        }

        const existing =
          (raw.id ? this.items.find((m) => m.id === raw.id) : undefined) ||
          this.items.find((m) => m.title.toLowerCase() === cleanTitle.toLowerCase());

        if (existing) {
          if (updatedAt > existing.updatedAt) {
            existing.title = cleanTitle;
            existing.category = cat;
            existing.details = cleanDetails;
            if (status === 'confirmed') existing.status = 'confirmed';
            existing.updatedAt = updatedAt;
            mergedCount += 1;
          }
        } else {
          this.items.unshift({
            id: String(raw.id || crypto.randomUUID()),
            title: cleanTitle,
            category: cat,
            details: cleanDetails,
            status,
            updatedAt,
          });
          mergedCount += 1;
        }
      }
    }

    if (mergedCount > 0 || profileUpdated) {
      this.save();
      this.emit('updated');
    }
    return { mergedCount, profileUpdated };
  }

  buildCompactInjection(maxChars = 900): string {
    const lines: string[] = [];
    let used = 0;

    const profParts: string[] = [];
    if (this.profile.location) profParts.push(`Location=${this.profile.location}`);
    if (this.profile.browser) profParts.push(`Browser=${this.profile.browser}`);
    if (this.profile.musicService) profParts.push(`Music=${this.profile.musicService}`);
    if (this.profile.units) profParts.push(`Units=${this.profile.units}`);
    if (this.profile.editor) profParts.push(`Editor=${this.profile.editor}`);
    if (profParts.length) {
      const pLine = `- [profile] ${profParts.join(' | ')}`;
      lines.push(pLine);
      used += pLine.length + 1;
    }

    const confirmed = this.items.filter(
      (m) => m.status !== 'suggested' && !m.invalidAt && m.tier !== 'archival'
    );
    const sorted = [...confirmed].sort((a, b) => {
      const rank = (c: MemoryCategory) => (c === 'preference' ? 0 : c === 'project' ? 1 : 2);
      const rDiff = rank(a.category) - rank(b.category);
      return rDiff !== 0 ? rDiff : b.updatedAt - a.updatedAt;
    });

    for (const m of sorted) {
      // Avoid duplicate injection if already represented in Profile table
      const lowT = m.title.toLowerCase();
      if (
        m.category === 'preference' &&
        ((this.profile.location && /^(?:user\s+|my\s+)?(?:location|city|hometown)$/i.test(lowT)) ||
          (this.profile.browser && /^(?:preferred\s+|default\s+|my\s+)?browser$/i.test(lowT)) ||
          (this.profile.musicService && /^(?:preferred\s+|default\s+|my\s+)?(?:music|music service)$/i.test(lowT)))
      ) {
        continue;
      }
      const snippet = m.details.length > 140 ? `${m.details.slice(0, 137)}...` : m.details;
      const line = `- [${m.category}] ${m.title}: ${snippet}`;
      if (used + line.length + 1 > maxChars) continue;
      lines.push(line);
      used += line.length + 1;
    }
    if (!lines.length) return '';
    return `\n\nPersistent User Memory (retained across sessions):\n${lines.join('\n')}`;
  }
}
