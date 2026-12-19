import { ChildProcessWithoutNullStreams, spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import readline from 'node:readline';

const VK_MAP: Record<string, number> = {
  COMMANDORCONTROL: 0x11,
  CTRL: 0x11,
  CONTROL: 0x11,
  ALT: 0x12,
  OPTION: 0x12,
  SHIFT: 0x10,
  SPACE: 0x20,
  TAB: 0x09,
  ENTER: 0x0d,
  RETURN: 0x0d,
  BACKSPACE: 0x08,
  CAPSLOCK: 0x14,
  INSERT: 0x2d,
  DELETE: 0x2e,
  HOME: 0x24,
  END: 0x23,
  PAGEUP: 0x21,
  PAGEDOWN: 0x22,
  UP: 0x26,
  DOWN: 0x28,
  LEFT: 0x25,
  RIGHT: 0x27,
  '`': 0xc0,
  '~': 0xc0,
  '-': 0xbd,
  '=': 0xbb,
  '[': 0xdb,
  ']': 0xdd,
  '\\': 0xdc,
  ';': 0xba,
  "'": 0xde,
  ',': 0xbc,
  '.': 0xbe,
  '/': 0xbf,
};

for (let i = 1; i <= 12; i++) VK_MAP[`F${i}`] = 0x6f + i;
for (let c = 65; c <= 90; c++) VK_MAP[String.fromCharCode(c)] = c;
for (let d = 48; d <= 57; d++) VK_MAP[String.fromCharCode(d)] = d;

export function acceleratorToVkCodes(accelerator: string): number[] {
  const parts = String(accelerator || '')
    .split('+')
    .map((p) => p.trim().toUpperCase())
    .filter(Boolean);

  const codes: number[] = [];
  for (const part of parts) {
    const code = VK_MAP[part];
    if (code && !codes.includes(code)) codes.push(code);
  }
  return codes;
}

/**
 * True Global Windows Hold-to-Talk (KEY DOWN + KEY UP) & 5-Layer Win32 Frameless Guard.
 * - Polls Win32 GetAsyncKeyState every 25ms (zero key-repeat, works from any Windows app)
 * - Converts the Electron HWND to WS_POPUP + WS_EX_TOOLWINDOW and disables DWM non-client
 *   rendering/borders/captions so Windows 11 NEVER paints a white titlebar strip above the orb.
 */
export class GlobalWindowsPtt extends EventEmitter {
  private proc: ChildProcessWithoutNullStreams | null = null;
  private currentShortcut = 'CommandOrControl+Space';
  private active = false;
  private lastHwnd = 0;

  start(accelerator: string, nativeHwndNumber?: number): boolean {
    this.stop();
    const vks = acceleratorToVkCodes(accelerator);
    if (!vks.length) {
      this.active = false;
      return false;
    }

    this.currentShortcut = accelerator;
    if (nativeHwndNumber) this.lastHwnd = nativeHwndNumber;
    const vkList = vks.join(',');
    const hwndArg = String(this.lastHwnd || 0);

    const script = `
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;

public static class AuraWin32 {
    [DllImport("user32.dll")]
    public static extern short GetAsyncKeyState(int vKey);

    [DllImport("user32.dll", EntryPoint = "GetWindowLongPtrW")]
    public static extern IntPtr GetWindowLongPtr64(IntPtr hWnd, int nIndex);

    [DllImport("user32.dll", EntryPoint = "SetWindowLongPtrW")]
    public static extern IntPtr SetWindowLongPtr64(IntPtr hWnd, int nIndex, IntPtr dwNewLong);

    [DllImport("user32.dll")]
    public static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags);

    [DllImport("dwmapi.dll")]
    public static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int attrValue, int attrSize);

    public static void MakeTrueFramelessOverlay(long hwndVal) {
        if (hwndVal == 0) return;
        IntPtr hWnd = new IntPtr(hwndVal);

        // 1. Disable DWM non-client rendering, border, and caption colors completely
        int ncrpDisabled = 1; // DWMNCRP_DISABLED
        DwmSetWindowAttribute(hWnd, 2, ref ncrpDisabled, sizeof(int));
        int colorNone = unchecked((int)0xFFFFFFFE); // DWMWA_COLOR_NONE
        DwmSetWindowAttribute(hWnd, 34, ref colorNone, sizeof(int)); // DWMWA_BORDER_COLOR
        DwmSetWindowAttribute(hWnd, 35, ref colorNone, sizeof(int)); // DWMWA_CAPTION_COLOR
        int cornerDoNotRound = 1; // DWMWCP_DONOTROUND
        DwmSetWindowAttribute(hWnd, 33, ref cornerDoNotRound, sizeof(int));

        // 2. Strip all caption/frame/sysmenu bits and enforce WS_POPUP (never WS_OVERLAPPED)
        const int GWL_STYLE = -16;
        const long REMOVE_STYLE = 0x00CF0000L; // WS_CAPTION | WS_THICKFRAME | WS_SYSMENU | WS_MINIMIZEBOX | WS_MAXIMIZEBOX
        const long WS_POPUP = 0x80000000L;
        long style = GetWindowLongPtr64(hWnd, GWL_STYLE).ToInt64();
        long nextStyle = (style & ~REMOVE_STYLE) | WS_POPUP;
        SetWindowLongPtr64(hWnd, GWL_STYLE, new IntPtr(nextStyle));

        // 3. Mark WS_EX_TOOLWINDOW so Windows DWM & border utilities never add caption chrome
        const int GWL_EXSTYLE = -20;
        const long WS_EX_TOOLWINDOW = 0x00000080L;
        const long WS_EX_APPWINDOW = 0x00040000L;
        long exStyle = GetWindowLongPtr64(hWnd, GWL_EXSTYLE).ToInt64();
        long nextEx = (exStyle & ~WS_EX_APPWINDOW) | WS_EX_TOOLWINDOW;
        SetWindowLongPtr64(hWnd, GWL_EXSTYLE, new IntPtr(nextEx));

        // Apply frame change cleanly without moving/resizing
        SetWindowPos(hWnd, IntPtr.Zero, 0, 0, 0, 0, 0x0027);
    }

    public static void EnsureFramelessFast(long hwndVal) {
        if (hwndVal == 0) return;
        IntPtr hWnd = new IntPtr(hwndVal);
        long style = GetWindowLongPtr64(hWnd, -16).ToInt64();
        if ((style & 0x00CF0000L) != 0) {
            MakeTrueFramelessOverlay(hwndVal);
        }
    }

    public static bool AllDown(int[] keys) {
        for (int i = 0; i < keys.Length; i++) {
            if ((GetAsyncKeyState(keys[i]) & 0x8000) == 0) return false;
        }
        return keys.Length > 0;
    }
}
"@
[Console]::Out.WriteLine("READY")
[Console]::Out.Flush()
$targetHwnd = [long]${hwndArg}
if ($targetHwnd -ne 0) {
  try { [AuraWin32]::MakeTrueFramelessOverlay($targetHwnd) } catch {}
}
$keys = [int[]]@(${vkList})
$escKey = [int[]]@(0x1B)
$wasDown = $false
$escWasDown = $false
$lastEscMs = [long]0
$tick = 0
while ($true) {
  $isDown = [AuraWin32]::AllDown($keys)
  if ($isDown -and -not $wasDown) {
    $wasDown = $true
    [Console]::Out.WriteLine("PTT_DOWN")
    [Console]::Out.Flush()
  } elseif (-not $isDown -and $wasDown) {
    $wasDown = $false
    [Console]::Out.WriteLine("PTT_UP")
    [Console]::Out.Flush()
  }

  # Global double-Esc emergency stop & overlay clear (works from any app)
  $escDown = [AuraWin32]::AllDown($escKey)
  if ($escDown -and -not $escWasDown) {
    $escWasDown = $true
    $nowMs = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    if (($nowMs - $lastEscMs) -le 600) {
      $lastEscMs = [long]0
      [Console]::Out.WriteLine("DOUBLE_ESC")
      [Console]::Out.Flush()
    } else {
      $lastEscMs = $nowMs
    }
  } elseif (-not $escDown -and $escWasDown) {
    $escWasDown = $false
  }

  $tick++
  # Instant <25ms check: if Windows DWM re-adds WS_CAPTION on resize/focus, strip it before the next frame!
  if ($targetHwnd -ne 0) {
    try { [AuraWin32]::EnsureFramelessFast($targetHwnd) } catch {}
    if (($tick % 40) -eq 0) {
      try { [AuraWin32]::MakeTrueFramelessOverlay($targetHwnd) } catch {}
    }
  }
  Start-Sleep -Milliseconds 25
}
`.trim();

    this.proc = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    const rl = readline.createInterface({ input: this.proc.stdout, crlfDelay: Infinity });
    rl.on('line', (line) => {
      const msg = line.trim();
      if (msg === 'READY') {
        this.active = true;
        this.emit('ready');
      } else if (msg === 'PTT_DOWN') {
        this.emit('ptt-down');
      } else if (msg === 'PTT_UP') {
        this.emit('ptt-up');
      } else if (msg === 'DOUBLE_ESC') {
        this.emit('double-esc');
      }
    });

    this.proc.on('exit', () => {
      this.active = false;
    });

    this.active = true;
    return true;
  }

  getStatus(): { ok: boolean; shortcut: string } {
    return { ok: this.active, shortcut: this.currentShortcut };
  }

  stop(): void {
    this.active = false;
    if (this.proc && !this.proc.killed) {
      try {
        this.proc.kill();
      } catch {
        // ignore
      }
    }
    this.proc = null;
  }
}
