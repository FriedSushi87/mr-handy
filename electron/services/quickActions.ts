import { shell } from 'electron';
import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { fetchInstantWeather } from './mediaAndSearch';
import { VoiceRoutine } from './settingsStore';
import { formatDurationHuman, TimerManager } from './timerManager';
import { uiaWorker } from './uiaEngine';

const execFileAsync = promisify(execFile);

export type QuickActionKind =
  | 'volume_up'
  | 'volume_down'
  | 'volume_mute'
  | 'set_volume'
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
  const totalBytes = os.totalmem();
  const freeBytes = os.freemem();
  const usedBytes = totalBytes - freeBytes;
  const ramTotalGb = Number((totalBytes / 1024 ** 3).toFixed(1));
  const ramUsedGb = Number((usedBytes / 1024 ** 3).toFixed(1));
  const ramPct = Math.round((usedBytes / totalBytes) * 100);

  let cpuLoadPct = 0;
  let topMemoryApps: Array<{ name: string; mb: number }> = [];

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

/**
 * Fast (<1.5s, $0) multi-platform music launcher:
 * Supports youtube, youtube_music, spotify, apple_music, amazon_music.
 */
async function resolveSpotifyUri(query: string): Promise<{ uri: string; resolvedName?: string }> {
  const cleanQ = query.trim();
  // 1. Try Wikidata P1902 (Spotify Artist ID) / P2207 (Spotify Track ID) — fast (<250ms), $0, no API key!
  const lookupWikidata = async (term: string): Promise<string> => {
    try {
      const sRes = await fetch(
        `https://www.wikidata.org/w/api.php?action=wbsearchentities&language=en&format=json&limit=15&search=${encodeURIComponent(term)}`,
        { headers: { 'User-Agent': 'MrHandy/0.7' }, signal: AbortSignal.timeout(3000) }
      );
      if (!sRes.ok) return '';
      const sData = (await sRes.json()) as { search?: Array<{ id?: string }> };
      const ids = (sData.search || []).map((x) => x.id).filter(Boolean) as string[];
      if (!ids.length) return '';
      const eRes = await fetch(
        `https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&props=claims&ids=${ids.join('|')}`,
        { headers: { 'User-Agent': 'MrHandy/0.7' }, signal: AbortSignal.timeout(3000) }
      );
      if (!eRes.ok) return '';
      const eData = (await eRes.json()) as {
        entities?: Record<
          string,
          { claims?: { P1902?: Array<{ mainsnak?: { datavalue?: { value?: string } } }>; P2207?: Array<{ mainsnak?: { datavalue?: { value?: string } } }> } }
        >;
      };
      for (const id of ids) {
        const claims = eData.entities?.[id]?.claims;
        const trackId = claims?.P2207?.[0]?.mainsnak?.datavalue?.value;
        if (trackId) return `spotify:track:${trackId}`;
        const artistId = claims?.P1902?.[0]?.mainsnak?.datavalue?.value;
        if (artistId) return `spotify:artist:${artistId}`;
      }
    } catch {
      // fall through
    }
    return '';
  };

  let uri = await lookupWikidata(cleanQ);
  let resolvedName: string | undefined;

  // 2. If direct query missed (e.g. short name or song name), normalize artist via iTunes Search API (<150ms) and retry Wikidata!
  if (!uri) {
    try {
      const itRes = await fetch(
        `https://itunes.apple.com/search?media=music&entity=song&limit=1&term=${encodeURIComponent(cleanQ)}`,
        { signal: AbortSignal.timeout(2500) }
      );
      if (itRes.ok) {
        const itData = (await itRes.json()) as {
          results?: Array<{ artistName?: string; trackName?: string }>;
        };
        const top = itData.results?.[0];
        if (top?.artistName) {
          resolvedName = top.artistName;
          uri = await lookupWikidata(`${top.artistName} musician`);
          if (!uri) uri = await lookupWikidata(top.artistName);
        }
      }
    } catch {
      // ignore
    }
  }

  return { uri: uri || `spotify:search:${encodeURIComponent(cleanQ)}`, resolvedName };
}

