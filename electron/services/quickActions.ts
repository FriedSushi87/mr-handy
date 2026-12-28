import { shell } from 'electron';
import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { fetchInstantWeather } from './mediaAndSearch';
import { getLinuxSystemVitals, runLinuxQuickSystemAction } from './linuxAdapter';
import { VoiceRoutine } from './settingsStore';
import { formatDurationHuman, TimerManager } from './timerManager';
import { uiaWorker } from './uiaEngine';

const execFileAsync = promisify(execFile);

export type QuickActionKind =
  | 'volume_up'
  | 'volume_down'
  | 'volume_mute'
  | 'volume_mute_on'
  | 'volume_mute_off'
  | 'set_volume'
  | 'mute_app'
  | 'unmute_app'
  | 'set_app_volume'
  | 'windows_notifications'
  | 'close_app'
  | 'set_brightness'
  | 'media_play_pause'
  | 'media_next'
  | 'media_prev'
  | 'show_desktop'
  | 'snap_left'
  | 'snap_right'
  | 'maximize_window'
  | 'minimize_window'
  | 'close_window'
  | 'switch_window'
  | 'lock_pc'
  | 'launch_app'
  | 'current_time'
  | 'now_playing'
  | 'play_music'
  | 'system_vitals'
  | 'open_url'
  | 'open_settings'
  | 'toggle_dark_mode';

/**
 * Fires a Windows virtual media/system key via our pre-warmed persistent UIA/Win32 worker (<15ms, zero cold PowerShell!).
 */
async function sendVirtualKey(vkCode: number, repeat = 1): Promise<void> {
  const count = Math.max(1, Math.min(10, repeat));
  await uiaWorker.tapVirtualKey(vkCode, count);
}

/**
 * Sends a Win+Key combo via the pre-warmed Win32 worker (<15ms).
 */
async function sendWinCombo(vkCode: number): Promise<void> {
  await uiaWorker.sendModifierCombo(0x5b, vkCode);
}

export interface SystemVitalsReport {
  cpuLoadPct: number;
  ramUsedGb: number;
  ramTotalGb: number;
  ramPct: number;
  topMemoryApps: Array<{ name: string; mb: number }>;
  summary: string;
}

export async function getSystemVitals(): Promise<SystemVitalsReport> {
  if (process.platform === 'linux') {
    return getLinuxSystemVitals();
  }
  const totalBytes = os.totalmem();
  const freeBytes = os.freemem();
  const usedBytes = totalBytes - freeBytes;
  const ramTotalGb = Number((totalBytes / 1024 ** 3).toFixed(1));
  const ramUsedGb = Number((usedBytes / 1024 ** 3).toFixed(1));
  const ramPct = Math.round((usedBytes / totalBytes) * 100);

  let cpuLoadPct = 0;
  let topMemoryApps: Array<{ name: string; mb: number }> = [];

  try {
    // Prefer pre-warmed persistent PowerShell worker (<50ms, zero cold startup!)
    const fast = await uiaWorker.getSystemVitalsFast();
    if (fast.ok && (fast.top.length > 0 || fast.cpu >= 0)) {
      cpuLoadPct = fast.cpu;
      topMemoryApps = fast.top;
    } else {
      throw new Error('warm worker fallback');
    }
  } catch {
    try {
      const script = `
$cpu = (Get-CimInstance Win32_Processor | Measure-Object -Property LoadPercentage -Average).Average
$procs = Get-Process | Group-Object ProcessName | ForEach-Object {
  [pscustomobject]@{
    name = $_.Name
    mb = [math]::Round(($_.Group | Measure-Object WorkingSet64 -Sum).Sum / 1MB)
  }
} | Sort-Object mb -Descending | Select-Object -First 6
@{ cpu = [int]$cpu; top = $procs } | ConvertTo-Json -Depth 3 -Compress
`.trim();

      const { stdout } = await execFileAsync(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-Command', script],
        { windowsHide: true, timeout: 6000 }
      );
      const parsed = JSON.parse(stdout.trim() || '{}') as {
        cpu?: number;
        top?: Array<{ name?: string; mb?: number }>;
      };
      cpuLoadPct = Number(parsed.cpu || 0);
      if (Array.isArray(parsed.top)) {
        topMemoryApps = parsed.top
          .filter((p) => p?.name)
          .map((p) => ({ name: String(p.name), mb: Number(p.mb || 0) }));
      }
    } catch {
      // fallback to basic OS mem stats
    }
  }

  const topText = topMemoryApps.length
    ? `Top RAM: ${topMemoryApps
        .slice(0, 4)
        .map((a) => `${a.name} (${a.mb >= 1024 ? `${(a.mb / 1024).toFixed(1)} GB` : `${a.mb} MB`})`)
        .join(', ')}`
    : '';

  return {
    cpuLoadPct,
    ramUsedGb,
    ramTotalGb,
    ramPct,
    topMemoryApps,
    summary: `CPU ${cpuLoadPct}% • RAM ${ramUsedGb}/${ramTotalGb} GB (${ramPct}%)${topText ? ` • ${topText}` : ''}`,
  };
}

const SETTINGS_URI_MAP: Record<string, string> = {
  privacy: 'ms-settings:privacy',
  sound: 'ms-settings:sound',
  audio: 'ms-settings:sound',
  display: 'ms-settings:display',
  bluetooth: 'ms-settings:bluetooth',
  wifi: 'ms-settings:network-wifi',
  network: 'ms-settings:network-status',
  notifications: 'ms-settings:notifications',
  apps: 'ms-settings:appsfeatures',
  update: 'ms-settings:windowsupdate',
  power: 'ms-settings:powersleep',
  storage: 'ms-settings:storagesense',
  startup: 'ms-settings:startupapps',
};

const APP_LAUNCH_MAP: Record<string, string> = {
  firefox: 'firefox.exe',
  chrome: 'chrome.exe',
  edge: 'msedge.exe',
  notepad: 'notepad.exe',
  calculator: 'calc.exe',
  calc: 'calc.exe',
  explorer: 'explorer.exe',
  files: 'explorer.exe',
  'file explorer': 'explorer.exe',
  'task manager': 'taskmgr.exe',
  taskmgr: 'taskmgr.exe',
  terminal: 'wt.exe',
  powershell: 'powershell.exe',
  cmd: 'cmd.exe',
  paint: 'mspaint.exe',
  vscode: 'code',
  'vs code': 'code',
  'visual studio code': 'code',
  steam: 'steam://open/main',
  spotify: 'spotify:',
  discord: 'discord://',
  snip: 'ms-screenclip:',
  screenshot: 'ms-screenclip:',
};

const WEB_SITE_LAUNCH_MAP: Record<string, string> = {
  youtube: 'https://www.youtube.com',
  'youtube music': 'https://music.youtube.com',
  gmail: 'https://mail.google.com',
  github: 'https://github.com',
  reddit: 'https://www.reddit.com',
  netflix: 'https://www.netflix.com',
  twitch: 'https://www.twitch.tv',
  amazon: 'https://www.amazon.com',
  'google calendar': 'https://calendar.google.com',
  'google drive': 'https://drive.google.com',
};

/**
 * Controls Windows-LOCAL notification toasts & notification sounds (strictly on this PC;
 * never modifies cloud/account status such as Discord Do Not Disturb so Android stays unaffected).
 */
