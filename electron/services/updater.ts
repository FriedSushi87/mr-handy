import { app } from 'electron';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';

export interface UpdateCheckResult {
  ok: boolean;
  currentVersion: string;
  latestVersion: string;
  updateAvailable: boolean;
  releaseUrl: string;
  releaseTitle?: string;
  releaseNotes?: string;
  downloadUrl?: string;
  assetName?: string;
  assetSizeBytes?: number;
  error?: string;
}

export interface UpdateProgressEvent {
  stage: 'downloading' | 'ready' | 'error';
  version: string;
  percent: number;
  downloadedMb?: number;
  totalMb?: number;
  filePath?: string;
  error?: string;
}

const GITHUB_RELEASES_API = 'https://api.github.com/repos/FriedSushi87/mr-handy/releases';
const UPDATES_DIR = path.join(os.tmpdir(), 'mr-handy-updates');

let activeDownload: Promise<{ ok: boolean; filePath?: string; version?: string; error?: string }> | null = null;
let readyInstaller: { version: string; filePath: string } | null = null;

function parseSemverTuple(tag: string): [number, number, number, number] {
  const clean = String(tag || '').replace(/^v/i, '').trim();
  const [mainPart, prePart] = clean.split('-');
  const nums = (mainPart || '0.0.0').split('.').map((n) => parseInt(n, 10) || 0);
  let preNum = 9999; // stable > alpha/beta
  if (prePart) {
    const m = prePart.match(/(\d+)/);
    preNum = m ? parseInt(m[1], 10) : 1;
  }
  return [nums[0] || 0, nums[1] || 0, nums[2] || 0, preNum];
}

function isNewerVersion(latest: string, current: string): boolean {
  const a = parseSemverTuple(latest);
  const b = parseSemverTuple(current);
  for (let i = 0; i < 4; i++) {
    if (a[i] > b[i]) return true;
    if (a[i] < b[i]) return false;
  }
  return false;
}

/**
 * Checks GitHub Releases (including alpha pre-releases) for a newer Mr. Handy version.
 */
export async function checkForGithubUpdate(): Promise<UpdateCheckResult> {
  const currentVersion = app.getVersion();
  const fallbackUrl = 'https://github.com/FriedSushi87/mr-handy/releases';
  try {
    const res = await fetch(`${GITHUB_RELEASES_API}?per_page=5`, {
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': `Mr-Handy/${currentVersion}`,
      },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      return {
        ok: false,
        currentVersion,
        latestVersion: currentVersion,
        updateAvailable: false,
        releaseUrl: fallbackUrl,
        error: `GitHub API returned HTTP ${res.status}`,
      };
    }

    const releases = (await res.json()) as Array<{
      tag_name?: string;
      name?: string;
      body?: string;
      draft?: boolean;
      html_url?: string;
      assets?: Array<{ name?: string; size?: number; browser_download_url?: string }>;
    }>;

    const latest = (Array.isArray(releases) ? releases : []).find((r) => !r.draft && r.tag_name);
    if (!latest?.tag_name) {
      return {
        ok: true,
        currentVersion,
        latestVersion: currentVersion,
        updateAvailable: false,
        releaseUrl: fallbackUrl,
      };
    }

    const latestClean = latest.tag_name.replace(/^v/i, '');
    const setupAsset = (latest.assets || []).find((a) => /setup.*\.exe$/i.test(a.name || ''));
    const anyExe = (latest.assets || []).find((a) => /\.exe$/i.test(a.name || ''));
    const chosenAsset = setupAsset || anyExe;

    return {
      ok: true,
      currentVersion,
      latestVersion: latestClean,
      updateAvailable: isNewerVersion(latestClean, currentVersion),
      releaseUrl: latest.html_url || fallbackUrl,
      releaseTitle: latest.name || latest.tag_name,
      releaseNotes: (latest.body || '').slice(0, 600),
      downloadUrl: chosenAsset?.browser_download_url || latest.html_url || fallbackUrl,
      assetName: chosenAsset?.name,
      assetSizeBytes: chosenAsset?.size,
    };
  } catch (err) {
    return {
      ok: false,
      currentVersion,
      latestVersion: currentVersion,
      updateAvailable: false,
      releaseUrl: fallbackUrl,
      error: String((err as Error)?.message || err),
    };
  }
}

export function getReadyUpdateInstaller(): { version: string; filePath: string } | null {
  if (readyInstaller && fs.existsSync(readyInstaller.filePath)) {
    return readyInstaller;
  }
  return null;
}

/**
 * Streams the GitHub Release Windows Setup .exe into a temp directory with live progress events
 * and verifies PE magic bytes ('MZ') + size before marking ready to install.
 */
