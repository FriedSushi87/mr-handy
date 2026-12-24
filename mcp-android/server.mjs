#!/usr/bin/env node
/**
 * Mr. Handy — Android Device Control MCP Server (Stdio JSON-RPC 2.0, Zero npm Dependencies)
 * Exposes non-root Android automation over USB ADB & Wireless ADB:
 * - Discovery, wireless pairing/connect, device health & vitals
 * - Live screenshots (MCP image content blocks) & compact UIAutomator accessibility trees
 * - Deterministic tap / swipe / type / keyevent / batched multi-step UI macros
 * - App listing, permission inspection, fuzzy launch, APK install, and safe uninstall
 * - Scoped /sdcard/ file browser, search, read, write, move, push, pull, and delete
 * - System settings (brightness, volume, Wi-Fi, Bluetooth, rotation, DND) & active notifications
 * - Guarded non-root ADB shell bridge with strict destructive-command blocking
 */

import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const MAX_TEXT_READ_BYTES = 64 * 1024;
const MAX_SCREENSHOT_BYTES = 12 * 1024 * 1024;
const MAX_BATCH_STEPS = 16;

// ==================== ADB DISCOVERY & EXECUTION ====================

function findAdbBinary() {
  const candidates = [
    process.env.ADB_PATH,
    process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Android', 'Sdk', 'platform-tools', 'adb.exe') : '',
    process.env.ANDROID_HOME ? path.join(process.env.ANDROID_HOME, 'platform-tools', 'adb.exe') : '',
    process.env.ANDROID_SDK_ROOT ? path.join(process.env.ANDROID_SDK_ROOT, 'platform-tools', 'adb.exe') : '',
    path.join(os.homedir(), 'AppData', 'Local', 'Android', 'Sdk', 'platform-tools', 'adb.exe'),
    path.join(os.homedir(), 'platform-tools', 'adb.exe'),
  ].filter(Boolean);

  for (const c of candidates) {
    try {
      if (fs.existsSync(c)) return c;
    } catch {
      // ignore
    }
  }
  return process.platform === 'win32' ? 'adb.exe' : 'adb';
}

const ADB_BIN = findAdbBinary();

async function runAdb(args, { timeoutMs = 20_000, maxBuffer = 8 * 1024 * 1024, encoding = 'utf8' } = {}) {
  try {
    const res = await execFileAsync(ADB_BIN, args, {
      timeout: timeoutMs,
      maxBuffer,
      encoding: encoding === 'buffer' ? 'buffer' : 'utf8',
      windowsHide: true,
    });
    return {
      ok: true,
      stdout: res.stdout,
      stderr: encoding === 'buffer' ? res.stderr.toString('utf8') : String(res.stderr || ''),
    };
  } catch (err) {
    const e = err || {};
    const stderr = Buffer.isBuffer(e.stderr) ? e.stderr.toString('utf8') : String(e.stderr || '');
    const stdout = Buffer.isBuffer(e.stdout) ? e.stdout.toString('utf8') : String(e.stdout || '');
    const msg = (stderr || stdout || e.message || 'ADB command failed').trim();
    throw new Error(msg.slice(0, 600));
  }
}

async function listDevices() {
  const res = await runAdb(['devices', '-l'], { timeoutMs: 10_000 });
  const lines = String(res.stdout || '')
    .split(/\r?\n/)
    .slice(1)
    .map((l) => l.trim())
    .filter(Boolean);

  return lines
    .map((line) => {
      const parts = line.split(/\s+/);
      const serial = parts[0] || '';
      const state = parts[1] || 'unknown';
      const meta = {};
      for (const tok of parts.slice(2)) {
        const idx = tok.indexOf(':');
        if (idx > 0) meta[tok.slice(0, idx)] = tok.slice(idx + 1);
      }
      return {
        serial,
        state,
        model: (meta.model || '').replace(/_/g, ' ') || undefined,
        device: meta.device || undefined,
        transport: serial.includes(':') ? 'wireless' : serial.startsWith('emulator-') ? 'emulator' : 'usb',
      };
    })
    .filter((d) => d.serial);
}

async function resolveSerial(requestedSerial) {
  if (requestedSerial && String(requestedSerial).trim()) {
    const s = String(requestedSerial).trim();
    if (!/^[a-zA-Z0-9._:-]{2,80}$/.test(s)) {
      throw new Error('Invalid device serial format.');
    }
    return s;
  }
  const devices = await listDevices();
  const ready = devices.filter((d) => d.state === 'device');
  if (ready.length === 1) return ready[0].serial;
  if (ready.length > 1) {
    throw new Error(
      `Multiple Android devices connected (${ready.map((d) => `${d.serial}${d.model ? ` [${d.model}]` : ''}`).join(', ')}). Specify "serial".`
    );
  }
  const unauth = devices.find((d) => d.state === 'unauthorized');
  if (unauth) {
    throw new Error(
      `Android device ${unauth.serial} is UNAUTHORIZED — unlock the phone and tap "Allow USB debugging".`
    );
  }
  throw new Error(
    'No authorized Android device connected. Plug in via USB (with USB Debugging ON) or connect via Wireless ADB.'
  );
}

async function adbShell(serial, shellCmd, opts = {}) {
  const s = await resolveSerial(serial);
  const res = await runAdb(['-s', s, 'shell', shellCmd], opts);
  return { serial: s, stdout: String(res.stdout || '').trim(), stderr: String(res.stderr || '').trim() };
}

