import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';

export interface ActiveTimer {
  id: string;
  label: string;
  durationSec: number;
  endsAt: number;
  remainingSec: number;
}

/**
 * Lightweight <5ms ($0) multi-timer & countdown alarm manager.
 * Supports multiple named timers ("12-minute pizza timer"), live ticking updates,
 * status queries ("how much time is left?"), and cancellation.
 */
export class TimerManager extends EventEmitter {
  private timers: Array<{ id: string; label: string; durationSec: number; endsAt: number }> = [];
  private ticker: NodeJS.Timeout | null = null;

  private ensureTicker(): void {
    if (this.ticker || !this.timers.length) return;
    this.ticker = setInterval(() => this.tick(), 1000);
  }

  private stopTickerIfEmpty(): void {
    if (!this.timers.length && this.ticker) {
      clearInterval(this.ticker);
      this.ticker = null;
    }
  }

  private tick(): void {
    const now = Date.now();
    const expired = this.timers.filter((t) => t.endsAt <= now);
    if (expired.length) {
      this.timers = this.timers.filter((t) => t.endsAt > now);
      for (const t of expired) {
        this.emit('done', {
          id: t.id,
          label: t.label,
          durationSec: t.durationSec,
        });
      }
    }
    this.emit('updated', this.list());
    this.stopTickerIfEmpty();
  }

  add(durationSec: number, label?: string): ActiveTimer {
    const cleanSec = Math.max(5, Math.min(24 * 3600, Math.round(durationSec)));
    const cleanLabel = String(label || 'Timer').trim().slice(0, 50) || 'Timer';
    const endsAt = Date.now() + cleanSec * 1000;
    const item = {
      id: crypto.randomUUID(),
      label: cleanLabel,
      durationSec: cleanSec,
      endsAt,
    };
    this.timers.push(item);
    this.timers.sort((a, b) => a.endsAt - b.endsAt);
    this.ensureTicker();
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
      .filter((t) => t.remainingSec > 0);
  }

  cancel(idOrLabel?: string): { removed: number; label?: string } {
    if (!this.timers.length) return { removed: 0 };
    const q = String(idOrLabel || '').trim().toLowerCase();
    if (!q || q === 'all') {
      const n = this.timers.length;
      const firstLabel = this.timers[0]?.label;
      this.timers = [];
      this.stopTickerIfEmpty();
      this.emit('updated', []);
      return { removed: n, label: firstLabel };
    }
    const before = this.timers.length;
    const match = this.timers.find((t) => t.id === q || t.label.toLowerCase().includes(q));
    if (match) {
      this.timers = this.timers.filter((t) => t.id !== match.id);
      this.stopTickerIfEmpty();
      this.emit('updated', this.list());
      return { removed: before - this.timers.length, label: match.label };
    }
    return { removed: 0 };
  }

  shutdown(): void {
    if (this.ticker) {
      clearInterval(this.ticker);
      this.ticker = null;
    }
    this.timers = [];
  }
}

export function formatDurationHuman(totalSec: number): string {
  const s = Math.max(0, Math.round(totalSec));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  const parts: string[] = [];
  if (hrs) parts.push(`${hrs} hour${hrs === 1 ? '' : 's'}`);
  if (mins) parts.push(`${mins} minute${mins === 1 ? '' : 's'}`);
  if (secs && !hrs) parts.push(`${secs} second${secs === 1 ? '' : 's'}`);
  return parts.join(' and ') || '0 seconds';
}