export async function controlWindowsNotifications(
  rawSpec: string
): Promise<{ ok: boolean; message: string }> {
  const spec = String(rawSpec || '').trim().toLowerCase();
  const isEnable = /\b(enable|unmute|turn on|allow|restore|resume|on)\b/.test(spec) && !/\b(disable|mute|off|silence|quiet)\b/.test(spec);
  const soundsOnly = /\bsounds?\b/.test(spec) && !/\ball\b/.test(spec);
  // Optional per-app target: "mute_app:discord" or "unmute_app:discord"
  const appMatch = spec.match(/^(?:mute|unmute|disable|enable)_app:(.+)$/i);
  const targetApp = appMatch ? appMatch[1].trim() : '';

  try {
    if (targetApp) {
      const safeQ = targetApp.replace(/['"`$;&|<>]/g, '');
      const val = isEnable ? 1 : 0;
      const ps = `
$root = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Notifications\\Settings'
$matched = @()
if (Test-Path $root) {
  Get-ChildItem $root -ErrorAction SilentlyContinue | Where-Object { $_.PSChildName -match [regex]::Escape('${safeQ}') } | ForEach-Object {
    Set-ItemProperty -Path $_.PSPath -Name Enabled -Value ${val} -Type DWord -ErrorAction SilentlyContinue
    Set-ItemProperty -Path $_.PSPath -Name SoundFile -Value $(if (${val} -eq 0) { '' } else { 'ms-winsoundevent:Notification.Default' }) -ErrorAction SilentlyContinue
    $matched += $_.PSChildName
  }
}
$matched -join '|'
`.trim();
      const { stdout } = await execFileAsync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], {
        windowsHide: true,
        timeout: 4500,
      });
      const found = stdout.trim().split('|').filter(Boolean);
      // Also mute/unmute the app's WASAPI audio session so in-app chimes (like Discord's own sound engine!) go silent immediately
      const audioRes = await uiaWorker.controlAppAudio(safeQ, { mute: !isEnable }).catch(() => ({ ok: false, matched: [] as string[], sessions: [] as string[] }));
      const didAudio = audioRes.matched.length > 0;
      const verb = isEnable ? 'Re-enabled' : 'Silenced';
      if (didAudio && found.length) {
        return {
          ok: true,
          message: `${verb} ${targetApp}'s audio and Windows notifications on this PC (your phone notifications remain unaffected).`,
        };
      }
      if (didAudio) {
        return {
          ok: true,
          message: `${verb} ${audioRes.matched.join(', ')} in the Windows Volume Mixer on this PC (your phone notifications remain unaffected).`,
        };
      }
      if (found.length) {
        return {
          ok: true,
          message: `${verb} Windows notifications for ${targetApp} on this PC (your phone notifications remain unaffected).`,
        };
      }
      return {
        ok: false,
        message: `Could not find an active audio session or Windows notification entry for "${targetApp}" on this PC.`,
      };
    }

    const val = isEnable ? 1 : 0;
    const ps = soundsOnly
      ? `
$p = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Notifications\\Settings'
if (-not (Test-Path $p)) { New-Item -Path $p -Force | Out-Null }
Set-ItemProperty -Path $p -Name NOC_GLOBAL_SETTING_ALLOW_NOTIFICATION_SOUND -Value ${val} -Type DWord
'ok'
`.trim()
      : `
$p1 = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\PushNotifications'
if (-not (Test-Path $p1)) { New-Item -Path $p1 -Force | Out-Null }
Set-ItemProperty -Path $p1 -Name ToastEnabled -Value ${val} -Type DWord
$p2 = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Notifications\\Settings'
if (-not (Test-Path $p2)) { New-Item -Path $p2 -Force | Out-Null }
Set-ItemProperty -Path $p2 -Name NOC_GLOBAL_SETTING_TOASTS_ENABLED -Value ${val} -Type DWord
Set-ItemProperty -Path $p2 -Name NOC_GLOBAL_SETTING_ALLOW_NOTIFICATION_SOUND -Value ${val} -Type DWord
'ok'
`.trim();
    await execFileAsync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], {
      windowsHide: true,
      timeout: 4500,
    });
    if (soundsOnly) {
      return {
        ok: true,
        message: isEnable
          ? 'Re-enabled Windows notification sounds on this PC.'
          : 'Disabled Windows notification sounds on this PC (your Android notifications remain untouched).',
      };
    }
    return {
      ok: true,
      message: isEnable
        ? 'Re-enabled Windows notifications and sounds on this PC.'
        : 'Disabled Windows notifications and sounds on this PC (your Android notifications remain untouched).',
    };
  } catch (err) {
    return { ok: false, message: `Could not update Windows notifications: ${String((err as Error)?.message || err)}` };
  }
}

async function sendAltCombo(vkCode: number): Promise<void> {
  await uiaWorker.sendModifierCombo(0x12, vkCode);
}

/**
 * Reads what song/video is currently playing on Windows in <250ms ($0) using
 * Windows Global System Media Transport Controls + Spotify/browser window-title fallback.
 */
export async function getNowPlaying(): Promise<{ ok: boolean; message: string }> {
  try {
    const ps = `
$result = ""
try {
  Add-Type -AssemblyName System.Runtime.WindowsRuntime | Out-Null
  $asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1' })[0]
  Function Await($WinRtTask, $ResultType) {
    $asTask = $asTaskGeneric.MakeGenericMethod($ResultType)
    $netTask = $asTask.Invoke($null, @($WinRtTask))
    $netTask.Wait(1500) | Out-Null
    $netTask.Result
  }
  [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType=WindowsRuntime] | Out-Null
  $mgr = Await ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])
  $session = $mgr.GetCurrentSession()
  if ($session -ne $null) {
    $props = Await ($session.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties])
    $appId = $session.SourceAppUserModelId
    if ($props.Title) {
      $artist = if ($props.Artist) { " by $($props.Artist)" } else { "" }
      $result = "$($props.Title)$artist ($appId)"
    }
  }
} catch {}
if (-not $result) {
  $sp = Get-Process -Name Spotify -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowTitle -and $_.MainWindowTitle -ne 'Spotify' -and $_.MainWindowTitle -ne 'Spotify Free' -and $_.MainWindowTitle -ne 'Spotify Premium' } | Select-Object -First 1
  if ($sp) { $result = "$($sp.MainWindowTitle) (Spotify)" }
}
if (-not $result) {
  $br = Get-Process -Name firefox,chrome,msedge -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowTitle -match 'YouTube|Spotify|Apple Music|Amazon Music|SoundCloud' } | Select-Object -First 1
  if ($br) { $result = "$($br.MainWindowTitle) ($($br.ProcessName))" }
}
$result
`.trim();

    const { stdout } = await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', ps],
      { windowsHide: true, timeout: 3500 }
    );
    const out = String(stdout || '').trim();
    if (out) {
      return { ok: true, message: `Currently playing: ${out}` };
    }
    return { ok: true, message: 'No active media playback detected right now.' };
  } catch {
    return { ok: false, message: 'Could not read current media playback.' };
  }
}

export type SpotifyMcpRunner = (query: string) => Promise<{ ok: boolean; message: string } | null>;
let spotifyMcpRunner: SpotifyMcpRunner | null = null;

export function setSpotifyMcpRunner(runner: SpotifyMcpRunner | null): void {
  spotifyMcpRunner = runner;
}

export function findNativeSpotifyCli(): string | null {
  if (process.platform !== 'win32') return null;
  const candidates = [
    path.join(process.env.APPDATA || '', 'Spotify', 'spotify_cli.exe'),
    path.join(process.env.LOCALAPPDATA || '', 'Spotify', 'spotify_cli.exe'),
  ];
  for (const p of candidates) {
    if (p && fs.existsSync(p)) return p;
  }
  return null;
}

export interface SpotifyCliSearchResult {
  uri: string;
  label: string;
  kind: 'artist' | 'track' | 'album' | 'playlist';
}

export function pickBestSpotifyCliSearchUri(
  query: string,
  data: {
    artists?: Array<{ uri?: string; name?: string }>;
    tracks?: Array<{ uri?: string; name?: string; artists?: string[] }>;
    albums?: Array<{ uri?: string; name?: string; artists?: string[] }>;
    playlists?: Array<{ uri?: string; name?: string }>;
    categories_order?: string[];
  }
): SpotifyCliSearchResult | null {
  const cleanLow = query.trim().toLowerCase();
  const artists = Array.isArray(data?.artists) ? data.artists : [];
  const tracks = Array.isArray(data?.tracks) ? data.tracks : [];
  const albums = Array.isArray(data?.albums) ? data.albums : [];
  const playlists = Array.isArray(data?.playlists) ? data.playlists : [];

  // 1. Exact artist name match wins immediately (e.g. "Ott", "Audioslave", "Nickelback")
  const exactArtist = artists.find((a) => a?.uri && String(a.name || '').trim().toLowerCase() === cleanLow);
  if (exactArtist?.uri) {
    return { uri: exactArtist.uri, label: exactArtist.name || query, kind: 'artist' };
  }

  // 2. Exact track title match (e.g. "Last Resort", "Bohemian Rhapsody")
  const exactTrack = tracks.find((t) => t?.uri && String(t.name || '').trim().toLowerCase() === cleanLow);
  if (exactTrack?.uri) {
    const by = exactTrack.artists?.[0] ? ` by ${exactTrack.artists[0]}` : '';
    return { uri: exactTrack.uri, label: `${exactTrack.name}${by}`, kind: 'track' };
  }

  // 3. Respect Spotify's own top category ranking (artists / tracks / albums / playlists)
  const order = Array.isArray(data?.categories_order) && data.categories_order.length
    ? data.categories_order
    : ['artists', 'tracks', 'albums', 'playlists'];

  for (const cat of order) {
    if (cat === 'artists' && artists[0]?.uri) {
      return { uri: artists[0].uri, label: artists[0].name || query, kind: 'artist' };
    }
    if (cat === 'tracks' && tracks[0]?.uri) {
      const by = tracks[0].artists?.[0] ? ` by ${tracks[0].artists[0]}` : '';
      return { uri: tracks[0].uri, label: `${tracks[0].name || query}${by}`, kind: 'track' };
    }
    if (cat === 'albums' && albums[0]?.uri) {
      return { uri: albums[0].uri, label: albums[0].name || query, kind: 'album' };
    }
    if (cat === 'playlists' && playlists[0]?.uri) {
      return { uri: playlists[0].uri, label: playlists[0].name || query, kind: 'playlist' };
    }
  }
  return null;
}

export function matchSpotifyConnectDevice(
  requestedDevice: string,
  devices: Array<{ device_id?: string; name?: string; device_type?: string; is_self?: boolean; is_active?: boolean }>
): { device_id: string; name: string } | null {
  const reqLow = requestedDevice.trim().toLowerCase();
  if (!reqLow) return null;
  if (reqLow === 'smartphone' || reqLow === 'phone' || reqLow === 'android' || reqLow === 'mobile') {
    const phone = devices.find(
      (d) => d.device_id && String(d.device_type || '').toLowerCase() === 'smartphone'
    );
    return phone?.device_id ? { device_id: phone.device_id, name: phone.name || 'Phone' } : null;
  }
  const exact = devices.find((d) => d.device_id && String(d.name || '').toLowerCase() === reqLow);
  if (exact?.device_id) return { device_id: exact.device_id, name: exact.name || requestedDevice };
  const partial = devices.find((d) => d.device_id && String(d.name || '').toLowerCase().includes(reqLow));
  if (partial?.device_id) return { device_id: partial.device_id, name: partial.name || requestedDevice };
  return null;
}

