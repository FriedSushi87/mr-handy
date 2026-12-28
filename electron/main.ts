import {
  app,
  BrowserWindow,
  clipboard,
  dialog,
  ipcMain,
  Menu,
  nativeImage,
  screen,
  shell,
  Tray,
} from 'electron';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ActivityCategory, ActivityLevel, ActivityLogStore } from './services/activityLog';
import { flushPendingWritesSync, redactSecrets } from './services/atomicStore';
import { BackgroundAgentKind, BackgroundAgentManager } from './services/backgroundAgents';
import { CompanionBridgeServer } from './services/companionBridge';
import {
  abortDesktopAgent,
  prewarmDesktopAgent,
  runDirectDesktopAgent,
  runExternalDesktopAgent,
  shutdownDesktopAgent,
  steerDesktopAgent,
} from './services/desktopAgent';
import { ApprovalDecision, GeminiLiveManager } from './services/geminiLiveManager';
import { GlobalWindowsPtt } from './services/globalPtt';
import { askDeepThinker, generateCustomImage, searchLiveWeb } from './services/mediaAndSearch';
import { detectInstalledMcpApps, MCP_APP_PRESETS, McpHubManager } from './services/mcpHub';
import { ClassifiedIntent, intentClassifier } from './services/intentClassifier';
import { BackgroundMemoryReconciler } from './services/memoryReconciler';
import {
  prewarmOfflineSpeech,
  stopOfflineSpeech,
  transcribeOfflinePcm16k,
} from './services/offlineSpeech';
import {
  downloadPiperBritishVoice,
  getPiperVoiceStatus,
  prewarmNeuralTts,
  stopNeuralTts,
  synthesizeNeuralTts,
} from './services/neuralTts';
import { ScreenOverlayManager } from './services/overlayManager';
import {
  findNativeSpotifyCli,
  QuickActionKind,
  runQuickSystemAction,
  setSpotifyMcpRunner,
  tryInstantFastPath,
} from './services/quickActions';
import { uiaWorker } from './services/uiaEngine';
import {
  aiRecommendExternalModels,
  capturePrimaryScreen,
  captureSmartEyeFrame,
  ExternalModelOption,
  fetchExternalModels,
  getActiveWindowTitle,
  handoffToAntigravity,
  listAvailableDisplays,
  queryExternalMainAgent,
  queryLocalLmStudio,
  readClipboardSnapshot,
  resetSmartEyeCache,
  searchDuckDuckGoFree,
  searchSlickdealsFree,
  selectExternalModelForPrompt,
  selectLocalModelForPrompt,
  testGeminiApiKey,
} from './services/router';
import {
  deleteLearnedSkill,
  distillSkillDraftFromTrace,
  listLearnedSkills,
  saveLearnedSkill,
} from './services/skillLoader';
import { TimerManager } from './services/timerManager';
import {
  installHandyViaWinget,
  installWindowsMcp,
  launchLocalExecutable,
  scanEnvironment,
  startLmStudioServer,
} from './services/scanner';
import { locateScreenAnnotations } from './services/screenAnnotator';
import { MemoryCategory, MemoryStore } from './services/memoryStore';
import { PersistedChatEntry, SettingsStore } from './services/settingsStore';
import {
  checkForGithubUpdate,
  downloadGithubUpdate,
  getReadyUpdateInstaller,
  launchDownloadedUpdateAndQuit,
} from './services/updater';
import { LocalWakeWordEngine } from './services/wakeWord';
import { WarRoomCardKind, WarRoomManager } from './services/warRoomManager';

type WindowViewMode = 'orb' | 'media' | 'panel' | 'wizard';

// Linux Portable & Docker runtime flags (strictly non-Windows — zero impact on Windows)
if (process.platform === 'linux') {
  const envDataDir = (process.env.MR_HANDY_DATA_DIR || '').trim();
  const appDir = process.env.APPIMAGE
    ? path.dirname(process.env.APPIMAGE)
    : path.dirname(process.execPath);
  const adjacentPortableDir = path.join(appDir, 'mr-handy-data');
  const portableMarker = path.join(appDir, '.portable');
  const portableFlag = process.argv.includes('--portable');
  if (envDataDir) {
    fs.mkdirSync(envDataDir, { recursive: true });
    app.setPath('userData', envDataDir);
  } else if (portableFlag || fs.existsSync(adjacentPortableDir) || fs.existsSync(portableMarker)) {
    fs.mkdirSync(adjacentPortableDir, { recursive: true });
    app.setPath('userData', adjacentPortableDir);
  }
  if (
    process.env.MR_HANDY_DOCKER === '1' ||
    process.env.MR_HANDY_DISABLE_GPU === '1' ||
    process.argv.includes('--disable-gpu')
  ) {
    app.disableHardwareAcceleration();
  }
}

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let settingsStore: SettingsStore;
let overlayManager: ScreenOverlayManager;
let agentManager: BackgroundAgentManager;
let liveManager: GeminiLiveManager;
let globalPtt: GlobalWindowsPtt;
let wakeWord: LocalWakeWordEngine;
let memoryStore: MemoryStore;
let memoryReconciler: BackgroundMemoryReconciler;
let warRoom: WarRoomManager;
let activityLog: ActivityLogStore;
let timerManager: TimerManager;
let mcpHub: McpHubManager;
let companionBridge: CompanionBridgeServer;
let activeExternalAbort: AbortController | null = null;
let currentViewMode: WindowViewMode = 'orb';
let orbExtraHeightPx = 0;
let orbClickThrough = false;
let orbCursorPollTimer: NodeJS.Timeout | null = null;
let lastOrbCursorInside = false;
const recentErrors: string[] = [];

function startOrbCursorTracker() {
  if (orbCursorPollTimer) return;
  orbCursorPollTimer = setInterval(() => {
    if (!mainWindow || mainWindow.isDestroyed() || !mainWindow.isVisible()) return;
    if (currentViewMode !== 'orb') {
      if (lastOrbCursorInside) {
        lastOrbCursorInside = false;
      }
      return;
    }
    try {
      const pt = screen.getCursorScreenPoint();
      const b = mainWindow.getBounds();
      const relX = pt.x - b.x;
      const relY = pt.y - b.y;
      const inside = relX >= -24 && relX <= b.width + 24 && relY >= -24 && relY <= b.height + 24;
      if (inside || lastOrbCursorInside) {
        lastOrbCursorInside = inside;
        sendToRenderer('aura:orb-cursor', { relX, relY, inside });
      }
    } catch {
      // ignore
    }
  }, 45);
}

function stopOrbCursorTracker() {
  if (orbCursorPollTimer) {
    clearInterval(orbCursorPollTimer);
    orbCursorPollTimer = null;
  }
}

function applyOrbClickThrough(ignore: boolean) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const next = currentViewMode === 'orb' && Boolean(ignore);
  if (next === orbClickThrough) return;
  orbClickThrough = next;
  try {
    if (next) {
      mainWindow.setIgnoreMouseEvents(true, { forward: true });
    } else {
      mainWindow.setIgnoreMouseEvents(false);
    }
  } catch {
    // ignore platform errors
  }
}

function recordError(msg: string, source = 'System', detail?: string) {
  const safeMsg = redactSecrets(msg);
  recentErrors.push(`[${new Date().toISOString()}] ${safeMsg}`);
  if (recentErrors.length > 25) recentErrors.shift();
  activityLog?.record({
    level: 'error',
    category: 'error',
    source,
    summary: safeMsg,
    detail: detail ? redactSecrets(detail) : undefined,
  });
}

function getViewSize(mode: WindowViewMode): { width: number; height: number } {
  const raw = settingsStore.getRaw();
  if (mode === 'orb') {
    // Fixed generous transparent height so status pills/timers/tickers fit without calling setBounds() dynamically in orb mode
    if (raw.avatarSize === 'small') return { width: 224, height: 264 };
    if (raw.avatarSize === 'large') return { width: 292, height: 334 };
    return { width: 260, height: 304 };
  }
  if (mode === 'media') return { width: 470, height: 430 };
  if (mode === 'wizard') return { width: 670, height: 730 };
  return {
    width: Math.max(410, raw.panelWidth || 520),
    height: Math.max(500, raw.panelHeight || 690),
  };
}

function getNativeHwndNumber(): number {
  if (!mainWindow || mainWindow.isDestroyed()) return 0;
  try {
    const buf = mainWindow.getNativeWindowHandle();
    if (buf.length >= 8) return Number(buf.readBigInt64LE(0));
    if (buf.length >= 4) return buf.readInt32LE(0);
  } catch {
    // ignore
  }
  return 0;
}

