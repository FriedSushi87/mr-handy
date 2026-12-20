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
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { BackgroundAgentKind, BackgroundAgentManager } from './services/backgroundAgents';
import {
  abortDesktopAgent,
  prewarmDesktopAgent,
  runDirectDesktopAgent,
  shutdownDesktopAgent,
  steerDesktopAgent,
} from './services/desktopAgent';
import { ApprovalDecision, GeminiLiveManager } from './services/geminiLiveManager';
import { GlobalWindowsPtt } from './services/globalPtt';
import { askDeepThinker, generateCustomImage, searchLiveWeb } from './services/mediaAndSearch';
import {
  prewarmOfflineSpeech,
  stopOfflineSpeech,
  transcribeOfflinePcm16k,
} from './services/offlineSpeech';
import {
  prewarmNeuralTts,
  stopNeuralTts,
  synthesizeNeuralTts,
} from './services/neuralTts';
import { ScreenOverlayManager } from './services/overlayManager';
import { QuickActionKind, runQuickSystemAction, tryInstantFastPath } from './services/quickActions';
import {
  capturePrimaryScreen,
  captureSmartEyeFrame,
  fetchExternalModels,
  getActiveWindowTitle,
  handoffToAntigravity,
  listAvailableDisplays,
  queryExternalMainAgent,
  queryLocalLmStudio,
  readClipboardSnapshot,
  resetSmartEyeCache,
  searchDuckDuckGoFree,
  selectExternalModelForPrompt,
  testGeminiApiKey,
} from './services/router';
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
import { checkForGithubUpdate } from './services/updater';
import { LocalWakeWordEngine } from './services/wakeWord';
import { WarRoomCardKind, WarRoomManager } from './services/warRoomManager';

type WindowViewMode = 'orb' | 'media' | 'panel' | 'wizard';

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let settingsStore: SettingsStore;
let overlayManager: ScreenOverlayManager;
let agentManager: BackgroundAgentManager;
let liveManager: GeminiLiveManager;
let globalPtt: GlobalWindowsPtt;
let wakeWord: LocalWakeWordEngine;
let memoryStore: MemoryStore;
let warRoom: WarRoomManager;
let currentViewMode: WindowViewMode = 'orb';
const recentErrors: string[] = [];

function recordError(msg: string) {
  recentErrors.push(`[${new Date().toISOString()}] ${msg}`);
  if (recentErrors.length > 25) recentErrors.shift();
}

function getViewSize(mode: WindowViewMode): { width: number; height: number } {
  const raw = settingsStore.getRaw();
  if (mode === 'orb') {
    if (raw.avatarSize === 'small') return { width: 224, height: 212 };
    if (raw.avatarSize === 'large') return { width: 292, height: 282 };
    return { width: 260, height: 250 };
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

  mainWindow.setBounds({ x: nextX, y: nextY, width: target.width, height: target.height }, false);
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
    titleBarStyle: 'hidden',
    transparent: true,
    alwaysOnTop: true,
    resizable: false,
    thickFrame: false,
    roundedCorners: false,
    maximizable: false,
    minimizable: false,
    autoHideMenuBar: true,
    skipTaskbar: true,
    hasShadow: false,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  mainWindow.setMenu(null);
  mainWindow.setAlwaysOnTop(true, 'floating');
  mainWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });

  mainWindow.once('ready-to-show', () => {
    startGlobalPttWatcher();
  });

  const rendererPath = path.join(app.getAppPath(), 'renderer', 'index.html');
  void mainWindow.loadFile(rendererPath);

  mainWindow.on('moved', () => {
    if (!mainWindow || currentViewMode !== 'orb') return;
    const b = mainWindow.getBounds();
    settingsStore.update({ orbX: b.x, orbY: b.y });
  });

  mainWindow.on('closed', () => {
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
  liveManager.on('state', (s) => sendToRenderer('aura:state', s));
  liveManager.on('status', (m) => sendToRenderer('aura:status', m));
  liveManager.on('error', (e) => {
    recordError(String(e));
    sendToRenderer('aura:error', e);
  });
  liveManager.on('disconnected', (info) => sendToRenderer('aura:disconnected', info));
  liveManager.on('settings-updated', (s) => sendToRenderer('aura:settings-updated', s));
  liveManager.on('task-completed-offline', (p) => sendToRenderer('aura:task-completed-offline', p));
  liveManager.on('metric', (m) => sendToRenderer('aura:metric', m));
  liveManager.on('audio-out', (pcm) => sendToRenderer('aura:audio-out', pcm));
  liveManager.on('interrupted', () => sendToRenderer('aura:interrupted'));
  liveManager.on('chat', (entry) => sendToRenderer('aura:chat', entry));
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
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (!mainWindow.isVisible()) mainWindow.show();
      sendToRenderer('aura:wake-triggered', info);
    }
  });
  wakeWord.on('error', (errMsg: string) => {
    recordError(`WakeWord: ${errMsg}`);
  });
}