/**
 * Uses lightweight Windows UIAutomation (~400ms, $0) to click the main green Play button inside
 * the Spotify desktop window once the artist/track page loads.
 */
async function clickSpotifyPlayButton(): Promise<boolean> {
  try {
    const ps = `
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class SpClick {
  [StructLayout(LayoutKind.Sequential)] public struct PT { public int X; public int Y; }
  [DllImport("user32.dll")] public static extern bool GetCursorPos(out PT pt);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int X, int Y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint f, uint dx, uint dy, uint d, UIntPtr e);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
  public static void ClickAt(int x, int y) {
    PT prev; GetCursorPos(out prev);
    SetCursorPos(x, y);
    System.Threading.Thread.Sleep(35);
    mouse_event(0x0002, 0, 0, 0, UIntPtr.Zero);
    mouse_event(0x0004, 0, 0, 0, UIntPtr.Zero);
    System.Threading.Thread.Sleep(35);
    SetCursorPos(prev.X, prev.Y);
  }
}
"@
for ($try = 0; $try -lt 6; $try++) {
  $sp = Get-Process Spotify -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1
  if ($sp) {
    [void][SpClick]::SetForegroundWindow($sp.MainWindowHandle)
    $root = [System.Windows.Automation.AutomationElement]::FromHandle($sp.MainWindowHandle)
    $winRect = $root.Current.BoundingRectangle
    $cond = New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::ControlTypeProperty, [System.Windows.Automation.ControlType]::Button)
    $btns = $root.FindAll([System.Windows.Automation.TreeScope]::Descendants, $cond)
    $best = $null
    foreach ($b in $btns) {
      $name = $b.Current.Name
      if ($name -and $name -match '^Play(\\s|$)' -and $name -notmatch 'Play Queue|Playing View|Play on') {
        $rect = $b.Current.BoundingRectangle
        if ($rect.Width -gt 20 -and $rect.Top -gt 80 -and $rect.Bottom -lt ($winRect.Bottom - 105)) {
          $best = $b
          break
        }
      }
    }
    if ($best) {
      $pat = $null
      if ($best.TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern, [ref]$pat)) {
        try {
          $pat.Invoke()
          Write-Output ("PLAY_CLICKED:" + $best.Current.Name)
          exit 0
        } catch {}
      }
      $r = $best.Current.BoundingRectangle
      if ($r.Width -gt 0 -and $r.Height -gt 0) {
        [SpClick]::ClickAt([int]($r.Left + $r.Width / 2), [int]($r.Top + $r.Height / 2))
        Write-Output ("PLAY_CLICKED:" + $best.Current.Name)
        exit 0
      }
    }
  }
  Start-Sleep -Milliseconds 650
}
Write-Output "PLAY_NOT_FOUND"
`.trim();

    const { stdout } = await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', ps],
      { windowsHide: true, timeout: 8500 }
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
    const [{ uri: targetUri }, running] = await Promise.all([
      resolveSpotifyUri(query),
      isSpotifyRunning(),
    ]);

    const spotifyExe = path.join(process.env.APPDATA || '', 'Spotify', 'Spotify.exe');
    if (!running && fs.existsSync(spotifyExe)) {
      spawn(spotifyExe, [], { detached: true, stdio: 'ignore' }).unref();
      await new Promise((r) => setTimeout(r, 2400));
    }

    // Use Windows protocol handler (spotify:artist:... / spotify:track:...) which Spotify desktop reliably navigates to!
    await shell.openExternal(targetUri);
    await new Promise((r) => setTimeout(r, 1400));
    const started = await clickSpotifyPlayButton();

    return {
      ok: true,
      message: started
        ? `Opened "${query}" in Spotify and started playing!`
        : `Opened "${query}" in Spotify (${targetUri}).`,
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
}

function parseTimerDurationSeconds(text: string): { seconds: number; label: string } | null {
  const m = text.match(
    /(?:(\d+(?:\.\d+)?)\s*(?:hours?|hrs?|h)\b)?\s*(?:(?:and\s+)?(\d+(?:\.\d+)?)\s*(?:minutes?|mins?|m)\b)?\s*(?:(?:and\s+)?(\d+(?:\.\d+)?)\s*(?:seconds?|secs?|s)\b)?/i
  );
  if (!m) return null;
  const hrs = m[1] ? Number(m[1]) : 0;
  const mins = m[2] ? Number(m[2]) : 0;
  const secs = m[3] ? Number(m[3]) : 0;
  const total = Math.round(hrs * 3600 + mins * 60 + secs);
  if (!total || total < 5) return null;
  const stripped = text
    .replace(/\b(?:set|start|create|add|remind me in|for|a|an|timer|alarm|countdown|called|named|to)\b/gi, ' ')
    .replace(/\b\d+(?:\.\d+)?\s*(?:hours?|hrs?|h|minutes?|mins?|m|seconds?|secs?|s)\b/gi, ' ')
    .replace(/\band\b/gi, ' ')
    .replace(/[.!?,]+/g, ' ')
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
        if (/^ask:\s*/i.test(st) && ctx.runAiStep) {
          const aiQ = st.replace(/^ask:\s*/i, '').trim();
          if (aiQ) {
            try {
              const ans = await ctx.runAiStep(aiQ);
              if (ans) results.push(ans.slice(0, 180));
            } catch {
              // continue remaining routine steps
            }
          }
          continue;
        }
        if (/^open\s+https?:\/\//i.test(st)) {
          const url = st.replace(/^open\s+/i, '').trim();
          const r = await runQuickSystemAction('open_url', url);
          results.push(r.message);
        } else {
          // Run sub-step with routines omitted to prevent infinite recursion
          const sub = await tryInstantFastPath(st, profile, updateProfile, {
            timerManager: ctx.timerManager,
          });
          if (sub.handled && sub.text) results.push(sub.text);
        }
      }
      return {
        handled: true,
        text: results.length
          ? `Engaged "${matched.name}", sir! (${results.slice(0, 4).join(' • ')})`
          : `Engaged "${matched.name}", sir.`,
        source: `Routine • ${matched.name} ($0)`,
      };
    }
  }

  // -0.5. Instant Timers & Countdown Alarms (<10ms, $0)
  if (ctx?.timerManager) {
    if (/^(?:how much time(?: is)? left|check(?: my)? timers?|what timers? (?:do i have|are running)|active timers?)$/i.test(lower)) {
      const active = ctx.timerManager.list();
      if (!active.length) {
        return { handled: true, text: 'You have no active timers right now, sir.', source: 'Instant Timer ($0)' };
      }
      const desc = active.map((t) => `${t.label}: ${formatDurationHuman(t.remainingSec)} left`).join('; ');
      return { handled: true, text: `${desc}, sir.`, source: 'Instant Timer ($0)' };
    }
    const cancelMatch = lower.match(/^(?:cancel|stop|clear|delete|remove)\s+(?:all\s+|my\s+|the\s+)?(?:(.*?)\s+)?timers?$/i);
    if (cancelMatch) {
      const target = (cancelMatch[1] || '').trim();
      const res = ctx.timerManager.cancel(target || 'all');
      return {
        handled: true,
        text: res.removed
          ? `Cancelled ${res.removed === 1 ? `your ${res.label || ''} timer`.replace(/\s+/g, ' ') : `${res.removed} timers`}, sir.`
          : 'There were no matching active timers to cancel, sir.',
        source: 'Instant Timer ($0)',
      };
    }
    if (/\b(timer|alarm|countdown|remind me in)\b/i.test(lower) && /\d/.test(lower)) {
      const parsed = parseTimerDurationSeconds(clean);
      if (parsed) {
        const added = ctx.timerManager.add(parsed.seconds, parsed.label);
        return {
          handled: true,
          text: `Right away, sir — I've started a ${formatDurationHuman(added.durationSec)} ${added.label.toLowerCase() === 'timer' ? 'timer' : `"${added.label}" timer`}.`,
          source: 'Instant Timer ($0)',
        };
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

  // 3. Play Music (<1.2s)
  const playMatch = clean.match(
    /^(?:(?:can|could|would)\s+you\s+)?(?:please\s+)?play\s+(?:me\s+)?(?:some\s+|a\s+song\s+by\s+|songs\s+by\s+|music\s+by\s+|the\s+song\s+)?(.+?)(?:\s+on\s+(spotify|youtube music|youtube|apple music|amazon music))?[.!?]*$/i
  );
  if (playMatch) {
    const target = playMatch[1].trim();
    const explicitSvc = playMatch[2] ? normalizeMusicService(playMatch[2]) : '';
    const isNonMusic =
      /^(a game|games|chess|blackjack|trivia|tic tac toe|around|nice|dead|video|pause|resume)$/i.test(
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
    const cityMatch = clean.match(/\b(?:in|for|at)\s+([a-zA-Z0-9\s,.-]{2,42}?)(?:\s+(?:right now|today|tonight|now))?[.!?]*$/i);
    const loc = cityMatch ? cityMatch[1].trim() : (profile.location || '').trim();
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
  if (/^(?:(?:turn\s+)?(?:the\s+)?volume\s+up|turn\s+it\s+up|louder)$/i.test(lower)) {
    const res = await runQuickSystemAction('volume_up', '4');
    return { handled: true, text: `Done, sir — ${res.message}`, source: 'Instant Control ($0)' };
  }
  if (/^(?:(?:turn\s+)?(?:the\s+)?volume\s+down|turn\s+it\s+down|quieter|softer)$/i.test(lower)) {
    const res = await runQuickSystemAction('volume_down', '4');
    return { handled: true, text: `Done, sir — ${res.message}`, source: 'Instant Control ($0)' };
  }
  if (/^(?:mute|unmute|mute\s+(?:the\s+)?(?:audio|volume|sound))$/i.test(lower)) {
    const res = await runQuickSystemAction('volume_mute');
    return { handled: true, text: `${res.message}`, source: 'Instant Control ($0)' };
  }
  if (/^(?:pause|pause\s+(?:the\s+)?(?:music|video|playback)|resume\s+(?:the\s+)?(?:music|video|playback)|unpause)$/i.test(lower)) {
    const res = await runQuickSystemAction('media_play_pause');
    return { handled: true, text: `Right away, sir — ${res.message}`, source: 'Instant Media ($0)' };
  }
  if (/^(?:next\s+(?:song|track)|skip(?:\s+this)?(?:\s+song|\s+track)?)$/i.test(lower)) {
    const res = await runQuickSystemAction('media_next');
    return { handled: true, text: `Skipped ahead, sir.`, source: 'Instant Media ($0)' };
  }
  if (/^(?:previous\s+(?:song|track)|last\s+(?:song|track)|go\s+back\s+a\s+song)$/i.test(lower)) {
    const res = await runQuickSystemAction('media_prev');
    return { handled: true, text: `Back to the previous track, sir.`, source: 'Instant Media ($0)' };
  }

  // 7. Instant App Launcher
  const openMatch = clean.match(
    /^(?:(?:can|could)\s+you\s+)?(?:please\s+)?(?:open|launch|start)\s+(spotify|firefox|chrome|edge|steam|discord|notepad|calculator|calc|explorer|file explorer|task manager|terminal|vs code|vscode|paint|screenshot)[.!?]*$/i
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
