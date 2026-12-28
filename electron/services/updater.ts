import { app } from 'electron';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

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
  sha256Url?: string;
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

const REPO_OWNER_NAME = 'FriedSushi87/mr-handy';
const GITHUB_RELEASES_API = `https://api.github.com/repos/${REPO_OWNER_NAME}/releases`;

function getUpdatesDir(): string {
  return path.join(app.getPath('userData'), 'updates');
}

let activeDownload: Promise<{ ok: boolean; filePath?: string; version?: string; error?: string }> | null = null;
let readyInstaller: { version: string; filePath: string } | null = null;
let lastVerifiedRelease: { version: string; downloadUrl: string; assetName?: string; sha256Url?: string } | null = null;

/**
 * Proper SemVer + pre-release precedence:
 * alpha < beta < rc < stable (e.g. 0.8.0-alpha.2 < 0.8.0-beta.1 < 0.8.0-rc.1 < 0.8.0)
 */
function parseSemverTuple(tag: string): [number, number, number, number, number] {
  const clean = String(tag || '').replace(/^v/i, '').trim();
  const [mainPart, prePart] = clean.split('-');
  const nums = (mainPart || '0.0.0').split('.').map((n) => parseInt(n, 10) || 0);
  if (!prePart) {
    return [nums[0] || 0, nums[1] || 0, nums[2] || 0, 99, 0];
  }
  const low = prePart.toLowerCase();
  const stageRank = low.startsWith('rc') ? 3 : low.startsWith('beta') ? 2 : low.startsWith('alpha') ? 1 : 0;
  const numMatch = low.match(/(\d+)/);
  const preNum = numMatch ? parseInt(numMatch[1], 10) : 0;
  return [nums[0] || 0, nums[1] || 0, nums[2] || 0, stageRank, preNum];
}

function compareSemver(aTag: string, bTag: string): number {
  const a = parseSemverTuple(aTag);
  const b = parseSemverTuple(bTag);
  for (let i = 0; i < 5; i++) {
    if (a[i] > b[i]) return 1;
    if (a[i] < b[i]) return -1;
  }
  return 0;
}

function isNewerVersion(latest: string, current: string): boolean {
  return compareSemver(latest, current) > 0;
}

function isAllowedGithubDownloadUrl(url: string): boolean {
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:') return false;
    const host = u.hostname.toLowerCase();
    if (host === 'github.com') {
      return u.pathname.toLowerCase().startsWith(`/${REPO_OWNER_NAME.toLowerCase()}/releases/download/`);
    }
    return host === 'objects.githubusercontent.com' || host === 'release-assets.githubusercontent.com';
  } catch {
    return false;
  }
}

export function pruneOldUpdateInstallers(): void {
  try {
    const dir = getUpdatesDir();
    if (!fs.existsSync(dir)) return;
    const currentKeep = readyInstaller?.filePath ? path.resolve(readyInstaller.filePath) : '';
    const entries = fs.readdirSync(dir);
    for (const name of entries) {
      const full = path.resolve(dir, name);
      if (full === currentKeep) continue;
      if (/\.(exe|part)$/i.test(name)) {
        try {
          const st = fs.statSync(full);
          if (Date.now() - st.mtimeMs > 2 * 24 * 3600 * 1000 || name.endsWith('.part')) {
            fs.unlinkSync(full);
          }
        } catch {
          // ignore
        }
      }
    }
  } catch {
    // ignore
  }
}

/**
 * Checks GitHub Releases (including alpha/beta pre-releases) for the highest-semver Mr. Handy version.
 */