async function playViaNativeSpotifyCli(rawQuery: string): Promise<{ ok: boolean; message: string } | null> {
  const cliPath = findNativeSpotifyCli();
  if (!cliPath) return null;

  // Support optional Spotify Connect target: "play Ott on Kitchen Alexa", "play Ott on smartphone"
  let query = rawQuery.trim();
  let requestedDevice = '';
  const devMatch = query.match(/^(.+?)\s+on\s+(?:my\s+|the\s+)?(.{2,40})$/i);
  if (devMatch && !/^(spotify|youtube|youtube music|apple music|amazon music)$/i.test(devMatch[2].trim())) {
    query = devMatch[1].trim();
    requestedDevice = devMatch[2].trim();
  }

  const runCli = async (args: string[], timeout = 6500): Promise<string> => {
    const { stdout } = await execFileAsync(cliPath, args, { windowsHide: true, timeout });
    return String(stdout || '').trim();
  };

  // Ensure Spotify desktop daemon is alive so spotify_cli can communicate with it
  const running = await isSpotifyRunning();
  if (!running) {
    const spExe = path.join(path.dirname(cliPath), 'Spotify.exe');
    if (fs.existsSync(spExe)) {
      spawn('explorer.exe', [spExe], { windowsHide: true, stdio: 'ignore', detached: true }).unref();
      await new Promise((r) => setTimeout(r, 2600));
    }
  }

  try {
    // 1. Resolve target Spotify Connect device (named speaker / smartphone OR active device OR local PC is_self)
    let deviceArg: string[] = [];
    let deviceLabel = '';
    const isPhoneTarget = /^(smartphone|phone|android|mobile)$/i.test(requestedDevice);
    try {
      const devJson = JSON.parse(await runCli(['devices', 'list', '--format', 'json'], 4500)) as {
        active_device_id?: string;
        devices?: Array<{ device_id?: string; name?: string; device_type?: string; is_self?: boolean; is_active?: boolean }>;
      };
      const devices = Array.isArray(devJson.devices) ? devJson.devices : [];
      if (requestedDevice) {
        const found = matchSpotifyConnectDevice(requestedDevice, devices);
        if (found) {
          deviceArg = ['--device', found.device_id];
          deviceLabel = ` on ${found.name}`;
        } else if (isPhoneTarget) {
          // Strict guard: never accidentally blast audio on PC speakers when Android asked for smartphone playback!
          return { ok: false, message: 'No awake smartphone found in Spotify Connect devices.' };
        }
      } else if (!devJson.active_device_id) {
        const selfDev = devices.find((d) => d.is_self && d.device_id) || devices[0];
        if (selfDev?.device_id) {
          deviceArg = ['--device', selfDev.device_id];
          deviceLabel = selfDev.name ? ` (${selfDev.name})` : '';
        }
      }
    } catch {
      if (isPhoneTarget) {
        return { ok: false, message: 'Could not query Spotify Connect devices.' };
      }
    }

    // 2. Resolve exact Spotify URI via official Spotify catalog search
    const isLikedSongs = /^(?:my\s+)?liked\s+songs?$/i.test(query);
    let targetUri = '';
    let resolvedLabel = query;
    if (isLikedSongs) {
      targetUri = 'spotify:collection:tracks';
      resolvedLabel = 'Liked Songs';
    } else {
      const searchRaw = await runCli(['search', query, '--limit', '5', '--format', 'json'], 6000);
      const searchData = JSON.parse(searchRaw || '{}');
      const picked = pickBestSpotifyCliSearchUri(query, searchData);
      if (!picked?.uri) return null;
      targetUri = picked.uri;
      resolvedLabel = picked.label;
    }

    // 3. Start playback natively via Spotify CLI!
    await runCli(['play', targetUri, ...deviceArg], 6500);
    return {
      ok: true,
      message: `Playing "${resolvedLabel}" on Spotify${deviceLabel}!`,
    };
  } catch {
    return null;
  }
}

/**
 * Picks the best Spotify Artist/Track URI from Wikidata wbsearchentities + wbgetentities,
 * strongly preferring exact label matches (so "ott" picks Ott, NOT Ott Lepland!) and music descriptions.
 */
export function pickBestWikidataSpotifyUri(
  query: string,
  searchItems: Array<{ id?: string; label?: string; description?: string }>,
  entities: Record<
    string,
    {
      claims?: {
        P1902?: Array<{ mainsnak?: { datavalue?: { value?: string } } }>;
        P2207?: Array<{ mainsnak?: { datavalue?: { value?: string } } }>;
      };
    }
  >
): { uri: string; resolvedName?: string } {
  const cleanLow = query.trim().toLowerCase();
  const candidates: Array<{ uri: string; name?: string; score: number }> = [];

  for (const item of searchItems || []) {
    const id = item?.id;
    if (!id) continue;
    const claims = entities?.[id]?.claims;
    const trackId = claims?.P2207?.[0]?.mainsnak?.datavalue?.value;
    const artistId = claims?.P1902?.[0]?.mainsnak?.datavalue?.value;
    if (!trackId && !artistId) continue;

    const label = String(item.label || '').trim();
    const labelLow = label.toLowerCase();
    const descLow = String(item.description || '').toLowerCase();
    let score = 0;

    if (labelLow === cleanLow) score += 20;
    else if (labelLow.startsWith(`${cleanLow} `)) score += 4;
    else if (labelLow.includes(cleanLow)) score += 2;

    if (/\b(musician|band|electronic|producer|dj|singer|rapper|composer|record producer|music group|song|track|single)\b/i.test(descLow)) {
      score += 6;
    }
    if (artistId && !/\b(song|track|album)\b/i.test(cleanLow)) score += 3;
    if (trackId && /\b(song|track)\b/i.test(cleanLow)) score += 5;

    candidates.push({
      uri: trackId && !artistId ? `spotify:track:${trackId}` : artistId ? `spotify:artist:${artistId}` : `spotify:track:${trackId}`,
      name: label || undefined,
      score,
    });
  }

  candidates.sort((a, b) => b.score - a.score);
  const top = candidates[0];
  return top ? { uri: top.uri, resolvedName: top.name } : { uri: '' };
}

/**
 * Fast (<1.5s, $0) multi-platform music launcher:
 * Supports youtube, youtube_music, spotify, apple_music, amazon_music.
 */
async function resolveSpotifyUri(query: string): Promise<{ uri: string; resolvedName?: string }> {
  const cleanQ = query.trim();
  const lookupWikidata = async (term: string): Promise<{ uri: string; resolvedName?: string }> => {
    try {
      const sRes = await fetch(
        `https://www.wikidata.org/w/api.php?action=wbsearchentities&language=en&format=json&limit=15&search=${encodeURIComponent(term)}`,
        { headers: { 'User-Agent': 'MrHandy/0.9' }, signal: AbortSignal.timeout(2600) }
      );
      if (!sRes.ok) return { uri: '' };
      const sData = (await sRes.json()) as {
        search?: Array<{ id?: string; label?: string; description?: string }>;
      };
      const items = (sData.search || []).filter((x) => Boolean(x?.id));
      if (!items.length) return { uri: '' };
      const ids = items.map((x) => x.id as string);
      const eRes = await fetch(
        `https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&props=claims&ids=${ids.join('|')}`,
        { headers: { 'User-Agent': 'MrHandy/0.9' }, signal: AbortSignal.timeout(2600) }
      );
      if (!eRes.ok) return { uri: '' };
      const eData = (await eRes.json()) as {
        entities?: Record<
          string,
          { claims?: { P1902?: Array<{ mainsnak?: { datavalue?: { value?: string } } }>; P2207?: Array<{ mainsnak?: { datavalue?: { value?: string } } }> } }
        >;
      };
      return pickBestWikidataSpotifyUri(cleanQ, items, eData.entities || {});
    } catch {
      return { uri: '' };
    }
  };

  let hit = await lookupWikidata(cleanQ);
  if (!hit.uri || (hit.resolvedName && hit.resolvedName.toLowerCase() !== cleanQ.toLowerCase())) {
    const musHit = await lookupWikidata(`${cleanQ} musician`);
    if (musHit.uri && musHit.resolvedName?.toLowerCase() === cleanQ.toLowerCase()) {
      hit = musHit;
    } else if (!hit.uri && musHit.uri) {
      hit = musHit;
    }
  }
  if (!hit.uri) {
    hit = await lookupWikidata(`${cleanQ} band`);
  }

  // Fallback: normalize artist via iTunes Search API (<150ms) and retry Wikidata!
  if (!hit.uri) {
    try {
      const itRes = await fetch(
        `https://itunes.apple.com/search?media=music&entity=song&limit=1&term=${encodeURIComponent(cleanQ)}`,
        { signal: AbortSignal.timeout(2200) }
      );
      if (itRes.ok) {
        const itData = (await itRes.json()) as {
          results?: Array<{ artistName?: string; trackName?: string }>;
        };
        const top = itData.results?.[0];
        if (top?.artistName) {
          hit = await lookupWikidata(`${top.artistName} musician`);
          if (!hit.uri) hit = await lookupWikidata(top.artistName);
        }
      }
    } catch {
      // ignore
    }
  }

  return { uri: hit.uri || `spotify:search:${encodeURIComponent(cleanQ)}`, resolvedName: hit.resolvedName };
}

/**
 * Uses Per-Monitor DPI-Aware Windows UIAutomation + InvokePattern / physical-pixel click (~1-9s cold-start resilient, $0)
 * to restore/focus Spotify, wait for the requested artist/track page to render, and click the green Play button reliably!
 */
