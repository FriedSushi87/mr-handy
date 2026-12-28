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
 * Persistent PowerShell + .NET UIAutomation + Win32 + Core Audio worker.
 * - Per-Monitor V2 DPI awareness for exact coordinates on mixed-DPI displays
 * - Request-ID correlation so timeouts never corrupt ordering
 * - Bounded BFS TreeWalker + CacheRequest for <100ms Chromium/Electron UIA scans
 * - Hosts instant (<15ms) virtual keys, Win/Alt combos, foreground title, exact volume %, and brightness
 */
class UiaWin32Worker {
  private proc: ChildProcessWithoutNullStreams | null = null;
  private readyPromise: Promise<void> | null = null;
  private pending = new Map<number, PendingCmd>();
  private nextReqId = 1;
  private elementCache = new Map<string, UiaElementInfo>();
  private lastScanCache: { hwnd: string; ts: number; result: UiaScanResult } | null = null;
  private prewarmInFlight = false;
  private somCounter = 0;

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

[Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioEndpointVolume {
    int RegisterControlChangeNotify(IntPtr pNotify);
    int UnregisterControlChangeNotify(IntPtr pNotify);
    int GetChannelCount(out int pnChannelCount);
    int SetMasterVolumeLevel(float fLevelDB, Guid pguidEventContext);
    int SetMasterVolumeLevelScalar(float fLevel, Guid pguidEventContext);
    int GetMasterVolumeLevel(out float pfLevelDB);
    int GetMasterVolumeLevelScalar(out float pfLevel);
    int SetChannelVolumeLevel(uint nChannel, float fLevelDB, Guid pguidEventContext);
    int SetChannelVolumeLevelScalar(uint nChannel, float fLevel, Guid pguidEventContext);
    int GetChannelVolumeLevel(uint nChannel, out float pfLevelDB);
    int GetChannelVolumeLevelScalar(uint nChannel, out float pfLevel);
    int SetMute([MarshalAs(UnmanagedType.Bool)] bool bMute, Guid pguidEventContext);
    int GetMute(out bool pbMute);
}

[Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDevice {
    int Activate(ref Guid iid, int dwClsCtx, IntPtr pActivationParams, [MarshalAs(UnmanagedType.IUnknown)] out object ppInterface);
}

[Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDeviceEnumerator {
    int EnumAudioEndpoints(int dataFlow, int dwStateMask, out IntPtr ppDevices);
    int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice ppEndpoint);
}

[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
class MMDeviceEnumeratorComObject { }

[Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioSessionManager2 {
    int GetAudioSessionControl(IntPtr AudioSessionGuid, uint StreamFlags, out IntPtr SessionControl);
    int GetSimpleAudioVolume(IntPtr AudioSessionGuid, uint StreamFlags, out IntPtr AudioVolume);
    int GetSessionEnumerator(out IAudioSessionEnumerator SessionEnum);
}

[Guid("E2F5BB11-0570-40CA-ACDD-3AA01277DEE8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioSessionEnumerator {
    int GetCount(out int SessionCount);
    int GetSession(int SessionCount, out IAudioSessionControl Session);
}

[Guid("F4B1A599-7266-4319-A8CA-E70ACB11E8CD"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioSessionControl {
    int GetState(out int pRetVal);
    int GetDisplayName([MarshalAs(UnmanagedType.LPWStr)] out string pRetVal);
    int SetDisplayName([MarshalAs(UnmanagedType.LPWStr)] string Value, ref Guid EventContext);
    int GetIconPath([MarshalAs(UnmanagedType.LPWStr)] out string pRetVal);
    int SetIconPath([MarshalAs(UnmanagedType.LPWStr)] string Value, ref Guid EventContext);
    int GetGroupingParam(out Guid pRetVal);
    int SetGroupingParam(ref Guid Override, ref Guid EventContext);
    int RegisterAudioSessionNotification(IntPtr NewNotifications);
    int UnregisterAudioSessionNotification(IntPtr NewNotifications);
}

[Guid("bfb7ff88-7239-4fc9-8fa2-07c950be9c6d"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioSessionControl2 {
    int GetState(out int pRetVal);
    int GetDisplayName([MarshalAs(UnmanagedType.LPWStr)] out string pRetVal);
    int SetDisplayName([MarshalAs(UnmanagedType.LPWStr)] string Value, ref Guid EventContext);
    int GetIconPath([MarshalAs(UnmanagedType.LPWStr)] out string pRetVal);
    int SetIconPath([MarshalAs(UnmanagedType.LPWStr)] string Value, ref Guid EventContext);
    int GetGroupingParam(out Guid pRetVal);
    int SetGroupingParam(ref Guid Override, ref Guid EventContext);
    int RegisterAudioSessionNotification(IntPtr NewNotifications);
    int UnregisterAudioSessionNotification(IntPtr NewNotifications);
    int GetSessionIdentifier([MarshalAs(UnmanagedType.LPWStr)] out string pRetVal);
    int GetSessionInstanceIdentifier([MarshalAs(UnmanagedType.LPWStr)] out string pRetVal);
    int GetProcessId(out uint pRetVal);
    int IsSystemSoundsSession();
    int SetDuckingPreference(bool optOut);
}

[Guid("87CE5498-68D6-44E5-9215-6DA47EF883D8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface ISimpleAudioVolume {
    int SetMasterVolume(float fLevel, ref Guid EventContext);
    int GetMasterVolume(out float pfLevel);
    int SetMute([MarshalAs(UnmanagedType.Bool)] bool bMute, ref Guid EventContext);
    int GetMute([MarshalAs(UnmanagedType.Bool)] out bool pbMute);
}

public static class HandyWin32 {
    [DllImport("user32.dll")]
    public static extern bool SetProcessDpiAwarenessContext(IntPtr value);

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

    [DllImport("user32.dll")]
    public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);

    [DllImport("user32.dll")]
    public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);

    [DllImport("user32.dll")]
    public static extern bool SetForegroundWindow(IntPtr hWnd);

    [DllImport("gdi32.dll")]
    public static extern IntPtr CreateRoundRectRgn(int x1, int y1, int x2, int y2, int cx, int cy);

    [DllImport("user32.dll")]
    public static extern int SetWindowRgn(IntPtr hWnd, IntPtr hRgn, bool bRedraw);

    [DllImport("dwmapi.dll")]
    public static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int attrValue, int attrSize);

    public static bool ApplyRoundedRegion(IntPtr hWnd, int inset, int width, int height, int radius) {
        if (hWnd == IntPtr.Zero) return false;
        try {
            if (radius <= 0) {
                SetWindowRgn(hWnd, IntPtr.Zero, true);
                return true;
            }
            int x1 = Math.Max(0, inset);
            int y1 = Math.Max(0, inset);
            int x2 = Math.Max(x1 + 2, width - inset + 1);
            int y2 = Math.Max(y1 + 2, height - inset + 1);
            IntPtr rgn = CreateRoundRectRgn(x1, y1, x2, y2, radius * 2, radius * 2);
            if (rgn != IntPtr.Zero) {
                SetWindowRgn(hWnd, rgn, true);
                return true;
            }
        } catch {}
        return false;
    }

    public static bool SetMasterMuteState(bool mute) {
        IMMDeviceEnumerator enumerator = (IMMDeviceEnumerator)(new MMDeviceEnumeratorComObject());
        IMMDevice dev;
        enumerator.GetDefaultAudioEndpoint(0, 1, out dev);
        Guid iid = typeof(IAudioEndpointVolume).GUID;
        object obj;
        dev.Activate(ref iid, 23, IntPtr.Zero, out obj);
        IAudioEndpointVolume vol = (IAudioEndpointVolume)obj;
        vol.SetMute(mute, Guid.Empty);
        bool actual = mute;
        vol.GetMute(out actual);
        Marshal.ReleaseComObject(vol);
        Marshal.ReleaseComObject(dev);
        Marshal.ReleaseComObject(enumerator);
        return actual;
    }

    public static string ControlAppAudio(string query, int muteState, int volPct) {
        string q = (query ?? "").Trim().ToLowerInvariant();
        if (q.EndsWith(".exe")) q = q.Substring(0, q.Length - 4);
        var matched = new System.Collections.Generic.List<string>();
        var seen = new System.Collections.Generic.List<string>();
        IMMDeviceEnumerator enumerator = (IMMDeviceEnumerator)(new MMDeviceEnumeratorComObject());
        IMMDevice dev = null;
        IAudioSessionManager2 mgr = null;
        IAudioSessionEnumerator sessEnum = null;
        try {
            enumerator.GetDefaultAudioEndpoint(0, 1, out dev);
            Guid iid = typeof(IAudioSessionManager2).GUID;
            object obj;
            dev.Activate(ref iid, 23, IntPtr.Zero, out obj);
            mgr = (IAudioSessionManager2)obj;
            mgr.GetSessionEnumerator(out sessEnum);
            int count = 0;
            sessEnum.GetCount(out count);
            for (int i = 0; i < count; i++) {
                IAudioSessionControl ctl = null;
                try {
                    sessEnum.GetSession(i, out ctl);
                    IAudioSessionControl2 ctl2 = ctl as IAudioSessionControl2;
                    ISimpleAudioVolume sv = ctl as ISimpleAudioVolume;
                    if (ctl2 == null || sv == null) continue;
                    uint pid = 0;
                    ctl2.GetProcessId(out pid);
                    string procName = "";
                    if (pid > 0) {
                        try { procName = System.Diagnostics.Process.GetProcessById((int)pid).ProcessName; } catch {}
                    }
                    string disp = "";
                    try { ctl2.GetDisplayName(out disp); } catch {}
                    string label = !string.IsNullOrEmpty(procName) ? procName : disp;
                    float curVol = 1f;
                    bool curMute = false;
                    try { sv.GetMasterVolume(out curVol); sv.GetMute(out curMute); } catch {}
                    if (!string.IsNullOrEmpty(label)) {
                        seen.Add(label + ":" + Math.Round(curVol * 100) + "%:" + (curMute ? "muted" : "on"));
                    }
                    bool isMatch = !string.IsNullOrEmpty(q) && (
                        (!string.IsNullOrEmpty(procName) && procName.ToLowerInvariant().Contains(q)) ||
                        (!string.IsNullOrEmpty(disp) && disp.ToLowerInvariant().Contains(q))
                    );
                    if (isMatch) {
                        Guid ctx = Guid.Empty;
                        if (muteState == 1) sv.SetMute(true, ref ctx);
                        else if (muteState == 0) sv.SetMute(false, ref ctx);
                        if (volPct >= 0) {
                            float scalar = Math.Max(0f, Math.Min(1f, volPct / 100f));
                            sv.SetMasterVolume(scalar, ref ctx);
                            if (volPct > 0 && muteState == -1) sv.SetMute(false, ref ctx);
                        }
                        if (!matched.Contains(label)) matched.Add(label);
                    }
                } catch {} finally {
                    if (ctl != null) try { Marshal.ReleaseComObject(ctl); } catch {}
                }
            }
        } finally {
            if (sessEnum != null) try { Marshal.ReleaseComObject(sessEnum); } catch {}
            if (mgr != null) try { Marshal.ReleaseComObject(mgr); } catch {}
            if (dev != null) try { Marshal.ReleaseComObject(dev); } catch {}
            if (enumerator != null) try { Marshal.ReleaseComObject(enumerator); } catch {}
        }
        return string.Join(",", matched) + "|" + string.Join(";", seen);
    }

    public const uint MOUSEEVENTF_LEFTDOWN  = 0x0002;
    public const uint MOUSEEVENTF_LEFTUP    = 0x0004;
    public const uint MOUSEEVENTF_RIGHTDOWN = 0x0008;
    public const uint MOUSEEVENTF_RIGHTUP   = 0x0010;

    public static void EnablePerMonitorDpi() {
        try {
            if (!SetProcessDpiAwarenessContext(new IntPtr(-4))) {
                SetProcessDPIAware();
            }
        } catch {
            try { SetProcessDPIAware(); } catch {}
        }
    }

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

    public static void TapKey(byte vk, int times) {
        for (int i = 0; i < times; i++) {
            keybd_event(vk, 0, 0, UIntPtr.Zero);
            keybd_event(vk, 0, 2, UIntPtr.Zero);
            if (times > 1) System.Threading.Thread.Sleep(20);
        }
    }

    public static void ModifierCombo(byte modVk, byte vk) {
        keybd_event(modVk, 0, 0, UIntPtr.Zero);
        keybd_event(vk, 0, 0, UIntPtr.Zero);
        System.Threading.Thread.Sleep(25);
        keybd_event(vk, 0, 2, UIntPtr.Zero);
        keybd_event(modVk, 0, 2, UIntPtr.Zero);
    }

    public static int SetMasterVolumePct(int pct) {
        float scalar = Math.Max(0f, Math.Min(1f, pct / 100f));
        IMMDeviceEnumerator enumerator = (IMMDeviceEnumerator)(new MMDeviceEnumeratorComObject());
        IMMDevice dev;
        enumerator.GetDefaultAudioEndpoint(0, 1, out dev);
        Guid iid = typeof(IAudioEndpointVolume).GUID;
        object obj;
        dev.Activate(ref iid, 23, IntPtr.Zero, out obj);
        IAudioEndpointVolume vol = (IAudioEndpointVolume)obj;
        vol.SetMute(false, Guid.Empty);
        vol.SetMasterVolumeLevelScalar(scalar, Guid.Empty);
        float actual = scalar;
        vol.GetMasterVolumeLevelScalar(out actual);
        Marshal.ReleaseComObject(vol);
        Marshal.ReleaseComObject(dev);
        Marshal.ReleaseComObject(enumerator);
        return (int)Math.Round(actual * 100f);
    }
}
"@

[HandyWin32]::EnablePerMonitorDpi()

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

$cacheReq = New-Object System.Windows.Automation.CacheRequest
$cacheReq.Add([System.Windows.Automation.AutomationElement]::NameProperty)
$cacheReq.Add([System.Windows.Automation.AutomationElement]::ControlTypeProperty)
$cacheReq.Add([System.Windows.Automation.AutomationElement]::BoundingRectangleProperty)
$cacheReq.Add([System.Windows.Automation.AutomationElement]::IsOffscreenProperty)
$cacheReq.TreeScope = [System.Windows.Automation.TreeScope]::Element

[Console]::Out.WriteLine("UIA_READY")
[Console]::Out.Flush()

while ($true) {
    $line = [Console]::In.ReadLine()
    if ($null -eq $line) { break }
    $line = $line.Trim()
    if (-not $line) { continue }

    $reqId = 0
    try {
        $req = $line | ConvertFrom-Json
        $reqId = if ($req.reqId) { [int]$req.reqId } else { 0 }
        $cmd = [string]$req.cmd

        if ($cmd -eq "fg") {
            $hwnd = [HandyWin32]::GetForegroundWindow()
            $title = [HandyWin32]::GetFgTitle($hwnd)
            $out = @{ reqId = $reqId; ok = $true; hwnd = $hwnd.ToString(); title = $title } | ConvertTo-Json -Compress
            [Console]::Out.WriteLine($out)
            [Console]::Out.Flush()
        }
        elseif ($cmd -eq "click") {
            [HandyWin32]::ClickAt([int]$req.x, [int]$req.y, [bool]$req.right, [bool]$req.double)
            $out = @{ reqId = $reqId; ok = $true } | ConvertTo-Json -Compress
            [Console]::Out.WriteLine($out)
            [Console]::Out.Flush()
        }
        elseif ($cmd -eq "keys") {
            [System.Windows.Forms.SendKeys]::SendWait([string]$req.keys)
            $out = @{ reqId = $reqId; ok = $true } | ConvertTo-Json -Compress
            [Console]::Out.WriteLine($out)
            [Console]::Out.Flush()
        }
        elseif ($cmd -eq "vk") {
            $vk = [byte]([int]$req.vk)
            $times = [math]::Max(1, [math]::Min(10, [int]$req.repeat))
            [HandyWin32]::TapKey($vk, $times)
            $out = @{ reqId = $reqId; ok = $true } | ConvertTo-Json -Compress
            [Console]::Out.WriteLine($out)
            [Console]::Out.Flush()
        }
        elseif ($cmd -eq "mod_combo") {
            [HandyWin32]::ModifierCombo([byte]([int]$req.modVk), [byte]([int]$req.vk))
            $out = @{ reqId = $reqId; ok = $true } | ConvertTo-Json -Compress
            [Console]::Out.WriteLine($out)
            [Console]::Out.Flush()
        }
        elseif ($cmd -eq "set_volume_pct") {
            $actual = [HandyWin32]::SetMasterVolumePct([int]$req.pct)
            $out = @{ reqId = $reqId; ok = $true; pct = $actual } | ConvertTo-Json -Compress
            [Console]::Out.WriteLine($out)
            [Console]::Out.Flush()
        }
        elseif ($cmd -eq "set_master_mute") {
            $actual = [HandyWin32]::SetMasterMuteState([bool]$req.mute)
            $out = @{ reqId = $reqId; ok = $true; muted = $actual } | ConvertTo-Json -Compress
            [Console]::Out.WriteLine($out)
            [Console]::Out.Flush()
        }
        elseif ($cmd -eq "app_audio") {
            $appQ = [string]$req.app
            $muteState = if ($null -ne $req.muteState) { [int]$req.muteState } else { -1 }
            $volPct = if ($null -ne $req.volPct) { [int]$req.volPct } else { -1 }
            $raw = [HandyWin32]::ControlAppAudio($appQ, $muteState, $volPct)
            $parts = $raw.Split("|", 2)
            $matched = if ($parts[0]) { $parts[0].Split(",") } else { @() }
            $sessions = if ($parts.Length -gt 1 -and $parts[1]) { $parts[1].Split(";") } else { @() }
            $out = @{ reqId = $reqId; ok = $true; matched = $matched; sessions = $sessions } | ConvertTo-Json -Compress
            [Console]::Out.WriteLine($out)
            [Console]::Out.Flush()
        }
        elseif ($cmd -eq "round_window") {
            $hwnd = [IntPtr]([long]$req.hwnd)
            $inset = if ($null -ne $req.inset) { [int]$req.inset } else { 0 }
            $ok = [HandyWin32]::ApplyRoundedRegion($hwnd, $inset, [int]$req.w, [int]$req.h, [int]$req.r)
            $out = @{ reqId = $reqId; ok = $ok } | ConvertTo-Json -Compress
            [Console]::Out.WriteLine($out)
            [Console]::Out.Flush()
        }
        elseif ($cmd -eq "list_windows") {
            $wins = Get-Process | Where-Object { $_.MainWindowHandle -ne 0 -and $_.MainWindowTitle } | Select-Object -First 25 | ForEach-Object {
                @{ name = $_.ProcessName; title = $_.MainWindowTitle; pid = $_.Id }
            }
            $out = @{ reqId = $reqId; ok = $true; windows = @($wins) } | ConvertTo-Json -Depth 3 -Compress
            [Console]::Out.WriteLine($out)
            [Console]::Out.Flush()
        }
        elseif ($cmd -eq "focus_window") {
            $q = ([string]$req.query).Trim().ToLower()
            $p = Get-Process | Where-Object { $_.MainWindowHandle -ne 0 -and ($_.ProcessName.ToLower().Contains($q) -or $_.MainWindowTitle.ToLower().Contains($q)) } | Select-Object -First 1
            if ($p) {
                [void][HandyWin32]::ShowWindow($p.MainWindowHandle, 9)
                [void][HandyWin32]::SetForegroundWindow($p.MainWindowHandle)
                $out = @{ reqId = $reqId; ok = $true; title = $p.MainWindowTitle; name = $p.ProcessName } | ConvertTo-Json -Compress
            } else {
                $out = @{ reqId = $reqId; ok = $false; error = "No open window matched '$($req.query)'" } | ConvertTo-Json -Compress
            }
            [Console]::Out.WriteLine($out)
            [Console]::Out.Flush()
        }
        elseif ($cmd -eq "close_app") {
            $q = ([string]$req.app).Trim().ToLower().Replace(".exe", "")
            $procs = @(Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.ProcessName.ToLower() -eq $q -or $_.ProcessName.ToLower().Contains($q) -or ($_.MainWindowTitle -and $_.MainWindowTitle.ToLower().Contains($q)) })
            $closed = 0
            $names = @()
            foreach ($p in $procs) {
                try {
                    if ($p.MainWindowHandle -ne 0) { [void]$p.CloseMainWindow() }
                    $closed++
                    if ($names -notcontains $p.ProcessName) { $names += $p.ProcessName }
                } catch {}
            }
            if ($closed -gt 0 -and [bool]$req.force) {
                Start-Sleep -Milliseconds 350
                foreach ($p in $procs) {
                    if (-not $p.HasExited) { try { Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue } catch {} }
                }
            }
            $out = @{ reqId = $reqId; ok = ($closed -gt 0); closed = $closed; names = $names } | ConvertTo-Json -Compress
            [Console]::Out.WriteLine($out)
            [Console]::Out.Flush()
        }
        elseif ($cmd -eq "vitals") {
            $cpu = (Get-CimInstance Win32_Processor | Measure-Object -Property LoadPercentage -Average).Average
            $procs = @(Get-Process | Group-Object ProcessName | ForEach-Object {
                [pscustomobject]@{
                    name = $_.Name
                    mb = [math]::Round(($_.Group | Measure-Object WorkingSet64 -Sum).Sum / 1MB)
                }
            } | Sort-Object mb -Descending | Select-Object -First 6)
            $out = @{ reqId = $reqId; ok = $true; cpu = [int]$cpu; top = $procs } | ConvertTo-Json -Depth 3 -Compress
            [Console]::Out.WriteLine($out)
            [Console]::Out.Flush()
        }
        elseif ($cmd -eq "set_brightness") {
            $lvl = [math]::Max(5, [math]::Min(100, [int]$req.pct))
            $m = Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightnessMethods -ErrorAction Stop | Select-Object -First 1
            if ($null -eq $m) { throw "Display brightness WMI not supported on this monitor" }
            Invoke-CimMethod -InputObject $m -MethodName WmiSetBrightness -Arguments @{ Brightness = [byte]$lvl; Timeout = [uint32]1 } | Out-Null
            $out = @{ reqId = $reqId; ok = $true; pct = $lvl } | ConvertTo-Json -Compress
            [Console]::Out.WriteLine($out)
            [Console]::Out.Flush()
        }
        elseif ($cmd -eq "scan") {
            $maxItems = if ($req.max) { [int]$req.max } else { 85 }
            $hwnd = [HandyWin32]::GetForegroundWindow()
            $title = [HandyWin32]::GetFgTitle($hwnd)
            if ($hwnd -eq [IntPtr]::Zero) {
                $out = @{ reqId = $reqId; ok = $false; hwnd = "0"; title = ""; elements = @(); error = "No foreground window" } | ConvertTo-Json -Compress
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

            # Bounded BFS TreeWalker + CacheRequest (<100ms even on Chrome/VS Code/Discord!)
            $walker = [System.Windows.Automation.TreeWalker]::ControlViewWalker
            $bfs = New-Object System.Collections.Generic.Queue[object]
            $bfs.Enqueue(@($root, 0))
            $items = New-Object System.Collections.ArrayList
            $visited = 0
            $idx = 1

            $scope = $cacheReq.Activate()
            try {
                while ($bfs.Count -gt 0 -and $items.Count -lt $maxItems -and $visited -lt 650) {
                    $pair = $bfs.Dequeue()
                    $node = $pair[0]
                    $depth = [int]$pair[1]
                    $visited++

                    if ($depth -gt 0) {
                        try {
                            $isOff = $node.Cached.IsOffscreen
                            if (-not $isOff) {
                                $rect = $node.Cached.BoundingRectangle
                                if (-not $rect.IsEmpty -and $rect.Width -ge 4 -and $rect.Height -ge 4 -and -not [double]::IsInfinity($rect.X) -and -not [double]::IsInfinity($rect.Y)) {
                                    $ctype = $node.Cached.ControlType.ProgrammaticName.Replace("ControlType.", "")
                                    $name = ([string]$node.Cached.Name).Trim()
                                    if ($name.Length -gt 72) { $name = $name.Substring(0, 72) }
                                    $isInter = $interactiveTypes.ContainsKey($ctype)
                                    if ($ctype -eq "Document" -and (-not $name)) { $name = "Document" }
                                    if (($isInter -and ($name -or $ctype -eq "Edit")) -or ($ctype -eq "Text" -and $name)) {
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
                                    }
                                }
                            }
                        } catch {}
                    }

                    if ($depth -lt 12 -and $items.Count -lt $maxItems) {
                        try {
                            $child = $walker.GetFirstChild($node)
                            $childCap = 0
                            while ($null -ne $child -and $childCap -lt 45 -and ($visited + $bfs.Count) -lt 700) {
                                $bfs.Enqueue(@($child, $depth + 1))
                                $child = $walker.GetNextSibling($child)
                                $childCap++
                            }
                        } catch {}
                    }
                }
            } finally {
                $scope.Dispose()
            }

            $out = @{
                reqId = $reqId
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
            $img = $null; $bmp = $null; $g = $null; $pen = $null; $bgBrush = $null; $txtBrush = $null; $font = $null; $ep = $null
            try {
                $img = [System.Drawing.Image]::FromFile($inPath)
                $bmp = New-Object System.Drawing.Bitmap($img.Width, $img.Height)
                $g = [System.Drawing.Graphics]::FromImage($bmp)
                $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
                $g.DrawImage($img, 0, 0, $img.Width, $img.Height)
                $img.Dispose(); $img = $null

                $pen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(220, 56, 189, 248), 1.6)
                $bgBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(235, 10, 15, 28))
                $txtBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 125, 211, 252))
                $font = New-Object System.Drawing.Font("Consolas", 9, [System.Drawing.FontStyle]::Bold)

                foreach ($b in $boxes) {
                    $bx = [int]$b.x; $by = [int]$b.y; $bw = [int]$b.w; $bh = [int]$b.h; $lbl = [string]$b.id
                    if ($bw -gt 2 -and $bh -gt 2) { $g.DrawRectangle($pen, $bx, $by, $bw, $bh) }
                    $sz = $g.MeasureString($lbl, $font)
                    $lx = [math]::Max(0, [math]::Min($bmp.Width - [int]$sz.Width - 4, $bx))
                    $ly = [math]::Max(0, $by - [int]$sz.Height - 1)
                    $g.FillRectangle($bgBrush, $lx, $ly, [int]$sz.Width + 4, [int]$sz.Height + 1)
                    $g.DrawString($lbl, $font, $txtBrush, $lx + 2, $ly)
                }

                $jpegCodec = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq "image/jpeg" } | Select-Object -First 1
                $ep = New-Object System.Drawing.Imaging.EncoderParameters(1)
                $ep.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter([System.Drawing.Imaging.Encoder]::Quality, [long]76)
                $bmp.Save($outPath, $jpegCodec, $ep)
            } finally {
                if ($ep) { $ep.Dispose() }
                if ($pen) { $pen.Dispose() }
                if ($bgBrush) { $bgBrush.Dispose() }
                if ($txtBrush) { $txtBrush.Dispose() }
                if ($font) { $font.Dispose() }
                if ($g) { $g.Dispose() }
                if ($bmp) { $bmp.Dispose() }
                if ($img) { $img.Dispose() }
            }
            $out = @{ reqId = $reqId; ok = $true } | ConvertTo-Json -Compress
            [Console]::Out.WriteLine($out)
            [Console]::Out.Flush()
        }
        else {
            $out = @{ reqId = $reqId; ok = $false; error = "Unknown cmd: $cmd" } | ConvertTo-Json -Compress
            [Console]::Out.WriteLine($out)
            [Console]::Out.Flush()
        }
    } catch {
        $errOut = @{ reqId = $reqId; ok = $false; error = $_.Exception.Message } | ConvertTo-Json -Compress
        [Console]::Out.WriteLine($errOut)
        [Console]::Out.Flush()
    }
}
`.trim();
  }

  private rejectAllPending(reason: string): void {
    for (const [, p] of this.pending) {
      clearTimeout(p.timer);
      p.reject(new Error(reason));
    }
    this.pending.clear();
  }

  async ensureReady(): Promise<void> {
    if (process.platform !== 'win32') {
      throw new Error('Windows UIA worker is only available on Windows (install agent-desktop on Linux).');
    }
    if (this.readyPromise && this.proc && !this.proc.killed) {
      return this.readyPromise;
    }
    this.stop();

    this.readyPromise = new Promise<void>((resolve, reject) => {
      const spawned = spawn(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-STA', '-Command', this.buildScript()],
        { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] }
      );
      this.proc = spawned;

      // Always drain stderr to prevent Windows pipe buffer deadlocks
      spawned.stderr.resume();

      let settled = false;
      const failBoot = (msg: string) => {
        if (settled) return;
        settled = true;
        clearTimeout(bootTimer);
        if (this.proc === spawned) {
          this.readyPromise = null;
          this.proc = null;
          killTree(spawned);
        }
        reject(new Error(msg));
      };

      const bootTimer = setTimeout(() => {
        failBoot('UIA worker timed out starting up');
      }, 12000);

      spawned.on('error', (err) => {
        if (this.proc !== spawned) return;
        failBoot(`UIA worker spawn error: ${err.message}`);
        this.rejectAllPending('UIA worker error');
      });

      const rl = readline.createInterface({ input: spawned.stdout, crlfDelay: Infinity });
      rl.on('line', (raw) => {
        if (this.proc !== spawned) return;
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
          try {
            const parsed = JSON.parse(line) as Record<string, unknown>;
            const id = Number(parsed.reqId || 0);
            const p = id ? this.pending.get(id) : undefined;
            if (p) {
              clearTimeout(p.timer);
              this.pending.delete(id);
              p.resolve(parsed);
            }
          } catch {
            // ignore malformed JSON
          }
        }
      });

      spawned.on('exit', () => {
        if (this.proc !== spawned) return;
        if (!settled) {
          settled = true;
          clearTimeout(bootTimer);
          reject(new Error('UIA worker exited before ready'));
        }
        this.readyPromise = null;
        this.proc = null;
        this.rejectAllPending('UIA worker exited');
      });
    });

    return this.readyPromise;
  }

  private async send(payload: Record<string, unknown>, timeoutMs = 8000): Promise<Record<string, unknown>> {
    await this.ensureReady();
    if (!this.proc?.stdin.writable) {
      throw new Error('UIA worker stdin not writable');
    }
    const reqId = this.nextReqId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(reqId);
        reject(new Error(`UIA command "${String(payload.cmd)}" timed out`));
      }, timeoutMs);
      this.pending.set(reqId, { resolve, reject, timer });
      try {
        this.proc!.stdin.write(JSON.stringify({ ...payload, reqId }) + '\n');
      } catch (err) {
        clearTimeout(timer);
        this.pending.delete(reqId);
        reject(err as Error);
      }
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

  async tapVirtualKey(vkCode: number, repeat = 1): Promise<boolean> {
    const res = await this.send({ cmd: 'vk', vk: vkCode, repeat }, 3000);
    return Boolean(res.ok);
  }

  async sendModifierCombo(modVk: number, vkCode: number): Promise<boolean> {
    const res = await this.send({ cmd: 'mod_combo', modVk, vk: vkCode }, 3000);
    return Boolean(res.ok);
  }

  async setMasterVolumePercent(pct: number): Promise<{ ok: boolean; pct?: number; error?: string }> {
    const res = await this.send({ cmd: 'set_volume_pct', pct: Math.round(pct) }, 3500);
    return {
      ok: Boolean(res.ok),
      pct: typeof res.pct === 'number' ? res.pct : undefined,
      error: res.error ? String(res.error) : undefined,
    };
  }

  async setBrightnessPercent(pct: number): Promise<{ ok: boolean; pct?: number; error?: string }> {
    const res = await this.send({ cmd: 'set_brightness', pct: Math.round(pct) }, 4000);
    return {
      ok: Boolean(res.ok),
      pct: typeof res.pct === 'number' ? res.pct : undefined,
      error: res.error ? String(res.error) : undefined,
    };
  }

  invalidateScanCache(): void {
    this.lastScanCache = null;
  }

  /**
   * Speculative read-only UIA pre-scan triggered when the user begins speaking/holding PTT,
   * so Step 0 of any subsequent UI action has an instant (<5ms) warm UIA tree in RAM!
   */
  prewarmActiveWindowUia(): void {
    if (this.prewarmInFlight) return;
    this.prewarmInFlight = true;
    void this.scanForegroundUIA(85, true)
      .catch(() => {})
      .finally(() => {
        this.prewarmInFlight = false;
      });
  }

  async scanForegroundUIA(max = 85, allowCache = false): Promise<UiaScanResult> {
    if (allowCache && this.lastScanCache && Date.now() - this.lastScanCache.ts < 2500) {
      try {
        const fg = await this.getForegroundWindow();
        if (fg.ok && fg.hwnd && fg.hwnd === this.lastScanCache.hwnd) {
          return this.lastScanCache.result;
        }
      } catch {
        // fall through to fresh scan
      }
    }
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

    const scanResult: UiaScanResult = {
      ok: Boolean(res.ok),
      hwnd,
      title,
      windowRect,
      elements,
      error: res.error ? String(res.error) : undefined,
    };
    if (scanResult.ok && hwnd && hwnd !== '0') {
      this.lastScanCache = { hwnd, ts: Date.now(), result: scanResult };
    }
    return scanResult;
  }

  getCachedElement(id: string): UiaElementInfo | undefined {
    return this.elementCache.get(id);
  }

  getCachedElements(): UiaElementInfo[] {
    return Array.from(this.elementCache.values());
  }

  /**
   * Set-of-Mark (SoM) with accurate DPI physical-pixel -> DIP conversion so overlays align
   * accurately on 125%/150%/200% Windows scaling displays.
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
      // Convert physical UIA coordinates to Electron DIP rect before mapping onto displayBounds
      let dipRect = { x: e.x, y: e.y, width: e.w, height: e.h };
      try {
        if (typeof screen.screenToDipRect === 'function') {
          dipRect = screen.screenToDipRect(null, { x: e.x, y: e.y, width: e.w, height: e.h });
        }
      } catch {
        // fallback to raw coords
      }
      const rx = Math.round((dipRect.x - displayBounds.x) * sx);
      const ry = Math.round((dipRect.y - displayBounds.y) * sy);
      const rw = Math.round(dipRect.width * sx);
      const rh = Math.round(dipRect.height * sy);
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

    const stamp = `${process.pid}-${Date.now()}-${++this.somCounter}`;
    const inPath = path.join(os.tmpdir(), `handy-som-in-${stamp}.jpg`);
    const outPath = path.join(os.tmpdir(), `handy-som-out-${stamp}.jpg`);
    try {
      await fs.promises.writeFile(inPath, Buffer.from(base64Jpeg, 'base64'));
      const res = await this.send({ cmd: 'som', inPath, outPath, boxes }, 4000);
      if (res.ok && fs.existsSync(outPath)) {
        const outBuf = await fs.promises.readFile(outPath);
        return outBuf.toString('base64');
      }
    } catch {
      // fall back to unannotated JPEG
    } finally {
      await fs.promises.unlink(inPath).catch(() => {});
      await fs.promises.unlink(outPath).catch(() => {});
    }
    return base64Jpeg;
  }

  async findByText(query: string): Promise<{ ok: boolean; matched?: UiaElementInfo; title?: string; error?: string }> {
    const q = String(query || '').trim().toLowerCase();
    if (!q) return { ok: false, error: 'Empty click_text query' };
    const scan = await this.scanForegroundUIA(100);
    if (!scan.ok) return { ok: false, error: scan.error || 'UIA scan failed' };
    const exact = scan.elements.find((e) => e.name.toLowerCase() === q);
    const partial = exact || scan.elements.find((e) => e.name.toLowerCase().includes(q));
    if (!partial) {
      return { ok: false, error: `No visible UIA control matching "${query}" in "${scan.title}".` };
    }
    return { ok: true, matched: partial, title: scan.title };
  }

  async findAndClickByText(
    query: string,
    opts?: { right?: boolean; double?: boolean }
  ): Promise<{ ok: boolean; matched?: UiaElementInfo; error?: string }> {
    const found = await this.findByText(query);
    if (!found.ok || !found.matched) return found;
    await this.clickAt(found.matched.cx, found.matched.cy, opts);
    return { ok: true, matched: found.matched };
  }

  async clickAt(x: number, y: number, opts?: { right?: boolean; double?: boolean }): Promise<boolean> {
    this.invalidateScanCache();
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
    this.invalidateScanCache();
    const res = await this.send({ cmd: 'keys', keys: sendKeysExpr });
    return Boolean(res.ok);
  }

  async setMasterMute(mute: boolean): Promise<{ ok: boolean; muted?: boolean; error?: string }> {
    const res = await this.send({ cmd: 'set_master_mute', mute: Boolean(mute) }, 3000);
    return { ok: Boolean(res.ok), muted: Boolean(res.muted), error: res.error ? String(res.error) : undefined };
  }

  async controlAppAudio(
    appName: string,
    opts: { mute?: boolean; volumePct?: number }
  ): Promise<{ ok: boolean; matched: string[]; sessions: string[]; error?: string }> {
    const muteState = opts.mute === true ? 1 : opts.mute === false ? 0 : -1;
    const volPct = typeof opts.volumePct === 'number' ? Math.max(0, Math.min(100, Math.round(opts.volumePct))) : -1;
    const res = await this.send({ cmd: 'app_audio', app: appName, muteState, volPct }, 3500);
    return {
      ok: Boolean(res.ok),
      matched: Array.isArray(res.matched) ? res.matched.map(String).filter(Boolean) : [],
      sessions: Array.isArray(res.sessions) ? res.sessions.map(String).filter(Boolean) : [],
      error: res.error ? String(res.error) : undefined,
    };
  }

  async applyRoundedWindowRegion(
    hwnd: number,
    width: number,
    height: number,
    radiusPx: number,
    insetPx = 0
  ): Promise<boolean> {
    if (!hwnd) return false;
    const res = await this.send(
      { cmd: 'round_window', hwnd, inset: Math.round(insetPx), w: Math.round(width), h: Math.round(height), r: Math.round(radiusPx) },
      2500
    );
    return Boolean(res.ok);
  }

  async listVisibleWindows(): Promise<Array<{ name: string; title: string; pid: number }>> {
    const res = await this.send({ cmd: 'list_windows' }, 3500);
    if (!res.ok || !Array.isArray(res.windows)) return [];
    return (res.windows as Array<Record<string, unknown>>).map((w) => ({
      name: String(w.name || ''),
      title: String(w.title || ''),
      pid: Number(w.pid || 0),
    }));
  }

  async focusWindow(query: string): Promise<{ ok: boolean; title?: string; name?: string; error?: string }> {
    const res = await this.send({ cmd: 'focus_window', query }, 3500);
    return {
      ok: Boolean(res.ok),
      title: res.title ? String(res.title) : undefined,
      name: res.name ? String(res.name) : undefined,
      error: res.error ? String(res.error) : undefined,
    };
  }

  async closeApp(appName: string, force = false): Promise<{ ok: boolean; closed: number; names: string[] }> {
    const res = await this.send({ cmd: 'close_app', app: appName, force }, 4000);
    return {
      ok: Boolean(res.ok),
      closed: Number(res.closed || 0),
      names: Array.isArray(res.names) ? res.names.map(String) : [],
    };
  }

  async getSystemVitalsFast(): Promise<{ ok: boolean; cpu: number; top: Array<{ name: string; mb: number }> }> {
    const res = await this.send({ cmd: 'vitals' }, 4500);
    if (!res.ok) return { ok: false, cpu: 0, top: [] };
    const top = Array.isArray(res.top)
      ? (res.top as Array<Record<string, unknown>>)
          .filter((p) => p?.name)
          .map((p) => ({ name: String(p.name), mb: Number(p.mb || 0) }))
      : [];
    return { ok: true, cpu: Number(res.cpu || 0), top };
  }

  stop(): void {
    this.readyPromise = null;
    this.elementCache.clear();
    this.lastScanCache = null;
    this.rejectAllPending('UIA worker stopped');
    const p = this.proc;
    this.proc = null;
    killTree(p);
  }
}

export const uiaWorker = new UiaWin32Worker();

/**
 * Converts human-readable hotkey strings like "Ctrl+L", "Ctrl++", "Enter", "Alt+F4", "Ctrl+Shift+T"
 * into .NET SendKeys expressions cleanly (escaping special characters).
 */
export function hotkeyToSendKeys(hotkey: string): string {
  const raw = String(hotkey || '').trim();
  if (!raw) return '';

  // Handle trailing literal "+" such as "Ctrl++" or "Ctrl+Shift++"
  let literalPlus = false;
  let working = raw;
  if (working.endsWith('++')) {
    literalPlus = true;
    working = working.slice(0, -1);
  }

  const parts = working.split('+').map((p) => p.trim()).filter(Boolean);
  if (literalPlus) parts.push('+');
  if (!parts.length) return '';

  let prefix = '';
  const mainKey = parts[parts.length - 1] || '';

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
    '+': '{+}',
    '^': '{^}',
    '%': '{%}',
    '~': '{~}',
    '(': '{(}',
    ')': '{)}',
    '{': '{{}',
    '}': '{}}',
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

export function escapeForSendKeys(text: string): string {
  return String(text || '').replace(/([+^%~(){}])/g, '{$1}');
}

/**
 * Ultra-fast Clipboard Paste that backs up & restores the user's previous clipboard text cleanly.
 */
export async function pasteTextViaClipboard(text: string, pressEnter = false): Promise<void> {
  const prevClip = clipboard.readText();
  const hadImage = !clipboard.readImage().isEmpty();
  clipboard.writeText(text);
  await new Promise((r) => setTimeout(r, 35));
  await uiaWorker.sendKeys('^v');
  if (pressEnter) {
    await new Promise((r) => setTimeout(r, 85));
    await uiaWorker.sendKeys('{ENTER}');
  }
  // Restore user's previous text clipboard after target app consumes paste
  if (!hadImage && prevClip && prevClip !== text) {
    setTimeout(() => {
      try {
        if (clipboard.readText() === text) {
          clipboard.writeText(prevClip);
        }
      } catch {
        // ignore
      }
    }, 280);
  }
}

/**
 * Frame-diff stability poller: polls the display under the cursor (checking full RGB channels)
 * until two consecutive frames match so the agent doesn't screenshot mid-animation.
 */
export async function waitUntilScreenStable(maxWaitMs = 1100): Promise<void> {
  const start = Date.now();
  let prevSig: Uint8Array | null = null;
  let stableStreak = 0;

  while (Date.now() - start < maxWaitMs) {
    await new Promise((r) => setTimeout(r, 130));
    try {
      const targetDisplay = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()) || screen.getPrimaryDisplay();
      const sources = await desktopCapturer.getSources({
        types: ['screen'],
        thumbnailSize: { width: 32, height: 18 },
      });
      const chosen = sources.find((s) => s.display_id === String(targetDisplay.id)) || sources[0];
      if (!chosen) return;
      const buf = chosen.thumbnail.toBitmap();
      const sig = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);

      if (prevSig && prevSig.length === sig.length) {
        let diff = 0;
        let samples = 0;
        for (let i = 0; i < sig.length; i += 4) {
          diff +=
            (Math.abs(sig[i] - prevSig[i]) +
              Math.abs(sig[i + 1] - prevSig[i + 1]) +
              Math.abs(sig[i + 2] - prevSig[i + 2])) /
            3;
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

/**
 * Label-Aware Click Safety Guardrail: detects high-stakes UI button labels so
 * clicking Delete / Send / Buy / Place Order / Submit / Uninstall always asks first!
 */
const SENSITIVE_UI_LABEL_RE =
  /\b(delete|remove permanently|erase|format|uninstall|send message|send email|^send$|buy now|purchase|place order|confirm order|pay now|checkout|submit order|transfer funds|confirm payment|wipe|reset to factory)\b/i;

export function isSensitiveUiLabel(label: string): boolean {
  const clean = String(label || '').trim();
  if (!clean) return false;
  return SENSITIVE_UI_LABEL_RE.test(clean);
}

export function shutdownUiaWorker(): void {
  uiaWorker.stop();
}
