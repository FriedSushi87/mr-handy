import { app } from 'electron';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export type MemoryCategory = 'preference' | 'project' | 'note';
export type MemoryStatus = 'confirmed' | 'suggested';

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
export class MemoryStore {
  private dirPath: string;
  private jsonPath: string;
  private mdPath: string;
  private items: MemoryEntry[] = [];

  constructor() {
    this.dirPath = path.join(app.getPath('userData'), 'memory');
    this.jsonPath = path.join(this.dirPath, 'memories.json');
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
    } catch {
      this.items = [];
    }
  }

  private save(): void {
    try {
      fs.mkdirSync(this.dirPath, { recursive: true });
      fs.writeFileSync(this.jsonPath, JSON.stringify(this.items, null, 2), 'utf8');

      // Mirror human-readable Markdown file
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
      return true;
    }
    // Fallback partial title match
    const idx = this.items.findIndex((m) => m.title.toLowerCase().includes(q));
    if (idx >= 0) {
      this.items.splice(idx, 1);
      this.save();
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
    const confirmed = this.items.filter((m) => m.status !== 'suggested');
    if (!confirmed.length) return '';
    // Prioritize preferences & projects first, then most recent notes
    const sorted = [...confirmed].sort((a, b) => {
      const rank = (c: MemoryCategory) => (c === 'preference' ? 0 : c === 'project' ? 1 : 2);
      const rDiff = rank(a.category) - rank(b.category);
      return rDiff !== 0 ? rDiff : b.updatedAt - a.updatedAt;
    });

    const lines: string[] = [];
    let used = 0;
    for (const m of sorted) {
      const snippet = m.details.length > 140 ? `${m.details.slice(0, 137)}...` : m.details;
      const line = `- [${m.category}] ${m.title}: ${snippet}`;
      if (used + line.length + 1 > maxChars) break;
      lines.push(line);
      used += line.length + 1;
    }
    if (!lines.length) return '';
    return `\n\nPersistent User Memory (retained across sessions):\n${lines.join('\n')}`;
  }
}