async function clickSpotifyPlayButton(queryHint = ''): Promise<boolean> {
  const safeHint = queryHint.replace(/['"`$\\]/g, '').trim().slice(0, 40);
  try {
    const ps = `
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class SpClick {
  [StructLayout(LayoutKind.Sequential)] public struct PT { public int X; public int Y; }
  [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr value);
  [DllImport("user32.dll")] public static extern bool GetCursorPos(out PT pt);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int X, int Y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint f, uint dx, uint dy, uint d, UIntPtr e);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
  public static void InitDpi() {
    try { SetProcessDpiAwarenessContext((IntPtr)(-4)); } catch {}
  }
  public static void ClickAt(int x, int y) {
    PT prev; GetCursorPos(out prev);
    SetCursorPos(x, y);
    System.Threading.Thread.Sleep(55);
    mouse_event(0x0002, 0, 0, 0, UIntPtr.Zero);
    System.Threading.Thread.Sleep(30);
    mouse_event(0x0004, 0, 0, 0, UIntPtr.Zero);
    System.Threading.Thread.Sleep(55);
    SetCursorPos(prev.X, prev.Y);
  }
}
"@
[SpClick]::InitDpi()
$hint = '${safeHint}'
for ($try = 0; $try -lt 14; $try++) {
  $sp = Get-Process Spotify -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1
  if ($sp) {
    if ([SpClick]::IsIconic($sp.MainWindowHandle)) {
      [void][SpClick]::ShowWindow($sp.MainWindowHandle, 9)
    } else {
      [void][SpClick]::ShowWindow($sp.MainWindowHandle, 5)
    }
    [void][SpClick]::SetForegroundWindow($sp.MainWindowHandle)
    Start-Sleep -Milliseconds 140
    $root = [System.Windows.Automation.AutomationElement]::FromHandle($sp.MainWindowHandle)
    $winRect = $root.Current.BoundingRectangle
    $cond = New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::ControlTypeProperty, [System.Windows.Automation.ControlType]::Button)
    $btns = $root.FindAll([System.Windows.Automation.TreeScope]::Descendants, $cond)
    $hintMatch = $null
    $genericPlay = $null
    foreach ($b in $btns) {
      $name = $b.Current.Name
      if (-not $name) { continue }
      if ($name -match 'Play Queue|Playing View|Play on|Player|Playlist|Previous|Next|Now Playing') { continue }
      $rect = $b.Current.BoundingRectangle
      if ([double]::IsInfinity($rect.Left) -or $rect.Width -lt 28 -or $rect.Height -lt 28) { continue }
      # Strictly exclude the top title bar AND the bottom ~175px mini-player bar (100%-150% DPI safe)
      # so we NEVER click a paused track in the bottom bar (e.g. Papa Roach)!
      $maxMainY = [Math]::Min($winRect.Bottom - 175, $winRect.Top + ($winRect.Height * 0.72))
      if ($rect.Top -le ($winRect.Top + 70) -or $rect.Bottom -ge $maxMainY) { continue }
      if ($hint -and $name -match ('^Pause\\s+.*' + [regex]::Escape($hint))) {
        Write-Output ("PLAY_CLICKED:ALREADY_PLAYING:" + $name)
        exit 0
      }
      if ($hint -and $name -match ('^Play\\s+.*' + [regex]::Escape($hint))) {
        $hintMatch = $b
        break
      }
      if ($name -match '^Play(\\s|$)' -and -not $genericPlay) {
        $genericPlay = $b
      }
    }
    $best = if ($hintMatch) { $hintMatch } elseif ($try -ge 3) { $genericPlay } else { $null }
    if ($best) {
      $r = $best.Current.BoundingRectangle
      $cx = [int]($r.Left + $r.Width / 2)
      $cy = [int]($r.Top + $r.Height / 2)
      [SpClick]::ClickAt($cx, $cy)
      Start-Sleep -Milliseconds 300
      $pat = $null
      $afterName = ''
      try { $afterName = $best.Current.Name } catch {}
      if ($afterName -match '^Play(\\s|$)' -and $best.TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern, [ref]$pat)) {
        try { $pat.Invoke() } catch {}
      }
      Write-Output ("PLAY_CLICKED:" + $best.Current.Name + "@" + $cx + "," + $cy)
      exit 0
    }
  }
  Start-Sleep -Milliseconds 550
}
Write-Output "PLAY_NOT_FOUND"
`.trim();

    const { stdout } = await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', ps],
      { windowsHide: true, timeout: 15000 }
    );
    return stdout.includes('PLAY_CLICKED:');
  } catch {
    return false;
  }
}

async function isSpotifyRunning(): Promise<boolean> {
  try {
    const { stdout } = await execFileAsync(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        '(Get-Process Spotify -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 }).Count',
      ],
      { windowsHide: true, timeout: 2500 }
    );
    return Number(stdout.trim()) > 0;
  } catch {
    return false;
  }
}

async function playMusicFast(rawValue: string): Promise<{ ok: boolean; message: string }> {
  let service = 'youtube';
  let query = rawValue.trim();
  if (rawValue.includes('|')) {
    const [svc, ...rest] = rawValue.split('|');
    service = svc.trim().toLowerCase();
    query = rest.join('|').trim();
  }
  if (!query) return { ok: false, message: 'No artist, song, or playlist specified.' };

  if (service === 'youtube' || service === 'youtube_music' || service === 'yt' || service === 'ytmusic') {
    const isYtMusic = service === 'youtube_music' || service === 'ytmusic';
    try {
      const searchRes = await fetch(
        `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`,
        {
          headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) MrHandy/0.7' },
          signal: AbortSignal.timeout(4000),
        }
      );
      if (searchRes.ok) {
        const html = await searchRes.text();
        const vidMatch = html.match(/"videoId":"([a-zA-Z0-9_-]{11})"/);
        if (vidMatch && vidMatch[1]) {
          const watchUrl = isYtMusic
            ? `https://music.youtube.com/watch?v=${vidMatch[1]}`
            : `https://www.youtube.com/watch?v=${vidMatch[1]}`;
          await shell.openExternal(watchUrl);
          return {
            ok: true,
            message: `Opened "${query}" on ${isYtMusic ? 'YouTube Music' : 'YouTube'} (${watchUrl}) — auto-playing now!`,
          };
        }
      }
    } catch {
      // fallback to search URL
    }
    const fallbackUrl = isYtMusic
      ? `https://music.youtube.com/search?q=${encodeURIComponent(query)}`
      : `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`;
    await shell.openExternal(fallbackUrl);
    return { ok: true, message: `Opened ${isYtMusic ? 'YouTube Music' : 'YouTube'} search for "${query}".` };
  }

  if (service === 'spotify') {
    // Priority 1: Spotify Web API MCP whenever connected
    if (spotifyMcpRunner) {
      try {
        const mcpHit = await spotifyMcpRunner(query);
        if (mcpHit?.ok) return mcpHit;
      } catch {
        // fall through to native Spotify CLI
      }
    }

    // Priority 2: Official built-in Windows Spotify CLI (%APPDATA%\Spotify\spotify_cli.exe)
    // Zero tokens, instant exact artist/track search + direct playback + Spotify Connect speakers!
    const nativeHit = await playViaNativeSpotifyCli(query);
    if (nativeHit) {
      if (nativeHit.ok || /\bsmartphone\b/i.test(query)) {
        return nativeHit;
      }
    }

    const isLikedSongs = /^(?:my\s+)?liked\s+songs?$/i.test(query);
    const [{ uri: targetUri }, running] = await Promise.all([
      isLikedSongs ? Promise.resolve({ uri: 'spotify:collection:tracks' }) : resolveSpotifyUri(query),
      isSpotifyRunning(),
    ]);

    // Launch/navigate detached via explorer.exe so Spotify stays open cleanly
    spawn('explorer.exe', [targetUri], { windowsHide: true, stdio: 'ignore', detached: true }).unref();
    await new Promise((r) => setTimeout(r, running ? 1400 : 3800));
    const started = await clickSpotifyPlayButton(isLikedSongs ? 'Liked Songs' : query);

    return {
      ok: true,
      message: started
        ? `Opened "${query}" in Spotify and started playing!`
        : `Opened "${query}" in Spotify.`,
    };
  }

  if (service === 'apple' || service === 'apple_music') {
    const url = `https://music.apple.com/us/search?term=${encodeURIComponent(query)}`;
    await shell.openExternal(url);
    return { ok: true, message: `Opened "${query}" in Apple Music.` };
  }

  if (service === 'amazon' || service === 'amazon_music') {
    const url = `https://music.amazon.com/search/${encodeURIComponent(query)}`;
    await shell.openExternal(url);
    return { ok: true, message: `Opened "${query}" in Amazon Music.` };
  }

  const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`;
  await shell.openExternal(url);
  return { ok: true, message: `Opened YouTube search for "${query}".` };
}

/**
 * Executes ultra-fast (<150ms) local Windows utility actions without spawning the full desktop agent.
 */
export async function runQuickSystemAction(
  action: QuickActionKind,
  value?: string
): Promise<{ ok: boolean; message: string; vitals?: SystemVitalsReport }> {
  if (process.platform === 'linux') {
    return runLinuxQuickSystemAction(action, value);
  }
  switch (action) {
    case 'volume_up': {
      const steps = Math.max(1, Math.min(8, Number(value) || 3));
      await sendVirtualKey(0xaf, steps); // VK_VOLUME_UP
      return { ok: true, message: `Turned volume up (${steps * 2}%).` };
    }
    case 'volume_down': {
      const steps = Math.max(1, Math.min(8, Number(value) || 3));
      await sendVirtualKey(0xae, steps); // VK_VOLUME_DOWN
      return { ok: true, message: `Turned volume down (${steps * 2}%).` };
    }
    case 'volume_mute':
      await sendVirtualKey(0xad, 1); // VK_VOLUME_MUTE
      return { ok: true, message: 'Toggled system audio mute.' };
    case 'volume_mute_on': {
      const res = await uiaWorker.setMasterMute(true);
      return res.ok
        ? { ok: true, message: 'Muted system audio.' }
        : { ok: false, message: res.error || 'Could not mute system audio.' };
    }
    case 'volume_mute_off': {
      const res = await uiaWorker.setMasterMute(false);
      return res.ok
        ? { ok: true, message: 'Unmuted system audio.' }
        : { ok: false, message: res.error || 'Could not unmute system audio.' };
    }
    case 'mute_app': {
      const targetApp = String(value || '').trim();
      if (!targetApp) return { ok: false, message: 'Specify an app name to mute.' };
      const res = await uiaWorker.controlAppAudio(targetApp, { mute: true });
      if (res.matched.length) {
        return { ok: true, message: `Muted ${res.matched.join(', ')} in the Windows Volume Mixer (other PC apps and your phone remain unaffected).` };
      }
      return {
        ok: false,
        message: `No active Windows audio session matched "${targetApp}".${res.sessions.length ? ` Active audio apps: ${res.sessions.slice(0, 6).join(', ')}` : ''}`,
      };
    }
    case 'unmute_app': {
      const targetApp = String(value || '').trim();
      if (!targetApp) return { ok: false, message: 'Specify an app name to unmute.' };
      const res = await uiaWorker.controlAppAudio(targetApp, { mute: false });
      if (res.matched.length) {
        return { ok: true, message: `Unmuted ${res.matched.join(', ')} in the Windows Volume Mixer.` };
      }
      return {
        ok: false,
        message: `No active Windows audio session matched "${targetApp}".`,
      };
    }
    case 'set_app_volume': {
      const raw = String(value || '').trim();
      const [appPart, pctPart] = raw.includes('|') ? raw.split('|') : [raw, '50'];
      const targetApp = (appPart || '').trim();
      const pct = Math.max(0, Math.min(100, Math.round(Number(pctPart) || 50)));
      if (!targetApp) return { ok: false, message: 'Specify app|percent (e.g., spotify|40).' };
      const res = await uiaWorker.controlAppAudio(targetApp, { volumePct: pct });
      if (res.matched.length) {
        return { ok: true, message: `Set ${res.matched.join(', ')} volume to ${pct}% in Windows Volume Mixer.` };
      }
      return { ok: false, message: `No active Windows audio session matched "${targetApp}".` };
    }
    case 'windows_notifications':
      return controlWindowsNotifications(String(value || 'disable'));
    case 'close_app': {
      const targetApp = String(value || '').trim();
      if (!targetApp) return { ok: false, message: 'Specify an app name to close.' };
      const res = await uiaWorker.closeApp(targetApp, false);
      return res.ok
        ? { ok: true, message: `Closed ${res.names.join(', ') || targetApp}.` }
        : { ok: false, message: `No open window matched "${targetApp}".` };
    }
    case 'set_volume': {
      const pct = Math.max(0, Math.min(100, Math.round(Number(value) || 50)));
      const res = await uiaWorker.setMasterVolumePercent(pct);
      return res.ok
        ? { ok: true, message: `Set master volume to ${res.pct ?? pct}%.` }
        : { ok: false, message: res.error || 'Could not set volume percentage.' };
    }
    case 'set_brightness': {
      const pct = Math.max(5, Math.min(100, Math.round(Number(value) || 70)));
      const res = await uiaWorker.setBrightnessPercent(pct);
      return res.ok
        ? { ok: true, message: `Set display brightness to ${res.pct ?? pct}%.` }
        : { ok: false, message: res.error || 'Display brightness WMI is not supported on this monitor.' };
    }
    case 'toggle_dark_mode': {
      const ps = `
