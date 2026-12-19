import { shell } from 'electron';
import { execFile } from 'node:child_process';
import os from 'node:os';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export type QuickActionKind =
  | 'volume_up'
  | 'volume_down'
  | 'volume_mute'
  | 'media_play_pause'
  | 'media_next'
  | 'media_prev'
  | 'show_desktop'
  | 'snap_left'
  | 'snap_right'
  | 'system_vitals'
  | 'open_url'
  | 'open_settings';

/**
 * Fires a Windows virtual media/system key via lightweight PowerShell Win32 keybd_event (~120ms).
 */
async function sendVirtualKey(vkHex: string, repeat = 1): Promise<void> {
  const count = Math.max(1, Math.min(10, repeat));
  const script = `
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class QuickVK {
    [DllImport("user32.dll")]
    public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);
    public static void Tap(byte vk, int times) {
        for (int i = 0; i < times; i++) {
            keybd_event(vk, 0, 0, UIntPtr.Zero);
            keybd_event(vk, 0, 2, UIntPtr.Zero);
            if (times > 1) System.Threading.Thread.Sleep(25);
        }
    }
}
"@
[QuickVK]::Tap(${vkHex}, ${count})
`.trim();

  await execFileAsync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
    windowsHide: true,
    timeout: 5000,
  });
}

/**
 * Sends a Win+Key combo (e.g. Win+D for Show Desktop, Win+Left/Right for window snapping).
 */
async function sendWinCombo(vkHex: string): Promise<void> {
  const script = `
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class QuickWinKey {
    [DllImport("user32.dll")]
    public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);
    public static void Combo(byte vk) {
        keybd_event(0x5B, 0, 0, UIntPtr.Zero);
        keybd_event(vk, 0, 0, UIntPtr.Zero);
        System.Threading.Thread.Sleep(30);
        keybd_event(vk, 0, 2, UIntPtr.Zero);
        keybd_event(0x5B, 0, 2, UIntPtr.Zero);
    }
}
"@
[QuickWinKey]::Combo(${vkHex})
`.trim();

  await execFileAsync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
    windowsHide: true,
    timeout: 5000,
  });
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
      await sendVirtualKey('0xAF', steps); // VK_VOLUME_UP
      return { ok: true, message: `Turned volume up (${steps * 2}%).` };
    }
    case 'volume_down': {
      const steps = Math.max(1, Math.min(8, Number(value) || 3));
      await sendVirtualKey('0xAE', steps); // VK_VOLUME_DOWN
      return { ok: true, message: `Turned volume down (${steps * 2}%).` };
    }
    case 'volume_mute':
      await sendVirtualKey('0xAD', 1); // VK_VOLUME_MUTE
      return { ok: true, message: 'Toggled system audio mute.' };
    case 'media_play_pause':
      await sendVirtualKey('0xB3', 1); // VK_MEDIA_PLAY_PAUSE
      return { ok: true, message: 'Toggled media play/pause.' };
    case 'media_next':
      await sendVirtualKey('0xB0', 1); // VK_MEDIA_NEXT_TRACK
      return { ok: true, message: 'Skipped to next media track.' };
    case 'media_prev':
      await sendVirtualKey('0xB1', 1); // VK_MEDIA_PREV_TRACK
      return { ok: true, message: 'Returned to previous media track.' };
    case 'show_desktop':
      await sendWinCombo('0x44'); // Win+D
      return { ok: true, message: 'Toggled Show Desktop.' };
    case 'snap_left':
      await sendWinCombo('0x25'); // Win+Left
      return { ok: true, message: 'Snapped active window to the left half.' };
    case 'snap_right':
      await sendWinCombo('0x27'); // Win+Right
      return { ok: true, message: 'Snapped active window to the right half.' };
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