function registerIpc() {
  ipcMain.handle('window:set-view-mode', (_e, mode: WindowViewMode) => {
    setWindowViewMode(mode);
    return { mode };
  });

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
    return updated;
  });

  ipcMain.handle('system:check-update', () => checkForGithubUpdate());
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
    };
    clipboard.writeText(JSON.stringify(report, null, 2));
    return { ok: true };
  });

  // Persistent Chat History
  ipcMain.handle('history:load', () => settingsStore.loadHistory());
  ipcMain.handle('history:save', (_e, entries: PersistedChatEntry[]) => {
    settingsStore.saveHistory(entries);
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
    (_e, payload: { text: string; voice?: string }) =>
      synthesizeNeuralTts(payload?.text || '', payload?.voice)
  );

  ipcMain.handle('ai:deep-think', async (_e, question: string) => {
    const raw = settingsStore.getRaw();
    const apiKey = settingsStore.getGeminiApiKey();
    const useExternal = raw.deepThinkerModel === 'external' && raw.externalProvider !== 'none';
    if (!useExternal && !apiKey) {
      throw new Error('Gemini Studio API key is required for Deep Thinker.');
    }
    const res = await askDeepThinker({
      apiKey,
      question,
      model: raw.deepThinkerModel || 'gemini-4-carbon',
      externalConfig: {
        provider: raw.externalProvider,
        baseUrl: raw.externalBaseUrl,
        apiKey: settingsStore.getExternalApiKey(),
        model: raw.externalModel,
      },
    });
    sendToRenderer('aura:metric', { type: 'deep-think', amount: 1 });
    return res;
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

  ipcMain.handle('offline:transcribe-pcm', (_e, base64Pcm16k: string) =>
    transcribeOfflinePcm16k(base64Pcm16k)
  );

  ipcMain.handle('screen:capture-preview', () =>
    capturePrimaryScreen(1280, 720, settingsStore.getRaw().monitorMode)
  );

  ipcMain.handle(
    'media:generate-image',
    async (_e, payload: { prompt: string; aspectRatio?: string }) => {
      const apiKey = settingsStore.getGeminiApiKey();
      if (!apiKey) throw new Error('Gemini Studio API key is required for Nano Banana image generation.');
      const raw = settingsStore.getRaw();
      const res = await generateCustomImage({
        apiKey,
        prompt: payload.prompt,
        aspectRatio: payload.aspectRatio,
        preferHighPrecision: raw.preferHighPrecisionImage,
        saveDir: raw.imageSaveDir,
      });
      sendToRenderer('aura:metric', { type: 'image', amount: 1 });
      return res;
    }
  );

  ipcMain.handle('web:search', async (_e, query: string) => {
    const apiKey = settingsStore.getGeminiApiKey();
    if (!apiKey) throw new Error('Gemini Studio API key is required for Live Web Search.');
    const res = await searchLiveWeb({ apiKey, query });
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
      if (payload.boardName) warRoom.switchOrCreateBoard(payload.boardName);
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
  ipcMain.handle('warroom:clear', () => {
    warRoom.clear();
    return true;
  });

  // External Provider (OpenRouter / OpenAI / Custom) Model Fetcher & 3rd Main Mode
  ipcMain.handle(
    'external:fetch-models',
    async (_e, payload: { baseUrl: string; apiKey?: string }) => {
      const key = payload.apiKey?.trim() || settingsStore.getExternalApiKey();
      return fetchExternalModels(payload.baseUrl, key);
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

      // Universal <300ms ($0) Instant Fast-Path before calling External LLM
      if (!payload.includeScreen) {
        const fast = await tryInstantFastPath(prompt, memoryStore.getProfile(), (patch) =>
          memoryStore.updateProfile(patch)
        );
        if (fast.handled && fast.text) {
          return {
            text: fast.text,
            source: fast.source || 'Instant Action ($0)',
            routedTo: 'fast-path',
          };
        }
      }

      let effectivePrompt = prompt;

      if (settings.activeAppContext !== false) {
        const activeWin = await getActiveWindowTitle();
        if (activeWin) {
          effectivePrompt = `[Focused Windows App: ${activeWin}]\n${effectivePrompt}`;
        }
      }
      if (/\b(clipboard|what i copied|copied text)\b/.test(lower)) {
        const clip = readClipboardSnapshot();
        if (clip.text) {
          effectivePrompt = `${effectivePrompt}\n\n[User Clipboard Content]:\n${clip.text}`;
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
        smartModel: settings.externalModel,
        autoRoute: settings.externalAutoRoute !== false,
        includeScreen: autoLook,
      });

      const reply = await queryExternalMainAgent({
        baseUrl: settings.externalBaseUrl,
        apiKey: extKey,
        model: routed.model,
        systemPrompt: `${settings.customPersona}${memDigest}${brevityNote}\nYou have tools to spin up background workers (research/builder/watcher/reminder), pin cards/widgets to The Workshop, save durable memories (explicit=false if inferred), and run instant Windows quick actions.`,
        prompt: effectivePrompt,
        imageBase64,
        history: payload.history,
        toolExecutor: async (call) => {
          const a = call.args || {};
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
            return { ok: res.ok, message: res.message };
          }
          return { ok: false, error: 'Unknown tool' };
        },
      });

      sendToRenderer('aura:metric', { type: 'deep-think', amount: 1 });
      return {
        text: reply.text,
        source: `External (${routed.tier}) • ${reply.model}`,
        routedTo: 'external',
        imageDataUrl: shotDataUrl,
      };
    }
  );

  ipcMain.handle(
    'antigravity:handoff',
    async (_e, payload: { task: string; complexity?: 'fast' | 'advanced' }) => {
      const settings = settingsStore.getRaw();
      const apiKey = settingsStore.getGeminiApiKey();
      const complexity = payload.complexity || 'fast';

      if (apiKey) {
        sendToRenderer('aura:pc-active', true);
        try {
          const out = await runDirectDesktopAgent({
            apiKey,
            task: payload.task,
            complexity,
            preferredModel: settings.desktopAgentModel,
            mouseGrabAbort: settings.mouseGrabAbort !== false,
            onProgress: (stepMsg) => {
              sendToRenderer('aura:status', stepMsg);
              sendToRenderer('aura:chat', { role: 'system', text: stepMsg, source: 'Desktop Control' });
            },
          });
          sendToRenderer('aura:metric', { type: 'pc-task', amount: 1 });
          return out;
        } catch (err) {
          recordError(String((err as Error)?.message || err));
          const fallback = await handoffToAntigravity({
            task: payload.task,
            complexity,
            command: settings.antigravityCommand,
          });
          return {
            ...fallback,
            summary: `${fallback.summary}\n(Direct Windows-MCP error: ${String((err as Error)?.message || err)})`,
          };
        } finally {
          sendToRenderer('aura:pc-active', false);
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

      // Universal <300ms ($0) Instant Fast-Path before calling Local Qwen4
      if (!payload.includeScreen) {
        const fast = await tryInstantFastPath(prompt, memoryStore.getProfile(), (patch) =>
          memoryStore.updateProfile(patch)
        );
        if (fast.handled && fast.text) {
          return {
            text: fast.text,
            source: fast.source || 'Instant Action ($0)',
            routedTo: 'fast-path',
          };
        }
      }

      const wantsPcControl =
        /\b(antigravity|take control|click on|control my screen|open steam|maximize|edit my file|run a script|install )\b/.test(
          lower
        );
      if (wantsPcControl && apiKey) {
        const complexity = /\b(build|refactor|debug|architect|project|app)\b/.test(lower)
          ? 'advanced'
          : 'fast';
        const res = await runDirectDesktopAgent({
          apiKey,
          task: prompt,
          complexity,
          preferredModel: settings.desktopAgentModel,
          onProgress: (stepMsg) => {
            sendToRenderer('aura:status', stepMsg);
            sendToRenderer('aura:chat', { role: 'system', text: stepMsg, source: 'Desktop Control' });
          },
        });
        sendToRenderer('aura:metric', { type: 'pc-task', amount: 1 });
        return {
          text: res.summary,
          source: res.tierUsed,
          routedTo: 'antigravity',
          imageDataUrl: res.lastScreenshotDataUrl,
        };
      }

      let effectivePrompt = prompt;
      if (settings.activeAppContext !== false) {
        const activeWin = await getActiveWindowTitle();
        if (activeWin) {
          effectivePrompt = `[Focused Windows App: ${activeWin}]\n${effectivePrompt}`;
        }
      }
      let freeWebSources: Array<{ title: string; url: string }> = [];
      if (/\b(clipboard|what i copied|copied text)\b/.test(lower)) {
        const clip = readClipboardSnapshot();
        if (clip.text) {
          effectivePrompt = `${prompt}\n\n[User Clipboard Content]:\n${clip.text}`;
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
      const reply = await queryLocalLmStudio({
        prompt: effectivePrompt,
        systemPrompt: `${settings.customPersona}${memDigest}`,
        imageBase64,
        baseUrl: settings.lmStudioBaseUrl,
        model: settings.lmStudioModel,
        history: payload.history,
      });

      sendToRenderer('aura:metric', { type: 'qwen', amount: 1 });

      return {
        text: reply.text,
        source: freeWebSources.length
          ? `Local ${reply.model} + $0 Web Search`
          : `Local ${reply.model} ($0)`,
        routedTo: 'lmstudio',
        imageDataUrl: shotDataUrl,
        links: freeWebSources.length ? freeWebSources : undefined,
      };
    }
  );
}

app.whenReady().then(() => {
  settingsStore = new SettingsStore();
  applyStartupSetting(settingsStore.getRaw().launchAtStartup);
  overlayManager = new ScreenOverlayManager();
  agentManager = new BackgroundAgentManager(settingsStore);
  memoryStore = new MemoryStore();
  warRoom = new WarRoomManager();
  liveManager = new GeminiLiveManager(settingsStore, overlayManager, agentManager, memoryStore, warRoom);
  globalPtt = new GlobalWindowsPtt();
  wakeWord = new LocalWakeWordEngine();
  wireLiveEvents();
  registerIpc();
  createWindow();
  setupTray();
  prewarmOfflineSpeech();
  prewarmNeuralTts();
  prewarmDesktopAgent();
  syncWakeWordSetting();

  // Silent non-intrusive GitHub Releases update check 6s after boot
  setTimeout(() => {
    void checkForGithubUpdate().then((res) => {
      if (res.ok && res.updateAvailable) {
        sendToRenderer('aura:update-available', res);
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
  overlayManager?.destroy();
});

app.on('window-all-closed', () => {
  liveManager?.disconnect();
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
