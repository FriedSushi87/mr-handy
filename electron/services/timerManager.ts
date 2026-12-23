import { app, Notification } from 'electron';
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import { atomicWriteFileAsync } from './atomicStore';

export interface ActiveTimer {
  id: string;
  label: string;
  durationSec: number;
  endsAt: number;
  remainingSec: number;
}

interface StoredTimer {
  id: string;
  label: string;
  durationSec: number;
  endsAt: number;
}

/**
 * Lightweight <5ms ($0) persistent multi-timer & countdown alarm manager.
 * - Survives app restarts & updates (persisted to `%APPDATA%/mr-handy-assistant/mr-handy-timers.json`)
 * - Uses event-driven `setTimeout` to the nearest expiry (zero 1Hz IPC spam; renderer ticks smoothly from `endsAt`)
 * - Emits native Windows Notification when a timer expires
 */
export class TimerManager extends EventEmitter {
  private timers: StoredTimer[] = [];
  private nextTimer: NodeJS.Timeout | null = null;
  private filePath: string;

  constructor() {
    super();
    const dir = app.getPath('userData');
    fs.mkdirSync(dir, { recursive: true });
    this.filePath = path.join(dir, 'mr-handy-timers.json');
    this.load();
  }

  private load(): void {
    try {
      if (!fs.existsSync(this.filePath)) return;
      const parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
      if (!Array.isArray(parsed)) return;
      const now = Date.now();
      this.timers = parsed
        .filter(
          (t) =>
            t &&
            typeof t.id === 'string' &&
            Number.isFinite(Number(t.endsAt)) &&
            Number(t.endsAt) > now + 1000
        )
        .map((t) => ({
          id: String(t.id),
          label: String(t.label || 'Timer').trim().slice(0, 50) || 'Timer',
          durationSec: Math.max(5, Math.min(24 * 3600, Math.round(Number(t.durationSec) || 60))),
          endsAt: Number(t.endsAt),
        }))
        .sort((a, b) => a.endsAt - b.endsAt)
        .slice(0, 20);
      this.armNextTimeout();
    } catch {
      this.timers = [];
    }
  }

  private save(): void {
    void atomicWriteFileAsync(this.filePath, JSON.stringify(this.timers));
  }

  private armNextTimeout(): void {
    if (this.nextTimer) {
      clearTimeout(this.nextTimer);
      this.nextTimer = null;
    }
    if (!this.timers.length) return;
    this.timers.sort((a, b) => a.endsAt - b.endsAt);
    const delayMs = Math.max(50, Math.min(2_147_000_000, this.timers[0].endsAt - Date.now()));
    this.nextTimer = setTimeout(() => {
      this.nextTimer = null;
      this.fireExpired();
    }, delayMs);
  }

  private fireExpired(): void {
    const now = Date.now();
    // Allow 80ms early tolerance so jitter doesn't add a full extra cycle
    const expired = this.timers.filter((t) => t.endsAt <= now + 80);
    if (expired.length) {
      this.timers = this.timers.filter((t) => t.endsAt > now + 80);
      this.save();
      for (const t of expired) {
        try {
          if (Notification.isSupported()) {
            new Notification({
              title: `Mr. Handy Timer: ${t.label}`,
              body: `Time's up, sir! Your ${t.label} timer is finished.`,
            }).show();
          }
        } catch {
          // ignore
        }
        this.emit('done', {
          id: t.id,
          label: t.label,
          durationSec: t.durationSec,
        });
      }
      this.emit('updated', this.list());
    }
    this.armNextTimeout();
  }

  add(durationSec: number, label?: string): ActiveTimer {
    const rawNum = Number(durationSec);
    if (!Number.isFinite(rawNum) || rawNum <= 0) {
      throw new Error('Timer duration must be a positive number of seconds.');
    }
    const cleanSec = Math.max(5, Math.min(24 * 3600, Math.round(rawNum)));
    const cleanLabel = String(label || 'Timer').trim().slice(0, 50) || 'Timer';
    const endsAt = Date.now() + cleanSec * 1000;
    const item: StoredTimer = {
      id: crypto.randomUUID(),
      label: cleanLabel,
      durationSec: cleanSec,
      endsAt,
    };
    this.timers.push(item);
    this.timers.sort((a, b) => a.endsAt - b.endsAt);
    if (this.timers.length > 20) this.timers = this.timers.slice(0, 20);
    this.save();
    this.armNextTimeout();
    this.emit('updated', this.list());
    return { ...item, remainingSec: cleanSec };
  }

  list(): ActiveTimer[] {
    const now = Date.now();
    return this.timers
      .map((t) => ({
        ...t,
        remainingSec: Math.max(0, Math.ceil((t.endsAt - now) / 1000)),
      }))
      .filter((t) => t.endsAt > now);
  }

  cancel(idOrLabel?: string): { removed: number; label?: string } {
    if (!this.timers.length) return { removed: 0 };
    const q = String(idOrLabel ?? '').trim().toLowerCase();
    // Guard: empty string does NOT destructively wipe all timers; require explicit 'all'
    if (!q) return { removed: 0 };
    if (q === 'all') {
      const n = this.timers.length;
      const firstLabel = this.timers[0]?.label;
      this.timers = [];
      this.save();
      this.armNextTimeout();
      this.emit('updated', []);
      return { removed: n, label: firstLabel };
    }
    const before = this.timers.length;
    const match =
      this.timers.find((t) => t.id.toLowerCase() === q) ||
      this.timers.find((t) => t.label.toLowerCase() === q) ||
      this.timers.find((t) => t.label.toLowerCase().includes(q));
    if (match) {
      this.timers = this.timers.filter((t) => t.id !== match.id);
      this.save();
      this.armNextTimeout();
      this.emit('updated', this.list());
      return { removed: before - this.timers.length, label: match.label };
    }
    return { removed: 0 };
  }

  extend(idOrLabel: string | undefined, deltaSec: number): ActiveTimer | null {
    const addSec = Math.round(Number(deltaSec) || 0);
    if (!this.timers.length || addSec === 0) return null;
    const q = String(idOrLabel || '').trim().toLowerCase();
    const target =
      !q || q === 'next' || q === 'current' || q === 'my'
        ? this.timers[0]
        : this.timers.find((t) => t.id.toLowerCase() === q) ||
          this.timers.find((t) => t.label.toLowerCase() === q) ||
          this.timers.find((t) => t.label.toLowerCase().includes(q));
    if (!target) return null;
    const now = Date.now();
    const nextEnds = Math.max(now + 5000, target.endsAt + addSec * 1000);
    target.endsAt = nextEnds;
    target.durationSec = Math.max(5, Math.min(24 * 3600, target.durationSec + addSec));
    this.timers.sort((a, b) => a.endsAt - b.endsAt);
    this.save();
    this.armNextTimeout();
    this.emit('updated', this.list());
    return { ...target, remainingSec: Math.max(0, Math.ceil((target.endsAt - now) / 1000)) };
  }

  shutdown(): void {
    if (this.nextTimer) {
      clearTimeout(this.nextTimer);
      this.nextTimer = null;
    }
  }
}

export function formatDurationHuman(totalSec: number): string {
  const s = Math.max(0, Math.round(Number(totalSec) || 0));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  const parts: string[] = [];
  if (hrs) parts.push(`${hrs} hour${hrs === 1 ? '' : 's'}`);
  if (mins) parts.push(`${mins} minute${mins === 1 ? '' : 's'}`);
  if (secs) parts.push(`${secs} second${secs === 1 ? '' : 's'}`);
  return parts.join(' and ') || '0 seconds';
}
