import fs from 'node:fs';
import path from 'node:path';

const pendingWrites = new Map<string, Promise<void>>();
const writeGenerations = new Map<string, number>();
const pendingSnapshots = new Map<string, { filePath: string; data: string; gen: number }>();

function bumpGen(key: string): number {
  const next = (writeGenerations.get(key) || 0) + 1;
  writeGenerations.set(key, next);
  return next;
}

/**
 * Returns the latest queued (not-yet-flushed) snapshot for a path so rapid back-to-back
 * read-modify-write callers never see stale disk state.
 */
export function getPendingSnapshot(filePath: string): string | null {
  const key = path.resolve(filePath);
  return pendingSnapshots.get(key)?.data ?? null;
}

/**
 * Flushes all queued async atomic snapshots synchronously (call on normal app shutdown).
 */
export function flushPendingWritesSync(): void {
  const entries = Array.from(pendingSnapshots.values());
  for (const item of entries) {
    atomicWriteFileSync(item.filePath, item.data);
  }
}

/**
 * Redacts common API keys and bearer tokens before persisting logs or debug reports.
 */
export function redactSecrets(input: string): string {
  if (!input) return '';
  return String(input)
    .replace(/\bAIza[0-9A-Za-z\-_]{25,}\b/g, 'AIza••••REDACTED')
    .replace(/\bsk-or-v1-[0-9A-Za-z\-_]{16,}\b/g, 'sk-or-v1-••••REDACTED')
    .replace(/\bsk-(?:proj-|live-|test-)?[0-9A-Za-z\-_]{20,}\b/g, 'sk-••••REDACTED')
    .replace(/(Bearer\s+)[A-Za-z0-9._\-]{16,}/gi, '$1••••REDACTED')
    .replace(/([?&]key=)[^&\s"']+/gi, '$1REDACTED');
}

/**
 * Synchronous atomic JSON write (temp file -> rename) with generation guard so older
 * queued async writes can NEVER overwrite newer synchronous writes.
 */
export function atomicWriteFileSync(filePath: string, data: string): boolean {
  const key = path.resolve(filePath);
  bumpGen(key);
  pendingSnapshots.delete(key);
  const dir = path.dirname(filePath);
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(tmpPath, data, 'utf8');
    try {
      fs.renameSync(tmpPath, filePath);
    } catch {
      // On Windows, brief antivirus/handle locks can fail rename; fallback to direct write and clean tmp
      fs.writeFileSync(filePath, data, 'utf8');
      try {
        fs.unlinkSync(tmpPath);
      } catch {
        // ignore
      }
    }
    return true;
  } catch {
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {
      // ignore
    }
    return false;
  }
}

/**
 * Serialized, non-blocking atomic file write with latest-writer-wins generation checks
 * so superseded async writes never clobber newer sync or async saves.
 */
export function atomicWriteFileAsync(filePath: string, data: string): Promise<void> {
  const key = path.resolve(filePath);
  const myGen = bumpGen(key);
  pendingSnapshots.set(key, { filePath, data, gen: myGen });
  const prev = pendingWrites.get(key) || Promise.resolve();
  const next = prev
    .catch(() => {})
    .then(async () => {
      if (writeGenerations.get(key) !== myGen) return;
      const dir = path.dirname(filePath);
      const tmpPath = `${filePath}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 6)}.tmp`;
      try {
        await fs.promises.mkdir(dir, { recursive: true });
        if (writeGenerations.get(key) !== myGen) return;
        await fs.promises.writeFile(tmpPath, data, 'utf8');
        if (writeGenerations.get(key) !== myGen) {
          await fs.promises.unlink(tmpPath).catch(() => {});
          return;
        }
        try {
          await fs.promises.rename(tmpPath, filePath);
        } catch {
          if (writeGenerations.get(key) === myGen) {
            await fs.promises.writeFile(filePath, data, 'utf8');
          }
          await fs.promises.unlink(tmpPath).catch(() => {});
        }
      } catch {
        await fs.promises.unlink(tmpPath).catch(() => {});
      } finally {
        if (pendingSnapshots.get(key)?.gen === myGen) {
          pendingSnapshots.delete(key);
        }
      }
    });
  pendingWrites.set(key, next);
  void next.finally(() => {
    if (pendingWrites.get(key) === next) {
      pendingWrites.delete(key);
    }
  });
  return next;
}
