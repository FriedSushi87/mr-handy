import { app } from 'electron';

export interface UpdateCheckResult {
  ok: boolean;
  currentVersion: string;
  latestVersion: string;
  updateAvailable: boolean;
  releaseUrl: string;
  releaseTitle?: string;
  downloadUrl?: string;
  error?: string;
}

const GITHUB_RELEASES_API = 'https://api.github.com/repos/FriedSushi87/mr-handy/releases';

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
      draft?: boolean;
      html_url?: string;
      assets?: Array<{ name?: string; browser_download_url?: string }>;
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

    return {
      ok: true,
      currentVersion,
      latestVersion: latestClean,
      updateAvailable: isNewerVersion(latestClean, currentVersion),
      releaseUrl: latest.html_url || fallbackUrl,
      releaseTitle: latest.name || latest.tag_name,
      downloadUrl: setupAsset?.browser_download_url || anyExe?.browser_download_url || latest.html_url || fallbackUrl,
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
