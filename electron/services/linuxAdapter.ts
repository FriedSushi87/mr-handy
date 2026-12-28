import { shell } from 'electron';
import { execFile, spawn } from 'node:child_process';
import os from 'node:os';
import { promisify } from 'node:util';
import type { QuickActionKind, SystemVitalsReport } from './quickActions';

const execFileAsync = promisify(execFile);

const LINUX_APP_ALIASES: Record<string, string[]> = {
  firefox: ['firefox'],
  chrome: ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser'],
  chromium: ['chromium', 'chromium-browser', 'google-chrome'],
  brave: ['brave-browser', 'brave'],
  discord: ['discord', 'vesktop'],
  spotify: ['spotify'],
  steam: ['steam'],
  code: ['code', 'codium'],
  vscode: ['code', 'codium'],
  'vs code': ['code', 'codium'],
  terminal: ['x-terminal-emulator', 'gnome-terminal', 'konsole', 'kitty', 'alacritty', 'wezterm'],
  files: ['nautilus', 'dolphin', 'thunar', 'nemo', 'pcmanfm'],
  explorer: ['nautilus', 'dolphin', 'thunar', 'nemo'],
  blender: ['blender'],
  gimp: ['gimp'],
  inkscape: ['inkscape'],
  krita: ['krita'],
  obsidian: ['obsidian'],
  vlc: ['vlc'],
  obs: ['obs'],
  calculator: ['gnome-calculator', 'kcalc', 'galculator'],
  settings: ['gnome-control-center', 'systemsettings'],
  photocraft: ['photocraft'],
  vectorcraft: ['vectorcraft'],
};

async function hasCmd(bin: string): Promise<boolean> {
  try {
    await execFileAsync('which', [bin], { timeout: 1500 });
    return true;
  } catch {
    return false;
  }
}

async function runCmd(bin: string, args: string[], timeout = 4000): Promise<{ ok: boolean; stdout: string }> {
  try {
    const { stdout } = await execFileAsync(bin, args, { timeout });
    return { ok: true, stdout: String(stdout || '').trim() };
  } catch {
    return { ok: false, stdout: '' };
  }
}

/**
 * Parses `pactl list sink-inputs` output to find PulseAudio/PipeWire stream IDs matching an app name (e.g. "discord").
 */
