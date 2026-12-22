import fs from 'node:fs';
import path from 'node:path';

const pendingWrites = new Map<string, Promise<void>>();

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
 * Synchronous atomic JSON write (temp file -> rename) with error tolerance for shutdown/startup paths.
 */
export function atomicWriteFileSync(filePath: string, data: string): boolean {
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
 * Serialized, non-blocking atomic file write so large logs/history/boards never stall Electron's main thread.
 */
export function atomicWriteFileAsync(filePath: string, data: string): Promise<void> {
  const key = path.resolve(filePath);
  const prev = pendingWrites.get(key) || Promise.resolve();
  const next = prev
    .catch(() => {})
    .then(async () => {
      const dir = path.dirname(filePath);
      const tmpPath = `${filePath}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 6)}.tmp`;
      try {
        await fs.promises.mkdir(dir, { recursive: true });
        await fs.promises.writeFile(tmpPath, data, 'utf8');
        try {
          await fs.promises.rename(tmpPath, filePath);
        } catch {
          await fs.promises.writeFile(filePath, data, 'utf8');
          await fs.promises.unlink(tmpPath).catch(() => {});
        }
      } catch {
        await fs.promises.unlink(tmpPath).catch(() => {});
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