$path = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize'
$cur = (Get-ItemProperty -Path $path -Name AppsUseLightTheme -ErrorAction SilentlyContinue).AppsUseLightTheme
$next = if ($cur -eq 0) { 1 } else { 0 }
Set-ItemProperty -Path $path -Name AppsUseLightTheme -Value $next
Set-ItemProperty -Path $path -Name SystemUsesLightTheme -Value $next
if ($next -eq 0) { 'dark' } else { 'light' }
`.trim();
      const { stdout } = await execFileAsync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], {
        windowsHide: true,
        timeout: 4000,
      });
      const mode = stdout.trim() === 'light' ? 'Light' : 'Dark';
      return { ok: true, message: `Switched Windows theme to ${mode} mode.` };
    }
    case 'media_play_pause':
      await sendVirtualKey(0xb3, 1); // VK_MEDIA_PLAY_PAUSE
      return { ok: true, message: 'Toggled media play/pause.' };
    case 'media_next':
      await sendVirtualKey(0xb0, 1); // VK_MEDIA_NEXT_TRACK
      return { ok: true, message: 'Skipped to next media track.' };
    case 'media_prev':
      await sendVirtualKey(0xb1, 1); // VK_MEDIA_PREV_TRACK
      return { ok: true, message: 'Returned to previous media track.' };
    case 'show_desktop':
      await sendWinCombo(0x44); // Win+D
      return { ok: true, message: 'Toggled Show Desktop.' };
    case 'snap_left':
      await sendWinCombo(0x25); // Win+Left
      return { ok: true, message: 'Snapped active window to the left half.' };
    case 'snap_right':
      await sendWinCombo(0x27); // Win+Right
      return { ok: true, message: 'Snapped active window to the right half.' };
    case 'maximize_window':
      await sendWinCombo(0x26); // Win+Up
      return { ok: true, message: 'Maximized the active window.' };
    case 'minimize_window':
      await sendWinCombo(0x28); // Win+Down
      return { ok: true, message: 'Minimized/restored the active window.' };
    case 'close_window':
      await sendAltCombo(0x73); // Alt+F4
      return { ok: true, message: 'Sent Alt+F4 to close the active window.' };
    case 'switch_window':
      await sendAltCombo(0x09); // Alt+Tab
      return { ok: true, message: 'Switched to the previous window.' };
    case 'lock_pc':
      await execFileAsync('rundll32.exe', ['user32.dll,LockWorkStation'], {
        windowsHide: true,
        timeout: 4000,
      });
      return { ok: true, message: 'Locked Windows workstation.' };
    case 'current_time': {
      const now = new Date();
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
      const formatted = now.toLocaleString('en-US', {
        weekday: 'long',
        month: 'long',
        day: 'numeric',
        year: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
        hour12: true,
      });
      return { ok: true, message: `${formatted} (${tz})` };
    }
    case 'now_playing':
      return getNowPlaying();
    case 'play_music':
      return playMusicFast(String(value || ''));
    case 'launch_app': {
      const rawName = String(value || '').trim();
      const key = rawName.toLowerCase();
      if (!key) return { ok: false, message: 'No app name provided to launch.' };
      // Safety guard: never execute downloaded files from MrHandy-Inbox or arbitrary remote script paths
      if (/[\\/]MrHandy-(?:Inbox|Outbox)[\\/]/i.test(rawName) || /\.(?:bat|cmd|ps1|vbs|js|jse|wsf|scr|hta|msi|pif)$/i.test(rawName)) {
        return { ok: false, message: 'Refused to execute downloaded or script file via launch_app.' };
      }
      if (WEB_SITE_LAUNCH_MAP[key]) {
        await shell.openExternal(WEB_SITE_LAUNCH_MAP[key]);
        return { ok: true, message: `Opened ${rawName}.` };
      }
      if (key === 'spotify') {
        const spotifyExe = path.join(process.env.APPDATA || '', 'Spotify', 'Spotify.exe');
        if (fs.existsSync(spotifyExe)) {
          spawn(spotifyExe, [], { detached: true, stdio: 'ignore' }).unref();
          return { ok: true, message: 'Launched the Spotify desktop app.' };
        }
      }
      const target = APP_LAUNCH_MAP[key] || rawName;
      if (/^[a-z]+:\/\//i.test(target) || /^[a-z-]+:$/i.test(target)) {
        await shell.openExternal(target);
        return { ok: true, message: `Launched ${rawName}.` };
      }
      const safeTarget = target.replace(/['"`$;&|<>]/g, '');
      await execFileAsync(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-Command', `Start-Process '${safeTarget}'`],
        { windowsHide: true, timeout: 6000 }
      );
      return { ok: true, message: `Launched ${rawName}.` };
    }
    case 'system_vitals': {
      const vitals = await getSystemVitals();
      return { ok: true, message: vitals.summary, vitals };
    }
    case 'open_url': {
      const url = String(value || '').trim();
      if (!/^https?:\/\//i.test(url) && !/^steam:\/\//i.test(url)) {
        return { ok: false, message: 'Invalid URL — must start with https:// or steam://' };
      }
      await shell.openExternal(url);
      return { ok: true, message: `Opened ${url}` };
    }
    case 'open_settings': {
      const key = String(value || 'privacy').toLowerCase().trim();
      const uri = SETTINGS_URI_MAP[key] || (key.startsWith('ms-settings:') ? key : 'ms-settings:home');
      await shell.openExternal(uri);
      return { ok: true, message: `Opened Windows Settings (${uri}).` };
    }
    default:
      return { ok: false, message: `Unsupported quick action: ${String(action)}` };
  }
}