export function parsePactlSinkInputs(raw: string, appQuery: string): string[] {
  const q = String(appQuery || '').trim().toLowerCase();
  if (!q) return [];
  const blocks = String(raw || '').split(/Sink Input #/i).slice(1);
  const ids: string[] = [];
  for (const blk of blocks) {
    const idMatch = blk.match(/^(\d+)/);
    if (!idMatch) continue;
    const low = blk.toLowerCase();
    const matched =
      low.includes(`application.name = "${q}`) ||
      low.includes(`application.process.binary = "${q}`) ||
      low.includes(`media.name = "${q}`) ||
      low.includes(q);
    if (matched) ids.push(idMatch[1]);
  }
  return ids;
}

export function resolveLinuxAppCandidates(rawName: string): string[] {
  const clean = String(rawName || '')
    .trim()
    .toLowerCase()
    .replace(/\.exe$/i, '');
  if (!clean) return [];
  if (LINUX_APP_ALIASES[clean]) return LINUX_APP_ALIASES[clean];
  return [clean.replace(/\s+/g, '-')];
}

export async function getLinuxSystemVitals(): Promise<SystemVitalsReport> {
  const totalBytes = os.totalmem();
  const freeBytes = os.freemem();
  const usedBytes = totalBytes - freeBytes;
  const ramTotalGb = Number((totalBytes / 1024 ** 3).toFixed(1));
  const ramUsedGb = Number((usedBytes / 1024 ** 3).toFixed(1));
  const ramPct = Math.round((usedBytes / totalBytes) * 100);

  const cpus = Math.max(1, os.cpus().length);
  const load1 = os.loadavg()[0] || 0;
  const cpuLoadPct = Math.max(0, Math.min(100, Math.round((load1 / cpus) * 100)));

  const topMemoryApps: Array<{ name: string; mb: number }> = [];
  const psRes = await runCmd('ps', ['-eo', 'comm,rss', '--sort=-rss'], 2500);
  if (psRes.ok && psRes.stdout) {
    const totals = new Map<string, number>();
    for (const line of psRes.stdout.split('\n').slice(1, 60)) {
      const m = line.trim().match(/^(\S+)\s+(\d+)$/);
      if (!m) continue;
      const name = m[1];
      const mb = Math.round(Number(m[2]) / 1024);
      totals.set(name, (totals.get(name) || 0) + mb);
    }
    Array.from(totals.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4)
      .forEach(([name, mb]) => topMemoryApps.push({ name, mb }));
  }

  const topStr = topMemoryApps.length
    ? ` Top RAM: ${topMemoryApps.map((a) => `${a.name} (${a.mb} MB)`).join(', ')}.`
    : '';
  return {
    cpuLoadPct,
    ramUsedGb,
    ramTotalGb,
    ramPct,
    topMemoryApps,
    summary: `CPU ~${cpuLoadPct}% • RAM ${ramUsedGb}/${ramTotalGb} GB (${ramPct}%).${topStr}`,
  };
}

async function controlLinuxAppAudio(
  appQuery: string,
  mode: 'mute' | 'unmute' | 'volume',
  volPct?: number
): Promise<{ ok: boolean; message: string }> {
  if (!(await hasCmd('pactl'))) {
    return { ok: false, message: 'Install pulseaudio-utils (pactl) for Linux per-app audio control.' };
  }
  const list = await runCmd('pactl', ['list', 'sink-inputs'], 3500);
  const ids = parsePactlSinkInputs(list.stdout, appQuery);
  if (!ids.length) {
    return { ok: false, message: `No active Linux audio stream found matching "${appQuery}".` };
  }
  for (const id of ids) {
    if (mode === 'mute') await runCmd('pactl', ['set-sink-input-mute', id, '1']);
    else if (mode === 'unmute') await runCmd('pactl', ['set-sink-input-mute', id, '0']);
    else if (mode === 'volume') {
      const clamped = Math.max(0, Math.min(100, Math.round(Number(volPct) || 50)));
      await runCmd('pactl', ['set-sink-input-volume', id, `${clamped}%`]);
    }
  }
  if (mode === 'mute') return { ok: true, message: `Muted ${appQuery} on Linux audio.` };
  if (mode === 'unmute') return { ok: true, message: `Unmuted ${appQuery} on Linux audio.` };
  return { ok: true, message: `Set ${appQuery} volume to ${Math.round(Number(volPct) || 50)}%.` };
}

async function playMusicLinux(rawValue: string): Promise<{ ok: boolean; message: string }> {
  let service = 'youtube';
  let query = rawValue.trim();
  if (rawValue.includes('|')) {
    const [svc, ...rest] = rawValue.split('|');
    service = svc.trim().toLowerCase();
    query = rest.join('|').trim();
  }
  if (!query) return { ok: false, message: 'No artist, song, or playlist specified.' };

  if (service === 'spotify') {
    const uri = /^(?:my\s+)?liked\s+songs?$/i.test(query)
      ? 'spotify:collection:tracks'
      : `spotify:search:${encodeURIComponent(query)}`;
    if (await hasCmd('playerctl')) {
      const opened = await runCmd('playerctl', ['-p', 'spotify', 'open', uri], 3500);
      if (opened.ok) {
        await runCmd('playerctl', ['-p', 'spotify', 'play'], 2000);
        return { ok: true, message: `Opened "${query}" in Spotify via MPRIS.` };
      }
    }
    await shell.openExternal(uri);
    return { ok: true, message: `Opened "${query}" in Spotify.` };
  }

  const url =
    service === 'youtube_music' || service === 'ytmusic'
      ? `https://music.youtube.com/search?q=${encodeURIComponent(query)}`
      : `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`;
  await shell.openExternal(url);
  return { ok: true, message: `Opened "${query}" in your browser.` };
}

/**
 * Pure Linux implementation of Mr. Handy's <150ms instant quick actions (PipeWire/PulseAudio, MPRIS playerctl,
 * GNOME/KDE settings, wmctrl/xdotool, xdg-open). Never touches Windows paths.
 */
export async function runLinuxQuickSystemAction(
  action: QuickActionKind,
  value?: string
): Promise<{ ok: boolean; message: string; vitals?: SystemVitalsReport }> {
  const useWpctl = await hasCmd('wpctl');
  const usePactl = !useWpctl && (await hasCmd('pactl'));

  switch (action) {
    case 'volume_up': {
      const pct = Math.max(2, Math.min(20, (Number(value) || 3) * 2));
      if (useWpctl) await runCmd('wpctl', ['set-volume', '@DEFAULT_AUDIO_SINK@', `${pct}%+`]);
      else if (usePactl) await runCmd('pactl', ['set-sink-volume', '@DEFAULT_SINK@', `+${pct}%`]);
      else return { ok: false, message: 'Install wpctl (PipeWire) or pactl (PulseAudio) for volume control.' };
      return { ok: true, message: `Turned volume up (+${pct}%).` };
    }
    case 'volume_down': {
      const pct = Math.max(2, Math.min(20, (Number(value) || 3) * 2));
      if (useWpctl) await runCmd('wpctl', ['set-volume', '@DEFAULT_AUDIO_SINK@', `${pct}%-`]);
      else if (usePactl) await runCmd('pactl', ['set-sink-volume', '@DEFAULT_SINK@', `-${pct}%`]);
      else return { ok: false, message: 'Install wpctl or pactl for volume control.' };
      return { ok: true, message: `Turned volume down (-${pct}%).` };
    }
    case 'volume_mute': {
      if (useWpctl) await runCmd('wpctl', ['set-mute', '@DEFAULT_AUDIO_SINK@', 'toggle']);
      else if (usePactl) await runCmd('pactl', ['set-sink-mute', '@DEFAULT_SINK@', 'toggle']);
      else return { ok: false, message: 'Install wpctl or pactl for mute control.' };
      return { ok: true, message: 'Toggled system audio mute.' };
    }
    case 'volume_mute_on': {
      if (useWpctl) await runCmd('wpctl', ['set-mute', '@DEFAULT_AUDIO_SINK@', '1']);
      else if (usePactl) await runCmd('pactl', ['set-sink-mute', '@DEFAULT_SINK@', '1']);
      return { ok: true, message: 'Muted system audio.' };
    }
    case 'volume_mute_off': {
      if (useWpctl) await runCmd('wpctl', ['set-mute', '@DEFAULT_AUDIO_SINK@', '0']);
      else if (usePactl) await runCmd('pactl', ['set-sink-mute', '@DEFAULT_SINK@', '0']);
      return { ok: true, message: 'Unmuted system audio.' };
    }
    case 'set_volume': {
      const pct = Math.max(0, Math.min(100, Math.round(Number(value) || 50)));
      if (useWpctl) await runCmd('wpctl', ['set-volume', '@DEFAULT_AUDIO_SINK@', `${pct}%`]);
      else if (usePactl) await runCmd('pactl', ['set-sink-volume', '@DEFAULT_SINK@', `${pct}%`]);
      else return { ok: false, message: 'Install wpctl or pactl for volume control.' };
      return { ok: true, message: `Set Linux volume to ${pct}%.` };
    }
    case 'mute_app':
      return controlLinuxAppAudio(String(value || ''), 'mute');
    case 'unmute_app':
      return controlLinuxAppAudio(String(value || ''), 'unmute');
    case 'set_app_volume': {
      const [appName, pctRaw] = String(value || '').split('|');
      return controlLinuxAppAudio(appName || '', 'volume', Number(pctRaw));
    }
    case 'windows_notifications': {
      const enable = /enable|on|unmute|show/i.test(String(value || ''));
      if (await hasCmd('gsettings')) {
        await runCmd('gsettings', [
          'set',
          'org.gnome.desktop.notifications',
          'show-banners',
          enable ? 'true' : 'false',
        ]);
        return {
          ok: true,
          message: enable ? 'Re-enabled Linux desktop notification banners.' : 'Silenced Linux desktop notifications (Do Not Disturb).',
        };
      }
      return { ok: false, message: 'Desktop Do Not Disturb toggle currently supports GNOME (gsettings).' };
    }
    case 'set_brightness': {
      const pct = Math.max(5, Math.min(100, Math.round(Number(value) || 70)));
      if (await hasCmd('brightnessctl')) {
        await runCmd('brightnessctl', ['set', `${pct}%`]);
        return { ok: true, message: `Set screen brightness to ${pct}%.` };
      }
      return { ok: false, message: 'Install brightnessctl for Linux screen brightness control.' };
    }
    case 'media_play_pause': {
      if (await hasCmd('playerctl')) {
        await runCmd('playerctl', ['play-pause']);
        return { ok: true, message: 'Toggled media play/pause.' };
      }
      return { ok: false, message: 'Install playerctl for Linux media controls.' };
    }
    case 'media_next': {
      if (await hasCmd('playerctl')) {
        await runCmd('playerctl', ['next']);
        return { ok: true, message: 'Skipped to next track.' };
      }
      return { ok: false, message: 'Install playerctl for Linux media controls.' };
    }
    case 'media_prev': {
      if (await hasCmd('playerctl')) {
        await runCmd('playerctl', ['previous']);
        return { ok: true, message: 'Returned to previous track.' };
      }
      return { ok: false, message: 'Install playerctl for Linux media controls.' };
    }
    case 'now_playing': {
      if (await hasCmd('playerctl')) {
        const res = await runCmd('playerctl', ['metadata', '--format', '{{title}} — {{artist}} ({{status}})']);
        if (res.ok && res.stdout) return { ok: true, message: `Now playing: ${res.stdout}` };
      }
      return { ok: true, message: 'No active media playback detected via MPRIS (playerctl).' };
    }
    case 'play_music':
      return playMusicLinux(String(value || ''));
    case 'launch_app': {
      const raw = String(value || '').trim();
      const webSites: Record<string, string> = {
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
      const webUrl = webSites[raw.toLowerCase()];
      if (webUrl) {
        await shell.openExternal(webUrl);
        return { ok: true, message: `Opened ${raw} in your browser.` };
      }
      const candidates = resolveLinuxAppCandidates(raw);
      for (const bin of candidates) {
        if (await hasCmd(bin)) {
          spawn(bin, [], { detached: true, stdio: 'ignore' }).unref();
          return { ok: true, message: `Launched ${raw}.` };
        }
      }
      return { ok: false, message: `Could not find "${raw}" on Linux PATH.` };
    }
    case 'close_app': {
      const target = String(value || '').trim().replace(/[^a-zA-Z0-9 ._-]/g, '');
      if (!target) return { ok: false, message: 'No app name specified to close.' };
      const res = await runCmd('pkill', ['-fi', target]);
      return res.ok
        ? { ok: true, message: `Closed ${target}.` }
        : { ok: false, message: `No running process matched "${target}".` };
    }
    case 'lock_pc': {
      if (await hasCmd('loginctl')) {
        await runCmd('loginctl', ['lock-session']);
        return { ok: true, message: 'Locked your Linux session.' };
      }
      return { ok: false, message: 'loginctl not available to lock session.' };
    }
    case 'toggle_dark_mode': {
      if (await hasCmd('gsettings')) {
        const cur = await runCmd('gsettings', ['get', 'org.gnome.desktop.interface', 'color-scheme']);
        const isDark = cur.stdout.includes('prefer-dark');
        await runCmd('gsettings', [
          'set',
          'org.gnome.desktop.interface',
          'color-scheme',
          isDark ? 'default' : 'prefer-dark',
        ]);
        return { ok: true, message: `Switched desktop theme to ${isDark ? 'Light' : 'Dark'} mode.` };
      }
      return { ok: false, message: 'Theme toggle currently supports GNOME (gsettings).' };
    }
    case 'show_desktop': {
      if (await hasCmd('wmctrl')) {
        await runCmd('wmctrl', ['-k', 'on']);
        return { ok: true, message: 'Showing desktop.' };
      }
      return { ok: false, message: 'Install wmctrl for window management shortcuts.' };
    }
    case 'maximize_window':
    case 'minimize_window':
    case 'snap_left':
    case 'snap_right':
    case 'close_window':
    case 'switch_window': {
      if (await hasCmd('xdotool')) {
        const keyMap: Record<string, string> = {
          maximize_window: 'super+Up',
          minimize_window: 'super+h',
          snap_left: 'super+Left',
          snap_right: 'super+Right',
          close_window: 'alt+F4',
          switch_window: 'alt+Tab',
        };
        await runCmd('xdotool', ['key', keyMap[action]]);
        return { ok: true, message: `Executed ${action.replace(/_/g, ' ')}.` };
      }
      return { ok: false, message: 'Install xdotool (X11) for Linux window shortcuts.' };
    }
    case 'current_time': {
      const now = new Date();
      return {
        ok: true,
        message: `It is ${now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })} on ${now.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}.`,
      };
    }
    case 'system_vitals': {
      const vitals = await getLinuxSystemVitals();
      return { ok: true, message: vitals.summary, vitals };
    }
    case 'open_url': {
      const url = String(value || '').trim();
      if (!/^https?:\/\//i.test(url)) return { ok: false, message: 'Invalid URL.' };
      await shell.openExternal(url);
      return { ok: true, message: `Opened ${url}.` };
    }
    case 'open_settings': {
      for (const bin of ['gnome-control-center', 'systemsettings', 'xfce4-settings-manager']) {
        if (await hasCmd(bin)) {
          spawn(bin, [], { detached: true, stdio: 'ignore' }).unref();
          return { ok: true, message: 'Opened Linux system settings.' };
        }
      }
      return { ok: false, message: 'Could not find a Linux Settings app.' };
    }
    default:
      return { ok: false, message: `Unsupported Linux action: ${action}` };
  }
}
