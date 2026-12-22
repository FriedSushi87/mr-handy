import { app } from 'electron';
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import { atomicWriteFileAsync, atomicWriteFileSync, redactSecrets } from './atomicStore';

export type ActivityLevel = 'info' | 'warn' | 'error';
export type ActivityCategory = 'error' | 'voice' | 'action' | 'message' | 'system';

export interface ActivityLogEntry {
  id: string;
  ts: number;
  level: ActivityLevel;
  category: ActivityCategory;
  source: string;
  summary: string;
  detail?: string;
}

const MAX_ENTRIES = 600;

/**
 * Persistent ring-buffer activity, action, message & error logger for in-app debugging.
 * Saves asynchronously to `%APPDATA%/mr-handy-assistant/mr-handy-activity-log.json`.
 */
export class ActivityLogStore extends EventEmitter {
  private filePath: string;
  private entries: ActivityLogEntry[] = [];
  private saveTimer: NodeJS.Timeout | null = null;

  constructor() {
    super();
    const dir = app.getPath('userData');
    fs.mkdirSync(dir, { recursive: true });
    this.filePath = path.join(dir, 'mr-handy-activity-log.json');
    this.load();
  }

  getFilePath(): string {
    return this.filePath;
  }

  private load(): void {
    try {
      if (!fs.existsSync(this.filePath)) return;
      const parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
      if (Array.isArray(parsed)) {
        this.entries = parsed
          .filter((x) => x && typeof x.summary === 'string')
          .slice(-MAX_ENTRIES)
          .map((x) => ({
            id: String(x.id || crypto.randomUUID()),
            ts: Number(x.ts) || Date.now(),
            level: x.level === 'error' || x.level === 'warn' ? x.level : 'info',
            category:
              x.category === 'error' ||
              x.category === 'voice' ||
              x.category === 'action' ||
              x.category === 'message'
                ? x.category
                : 'system',
            source: String(x.source || 'System').slice(0, 60),
            summary: String(x.summary || '').slice(0, 360),
            detail: x.detail ? String(x.detail).slice(0, 3000) : undefined,
          }));
      }
    } catch {
      this.entries = [];
    }
  }

  private scheduleSave(): void {
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      void atomicWriteFileAsync(this.filePath, JSON.stringify(this.entries));
    }, 600);
  }

  flushNow(): void {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    atomicWriteFileSync(this.filePath, JSON.stringify(this.entries));
  }

  record(input: {
    level?: ActivityLevel;
    category: ActivityCategory;
    source: string;
    summary: string;
    detail?: string;
  }): ActivityLogEntry {
    const rawLevel = input.level;
    const level: ActivityLevel =
      rawLevel === 'error' || rawLevel === 'warn' || rawLevel === 'info'
        ? rawLevel
        : input.category === 'error'
          ? 'error'
          : 'info';
    const category: ActivityCategory =
      input.category === 'error' ||
      input.category === 'voice' ||
      input.category === 'action' ||
      input.category === 'message'
        ? input.category
        : 'system';
    const entry: ActivityLogEntry = {
      id: crypto.randomUUID(),
      ts: Date.now(),
      level,
      category,
      source: redactSecrets(String(input.source || 'System').trim()).slice(0, 60),
      summary: redactSecrets(String(input.summary || '').trim()).slice(0, 360),
      detail: input.detail ? redactSecrets(String(input.detail).trim()).slice(0, 3000) : undefined,
    };
    this.entries.push(entry);
    if (this.entries.length > MAX_ENTRIES) {
      this.entries = this.entries.slice(-MAX_ENTRIES);
    }
    this.scheduleSave();
    this.emit('entry', entry);
    return entry;
  }

  list(limit = 300): ActivityLogEntry[] {
    const n = Number(limit);
    const safeLimit = Number.isFinite(n) && n > 0 ? Math.max(1, Math.min(MAX_ENTRIES, Math.round(n))) : 300;
    return this.entries.slice(-safeLimit).reverse();
  }

  clear(): void {
    this.entries = [];
    this.flushNow();
    this.emit('cleared');
  }
}