function shQuote(val) {
  return `'${String(val ?? '').replace(/'/g, `'\\''`)}'`;
}

// ==================== SAFETY GUARDS ====================

function resolveScopedAndroidPath(rawPath) {
  let p = String(rawPath || '/sdcard').trim().replace(/\\/g, '/');
  if (!p) p = '/sdcard';
  if (p.startsWith('~')) p = '/sdcard' + p.slice(1);
  if (!p.startsWith('/')) p = `/sdcard/${p}`;
  const normalized = path.posix.normalize(p);
  const allowed =
    normalized === '/sdcard' ||
    normalized.startsWith('/sdcard/') ||
    normalized === '/storage/emulated/0' ||
    normalized.startsWith('/storage/emulated/0/');
  if (!allowed) {
    throw new Error(`Path "${rawPath}" is outside allowed user storage (/sdcard or /storage/emulated/0).`);
  }
  return normalized;
}

function validateWindowsLocalPath(rawPath) {
  const p = String(rawPath || '').trim();
  if (!p) throw new Error('Local file path is required.');
  const resolved = path.resolve(p);
  if (/[<>|?*]/.test(resolved.slice(2))) {
    throw new Error('Invalid characters in local path.');
  }
  return resolved;
}

const BLOCKED_SHELL_RE =
  /(?:\brm\s+-[a-zA-Z]*[rf][a-zA-Z]*\s+\/(?!sdcard\/|storage\/emulated\/0\/)|\breboot\b|\bshutdown\b|\bfastboot\b|\brecovery\b|\bdd\s+if=|\bmkfs\b|\bformat\b|\bwipe\b|\bfactory|\bpm\s+(?:disable|hide|clear|uninstall)\b.*(?:com\.android\.|com\.google\.android\.gms|android\b)|\bsettings\s+delete\b|\bsetprop\s+persist\.|\bmount\s+-o\s+remount|\bsu\b|\bmagisk\b)/i;

const CORE_SYSTEM_PACKAGE_RE = /^(?:android|com\.android\.|com\.google\.android\.gms|com\.google\.android\.gsf|com\.samsung\.android\.app\.telephonyui)/i;

const KEYEVENT_MAP = {
  home: 3,
  back: 4,
  call: 5,
  endcall: 6,
  volume_up: 24,
  volume_down: 25,
  power: 26,
  camera: 27,
  clear: 28,
  tab: 61,
  space: 62,
  enter: 66,
  delete: 67,
  backspace: 67,
  menu: 82,
  search: 84,
  media_play_pause: 85,
  media_stop: 86,
  media_next: 87,
  media_prev: 88,
  mute: 164,
  volume_mute: 164,
  recents: 187,
  app_switch: 187,
  sleep: 223,
  wakeup: 224,
  paste: 279,
  notifications: 'expand-notifications',
  quick_settings: 'expand-settings',
};

// ==================== UI TREE & NOTIFICATION PARSERS ====================

function decodeXmlEntities(s) {
  return String(s || '')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/&#(\d+);/g, (_m, n) => String.fromCharCode(Number(n) || 32));
}

function parseUiAutomatorXml(xml, { filter = '', maxNodes = 80 } = {}) {
  const nodes = [];
  const filterLow = String(filter || '').trim().toLowerCase();
  const nodeRe = /<node\b([^>]+?)\/?>/g;
  const attrRe = /([a-zA-Z0-9_-]+)="([^"]*)"/g;
  let m;
  let idCounter = 1;

  while ((m = nodeRe.exec(xml)) !== null) {
    const attrStr = m[1];
    const attrs = {};
    let am;
    while ((am = attrRe.exec(attrStr)) !== null) {
      attrs[am[1]] = decodeXmlEntities(am[2]);
    }

    const text = (attrs.text || '').trim();
    const desc = (attrs['content-desc'] || '').trim();
    const resId = (attrs['resource-id'] || '').split('/').pop() || '';
    const clickable = attrs.clickable === 'true';
    const scrollable = attrs.scrollable === 'true';
    const editable = /EditText|AutoCompleteTextView/i.test(attrs.class || '');
    const boundsMatch = String(attrs.bounds || '').match(/\[(\d+),(\d+)\]\[(\d+),(\d+)\]/);
    if (!boundsMatch) continue;

    const x1 = Number(boundsMatch[1]);
    const y1 = Number(boundsMatch[2]);
    const x2 = Number(boundsMatch[3]);
    const y2 = Number(boundsMatch[4]);
    if (x2 <= x1 || y2 <= y1) continue;

    const isMeaningful = Boolean(text || desc || clickable || scrollable || editable);
    if (!isMeaningful) continue;

    if (filterLow) {
      const hay = `${text} ${desc} ${resId} ${attrs.class || ''}`.toLowerCase();
      if (!hay.includes(filterLow)) continue;
    }

    nodes.push({
      id: idCounter++,
      text: text || undefined,
      desc: desc || undefined,
      resId: resId || undefined,
      cls: (attrs.class || '').split('.').pop() || undefined,
      clickable: clickable || undefined,
      scrollable: scrollable || undefined,
      editable: editable || undefined,
      checked: attrs.checked === 'true' ? true : undefined,
      cx: Math.round((x1 + x2) / 2),
      cy: Math.round((y1 + y2) / 2),
      bounds: [x1, y1, x2, y2],
    });

    if (nodes.length >= maxNodes) break;
  }
  return nodes;
}

async function dumpUiNodes(serial, filter = '', maxNodes = 80) {
  const s = await resolveSerial(serial);
  let xml = '';
  const tmpXml = '/data/local/tmp/.mrhandy_ui.xml';
  try {
    await adbShell(s, `uiautomator dump ${tmpXml}`, { timeoutMs: 12_000 });
    const r = await adbShell(s, `cat ${tmpXml} && rm -f ${tmpXml}`, {
      timeoutMs: 10_000,
      maxBuffer: 4 * 1024 * 1024,
    });
    xml = r.stdout;
  } catch {
    // Fallback to /sdcard if /data/local/tmp is restricted on an OEM ROM
    await adbShell(s, 'uiautomator dump /sdcard/.mrhandy_ui.xml', { timeoutMs: 12_000 });
    const r2 = await adbShell(s, 'cat /sdcard/.mrhandy_ui.xml && rm -f /sdcard/.mrhandy_ui.xml', {
      timeoutMs: 10_000,
      maxBuffer: 4 * 1024 * 1024,
    });
    xml = r2.stdout;
  }
  const xmlStart = xml.indexOf('<?xml');
  const cleanXml = xmlStart >= 0 ? xml.slice(xmlStart) : xml;
  return { serial: s, nodes: parseUiAutomatorXml(cleanXml, { filter, maxNodes }) };
}

async function getScreenSize(serial) {
  const { stdout } = await adbShell(serial, 'wm size', { timeoutMs: 6000 });
  const m = stdout.match(/Override size:\s*(\d+)x(\d+)/i) || stdout.match(/Physical size:\s*(\d+)x(\d+)/i);
  return m ? { width: Number(m[1]), height: Number(m[2]) } : { width: 1080, height: 2400 };
}

function escapeAndroidInputText(text) {
  // adb shell input text expects spaces as %s and special shell chars escaped
  return String(text || '')
    .replace(/\r?\n/g, ' ')
    .replace(/([\\"'`$&|;()<>*?~#!])/g, '\\$1')
    .replace(/ /g, '%s');
}