export interface FastPathProfile {
  location?: string;
  musicService?: string;
  browser?: string;
  units?: string;
}

export interface InstantFastPathResult {
  handled: boolean;
  text?: string;
  source?: string;
}

function normalizeMusicService(raw: string): string {
  const s = raw.toLowerCase().trim();
  if (s.includes('youtube music') || s === 'yt music' || s === 'ytmusic') return 'youtube_music';
  if (s.includes('youtube') || s === 'yt') return 'youtube';
  if (s.includes('spotify')) return 'spotify';
  if (s.includes('apple')) return 'apple_music';
  if (s.includes('amazon')) return 'amazon_music';
  return '';
}

let pendingMusicQuery: { query: string; askedAt: number } | null = null;
let pendingWeatherAsk = 0;

export interface FastPathContext {
  timerManager?: TimerManager;
  routines?: VoiceRoutine[];
  runAiStep?: (prompt: string) => Promise<string>;
  commandPacks?: {
    mediaAudio?: boolean;
    timersAlarms?: boolean;
    appsWindows?: boolean;
    webSearch?: boolean;
  };
}

export function parseTimerDurationSeconds(text: string): { seconds: number; label: string } | null {
  const re = /(\d+(?:\.\d+)?)[\s-]*(hours?|hrs?|h|minutes?|mins?|m|seconds?|secs?|s)\b/gi;
  let totalSec = 0;
  let matchCount = 0;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text)) !== null) {
    const val = Number(match[1]);
    if (!Number.isFinite(val) || val <= 0) continue;
    const unit = match[2].toLowerCase();
    if (unit.startsWith('h')) totalSec += val * 3600;
    else if (unit.startsWith('m')) totalSec += val * 60;
    else totalSec += val;
    matchCount += 1;
  }
  const total = Math.round(totalSec);
  if (!matchCount || !total || total < 5) return null;
  const stripped = text
    .replace(/\bremind\s+me\s+in\b/gi, ' ')
    .replace(/\b\d+(?:\.\d+)?[\s-]*(?:hours?|hrs?|h|minutes?|mins?|m|seconds?|secs?|s)\b/gi, ' ')
    .replace(/\b(?:set|start|create|add|snooze|extend|by|please|can|could|you|for|a|an|my|the|in|timer|alarm|countdown|called|named|to|on)\b/gi, ' ')
    .replace(/\band\b/gi, ' ')
    .replace(/[.!?,:-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return { seconds: total, label: stripped ? stripped.slice(0, 42) : 'Timer' };
}

/**
 * Universal <300ms ($0) deterministic command fast-path for Local Qwen4 and External API modes.
 * Intercepts common music, weather, timers, routines, app launch, volume, media, time, and vitals
 * commands BEFORE hitting any slow LLM, so voice commands execute instantaneously in every mode!
 */
export async function tryInstantFastPath(
  prompt: string,
  profile: FastPathProfile,
  updateProfile: (patch: Partial<FastPathProfile>) => void,
  ctx?: FastPathContext
): Promise<InstantFastPathResult> {
  const raw = String(prompt || '').trim();
  if (!raw || raw.length > 180) return { handled: false };
  const clean = raw
    .replace(/^(hey|okay|ok)\s+(mister\s+|mr\.?\s+)?handy[,!\s]*/i, '')
    .trim();
  const lower = clean.toLowerCase().replace(/[.!?]+$/, '').trim();
  if (!lower) return { handled: false };

  // -1. Custom Voice Routines / Macros (<300ms, $0)
  if (ctx?.routines?.length) {
    const routinePhrase = lower
      .replace(/^(?:please\s+)?(?:run|start|activate|trigger|enable|turn on|engage)\s+(?:my\s+|the\s+)?/i, '')
      .replace(/\s+routine$/i, '')
      .trim();
    const matched = ctx.routines.find((r) => {
      const trig = String(r.trigger || r.name || '').toLowerCase().trim();
      return trig && (routinePhrase === trig || lower === trig);
    });
    if (matched && matched.steps.length) {
      const results: string[] = [];
      const skipped: string[] = [];
      for (const step of matched.steps.slice(0, 8)) {
        const st = String(step || '').trim();
        if (!st) continue;
        const waitMatch = st.match(/^wait\s+(\d+(?:\.\d+)?)\s*(s|sec|secs|seconds|ms)?$/i);
        if (waitMatch) {
          const val = Number(waitMatch[1]) || 1;
          const isMs = /^ms$/i.test(waitMatch[2] || '');
          const ms = Math.max(100, Math.min(10_000, Math.round(isMs ? val : val * 1000)));
          await new Promise((r) => setTimeout(r, ms));
          continue;
        }
        if (/^ask:\s*/i.test(st)) {
          const aiQ = st.replace(/^ask:\s*/i, '').trim();
          if (aiQ && ctx.runAiStep) {
            try {
              const ans = await ctx.runAiStep(aiQ);
              if (ans) results.push(ans.slice(0, 180));
            } catch {
              skipped.push(st);
            }
          } else {
            skipped.push(st);
          }
          continue;
        }
        if (/^open\s+https?:\/\//i.test(st)) {
          const url = st.replace(/^open\s+/i, '').trim();
          const r = await runQuickSystemAction('open_url', url);
          if (r.ok) results.push(r.message);
          else skipped.push(st);
        } else {
          // Run sub-step with routines omitted to prevent infinite recursion
          const sub = await tryInstantFastPath(st, profile, updateProfile, {
            timerManager: ctx.timerManager,
          });
          if (sub.handled && sub.text) results.push(sub.text);
          else skipped.push(st);
        }
      }
      const skipNote = skipped.length ? ` [Skipped ${skipped.length}: ${skipped.slice(0, 2).join(', ')}]` : '';
      return {
        handled: true,
        text: results.length
          ? `Engaged "${matched.name}", sir! (${results.slice(0, 4).join(' • ')})${skipNote}`
          : skipped.length
            ? `Routine "${matched.name}" ran, but ${skipped.length} step(s) were skipped (${skipped.slice(0, 2).join(', ')}), sir.`
            : `Engaged "${matched.name}", sir.`,
        source: `Routine • ${matched.name} ($0)`,
      };
    }
  }

  // -0.5. Instant Timers & Countdown Alarms (<10ms, $0)
  if (ctx?.timerManager && ctx?.commandPacks?.timersAlarms !== false) {
    if (/^(?:how much time(?: is)? left|check(?: my)? timers?|what timers? (?:do i have|are running)|active timers?)$/i.test(lower)) {
      const active = ctx.timerManager.list();
      if (!active.length) {
        return { handled: true, text: 'You have no active timers right now, sir.', source: 'Instant Timer ($0)' };
      }
      const desc = active.map((t) => `${t.label}: ${formatDurationHuman(t.remainingSec)} left`).join('; ');
      return { handled: true, text: `${desc}, sir.`, source: 'Instant Timer ($0)' };
    }
    const cancelMatch = lower.match(/^(?:cancel|stop|clear|delete|remove)\s+(all\s+)?(?:(?:my|the)\s+)?(?:(.*?)\s+)?timers?$/i);
    if (cancelMatch) {
      const explicitAll = Boolean(cancelMatch[1]);
      const target = explicitAll ? 'all' : (cancelMatch[2] || '').trim();
      const res = ctx.timerManager.cancel(target);
      if (res.ambiguous && res.activeLabels?.length) {
        return {
          handled: true,
          text: `You have ${res.activeLabels.length} active timers (${res.activeLabels.join(', ')}), sir — name which one to cancel, or say "cancel all timers".`,
          source: 'Instant Timer ($0)',
        };
      }
      return {
        handled: true,
        text: res.removed
          ? `Cancelled ${res.removed === 1 ? `your ${res.label || ''} timer`.replace(/\s+/g, ' ') : `${res.removed} timers`}, sir.`
          : 'There were no matching active timers to cancel, sir.',
        source: 'Instant Timer ($0)',
      };
    }
    // Distinguish extending/snoozing an existing timer ("extend tea by 2 minutes", "snooze rice", "add 5 minutes to my timer")
    // from creating a NEW timer ("add a 2 minute timer")!
    const isExtendOrSnooze =
      (/\b(?:extend|snooze)\b/i.test(lower) && (/\b(?:timer|alarm|countdown)\b/i.test(lower) || ctx.timerManager.list().length > 0)) ||
      /\badd\s+\d+(?:\.\d+)?[\s-]*(?:hours?|hrs?|h|minutes?|mins?|m|seconds?|secs?|s)\s+(?:to|onto|on)\b/i.test(lower);
    if (isExtendOrSnooze) {
      const hasAnyDurationNumber = /\b\d+(?:\.\d+)?[\s-]*(?:hours?|hrs?|h|minutes?|mins?|m|seconds?|secs?|s)\b/i.test(clean);
      const parsed = parseTimerDurationSeconds(clean);
      if (hasAnyDurationNumber && !parsed) {
        return {
          handled: true,
          text: 'Please extend or snooze by at least 5 seconds, sir.',
          source: 'Instant Timer ($0)',
        };
      }
      const deltaSec = parsed ? parsed.seconds : 300; // Default snooze = 5 min
      const rawLabel = (parsed
        ? parsed.label
        : clean
            .replace(/\b(?:extend|snooze|add|by|please|for|a|an|my|the|to|on|timer|alarm|countdown)\b/gi, ' ')
            .replace(/[.!?,:-]+/g, ' ')
            .replace(/\s+/g, ' ')
            .trim()
      ).trim();
      const targetLabel = rawLabel && rawLabel.toLowerCase() !== 'timer' ? rawLabel : undefined;
      const extended = ctx.timerManager.extend(targetLabel, deltaSec);
      if (extended) {
        return {
          handled: true,
          text: `Extended your "${extended.label}" timer by ${formatDurationHuman(deltaSec)} — ${formatDurationHuman(extended.remainingSec)} remaining, sir.`,
          source: 'Instant Timer ($0)',
        };
      }
      return {
        handled: true,
        text: targetLabel
          ? `No active timer matched "${targetLabel}", sir.`
          : 'You have no active timers to extend right now, sir.',
        source: 'Instant Timer ($0)',
      };
    }
    if (/\b(timer|alarm|countdown|remind me in)\b/i.test(lower) && /\d/.test(lower)) {
      const parsed = parseTimerDurationSeconds(clean);
      if (parsed) {
        try {
          const added = ctx.timerManager.add(parsed.seconds, parsed.label);
          return {
            handled: true,
            text: `Right away, sir — I've started a ${formatDurationHuman(added.durationSec)} ${added.label.toLowerCase() === 'timer' ? 'timer' : `"${added.label}" timer`}.`,
            source: 'Instant Timer ($0)',
          };
        } catch (err) {
          return {
            handled: true,
            text: String((err as Error)?.message || 'Could not start timer.'),
            source: 'Instant Timer ($0)',
          };
        }
      }
    }
  }

  // 0. Handle follow-up answers to our own Music Service / Location clarification prompts deterministically!
  const svcMention = clean.match(/\b(spotify|youtube music|youtube|apple music|amazon music)\b/i);
  if (
    svcMention &&
    ((pendingMusicQuery && Date.now() - pendingMusicQuery.askedAt < 180_000) ||
      /\b(always|default|remember|use|prefer|make it|should be)\b/i.test(lower))
  ) {
    const label = svcMention[1].trim();
    const svc = normalizeMusicService(label);
    const queued = pendingMusicQuery && Date.now() - pendingMusicQuery.askedAt < 180_000 ? pendingMusicQuery.query : '';
    pendingMusicQuery = null;
    const alreadySaved = (profile.musicService || '').toLowerCase() === label.toLowerCase();
    if (!alreadySaved) {
      updateProfile({ musicService: label });
    }
    if (queued && svc) {
      const res = await runQuickSystemAction('play_music', `${svc}|${queued}`);
      return {
        handled: true,
        text: res.ok
          ? alreadySaved
            ? `Right away, sir! ${res.message}`
            : `Noted, sir — I've saved ${label} as your default music service! ${res.message}`
          : res.message,
        source: 'Instant Music ($0)',
      };
    }
    if (!/\bplay\b/i.test(lower)) {
      return {
        handled: true,
        text: alreadySaved
          ? `${label} is already set as your default music service, sir.`
          : `Noted, sir — I've saved ${label} as your default music service in your Profile.`,
        source: 'Instant Profile ($0)',
      };
    }
  }

  if (pendingWeatherAsk && Date.now() - pendingWeatherAsk < 120_000 && lower.length < 45 && !/\b(play|open|volume|pause)\b/.test(lower)) {
    const guessLoc = clean.replace(/^(?:i(?:'m| am)\s+in|in|my city is|remember)\s+/i, '').replace(/[.!?]+$/, '').trim();
    if (guessLoc.length >= 2) {
      pendingWeatherAsk = 0;
      updateProfile({ location: guessLoc });
      const w = await fetchInstantWeather(guessLoc, profile.units);
      if (w) {
        return {
          handled: true,
          text: `Saved ${guessLoc} to your Profile, sir. ${w.answer}`,
          source: 'Instant Weather • Open-Meteo ($0)',
        };
      }
    }
  }

  // 1. Direct Profile preference updates ("Remember I'm in Tallahassee", "Use Spotify for music")
  const locSet = clean.match(
    /^(?:remember\s+)?(?:that\s+)?(?:i(?:'m| am)\s+in|i live in|my location is|set my location to)\s+([a-zA-Z0-9\s,.-]{2,48})[.!?]*$/i
  );
  if (locSet) {
    const loc = locSet[1].trim();
    updateProfile({ location: loc });
    return {
      handled: true,
      text: `Noted, sir — I've saved your location as ${loc} in your Profile.`,
      source: 'Instant Profile ($0)',
    };
  }

  // 2. Now Playing (<200ms)
  if (
    /^(?:what(?:'s| is)?\s+(?:the\s+)?(?:song|track|music)?\s*(?:currently\s+)?playing|now playing|current song|who sings this|what song is this)(?:\s+right now)?$/i.test(
      lower
    )
  ) {
    const res = await getNowPlaying();
    return {
      handled: true,
      text: res.ok ? `${res.message}, sir.` : res.message,
      source: 'Instant Media ($0)',
    };
  }

  // 2.5. Media Transport BEFORE Play Music so "play the next song" / "play it again" never searches Spotify!
  if (/^(?:(?:please\s+)?(?:play\s+)?(?:the\s+)?next\s+(?:song|track)|skip(?:\s+this)?(?:\s+song|\s+track)?)$/i.test(lower)) {
    const res = await runQuickSystemAction('media_next');
    return { handled: true, text: `Skipped ahead, sir.`, source: 'Instant Media ($0)' };
  }
  if (/^(?:(?:please\s+)?(?:play\s+)?(?:the\s+)?(?:previous|last)\s+(?:song|track)|go\s+back\s+a\s+song|play\s+(?:it|this(?:\s+song)?)\s+again|replay(?:\s+this(?:\s+song)?)?)$/i.test(lower)) {
    const res = await runQuickSystemAction('media_prev');
    return { handled: true, text: `Back to the previous track, sir.`, source: 'Instant Media ($0)' };
  }

  // 3. Play Music (<1.2s)
  const playMatch = clean.match(
    /^(?:(?:can|could|would)\s+you\s+)?(?:please\s+)?play\s+(?:me\s+)?(?:some\s+|a\s+song\s+by\s+|songs\s+by\s+|music\s+by\s+|the\s+song\s+)?(.+?)(?:\s+on\s+(spotify|youtube music|youtube|apple music|amazon music))?[.!?]*$/i
  );
  if (playMatch) {
    const target = playMatch[1].trim();
    const explicitSvc = playMatch[2] ? normalizeMusicService(playMatch[2]) : '';
    const isNonMusic =
      /^(a game|games|chess|blackjack|trivia|tic tac toe|around|nice|dead|video|pause|resume|(?:the\s+)?next\s+(?:song|track)|(?:the\s+)?previous\s+(?:song|track)|it\s+again)$/i.test(
        target
      ) || target.length < 2;
    if (!isNonMusic) {
      const savedSvc = profile.musicService ? normalizeMusicService(profile.musicService) : '';
      const svc = explicitSvc || savedSvc;
      if (explicitSvc && !savedSvc) {
        updateProfile({ musicService: playMatch[2].trim() });
      }
      if (!svc) {
        pendingMusicQuery = { query: target, askedAt: Date.now() };
        return {
          handled: true,
          text: `I'd love to cue up "${target}" for you, sir — which music service should I use by default? (Spotify, YouTube Music, YouTube, Apple Music, or Amazon Music)`,
          source: 'Instant Music Router ($0)',
        };
      }
      pendingMusicQuery = null;
      const res = await runQuickSystemAction('play_music', `${svc}|${target}`);
      return {
        handled: true,
        text: res.ok ? `Right away, sir! ${res.message}` : res.message,
        source: 'Instant Music ($0)',
      };
    }
  }

  // 4. Instant Weather (<350ms, $0 Open-Meteo)
  if (
    /\b(weather|temperature|forecast|how hot is it|how cold is it|is it raining)\b/i.test(lower) &&
    lower.length < 80
  ) {
    const cityMatch = clean.match(
      /\b(?:in|for|at)\s+([a-zA-Z0-9\s,.-]{2,42}?)(?:\s+(?:right now|today|tonight|tomorrow|this week|this weekend|hourly|now|over the next.*|for the next.*))?[.!?]*$/i
    );
    const rawCity = cityMatch
      ? cityMatch[1]
          .replace(/\b(?:tomorrow|today|tonight|this week|this weekend|hourly|right now|now)\b/gi, '')
          .replace(/\s+/g, ' ')
          .trim()
      : '';
    const loc = rawCity || (profile.location || '').trim();
    if (!loc) {
      pendingWeatherAsk = Date.now();
      return {
        handled: true,
        text: `I don't have your city saved yet, sir — which city or ZIP code should I check? (Once you tell me, I'll save it to your Profile!)`,
        source: 'Instant Weather ($0)',
      };
    }
    const w = await fetchInstantWeather(loc, profile.units);
    if (w) {
      return {
        handled: true,
        text: w.answer,
        source: 'Instant Weather • Open-Meteo ($0)',
      };
    }
  }

  // 5. Instant Time / Date
  if (/^(?:what(?:'s| is)?\s+the\s+(?:current\s+)?(?:time|date)|what time is it|what day is it)$/i.test(lower)) {
    const res = await runQuickSystemAction('current_time');
    return {
      handled: true,
      text: `It's currently ${res.message}, sir.`,
      source: 'Instant Clock ($0)',
    };
  }

  // 5.5. Per-App Windows Audio Mixer & PC-Only Windows Notification Controls (<100ms, $0)
  const allowMediaAudio = ctx?.commandPacks?.mediaAudio !== false;
  const allowAppsWindows = ctx?.commandPacks?.appsWindows !== false;
  const appNotifMatch = allowMediaAudio ? lower.match(
    /^(?:(?:please|can you|could you)\s+)?(mute|silence|disable|turn off|unmute|enable|turn on)\s+([a-z0-9 ._-]{2,28}?)(?:'s)?\s+(?:notification\s+)?(?:notifications?|sounds?|chimes?|alerts?)(?:\s+on\s+(?:my\s+|the\s+)?(?:pc|computer|windows))?$/i
  ) : null;
  if (appNotifMatch && !/^(?:windows|my|all|the|pc|system|computer)$/i.test(appNotifMatch[2].trim())) {
    const verb = appNotifMatch[1].toLowerCase();
    const targetApp = appNotifMatch[2].trim();
    const enable = /^(?:unmute|enable|turn on)$/.test(verb);
    const res = await runQuickSystemAction('windows_notifications', `${enable ? 'enable' : 'mute'}_app:${targetApp}`);
    return { handled: true, text: res.message, source: 'Instant Windows Audio/Notif ($0)' };
  }
  const winNotifMatch = lower.match(
    /^(?:(?:please|can you|could you)\s+)?(mute|silence|disable|turn off|unmute|enable|turn on)\s+(?:all\s+)?(?:windows\s+|pc\s+|computer\s+|desktop\s+)?(notification\s+sounds?|notifications?)(?:\s+on\s+(?:my\s+|the\s+)?(?:pc|computer|windows))?$/i
  );
  if (winNotifMatch) {
    const verb = winNotifMatch[1].toLowerCase();
    const kind = winNotifMatch[2].toLowerCase();
    const enable = /^(?:unmute|enable|turn on)$/.test(verb);
    const spec = `${enable ? 'enable' : 'disable'}${kind.includes('sound') ? ' sounds' : ' all'}`;
    const res = await runQuickSystemAction('windows_notifications', spec);
    return { handled: true, text: res.message, source: 'Instant Windows Notifications ($0)' };
  }
  const appMuteMatch = lower.match(
    /^(?:(?:please|can you|could you)\s+)?(mute|silence|unmute)\s+([a-z0-9._-]{2,28})(?:\s+(?:audio|sound|app|on\s+(?:my\s+|the\s+)?(?:pc|computer|windows)))?$/i
  );
  if (appMuteMatch && !/^(?:the|my|audio|volume|sound|pc|computer|system|all|microphone|mic)$/i.test(appMuteMatch[2].trim())) {
    const enable = appMuteMatch[1].toLowerCase() === 'unmute';
    const targetApp = appMuteMatch[2].trim();
    const res = await runQuickSystemAction(enable ? 'unmute_app' : 'mute_app', targetApp);
    return { handled: true, text: res.message, source: 'Instant Volume Mixer ($0)' };
  }
  const appVolMatch = lower.match(
    /^(?:(?:please|can you)\s+)?(?:set|turn|change)\s+([a-z0-9._-]{2,28}?)(?:'s)?\s+volume\s+(?:down\s+|up\s+)?to\s+(\d{1,3})\s*%?$/i
  );
  if (appVolMatch && !/^(?:the|my|master|system|pc|computer)$/i.test(appVolMatch[1].trim())) {
    const targetApp = appVolMatch[1].trim();
    const pct = Math.max(0, Math.min(100, Number(appVolMatch[2])));
    const res = await runQuickSystemAction('set_app_volume', `${targetApp}|${pct}`);
    return { handled: true, text: res.message, source: 'Instant Volume Mixer ($0)' };
  }
  const closeAppMatch = allowAppsWindows ? lower.match(
    /^(?:(?:please|can you)\s+)?(?:close|quit|exit)\s+(discord|spotify|firefox|chrome|edge|steam|notepad|calculator|calc|vs code|vscode|terminal|paint)(?:\s+on\s+(?:my\s+|the\s+)?(?:pc|computer))?$/i
  ) : null;
  if (closeAppMatch) {
    const res = await runQuickSystemAction('close_app', closeAppMatch[1].trim());
    return { handled: true, text: res.message, source: 'Instant Control ($0)' };
  }

  // 6. Instant Volume, Brightness, Theme & Media Transport (<15ms via warm worker!)
  const volSetMatch = lower.match(/^(?:(?:set|turn|change)\s+)?(?:the\s+)?volume\s+(?:to\s+)?(\d{1,3})\s*%?$/i);
  if (volSetMatch) {
    const pct = Math.max(0, Math.min(100, Number(volSetMatch[1])));
    const res = await runQuickSystemAction('set_volume', String(pct));
    return { handled: true, text: `Done, sir — ${res.message}`, source: 'Instant Control ($0)' };
  }
  const brightSetMatch = lower.match(/^(?:(?:set|turn|change)\s+)?(?:the\s+)?(?:screen\s+|display\s+)?brightness\s+(?:to\s+)?(\d{1,3})\s*%?$/i);
  if (brightSetMatch) {
    const pct = Math.max(5, Math.min(100, Number(brightSetMatch[1])));
    const res = await runQuickSystemAction('set_brightness', String(pct));
    return { handled: true, text: res.ok ? `Done, sir — ${res.message}` : res.message, source: 'Instant Control ($0)' };
  }
  if (/^(?:toggle\s+(?:windows\s+)?(?:dark|light)\s+mode|switch\s+to\s+(?:dark|light)\s+mode)$/i.test(lower)) {
    const res = await runQuickSystemAction('toggle_dark_mode');
    return { handled: true, text: `Right away, sir — ${res.message}`, source: 'Instant Control ($0)' };
  }
  if (/^(?:(?:turn\s+)?(?:the\s+)?volume\s+up|turn\s+up\s+(?:the\s+)?volume|turn\s+it\s+up|louder)$/i.test(lower)) {
    const res = await runQuickSystemAction('volume_up', '4');
    return { handled: true, text: `Done, sir — ${res.message}`, source: 'Instant Control ($0)' };
  }
  if (/^(?:(?:turn\s+)?(?:the\s+)?volume\s+down|turn\s+down\s+(?:the\s+)?volume|turn\s+it\s+down|quieter|softer)$/i.test(lower)) {
    const res = await runQuickSystemAction('volume_down', '4');
    return { handled: true, text: `Done, sir — ${res.message}`, source: 'Instant Control ($0)' };
  }
  if (/^(?:mute|mute\s+(?:the\s+)?(?:audio|volume|sound|pc|computer))$/i.test(lower)) {
    const res = await runQuickSystemAction('volume_mute_on');
    return { handled: true, text: `${res.message}`, source: 'Instant Control ($0)' };
  }
  if (/^(?:unmute|unmute\s+(?:the\s+)?(?:audio|volume|sound|pc|computer))$/i.test(lower)) {
    const res = await runQuickSystemAction('volume_mute_off');
    return { handled: true, text: `${res.message}`, source: 'Instant Control ($0)' };
  }
  if (/^(?:pause|pause\s+(?:the\s+)?(?:music|video|playback)|resume\s+(?:the\s+)?(?:music|video|playback)|unpause)$/i.test(lower)) {
    const res = await runQuickSystemAction('media_play_pause');
    return { handled: true, text: `Right away, sir — ${res.message}`, source: 'Instant Media ($0)' };
  }

  // 7. Instant App & Website Launcher
  const openMatch = clean.match(
    /^(?:(?:can|could)\s+you\s+)?(?:please\s+)?(?:open|launch|start)\s+(spotify|firefox|chrome|edge|steam|discord|notepad|calculator|calc|explorer|file explorer|task manager|terminal|vs code|vscode|paint|screenshot|youtube music|youtube|gmail|github|reddit|netflix|twitch|amazon|google calendar|google drive)[.!?]*$/i
  );
  if (openMatch) {
    const appName = openMatch[1].trim();
    const res = await runQuickSystemAction('launch_app', appName);
    return {
      handled: true,
      text: res.ok ? `Right away, sir — ${res.message}` : res.message,
      source: 'Instant Launcher ($0)',
    };
  }

  // 8. Instant Window / PC Controls & Vitals
  if (/^(?:maximize(?:\s+this)?(?:\s+window)?)$/i.test(lower)) {
    await runQuickSystemAction('maximize_window');
    return { handled: true, text: 'Maximized the active window, sir.', source: 'Instant Control ($0)' };
  }
  if (/^(?:minimize(?:\s+this)?(?:\s+window)?)$/i.test(lower)) {
    await runQuickSystemAction('minimize_window');
    return { handled: true, text: 'Minimized the active window, sir.', source: 'Instant Control ($0)' };
  }
  if (/^(?:show desktop|minimize everything|minimize all windows)$/i.test(lower)) {
    await runQuickSystemAction('show_desktop');
    return { handled: true, text: 'Showing the desktop, sir.', source: 'Instant Control ($0)' };
  }
  if (/^(?:lock\s+(?:my\s+)?(?:pc|computer|screen|windows))$/i.test(lower)) {
    await runQuickSystemAction('lock_pc');
    return { handled: true, text: 'Locking your workstation now, sir.', source: 'Instant Control ($0)' };
  }
  if (/\b(system vitals|pc vitals|cpu usage|ram usage|memory usage|what'?s eating my ram|check\s+(?:my\s+)?(?:pc\s+)?(?:system\s+)?(?:vitals|cpu|ram|memory)|how much (?:cpu|ram|memory).*using)\b/i.test(lower)) {
    const res = await runQuickSystemAction('system_vitals');
    return { handled: true, text: res.message, source: 'Instant Vitals ($0)' };
  }

  return { handled: false };
}
