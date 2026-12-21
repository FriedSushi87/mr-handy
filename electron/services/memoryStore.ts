import { app } from 'electron';
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';

export type MemoryCategory = 'preference' | 'project' | 'note';
export type MemoryStatus = 'confirmed' | 'suggested';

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
}

/**
 * Structured, file-backed persistent memory for Mr. Handy.
 * - Persists JSON (`memories.json`) for clean expandable UI cards (title -> expand -> edit/delete)
 * - Mirrors a human-readable Markdown file (`memory.md`) in the same folder
 * - Produces a compact, token-budgeted digest (<=900 chars) injected into Gemini Live & Local Qwen4
 *   so short-lived chat contexts stay cheap & fast while key preferences/projects persist.
 */
export class MemoryStore extends EventEmitter {
  private dirPath: string;
  private jsonPath: string;
  private profilePath: string;
  private mdPath: string;
  private items: MemoryEntry[] = [];
  private profile: UserProfileDefaults = {
    location: '',
    browser: '',
    musicService: '',
    units: '°F / mph',
    editor: '',
  };

  constructor() {
    super();
    this.dirPath = path.join(app.getPath('userData'), 'memory');
    this.jsonPath = path.join(this.dirPath, 'memories.json');
    this.profilePath = path.join(this.dirPath, 'profile.json');
    this.mdPath = path.join(this.dirPath, 'memory.md');
    this.load();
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
            }));
        }
      }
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
        }
      }

      // Auto-hydrate empty User Profile defaults from existing confirmed memories (e.g. Location, Browser, Music)
      let hydrated = false;
      for (const m of this.items) {
        if (m.status !== 'confirmed') continue;
        const lowT = m.title.toLowerCase();
        if (!this.profile.location && /\b(location|city|where i live|hometown)\b/.test(lowT)) {
          const cleanLoc = m.details
            .replace(/^user\s+(?:is\s+located\s+in|lives\s+in)\s+/i, '')
            .replace(/\.$/, '')
            .trim();
          if (cleanLoc) {
            this.profile.location = cleanLoc.slice(0, 80);
            hydrated = true;
          }
        }
        if (!this.profile.browser && /\b(browser)\b/.test(lowT)) {
          const bMatch = m.details.match(/\b(Firefox|Chrome|Edge|Brave|Arc|Opera|Vivaldi)\b/i);
          if (bMatch) {
            this.profile.browser = bMatch[1];
            hydrated = true;
          }
        }
        if (!this.profile.musicService && /\b(music|spotify|streaming)\b/.test(lowT)) {
          const mMatch = m.details.match(/\b(Spotify|YouTube Music|YouTube|Apple Music|Amazon Music)\b/i);
          if (mMatch) {
            this.profile.musicService = mMatch[1];
            hydrated = true;
          }
        }
      }
      if (hydrated) {
        this.save();
      }
    } catch {
      this.items = [];
    }
  }

  getProfile(): UserProfileDefaults {
    return { ...this.profile };
  }

  updateProfile(patch: Partial<UserProfileDefaults>): UserProfileDefaults {
    if (patch.location !== undefined) this.profile.location = String(patch.location).trim().slice(0, 80);
    if (patch.browser !== undefined) this.profile.browser = String(patch.browser).trim().slice(0, 40);
    if (patch.musicService !== undefined)
      this.profile.musicService = String(patch.musicService).trim().slice(0, 40);
    if (patch.units !== undefined) this.profile.units = String(patch.units).trim().slice(0, 24);
    if (patch.editor !== undefined) this.profile.editor = String(patch.editor).trim().slice(0, 40);
    this.save();
    this.emit('updated');
    return this.getProfile();
  }

  private save(): void {
    try {
      fs.mkdirSync(this.dirPath, { recursive: true });
      fs.writeFileSync(this.jsonPath, JSON.stringify(this.items, null, 2), 'utf8');
      fs.writeFileSync(this.profilePath, JSON.stringify(this.profile, null, 2), 'utf8');

      // Mirror human-readable Markdown file with compact User Profile table at top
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
      if (this.profile.location) profRows.push(`| Location | ${this.profile.location} |`);
      if (this.profile.browser) profRows.push(`| Preferred Browser | ${this.profile.browser} |`);
      if (this.profile.musicService) profRows.push(`| Music Service | ${this.profile.musicService} |`);
      if (this.profile.units) profRows.push(`| Units | ${this.profile.units} |`);
      if (this.profile.editor) profRows.push(`| Code Editor | ${this.profile.editor} |`);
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
          sections.push(`- **${m.title}**: ${m.details}`);
        }
        sections.push('');
      }
      fs.writeFileSync(this.mdPath, sections.join('\n'), 'utf8');
    } catch {
      // ignore disk errors
    }
  }

  list(): MemoryEntry[] {
    return [...this.items].sort((a, b) => {
      // Show pending suggestions at the top so user can approve/dismiss easily
      if (a.status !== b.status) return a.status === 'suggested' ? -1 : 1;
      return b.updatedAt - a.updatedAt;
    });
  }

  approve(id: string): MemoryEntry | null {
    const found = this.items.find((m) => m.id === id);
    if (!found) return null;
    found.status = 'confirmed';
    found.updatedAt = Date.now();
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

    // Auto-route common generic defaults into the compact User Profile table when confirmed
    if (nextStatus === 'confirmed' && !input.id) {
      const tLow = cleanTitle.toLowerCase();
      if (/\b(location|city|hometown|address|zip)\b/.test(tLow)) {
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
      if (/\b(browser)\b/.test(tLow)) {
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
      if (/\b(music|spotify|streaming)\b/.test(tLow) && cat === 'preference') {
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
    this.items.unshift(created);
    if (this.items.length > 60) {
      this.items = this.items.slice(0, 60);
    }
    this.save();
    this.emit('updated');
    return { ...created };
  }

  remove(idOrTitle: string): boolean {
    const q = String(idOrTitle || '').trim().toLowerCase();
    if (!q) return false;
    const before = this.items.length;
    this.items = this.items.filter(
      (m) => m.id.toLowerCase() !== q && m.title.toLowerCase() !== q
    );
    if (this.items.length !== before) {
      this.save();
      this.emit('updated');
      return true;
    }
    // Fallback partial title match ONLY when unambiguous (exactly 1 match) so we never wipe the wrong memory
    const matches = this.items.filter((m) => m.title.toLowerCase().includes(q));
    if (matches.length === 1) {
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
   * Compact, token-budgeted persistent memory digest injected at session boot.
   * Keeps token cost tiny while retaining preferences & active projects after chat context expires.
   */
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

    const confirmed = this.items.filter((m) => m.status !== 'suggested');
    // Prioritize preferences & projects first, then most recent notes
    const sorted = [...confirmed].sort((a, b) => {
      const rank = (c: MemoryCategory) => (c === 'preference' ? 0 : c === 'project' ? 1 : 2);
      const rDiff = rank(a.category) - rank(b.category);
      return rDiff !== 0 ? rDiff : b.updatedAt - a.updatedAt;
    });

    for (const m of sorted) {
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