function createTrayIcon(): Electron.NativeImage {
  const icoPath = path.join(app.getAppPath(), 'build', 'icon.ico');
  const pngPath = path.join(app.getAppPath(), 'build', 'icon.png');
  if (fs.existsSync(pngPath)) {
    return nativeImage.createFromPath(pngPath).resize({ width: 32, height: 32 });
  }
  if (fs.existsSync(icoPath)) {
    return nativeImage.createFromPath(icoPath);
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32">
    <circle cx="16" cy="14" r="9" fill="#9fb6c8" stroke="#22303c" stroke-width="2"/>
    <circle cx="16" cy="9" r="3" fill="#38e5a1"/>
    <path d="M13 23 L16 30 L19 23 Z" fill="#ffb84d"/>
  </svg>`;
  return nativeImage.createFromDataURL(
    `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`
  );
}

function clampWindowToWorkArea(x: number, y: number, width: number, height: number) {
  const display = screen.getDisplayNearestPoint({ x, y });
  const area = display.workArea;
  const clampedX = Math.max(area.x, Math.min(x, area.x + area.width - width));
  const clampedY = Math.max(area.y, Math.min(y, area.y + area.height - height));
  return { x: Math.round(clampedX), y: Math.round(clampedY) };
}

function syncPanelRoundedClip(mode: WindowViewMode, widthDip: number, heightDip: number) {
  if (!mainWindow || mainWindow.isDestroyed() || process.platform !== 'win32') return;
  const hwnd = getNativeHwndNumber();
  if (!hwnd) return;
  if (mode === 'orb') {
    void uiaWorker.applyRoundedWindowRegion(hwnd, 0, 0, 0, 0).catch(() => {});
    return;
  }
  const b = mainWindow.getBounds();
  const sf = screen.getDisplayNearestPoint({ x: b.x, y: b.y }).scaleFactor || 1;
  // .glass-card has margin: 5px and border-radius: 18px -> clip the Win32 region tightly to the dark rounded card
  // so Windows 11 Build 26300 WM_NCACTIVATE(FALSE) can never paint white corner wedges on blur!
  void uiaWorker
    .applyRoundedWindowRegion(
      hwnd,
      Math.round(widthDip * sf),
      Math.round(heightDip * sf),
      Math.round(18 * sf),
      Math.round(5 * sf)
    )
    .catch(() => {});
}

function setWindowViewMode(mode: WindowViewMode) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  currentViewMode = mode;
  const target = getViewSize(mode);
  const bounds = mainWindow.getBounds();

  const display = screen.getDisplayNearestPoint({ x: bounds.x, y: bounds.y });
  const area = display.workArea;

  let nextX = bounds.x;
  let nextY = bounds.y;

  if (mode === 'wizard') {
    nextX = Math.round(area.x + (area.width - target.width) / 2);
    nextY = Math.round(area.y + (area.height - target.height) / 2);
  } else {
    const clamped = clampWindowToWorkArea(bounds.x, bounds.y, target.width, target.height);
    nextX = clamped.x;
    nextY = clamped.y;
  }

  // Keep orb & focus-safe media cards non-focusable (WS_EX_NOACTIVATE):
  // 1. Never steals focus from games/editors when clicking orb buttons
  // 2. Eliminates Windows 11 DWM's WM_NCACTIVATE(FALSE) white caption bar on transparent frameless windows!
  const needsKeyboardFocus = mode === 'panel' || mode === 'wizard' || (mode === 'media' && settingsStore.getRaw().focusSafePopups === false);
  mainWindow.setFocusable(needsKeyboardFocus);
  mainWindow.setBounds({ x: nextX, y: nextY, width: target.width, height: target.height }, false);
  syncPanelRoundedClip(mode, target.width, target.height);
  applyOrbClickThrough(mode === 'orb');
  if (needsKeyboardFocus) {
    mainWindow.show();
    mainWindow.focus();
  } else {
    mainWindow.showInactive();
  }
}

function startGlobalPttWatcher(requested?: string): { ok: boolean; shortcut: string } {
  const acc = (requested || settingsStore.getRaw().pttHotkey || 'CommandOrControl+Space').trim();
  const ok = globalPtt.start(acc, getNativeHwndNumber());
  return { ok, shortcut: acc };
}

function syncWakeWordSetting() {
  const raw = settingsStore.getRaw();
  if (raw.wakeWordEnabled) {
    wakeWord.start(raw.wakeWordPhrase || 'Hey Handy', raw.wakeWordSensitivity ?? 0.84);
  } else {
    wakeWord.stop();
  }
}

function applyStartupSetting(enabled: boolean) {
  try {
    app.setLoginItemSettings({ openAtLogin: Boolean(enabled) });
  } catch {
    // ignore in non-packaged dev mode if unsupported
  }
}

function createWindow() {
  const raw = settingsStore.getRaw();
  const initialMode: WindowViewMode = raw.setupCompleted ? 'orb' : 'wizard';
  currentViewMode = initialMode;
  const size = getViewSize(initialMode);

  const primary = screen.getPrimaryDisplay().workArea;
  const defaultX =
    initialMode === 'wizard'
      ? Math.round(primary.x + (primary.width - size.width) / 2)
      : raw.orbX ?? Math.round(primary.x + primary.width - size.width - 28);
  const defaultY =
    initialMode === 'wizard'
      ? Math.round(primary.y + (primary.height - size.height) / 2)
      : raw.orbY ?? Math.round(primary.y + primary.height - size.height - 28);

  const icoPath = path.join(app.getAppPath(), 'build', 'icon.ico');

  mainWindow = new BrowserWindow({
    width: size.width,
    height: size.height,
    x: defaultX,
    y: defaultY,
    title: '',
    icon: fs.existsSync(icoPath) ? icoPath : undefined,
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    focusable: initialMode !== 'orb',
    resizable: false,
    skipTaskbar: true,
    hasShadow: false,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.setMenu(null);
  mainWindow.setAlwaysOnTop(true, 'floating');
  mainWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });

  mainWindow.once('ready-to-show', () => {
    startGlobalPttWatcher();
    startOrbCursorTracker();
    if (currentViewMode !== 'orb') {
      const b = mainWindow!.getBounds();
      syncPanelRoundedClip(currentViewMode, b.width, b.height);
    } else {
      applyOrbClickThrough(true);
    }
  });

  const rendererPath = path.join(app.getAppPath(), 'renderer', 'index.html');
  void mainWindow.loadFile(rendererPath);

  mainWindow.on('moved', () => {
    if (!mainWindow || currentViewMode !== 'orb') return;
    const b = mainWindow.getBounds();
    settingsStore.updateOrbPosition(b.x, b.y);
  });

  mainWindow.on('closed', () => {
    stopOrbCursorTracker();
    liveManager.disconnect();
    globalPtt.stop();
    stopOfflineSpeech();
    stopNeuralTts();
    shutdownDesktopAgent();
    mainWindow = null;
  });
}

function setupTray() {
  tray = new Tray(createTrayIcon());
  tray.setToolTip('Mr. Handy — Floating AI Desktop Butler');
  const menu = Menu.buildFromTemplate([
    {
      label: 'Show Mr. Handy',
      click: () => {
        mainWindow?.show();
        mainWindow?.focus();
      },
    },
    {
      label: 'Open Chat & Visuals',
      click: () => {
        mainWindow?.show();
        mainWindow?.webContents.send('aura:open-view', 'panel');
      },
    },
    {
      label: 'Settings & Setup',
      click: () => {
        mainWindow?.show();
        mainWindow?.webContents.send('aura:open-view', 'wizard');
      },
    },
    { type: 'separator' },
    {
      label: 'Hide to Tray',
      click: () => mainWindow?.hide(),
    },
    {
      label: 'Quit Mr. Handy',
      click: () => app.quit(),
    },
  ]);
  tray.setContextMenu(menu);
  tray.on('click', () => {
    if (!mainWindow) return;
    if (mainWindow.isVisible()) mainWindow.focus();
    else mainWindow.show();
  });
}

function sendToRenderer(channel: string, payload?: unknown) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, payload);
  }
}

function wireLiveEvents() {
  activityLog.on('entry', (entry) => sendToRenderer('logs:entry', entry));
  activityLog.on('cleared', () => sendToRenderer('logs:cleared'));
  mcpHub.on('updated', (list) => sendToRenderer('mcp:updated', list));
  timerManager.on('updated', (list) => sendToRenderer('aura:timers-updated', list));
  timerManager.on('done', (info: { id: string; label: string; durationSec: number }) => {
    activityLog.record({
      level: 'info',
      category: 'action',
      source: 'Timer',
      summary: `Timer finished: "${info.label}"`,
    });
    sendToRenderer('aura:timer-done', info);
  });

  liveManager.on('state', (s) => sendToRenderer('aura:state', s));
  liveManager.on('status', (m) => {
    sendToRenderer('aura:status', m);
    if (m && /error|fail|disconnect|abort|stop/i.test(String(m))) {
      activityLog.record({ level: 'warn', category: 'system', source: 'Gemini Live', summary: String(m) });
    }
  });
  liveManager.on('error', (e) => {
    recordError(String(e), 'Gemini Live');
    sendToRenderer('aura:error', e);
  });
  liveManager.on('disconnected', (info: { code?: number; reason?: string; isIdleTimeout?: boolean } | undefined) => {
    const code = info?.code ?? '';
    const reason = info?.reason || (info?.isIdleTimeout ? 'Idle timeout (normal)' : 'Connection closed');
    activityLog.record({
      level: info?.isIdleTimeout ? 'info' : 'warn',
      category: info?.isIdleTimeout ? 'voice' : 'error',
      source: 'Gemini Live',
      summary: `Disconnected${code ? ` (code ${code})` : ''}: ${reason}`,
      detail: info ? JSON.stringify(info) : undefined,
    });
    sendToRenderer('aura:disconnected', info);
  });
  liveManager.on('settings-updated', (s) => sendToRenderer('aura:settings-updated', s));
  liveManager.on('deep-think-active', (info) => sendToRenderer('aura:deep-think-active', info));
  liveManager.on('mcp-setup-offer', (offer) => sendToRenderer('mcp:setup-offer', offer));
  liveManager.on('task-completed-offline', (p) => sendToRenderer('aura:task-completed-offline', p));
  liveManager.on('metric', (m) => sendToRenderer('aura:metric', m));
  liveManager.on('audio-out', (pcm) => sendToRenderer('aura:audio-out', pcm));
  liveManager.on('interrupted', () => sendToRenderer('aura:interrupted'));
  liveManager.on('chat', (entry: { role?: string; text?: string; source?: string }) => {
    if (entry?.text) {
      const isAction = entry.role === 'system';
      activityLog.record({
        level: 'info',
        category: isAction ? 'action' : 'message',
        source: entry.source || (entry.role === 'user' ? 'User' : 'Gemini Live'),
        summary: `${entry.role === 'user' ? 'User: ' : ''}${String(entry.text).slice(0, 220)}`,
        detail: String(entry.text).length > 220 ? String(entry.text) : undefined,
      });
      if ((entry.role === 'user' || entry.role === 'assistant') && memoryReconciler) {
        memoryReconciler.recordTurn(entry.role, String(entry.text));
      }
    }
    sendToRenderer('aura:chat', entry);
  });
  liveManager.on('transcript-interim', (entry) => sendToRenderer('aura:transcript-interim', entry));
  liveManager.on('visual', (payload) => sendToRenderer('aura:visual', payload));
  liveManager.on('approval-request', (req) => sendToRenderer('aura:approval-request', req));
  liveManager.on('pc-active', (active) => sendToRenderer('aura:pc-active', Boolean(active)));

  agentManager.on('updated', (list) => sendToRenderer('aura:agents-updated', list));
  agentManager.on('metric', (m) => sendToRenderer('aura:metric', m));
  memoryStore.on('updated', () => sendToRenderer('memory:updated'));
  agentManager.on(
    'completed',
    (payload: {
      agent: { title: string; kind: string; artifactHtml?: string; artifactPath?: string };
      summary: string;
      sources?: Array<{ title: string; url: string }>;
    }) => {
      if (payload.agent.kind === 'builder' && payload.agent.artifactHtml) {
        warRoom.pinCard({
          kind: 'widget',
          title: payload.agent.title,
          content: payload.agent.artifactHtml,
        });
        warRoom.open();
      }
      sendToRenderer('aura:chat', {
        role: 'assistant',
        text: payload.summary,
        source: `Background Agent • ${payload.agent.title}`,
        links: payload.sources,
      });
      sendToRenderer('aura:agent-completed', payload);
    }
  );

  globalPtt.on('ptt-down', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (!mainWindow.isVisible()) mainWindow.show();
      sendToRenderer('aura:ptt-down');
    }
  });
  globalPtt.on('ptt-up', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      sendToRenderer('aura:ptt-up');
    }
  });
  globalPtt.on('double-esc', () => {
    const aborted = abortDesktopAgent('Emergency stop (double-Esc pressed)');
    void overlayManager.clear();
    liveManager.muteCurrentTurn();
    if (aborted) {
      sendToRenderer('aura:pc-active', false);
      sendToRenderer('aura:status', 'Stopped PC control (Esc×2)');
    } else {
      sendToRenderer('aura:status', 'Speech stopped / highlights cleared');
    }
    sendToRenderer('aura:interrupted');
  });

  wakeWord.on('wake', (info: { phrase: string; confidence: number }) => {
    activityLog.record({
      level: 'info',
      category: 'voice',
      source: 'Wake Word',
      summary: `Triggered "${info.phrase}" (confidence ${Math.round((info.confidence || 0) * 100)}%)`,
    });
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (!mainWindow.isVisible()) mainWindow.show();
      sendToRenderer('aura:wake-triggered', info);
    }
  });
  wakeWord.on('error', (errMsg: string) => {
    recordError(`WakeWord: ${errMsg}`, 'Wake Word');
  });
}

function registerIpc() {
  ipcMain.handle('window:set-view-mode', (_e, mode: WindowViewMode) => {
    setWindowViewMode(mode);
    return { mode };
  });

  ipcMain.on('window:set-orb-extra-height', (_e, extraPx: number) => {
    // Keep orb height fixed to avoid triggering Windows DWM non-client caption repaints during orb mode
    orbExtraHeightPx = Number.isFinite(Number(extraPx)) ? Math.max(0, Math.min(110, Math.round(Number(extraPx)))) : 0;
  });

  ipcMain.on('window:set-ignore-mouse', (_e, ignore: boolean) => {
    applyOrbClickThrough(Boolean(ignore));
  });

  ipcMain.handle('app:get-version', () => app.getVersion());

  ipcMain.on('window:move-by', (_e, { dx, dy }: { dx: number; dy: number }) => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    const b = mainWindow.getBounds();
    mainWindow.setBounds(
      { x: Math.round(b.x + dx), y: Math.round(b.y + dy), width: b.width, height: b.height },
      false
    );
  });

  ipcMain.on('window:resize-by', (_e, { dw, dh }: { dw: number; dh: number }) => {
    if (!mainWindow || mainWindow.isDestroyed() || currentViewMode === 'orb') return;
    const b = mainWindow.getBounds();
    const minW = currentViewMode === 'media' ? 340 : 400;
    const minH = currentViewMode === 'media' ? 280 : 460;
    const nextW = Math.max(minW, Math.min(1400, Math.round(b.width + dw)));
    const nextH = Math.max(minH, Math.min(1100, Math.round(b.height + dh)));
    mainWindow.setBounds({ x: b.x, y: b.y, width: nextW, height: nextH }, false);
    syncPanelRoundedClip(currentViewMode, nextW, nextH);
  });

  ipcMain.on('window:commit-size', () => {
    if (!mainWindow || mainWindow.isDestroyed() || currentViewMode !== 'panel') return;
    const b = mainWindow.getBounds();
    settingsStore.update({ panelWidth: b.width, panelHeight: b.height });
  });

  ipcMain.handle('window:hide', () => mainWindow?.hide());
  ipcMain.handle('app:quit', () => app.quit());

  // Settings, Hotkeys, Displays, History, Diagnostics & System Scan
  ipcMain.handle('settings:get', () => settingsStore.getPublic());
  ipcMain.handle('settings:update', (_e, patch: Record<string, unknown>) => {
    const updated = settingsStore.update(patch);
    if (typeof patch.pttHotkey === 'string') {
      startGlobalPttWatcher(patch.pttHotkey);
    }
    if (typeof patch.launchAtStartup === 'boolean') {
      applyStartupSetting(patch.launchAtStartup);
    }
    if (typeof patch.avatarSize === 'string' && currentViewMode === 'orb') {
      setWindowViewMode('orb');
    }
    if (
      typeof patch.wakeWordEnabled === 'boolean' ||
      typeof patch.wakeWordPhrase === 'string' ||
      typeof patch.wakeWordSensitivity === 'number'
    ) {
      syncWakeWordSetting();
    }
    if (Array.isArray(patch.mcpServers)) {
      mcpHub.syncServers(settingsStore.getDecryptedMcpServers());
    }
    return updated;
  });

  ipcMain.handle('system:check-update', async () => {
    const res = await checkForGithubUpdate();
    activityLog.record({
      level: res.ok ? 'info' : 'warn',
      category: 'system',
      source: 'Updater',
      summary: res.ok
        ? res.updateAvailable
          ? `Update available: v${res.latestVersion} (current v${res.currentVersion})`
          : `Up to date (v${res.currentVersion})`
        : `Update check failed: ${res.error || 'unknown'}`,
    });
    return { ...res, readyInstaller: getReadyUpdateInstaller() };
  });
  ipcMain.handle(
    'system:download-update',
    async (_e, payload: { downloadUrl: string; version: string; assetName?: string }) => {
      activityLog.record({
        level: 'info',
        category: 'action',
        source: 'Updater',
        summary: `Downloading Mr. Handy v${payload?.version || 'latest'}…`,
        detail: payload?.downloadUrl,
      });
      const res = await downloadGithubUpdate(payload, (progress) => {
        sendToRenderer('aura:update-progress', progress);
      });
      if (res.ok) {
        activityLog.record({
          level: 'info',
          category: 'action',
          source: 'Updater',
          summary: `Update v${res.version} downloaded and verified — ready to restart & install.`,
          detail: res.filePath,
        });
      } else {
        recordError(`Update download failed: ${res.error || 'unknown'}`, 'Updater');
      }
      return res;
    }
  );
  ipcMain.handle('system:install-update', () => {
    activityLog.record({
      level: 'info',
      category: 'action',
      source: 'Updater',
      summary: 'Launching in-place update installer and restarting Mr. Handy…',
    });
    return launchDownloadedUpdateAndQuit(() => activityLog.flushNow());
  });
  ipcMain.on('wake:set-paused', (_e, paused: boolean) => wakeWord?.setPaused(Boolean(paused)));

  ipcMain.handle('system:get-hotkey-status', () => globalPtt.getStatus());
  ipcMain.handle('system:list-displays', () => listAvailableDisplays());

  ipcMain.handle('system:pick-folder', async (_e, defaultPath?: string) => {
    if (!mainWindow) return null;
    const res = await dialog.showOpenDialog(mainWindow, {
      title: 'Choose Default Folder for Mr. Handy Saved Images',
      defaultPath: defaultPath || settingsStore.getRaw().imageSaveDir,
      properties: ['openDirectory', 'createDirectory'],
    });
    if (res.canceled || !res.filePaths.length) return null;
    return res.filePaths[0];
  });

  ipcMain.handle('system:scan', () => {
    const s = settingsStore.getRaw();
    return scanEnvironment(s.lmStudioBaseUrl, s.ollamaBaseUrl);
  });

  ipcMain.handle('system:test-gemini-key', (_e, apiKey?: string) => {
    const keyToTest = apiKey?.trim() || settingsStore.getGeminiApiKey();
    return testGeminiApiKey(keyToTest);
  });

  ipcMain.handle('system:open-external', async (_e, url: string) => {
    if (!/^https?:\/\//i.test(url)) return false;
    await shell.openExternal(url);
    return true;
  });

  ipcMain.handle('system:show-in-folder', (_e, filePath: string) => {
    if (!filePath) return false;
    shell.showItemInFolder(filePath);
    return true;
  });

  ipcMain.handle('system:launch-exe', (_e, exePath: string) => launchLocalExecutable(exePath));
  ipcMain.handle('system:start-lmstudio-server', () => startLmStudioServer());
  ipcMain.handle('system:install-handy', () => installHandyViaWinget());
  ipcMain.handle('system:install-windows-mcp', () => installWindowsMcp());

  ipcMain.handle('system:copy-debug-report', async (_e, extra: Record<string, unknown>) => {
    const pub = settingsStore.getPublic();
    const scan = await scanEnvironment(pub.lmStudioBaseUrl, pub.ollamaBaseUrl);
    const report = {
      app: 'Mr. Handy',
      version: app.getVersion(),
      platform: `${os.platform()} ${os.release()} (${os.arch()})`,
      electron: process.versions.electron,
      hotkey: globalPtt.getStatus(),
      settings: {
        mode: pub.mode,
        voiceInputMode: pub.voiceInputMode,
        avatarStyle: pub.avatarStyle,
        avatarSize: pub.avatarSize,
        geminiVoice: pub.geminiVoice,
        geminiAccent: pub.geminiAccent,
        desktopAgentModel: pub.desktopAgentModel,
        monitorMode: pub.monitorMode,
        hasGeminiApiKey: pub.hasGeminiApiKey,
        lmStudioModel: pub.lmStudioModel,
      },
      environment: scan,
      displays: listAvailableDisplays(),
      rendererState: extra || {},
      recentErrors,
      recentActivityLogs: activityLog.list(60),
    };
    clipboard.writeText(JSON.stringify(report, null, 2));
    return { ok: true };
  });

  // Internal Activity, Actions & Error Debug Logs
  ipcMain.handle('logs:list', (_e, limit?: number) => activityLog.list(limit || 300));
  ipcMain.handle('logs:clear', () => {
    activityLog.clear();
    return { ok: true };
  });
  ipcMain.handle('logs:open-file', () => {
    shell.showItemInFolder(activityLog.getFilePath());
    return { ok: true };
  });
  ipcMain.on(
    'logs:record',
    (
      _e,
      payload: {
        level?: ActivityLevel;
        category?: ActivityCategory;
        source?: string;
        summary?: string;
        detail?: string;
      }
    ) => {
      if (!payload?.summary) return;
      activityLog.record({
        level: payload.level,
        category: payload.category || 'system',
        source: payload.source || 'Renderer',
        summary: payload.summary,
        detail: payload.detail,
      });
    }
  );

  // Persistent Chat History
  ipcMain.handle('history:load', () => settingsStore.loadHistory());
  ipcMain.handle('history:save', (_e, entries: PersistedChatEntry[]) => {
    settingsStore.saveHistory(entries);
    companionBridge?.notifyLocalChatUpdated();
    return { ok: true };
  });
  ipcMain.handle('history:clear', () => {
    settingsStore.clearHistory();
    return { ok: true };
  });

  ipcMain.handle('clipboard:read', () => readClipboardSnapshot());

  // Gemini 4 Live session controls
  ipcMain.handle('live:connect', async () => {
    resetSmartEyeCache();
    await liveManager.connect();
    return { connected: true };
  });
  ipcMain.handle('live:disconnect', () => {
    resetSmartEyeCache();
    liveManager.disconnect();
    return { connected: false };
  });
  ipcMain.on('live:activity-start', () => liveManager.sendActivityStart());
  ipcMain.on('live:activity-end', () => liveManager.sendActivityEnd());
  ipcMain.on('live:mute-turn', () => liveManager.muteCurrentTurn());
  ipcMain.on('live:audio-in', (_e, base64Pcm16k: string) => liveManager.sendAudioChunk(base64Pcm16k));
  ipcMain.on('live:audio-end', () => liveManager.sendAudioStreamEnd());

  ipcMain.handle(
    'tts:synthesize',
    async (_e, payload: { text: string; voice?: string; engine?: string; speed?: number }) => {
      const raw = settingsStore.getRaw();
      const engine =
        payload?.engine === 'edge' || payload?.engine === 'piper' || payload?.engine === 'sapi' || payload?.engine === 'auto'
          ? payload.engine
          : raw.offlineTtsEngine || 'auto';
      const speed = typeof payload?.speed === 'number' && Number.isFinite(payload.speed) ? payload.speed : undefined;
      const res = await synthesizeNeuralTts(payload?.text || '', payload?.voice, engine, speed);
      if (!res.ok) {
        activityLog.record({
          level: 'warn',
          category: 'voice',
          source: 'Neural TTS',
          summary: `Fallback to SAPI: ${res.error || 'synthesis failed'}`,
          detail: `voice=${payload?.voice || 'default'} engine=${engine}`,
        });
      }
      return res;
    }
  );
  ipcMain.handle('tts:piper-status', () => getPiperVoiceStatus());
  ipcMain.handle('tts:piper-download', async () => {
    activityLog.record({
      level: 'info',
      category: 'action',
      source: 'Piper Offline TTS',
      summary: 'Downloading offline British neural voice (en_GB-alan-medium)…',
    });
    return downloadPiperBritishVoice((p) => sendToRenderer('tts:piper-progress', p));
  });

  // External MCP Server Hub IPC
  ipcMain.handle('mcp:list-status', () => mcpHub.listStatus());
  ipcMain.handle('mcp:presets', () => detectInstalledMcpApps());
  ipcMain.handle('mcp:reconnect', async () => {
    const beforeCount = mcpHub.listTools().length;
    mcpHub.syncServers(settingsStore.getDecryptedMcpServers());
    await mcpHub.connectEnabled();
    const afterCount = mcpHub.listTools().length;
    // Refresh active Gemini Live session if MCP tool set changed so Live registers the new tools immediately!
    if (afterCount !== beforeCount && liveManager.isConnected()) {
      liveManager.disconnect();
    }
    return mcpHub.listStatus();
  });
  ipcMain.handle('uia:prewarm', () => {
    uiaWorker.prewarmActiveWindowUia();
    return { ok: true };
  });
  ipcMain.handle('router:record-feedback', (_e, payload: { prompt?: string; intent?: ClassifiedIntent }) => {
    const p = String(payload?.prompt || '').trim();
    const intent = payload?.intent;
    if (p && intent) intentClassifier.recordCorrection(p, intent);
    return { ok: true, stats: intentClassifier.getStats() };
  });
  ipcMain.handle('aura:answer-now', () => {
    let triggered = false;
    if (liveManager?.answerDeepThinkerNow()) triggered = true;
    if (activeExternalAbort) {
      try {
        activeExternalAbort.abort();
        triggered = true;
      } catch {
        // ignore
      }
    }
    return { ok: triggered };
  });
  ipcMain.handle('mcp:setup-guided', async (_e, payload: { presetId?: string }) => {
    const presetId = String(payload?.presetId || '').trim();
    const detectedList = await detectInstalledMcpApps();
    const preset = detectedList.find((p) => p.id === presetId) || MCP_APP_PRESETS.find((p) => p.id === presetId);
    if (!preset) return { ok: false, error: `Unknown MCP preset "${presetId}".` };

    // Spotify on Windows 1.3.x ships an official built-in CLI (spotify_cli.exe): zero tokens needed!
    if (preset.id === 'spotify') {
      const nativeCli = findNativeSpotifyCli();
      if (nativeCli) {
        return {
          ok: true,
          needsSecret: false,
          nativeReady: true,
          connected: true,
          preset,
          message:
            'Spotify Native CLI detected (spotify_cli.exe)! Instant exact artist/song search, playback, and multi-room speaker control are ALREADY active—zero Developer Dashboard or API keys needed.',
        };
      }
    }

    const authUrls: Record<string, string> = {
      spotify: 'https://developer.spotify.com/dashboard',
      github: 'https://github.com/settings/tokens',
      figma: 'https://www.figma.com/developers/api#access-tokens',
      canva: 'https://www.canva.com/developers/',
      'home-assistant': 'http://homeassistant.local:8123/profile/security',
    };
    const needsSecret = Boolean(
      preset.needsBearerToken || (preset.envFields || []).some((f) => f.secret)
    );

    if (needsSecret) {
      const url = authUrls[preset.id];
      if (url) void shell.openExternal(url);

      const settings = settingsStore.getRaw();
      const apiKey = settingsStore.getGeminiApiKey();
      const extKey = settingsStore.getExternalApiKey();
      const hasExt = Boolean(extKey && settings.externalProvider !== 'none');

      if (apiKey || hasExt) {
        const agentTask = [
          `Help the user set up the "${preset.name}" MCP integration for Mr. Handy.`,
          url ? `The browser just opened ${url}. Wait briefly for the page to render, then inspect it.` : '',
          `Setup instructions: ${preset.setupSteps}`,
          `RULES:`,
          `1. If the browser shows a login, password, CAPTCHA, or 2FA screen, STOP immediately and tell the user clearly to sign in first and then click "Set Up For Me" again. NEVER attempt to bypass login or CAPTCHA.`,
          `2. If the user is already signed in, navigate/click to create the app or token named "Mr. Handy" (for Spotify: Redirect URI http://127.0.0.1:8888/callback, check Web API), copy the generated token/credentials, and summarize clearly what the user should paste or confirm.`,
        ]
          .filter(Boolean)
          .join('\n');

        void (async () => {
          sendToRenderer('aura:pc-active', true);
          sendToRenderer('aura:chat', {
            role: 'system',
            text: `✨ Starting Windows Desktop Control to guide ${preset.name} MCP setup… (Move your mouse anytime to pause me!)`,
            source: 'Guided MCP Setup',
          });
          try {
            const out =
              settings.mode === 'external-api' && hasExt
                ? await runExternalDesktopAgent({
                    baseUrl: settings.externalBaseUrl,
                    apiKey: extKey,
                    model: settings.externalDesktopModel || settings.externalModel || 'anthropic/claude-sonnet-4',
                    task: agentTask,
                    mouseGrabAbort: settings.mouseGrabAbort !== false,
                    preferUiaFirst: settings.preferUiaFirst !== false,
                    includeLearnedSkills: false,
                    onProgress: (stepMsg) => {
                      sendToRenderer('aura:status', stepMsg);
                      sendToRenderer('aura:chat', { role: 'system', text: stepMsg, source: 'Guided MCP Setup' });
                    },
                  })
                : await runDirectDesktopAgent({
                    apiKey,
                    task: agentTask,
                    complexity: 'fast',
                    preferredModel: settings.desktopAgentModel,
                    mouseGrabAbort: settings.mouseGrabAbort !== false,
                    preferUiaFirst: settings.preferUiaFirst !== false,
                    includeLearnedSkills: false,
                    onProgress: (stepMsg) => {
                      sendToRenderer('aura:status', stepMsg);
                      sendToRenderer('aura:chat', { role: 'system', text: stepMsg, source: 'Guided MCP Setup' });
                    },
                  });
            sendToRenderer('aura:chat', {
              role: 'assistant',
              text: out.summary || `Finished guided setup step for ${preset.name}.`,
              source: 'Guided MCP Setup',
            });
          } catch (err) {
            sendToRenderer('aura:chat', {
              role: 'system',
              text: `Guided setup paused: ${String((err as Error)?.message || err)}`,
              source: 'Guided MCP Setup',
            });
          } finally {
            sendToRenderer('aura:pc-active', false);
          }
        })();

        return {
          ok: true,
          needsSecret: true,
          agentStarted: true,
          preset,
          message: `Opened ${preset.name}'s setup page and handed off to Mr. Handy Desktop Control! Watch the Chat panel for live progress.`,
        };
      }

      return {
        ok: true,
        needsSecret: true,
        preset,
        message: `Opened ${preset.name}'s setup page in your browser! Paste your token below and Mr. Handy will encrypt and connect it automatically.`,
      };
    }

    // Zero-token local CLI preset -> add & connect automatically right now!
    const existing = settingsStore.getRaw().mcpServers || [];
    const already = existing.find((s) => s.presetId === preset.id);
    if (!already) {
      const next = [
        ...existing,
        {
          id: `mcp-${preset.id}-${Date.now().toString(36).slice(-4)}`,
          name: preset.name,
          transport: preset.transport,
          command: preset.command,
          args: preset.args,
          url: preset.url,
          presetId: preset.id,
          setupHint: preset.setupSteps,
          enabled: true,
        },
      ];
      settingsStore.update({ mcpServers: next });
      mcpHub.syncServers(settingsStore.getDecryptedMcpServers());
      await mcpHub.connectEnabled();
      sendToRenderer('aura:settings-updated', settingsStore.getPublic());
    } else {
      mcpHub.syncServers(settingsStore.getDecryptedMcpServers());
      await mcpHub.connectEnabled();
    }
    const status = mcpHub.listStatus().find((s) => s.presetId === preset.id);
    if (status?.connected) {
      if (liveManager.isConnected()) {
        liveManager.disconnect();
      }
      return {
        ok: true,
        needsSecret: false,
        connected: true,
        toolCount: status.toolCount || 0,
        preset,
        message: `${preset.name} MCP is live (${status.toolCount} tools ready)!`,
      };
    }

    // Local app wasn't connected yet (e.g. PhotoCraft "Allow agent control" switch is still OFF).
    // Hand off to Mr. Handy's Windows Desktop Control agent to open the app and enable it for the user!
    const settings = settingsStore.getRaw();
    const apiKey = settingsStore.getGeminiApiKey();
    const extKey = settingsStore.getExternalApiKey();
    const hasExt = Boolean(extKey && settings.externalProvider !== 'none');
    if (apiKey || hasExt) {
      const localAgentTask = [
        `Enable the MCP / agent control integration inside "${preset.name}" on this Windows PC so Mr. Handy can connect to it.`,
        `Follow these exact steps: ${preset.setupSteps}`,
        `If "${preset.name}" is not installed on this PC yet, stop and politely tell the user how to install it.`,
        `Otherwise open/focus "${preset.name}", navigate to its Settings/AI Integrations menu, turn ON agent/MCP control, and report back when done.`,
      ].join('\n');

      void (async () => {
        sendToRenderer('aura:pc-active', true);
        sendToRenderer('aura:chat', {
          role: 'system',
          text: `✨ Added ${preset.name} MCP — launching Windows Desktop Control to enable its in-app MCP toggle for you… (Move your mouse anytime to pause!)`,
          source: 'Guided MCP Setup',
        });
        try {
          const out =
            settings.mode === 'external-api' && hasExt
              ? await runExternalDesktopAgent({
                  baseUrl: settings.externalBaseUrl,
                  apiKey: extKey,
                  model: settings.externalDesktopModel || settings.externalModel || 'anthropic/claude-sonnet-4',
                  task: localAgentTask,
                  mouseGrabAbort: settings.mouseGrabAbort !== false,
                  preferUiaFirst: settings.preferUiaFirst !== false,
                  includeLearnedSkills: false,
                  onProgress: (stepMsg) => {
                    sendToRenderer('aura:status', stepMsg);
                    sendToRenderer('aura:chat', { role: 'system', text: stepMsg, source: 'Guided MCP Setup' });
                  },
                })
              : await runDirectDesktopAgent({
                  apiKey,
                  task: localAgentTask,
                  complexity: 'fast',
                  preferredModel: settings.desktopAgentModel,
                  mouseGrabAbort: settings.mouseGrabAbort !== false,
                  preferUiaFirst: settings.preferUiaFirst !== false,
                  includeLearnedSkills: false,
                  onProgress: (stepMsg) => {
                    sendToRenderer('aura:status', stepMsg);
                    sendToRenderer('aura:chat', { role: 'system', text: stepMsg, source: 'Guided MCP Setup' });
                  },
                });
          await mcpHub.connectEnabled();
          const refreshed = mcpHub.listStatus().find((s) => s.presetId === preset.id);
          sendToRenderer('mcp:updated', mcpHub.listStatus());
          sendToRenderer('aura:chat', {
            role: 'assistant',
            text: refreshed?.connected
              ? `${preset.name} MCP is now LIVE (${refreshed.toolCount} tools ready)!`
              : out.summary || `Finished guided setup for ${preset.name}.`,
            source: 'Guided MCP Setup',
          });
        } catch (err) {
          sendToRenderer('aura:chat', {
            role: 'system',
            text: `Guided setup paused: ${String((err as Error)?.message || err)}`,
            source: 'Guided MCP Setup',
          });
        } finally {
          sendToRenderer('aura:pc-active', false);
        }
      })();

      return {
        ok: true,
        needsSecret: false,
        agentStarted: true,
        connected: false,
        toolCount: 0,
        preset,
        message: `Added ${preset.name} MCP and launched Desktop Control to enable its in-app MCP toggle! Watch Chat for live progress.`,
      };
    }

    return {
      ok: true,
      needsSecret: false,
      connected: false,
      toolCount: 0,
      preset,
      message: `Added ${preset.name} MCP! One quick step inside ${preset.name}: ${preset.setupSteps}`,
    };
  });

  // Companion Bridge (LAN / Remote Sync, Local Qwen Routing & Voice Bridge) IPC
  ipcMain.handle('companion:status', () => companionBridge.getStatus());
  ipcMain.handle('companion:set-enabled', (_e, enable: boolean) => companionBridge.setEnabled(Boolean(enable)));
  ipcMain.handle('companion:set-share-keys', (_e, enable: boolean) => companionBridge.setShareApiKeys(Boolean(enable)));
  ipcMain.handle('companion:set-named-tunnel', (_e, payload: { token?: string; hostname?: string }) =>
    companionBridge.setNamedTunnelConfig(String(payload?.token || ''), String(payload?.hostname || ''))
  );
  ipcMain.handle('companion:send-file-to-phone', (_e, filePath: string) =>
    companionBridge.queueFileForPhone(String(filePath || ''))
  );
  ipcMain.handle('files:pick-file', async () => {
    if (!mainWindow) return { canceled: true };
    const res = await dialog.showOpenDialog(mainWindow, {
      title: 'Attach File for Mr. Handy',
      properties: ['openFile'],
    });
    if (res.canceled || !res.filePaths.length) return { canceled: true };
    const fp = res.filePaths[0];
    return { canceled: false, filePath: fp, name: path.basename(fp) };
  });
  ipcMain.handle('files:save-pasted', (_e, payload: { filename?: string; dataBase64?: string }) => {
    const rawB64 = String(payload?.dataBase64 || '');
    if (!rawB64) throw new Error('No pasted file data.');
    const buf = Buffer.from(rawB64, 'base64');
    if (buf.length > 20 * 1024 * 1024) throw new Error('Pasted file exceeds 20 MB.');
    const safe = path.basename(String(payload?.filename || 'pasted.png')).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_');
    const dir = path.join(os.tmpdir(), 'mrhandy-pasted');
    fs.mkdirSync(dir, { recursive: true });
    const fp = path.join(dir, `${Date.now()}-${safe}`);
    fs.writeFileSync(fp, buf);
    return { ok: true, filePath: fp, name: safe };
  });
  ipcMain.handle('companion:pair-code', () => companionBridge.generatePairingCode());
  ipcMain.handle('companion:revoke', (_e, deviceId: string) => ({
    ok: companionBridge.revokeDevice(String(deviceId || '')),
    status: companionBridge.getStatus(),
  }));
  ipcMain.handle('companion:tunnel-start', () => companionBridge.startQuickTunnel());
  ipcMain.handle('companion:tunnel-stop', () => {
    companionBridge.stopQuickTunnel();
    return companionBridge.getStatus();
  });

  // Android Companion / ADB MCP Bridge IPC
  const resolveAdbPath = (): string => {
    const candidates = [
      process.env.ADB_PATH,
      process.env.LOCALAPPDATA
        ? path.join(process.env.LOCALAPPDATA, 'Android', 'Sdk', 'platform-tools', 'adb.exe')
        : '',
      process.env.ANDROID_HOME ? path.join(process.env.ANDROID_HOME, 'platform-tools', 'adb.exe') : '',
      path.join(os.homedir(), 'AppData', 'Local', 'Android', 'Sdk', 'platform-tools', 'adb.exe'),
    ].filter(Boolean) as string[];
    for (const c of candidates) {
      if (fs.existsSync(c)) return c;
    }
    return '';
  };

  const resolveAndroidMcpScript = (): string => {
    const devPath = path.join(app.getAppPath(), 'mcp-android', 'server.mjs');
    if (fs.existsSync(devPath)) return devPath;
    const unpackedPath = devPath.replace('app.asar', 'app.asar.unpacked');
    if (fs.existsSync(unpackedPath)) return unpackedPath;
    return devPath;
  };

  ipcMain.handle('android:status', async () => {
    const adbPath = resolveAdbPath();
    const adbCmd = adbPath || 'adb.exe';
    let adbInstalled = Boolean(adbPath);
    let devices: Array<{ serial: string; state: string; model?: string; transport: string }> = [];
    let error = '';

    try {
      const { stdout } = await new Promise<{ stdout: string }>((resolve, reject) => {
        execFile(adbCmd, ['devices', '-l'], { timeout: 6000, windowsHide: true }, (err, out) => {
          if (err) reject(err);
          else resolve({ stdout: String(out || '') });
        });
      });
      adbInstalled = true;
      devices = stdout
        .split(/\r?\n/)
        .slice(1)
        .map((l) => l.trim())
        .filter(Boolean)
        .map((line) => {
          const parts = line.split(/\s+/);
          const serial = parts[0] || '';
          const state = parts[1] || 'unknown';
          const modelTok = parts.find((p) => p.startsWith('model:'));
          return {
            serial,
            state,
            model: modelTok ? modelTok.slice(6).replace(/_/g, ' ') : undefined,
            transport: serial.includes(':') ? 'wireless' : serial.startsWith('emulator-') ? 'emulator' : 'usb',
          };
        })
        .filter((d) => d.serial);
    } catch (err) {
      error = adbInstalled ? String((err as Error)?.message || err).slice(0, 160) : 'ADB not installed';
    }

    const mcpEntry = (settingsStore.getRaw().mcpServers || []).find((s) => s.id === 'builtin-android');
    const mcpStatus = mcpHub.listStatus().find((s) => s.id === 'builtin-android');

    return {
      adbInstalled,
      adbPath: adbPath || (adbInstalled ? 'adb.exe (PATH)' : ''),
      devices,
      mcpAttached: Boolean(mcpEntry && mcpEntry.enabled),
      mcpConnected: Boolean(mcpStatus?.connected),
      mcpToolCount: mcpStatus?.toolCount || 0,
      error: error || undefined,
    };
  });

  ipcMain.handle(
    'android:connect-wireless',
    async (_e, payload: { address: string; pairingCode?: string; pairAddress?: string }) => {
      const adbCmd = resolveAdbPath() || 'adb.exe';
      const address = String(payload?.address || '').trim();
      if (!/^[a-zA-Z0-9._-]+:\d{2,5}$/.test(address)) {
        return { ok: false, message: 'Enter a valid IP:port (e.g. 192.168.1.42:37845).' };
      }
      const run = (args: string[]) =>
        new Promise<string>((resolve, reject) => {
          execFile(adbCmd, args, { timeout: 12000, windowsHide: true }, (err, out, errOut) => {
            const combined = `${out || ''}\n${errOut || ''}`.trim();
            if (err) reject(new Error(combined || err.message));
            else resolve(combined);
          });
        });

      try {
        const notes: string[] = [];
        const code = String(payload?.pairingCode || '').replace(/\D/g, '').slice(0, 8);
        if (code) {
          const pairAddr = String(payload?.pairAddress || address).trim();
          notes.push(await run(['pair', pairAddr, code]));
        }
        notes.push(await run(['connect', address]));
        const summary = notes.filter(Boolean).join(' • ').slice(0, 260);
        activityLog.record({
          level: 'info',
          category: 'action',
          source: 'Android Bridge',
          summary: `Wireless ADB: ${summary}`,
        });
        return { ok: true, message: summary || `Connected to ${address}` };
      } catch (err) {
        return { ok: false, message: String((err as Error)?.message || err).slice(0, 240) };
      }
    }
  );

  ipcMain.handle('android:toggle-mcp', async (_e, enable: boolean) => {
    const raw = settingsStore.getRaw();
    const existing = Array.isArray(raw.mcpServers) ? raw.mcpServers : [];
    const filtered = existing.filter((s) => s.id !== 'builtin-android');
    if (enable) {
      const scriptPath = resolveAndroidMcpScript();
      const adbPath = resolveAdbPath();
      filtered.unshift({
        id: 'builtin-android',
        name: 'Android Phone',
        command: process.execPath === process.argv[0] && /electron/i.test(process.execPath) ? 'node' : 'node',
        args: [scriptPath],
        env: adbPath ? { ADB_PATH: adbPath } : undefined,
        enabled: true,
      });
    }
    settingsStore.update({ mcpServers: filtered });
    mcpHub.syncServers(settingsStore.getDecryptedMcpServers());
    await mcpHub.connectEnabled();
    sendToRenderer('aura:settings-updated', settingsStore.getPublic());
    const st = mcpHub.listStatus().find((s) => s.id === 'builtin-android');
    return {
      ok: true,
      attached: Boolean(enable),
      connected: Boolean(st?.connected),
      toolCount: st?.toolCount || 0,
    };
  });

  // Drag-and-Drop File Analysis on Mr. Handy's Orb / Chat
  ipcMain.handle(
    'files:analyze-dropped',
    async (_e, payload: { filePath: string; instruction?: string }) => {
      const rawPath = String(payload?.filePath || '').trim();
      if (!rawPath || !fs.existsSync(rawPath)) {
        throw new Error('Dropped file could not be read.');
      }
      const stat = fs.statSync(rawPath);
      if (!stat.isFile()) {
        throw new Error('Please drop a single file (not a folder).');
      }
      const ext = path.extname(rawPath).toLowerCase();
      const baseName = path.basename(rawPath);
      const isImage = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp']).has(ext);
      const instruction =
        String(payload?.instruction || '').trim() ||
        (isImage
          ? `Analyze this dropped image ("${baseName}") and give me a crisp summary.`
          : `Summarize and explain the key points of this file ("${baseName}").`);

      let imageBase64: string | undefined;
      let imageDataUrl: string | undefined;
      let fileContext = '';
      if (isImage) {
        if (stat.size > 12 * 1024 * 1024) throw new Error('Image is larger than 12MB.');
        let ni = nativeImage.createFromPath(rawPath);
        if (ni.isEmpty()) throw new Error('Could not decode dropped image.');
        const sz = ni.getSize();
        if (sz.width > 1280) {
          ni = ni.resize({ width: 1280, height: Math.max(1, Math.round((sz.height * 1280) / sz.width)) });
        }
        const jpg = ni.toJPEG(78);
        imageBase64 = jpg.toString('base64');
        imageDataUrl = `data:image/jpeg;base64,${imageBase64}`;
      } else {
        const fd = fs.openSync(rawPath, 'r');
        try {
          const cap = Math.min(stat.size, 80_000);
          const buf = Buffer.alloc(cap);
          const read = fs.readSync(fd, buf, 0, cap, 0);
          fileContext = buf.subarray(0, read).toString('utf8');
        } finally {
          fs.closeSync(fd);
        }
        if (stat.size > 80_000) {
          fileContext += `\n\n[Truncated at 80KB of ${Math.round(stat.size / 1024)}KB]`;
        }
      }

      const settings = settingsStore.getRaw();
      const apiKey = settingsStore.getGeminiApiKey();
      const extKey = settingsStore.getExternalApiKey();
      const hasExt = Boolean(extKey && settings.externalProvider !== 'none');
      const fullPrompt = fileContext
        ? `${instruction}\n\n--- FILE: ${baseName} ---\n${fileContext}`
        : instruction;

      if (settings.mode === 'offline-local' || (!apiKey && !hasExt)) {
        const reply = await queryLocalLmStudio({
          prompt: fullPrompt,
          systemPrompt: settings.customPersona,
          imageBase64,
          baseUrl: settings.lmStudioBaseUrl,
          model: settings.lmStudioModel,
        });
        sendToRenderer('aura:metric', { type: 'qwen', amount: 1 });
        return {
          text: reply.text,
          source: `Dropped File • Local ${reply.model} ($0)`,
          fileName: baseName,
          imageDataUrl,
        };
      }

      const useExternal = settings.mode === 'external-api' || !apiKey;
      const res = await askDeepThinker({
        apiKey,
        question: fullPrompt,
        model: useExternal ? 'external' : settings.deepThinkerModel || 'auto',
        imageBase64,
        externalConfig: {
          provider: settings.externalProvider,
          baseUrl: settings.externalBaseUrl,
          apiKey: extKey,
          model: settings.externalModel,
        },
      });
      sendToRenderer('aura:metric', { type: 'deep-think', amount: 1 });
      return {
        text: res.answer,
        source: `Dropped File • ${res.modelUsed}`,
        fileName: baseName,
        imageDataUrl,
      };
    }
  );

  ipcMain.handle('ai:deep-think', async (_e, question: string) => {
    const raw = settingsStore.getRaw();
    const apiKey = settingsStore.getGeminiApiKey();
    const extKey = settingsStore.getExternalApiKey();
    const hasExt = Boolean(extKey && raw.externalProvider !== 'none');
    const useExternal =
      (raw.deepThinkerModel === 'external' && hasExt) ||
      (raw.deepThinkerModel === 'auto' && !apiKey && hasExt);
    if (!useExternal && !apiKey) {
      throw new Error('Gemini Studio API key or External Provider key is required for Deep Thinker.');
    }
    try {
      const res = await askDeepThinker({
        apiKey,
        question,
        model: useExternal ? 'external' : raw.deepThinkerModel === 'auto' ? 'gemini-4-carbon' : raw.deepThinkerModel || 'gemini-4-carbon',
        externalConfig: {
          provider: raw.externalProvider,
          baseUrl: raw.externalBaseUrl,
          apiKey: extKey,
          model: raw.externalModel,
        },
      });
      sendToRenderer('aura:metric', { type: 'deep-think', amount: 1 });
      return res;
    } catch (err) {
      if (!useExternal && hasExt) {
        const res = await askDeepThinker({
          apiKey: '',
          question,
          model: 'external',
          externalConfig: {
            provider: raw.externalProvider,
            baseUrl: raw.externalBaseUrl,
            apiKey: extKey,
            model: raw.externalModel,
          },
        });
        sendToRenderer('aura:metric', { type: 'deep-think', amount: 1 });
        return res;
      }
      throw err;
    }
  });
  ipcMain.handle('live:text', async (_e, text: string, options?: { silent?: boolean }) => {
    if (!liveManager.isConnected()) await liveManager.connect();
    liveManager.sendText(text, options);
    return { ok: true };
  });
  ipcMain.handle('live:send-screen-frame', async () => {
    if (!liveManager.isConnected()) return { ok: false };
    const raw = settingsStore.getRaw();
    const res = await captureSmartEyeFrame(raw.monitorMode, raw.smartEyeDiff !== false);
    if (res.skippedUnchanged || !res.shot) {
      return { ok: true, skippedUnchanged: true };
    }
    liveManager.sendVideoFrame(res.shot.base64Jpeg);
    return { ok: true, skippedUnchanged: false, width: res.shot.width, height: res.shot.height };
  });
  ipcMain.handle(
    'live:resolve-approval',
    (_e, { id, decision }: { id: string; decision: ApprovalDecision }) => {
      liveManager.resolveApproval(id, decision);
      return { ok: true };
    }
  );

  ipcMain.handle('offline:transcribe-pcm', async (_e, base64Pcm16k: string) => {
    const t0 = Date.now();
    const res = await transcribeOfflinePcm16k(base64Pcm16k);
    const ms = Date.now() - t0;
    if (!res.ok) {
      recordError(`STT error (${ms}ms): ${res.error || 'unknown'}`, res.engine || 'Offline STT');
    } else if (res.text) {
      activityLog.record({
        level: 'info',
        category: 'voice',
        source: res.engine || 'Offline STT',
        summary: `Heard (${ms}ms): "${res.text}"`,
      });
    }
    return res;
  });

  ipcMain.handle('screen:capture-preview', () =>
    capturePrimaryScreen(1280, 720, settingsStore.getRaw().monitorMode)
  );

  ipcMain.handle(
    'media:generate-image',
    async (_e, payload: { prompt: string; aspectRatio?: string }) => {
      const apiKey = settingsStore.getGeminiApiKey();
      const raw = settingsStore.getRaw();
      const extKey = settingsStore.getExternalApiKey();
      const externalConfig =
        extKey && raw.externalProvider !== 'none'
          ? { baseUrl: raw.externalBaseUrl, apiKey: extKey }
          : undefined;
      if (!apiKey && !externalConfig) {
        throw new Error('Gemini Studio API key or OpenRouter/OpenAI key is required for image generation.');
      }
      const res = await generateCustomImage({
        apiKey,
        prompt: payload.prompt,
        aspectRatio: payload.aspectRatio,
        preferHighPrecision: raw.preferHighPrecisionImage,
        saveDir: raw.imageSaveDir,
        externalConfig,
      });
      sendToRenderer('aura:metric', { type: 'image', amount: 1 });
      return res;
    }
  );

  const runRoutineAiStep = async (aiPrompt: string): Promise<string> => {
    const raw = settingsStore.getRaw();
    const apiKey = settingsStore.getGeminiApiKey();
    const extKey = settingsStore.getExternalApiKey();
    const hasExt = Boolean(extKey && raw.externalProvider !== 'none');
    if (raw.mode === 'offline-local' || (!apiKey && !hasExt)) {
      const pick = selectLocalModelForPrompt({
        prompt: aiPrompt,
        fastModel: raw.lmStudioFastModel,
        heavyModel: raw.lmStudioModel,
      });
      const r = await queryLocalLmStudio({
        prompt: aiPrompt,
        systemPrompt: raw.customPersona,
        baseUrl: raw.lmStudioBaseUrl,
        model: pick.model,
      });
      return r.text;
    }
    const r = await askDeepThinker({
      apiKey,
      question: aiPrompt,
      model: raw.mode === 'external-api' || !apiKey ? 'external' : raw.deepThinkerModel || 'auto',
      externalConfig: {
        provider: raw.externalProvider,
        baseUrl: raw.externalBaseUrl,
        apiKey: extKey,
        model: raw.externalModel,
      },
    });
    return r.answer;
  };

  // Instant Timers & Custom Voice Routines
  ipcMain.handle('timers:list', () => timerManager.list());
  ipcMain.handle('timers:cancel', (_e, idOrLabel?: string) => timerManager.cancel(idOrLabel));
  ipcMain.handle('routines:run', async (_e, triggerOrName: string) => {
    const settings = settingsStore.getRaw();
    const res = await tryInstantFastPath(
      triggerOrName,
      memoryStore.getProfile(),
      (patch) => memoryStore.updateProfile(patch),
      { timerManager, routines: settings.voiceRoutines, runAiStep: runRoutineAiStep }
    );
    activityLog.record({
      level: 'info',
      category: 'action',
      source: res.source || 'Routine',
      summary: res.text || `Ran routine "${triggerOrName}"`,
    });
    return res;
  });

  ipcMain.handle('web:search', async (_e, query: string) => {
    const apiKey = settingsStore.getGeminiApiKey();
    const res = await searchLiveWeb({
      apiKey: apiKey || '',
      query,
      units: memoryStore.getProfile().units,
    });
    sendToRenderer('aura:metric', { type: 'search', amount: 1 });
    return res;
  });

  // Glowing Co-Pilot On-Screen Annotations
  ipcMain.handle('overlay:annotate', async (_e, instruction: string) => {
    const apiKey = settingsStore.getGeminiApiKey();
    if (!apiKey) throw new Error('Gemini Studio API key is required for Screen Co-Pilot highlights.');
    const raw = settingsStore.getRaw();
    const res = await locateScreenAnnotations({
      apiKey,
      instruction,
      monitorMode: raw.monitorMode,
      clearOverlayFirst: () => overlayManager.clear(),
    });
    if (res.annotations.length) {
      await overlayManager.showAnnotations({
        bounds: res.displayBounds,
        annotations: res.annotations,
        bannerText: `Mr. Handy Co-Pilot (${res.displayLabel}) • Double-tap Esc to clear`,
        durationSec: 12,
      });
    }
    return res;
  });

  ipcMain.handle('overlay:clear', async () => {
    await overlayManager.clear();
    return { ok: true };
  });

  // Live Mid-Task PC Control Steering & Emergency Abort
  ipcMain.handle('desktop:steer', (_e, instruction: string) => {
    const ok = steerDesktopAgent(String(instruction || ''));
    return { ok };
  });

  ipcMain.handle('desktop:abort', async () => {
    const ok = abortDesktopAgent('Stopped by user');
    await overlayManager.clear();
    sendToRenderer('aura:pc-active', false);
    return { ok };
  });

  // Persistent Background Agents, Research Workers & Scheduled Watchers
  ipcMain.handle('agents:list', () => agentManager.list());
  ipcMain.handle(
    'agents:create',
    (
      _e,
      payload: {
        title: string;
        prompt: string;
        kind: BackgroundAgentKind;
        intervalMinutes?: number;
        delayMinutes?: number;
        useLocalQwen?: boolean;
      }
    ) => agentManager.create(payload)
  );
  ipcMain.handle('agents:run-now', (_e, id: string) => agentManager.runNow(id));
  ipcMain.handle('agents:retry-smarter', (_e, payload?: { id?: string; feedback?: string }) =>
    agentManager.retrySmarter(payload?.id, payload?.feedback)
  );
  ipcMain.handle('agents:toggle-pause', (_e, id: string) => agentManager.togglePause(id));
  ipcMain.handle('agents:remove', (_e, id: string) => agentManager.remove(id));

  // Persistent Memory Manager IPC
  ipcMain.handle('memory:list', () => memoryStore.list());
  ipcMain.handle('memory:get-profile', () => memoryStore.getProfile());
  ipcMain.handle('memory:update-profile', (_e, patch: Record<string, string>) =>
    memoryStore.updateProfile(patch)
  );
  ipcMain.handle(
    'memory:upsert',
    (_e, payload: { id?: string; title: string; category?: MemoryCategory; details: string }) =>
      memoryStore.upsert(payload)
  );
  ipcMain.handle('memory:approve', (_e, id: string) => memoryStore.approve(id));
  ipcMain.handle('memory:remove', (_e, idOrTitle: string) => memoryStore.remove(idOrTitle));
  ipcMain.handle('memory:open-folder', async () => {
    await shell.openPath(memoryStore.getMemoryDir());
    return true;
  });

  // War Room Infinite Visual Stage IPC (Named Project Boards)
  ipcMain.handle('warroom:open', (_e, boardName?: string) => {
    warRoom.open(boardName);
    return true;
  });
  ipcMain.handle('warroom:get-state', () => warRoom.getState());
  ipcMain.handle('warroom:list', () => warRoom.list());
  ipcMain.handle('warroom:create-board', (_e, name: string) => warRoom.createBoard(name));
  ipcMain.handle('warroom:switch-board', (_e, idOrName: string) => warRoom.switchBoard(idOrName));
  ipcMain.handle('warroom:delete-board', (_e, id: string) => warRoom.deleteBoard(id));
  ipcMain.handle(
    'warroom:pin',
    (
      _e,
      payload: { kind?: WarRoomCardKind; title: string; content: string; boardName?: string }
    ) => {
      const card = warRoom.pinCard(payload);
      warRoom.open();
      return card;
    }
  );
  ipcMain.handle('warroom:move', (_e, payload: { id: string; x: number; y: number }) =>
    warRoom.moveCard(payload.id, payload.x, payload.y)
  );
  ipcMain.handle('warroom:resize', (_e, payload: { id: string; w: number; h: number }) =>
    warRoom.resizeCard(payload.id, payload.w, payload.h)
  );
  ipcMain.handle(
    'warroom:update-card',
    (_e, payload: { id: string; content: string; title?: string }) =>
      warRoom.updateCardContent(payload.id, payload.content, payload.title)
  );
  ipcMain.handle('warroom:export', () => warRoom.exportBoardHtml());
  ipcMain.handle('warroom:open-builds', () => warRoom.openBuildsFolder());
  ipcMain.handle('warroom:remove', (_e, id: string) => warRoom.removeCard(id));
  ipcMain.handle('warroom:clear', (_e, boardId?: string) => warRoom.clear(boardId));

  // External Provider (OpenRouter / OpenAI / Custom) Model Fetcher & 3rd Main Mode
  ipcMain.handle(
    'external:fetch-models',
    async (_e, payload: { baseUrl: string; apiKey?: string }) => {
      const key = payload.apiKey?.trim() || settingsStore.getExternalApiKey();
      return fetchExternalModels(payload.baseUrl, key);
    }
  );

  ipcMain.handle(
    'external:recommend-models',
    async (_e, payload: { baseUrl: string; apiKey?: string; candidates: ExternalModelOption[] }) => {
      const raw = settingsStore.getRaw();
      const key = payload.apiKey?.trim() || settingsStore.getExternalApiKey();
      return aiRecommendExternalModels({
        baseUrl: payload.baseUrl || raw.externalBaseUrl,
        apiKey: key,
        candidates: payload.candidates || [],
        lmStudioBaseUrl: raw.lmStudioBaseUrl,
        lmStudioModel: raw.lmStudioModel,
      });
    }
  );

  ipcMain.handle(
    'external:ask',
    async (
      _e,
      payload: {
        prompt: string;
        includeScreen?: boolean;
        history?: Array<{ role: 'user' | 'assistant'; text: string }>;
      }
    ) => {
      const settings = settingsStore.getRaw();
      const extKey = settingsStore.getExternalApiKey();
      if (!extKey || settings.externalProvider === 'none') {
        throw new Error(
          'No External Provider API key configured. Open Settings → Connections to add your OpenRouter or OpenAI key.'
        );
      }
      const prompt = String(payload.prompt || '').trim();
      const lower = prompt.toLowerCase();
      const t0 = Date.now();
      activityLog.record({
        level: 'info',
        category: 'message',
        source: 'User → External',
        summary: prompt,
      });

      // Universal <300ms ($0) Instant Fast-Path before calling External LLM
      if (!payload.includeScreen) {
        const fast = await tryInstantFastPath(
          prompt,
          memoryStore.getProfile(),
          (patch) => memoryStore.updateProfile(patch),
          { timerManager, routines: settings.voiceRoutines, runAiStep: runRoutineAiStep }
        );
        if (fast.handled && fast.text) {
          activityLog.record({
            level: 'info',
            category: 'action',
            source: fast.source || 'Instant Action ($0)',
            summary: `Handled in ${Date.now() - t0}ms: ${fast.text}`,
          });
          return {
            text: fast.text,
            source: fast.source || 'Instant Action ($0)',
            routedTo: 'fast-path',
          };
        }
      }

      // Direct image generation fast-path in External mode (works even on :free models without tools!)
      const imgMatch = prompt.match(
        /^(?:please\s+)?(?:can you\s+)?(?:generate|create|draw|paint|make)\s+(?:me\s+)?(?:a|an)\s+(?:custom\s+)?(?:image|picture|artwork|illustration|photo|wallpaper)\s+(?:of\s+|showing\s+|depicting\s+|that\s+)?(.+)$/i
      );
      if (imgMatch && imgMatch[1].trim().length > 2) {
        sendToRenderer('aura:status', 'Generating image…');
        try {
          const imgRes = await generateCustomImage({
            apiKey: settingsStore.getGeminiApiKey(),
            prompt: imgMatch[1].trim(),
            aspectRatio: '16:9',
            preferHighPrecision: /best|pro|high/i.test(lower) || settings.preferHighPrecisionImage,
            saveDir: settings.imageSaveDir,
            externalConfig: { baseUrl: settings.externalBaseUrl, apiKey: extKey },
          });
          sendToRenderer('aura:metric', { type: 'image', amount: 1 });
          sendToRenderer('aura:visual', {
            kind: 'image',
            title: imgMatch[1].trim().slice(0, 64),
            caption: `Generated via ${imgRes.modelUsed}`,
            src: imgRes.dataUrl,
            filePath: imgRes.filePath,
          });
          activityLog.record({
            level: 'info',
            category: 'action',
            source: imgRes.modelUsed,
            summary: `Generated image saved to ${imgRes.filePath}`,
          });
          return {
            text: `Painted that up for you via ${imgRes.modelUsed}, sir — it's up on your screen and saved to ${imgRes.filePath}!`,
            source: imgRes.modelUsed,
            routedTo: 'image',
            imageDataUrl: imgRes.dataUrl,
          };
        } catch (imgErr) {
          recordError(`External Image Gen failed: ${String((imgErr as Error)?.message || imgErr)}`, 'Image Gen');
        }
      }

      let effectivePrompt = prompt;
      let extWebSources: Array<{ title: string; url: string }> = [];
      let copyBackToClipboard = false;

      if (settings.activeAppContext !== false) {
        const activeWin = await getActiveWindowTitle();
        if (activeWin) {
          effectivePrompt = `[Focused Windows App: ${activeWin}]\n${effectivePrompt}`;
        }
      }
      if (/\b(clipboard|what i copied|copied text)\b/.test(lower)) {
        const clip = readClipboardSnapshot();
        if (clip.text) {
          const wantsRewrite = /\b(fix|rewrite|grammar|proofread|polish|clean|bullet|shorten|translate|copy it back|put it back|reword|rephrase)\b/i.test(
            lower
          );
          if (wantsRewrite) {
            copyBackToClipboard = true;
            effectivePrompt = `${effectivePrompt}\n\n[User Clipboard Content]:\n${clip.text}\n\nReturn ONLY the clean transformed text with no intro or markdown fences so it can be copied straight back to the user's clipboard.`;
          } else {
            effectivePrompt = `${effectivePrompt}\n\n[User Clipboard Content]:\n${clip.text}`;
          }
        }
      }

      // Auto live web search + Slickdeals in External mode ($0, works even on :free models without tools!)
      const wantsWeb =
        /\b(search|look up|online|internet|latest|current|news|today|price|cost|deal|deals|slickdeals|score|release date|who won|top 10)\b/i.test(
          lower
        );
      if (wantsWeb) {
        try {
          sendToRenderer('aura:status', 'Searching live web & Slickdeals ($0)…');
          const wantsDeals = /\b(deal|deals|discount|sale|slickdeals|cheap|cheapest|coupon)\b/i.test(lower);
          const [ddg, sd] = await Promise.all([
            searchDuckDuckGoFree(prompt),
            wantsDeals ? searchSlickdealsFree(prompt) : Promise.resolve({ contextText: '', sources: [] }),
          ]);
          const combinedCtx = [sd.contextText, ddg.contextText].filter(Boolean).join('\n\n');
          extWebSources = [...sd.sources, ...ddg.sources].slice(0, 6);
          if (combinedCtx) {
            effectivePrompt = `${effectivePrompt}\n\n[Live Web & Slickdeals Results ($0)]:\n${combinedCtx}\n\nUse these fresh results to give a concise, accurate answer.`;
          }
        } catch {
          // continue without web context
        }
      }

      const autoLook =
        Boolean(payload.includeScreen) ||
        /\b(look at my screen|on my screen|check my screen|see my screen|read this error|what is on my screen)\b/.test(
          lower
        );
      let shotDataUrl: string | undefined;
      let imageBase64: string | undefined;
      if (autoLook) {
        const shot = await capturePrimaryScreen(960, 540, settings.monitorMode);
        imageBase64 = shot.base64Jpeg;
        shotDataUrl = shot.dataUrl;
      }

      const memDigest =
        settings.memoryAutoInject !== false ? memoryStore.buildCompactInjection(800) : '';
      const brevityNote =
        settings.voiceBrevity === 'terse'
          ? '\nKeep replies ultra-short and snappy ("On it, sir.", "Done.").'
          : '\nKeep spoken replies concise, warm, and clear.';

      const routed = selectExternalModelForPrompt({
        prompt,
        fastModel: settings.externalFastModel,
        balancedModel: settings.externalBalancedModel,
        smartModel: settings.externalModel,
        desktopModel: settings.externalDesktopModel,
        visionModel: settings.externalVisionModel,
        searchModel: settings.externalSearchModel,
        imageModel: settings.externalImageModel,
        autoRoute: settings.externalAutoRoute !== false,
        intelligencePreset: settings.intelligencePreset,
        includeScreen: autoLook,
      });

      // Proactive MCP Setup Offer for unconnected MCP-capable apps in External mode
      const mcpStatuses = mcpHub.listStatus();
      const connectedPresetIds = new Set(
        mcpStatuses.filter((s) => s.connected && s.presetId).map((s) => s.presetId as string)
      );
      const connectedNames = mcpStatuses.filter((s) => s.connected).map((s) => s.name);
      const unconnectedPreset = intentClassifier.detectUnconnectedMcpApp(
        effectivePrompt,
        connectedPresetIds,
        connectedNames
      );
      if (unconnectedPreset) {
        sendToRenderer('mcp:setup-offer', {
          presetId: unconnectedPreset.id,
          appName: unconnectedPreset.name,
          tagline: unconnectedPreset.tagline,
          setupSteps: unconnectedPreset.setupSteps,
          originalTask: effectivePrompt,
        });
      }

      const mcpSummary = mcpHub.buildConnectedSummary();
      const extAbort = new AbortController();
      activeExternalAbort = extAbort;
      if (routed.tier === 'Smart' || routed.tier === 'Balanced') {
        sendToRenderer('aura:deep-think-active', { active: true, question: effectivePrompt, model: routed.model });
      }
      // Sentence-by-sentence streaming TTS splitter for PC External mode (starts speaking sentence #1 immediately!)
      let spokenUpTo = 0;
      const emitReadySentences = (fullText: string) => {
        const remaining = fullText.slice(spokenUpTo);
        const match = remaining.match(/^([\s\S]{18,280}?[.!?])(?:\s+|$)/);
        if (match && match[1]) {
          spokenUpTo += match[0].length;
          sendToRenderer('aura:stream-tts-sentence', { sentence: match[1].trim() });
        }
      };

      let reply: { text: string; model: string };
      try {
        reply = await queryExternalMainAgent({
          baseUrl: settings.externalBaseUrl,
          apiKey: extKey,
          model: routed.model,
          systemPrompt: `${settings.customPersona}${memDigest}${brevityNote}${mcpSummary}\nYou have tools to spin up background workers (research/builder/watcher/reminder), pin cards/widgets to The Workshop, save durable memories (explicit=false if inferred), run instant Windows quick actions, and call user-connected MCP Hub servers.`,
          prompt: effectivePrompt,
          imageBase64,
          history: payload.history,
          extraMcpTools: mcpHub.selectToolsForPrompt(effectivePrompt, 18),
          enabledPacks: settings.commandPacks,
          signal: extAbort.signal,
          onToken: (delta, fullText) => {
            sendToRenderer('aura:stream-delta', {
              delta,
              fullText,
              source: `External (${routed.tier}) • ${routed.model}`,
            });
            emitReadySentences(fullText);
          },
          toolExecutor: async (call) => {
          const a = call.args || {};
          if (mcpHub.hasTool(call.name)) {
            const toolDef = mcpHub.getTool(call.name);
            const label = toolDef ? `${toolDef.serverName} → ${toolDef.name}` : call.name;
            if (toolDef?.requiresConfirmation && settingsStore.getRaw().antigravityApproval === 'ask') {
              const decision = await liveManager.requestUserApproval(
                `Allow ${label} with ${JSON.stringify(a).slice(0, 180)}?`,
                'fast'
              );
              if (decision === 'cancel') {
                sendToRenderer('aura:chat', {
                  role: 'system',
                  text: `Cancelled MCP action: ${label}`,
                  source: 'Safety Gate',
                });
                return { ok: false, cancelledByUser: true };
              }
            }
            const mcpRes = await mcpHub.callTool(call.name, a);
            const firstImg = mcpRes.images?.[0];
            if (firstImg) {
              const imageDataUrl = `data:${firstImg.mimeType};base64,${firstImg.data}`;
              sendToRenderer('aura:visual', {
                kind: 'image',
                title: label,
                caption: mcpRes.output.slice(0, 180),
                src: imageDataUrl,
                durationSec: settings.mediaAutoCollapseSec,
              });
            }
            activityLog.record({
              level: mcpRes.ok ? 'info' : 'warn',
              category: 'action',
              source: `MCP • ${label}`,
              summary: mcpRes.output.slice(0, 200),
            });
            return { ok: mcpRes.ok, output: mcpRes.output, imageAttached: Boolean(firstImg) };
          }
          if (call.name === 'spawn_background_agent') {
            const kind =
              a.kind === 'builder' || a.kind === 'watcher' || a.kind === 'reminder'
                ? a.kind
                : 'research';
            const rec = agentManager.create({
              kind,
              title: String(a.title || a.prompt || 'Background Agent'),
              prompt: String(a.prompt || a.title || ''),
              intervalMinutes: typeof a.intervalMinutes === 'number' ? a.intervalMinutes : undefined,
              delayMinutes: typeof a.delayMinutes === 'number' ? a.delayMinutes : undefined,
              useLocalQwen: Boolean(a.useLocalQwen),
            });
            sendToRenderer('aura:chat', {
              role: 'system',
              text: `Started background ${rec.kind} agent: "${rec.title}"`,
              source: 'Background Agents',
            });
            return { ok: true, id: rec.id, title: rec.title, model: rec.modelUsed };
          }
          if (call.name === 'pin_to_workshop') {
            const card = warRoom.pinCard({
              kind: (a.kind as WarRoomCardKind) || 'html',
              title: String(a.title || 'Pinned Card'),
              content: String(a.content || ''),
              boardName: a.boardName ? String(a.boardName) : undefined,
            });
            warRoom.open();
            sendToRenderer('aura:chat', {
              role: 'system',
              text: `Pinned "${card.title}" to The Workshop.`,
              source: 'The Workshop',
            });
            return { ok: true, cardId: card.id };
          }
          if (call.name === 'remember_memory') {
            const isSuggested = a.explicit === false;
            const saved = memoryStore.upsert({
              title: String(a.title || 'Note'),
              category: (a.category as MemoryCategory) || 'note',
              details: String(a.details || ''),
              status: isSuggested ? 'suggested' : 'confirmed',
            });
            sendToRenderer('aura:chat', {
              role: 'system',
              text: isSuggested
                ? `Suggested memory [${saved.category}]: "${saved.title}" — ${saved.details}`
                : `Saved memory [${saved.category}]: "${saved.title}"`,
              source: isSuggested ? 'Memory Suggestion' : 'Persistent Memory',
              memorySuggestionId: isSuggested ? saved.id : undefined,
            });
            return { ok: true, id: saved.id, status: saved.status };
          }
          if (call.name === 'system_quick_action') {
            const res = await runQuickSystemAction(
              String(a.action || '') as QuickActionKind,
              a.value !== undefined ? String(a.value) : undefined
            );
            activityLog.record({
              level: res.ok ? 'info' : 'warn',
              category: 'action',
              source: `Tool • ${String(a.action || '')}`,
              summary: res.message,
            });
            return { ok: res.ok, message: res.message };
          }
          if (call.name === 'search_live_web') {
            const q = String(a.query || prompt);
            const wantsDeals = /\b(deal|deals|discount|sale|slickdeals)\b/i.test(q);
            const [ddg, sd] = await Promise.all([
              searchDuckDuckGoFree(q),
              wantsDeals ? searchSlickdealsFree(q) : Promise.resolve({ contextText: '', sources: [] }),
            ]);
            extWebSources = [...extWebSources, ...sd.sources, ...ddg.sources].slice(0, 6);
            return {
              ok: true,
              results: [sd.contextText, ddg.contextText].filter(Boolean).join('\n\n') || 'No results found.',
            };
          }
          if (call.name === 'generate_image') {
            const imgRes = await generateCustomImage({
              apiKey: settingsStore.getGeminiApiKey(),
              prompt: String(a.prompt || prompt),
              aspectRatio: typeof a.aspectRatio === 'string' ? a.aspectRatio : '16:9',
              preferHighPrecision: settings.preferHighPrecisionImage,
              saveDir: settings.imageSaveDir,
              externalConfig: { baseUrl: settings.externalBaseUrl, apiKey: extKey },
            });
            sendToRenderer('aura:metric', { type: 'image', amount: 1 });
            sendToRenderer('aura:visual', {
              kind: 'image',
              title: String(a.prompt || 'Generated Image').slice(0, 64),
              caption: `Generated via ${imgRes.modelUsed}`,
              src: imgRes.dataUrl,
              filePath: imgRes.filePath,
            });
            return { ok: true, modelUsed: imgRes.modelUsed, filePath: imgRes.filePath };
          }
          if (call.name === 'control_desktop') {
            const taskStr = String(a.task || prompt);
            sendToRenderer('aura:pc-active', true);
            try {
              const out = await runExternalDesktopAgent({
                baseUrl: settings.externalBaseUrl,
                apiKey: extKey,
                model: settings.externalDesktopModel || settings.externalModel || 'anthropic/claude-sonnet-4',
                task: taskStr,
                mouseGrabAbort: settings.mouseGrabAbort !== false,
                preferUiaFirst: settings.preferUiaFirst !== false,
                includeLearnedSkills: settings.learnedSkillsEnabled !== false,
                onProgress: (stepMsg) => {
                  sendToRenderer('aura:status', stepMsg);
                  sendToRenderer('aura:chat', { role: 'system', text: stepMsg, source: 'Desktop Control' });
                },
              });
              if (settings.learnedSkillsEnabled !== false && out.status === 'completed' && out.toolTrace && out.toolTrace.length >= 2) {
                const draft = distillSkillDraftFromTrace(taskStr, out.toolTrace);
                if (draft) sendToRenderer('aura:skill-proposal', draft);
              }
              sendToRenderer('aura:metric', { type: 'pc-task', amount: 1 });
              return { ok: out.status === 'completed', summary: out.summary, tier: out.tierUsed };
            } finally {
              sendToRenderer('aura:pc-active', false);
            }
          }
          return { ok: false, error: 'Unknown tool' };
        },
      });
      } catch (extErr) {
        if (extAbort.signal.aborted) {
          intentClassifier.recordCorrection(effectivePrompt, 'fast');
          const fastFallback = settings.externalFastModel || 'openrouter/free';
          sendToRenderer('aura:status', `Switching to instant reply (${fastFallback})…`);
          reply = await queryExternalMainAgent({
            baseUrl: settings.externalBaseUrl,
            apiKey: extKey,
            model: fastFallback,
            systemPrompt: `${settings.customPersona}${memDigest}${brevityNote}`,
            prompt: effectivePrompt,
            history: payload.history,
            onToken: (delta, fullText) => {
              sendToRenderer('aura:stream-delta', {
                delta,
                fullText,
                source: `External (Fast Answer) • ${fastFallback}`,
              });
              emitReadySentences(fullText);
            },
          });
        } else {
          throw extErr;
        }
      } finally {
        if (activeExternalAbort === extAbort) activeExternalAbort = null;
        sendToRenderer('aura:deep-think-active', { active: false });
      }
      // Flush any final unspoken sentence tail for streaming TTS
      const tail = reply.text.slice(spokenUpTo).trim();
      if (tail && spokenUpTo > 0) {
        sendToRenderer('aura:stream-tts-sentence', { sentence: tail });
      }

      let finalText = reply.text;
      if (copyBackToClipboard && finalText && !finalText.startsWith('(No response')) {
        clipboard.writeText(finalText.trim());
        activityLog.record({
          level: 'info',
          category: 'action',
          source: 'Smart Clipboard',
          summary: `Copied transformed text back to clipboard (${finalText.length} chars)`,
        });
        finalText = `${finalText}\n\n📋 Copied clean text back to your clipboard!`;
      }

      sendToRenderer('aura:metric', { type: 'deep-think', amount: 1 });
      activityLog.record({
        level: 'info',
        category: 'message',
        source: `External (${routed.tier}) • ${reply.model}`,
        summary: `Replied in ${Date.now() - t0}ms: ${finalText.slice(0, 200)}`,
        detail: finalText,
      });
      return {
        text: finalText,
        source: extWebSources.length
          ? `External (${routed.tier}) • ${reply.model} + $0 Web`
          : `External (${routed.tier}) • ${reply.model}`,
        routedTo: 'external',
        imageDataUrl: shotDataUrl,
        links: extWebSources.length ? extWebSources : undefined,
      };
    }
  );

  ipcMain.handle(
    'antigravity:handoff',
    async (_e, payload: { task: string; complexity?: 'fast' | 'advanced' }) => {
      const settings = settingsStore.getRaw();
      const apiKey = settingsStore.getGeminiApiKey();
      const extKey = settingsStore.getExternalApiKey();
      const hasExt = Boolean(extKey && settings.externalProvider !== 'none');
      const complexity = payload.complexity || 'fast';

      const tryExternalPc = async () => {
        sendToRenderer('aura:pc-active', true);
        try {
          const out = await runExternalDesktopAgent({
            baseUrl: settings.externalBaseUrl,
            apiKey: extKey,
            model: settings.externalDesktopModel || settings.externalModel || 'anthropic/claude-sonnet-4',
            task: payload.task,
            mouseGrabAbort: settings.mouseGrabAbort !== false,
            preferUiaFirst: settings.preferUiaFirst !== false,
            includeLearnedSkills: settings.learnedSkillsEnabled !== false,
            onProgress: (stepMsg) => {
              sendToRenderer('aura:status', stepMsg);
              sendToRenderer('aura:chat', { role: 'system', text: stepMsg, source: 'Desktop Control' });
            },
          });
          if (settings.learnedSkillsEnabled !== false && out.status === 'completed' && out.toolTrace && out.toolTrace.length >= 2) {
            const draft = distillSkillDraftFromTrace(payload.task, out.toolTrace);
            if (draft) sendToRenderer('aura:skill-proposal', draft);
          }
          sendToRenderer('aura:metric', { type: 'pc-task', amount: 1 });
          return out;
        } finally {
          sendToRenderer('aura:pc-active', false);
        }
      };

      if (settings.mode === 'external-api' && hasExt) {
        try {
          return await tryExternalPc();
        } catch (err) {
          recordError(String((err as Error)?.message || err), 'Desktop Control');
        }
      }

      if (apiKey) {
        sendToRenderer('aura:pc-active', true);
        try {
          const out = await runDirectDesktopAgent({
            apiKey,
            task: payload.task,
            complexity,
            preferredModel: settings.desktopAgentModel,
            mouseGrabAbort: settings.mouseGrabAbort !== false,
            preferUiaFirst: settings.preferUiaFirst !== false,
            includeLearnedSkills: settings.learnedSkillsEnabled !== false,
            onProgress: (stepMsg) => {
              sendToRenderer('aura:status', stepMsg);
              sendToRenderer('aura:chat', { role: 'system', text: stepMsg, source: 'Desktop Control' });
            },
          });
          if (settings.learnedSkillsEnabled !== false && out.status === 'completed' && out.toolTrace && out.toolTrace.length >= 2) {
            const draft = distillSkillDraftFromTrace(payload.task, out.toolTrace);
            if (draft) sendToRenderer('aura:skill-proposal', draft);
          }
          sendToRenderer('aura:metric', { type: 'pc-task', amount: 1 });
          return out;
        } catch (err) {
          const errMsg = String((err as Error)?.message || err);
          recordError(errMsg, 'Desktop Control');
          if (hasExt) {
            try {
              sendToRenderer('aura:status', 'Gemini PC control failed — failing over to OpenRouter…');
              return await tryExternalPc();
            } catch (extErr) {
              recordError(String((extErr as Error)?.message || extErr), 'Desktop Control');
            }
          }
          const fallback = await handoffToAntigravity({
            task: payload.task,
            complexity,
            command: settings.antigravityCommand,
          });
          return {
            ...fallback,
            summary: `${fallback.summary}\n(Direct Windows-MCP error: ${errMsg})`,
          };
        } finally {
          sendToRenderer('aura:pc-active', false);
        }
      }

      if (hasExt) {
        try {
          return await tryExternalPc();
        } catch (err) {
          recordError(String((err as Error)?.message || err), 'Desktop Control');
        }
      }

      return handoffToAntigravity({
        task: payload.task,
        complexity,
        command: settings.antigravityCommand,
      });
    }
  );

  ipcMain.handle(
    'offline:ask',
    async (
      _e,
      payload: {
        prompt: string;
        includeScreen?: boolean;
        history?: Array<{ role: 'user' | 'assistant'; text: string }>;
      }
    ) => {
      const settings = settingsStore.getRaw();
      const apiKey = settingsStore.getGeminiApiKey();
      const prompt = String(payload.prompt || '').trim();
      const lower = prompt.toLowerCase();
      const t0 = Date.now();
      activityLog.record({
        level: 'info',
        category: 'message',
        source: 'User → Local',
        summary: prompt,
      });

      // Universal <300ms ($0) Instant Fast-Path before calling Local Qwen4
      if (!payload.includeScreen) {
        const fast = await tryInstantFastPath(
          prompt,
          memoryStore.getProfile(),
          (patch) => memoryStore.updateProfile(patch),
          {
            timerManager,
            routines: settings.voiceRoutines,
            runAiStep: runRoutineAiStep,
            commandPacks: settings.commandPacks,
          }
        );
        if (fast.handled && fast.text) {
          activityLog.record({
            level: 'info',
            category: 'action',
            source: fast.source || 'Instant Action ($0)',
            summary: `Handled in ${Date.now() - t0}ms: ${fast.text}`,
          });
          return {
            text: fast.text,
            source: fast.source || 'Instant Action ($0)',
            routedTo: 'fast-path',
          };
        }
      }

      const extKey = settingsStore.getExternalApiKey();
      const hasExt = Boolean(extKey && settings.externalProvider !== 'none');
      const wantsPcControl =
        /\b(antigravity|take control|click on|control my screen|open steam|maximize|edit my file|run a script|install )\b/.test(
          lower
        );
      if (wantsPcControl && settings.commandPacks?.uiAutomation !== false && (apiKey || hasExt)) {
        const complexity = /\b(build|refactor|debug|architect|project|app)\b/.test(lower)
          ? 'advanced'
          : 'fast';
        sendToRenderer('aura:pc-active', true);
        try {
          const res = apiKey
            ? await runDirectDesktopAgent({
                apiKey,
                task: prompt,
                complexity,
                preferredModel: settings.desktopAgentModel,
                mouseGrabAbort: settings.mouseGrabAbort !== false,
                preferUiaFirst: settings.preferUiaFirst !== false,
                includeLearnedSkills: settings.learnedSkillsEnabled !== false,
                onProgress: (stepMsg) => {
                  sendToRenderer('aura:status', stepMsg);
                  sendToRenderer('aura:chat', { role: 'system', text: stepMsg, source: 'Desktop Control' });
                },
              })
            : await runExternalDesktopAgent({
                baseUrl: settings.externalBaseUrl,
                apiKey: extKey,
                model: settings.externalDesktopModel || settings.externalModel || 'anthropic/claude-sonnet-4',
                task: prompt,
                mouseGrabAbort: settings.mouseGrabAbort !== false,
                preferUiaFirst: settings.preferUiaFirst !== false,
                includeLearnedSkills: settings.learnedSkillsEnabled !== false,
                onProgress: (stepMsg) => {
                  sendToRenderer('aura:status', stepMsg);
                  sendToRenderer('aura:chat', { role: 'system', text: stepMsg, source: 'Desktop Control' });
                },
              });
          if (settings.learnedSkillsEnabled !== false && res.status === 'completed' && res.toolTrace && res.toolTrace.length >= 2) {
            const draft = distillSkillDraftFromTrace(prompt, res.toolTrace);
            if (draft) sendToRenderer('aura:skill-proposal', draft);
          }
          sendToRenderer('aura:metric', { type: 'pc-task', amount: 1 });
          return {
            text: res.summary,
            source: res.tierUsed,
            routedTo: 'antigravity',
            imageDataUrl: res.lastScreenshotDataUrl,
          };
        } finally {
          sendToRenderer('aura:pc-active', false);
        }
      }

      let effectivePrompt = prompt;
      if (settings.activeAppContext !== false) {
        const activeWin = await getActiveWindowTitle();
        if (activeWin) {
          effectivePrompt = `[Focused Windows App: ${activeWin}]\n${effectivePrompt}`;
        }
      }
      let freeWebSources: Array<{ title: string; url: string }> = [];
      let copyBackLocal = false;
      if (/\b(clipboard|what i copied|copied text)\b/.test(lower)) {
        const clip = readClipboardSnapshot();
        if (clip.text) {
          const wantsRewrite = /\b(fix|rewrite|grammar|proofread|polish|clean|bullet|shorten|translate|copy it back|put it back|reword|rephrase)\b/i.test(
            lower
          );
          if (wantsRewrite) {
            copyBackLocal = true;
            effectivePrompt = `${effectivePrompt}\n\n[User Clipboard Content]:\n${clip.text}\n\nReturn ONLY the clean transformed text with no intro or markdown fences.`;
          } else {
            effectivePrompt = `${effectivePrompt}\n\n[User Clipboard Content]:\n${clip.text}`;
          }
        }
      }

      // $0 Free Web Search for Local Qwen4 (no Gemini credits or LM Studio plugins needed!)
      const wantsFreeWeb =
        settings.localQwenWebSearch !== false &&
        /\b(search|look up|online|internet|latest|current|news|today|weather|price|cost|deal|deals|score|release date|who won|top 10)\b/.test(
          lower
        );
      if (wantsFreeWeb) {
        try {
          sendToRenderer('aura:status', 'Searching web ($0 DuckDuckGo for Local Qwen)…');
          const ddg = await searchDuckDuckGoFree(prompt);
          if (ddg.contextText) {
            freeWebSources = ddg.sources;
            effectivePrompt = `${effectivePrompt}\n\n[Live Web Search Snippets ($0 DuckDuckGo)]:\n${ddg.contextText}\n\nUse these live search results to give a concise, accurate answer.`;
          }
        } catch {
          // Graceful offline fallback if truly disconnected from the internet
        }
      }

      const autoLook =
        Boolean(payload.includeScreen) ||
        /\b(look at my screen|on my screen|check my screen|see my screen|read this error|what is on my screen)\b/.test(
          lower
        );

      let shotDataUrl: string | undefined;
      let imageBase64: string | undefined;
      if (autoLook) {
        const shot = await capturePrimaryScreen(768, 432, settings.monitorMode);
        imageBase64 = shot.base64Jpeg;
        shotDataUrl = shot.dataUrl;
      }

      const memDigest =
        settings.memoryAutoInject !== false ? memoryStore.buildCompactInjection(700) : '';
      const localPick = selectLocalModelForPrompt({
        prompt,
        fastModel: settings.lmStudioFastModel,
        heavyModel: settings.lmStudioModel,
        includeScreen: autoLook,
      });
      const reply = await queryLocalLmStudio({
        prompt: effectivePrompt,
        systemPrompt: `${settings.customPersona}${memDigest}`,
        imageBase64,
        baseUrl: settings.lmStudioBaseUrl,
        model: localPick.model,
        history: payload.history,
      });

      sendToRenderer('aura:metric', { type: 'qwen', amount: 1 });
      let localText = reply.text;
      if (copyBackLocal && localText && !localText.startsWith('(No response')) {
        clipboard.writeText(localText.trim());
        localText = `${localText}\n\n📋 Copied clean text back to your clipboard!`;
      }
      activityLog.record({
        level: 'info',
        category: 'message',
        source: `Local • ${reply.model}`,
        summary: `Replied in ${Date.now() - t0}ms: ${localText.slice(0, 200)}`,
        detail: localText,
      });

      return {
        text: localText,
        source: freeWebSources.length
          ? `Local ${reply.model} + $0 Web Search`
          : `Local ${reply.model} ($0)`,
        routedTo: 'lmstudio',
        imageDataUrl: shotDataUrl,
        links: freeWebSources.length ? freeWebSources : undefined,
      };
    }
  );

  // Local Learned Skills Library (Opt-in Playbooks — always user-approved before saving)
  ipcMain.handle('skills:list', () => listLearnedSkills());
  ipcMain.handle(
    'skills:save',
    (_e, payload: { id?: string; title: string; triggers: string[]; instructions: string; source?: 'distilled' | 'manual' | 'researched' }) => {
      const res = saveLearnedSkill(payload);
      if (res.ok && res.skill) {
        activityLog.record({
          level: 'info',
          category: 'action',
          source: 'Learned Skills',
          summary: `Saved learned skill "${res.skill.title}" (${res.skill.triggers.join(', ')})`,
        });
      }
      return res;
    }
  );
  ipcMain.handle('skills:delete', (_e, id: string) => deleteLearnedSkill(String(id || '')));
  ipcMain.handle('skills:research-draft', async (_e, topic: string) => {
    const cleanTopic = String(topic || '').trim();
    if (!cleanTopic) return { ok: false, error: 'Topic is required.' };
    const gemKey = settingsStore.getGeminiApiKey();
    const web = await searchLiveWeb({
      apiKey: gemKey || '',
      query: `${cleanTopic} keyboard shortcuts automation guide how to`,
    });
    const draft = distillSkillDraftFromTrace(
      cleanTopic,
      ['Search official shortcuts & CLI/URL triggers first', 'Prefer UIA_Scan + BatchActions over screenshots'],
      web.answer || ''
    );
    return draft ? { ok: true, proposal: draft } : { ok: false, error: 'Could not draft skill.' };
  });
}