export async function checkForGithubUpdate(): Promise<UpdateCheckResult> {
  const currentVersion = app.getVersion();
  const fallbackUrl = `https://github.com/${REPO_OWNER_NAME}/releases`;
  pruneOldUpdateInstallers();

  try {
    const res = await fetch(`${GITHUB_RELEASES_API}?per_page=10`, {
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

    const valid = (Array.isArray(releases) ? releases : []).filter((r) => !r.draft && r.tag_name);
    if (!valid.length) {
      return {
        ok: true,
        currentVersion,
        latestVersion: currentVersion,
        updateAvailable: false,
        releaseUrl: fallbackUrl,
      };
    }

    // Pick highest SemVer release instead of blindly trusting publish order
    valid.sort((a, b) => compareSemver(b.tag_name || '', a.tag_name || ''));
    const latest = valid[0];
    const latestClean = String(latest.tag_name || '').replace(/^v/i, '');
    const assets = latest.assets || [];
    const setupAsset = assets.find((a) => /setup.*\.exe$/i.test(a.name || ''));
    const anyExe = assets.find((a) => /\.exe$/i.test(a.name || ''));
    const chosenAsset = setupAsset || anyExe;
    const shaAsset = assets.find((a) => /sha256|checksums/i.test(a.name || ''));

    // Never populate downloadUrl with an HTML webpage fallback!
    const downloadUrl =
      chosenAsset?.browser_download_url && isAllowedGithubDownloadUrl(chosenAsset.browser_download_url)
        ? chosenAsset.browser_download_url
        : undefined;

    if (downloadUrl) {
      lastVerifiedRelease = {
        version: latestClean,
        downloadUrl,
        assetName: chosenAsset?.name,
        sha256Url: shaAsset?.browser_download_url,
      };
    }

    return {
      ok: true,
      currentVersion,
      latestVersion: latestClean,
      updateAvailable: isNewerVersion(latestClean, currentVersion),
      releaseUrl: latest.html_url || fallbackUrl,
      releaseTitle: latest.name || latest.tag_name,
      releaseNotes: (latest.body || '').slice(0, 600),
      downloadUrl,
      assetName: chosenAsset?.name,
      assetSizeBytes: chosenAsset?.size,
      sha256Url: shaAsset?.browser_download_url,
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

async function fetchExpectedSha256(shaUrl: string | undefined, assetName: string): Promise<string | null> {
  if (!shaUrl || !isAllowedGithubDownloadUrl(shaUrl)) return null;
  try {
    const res = await fetch(shaUrl, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) return null;
    const text = await res.text();
    for (const line of text.split(/\r?\n/)) {
      const m = line.trim().match(/^([a-fA-F0-9]{64})\s+\*?(.+)$/);
      if (m && m[2].trim().toLowerCase().endsWith(assetName.toLowerCase())) {
        return m[1].toLowerCase();
      }
    }
  } catch {
    // ignore optional checksum fetch failure
  }
  return null;
}

/**
 * Streams the verified GitHub Release Windows Setup .exe into `%APPDATA%/mr-handy-assistant/updates`,
 * pins strictly to FriedSushi87/mr-handy, verifies exact Content-Length + PE magic bytes + optional SHA-256.
 */
export async function downloadGithubUpdate(
  options: { downloadUrl?: string; version?: string; assetName?: string },
  onProgress?: (ev: UpdateProgressEvent) => void
): Promise<{ ok: boolean; filePath?: string; version?: string; error?: string }> {
  // Prefer the main-process verified release metadata so a renderer cannot substitute arbitrary repos!
  const targetUrl =
    lastVerifiedRelease?.downloadUrl ||
    String(options.downloadUrl || '').trim();
  const version =
    (lastVerifiedRelease?.version || String(options.version || '')).replace(/[^a-zA-Z0-9._-]/g, '') || 'latest';
  const assetName = lastVerifiedRelease?.assetName || options.assetName || `Mr.Handy-Setup-${version}.exe`;
  const sha256Url = lastVerifiedRelease?.sha256Url;

  if (!targetUrl || !isAllowedGithubDownloadUrl(targetUrl)) {
    const err = `Refused update URL outside official ${REPO_OWNER_NAME} GitHub Releases.`;
    onProgress?.({ stage: 'error', version, percent: 0, error: err });
    return { ok: false, error: err };
  }

  if (readyInstaller && readyInstaller.version === version && fs.existsSync(readyInstaller.filePath)) {
    onProgress?.({ stage: 'ready', version, percent: 100, filePath: readyInstaller.filePath });
    return { ok: true, filePath: readyInstaller.filePath, version };
  }
  if (activeDownload) return activeDownload;

  activeDownload = (async () => {
    const updatesDir = getUpdatesDir();
    const safeName = path.basename(assetName).replace(/[^a-zA-Z0-9._ -]/g, '_');
    const finalPath = path.join(updatesDir, safeName.endsWith('.exe') ? safeName : `${safeName}.exe`);
    const partPath = `${finalPath}.part`;

    try {
      fs.mkdirSync(updatesDir, { recursive: true });
      const expectedShaPromise = fetchExpectedSha256(sha256Url, assetName);

      const res = await fetch(targetUrl, {
        headers: { 'User-Agent': `Mr-Handy/${app.getVersion()}` },
        redirect: 'follow',
        signal: AbortSignal.timeout(180_000),
      });
      if (!res.ok || !res.body) {
        throw new Error(`Download failed (HTTP ${res.status})`);
      }
      if (res.url && !isAllowedGithubDownloadUrl(res.url)) {
        throw new Error('Redirected to an untrusted host — aborting update.');
      }

      const totalBytes = Number(res.headers.get('content-length') || 0);
      const totalMb = totalBytes > 0 ? Number((totalBytes / (1024 * 1024)).toFixed(1)) : undefined;
      let downloaded = 0;
      let lastEmit = 0;
      const hash = crypto.createHash('sha256');

      const out = fs.createWriteStream(partPath);
      const nodeStream = Readable.fromWeb(res.body as unknown as import('node:stream/web').ReadableStream);
      nodeStream.on('data', (chunk: Buffer) => {
        downloaded += chunk.length;
        hash.update(chunk);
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

      await pipeline(nodeStream, out);

      const stat = fs.statSync(partPath);
      if (totalBytes > 0 && stat.size !== totalBytes) {
        throw new Error(`Downloaded file truncated (${stat.size} vs ${totalBytes} bytes) — aborting.`);
      }
      if (stat.size < 10 * 1024 * 1024) {
        throw new Error('Downloaded file is unexpectedly small — aborting update.');
      }

      const magic = Buffer.alloc(2);
      const fd = fs.openSync(partPath, 'r');
      try {
        fs.readSync(fd, magic, 0, 2, 0);
      } finally {
        fs.closeSync(fd);
      }
      if (magic[0] !== 0x4d || magic[1] !== 0x5a) {
        throw new Error('Downloaded file is not a valid Windows executable.');
      }

      const expectedSha = await expectedShaPromise;
      if (expectedSha) {
        const actualSha = hash.digest('hex').toLowerCase();
        if (actualSha !== expectedSha) {
          throw new Error('SHA-256 checksum mismatch — aborting update.');
        }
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
      try {
        if (fs.existsSync(partPath)) fs.unlinkSync(partPath);
      } catch {
        // ignore
      }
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
 * Waits for current Mr. Handy PID to exit cleanly, runs silent NSIS in-place upgrade (/S /D=...),
 * and auto-relaunches Mr. Handy while preserving %APPDATA% settings & keys.
 */
export function launchDownloadedUpdateAndQuit(onBeforeQuit?: () => void): {
  ok: boolean;
  message: string;
} {
  const ready = getReadyUpdateInstaller();
  if (!ready) {
    return { ok: false, message: 'No downloaded update is ready to install yet.' };
  }

  if (process.platform !== 'win32') {
    return { ok: false, message: 'On Linux, download the latest .AppImage or .deb directly from GitHub Releases.' };
  }

  const updatesRoot = path.resolve(getUpdatesDir()) + path.sep;
  const resolved = path.resolve(ready.filePath);
  if (!resolved.startsWith(updatesRoot) || !resolved.toLowerCase().endsWith('.exe')) {
    return { ok: false, message: 'Refused to launch update outside verified updates directory.' };
  }

  const isInstalledApp = app.isPackaged && !process.env.PORTABLE_EXECUTABLE_FILE;
  const escPs = (s: string) => s.replace(/'/g, "''");

  if (isInstalledApp) {
    const exePath = process.execPath;
    const installDir = path.dirname(exePath);
    const psScript = [
      `try { Wait-Process -Id ${process.pid} -Timeout 15 -ErrorAction SilentlyContinue } catch {}`,
      'Start-Sleep -Milliseconds 400',
      `$p = Start-Process -FilePath '${escPs(resolved)}' -ArgumentList @('/S', '/D=${escPs(installDir)}') -PassThru -Wait`,
      `if (Test-Path '${escPs(exePath)}') { Start-Process -FilePath '${escPs(exePath)}' }`,
    ].join('; ');
    const encoded = Buffer.from(psScript, 'utf16le').toString('base64');
    spawn('powershell.exe', ['-NoProfile', '-WindowStyle', 'Hidden', '-EncodedCommand', encoded], {
      detached: true,
      windowsHide: true,
      stdio: 'ignore',
    }).unref();
  } else {
    spawn(resolved, [], {
      detached: true,
      stdio: 'ignore',
    }).unref();
  }

  onBeforeQuit?.();
  setTimeout(() => app.quit(), 350);
  return { ok: true, message: `Installing Mr. Handy v${ready.version}…` };
}
