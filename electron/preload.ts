import { contextBridge, ipcRenderer, webUtils } from 'electron';

export type WindowViewMode = 'orb' | 'media' | 'panel' | 'wizard';
export type ApprovalDecision = 'approve' | 'auto' | 'cancel';

const api = {
  // Window layout, dragging & frameless custom resize
  setViewMode: (mode: WindowViewMode) => ipcRenderer.invoke('window:set-view-mode', mode),
  setOrbExtraHeight: (extraPx: number) => ipcRenderer.send('window:set-orb-extra-height', extraPx),
  setIgnoreMouseEvents: (ignore: boolean) => ipcRenderer.send('window:set-ignore-mouse', Boolean(ignore)),
  moveWindowBy: (dx: number, dy: number) => ipcRenderer.send('window:move-by', { dx, dy }),
  resizeWindowBy: (dw: number, dh: number) => ipcRenderer.send('window:resize-by', { dw, dh }),
  commitWindowSize: () => ipcRenderer.send('window:commit-size'),
  minimizeToTray: () => ipcRenderer.invoke('window:hide'),
  quitApp: () => ipcRenderer.invoke('app:quit'),
  getAppVersion: () => ipcRenderer.invoke('app:get-version'),

  // Settings, Hotkeys, Displays, History, Diagnostics & Setup Wizard
  getSettings: () => ipcRenderer.invoke('settings:get'),
  updateSettings: (patch: Record<string, unknown>) => ipcRenderer.invoke('settings:update', patch),
  getHotkeyStatus: () => ipcRenderer.invoke('system:get-hotkey-status'),
  listDisplays: () => ipcRenderer.invoke('system:list-displays'),
  pickFolder: (defaultPath?: string) => ipcRenderer.invoke('system:pick-folder', defaultPath),
  scanSystem: () => ipcRenderer.invoke('system:scan'),
  testGeminiKey: (apiKey?: string) => ipcRenderer.invoke('system:test-gemini-key', apiKey),
  openExternal: (url: string) => ipcRenderer.invoke('system:open-external', url),
  showInFolder: (filePath: string) => ipcRenderer.invoke('system:show-in-folder', filePath),
  launchExe: (exePath: string) => ipcRenderer.invoke('system:launch-exe', exePath),
  startLmStudioServer: () => ipcRenderer.invoke('system:start-lmstudio-server'),
  installHandy: () => ipcRenderer.invoke('system:install-handy'),
  installWindowsMcp: () => ipcRenderer.invoke('system:install-windows-mcp'),
  copyDebugReport: (extra: Record<string, unknown>) =>
    ipcRenderer.invoke('system:copy-debug-report', extra),
  checkForUpdate: () => ipcRenderer.invoke('system:check-update'),
  downloadUpdate: (payload: { downloadUrl: string; version: string; assetName?: string }) =>
    ipcRenderer.invoke('system:download-update', payload),
  installDownloadedUpdate: () => ipcRenderer.invoke('system:install-update'),
  wakeSetPaused: (paused: boolean) => ipcRenderer.send('wake:set-paused', Boolean(paused)),
  loadHistory: () => ipcRenderer.invoke('history:load'),
  saveHistory: (entries: Array<Record<string, unknown>>) =>
    ipcRenderer.invoke('history:save', entries),
  clearHistory: () => ipcRenderer.invoke('history:clear'),
  readClipboard: () => ipcRenderer.invoke('clipboard:read'),

  // Gemini 4 Live session
  liveConnect: () => ipcRenderer.invoke('live:connect'),
  liveDisconnect: () => ipcRenderer.invoke('live:disconnect'),
  liveActivityStart: () => ipcRenderer.send('live:activity-start'),
  liveActivityEnd: () => ipcRenderer.send('live:activity-end'),
  liveMuteTurn: () => ipcRenderer.send('live:mute-turn'),
  liveSendAudio: (base64Pcm16k: string) => ipcRenderer.send('live:audio-in', base64Pcm16k),
  liveSendAudioEnd: () => ipcRenderer.send('live:audio-end'),
  liveSendText: (text: string, options?: { silent?: boolean }) =>
    ipcRenderer.invoke('live:text', text, options),
  liveSendScreenFrame: () => ipcRenderer.invoke('live:send-screen-frame'),
  resolveApproval: (id: string, decision: ApprovalDecision) =>
    ipcRenderer.invoke('live:resolve-approval', { id, decision }),
  askDeepThinkerDirect: (question: string) => ipcRenderer.invoke('ai:deep-think', question),

  // Offline local voice & Qwen4 + Piper Offline Neural TTS + MCP Hub + File Drop
  offlineTranscribePcm: (base64Pcm16k: string) =>
    ipcRenderer.invoke('offline:transcribe-pcm', base64Pcm16k),
  synthesizeNeuralTts: (payload: { text: string; voice?: string; engine?: string; speed?: number }) =>
    ipcRenderer.invoke('tts:synthesize', payload),
  getPiperVoiceStatus: () => ipcRenderer.invoke('tts:piper-status'),
  downloadPiperVoice: () => ipcRenderer.invoke('tts:piper-download'),
  onPiperDownloadProgress: (cb: (p: Record<string, unknown>) => void) => {
    if (typeof cb !== 'function') return () => {};
    const handler = (_e: Electron.IpcRendererEvent, p: Record<string, unknown>) => cb(p);
    ipcRenderer.on('tts:piper-progress', handler);
    return () => ipcRenderer.removeListener('tts:piper-progress', handler);
  },
  listMcpServers: () => ipcRenderer.invoke('mcp:list-status'),
  listMcpPresets: () => ipcRenderer.invoke('mcp:presets'),
  setupMcpGuided: (presetId: string) => ipcRenderer.invoke('mcp:setup-guided', { presetId }),
  reconnectMcpServers: () => ipcRenderer.invoke('mcp:reconnect'),
  prewarmUia: () => ipcRenderer.invoke('uia:prewarm'),
  answerNow: () => ipcRenderer.invoke('aura:answer-now'),
  recordRouterFeedback: (prompt: string, intent: string) =>
    ipcRenderer.invoke('router:record-feedback', { prompt, intent }),
  getAndroidStatus: () => ipcRenderer.invoke('android:status'),
  connectAndroidWireless: (payload: { address: string; pairingCode?: string; pairAddress?: string }) =>
    ipcRenderer.invoke('android:connect-wireless', payload),
  toggleAndroidMcp: (enable: boolean) => ipcRenderer.invoke('android:toggle-mcp', Boolean(enable)),
  getCompanionStatus: () => ipcRenderer.invoke('companion:status'),
  setCompanionEnabled: (enable: boolean) => ipcRenderer.invoke('companion:set-enabled', Boolean(enable)),
  setCompanionShareKeys: (enable: boolean) => ipcRenderer.invoke('companion:set-share-keys', Boolean(enable)),
  setCompanionNamedTunnel: (payload: { token: string; hostname: string }) =>
    ipcRenderer.invoke('companion:set-named-tunnel', payload),
  sendFileToPhone: (filePath: string) => ipcRenderer.invoke('companion:send-file-to-phone', filePath),
  pickFileForChat: () => ipcRenderer.invoke('files:pick-file'),
  savePastedFile: (payload: { filename: string; dataBase64: string }) =>
    ipcRenderer.invoke('files:save-pasted', payload),
  generateCompanionPairCode: () => ipcRenderer.invoke('companion:pair-code'),
  revokeCompanionDevice: (deviceId: string) => ipcRenderer.invoke('companion:revoke', deviceId),
  startCompanionTunnel: () => ipcRenderer.invoke('companion:tunnel-start'),
  stopCompanionTunnel: () => ipcRenderer.invoke('companion:tunnel-stop'),
  onCompanionUpdated: (cb: (status: Record<string, unknown>) => void) => {
    if (typeof cb !== 'function') return () => {};
    const handler = (_e: Electron.IpcRendererEvent, st: Record<string, unknown>) => cb(st);
    ipcRenderer.on('companion:updated', handler);
    return () => ipcRenderer.removeListener('companion:updated', handler);
  },
  onCompanionChatSynced: (cb: (entries: Array<Record<string, unknown>>) => void) => {
    if (typeof cb !== 'function') return () => {};
    const handler = (_e: Electron.IpcRendererEvent, list: Array<Record<string, unknown>>) => cb(list);
    ipcRenderer.on('companion:chat-synced', handler);
    return () => ipcRenderer.removeListener('companion:chat-synced', handler);
  },
  onCompanionFileReceived: (cb: (info: Record<string, unknown>) => void) => {
    if (typeof cb !== 'function') return () => {};
    const handler = (_e: Electron.IpcRendererEvent, info: Record<string, unknown>) => cb(info);
    ipcRenderer.on('companion:file-received', handler);
    return () => ipcRenderer.removeListener('companion:file-received', handler);
  },
  onMcpUpdated: (cb: (list: Array<Record<string, unknown>>) => void) => {
    if (typeof cb !== 'function') return () => {};
    const handler = (_e: Electron.IpcRendererEvent, list: Array<Record<string, unknown>>) => cb(list);
    ipcRenderer.on('mcp:updated', handler);
    return () => ipcRenderer.removeListener('mcp:updated', handler);
  },
  analyzeDroppedFile: (payload: { filePath: string; instruction?: string }) =>
    ipcRenderer.invoke('files:analyze-dropped', payload),
  getPathForFile: (file: File) => {
    try {
      return webUtils.getPathForFile(file) || '';
    } catch {
      return '';
    }
  },
  askOfflineLocal: (payload: {
    prompt: string;
    includeScreen?: boolean;
    history?: Array<{ role: 'user' | 'assistant'; text: string }>;
  }) => ipcRenderer.invoke('offline:ask', payload),
  captureScreenPreview: () => ipcRenderer.invoke('screen:capture-preview'),
  triggerAntigravity: (payload: { task: string; complexity?: 'fast' | 'advanced' }) =>
    ipcRenderer.invoke('antigravity:handoff', payload),
  generateImageDirect: (payload: { prompt: string; aspectRatio?: string }) =>
    ipcRenderer.invoke('media:generate-image', payload),
  searchWebDirect: (query: string) => ipcRenderer.invoke('web:search', query),
  annotateScreenDirect: (instruction: string) => ipcRenderer.invoke('overlay:annotate', instruction),
  clearScreenAnnotations: () => ipcRenderer.invoke('overlay:clear'),
  steerDesktopAgent: (instruction: string) => ipcRenderer.invoke('desktop:steer', instruction),
  abortDesktopAgent: () => ipcRenderer.invoke('desktop:abort'),
  listAgents: () => ipcRenderer.invoke('agents:list'),
  createAgent: (payload: {
    title: string;
    prompt: string;
    kind: 'research' | 'builder' | 'watcher' | 'reminder';
    intervalMinutes?: number;
    delayMinutes?: number;
    useLocalQwen?: boolean;
  }) => ipcRenderer.invoke('agents:create', payload),
  runAgentNow: (id: string) => ipcRenderer.invoke('agents:run-now', id),
  retryAgentSmarter: (id?: string, feedback?: string) =>
    ipcRenderer.invoke('agents:retry-smarter', { id, feedback }),
  toggleAgentPause: (id: string) => ipcRenderer.invoke('agents:toggle-pause', id),
  removeAgent: (id: string) => ipcRenderer.invoke('agents:remove', id),

  // Persistent Memory Manager & User Profile Defaults
  listMemories: () => ipcRenderer.invoke('memory:list'),
  getUserProfile: () => ipcRenderer.invoke('memory:get-profile'),
  updateUserProfile: (patch: Record<string, string>) =>
    ipcRenderer.invoke('memory:update-profile', patch),
  upsertMemory: (payload: { id?: string; title: string; category?: string; details: string }) =>
    ipcRenderer.invoke('memory:upsert', payload),
  approveMemory: (id: string) => ipcRenderer.invoke('memory:approve', id),
  removeMemory: (idOrTitle: string) => ipcRenderer.invoke('memory:remove', idOrTitle),
  openMemoryFolder: () => ipcRenderer.invoke('memory:open-folder'),
  onMemoryUpdated: (cb: () => void) => {
    const handler = () => cb();
    ipcRenderer.on('memory:updated', handler);
    return () => ipcRenderer.removeListener('memory:updated', handler);
  },

  // War Room Infinite Visual Canvas (Named Project Boards)
  warRoomOpen: (boardName?: string) => ipcRenderer.invoke('warroom:open', boardName),
  warRoomGetState: () => ipcRenderer.invoke('warroom:get-state'),
  warRoomList: () => ipcRenderer.invoke('warroom:list'),
  warRoomCreateBoard: (name: string) => ipcRenderer.invoke('warroom:create-board', name),
  warRoomSwitchBoard: (idOrName: string) => ipcRenderer.invoke('warroom:switch-board', idOrName),
  warRoomDeleteBoard: (id: string) => ipcRenderer.invoke('warroom:delete-board', id),
  warRoomPin: (payload: { kind?: string; title: string; content: string; boardName?: string }) =>
    ipcRenderer.invoke('warroom:pin', payload),
  warRoomMove: (id: string, x: number, y: number) =>
    ipcRenderer.invoke('warroom:move', { id, x, y }),
  warRoomResize: (id: string, w: number, h: number) =>
    ipcRenderer.invoke('warroom:resize', { id, w, h }),
  warRoomUpdateCard: (id: string, content: string, title?: string) =>
    ipcRenderer.invoke('warroom:update-card', { id, content, title }),
  warRoomExport: () => ipcRenderer.invoke('warroom:export'),
  warRoomOpenBuilds: () => ipcRenderer.invoke('warroom:open-builds'),
  warRoomRemove: (id: string) => ipcRenderer.invoke('warroom:remove', id),
  warRoomClear: () => ipcRenderer.invoke('warroom:clear'),

  // External Provider Main Mode & Model Fetcher
  fetchExternalModels: (baseUrl: string, apiKey?: string) =>
    ipcRenderer.invoke('external:fetch-models', { baseUrl, apiKey }),
  recommendExternalModels: (payload: { baseUrl: string; apiKey?: string; candidates: unknown[] }) =>
    ipcRenderer.invoke('external:recommend-models', payload),
  askExternal: (payload: {
    prompt: string;
    includeScreen?: boolean;
    history?: Array<{ role: 'user' | 'assistant'; text: string }>;
  }) => ipcRenderer.invoke('external:ask', payload),

  // Local Learned Skills Library (Opt-in Playbooks)
  listLearnedSkills: () => ipcRenderer.invoke('skills:list'),
  saveLearnedSkill: (payload: { id?: string; title: string; triggers: string[]; instructions: string; source?: string }) =>
    ipcRenderer.invoke('skills:save', payload),
  deleteLearnedSkill: (id: string) => ipcRenderer.invoke('skills:delete', id),
  researchAndDraftSkill: (topic: string) => ipcRenderer.invoke('skills:research-draft', topic),
  onSkillProposal: (cb: (proposal: Record<string, unknown>) => void) => {
    const handler = (_e: Electron.IpcRendererEvent, p: Record<string, unknown>) => cb(p);
    ipcRenderer.on('aura:skill-proposal', handler);
    return () => ipcRenderer.removeListener('aura:skill-proposal', handler);
  },
  onStreamDelta: (cb: (ev: { delta: string; fullText: string; source?: string }) => void) => {
    const handler = (_e: Electron.IpcRendererEvent, ev: { delta: string; fullText: string; source?: string }) => cb(ev);
    ipcRenderer.on('aura:stream-delta', handler);
    return () => ipcRenderer.removeListener('aura:stream-delta', handler);
  },

  // Timers & Custom Voice Routines
  listTimers: () => ipcRenderer.invoke('timers:list'),
  cancelTimer: (idOrLabel?: string) => ipcRenderer.invoke('timers:cancel', idOrLabel),
  runVoiceRoutine: (triggerOrName: string) => ipcRenderer.invoke('routines:run', triggerOrName),

  // Internal Activity, Actions & Error Debug Logs
  listActivityLogs: (limit?: number) => ipcRenderer.invoke('logs:list', limit),
  clearActivityLogs: () => ipcRenderer.invoke('logs:clear'),
  openActivityLogFile: () => ipcRenderer.invoke('logs:open-file'),
  recordActivityLog: (payload: {
    level?: 'info' | 'warn' | 'error';
    category?: 'error' | 'voice' | 'action' | 'message' | 'system';
    source?: string;
    summary: string;
    detail?: string;
  }) => ipcRenderer.send('logs:record', payload),
  onActivityLogEntry: (cb: (entry: unknown) => void) => {
    const handler = (_e: Electron.IpcRendererEvent, entry: unknown) => cb(entry);
    ipcRenderer.on('logs:entry', handler);
    return () => ipcRenderer.removeListener('logs:entry', handler);
  },
  onActivityLogCleared: (cb: () => void) => {
    const handler = () => cb();
    ipcRenderer.on('logs:cleared', handler);
    return () => ipcRenderer.removeListener('logs:cleared', handler);
  },
  onWarRoomUpdated: (cb: (state: Record<string, unknown>) => void) => {
    const handler = (_e: Electron.IpcRendererEvent, state: Record<string, unknown>) => cb(state);
    ipcRenderer.on('warroom:updated', handler);
    return () => ipcRenderer.removeListener('warroom:updated', handler);
  },

  // Event listeners from main process
  onState: (cb: (state: string) => void) => {
    const handler = (_e: Electron.IpcRendererEvent, state: string) => cb(state);
    ipcRenderer.on('aura:state', handler);
    return () => ipcRenderer.removeListener('aura:state', handler);
  },
  onStatus: (cb: (msg: string) => void) => {
    const handler = (_e: Electron.IpcRendererEvent, msg: string) => cb(msg);
    ipcRenderer.on('aura:status', handler);
    return () => ipcRenderer.removeListener('aura:status', handler);
  },
  onError: (cb: (msg: string) => void) => {
    const handler = (_e: Electron.IpcRendererEvent, msg: string) => cb(msg);
    ipcRenderer.on('aura:error', handler);
    return () => ipcRenderer.removeListener('aura:error', handler);
  },
  onDisconnected: (cb: (info: { code?: number; reason?: string; isIdleTimeout?: boolean }) => void) => {
    const handler = (
      _e: Electron.IpcRendererEvent,
      info: { code?: number; reason?: string; isIdleTimeout?: boolean }
    ) => cb(info);
    ipcRenderer.on('aura:disconnected', handler);
    return () => ipcRenderer.removeListener('aura:disconnected', handler);
  },
  onSettingsUpdated: (cb: (settings: Record<string, unknown>) => void) => {
    const handler = (_e: Electron.IpcRendererEvent, s: Record<string, unknown>) => cb(s);
    ipcRenderer.on('aura:settings-updated', handler);
    return () => ipcRenderer.removeListener('aura:settings-updated', handler);
  },
  onTaskCompletedOffline: (cb: (payload: { summary: string }) => void) => {
    const handler = (_e: Electron.IpcRendererEvent, p: { summary: string }) => cb(p);
    ipcRenderer.on('aura:task-completed-offline', handler);
    return () => ipcRenderer.removeListener('aura:task-completed-offline', handler);
  },
  onMetric: (cb: (metric: { type: string; amount: number }) => void) => {
    const handler = (_e: Electron.IpcRendererEvent, m: { type: string; amount: number }) => cb(m);
    ipcRenderer.on('aura:metric', handler);
    return () => ipcRenderer.removeListener('aura:metric', handler);
  },
  onAudioOut: (cb: (base64Pcm24k: string) => void) => {
    const handler = (_e: Electron.IpcRendererEvent, data: string) => cb(data);
    ipcRenderer.on('aura:audio-out', handler);
    return () => ipcRenderer.removeListener('aura:audio-out', handler);
  },
  onInterrupted: (cb: () => void) => {
    const handler = () => cb();
    ipcRenderer.on('aura:interrupted', handler);
    return () => ipcRenderer.removeListener('aura:interrupted', handler);
  },
  onChat: (cb: (entry: Record<string, unknown>) => void) => {
    const handler = (_e: Electron.IpcRendererEvent, entry: Record<string, unknown>) => cb(entry);
    ipcRenderer.on('aura:chat', handler);
    return () => ipcRenderer.removeListener('aura:chat', handler);
  },
  onInterimTranscript: (cb: (entry: { role: string; text: string }) => void) => {
    const handler = (_e: Electron.IpcRendererEvent, entry: { role: string; text: string }) => cb(entry);
    ipcRenderer.on('aura:transcript-interim', handler);
    return () => ipcRenderer.removeListener('aura:transcript-interim', handler);
  },
  onVisual: (cb: (payload: Record<string, unknown>) => void) => {
    const handler = (_e: Electron.IpcRendererEvent, payload: Record<string, unknown>) => cb(payload);
    ipcRenderer.on('aura:visual', handler);
    return () => ipcRenderer.removeListener('aura:visual', handler);
  },
  onApprovalRequest: (cb: (req: { id: string; task: string; complexity: string }) => void) => {
    const handler = (
      _e: Electron.IpcRendererEvent,
      req: { id: string; task: string; complexity: string }
    ) => cb(req);
    ipcRenderer.on('aura:approval-request', handler);
    return () => ipcRenderer.removeListener('aura:approval-request', handler);
  },
  onOpenView: (cb: (mode: WindowViewMode) => void) => {
    const handler = (_e: Electron.IpcRendererEvent, mode: WindowViewMode) => cb(mode);
    ipcRenderer.on('aura:open-view', handler);
    return () => ipcRenderer.removeListener('aura:open-view', handler);
  },
  onPttDown: (cb: () => void) => {
    const handler = () => cb();
    ipcRenderer.on('aura:ptt-down', handler);
    return () => ipcRenderer.removeListener('aura:ptt-down', handler);
  },
  onPttUp: (cb: () => void) => {
    const handler = () => cb();
    ipcRenderer.on('aura:ptt-up', handler);
    return () => ipcRenderer.removeListener('aura:ptt-up', handler);
  },
  onPcActive: (cb: (active: boolean) => void) => {
    const handler = (_e: Electron.IpcRendererEvent, active: boolean) => cb(Boolean(active));
    ipcRenderer.on('aura:pc-active', handler);
    return () => ipcRenderer.removeListener('aura:pc-active', handler);
  },
  onAgentsUpdated: (cb: (list: Array<Record<string, unknown>>) => void) => {
    const handler = (_e: Electron.IpcRendererEvent, list: Array<Record<string, unknown>>) => cb(list);
    ipcRenderer.on('aura:agents-updated', handler);
    return () => ipcRenderer.removeListener('aura:agents-updated', handler);
  },
  onAgentCompleted: (
    cb: (payload: { agent: { title: string; kind: string }; summary: string }) => void
  ) => {
    const handler = (
      _e: Electron.IpcRendererEvent,
      payload: { agent: { title: string; kind: string }; summary: string }
    ) => cb(payload);
    ipcRenderer.on('aura:agent-completed', handler);
    return () => ipcRenderer.removeListener('aura:agent-completed', handler);
  },
  onWakeTriggered: (cb: (info: { phrase: string; confidence: number }) => void) => {
    const handler = (_e: Electron.IpcRendererEvent, info: { phrase: string; confidence: number }) =>
      cb(info);
    ipcRenderer.on('aura:wake-triggered', handler);
    return () => ipcRenderer.removeListener('aura:wake-triggered', handler);
  },
  onUpdateAvailable: (cb: (info: Record<string, unknown>) => void) => {
    const handler = (_e: Electron.IpcRendererEvent, info: Record<string, unknown>) => cb(info);
    ipcRenderer.on('aura:update-available', handler);
    return () => ipcRenderer.removeListener('aura:update-available', handler);
  },
  onUpdateProgress: (cb: (progress: Record<string, unknown>) => void) => {
    const handler = (_e: Electron.IpcRendererEvent, p: Record<string, unknown>) => cb(p);
    ipcRenderer.on('aura:update-progress', handler);
    return () => ipcRenderer.removeListener('aura:update-progress', handler);
  },
  onTimersUpdated: (cb: (timers: Array<Record<string, unknown>>) => void) => {
    const handler = (_e: Electron.IpcRendererEvent, list: Array<Record<string, unknown>>) => cb(list);
    ipcRenderer.on('aura:timers-updated', handler);
    return () => ipcRenderer.removeListener('aura:timers-updated', handler);
  },
  onTimerDone: (cb: (info: { id: string; label: string; durationSec: number }) => void) => {
    const handler = (
      _e: Electron.IpcRendererEvent,
      info: { id: string; label: string; durationSec: number }
    ) => cb(info);
    ipcRenderer.on('aura:timer-done', handler);
    return () => ipcRenderer.removeListener('aura:timer-done', handler);
  },
  onDeepThinkActive: (cb: (info: { active: boolean; question?: string; model?: string }) => void) => {
    const handler = (
      _e: Electron.IpcRendererEvent,
      info: { active: boolean; question?: string; model?: string }
    ) => cb(info);
    ipcRenderer.on('aura:deep-think-active', handler);
    return () => ipcRenderer.removeListener('aura:deep-think-active', handler);
  },
  onMcpSetupOffer: (
    cb: (offer: { presetId: string; appName: string; tagline: string; setupSteps: string; originalTask: string }) => void
  ) => {
    const handler = (
      _e: Electron.IpcRendererEvent,
      offer: { presetId: string; appName: string; tagline: string; setupSteps: string; originalTask: string }
    ) => cb(offer);
    ipcRenderer.on('mcp:setup-offer', handler);
    return () => ipcRenderer.removeListener('mcp:setup-offer', handler);
  },
  onStreamTtsSentence: (cb: (payload: { sentence: string }) => void) => {
    const handler = (_e: Electron.IpcRendererEvent, payload: { sentence: string }) => cb(payload);
    ipcRenderer.on('aura:stream-tts-sentence', handler);
    return () => ipcRenderer.removeListener('aura:stream-tts-sentence', handler);
  },
  onOrbCursor: (cb: (payload: { relX: number; relY: number; inside: boolean }) => void) => {
    const handler = (
      _e: Electron.IpcRendererEvent,
      payload: { relX: number; relY: number; inside: boolean }
    ) => cb(payload);
    ipcRenderer.on('aura:orb-cursor', handler);
    return () => ipcRenderer.removeListener('aura:orb-cursor', handler);
  },
};

contextBridge.exposeInMainWorld('aura', api);
