import { globalShortcut } from 'electron';
import { ChildProcessWithoutNullStreams, spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import readline from 'node:readline';

const VK_MAP: Record<string, number> = {
  COMMANDORCONTROL: 0x11,
  CTRL: 0x11,
  CONTROL: 0x11,
  LCTRL: 0xa2,
  RCTRL: 0xa3,
  ALT: 0x12,
  OPTION: 0x12,
  LALT: 0xa4,
  RALT: 0xa5,
  RIGHTALT: 0xa5,
  SHIFT: 0x10,
  LSHIFT: 0xa0,
  RSHIFT: 0xa1,
  WIN: 0x5b,
  META: 0x5b,
  SUPER: 0x5b,
  SPACE: 0x20,
  TAB: 0x09,
  ENTER: 0x0d,
  RETURN: 0x0d,
  BACKSPACE: 0x08,
  ESC: 0x1b,
  ESCAPE: 0x1b,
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
  MOUSE4: 0x05, // VK_XBUTTON1
  XBUTTON1: 0x05,
  MOUSE5: 0x06, // VK_XBUTTON2
  XBUTTON2: 0x06,
  '`': 0xc0,
  '~': 0xc0,
  '-': 0xbd,
  '=': 0xbb,
  '+': 0xbb,
  '[': 0xdb,
  ']': 0xdd,
  '\\': 0xdc,
  ';': 0xba,
  "'": 0xde,
  ',': 0xbc,
  '.': 0xbe,
  '/': 0xbf,
};

for (let i = 1; i <= 24; i++) VK_MAP[`F${i}`] = 0x6f + i;
for (let c = 65; c <= 90; c++) VK_MAP[String.fromCharCode(c)] = c;
for (let d = 48; d <= 57; d++) {
  VK_MAP[String.fromCharCode(d)] = d;
  VK_MAP[`NUM${d - 48}`] = 0x60 + (d - 48);
}

const MODIFIER_VKS = new Set([0x10, 0x11, 0x12, 0x5b, 0xa0, 0xa1, 0xa2, 0xa3, 0xa4, 0xa5]);

/**
 * Strictly parses an Electron accelerator string into Windows VK codes.
 * Rejects any unknown token or bare-modifier-only combos (except explicit RightAlt)
 * so an invalid key can NEVER turn bare Ctrl into global PTT!
 */
export function acceleratorToVkCodes(accelerator: string): number[] {
  let raw = String(accelerator || '').trim();
  if (!raw) return [];

  let trailingPlus = false;
  if (raw.endsWith('++')) {
    trailingPlus = true;
    raw = raw.slice(0, -1);
  }

  const parts = raw
    .split('+')
    .map((p) => p.trim().toUpperCase())
    .filter(Boolean);
  if (trailingPlus) parts.push('+');
  if (!parts.length) return [];

  const codes: number[] = [];
  for (const part of parts) {
    const code = VK_MAP[part];
    if (!code) {
      // Unknown token -> reject entire combo instead of silently dropping it!
      return [];
    }
    if (!codes.includes(code)) codes.push(code);
  }

  // Allow explicit RightAlt / Mouse4 / Mouse5 / F-keys / CapsLock standalone; disallow bare Ctrl/Shift/Alt
  const hasNonModifier = codes.some((c) => !MODIFIER_VKS.has(c) || c === 0xa5);
  if (!hasNonModifier) return [];
  return codes;
}

function killTree(proc: ChildProcessWithoutNullStreams | null): void {
  if (!proc) return;
  const pid = proc.pid;
  try {
    proc.kill();
  } catch {
    // ignore
  }
  if (process.platform === 'win32' && pid) {
    try {
      spawn('taskkill.exe', ['/PID', String(pid), '/T', '/F'], {
        windowsHide: true,
        stdio: 'ignore',
      }).unref();
    } catch {
      // ignore
    }
  }
}

/**
 * True Global Windows Hold-to-Talk (KEY DOWN + KEY UP) & Win32 Frameless Guard.
 * - Supports keyboard combos, F1-F24, RightAlt, CapsLock, and Mouse4/Mouse5 (XBUTTON1/2)
 * - Uses SWP_NOACTIVATE (0x0037) and checks style bits before touching DWM (no 1Hz redraw stutter!)
 * - Emits ptt-up cleanly if stopped/crashed while key is held
 */
export class GlobalWindowsPtt extends EventEmitter {
  private proc: ChildProcessWithoutNullStreams | null = null;
  private currentShortcut = 'CommandOrControl+Space';
  private active = false;
  private isHeld = false;
  private lastHwnd = 0;
  private linuxRegisteredAcc = '';

  start(accelerator: string, nativeHwndNumber?: number): boolean {
    this.stop();
    if (process.platform !== 'win32') {
      const acc = String(accelerator || 'CommandOrControl+Space').trim();
      if (!acc) return false;
      try {
        const ok = globalShortcut.register(acc, () => {
          if (this.isHeld) {
            this.isHeld = false;
            this.emit('ptt-up');
          } else {
            this.isHeld = true;
            this.emit('ptt-down');
          }
        });
        if (ok) {
          this.currentShortcut = acc;
          this.linuxRegisteredAcc = acc;
          this.active = true;
          return true;
        }
      } catch {
        // ignore invalid accelerator on Linux
      }
      this.active = false;
      return false;
    }
    const vks = acceleratorToVkCodes(accelerator);
    if (!vks.length) {
      this.active = false;
      return false;
    }

    this.currentShortcut = accelerator;
    if (nativeHwndNumber) this.lastHwnd = nativeHwndNumber;
    const vkList = vks.join(',');
    const hwndArg = String(this.lastHwnd || 0);

    // Compute disallowed extra modifiers so Ctrl+Shift+Space doesn't accidentally fire Ctrl+Space
    const wantsCtrl = vks.some((k) => k === 0x11 || k === 0xa2 || k === 0xa3);
    const wantsAlt = vks.some((k) => k === 0x12 || k === 0xa4 || k === 0xa5);
    const wantsShift = vks.some((k) => k === 0x10 || k === 0xa0 || k === 0xa1);
    const forbiddenMods: number[] = [];
    if (wantsCtrl || wantsAlt || wantsShift) {
      if (!wantsCtrl) forbiddenMods.push(0x11);
      if (!wantsAlt) forbiddenMods.push(0x12);
      if (!wantsShift) forbiddenMods.push(0x10);
    }
    const forbiddenList = forbiddenMods.join(',');

    const script = `
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;

public static class AuraWin32 {
    [DllImport("user32.dll")]
    public static extern short GetAsyncKeyState(int vKey);

    [DllImport("user32.dll", EntryPoint = "GetWindowLongW")]
    private static extern int GetWindowLong32(IntPtr hWnd, int nIndex);
    [DllImport("user32.dll", EntryPoint = "GetWindowLongPtrW")]
    private static extern IntPtr GetWindowLongPtr64(IntPtr hWnd, int nIndex);

    [DllImport("user32.dll", EntryPoint = "SetWindowLongW")]
    private static extern int SetWindowLong32(IntPtr hWnd, int nIndex, int dwNewLong);
    [DllImport("user32.dll", EntryPoint = "SetWindowLongPtrW")]
    private static extern IntPtr SetWindowLongPtr64(IntPtr hWnd, int nIndex, IntPtr dwNewLong);

    [DllImport("user32.dll")]
    public static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags);

    [DllImport("dwmapi.dll")]
    public static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int attrValue, int attrSize);

    private static long GetWinLong(IntPtr hWnd, int nIndex) {
        return IntPtr.Size == 8 ? GetWindowLongPtr64(hWnd, nIndex).ToInt64() : (long)GetWindowLong32(hWnd, nIndex);
    }
    private static void SetWinLong(IntPtr hWnd, int nIndex, long val) {
        if (IntPtr.Size == 8) SetWindowLongPtr64(hWnd, nIndex, new IntPtr(val));
        else SetWindowLong32(hWnd, nIndex, (int)val);
    }

    public static void MakeTrueFramelessOverlay(long hwndVal) {
        if (hwndVal == 0) return;
        IntPtr hWnd = new IntPtr(hwndVal);

        int ncrpDisabled = 1;
        DwmSetWindowAttribute(hWnd, 2, ref ncrpDisabled, sizeof(int));
        int colorNone = unchecked((int)0xFFFFFFFE);
        DwmSetWindowAttribute(hWnd, 34, ref colorNone, sizeof(int));
        DwmSetWindowAttribute(hWnd, 35, ref colorNone, sizeof(int));
        int cornerDoNotRound = 1;
        DwmSetWindowAttribute(hWnd, 33, ref cornerDoNotRound, sizeof(int));

        const int GWL_STYLE = -16;
        const long REMOVE_STYLE = 0x00CF0000L;
        const long WS_POPUP = 0x80000000L;
        long style = GetWinLong(hWnd, GWL_STYLE);
        long nextStyle = (style & ~REMOVE_STYLE) | WS_POPUP;
        if (nextStyle != style) SetWinLong(hWnd, GWL_STYLE, nextStyle);

        const int GWL_EXSTYLE = -20;
        const long WS_EX_TOOLWINDOW = 0x00000080L;
        const long WS_EX_APPWINDOW = 0x00040000L;
        long exStyle = GetWinLong(hWnd, GWL_EXSTYLE);
        long nextEx = (exStyle & ~WS_EX_APPWINDOW) | WS_EX_TOOLWINDOW;
        if (nextEx != exStyle) SetWinLong(hWnd, GWL_EXSTYLE, nextEx);

        // 0x0037 = SWP_NOSIZE | SWP_NOMOVE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED
        SetWindowPos(hWnd, IntPtr.Zero, 0, 0, 0, 0, 0x0037);
    }

    public static void EnsureFramelessFast(long hwndVal) {
        if (hwndVal == 0) return;
        IntPtr hWnd = new IntPtr(hwndVal);
        long style = GetWinLong(hWnd, -16);
        if ((style & 0x00CF0000L) != 0) {
            MakeTrueFramelessOverlay(hwndVal);
        }
    }

    public static bool MatchCombo(int[] requiredKeys, int[] forbiddenKeys) {
        if (requiredKeys.Length == 0) return false;
        for (int i = 0; i < requiredKeys.Length; i++) {
            if ((GetAsyncKeyState(requiredKeys[i]) & 0x8000) == 0) return false;
        }
        for (int i = 0; i < forbiddenKeys.Length; i++) {
            if ((GetAsyncKeyState(forbiddenKeys[i]) & 0x8000) != 0) return false;
        }
        return true;
    }

    public static bool IsKeyDown(int vk) {
        return (GetAsyncKeyState(vk) & 0x8000) != 0;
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
$forb = [int[]]@(${forbiddenList})
$wasDown = $false
$escWasDown = $false
$lastEscMs = [long]0
$tick = 0
while ($true) {
  $isDown = [AuraWin32]::MatchCombo($keys, $forb)
  if ($isDown -and -not $wasDown) {
    $wasDown = $true
    [Console]::Out.WriteLine("PTT_DOWN")
    [Console]::Out.Flush()
  } elseif (-not $isDown -and $wasDown) {
    $wasDown = $false
    [Console]::Out.WriteLine("PTT_UP")
    [Console]::Out.Flush()
  }

  $escDown = [AuraWin32]::IsKeyDown(0x1B)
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
  # Only touch Win32/DWM when style bits actually drifted (zero 1Hz DWM redraw overhead!)
  if ($targetHwnd -ne 0 -and ($tick % 4) -eq 0) {
    try { [AuraWin32]::EnsureFramelessFast($targetHwnd) } catch {}
  }
  Start-Sleep -Milliseconds 16
}
`.trim();

    const spawned = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    this.proc = spawned;
    spawned.stderr.resume();

    spawned.on('error', () => {
      if (this.proc !== spawned) return;
      this.active = false;
      this.proc = null;
      if (this.isHeld) {
        this.isHeld = false;
        this.emit('ptt-up');
      }
    });

    const rl = readline.createInterface({ input: spawned.stdout, crlfDelay: Infinity });
    rl.on('line', (line) => {
      if (this.proc !== spawned) return;
      const msg = line.trim();
      if (msg === 'READY') {
        this.active = true;
        this.emit('ready');
      } else if (msg === 'PTT_DOWN') {
        this.isHeld = true;
        this.emit('ptt-down');
      } else if (msg === 'PTT_UP') {
        this.isHeld = false;
        this.emit('ptt-up');
      } else if (msg === 'DOUBLE_ESC') {
        this.emit('double-esc');
      }
    });

    spawned.on('exit', () => {
      if (this.proc !== spawned) return;
      this.active = false;
      this.proc = null;
      if (this.isHeld) {
        this.isHeld = false;
        this.emit('ptt-up');
      }
    });

    return true;
  }

  getStatus(): { ok: boolean; shortcut: string } {
    return { ok: this.active, shortcut: this.currentShortcut };
  }

  stop(): void {
    this.active = false;
    if (this.linuxRegisteredAcc) {
      try {
        globalShortcut.unregister(this.linuxRegisteredAcc);
      } catch {
        // ignore
      }
      this.linuxRegisteredAcc = '';
    }
    if (this.isHeld) {
      this.isHeld = false;
      this.emit('ptt-up');
    }
    const p = this.proc;
    this.proc = null;
    killTree(p);
  }
}
