import { clipboard, desktopCapturer, screen } from 'electron';
import { ChildProcessWithoutNullStreams, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';

export interface UiaElementInfo {
  id: string;
  type: string;
  name: string;
  cx: number;
  cy: number;
  x: number;
  y: number;
  w: number;
  h: number;
  hwnd: string;
}

export interface UiaScanResult {
  ok: boolean;
  hwnd: string;
  title: string;
  windowRect?: { x: number; y: number; w: number; h: number };
  elements: UiaElementInfo[];
  error?: string;
}

export interface ForegroundWindowInfo {
  ok: boolean;
  hwnd: string;
  title: string;
}

interface PendingCmd {
  resolve: (val: Record<string, unknown>) => void;
  reject: (err: Error) => void;
  timer: NodeJS.Timeout;
}

/**
 * Persistent PowerShell + .NET UIAutomation + Win32 worker.
 * Loads assemblies once so subsequent UIA scans, foreground focus checks,
 * DPI-exact clicks, and SendKeys hotkeys execute in ~10-150ms instead of 500ms+ cold spawns.
 */
class UiaWin32Worker {
  private proc: ChildProcessWithoutNullStreams | null = null;
  private readyPromise: Promise<void> | null = null;
  private queue: PendingCmd[] = [];
  private elementCache = new Map<string, UiaElementInfo>();

  private buildScript(): string {
    return `
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing

Add-Type @"
using System;
using System.Text;
using System.Runtime.InteropServices;

public static class HandyWin32 {
    [DllImport("user32.dll")]
    public static extern bool SetProcessDPIAware();

    [DllImport("user32.dll")]
    public static extern IntPtr GetForegroundWindow();

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);

    [DllImport("user32.dll")]
    public static extern bool SetCursorPos(int X, int Y);

    [DllImport("user32.dll")]
    public static extern void mouse_event(uint dwFlags, uint dx, uint dy, uint dwData, UIntPtr dwExtraInfo);

    public const uint MOUSEEVENTF_LEFTDOWN  = 0x0002;
    public const uint MOUSEEVENTF_LEFTUP    = 0x0004;
    public const uint MOUSEEVENTF_RIGHTDOWN = 0x0008;
    public const uint MOUSEEVENTF_RIGHTUP   = 0x0010;

    public static string GetFgTitle(IntPtr hWnd) {
        if (hWnd == IntPtr.Zero) return "";
        StringBuilder sb = new StringBuilder(512);
        GetWindowText(hWnd, sb, sb.Capacity);
        return sb.ToString();
    }

    public static void ClickAt(int x, int y, bool isRight, bool isDouble) {
        SetCursorPos(x, y);
        System.Threading.Thread.Sleep(18);
        uint down = isRight ? MOUSEEVENTF_RIGHTDOWN : MOUSEEVENTF_LEFTDOWN;
        uint up   = isRight ? MOUSEEVENTF_RIGHTUP   : MOUSEEVENTF_LEFTUP;
        mouse_event(down, 0, 0, 0, UIntPtr.Zero);
        System.Threading.Thread.Sleep(15);
        mouse_event(up, 0, 0, 0, UIntPtr.Zero);
        if (isDouble && !isRight) {
            System.Threading.Thread.Sleep(45);
            mouse_event(down, 0, 0, 0, UIntPtr.Zero);
            System.Threading.Thread.Sleep(15);
            mouse_event(up, 0, 0, 0, UIntPtr.Zero);
        }
    }
}
"@

[HandyWin32]::SetProcessDPIAware() | Out-Null

$interactiveTypes = @{
    "Button"      = $true
    "Edit"        = $true
    "ComboBox"    = $true
    "MenuItem"    = $true
    "TabItem"     = $true
    "ListItem"    = $true
    "Hyperlink"   = $true
    "CheckBox"    = $true
    "RadioButton" = $true
    "Document"    = $true
    "TreeItem"    = $true
    "SplitButton" = $true
    "Slider"      = $true
    "DataItem"    = $true
}

[Console]::Out.WriteLine("UIA_READY")
[Console]::Out.Flush()

while ($true) {
    $line = [Console]::In.ReadLine()
    if ($null -eq $line) { break }
    $line = $line.Trim()
    if (-not $line) { continue }

    try {
        $req = $line | ConvertFrom-Json
        $cmd = [string]$req.cmd

        if ($cmd -eq "fg") {
            $hwnd = [HandyWin32]::GetForegroundWindow()
            $title = [HandyWin32]::GetFgTitle($hwnd)
            $out = @{ ok = $true; hwnd = $hwnd.ToString(); title = $title } | ConvertTo-Json -Compress
            [Console]::Out.WriteLine($out)
            [Console]::Out.Flush()
        }
        elseif ($cmd -eq "click") {
            $x = [int]$req.x
            $y = [int]$req.y
            $isRight = [bool]$req.right
            $isDouble = [bool]$req.double
            [HandyWin32]::ClickAt($x, $y, $isRight, $isDouble)
            $out = @{ ok = $true } | ConvertTo-Json -Compress
            [Console]::Out.WriteLine($out)
            [Console]::Out.Flush()
        }
        elseif ($cmd -eq "keys") {
            $keys = [string]$req.keys
            [System.Windows.Forms.SendKeys]::SendWait($keys)
            $out = @{ ok = $true } | ConvertTo-Json -Compress
            [Console]::Out.WriteLine($out)
            [Console]::Out.Flush()
        }
        elseif ($cmd -eq "scan") {
            $maxItems = if ($req.max) { [int]$req.max } else { 90 }
            $hwnd = [HandyWin32]::GetForegroundWindow()
            $title = [HandyWin32]::GetFgTitle($hwnd)
            if ($hwnd -eq [IntPtr]::Zero) {
                $out = @{ ok = $false; hwnd = "0"; title = ""; elements = @(); error = "No foreground window" } | ConvertTo-Json -Compress
                [Console]::Out.WriteLine($out)
                [Console]::Out.Flush()
                continue
            }

            $root = [System.Windows.Automation.AutomationElement]::FromHandle($hwnd)
            $rootRect = $root.Current.BoundingRectangle
            $winRect = @{
                x = if ([double]::IsInfinity($rootRect.X)) { 0 } else { [int]$rootRect.X }
                y = if ([double]::IsInfinity($rootRect.Y)) { 0 } else { [int]$rootRect.Y }
                w = if ([double]::IsInfinity($rootRect.Width)) { 0 } else { [int]$rootRect.Width }
                h = if ([double]::IsInfinity($rootRect.Height)) { 0 } else { [int]$rootRect.Height }
            }
            $cond = New-Object System.Windows.Automation.PropertyCondition(
                [System.Windows.Automation.AutomationElement]::IsControlElementProperty, $true
            )
            $nodes = $root.FindAll([System.Windows.Automation.TreeScope]::Descendants, $cond)

            $items = New-Object System.Collections.ArrayList
            $idx = 1
            foreach ($el in $nodes) {
                if ($items.Count -ge $maxItems) { break }
                try {
                    if ($el.Current.IsOffscreen) { continue }
                    $rect = $el.Current.BoundingRectangle
                    if ($rect.IsEmpty -or $rect.Width -lt 4 -or $rect.Height -lt 4) { continue }
                    if ([double]::IsInfinity($rect.X) -or [double]::IsInfinity($rect.Y)) { continue }

                    $ctype = $el.Current.ControlType.ProgrammaticName.Replace("ControlType.", "")
                    $name = ([string]$el.Current.Name).Trim()
                    if ($name.Length -gt 72) { $name = $name.Substring(0, 72) }

                    $isInter = $interactiveTypes.ContainsKey($ctype)
                    if (-not $isInter -and (-not $name)) { continue }
                    if (-not $isInter -and $ctype -ne "Text") { continue }
                    if ($ctype -eq "Document" -and (-not $name)) { $name = "Document" }
                    if (-not $name -and $ctype -ne "Edit") { continue }

                    $cx = [int][math]::Round($rect.X + ($rect.Width / 2.0))
                    $cy = [int][math]::Round($rect.Y + ($rect.Height / 2.0))
                    [void]$items.Add([pscustomobject]@{
                        id = "e$idx"
                        type = $ctype
                        name = $name
                        cx = $cx
                        cy = $cy
                        x = [int]$rect.X
                        y = [int]$rect.Y
                        w = [int]$rect.Width
                        h = [int]$rect.Height
                    })
                    $idx++
                } catch {}
            }

            $out = @{
                ok = $true
                hwnd = $hwnd.ToString()
                title = $title
                windowRect = $winRect
                elements = $items
            } | ConvertTo-Json -Depth 4 -Compress
            [Console]::Out.WriteLine($out)
            [Console]::Out.Flush()
        }
        elseif ($cmd -eq "som") {
            $inPath = [string]$req.inPath
            $outPath = [string]$req.outPath
            $boxes = $req.boxes
            $img = [System.Drawing.Image]::FromFile($inPath)
            $bmp = New-Object System.Drawing.Bitmap($img.Width, $img.Height)
            $g = [System.Drawing.Graphics]::FromImage($bmp)
            $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
            $g.DrawImage($img, 0, 0, $img.Width, $img.Height)
            $img.Dispose()

            $pen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(220, 56, 189, 248), 1.6)
            $bgBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(235, 10, 15, 28))
            $txtBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 125, 211, 252))
            $font = New-Object System.Drawing.Font("Consolas", 9, [System.Drawing.FontStyle]::Bold)

            foreach ($b in $boxes) {
                $bx = [int]$b.x
                $by = [int]$b.y
                $bw = [int]$b.w
                $bh = [int]$b.h
                $lbl = [string]$b.id
                if ($bw -gt 2 -and $bh -gt 2) {
                    $g.DrawRectangle($pen, $bx, $by, $bw, $bh)
                }
                $sz = $g.MeasureString($lbl, $font)
                $lx = [math]::Max(0, [math]::Min($bmp.Width - [int]$sz.Width - 4, $bx))
                $ly = [math]::Max(0, $by - [int]$sz.Height - 1)
                $g.FillRectangle($bgBrush, $lx, $ly, [int]$sz.Width + 4, [int]$sz.Height + 1)
                $g.DrawString($lbl, $font, $txtBrush, $lx + 2, $ly)
            }

            $pen.Dispose(); $bgBrush.Dispose(); $txtBrush.Dispose(); $font.Dispose(); $g.Dispose()
            $jpegCodec = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq "image/jpeg" } | Select-Object -First 1
            $ep = New-Object System.Drawing.Imaging.EncoderParameters(1)
            $ep.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter([System.Drawing.Imaging.Encoder]::Quality, [long]76)
            $bmp.Save($outPath, $jpegCodec, $ep)
            $bmp.Dispose()

            $out = @{ ok = $true } | ConvertTo-Json -Compress
            [Console]::Out.WriteLine($out)
            [Console]::Out.Flush()
        }
        else {
            $out = @{ ok = $false; error = "Unknown cmd: $cmd" } | ConvertTo-Json -Compress
            [Console]::Out.WriteLine($out)
            [Console]::Out.Flush()
        }
    } catch {
        $errOut = @{ ok = $false; error = $_.Exception.Message } | ConvertTo-Json -Compress
        [Console]::Out.WriteLine($errOut)
        [Console]::Out.Flush()
    }
}
`.trim();
  }

  async ensureReady(): Promise<void> {
    if (this.readyPromise && this.proc && !this.proc.killed) {
      return this.readyPromise;
    }
    this.stop();

    this.readyPromise = new Promise<void>((resolve, reject) => {
      const proc = spawn(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-STA', '-Command', this.buildScript()],
        { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] }
      );
      this.proc = proc;

      let settled = false;
      const bootTimer = setTimeout(() => {
        if (!settled) {
          settled = true;
          reject(new Error('UIA worker timed out starting up'));
        }
      }, 10000);

      const rl = readline.createInterface({ input: proc.stdout, crlfDelay: Infinity });
      rl.on('line', (raw) => {
        const line = raw.trim();
        if (!line) return;
        if (line === 'UIA_READY') {
          if (!settled) {
            settled = true;
            clearTimeout(bootTimer);
            resolve();
          }
          return;
        }
        if (line.startsWith('{')) {
          const pending = this.queue.shift();
          if (pending) {
            clearTimeout(pending.timer);
            try {
              pending.resolve(JSON.parse(line) as Record<string, unknown>);
            } catch (err) {
              pending.reject(err as Error);
            }
          }
        }
      });

      proc.on('exit', () => {
        if (!settled) {
          settled = true;
          clearTimeout(bootTimer);
          reject(new Error('UIA worker exited before ready'));
        }
        this.readyPromise = null;
        this.proc = null;
        while (this.queue.length) {
          const p = this.queue.shift()!;
          clearTimeout(p.timer);
          p.reject(new Error('UIA worker exited'));
        }
      });
    });

    return this.readyPromise;
  }

  private async send(payload: Record<string, unknown>, timeoutMs = 8000): Promise<Record<string, unknown>> {
    await this.ensureReady();
    if (!this.proc?.stdin.writable) {
      throw new Error('UIA worker stdin not writable');
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        const idx = this.queue.findIndex((q) => q.timer === timer);
        if (idx >= 0) this.queue.splice(idx, 1);
        reject(new Error(`UIA command "${String(payload.cmd)}" timed out`));
      }, timeoutMs);
      this.queue.push({ resolve, reject, timer });
      this.proc!.stdin.write(JSON.stringify(payload) + '\n');
    });
  }

  async getForegroundWindow(): Promise<ForegroundWindowInfo> {
    const res = await this.send({ cmd: 'fg' }, 3000);
    return {
      ok: Boolean(res.ok),
      hwnd: String(res.hwnd || '0'),
      title: String(res.title || ''),
    };
  }

  async scanForegroundUIA(max = 85): Promise<UiaScanResult> {
    const res = await this.send({ cmd: 'scan', max }, 9000);
    const hwnd = String(res.hwnd || '0');
    const title = String(res.title || '');
    const rawEls = Array.isArray(res.elements)
      ? (res.elements as Array<Record<string, unknown>>)
      : res.elements && typeof res.elements === 'object'
        ? [res.elements as Record<string, unknown>]
        : [];

    this.elementCache.clear();
    const elements: UiaElementInfo[] = rawEls.map((e) => {
      const info: UiaElementInfo = {
        id: String(e.id || ''),
        type: String(e.type || ''),
        name: String(e.name || ''),
        cx: Number(e.cx || 0),
        cy: Number(e.cy || 0),
        x: Number(e.x || 0),
        y: Number(e.y || 0),
        w: Number(e.w || 0),
        h: Number(e.h || 0),
        hwnd,
      };
      this.elementCache.set(info.id, info);
      return info;
    });

    const rawRect = res.windowRect as Record<string, unknown> | undefined;
    const windowRect =
      rawRect && Number(rawRect.w) > 0
        ? {
            x: Number(rawRect.x || 0),
            y: Number(rawRect.y || 0),
            w: Number(rawRect.w || 0),
            h: Number(rawRect.h || 0),
          }
        : undefined;

    return {
      ok: Boolean(res.ok),
      hwnd,
      title,
      windowRect,
      elements,
      error: res.error ? String(res.error) : undefined,
    };
  }

  getCachedElement(id: string): UiaElementInfo | undefined {
    return this.elementCache.get(id);
  }

  getCachedElements(): UiaElementInfo[] {
    return Array.from(this.elementCache.values());
  }

  /**
   * Set-of-Mark (SoM): Stamps crisp numbered ID tags (e1, e2, ...) onto a captured JPEG
   * for all cached UIA elements visible on the target display (~35ms via GDI+).
   */
  async annotateJpegWithSetOfMark(
    base64Jpeg: string,
    displayBounds: { x: number; y: number; width: number; height: number },
    imgWidth: number,
    imgHeight: number
  ): Promise<string> {
    const els = this.getCachedElements();
    if (!els.length || imgWidth <= 0 || imgHeight <= 0) return base64Jpeg;

    const sx = imgWidth / Math.max(1, displayBounds.width);
    const sy = imgHeight / Math.max(1, displayBounds.height);
    const boxes: Array<{ id: string; x: number; y: number; w: number; h: number }> = [];

    for (const e of els) {
      if (boxes.length >= 45) break;
      const rx = Math.round((e.x - displayBounds.x) * sx);
      const ry = Math.round((e.y - displayBounds.y) * sy);
      const rw = Math.round(e.w * sx);
      const rh = Math.round(e.h * sy);
      if (rx + rw < 0 || ry + rh < 0 || rx > imgWidth || ry > imgHeight) continue;
      boxes.push({
        id: e.id,
        x: Math.max(0, rx),
        y: Math.max(0, ry),
        w: Math.min(imgWidth - Math.max(0, rx), Math.max(6, rw)),
        h: Math.min(imgHeight - Math.max(0, ry), Math.max(6, rh)),
      });
    }
    if (!boxes.length) return base64Jpeg;

    const stamp = `${process.pid}-${Date.now()}`;
    const inPath = path.join(os.tmpdir(), `handy-som-in-${stamp}.jpg`);
    const outPath = path.join(os.tmpdir(), `handy-som-out-${stamp}.jpg`);
    try {
      fs.writeFileSync(inPath, Buffer.from(base64Jpeg, 'base64'));
      const res = await this.send({ cmd: 'som', inPath, outPath, boxes }, 4000);
      if (res.ok && fs.existsSync(outPath)) {
        return fs.readFileSync(outPath).toString('base64');
      }
    } catch {
      // fall back to unannotated JPEG
    } finally {
      try { fs.unlinkSync(inPath); } catch { /* ignore */ }
      try { fs.unlinkSync(outPath); } catch { /* ignore */ }
    }
    return base64Jpeg;
  }

  async findAndClickByText(
    query: string,
    opts?: { right?: boolean; double?: boolean }
  ): Promise<{ ok: boolean; matched?: UiaElementInfo; error?: string }> {
    const q = String(query || '').trim().toLowerCase();
    if (!q) return { ok: false, error: 'Empty click_text query' };

    const scan = await this.scanForegroundUIA(100);
    if (!scan.ok) return { ok: false, error: scan.error || 'UIA scan failed' };

    // Prefer exact match first, then substring match
    const exact = scan.elements.find((e) => e.name.toLowerCase() === q);
    const partial = exact || scan.elements.find((e) => e.name.toLowerCase().includes(q));
    if (!partial) {
      return { ok: false, error: `No visible UIA control matching "${query}" in "${scan.title}".` };
    }
    await this.clickAt(partial.cx, partial.cy, opts);
    return { ok: true, matched: partial };
  }

  async clickAt(x: number, y: number, opts?: { right?: boolean; double?: boolean }): Promise<boolean> {
    const res = await this.send({
      cmd: 'click',
      x: Math.round(x),
      y: Math.round(y),
      right: Boolean(opts?.right),
      double: Boolean(opts?.double),
    });
    return Boolean(res.ok);
  }

  async sendKeys(sendKeysExpr: string): Promise<boolean> {
    const res = await this.send({ cmd: 'keys', keys: sendKeysExpr });
    return Boolean(res.ok);
  }

  stop(): void {
    this.readyPromise = null;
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

export const uiaWorker = new UiaWin32Worker();

/**
 * Converts human-readable hotkey strings like "Ctrl+L", "Enter", "Alt+F4", "Ctrl+Shift+T"
 * into .NET SendKeys expressions.
 */
export function hotkeyToSendKeys(hotkey: string): string {
  const raw = String(hotkey || '').trim();
  if (!raw) return '';

  const parts = raw.split('+').map((p) => p.trim()).filter(Boolean);
  let prefix = '';
  let mainKey = parts[parts.length - 1] || '';

  for (let i = 0; i < parts.length - 1; i++) {
    const mod = parts[i].toLowerCase();
    if (mod === 'ctrl' || mod === 'control') prefix += '^';
    else if (mod === 'alt') prefix += '%';
    else if (mod === 'shift') prefix += '+';
  }

  const specialMap: Record<string, string> = {
    enter: '{ENTER}',
    return: '{ENTER}',
    tab: '{TAB}',
    esc: '{ESC}',
    escape: '{ESC}',
    backspace: '{BACKSPACE}',
    bs: '{BACKSPACE}',
    delete: '{DELETE}',
    del: '{DELETE}',
    up: '{UP}',
    down: '{DOWN}',
    left: '{LEFT}',
    right: '{RIGHT}',
    home: '{HOME}',
    end: '{END}',
    pgup: '{PGUP}',
    pgdn: '{PGDN}',
    space: ' ',
    f1: '{F1}',
    f2: '{F2}',
    f3: '{F3}',
    f4: '{F4}',
    f5: '{F5}',
    f6: '{F6}',
    f7: '{F7}',
    f8: '{F8}',
    f9: '{F9}',
    f10: '{F10}',
    f11: '{F11}',
    f12: '{F12}',
  };

  const lower = mainKey.toLowerCase();
  const mapped = specialMap[lower] || (mainKey.length === 1 ? mainKey.toLowerCase() : `{${mainKey.toUpperCase()}}`);
  return `${prefix}${mapped}`;
}

/**
 * Escapes literal text for SendKeys (used only for tiny <=4 char inputs; longer text uses Clipboard Paste!).
 */
export function escapeForSendKeys(text: string): string {
  return String(text || '').replace(/([+^%~(){}])/g, '{$1}');
}

/**
 * Ultra-fast Clipboard Paste (writes text to Win32 clipboard + Ctrl+V).
 * Much faster and more reliable than simulated keystrokes for URLs, sentences, or code.
 */
export async function pasteTextViaClipboard(text: string, pressEnter = false): Promise<void> {
  clipboard.writeText(text);
  await new Promise((r) => setTimeout(r, 30));
  await uiaWorker.sendKeys('^v');
  if (pressEnter) {
    await new Promise((r) => setTimeout(r, 35));
    await uiaWorker.sendKeys('{ENTER}');
  }
}

/**
 * Local 100ms frame-diff stability poller: waits until the screen changes (or settles)
 * and two consecutive 32x18 frames match so the agent never screenshots mid-animation.
 */
export async function waitUntilScreenStable(maxWaitMs = 1100): Promise<void> {
  const start = Date.now();
  let prevSig: Uint8Array | null = null;
  let stableStreak = 0;

  while (Date.now() - start < maxWaitMs) {
    await new Promise((r) => setTimeout(r, 110));
    try {
      const primary = screen.getPrimaryDisplay();
      const sources = await desktopCapturer.getSources({
        types: ['screen'],
        thumbnailSize: { width: 32, height: 18 },
      });
      const chosen = sources.find((s) => s.display_id === String(primary.id)) || sources[0];
      if (!chosen) return;
      const buf = chosen.thumbnail.toBitmap();
      const sig = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);

      if (prevSig && prevSig.length === sig.length) {
        let diff = 0;
        let samples = 0;
        for (let i = 0; i < sig.length; i += 4) {
          diff += Math.abs(sig[i] - prevSig[i]);
          samples++;
        }
        const mean = diff / Math.max(1, samples);
        if (mean < 1.8) {
          stableStreak++;
          if (stableStreak >= 2) return;
        } else {
          stableStreak = 0;
        }
      }
      prevSig = new Uint8Array(sig);
    } catch {
      return;
    }
  }
}

export function shutdownUiaWorker(): void {
  uiaWorker.stop();
}