function parseNotificationsDump(raw) {
  const results = [];
  const blocks = String(raw || '').split(/NotificationRecord\(/g).slice(1);
  for (const blk of blocks) {
    const pkgM = blk.match(/pkg=([a-zA-Z0-9._-]+)/);
    const titleM = blk.match(/android\.title=(?:String\s*\()?([^\r\n)]+)/);
    const textM = blk.match(/android\.text=(?:String\s*\()?([^\r\n)]+)/);
    const pkg = pkgM ? pkgM[1] : '';
    const title = titleM ? titleM[1].trim() : '';
    const text = textM ? textM[1].trim() : '';
    if (!pkg || (!title && !text)) continue;
    if (/^(?:null|none)$/i.test(title) && /^(?:null|none)$/i.test(text)) continue;
    results.push({ package: pkg, title, text: text.slice(0, 220) });
    if (results.length >= 25) break;
  }
  return results;
}

// ==================== TOOL DEFINITIONS ====================

const TOOLS = [
  {
    name: 'android_list_devices',
    description: 'Lists all connected Android devices over USB and Wireless ADB with model, serial, and authorization status.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'android_connect_wireless',
    description: 'Pairs and/or connects to an Android phone over Wireless ADB (Android 11+ Wireless Debugging).',
    inputSchema: {
      type: 'object',
      properties: {
        address: { type: 'string', description: 'Device IP:port (e.g. 192.168.1.42:37845)' },
        pairingCode: { type: 'string', description: 'Optional 6-digit Wireless Debugging pairing code (for first-time pair)' },
        pairAddress: { type: 'string', description: 'Optional pairing IP:port if different from connect address' },
      },
      required: ['address'],
    },
  },
  {
    name: 'android_device_info',
    description: 'Inspects Android phone model, OS version, battery %, charging state, screen resolution, storage usage, RAM, and currently open app.',
    inputSchema: {
      type: 'object',
      properties: { serial: { type: 'string', description: 'Optional device serial' } },
    },
  },
  {
    name: 'android_screenshot',
    description: 'Captures a live screenshot of the Android phone screen and returns it as an image for visual inspection.',
    inputSchema: {
      type: 'object',
      properties: {
        serial: { type: 'string', description: 'Optional device serial' },
        savePath: { type: 'string', description: 'Optional local Windows path to save the PNG screenshot' },
      },
    },
  },
  {
    name: 'android_ui_tree',
    description: 'Inspects the live Android screen UI hierarchy (buttons, text fields, labels, bounds, center coordinates). Prefer this over repeated screenshots for fast, exact tapping!',
    inputSchema: {
      type: 'object',
      properties: {
        serial: { type: 'string' },
        filter: { type: 'string', description: 'Optional text/label filter to narrow UI elements' },
      },
    },
  },
  {
    name: 'android_tap',
    description: 'Taps on the Android screen either by exact (x, y) pixel coordinates OR by matching visible button/element text.',
    inputSchema: {
      type: 'object',
      properties: {
        serial: { type: 'string' },
        x: { type: 'number', description: 'X coordinate in pixels' },
        y: { type: 'number', description: 'Y coordinate in pixels' },
        text: { type: 'string', description: 'Alternative to x/y: find and tap the visible UI element matching this text/label' },
      },
    },
  },
  {
    name: 'android_swipe',
    description: 'Swipes or scrolls the Android screen by direction ("up", "down", "left", "right") or explicit coordinates.',
    inputSchema: {
      type: 'object',
      properties: {
        serial: { type: 'string' },
        direction: { type: 'string', enum: ['up', 'down', 'left', 'right'] },
        x1: { type: 'number' },
        y1: { type: 'number' },
        x2: { type: 'number' },
        y2: { type: 'number' },
        durationMs: { type: 'number', description: 'Swipe duration in ms (default 300)' },
      },
    },
  },
  {
    name: 'android_type',
    description: 'Types text into the currently focused Android input field, optionally pressing Enter.',
    inputSchema: {
      type: 'object',
      properties: {
        serial: { type: 'string' },
        text: { type: 'string' },
        pressEnter: { type: 'boolean' },
      },
      required: ['text'],
    },
  },
  {
    name: 'android_keyevent',
    description: 'Presses a hardware/system Android key: home, back, recents, enter, delete, power, wakeup, sleep, volume_up, volume_down, volume_mute, media_play_pause, media_next, media_prev, notifications, quick_settings.',
    inputSchema: {
      type: 'object',
      properties: {
        serial: { type: 'string' },
        key: { type: 'string' },
      },
      required: ['key'],
    },
  },
  {
    name: 'android_batch_actions',
    description: 'Executes a deterministic multi-step sequence of Android UI actions (tap, swipe, type, key, wait) in a single round-trip for low latency.',
    inputSchema: {
      type: 'object',
      properties: {
        serial: { type: 'string' },
        steps: {
          type: 'array',
          description: 'Array of steps: { action: "tap"|"swipe"|"type"|"key"|"wait", x?, y?, direction?, text?, key?, pressEnter?, ms? }',
          items: { type: 'object' },
        },
      },
      required: ['steps'],
    },
  },
  {
    name: 'android_list_apps',
    description: 'Lists installed Android applications (user apps by default) with optional search filter.',
    inputSchema: {
      type: 'object',
      properties: {
        serial: { type: 'string' },
        filter: { type: 'string', description: 'Optional substring filter (e.g. "spotify", "chrome")' },
        includeSystem: { type: 'boolean', description: 'Include system packages (default false)' },
      },
    },
  },
  {
    name: 'android_app_info',
    description: 'Inspects version and granted/requested permissions for an installed Android package.',
    inputSchema: {
      type: 'object',
      properties: {
        serial: { type: 'string' },
        packageName: { type: 'string' },
      },
      required: ['packageName'],
    },
  },
  {
    name: 'android_launch_app',
    description: 'Launches an Android app by package name (e.g. com.android.chrome) or friendly name (e.g. "youtube", "settings", "camera", "spotify").',
    inputSchema: {
      type: 'object',
      properties: {
        serial: { type: 'string' },
        app: { type: 'string', description: 'Package name or friendly app name' },
      },
      required: ['app'],
    },
  },
  {
    name: 'android_install_apk',
    description: 'Installs an APK file from the Windows PC onto the Android phone (requires user confirmation).',
    annotations: { destructiveHint: true },
    inputSchema: {
      type: 'object',
      properties: {
        serial: { type: 'string' },
        apkPath: { type: 'string', description: 'Full local Windows path to the .apk file' },
      },
      required: ['apkPath'],
    },
  },
  {
    name: 'android_uninstall_app',
    description: 'Uninstalls a third-party app from the Android phone (refuses core system packages; requires user confirmation).',
    annotations: { destructiveHint: true },
    inputSchema: {
      type: 'object',
      properties: {
        serial: { type: 'string' },
        packageName: { type: 'string' },
      },
      required: ['packageName'],
    },
  },
  {
    name: 'android_list_files',
    description: 'Lists files and folders inside Android user storage (/sdcard/...), or searches by filename.',
    inputSchema: {
      type: 'object',
      properties: {
        serial: { type: 'string' },
        path: { type: 'string', description: 'Directory under /sdcard (default /sdcard)' },
        search: { type: 'string', description: 'Optional filename search substring (recursive under path)' },
      },
    },
  },
  {
    name: 'android_read_file',
    description: 'Reads a text file from Android user storage (/sdcard/...) up to 64 KB.',
    inputSchema: {
      type: 'object',
      properties: {
        serial: { type: 'string' },
        path: { type: 'string', description: 'File path under /sdcard' },
      },
      required: ['path'],
    },
  },
  {
    name: 'android_write_file',
    description: 'Creates or overwrites a text file in Android user storage (/sdcard/...).',
    annotations: { destructiveHint: true },
    inputSchema: {
      type: 'object',
      properties: {
        serial: { type: 'string' },
        path: { type: 'string', description: 'Destination path under /sdcard' },
        content: { type: 'string', description: 'UTF-8 text content to write' },
      },
      required: ['path', 'content'],
    },
  },
  {
    name: 'android_manage_file',
    description: 'Moves/renames, deletes, pulls (phone -> PC), or pushes (PC -> phone) files strictly within Android /sdcard storage.',
    annotations: { destructiveHint: true },
    inputSchema: {
      type: 'object',
      properties: {
        serial: { type: 'string' },
        operation: { type: 'string', enum: ['move', 'delete', 'pull', 'push', 'mkdir'] },
        androidPath: { type: 'string', description: 'Source or target path under /sdcard' },
        destinationPath: { type: 'string', description: 'For move: new /sdcard path. For pull/push: local Windows path.' },
      },
      required: ['operation', 'androidPath'],
    },
  },
  {
    name: 'android_settings',
    description: 'Gets or updates supported non-root Android settings: brightness (0-255), volume_media (0-15), wifi (on/off), bluetooth (on/off), auto_rotate (on/off), dnd (on/off), or system/global/secure settings.',
    inputSchema: {
      type: 'object',
      properties: {
        serial: { type: 'string' },
        action: { type: 'string', enum: ['get', 'set', 'open_panel'] },
        setting: {
          type: 'string',
          description: 'brightness | volume_media | wifi | bluetooth | auto_rotate | dnd | screen_timeout | custom (namespace:key)',
        },
        value: { type: 'string', description: 'New value (e.g. "on", "off", "180", "10")' },
      },
      required: ['action', 'setting'],
    },
  },
  {
    name: 'android_notifications',
    description: 'Reads active notifications currently shown on the Android device (app, title, text).',
    inputSchema: {
      type: 'object',
      properties: { serial: { type: 'string' } },
    },
  },
  {
    name: 'android_shell',
    description: 'Runs a safe, non-root diagnostic or automation ADB shell command on the phone (blocks destructive/root commands; requires user confirmation).',
    annotations: { destructiveHint: true },
    inputSchema: {
      type: 'object',
      properties: {
        serial: { type: 'string' },
        command: { type: 'string' },
      },
      required: ['command'],
    },
  },
];

// ==================== TOOL HANDLERS ====================

async function executeTool(name, args = {}) {
  switch (name) {
    case 'android_list_devices': {
      const devices = await listDevices();
      if (!devices.length) {
        return {
          content: [
            {
              type: 'text',
              text: `No Android devices attached (ADB: ${ADB_BIN}). Enable USB Debugging or connect via Wireless ADB.`,
            },
          ],
        };
      }
      return { content: [{ type: 'text', text: JSON.stringify({ adb: ADB_BIN, devices }, null, 2) }] };
    }

    case 'android_connect_wireless': {
      const address = String(args.address || '').trim();
      if (!/^[a-zA-Z0-9._-]+:\d{2,5}$/.test(address)) {
        throw new Error('Provide a valid IP:port address (e.g. 192.168.1.42:37845).');
      }
      const notes = [];
      if (args.pairingCode) {
        const pairAddr = String(args.pairAddress || address).trim();
        const code = String(args.pairingCode).replace(/\D/g, '').slice(0, 8);
        const pr = await runAdb(['pair', pairAddr, code], { timeoutMs: 15_000 });
        notes.push(`Pair: ${String(pr.stdout || pr.stderr).trim()}`);
      }
      const cr = await runAdb(['connect', address], { timeoutMs: 12_000 });
      notes.push(`Connect: ${String(cr.stdout || cr.stderr).trim()}`);
      return { content: [{ type: 'text', text: notes.join('\n') }] };
    }

    case 'android_device_info': {
      const s = await resolveSerial(args.serial);
      const script = [
        'echo "MANUFACTURER=$(getprop ro.product.manufacturer)"',
        'echo "MODEL=$(getprop ro.product.model)"',
        'echo "ANDROID=$(getprop ro.build.version.release)"',
        'echo "SDK=$(getprop ro.build.version.sdk)"',
        'echo "SIZE=$(wm size | tail -n 1)"',
        'echo "BATTERY=$(dumpsys battery | grep -E "level:|status:|temperature:" | tr "\\n" " ")"',
        'echo "STORAGE=$(df -h /data /sdcard 2>/dev/null | tail -n 2 | tr "\\n" " | ")"',
        'echo "MEM=$(cat /proc/meminfo | head -n 3 | tr "\\n" " ")"',
        'echo "FOCUS=$(dumpsys window | grep -E "mCurrentFocus|mFocusedApp" | head -n 2 | tr "\\n" " ")"',
      ].join('; ');
      const r = await adbShell(s, script, { timeoutMs: 12_000 });
      return { content: [{ type: 'text', text: `Device ${s}:\n${r.stdout}` }] };
    }

    case 'android_screenshot': {
      const s = await resolveSerial(args.serial);
      const res = await runAdb(['-s', s, 'exec-out', 'screencap', '-p'], {
        timeoutMs: 15_000,
        maxBuffer: MAX_SCREENSHOT_BYTES,
        encoding: 'buffer',
      });
      const buf = res.stdout;
      if (!Buffer.isBuffer(buf) || buf.length < 100 || buf[0] !== 0x89 || buf[1] !== 0x50) {
        throw new Error('Screenshot returned empty or invalid PNG (screen may be locked or protected by FLAG_SECURE).');
      }
      let savedNote = '';
      if (args.savePath) {
        const localOut = validateWindowsLocalPath(args.savePath);
        fs.mkdirSync(path.dirname(localOut), { recursive: true });
        fs.writeFileSync(localOut, buf);
        savedNote = ` Saved to ${localOut}.`;
      }
      const size = await getScreenSize(s);
      return {
        content: [
          {
            type: 'text',
            text: `Captured Android screenshot from ${s} (${size.width}x${size.height}, ${Math.round(buf.length / 1024)} KB).${savedNote}`,
          },
          {
            type: 'image',
            data: buf.toString('base64'),
            mimeType: 'image/png',
          },
        ],
      };
    }

    case 'android_ui_tree': {
      const { serial, nodes } = await dumpUiNodes(args.serial, args.filter || '', 80);
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify({ serial, count: nodes.length, elements: nodes }, null, 2),
          },
        ],
      };
    }

    case 'android_tap': {
      const s = await resolveSerial(args.serial);
      let x = Number(args.x);
      let y = Number(args.y);
      let matchedLabel = '';

      if ((!Number.isFinite(x) || !Number.isFinite(y)) && args.text) {
        const { nodes } = await dumpUiNodes(s, String(args.text), 20);
        const best = nodes.find((n) => n.clickable) || nodes[0];
        if (!best) {
          throw new Error(`No visible UI element matched "${args.text}". Call android_ui_tree to inspect current screen.`);
        }
        x = best.cx;
        y = best.cy;
        matchedLabel = best.text || best.desc || best.resId || String(args.text);
      }

      if (!Number.isFinite(x) || !Number.isFinite(y)) {
        throw new Error('Provide either (x, y) coordinates or "text" to tap.');
      }
      await adbShell(s, `input tap ${Math.round(x)} ${Math.round(y)}`, { timeoutMs: 8000 });
      return {
        content: [
          {
            type: 'text',
            text: `Tapped (${Math.round(x)}, ${Math.round(y)})${matchedLabel ? ` on "${matchedLabel}"` : ''} on ${s}.`,
          },
        ],
      };
    }

    case 'android_swipe': {
      const s = await resolveSerial(args.serial);
      let x1 = Number(args.x1);
      let y1 = Number(args.y1);
      let x2 = Number(args.x2);
      let y2 = Number(args.y2);
      const dur = Math.max(80, Math.min(2000, Number(args.durationMs) || 300));

      if (args.direction) {
        const { width, height } = await getScreenSize(s);
        const cx = Math.round(width * 0.5);
        const cy = Math.round(height * 0.5);
        if (args.direction === 'up') {
          x1 = cx; y1 = Math.round(height * 0.75); x2 = cx; y2 = Math.round(height * 0.25);
        } else if (args.direction === 'down') {
          x1 = cx; y1 = Math.round(height * 0.25); x2 = cx; y2 = Math.round(height * 0.75);
        } else if (args.direction === 'left') {
          x1 = Math.round(width * 0.8); y1 = cy; x2 = Math.round(width * 0.2); y2 = cy;
        } else {
          x1 = Math.round(width * 0.2); y1 = cy; x2 = Math.round(width * 0.8); y2 = cy;
        }
      }
      if (![x1, y1, x2, y2].every(Number.isFinite)) {
        throw new Error('Specify direction ("up"|"down"|"left"|"right") or x1,y1,x2,y2 coordinates.');
      }
      await adbShell(
        s,
        `input swipe ${Math.round(x1)} ${Math.round(y1)} ${Math.round(x2)} ${Math.round(y2)} ${dur}`,
        { timeoutMs: 10_000 }
      );
      return {
        content: [{ type: 'text', text: `Swiped (${Math.round(x1)},${Math.round(y1)}) -> (${Math.round(x2)},${Math.round(y2)}) in ${dur}ms.` }],
      };
    }

    case 'android_type': {
      const s = await resolveSerial(args.serial);
      const txt = String(args.text || '');
      if (!txt) throw new Error('Text is empty.');
      const escaped = escapeAndroidInputText(txt);
      await adbShell(s, `input text ${escaped}`, { timeoutMs: 10_000 });
      if (args.pressEnter) {
        await adbShell(s, 'input keyevent 66', { timeoutMs: 5000 });
      }
      return { content: [{ type: 'text', text: `Typed ${txt.length} characters${args.pressEnter ? ' + Enter' : ''}.` }] };
    }

    case 'android_keyevent': {
      const s = await resolveSerial(args.serial);
      const key = String(args.key || '').trim().toLowerCase();
      const mapped = KEYEVENT_MAP[key];
      if (!mapped) {
        throw new Error(`Unsupported key "${key}". Supported: ${Object.keys(KEYEVENT_MAP).join(', ')}`);
      }
      if (mapped === 'expand-notifications' || mapped === 'expand-settings') {
        await adbShell(s, `cmd statusbar ${mapped}`, { timeoutMs: 8000 });
      } else {
        await adbShell(s, `input keyevent ${mapped}`, { timeoutMs: 8000 });
      }
      return { content: [{ type: 'text', text: `Sent Android key "${key}".` }] };
    }

    case 'android_batch_actions': {
      const s = await resolveSerial(args.serial);
      const steps = Array.isArray(args.steps) ? args.steps.slice(0, MAX_BATCH_STEPS) : [];
      if (!steps.length) throw new Error('steps array is empty.');
      const log = [];
      const size = steps.some((st) => st?.action === 'swipe' && st?.direction) ? await getScreenSize(s) : null;

      for (let i = 0; i < steps.length; i++) {
        const st = steps[i] || {};
        const act = String(st.action || '').toLowerCase();
        if (act === 'tap') {
          const x = Math.round(Number(st.x));
          const y = Math.round(Number(st.y));
          if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error(`Step ${i + 1}: invalid tap coords`);
          await adbShell(s, `input tap ${x} ${y}`, { timeoutMs: 8000 });
          log.push(`tap(${x},${y})`);
        } else if (act === 'swipe') {
          let x1 = Number(st.x1), y1 = Number(st.y1), x2 = Number(st.x2), y2 = Number(st.y2);
          if (st.direction && size) {
            const cx = Math.round(size.width * 0.5), cy = Math.round(size.height * 0.5);
            if (st.direction === 'up') { x1 = cx; y1 = Math.round(size.height * 0.75); x2 = cx; y2 = Math.round(size.height * 0.25); }
            else if (st.direction === 'down') { x1 = cx; y1 = Math.round(size.height * 0.25); x2 = cx; y2 = Math.round(size.height * 0.75); }
            else if (st.direction === 'left') { x1 = Math.round(size.width * 0.8); y1 = cy; x2 = Math.round(size.width * 0.2); y2 = cy; }
            else { x1 = Math.round(size.width * 0.2); y1 = cy; x2 = Math.round(size.width * 0.8); y2 = cy; }
          }
          const dur = Math.max(80, Math.min(2000, Number(st.durationMs) || 280));
          await adbShell(s, `input swipe ${Math.round(x1)} ${Math.round(y1)} ${Math.round(x2)} ${Math.round(y2)} ${dur}`, { timeoutMs: 8000 });
          log.push(`swipe(${st.direction || `${x1},${y1}->${x2},${y2}`})`);
        } else if (act === 'type') {
          await adbShell(s, `input text ${escapeAndroidInputText(st.text || '')}`, { timeoutMs: 8000 });
          if (st.pressEnter) await adbShell(s, 'input keyevent 66', { timeoutMs: 5000 });
          log.push(`type("${String(st.text || '').slice(0, 20)}")`);
        } else if (act === 'key') {
          const mapped = KEYEVENT_MAP[String(st.key || '').toLowerCase()];
          if (!mapped) throw new Error(`Step ${i + 1}: unknown key ${st.key}`);
          if (typeof mapped === 'string') await adbShell(s, `cmd statusbar ${mapped}`, { timeoutMs: 8000 });
          else await adbShell(s, `input keyevent ${mapped}`, { timeoutMs: 8000 });
          log.push(`key(${st.key})`);
        } else if (act === 'wait') {
          const ms = Math.max(50, Math.min(5000, Number(st.ms) || 500));
          await new Promise((r) => setTimeout(r, ms));
          log.push(`wait(${ms}ms)`);
        }
      }
      return { content: [{ type: 'text', text: `Executed ${log.length} steps on ${s}: ${log.join(' -> ')}` }] };
    }

    case 'android_list_apps': {
      const s = await resolveSerial(args.serial);
      const flag = args.includeSystem ? '' : '-3';
      const r = await adbShell(s, `pm list packages ${flag}`, { timeoutMs: 12_000 });
      const filter = String(args.filter || '').trim().toLowerCase();
      const pkgs = r.stdout
        .split(/\r?\n/)
        .map((l) => l.replace(/^package:/, '').trim())
        .filter((p) => p && (!filter || p.toLowerCase().includes(filter)))
        .sort();
      return {
        content: [{ type: 'text', text: JSON.stringify({ serial: s, count: pkgs.length, packages: pkgs.slice(0, 150) }, null, 2) }],
      };
    }

    case 'android_app_info': {
      const s = await resolveSerial(args.serial);
      const pkg = String(args.packageName || '').trim();
      if (!/^[a-zA-Z0-9._-]+$/.test(pkg)) throw new Error('Invalid packageName.');
      const r = await adbShell(
        s,
        `dumpsys package ${shQuote(pkg)} | grep -E "versionName=|versionCode=|granted=true" | head -n 60`,
        { timeoutMs: 12_000 }
      );
      return { content: [{ type: 'text', text: r.stdout || `No package info found for ${pkg}.` }] };
    }

    case 'android_launch_app': {
      const s = await resolveSerial(args.serial);
      const rawApp = String(args.app || '').trim();
      if (!rawApp) throw new Error('App name or package is required.');

      const aliases = {
        settings: 'com.android.settings',
        chrome: 'com.android.chrome',
        youtube: 'com.google.android.youtube',
        spotify: 'com.spotify.music',
        gmail: 'com.google.android.gm',
        maps: 'com.google.android.apps.maps',
        camera: 'com.android.camera2',
        clock: 'com.google.android.deskclock',
        calendar: 'com.google.android.calendar',
        messages: 'com.google.android.apps.messaging',
        whatsapp: 'com.whatsapp',
        discord: 'com.discord',
        firefox: 'org.mozilla.firefox',
        playstore: 'com.android.vending',
        'play store': 'com.android.vending',
      };

      let pkg = aliases[rawApp.toLowerCase()] || rawApp;
      if (!pkg.includes('.')) {
        const listRes = await adbShell(s, 'pm list packages', { timeoutMs: 10_000 });
        const all = listRes.stdout
          .split(/\r?\n/)
          .map((l) => l.replace(/^package:/, '').trim())
          .filter(Boolean);
        const q = rawApp.toLowerCase().replace(/\s+/g, '');
        const match = all.find((p) => p.toLowerCase().includes(q));
        if (!match) throw new Error(`Could not find an installed package matching "${rawApp}".`);
        pkg = match;
      }

      if (!/^[a-zA-Z0-9._-]+$/.test(pkg)) throw new Error('Invalid resolved package name.');
      await adbShell(s, `monkey -p ${shQuote(pkg)} -c android.intent.category.LAUNCHER 1`, { timeoutMs: 10_000 });
      return { content: [{ type: 'text', text: `Launched ${pkg} on ${s}.` }] };
    }

    case 'android_install_apk': {
      const s = await resolveSerial(args.serial);
      const apkPath = validateWindowsLocalPath(args.apkPath);
      if (!fs.existsSync(apkPath) || !/\.apk$/i.test(apkPath)) {
        throw new Error(`APK file not found or not an .apk: ${apkPath}`);
      }
      const res = await runAdb(['-s', s, 'install', '-r', apkPath], { timeoutMs: 90_000 });
      return { content: [{ type: 'text', text: `Install result (${path.basename(apkPath)}): ${String(res.stdout || res.stderr).trim()}` }] };
    }

    case 'android_uninstall_app': {
      const s = await resolveSerial(args.serial);
      const pkg = String(args.packageName || '').trim();
      if (!/^[a-zA-Z0-9._-]+$/.test(pkg)) throw new Error('Invalid packageName.');
      if (CORE_SYSTEM_PACKAGE_RE.test(pkg)) {
        throw new Error(`Refused to uninstall core Android system package "${pkg}".`);
      }
      const r = await adbShell(s, `pm uninstall ${shQuote(pkg)}`, { timeoutMs: 25_000 });
      return { content: [{ type: 'text', text: `Uninstall ${pkg}: ${r.stdout || r.stderr}` }] };
    }

    case 'android_list_files': {
      const s = await resolveSerial(args.serial);
      const target = resolveScopedAndroidPath(args.path || '/sdcard');
      if (args.search) {
        const pat = `*${String(args.search).replace(/['"`]/g, '')}*`;
        const r = await adbShell(s, `find ${shQuote(target)} -maxdepth 4 -iname ${shQuote(pat)} 2>/dev/null | head -n 80`, {
          timeoutMs: 12_000,
        });
        return { content: [{ type: 'text', text: r.stdout || `No files matching "${args.search}" in ${target}.` }] };
      }
      const r = await adbShell(s, `ls -la ${shQuote(target)} | head -n 100`, { timeoutMs: 10_000 });
      return { content: [{ type: 'text', text: r.stdout || `${target} is empty.` }] };
    }

    case 'android_read_file': {
      const s = await resolveSerial(args.serial);
      const target = resolveScopedAndroidPath(args.path);
      const r = await adbShell(s, `head -c ${MAX_TEXT_READ_BYTES} ${shQuote(target)}`, {
        timeoutMs: 12_000,
        maxBuffer: MAX_TEXT_READ_BYTES + 16384,
      });
      return { content: [{ type: 'text', text: r.stdout }] };
    }

    case 'android_write_file': {
      const s = await resolveSerial(args.serial);
      const target = resolveScopedAndroidPath(args.path);
      const content = String(args.content ?? '');
      if (Buffer.byteLength(content, 'utf8') > 256 * 1024) {
        throw new Error('Content exceeds 256 KB write limit.');
      }
      const tmpFile = path.join(os.tmpdir(), `mrhandy-push-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.tmp`);
      try {
        fs.writeFileSync(tmpFile, content, 'utf8');
        await adbShell(s, `mkdir -p ${shQuote(path.posix.dirname(target))}`, { timeoutMs: 8000 });
        await runAdb(['-s', s, 'push', tmpFile, target], { timeoutMs: 20_000 });
      } finally {
        try { fs.unlinkSync(tmpFile); } catch { /* ignore */ }
      }
      return { content: [{ type: 'text', text: `Wrote ${Buffer.byteLength(content, 'utf8')} bytes to ${target} on ${s}.` }] };
    }

    case 'android_manage_file': {
      const s = await resolveSerial(args.serial);
      const op = String(args.operation || '').toLowerCase();
      const target = resolveScopedAndroidPath(args.androidPath);

      if (op === 'mkdir') {
        await adbShell(s, `mkdir -p ${shQuote(target)}`, { timeoutMs: 8000 });
        return { content: [{ type: 'text', text: `Created directory ${target}.` }] };
      }
      if (op === 'move') {
        const dest = resolveScopedAndroidPath(args.destinationPath);
        await adbShell(s, `mv ${shQuote(target)} ${shQuote(dest)}`, { timeoutMs: 12_000 });
        return { content: [{ type: 'text', text: `Moved ${target} -> ${dest}.` }] };
      }
      if (op === 'delete') {
        if (target === '/sdcard' || target === '/storage/emulated/0') {
          throw new Error('Refused to delete root /sdcard directory.');
        }
        await adbShell(s, `rm -rf ${shQuote(target)}`, { timeoutMs: 15_000 });
        return { content: [{ type: 'text', text: `Deleted ${target} on ${s}.` }] };
      }
      if (op === 'pull') {
        const localDest = validateWindowsLocalPath(args.destinationPath);
        fs.mkdirSync(path.dirname(localDest), { recursive: true });
        const r = await runAdb(['-s', s, 'pull', target, localDest], { timeoutMs: 60_000 });
        return { content: [{ type: 'text', text: `Pulled ${target} -> ${localDest}: ${String(r.stdout || r.stderr).trim()}` }] };
      }
      if (op === 'push') {
        const localSrc = validateWindowsLocalPath(args.destinationPath);
        if (!fs.existsSync(localSrc)) throw new Error(`Local source not found: ${localSrc}`);
        const r = await runAdb(['-s', s, 'push', localSrc, target], { timeoutMs: 60_000 });
        return { content: [{ type: 'text', text: `Pushed ${localSrc} -> ${target}: ${String(r.stdout || r.stderr).trim()}` }] };
      }
      throw new Error(`Unsupported file operation "${op}".`);
    }

    case 'android_settings': {
      const s = await resolveSerial(args.serial);
      const action = String(args.action || 'get').toLowerCase();
      const setting = String(args.setting || '').trim().toLowerCase();
      const val = String(args.value ?? '').trim().toLowerCase();

      if (action === 'open_panel') {
        const panelMap = {
          wifi: 'android.settings.panel.action.INTERNET_CONNECTIVITY',
          bluetooth: 'android.settings.BLUETOOTH_SETTINGS',
          volume: 'android.settings.panel.action.VOLUME',
          display: 'android.settings.DISPLAY_SETTINGS',
          battery: 'android.intent.action.POWER_USAGE_SUMMARY',
          notifications: 'android.settings.ALL_APPS_NOTIFICATION_SETTINGS',
        };
        const intent = panelMap[setting] || 'android.settings.SETTINGS';
        await adbShell(s, `am start -a ${shQuote(intent)}`, { timeoutMs: 8000 });
        return { content: [{ type: 'text', text: `Opened Android settings panel (${intent}).` }] };
      }

      if (setting === 'brightness') {
        if (action === 'get') {
          const r = await adbShell(s, 'settings get system screen_brightness', { timeoutMs: 6000 });
          return { content: [{ type: 'text', text: `Screen brightness: ${r.stdout} (0–255)` }] };
        }
        const n = Math.max(5, Math.min(255, Number(val)));
        if (!Number.isFinite(n)) throw new Error('Brightness must be 0–255.');
        await adbShell(s, `settings put system screen_brightness_mode 0 && settings put system screen_brightness ${Math.round(n)}`, {
          timeoutMs: 8000,
        });
        return { content: [{ type: 'text', text: `Set screen brightness to ${Math.round(n)}/255.` }] };
      }

      if (setting === 'volume_media' || setting === 'volume_ring' || setting === 'volume_alarm') {
        const stream = setting === 'volume_ring' ? 2 : setting === 'volume_alarm' ? 4 : 3;
        if (action === 'get') {
          const r = await adbShell(s, `cmd media_session volume --stream ${stream} --get`, { timeoutMs: 6000 });
          return { content: [{ type: 'text', text: r.stdout || 'Volume queried.' }] };
        }
        const lvl = Math.max(0, Math.min(25, Number(val)));
        if (!Number.isFinite(lvl)) throw new Error('Provide numeric volume level (0–15).');
        await adbShell(s, `cmd media_session volume --stream ${stream} --set ${Math.round(lvl)}`, { timeoutMs: 8000 });
        return { content: [{ type: 'text', text: `Set ${setting} to ${Math.round(lvl)}.` }] };
      }

      if (setting === 'wifi') {
        if (action === 'get') {
          const r = await adbShell(s, 'settings get global wifi_on', { timeoutMs: 6000 });
          return { content: [{ type: 'text', text: `Wi-Fi enabled: ${r.stdout === '1'}` }] };
        }
        const on = val === 'on' || val === 'true' || val === '1';
        await adbShell(s, `svc wifi ${on ? 'enable' : 'disable'}`, { timeoutMs: 8000 });
        return { content: [{ type: 'text', text: `Wi-Fi ${on ? 'enabled' : 'disabled'}.` }] };
      }

      if (setting === 'bluetooth') {
        if (action === 'get') {
          const r = await adbShell(s, 'settings get global bluetooth_on', { timeoutMs: 6000 });
          return { content: [{ type: 'text', text: `Bluetooth enabled: ${r.stdout === '1'}` }] };
        }
        const on = val === 'on' || val === 'true' || val === '1';
        await adbShell(s, `cmd bluetooth_manager ${on ? 'enable' : 'disable'} || svc bluetooth ${on ? 'enable' : 'disable'}`, {
          timeoutMs: 8000,
        });
        return { content: [{ type: 'text', text: `Bluetooth ${on ? 'enabled' : 'disabled'}.` }] };
      }

      if (setting === 'auto_rotate') {
        if (action === 'get') {
          const r = await adbShell(s, 'settings get system accelerometer_rotation', { timeoutMs: 6000 });
          return { content: [{ type: 'text', text: `Auto-rotate: ${r.stdout === '1' ? 'ON' : 'OFF'}` }] };
        }
        const on = val === 'on' || val === 'true' || val === '1';
        await adbShell(s, `settings put system accelerometer_rotation ${on ? 1 : 0}`, { timeoutMs: 8000 });
        return { content: [{ type: 'text', text: `Auto-rotate set to ${on ? 'ON' : 'OFF'}.` }] };
      }

      if (setting === 'dnd') {
        if (action === 'get') {
          const r = await adbShell(s, 'settings get global zen_mode', { timeoutMs: 6000 });
          return { content: [{ type: 'text', text: `Do Not Disturb (zen_mode): ${r.stdout}` }] };
        }
        const on = val === 'on' || val === 'true' || val === '1';
        await adbShell(s, `cmd notification set_dnd ${on ? 'priority' : 'off'}`, { timeoutMs: 8000 });
        return { content: [{ type: 'text', text: `Do Not Disturb set to ${on ? 'ON (priority)' : 'OFF'}.` }] };
      }

      // Generic namespace:key (strictly validated)
      const customM = setting.match(/^(system|global|secure):([a-zA-Z0-9_.-]+)$/);
      if (!customM) {
        throw new Error(`Unknown setting "${setting}". Use brightness, volume_media, wifi, bluetooth, auto_rotate, dnd, or namespace:key.`);
      }
      const [, ns, key] = customM;
      if (action === 'get') {
        const r = await adbShell(s, `settings get ${ns} ${key}`, { timeoutMs: 6000 });
        return { content: [{ type: 'text', text: `${ns}:${key} = ${r.stdout}` }] };
      }
      await adbShell(s, `settings put ${ns} ${key} ${shQuote(args.value)}`, { timeoutMs: 8000 });
      return { content: [{ type: 'text', text: `Updated ${ns}:${key} = ${args.value}.` }] };
    }

    case 'android_notifications': {
      const s = await resolveSerial(args.serial);
      const r = await adbShell(s, 'dumpsys notification --noredact', { timeoutMs: 12_000, maxBuffer: 4 * 1024 * 1024 });
      const items = parseNotificationsDump(r.stdout);
      return {
        content: [
          {
            type: 'text',
            text: items.length ? JSON.stringify({ serial: s, count: items.length, notifications: items }, null, 2) : 'No active notifications found.',
          },
        ],
      };
    }

    case 'android_shell': {
      const s = await resolveSerial(args.serial);
      const cmd = String(args.command || '').trim();
      if (!cmd) throw new Error('Command is empty.');
      if (BLOCKED_SHELL_RE.test(cmd)) {
        throw new Error('Blocked potentially destructive or privileged Android shell command.');
      }
      const r = await adbShell(s, cmd, { timeoutMs: 20_000, maxBuffer: 2 * 1024 * 1024 });
      const out = [r.stdout, r.stderr].filter(Boolean).join('\n').slice(0, 6000);
      return { content: [{ type: 'text', text: out || '(Command completed with no output)' }] };
    }

    default:
      throw new Error(`Unknown tool: ${name}`);
  }
}

// ==================== STDIO JSON-RPC 2.0 TRANSPORT ====================

function send(msg) {
  try {
    process.stdout.write(JSON.stringify(msg) + '\n');
  } catch {
    // ignore broken pipe
  }
}

process.stdout.on('error', (err) => {
  if (err && err.code === 'EPIPE') process.exit(0);
});

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });

rl.on('line', async (rawLine) => {
  const line = rawLine.trim();
  if (!line) return;
  let req;
  try {
    req = JSON.parse(line);
  } catch {
    send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } });
    return;
  }

  if (!req || typeof req !== 'object' || Array.isArray(req)) {
    send({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid Request' } });
    return;
  }

  const { id, method, params } = req;
  if (method === 'notifications/initialized') return;
  if (id === undefined || id === null) return;

  try {
    if (method === 'ping') {
      send({ jsonrpc: '2.0', id, result: {} });
      return;
    }
    if (method === 'initialize') {
      send({
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: '2024-11-05',
          capabilities: { tools: {} },
          serverInfo: { name: 'mr-handy-android-mcp', version: '0.1.0' },
        },
      });
      return;
    }

    if (method === 'tools/list') {
      send({ jsonrpc: '2.0', id, result: { tools: TOOLS } });
      return;
    }

    if (method === 'tools/call') {
      const toolName = params?.name;
      const toolArgs = params?.arguments || {};
      const result = await executeTool(toolName, toolArgs);
      send({ jsonrpc: '2.0', id, result });
      return;
    }

    if (id !== undefined) {
      send({ jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } });
    }
  } catch (err) {
    if (id !== undefined) {
      if (method === 'tools/call') {
        send({
          jsonrpc: '2.0',
          id,
          result: {
            content: [{ type: 'text', text: String(err?.message || err) }],
            isError: true,
          },
        });
      } else {
        send({
          jsonrpc: '2.0',
          id,
          error: { code: -32000, message: String(err?.message || err) },
        });
      }
    }
  }
});

rl.on('close', () => {
  process.exit(0);
});