export async function downloadGithubUpdate(
  options: { downloadUrl: string; version: string; assetName?: string },
  onProgress?: (ev: UpdateProgressEvent) => void
): Promise<{ ok: boolean; filePath?: string; version?: string; error?: string }> {
  const version = String(options.version || '').replace(/[^a-zA-Z0-9._-]/g, '') || 'latest';
  const downloadUrl = String(options.downloadUrl || '').trim();
  if (!/^https:\/\/(github\.com|objects\.githubusercontent\.com|release-assets\.githubusercontent\.com)\//i.test(downloadUrl)) {
    const err = 'Update URL must be an official GitHub Releases download link.';
    onProgress?.({ stage: 'error', version, percent: 0, error: err });
    return { ok: false, error: err };
  }

  // Reuse already-downloaded verified installer for this version
  if (readyInstaller && readyInstaller.version === version && fs.existsSync(readyInstaller.filePath)) {
    onProgress?.({ stage: 'ready', version, percent: 100, filePath: readyInstaller.filePath });
    return { ok: true, filePath: readyInstaller.filePath, version };
  }
  if (activeDownload) return activeDownload;

  activeDownload = (async () => {
    try {
      fs.mkdirSync(UPDATES_DIR, { recursive: true });
      const safeName = (options.assetName || `Mr.Handy-Setup-${version}.exe`).replace(/[^a-zA-Z0-9._ -]/g, '_');
      const finalPath = path.join(UPDATES_DIR, safeName.endsWith('.exe') ? safeName : `${safeName}.exe`);
      const partPath = `${finalPath}.part`;

      const res = await fetch(downloadUrl, {
        headers: { 'User-Agent': `Mr-Handy/${app.getVersion()}` },
        redirect: 'follow',
      });
      if (!res.ok || !res.body) {
        throw new Error(`Download failed (HTTP ${res.status})`);
      }

      const totalBytes = Number(res.headers.get('content-length') || 0);
      const totalMb = totalBytes > 0 ? Number((totalBytes / (1024 * 1024)).toFixed(1)) : undefined;
      let downloaded = 0;
      let lastEmit = 0;

      const out = fs.createWriteStream(partPath);
      const nodeStream = Readable.fromWeb(res.body as unknown as import('node:stream/web').ReadableStream);

      await new Promise<void>((resolve, reject) => {
        nodeStream.on('data', (chunk: Buffer) => {
          downloaded += chunk.length;
          const now = Date.now();
          if (now - lastEmit >= 160 || (totalBytes > 0 && downloaded >= totalBytes)) {
            lastEmit = now;
            const pct = totalBytes > 0 ? Math.min(99, Math.round((downloaded / totalBytes) * 100)) : 50;
            onProgress?.({
              stage: 'downloading',
              version,
              percent: pct,
              downloadedMb: Number((downloaded / (1024 * 1024)).toFixed(1)),
              totalMb,
            });
          }
        });
        nodeStream.on('error', reject);
        out.on('error', reject);
        out.on('finish', resolve);
        nodeStream.pipe(out);
      });

      // Verify Windows PE header ('MZ') and sane minimum size (>10 MB)
      const stat = fs.statSync(partPath);
      if (stat.size < 10 * 1024 * 1024) {
        try {
          fs.unlinkSync(partPath);
        } catch {
          // ignore
        }
        throw new Error('Downloaded file is unexpectedly small — aborting update.');
      }
      const fd = fs.openSync(partPath, 'r');
      const magic = Buffer.alloc(2);
      fs.readSync(fd, magic, 0, 2, 0);
      fs.closeSync(fd);
      if (magic[0] !== 0x4d || magic[1] !== 0x5a) {
        try {
          fs.unlinkSync(partPath);
        } catch {
          // ignore
        }
        throw new Error('Downloaded file is not a valid Windows executable.');
      }

      if (fs.existsSync(finalPath)) {
        try {
          fs.unlinkSync(finalPath);
        } catch {
          // ignore
        }
      }
      fs.renameSync(partPath, finalPath);
      readyInstaller = { version, filePath: finalPath };
      onProgress?.({
        stage: 'ready',
        version,
        percent: 100,
        downloadedMb: Number((stat.size / (1024 * 1024)).toFixed(1)),
        totalMb: Number((stat.size / (1024 * 1024)).toFixed(1)),
        filePath: finalPath,
      });
      return { ok: true, filePath: finalPath, version };
    } catch (err) {
      const msg = String((err as Error)?.message || err);
      onProgress?.({ stage: 'error', version, percent: 0, error: msg });
      return { ok: false, error: msg };
    } finally {
      activeDownload = null;
    }
  })();

  return activeDownload;
}

/**
 * Launches the verified downloaded NSIS installer for silent in-place upgrade and auto-relaunches Mr. Handy.
 * Preserves all user settings, encrypted API keys, memories, and Workshop boards (%APPDATA%).
 */
export function launchDownloadedUpdateAndQuit(onBeforeQuit?: () => void): {
  ok: boolean;
  message: string;
} {
  const ready = getReadyUpdateInstaller();
  if (!ready) {
    return { ok: false, message: 'No downloaded update is ready to install yet.' };
  }

  const resolved = path.resolve(ready.filePath);
  if (!resolved.startsWith(path.resolve(UPDATES_DIR)) || !resolved.toLowerCase().endsWith('.exe')) {
    return { ok: false, message: 'Refused to launch update outside verified temp directory.' };
  }

  const isInstalledApp = app.isPackaged && !process.env.PORTABLE_EXECUTABLE_FILE;
  const escPs = (s: string) => s.replace(/'/g, "''");

  if (isInstalledApp) {
    // Wait for current Mr. Handy to exit, run silent NSIS in-place upgrade (/S), then relaunch Mr. Handy!
    const exePath = process.execPath;
    const psScript = [
      'Start-Sleep -Milliseconds 1200',
      `$p = Start-Process -FilePath '${escPs(resolved)}' -ArgumentList '/S' -PassThru -Wait`,
      `if (Test-Path '${escPs(exePath)}') { Start-Process -FilePath '${escPs(exePath)}' }`,
    ].join('; ');
    spawn('powershell.exe', ['-NoProfile', '-WindowStyle', 'Hidden', '-Command', psScript], {
      detached: true,
      windowsHide: true,
      stdio: 'ignore',
    }).unref();
  } else {
    // Portable or Dev mode: open standard interactive installer so user chooses install location cleanly
    spawn(resolved, [], {
      detached: true,
      stdio: 'ignore',
    }).unref();
  }

  onBeforeQuit?.();
  setTimeout(() => app.quit(), 350);
  return { ok: true, message: `Installing Mr. Handy v${ready.version}…` };
}