app.on('web-contents-created', (_event, contents) => {
  contents.on('context-menu', (_e, params) => {
    const items: Electron.MenuItemConstructorOptions[] = [];
    if (params.isEditable) {
      items.push(
        { role: 'cut', enabled: params.editFlags.canCut },
        { role: 'copy', enabled: params.editFlags.canCopy },
        { role: 'paste', enabled: params.editFlags.canPaste },
        { role: 'pasteAndMatchStyle', label: 'Paste as Plain Text', enabled: params.editFlags.canPaste },
        { type: 'separator' },
        { role: 'selectAll', enabled: params.editFlags.canSelectAll }
      );
    } else if (params.selectionText && params.selectionText.trim().length > 0) {
      items.push({ role: 'copy' }, { role: 'selectAll' });
    }
    if (items.length > 0) {
      Menu.buildFromTemplate(items).popup();
    }
  });
});

app.whenReady().then(() => {
  activityLog = new ActivityLogStore();
  activityLog.record({
    level: 'info',
    category: 'system',
    source: 'Boot',
    summary: `Mr. Handy v${app.getVersion()} started (${os.platform()} ${os.release()})`,
  });
  settingsStore = new SettingsStore();
  applyStartupSetting(settingsStore.getRaw().launchAtStartup);
  overlayManager = new ScreenOverlayManager();
  agentManager = new BackgroundAgentManager(settingsStore);
  memoryStore = new MemoryStore();
  memoryReconciler = new BackgroundMemoryReconciler(memoryStore, settingsStore);
  memoryReconciler.on('reconciled', (ev: { action?: string; entry?: { title?: string } }) => {
    activityLog.record({
      level: 'info',
      category: 'system',
      source: 'Memory Reconciler',
      summary: `Background memory ${ev.action || 'UPDATED'}: ${ev.entry?.title || ''}`,
    });
  });
  warRoom = new WarRoomManager();
  timerManager = new TimerManager();
  mcpHub = new McpHubManager();
  mcpHub.syncServers(settingsStore.getDecryptedMcpServers());
  setSpotifyMcpRunner(async (query) => {
    const tools = mcpHub.listTools().filter(
      (t) => t.presetId === 'spotify' || /spotify/i.test(t.serverName)
    );
    if (!tools.length) return null;
    const playTool =
      tools.find((t) => /play/i.test(t.name) && !/playlist/i.test(t.name)) ||
      tools.find((t) => /search/i.test(t.name));
    if (!playTool) return null;
    const props = (playTool.inputSchema?.properties as Record<string, unknown>) || {};
    const argKey =
      'query' in props ? 'query' : 'q' in props ? 'q' : 'track' in props ? 'track' : 'name' in props ? 'name' : 'query';
    const res = await mcpHub.callTool(playTool.qualifiedName, { [argKey]: query });
    if (res.ok) {
      return { ok: true, message: `Playing "${query}" via Spotify MCP: ${res.output.slice(0, 160)}` };
    }
    return null;
  });
  companionBridge = new CompanionBridgeServer(
    settingsStore,
    memoryStore,
    timerManager,
    agentManager,
    warRoom,
    activityLog
  );
  companionBridge.on('updated', (st) => sendToRenderer('companion:updated', st));
  companionBridge.on('chat-synced', (entries) => sendToRenderer('companion:chat-synced', entries));
  companionBridge.on('file-received', (info) => sendToRenderer('companion:file-received', info));
  if (process.argv.includes('--companion-tunnel') || process.argv.includes('--companion-pair')) {
    void (async () => {
      await companionBridge.setEnabled(true);
      let tunnelUrl: string | undefined;
      let tunnelError: string | undefined;
      if (process.argv.includes('--companion-tunnel')) {
        const t = await companionBridge.startQuickTunnel();
        tunnelUrl = t.url;
        tunnelError = t.error;
      }
      const pair = process.argv.includes('--companion-pair') ? await companionBridge.generatePairingCode() : null;
      console.log(
        '[COMPANION_PAIR_READY] ' +
          JSON.stringify({
            tunnelUrl,
            tunnelError,
            code: pair?.code,
            expiresAt: pair?.expiresAt,
            urls: pair?.urls,
            qrPayload: pair?.qrPayload,
          })
      );
    })();
  }
  liveManager = new GeminiLiveManager(
    settingsStore,
    overlayManager,
    agentManager,
    memoryStore,
    warRoom,
    timerManager,
    mcpHub
  );
  globalPtt = new GlobalWindowsPtt();
  wakeWord = new LocalWakeWordEngine();
  wireLiveEvents();
  registerIpc();
  createWindow();
  setupTray();
  setTimeout(() => prewarmDesktopAgent(), 400);
  setTimeout(() => prewarmOfflineSpeech(), 1400);
  setTimeout(() => prewarmNeuralTts(), 2400);
  syncWakeWordSetting();

  // Silent non-intrusive GitHub Releases update check 6s after boot
  setTimeout(() => {
    const raw = settingsStore.getRaw();
    if (raw.autoCheckUpdates === false) return;
    void checkForGithubUpdate().then((res) => {
      if (res.ok && res.updateAvailable) {
        activityLog.record({
          level: 'info',
          category: 'system',
          source: 'Updater',
          summary: `New release found on boot: v${res.latestVersion} (installed v${res.currentVersion})`,
        });
        sendToRenderer('aura:update-available', res);
        if (raw.autoDownloadUpdates && res.downloadUrl) {
          void downloadGithubUpdate(
            {
              downloadUrl: res.downloadUrl,
              version: res.latestVersion,
              assetName: res.assetName,
            },
            (progress) => sendToRenderer('aura:update-progress', progress)
          );
        }
      }
    });
  }, 6000);

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('will-quit', () => {
  globalPtt?.stop();
  wakeWord?.stop();
  stopOfflineSpeech();
  stopNeuralTts();
  shutdownDesktopAgent();
  agentManager?.shutdown();
  warRoom?.shutdown();
  timerManager?.shutdown();
  companionBridge?.shutdown();
  mcpHub?.shutdown();
  overlayManager?.destroy();
  activityLog?.flushNow();
  flushPendingWritesSync();
});

app.on('window-all-closed', () => {
  liveManager?.disconnect();
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
