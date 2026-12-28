import { app, safeStorage } from 'electron';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { atomicWriteFileAsync, atomicWriteFileSync, getPendingSnapshot } from './atomicStore';
import { McpServerConfig } from './mcpHub';

export type AssistantMode = 'gemini-live' | 'external-api' | 'offline-local';
export type AntigravityApproval = 'ask' | 'auto';
export type AntigravityEscalationMode = 'ask' | 'auto' | 'manual';
export type VoiceInputMode = 'ptt' | 'handsfree';
export type ThemePreset = 'nebula' | 'emerald' | 'solar' | 'crimson' | 'slate';
export type DesktopAgentModel = 'gemini-4-neon' | 'gemini-4-hydrogen';
export type DeepThinkerModel = 'auto' | 'gemini-4-hydrogen' | 'gemini-4-carbon' | 'gemini-4-neon' | 'external';
export type IntelligencePreset = 'auto' | 'fast' | 'max';
export type ExternalProvider = 'none' | 'openrouter' | 'openai' | 'custom';
export type PauseTolerance = 'quick' | 'normal' | 'patient';
export type AvatarStyle = 'mr-handy' | 'glass-orb';
export type AvatarSize = 'small' | 'medium' | 'large';
export type VoiceBrevity = 'classic' | 'terse';
export type OfflineTtsEngine = 'auto' | 'edge' | 'piper' | 'sapi';

export interface CommandPackToggles {
  mediaAudio: boolean;
  timersAlarms: boolean;
  appsWindows: boolean;
  filesStorage: boolean;
  uiAutomation: boolean;
  webSearch: boolean;
  companionBridge: boolean;
}

export const DEFAULT_COMMAND_PACKS: CommandPackToggles = {
  mediaAudio: true,
  timersAlarms: true,
  appsWindows: true,
  filesStorage: true,
  uiAutomation: true,
  webSearch: true,
  companionBridge: true,
};

export interface VoiceRoutine {
  id: string;
  name: string;
  trigger: string;
  steps: string[]; // e.g. ["open steam", "open discord", "volume 60", "ask: summarize top news"]
}

export interface AuraSettings {
  setupCompleted: boolean;
  mode: AssistantMode;
  voiceInputMode: VoiceInputMode;
  pauseTolerance: PauseTolerance;
  pttHotkey: string;
  avatarStyle: AvatarStyle;
  avatarSize: AvatarSize;
  theme: ThemePreset;
  panelOpacity: number;
  imageSaveDir: string;
  mediaAutoCollapseSec: number;
  geminiApiKeyEncrypted?: string;
  externalProvider: ExternalProvider;
  externalApiKeyEncrypted?: string;
  externalBaseUrl: string;
  externalFastModel: string;
  externalBalancedModel: string;
  externalModel: string;
  externalDesktopModel: string;
  externalVisionModel: string;
  externalSearchModel: string;
  externalImageModel: string;
  externalAutoRoute: boolean;
  intelligencePreset: IntelligencePreset;
  commandPacks: CommandPackToggles;
  preferUiaFirst: boolean;
  learnedSkillsEnabled: boolean;
  wakeWordEnabled: boolean;
  wakeWordPhrase: string;
  wakeWordSensitivity: number; // 0.60 (loose) to 0.95 (strict TV-proof)
  localQwenWebSearch: boolean;
  smartEyeDiff: boolean;
  activeAppContext: boolean;
  geminiVoice: string;
  geminiAccent: string; // 'en-GB' | 'en-US' | 'en-AU' | 'auto'
  voiceBrevity: VoiceBrevity;
  memoryAutoInject: boolean;
  customPersona: string;
  geminiThinkingLevel: 'minimal' | 'low' | 'medium';
  preferHighPrecisionImage: boolean;
  desktopAgentModel: DesktopAgentModel;
  deepThinkerModel: DeepThinkerModel;
  micDeviceId: string;
  monitorMode: string; // 'cursor' | 'primary' | displayId
  launchAtStartup: boolean;
  autoCheckUpdates: boolean;
  autoDownloadUpdates: boolean;
  saveChatHistory: boolean;
  lmStudioBaseUrl: string;
  lmStudioFastModel: string; // Fast everyday voice/chat local model (e.g. qwen3-4b / qwen3-8b)
  lmStudioModel: string; // Heavy coding/builder/vision local model (e.g. qwen/qwen4-35b-a3b)
  ollamaBaseUrl: string;
  antigravityCommand: string;
  antigravityApproval: AntigravityApproval;
  autoEscalateAntigravity: AntigravityEscalationMode;
  mouseGrabAbort: boolean;
  offlineVoiceName: string;
  offlineTtsEngine: OfflineTtsEngine;
  autoSpeakTypedReplies: boolean;
  focusSafePopups: boolean;
  vadSensitivity: number;
  voiceRoutines: VoiceRoutine[];
  mcpServers: McpServerConfig[];
  orbX?: number;
  orbY?: number;
  panelWidth?: number;
  panelHeight?: number;
}

export interface PublicSettings
  extends Omit<AuraSettings, 'geminiApiKeyEncrypted' | 'externalApiKeyEncrypted'> {
  hasGeminiApiKey: boolean;
  geminiApiKeyMasked: string;
  hasExternalApiKey: boolean;
  externalApiKeyMasked: string;
}

export interface PersistedChatEntry {
  role: 'user' | 'assistant' | 'system';
  text: string;
  source?: string;
  links?: Array<{ title: string; url: string }>;
  visualPayload?: {
    kind: 'image' | 'video' | 'html';
    title: string;
    caption?: string;
    src?: string;
    html?: string;
    filePath?: string;
    durationSec?: number;
  };
  timestamp?: number;
}

const DEFAULT_SAVE_DIR = path.join(os.homedir(), 'Pictures', 'MrHandy');

export const DEFAULT_PERSONA =
  'You are Mr. Handy, a cheerful, dignified, witty British gentleman hovering robot butler! Always speak with a crisp, polite British English accent and classic butler charm (concise, warm, and genuinely helpful—never rambling).';

const DEFAULT_SETTINGS: AuraSettings = {
  setupCompleted: false,
  mode: 'gemini-live',
  voiceInputMode: 'ptt',
  pauseTolerance: 'normal',
  pttHotkey: 'CommandOrControl+Space',
  avatarStyle: 'mr-handy',
  avatarSize: 'medium',
  theme: 'slate',
  panelOpacity: 96,
  imageSaveDir: DEFAULT_SAVE_DIR,
  mediaAutoCollapseSec: 8,
  externalProvider: 'none',
  externalBaseUrl: 'https://openrouter.ai/api/v1',
  externalFastModel: 'openrouter/free',
  externalBalancedModel: 'anthropic/claude-sonnet-4',
  externalModel: 'anthropic/claude-sonnet-4',
  externalDesktopModel: '',
  externalVisionModel: '',
  externalSearchModel: '',
  externalImageModel: '',
  externalAutoRoute: true,
  intelligencePreset: 'auto',
  commandPacks: { ...DEFAULT_COMMAND_PACKS },
  preferUiaFirst: true,
  learnedSkillsEnabled: true,
  wakeWordEnabled: false,
  wakeWordPhrase: 'Hey Handy',
  wakeWordSensitivity: 0.84,
  localQwenWebSearch: true,
  smartEyeDiff: true,
  activeAppContext: true,
  geminiVoice: 'Charon',
  geminiAccent: 'en-GB',
  voiceBrevity: 'classic',
  memoryAutoInject: true,
  customPersona: DEFAULT_PERSONA,
  geminiThinkingLevel: 'low',
  preferHighPrecisionImage: false,
  desktopAgentModel: 'gemini-4-neon',
  deepThinkerModel: 'auto',
  micDeviceId: '',
  monitorMode: 'cursor',
  launchAtStartup: false,
  autoCheckUpdates: true,
  autoDownloadUpdates: false,
  saveChatHistory: true,
  lmStudioBaseUrl: 'http://127.0.0.1:1234/v1',
  lmStudioFastModel: '',
  lmStudioModel: 'qwen/qwen4-35b-a3b',
  ollamaBaseUrl: 'http://127.0.0.1:11434',
  antigravityCommand: 'agy',
  antigravityApproval: 'ask',
  autoEscalateAntigravity: 'ask',
  mouseGrabAbort: true,
  offlineVoiceName: '',
  offlineTtsEngine: 'auto',
  autoSpeakTypedReplies: true,
  focusSafePopups: true,
  vadSensitivity: 0.018,
  voiceRoutines: [
    {
      id: 'routine-gaming',
      name: 'Gaming Mode',
      trigger: 'gaming mode',
      steps: ['open steam', 'open discord', 'volume 65'],
    },
    {
      id: 'routine-morning',
      name: 'Morning Brief',
      trigger: 'morning brief',
      steps: ['weather', 'open firefox'],
    },
    {
      id: 'routine-focus',
      name: 'Focus Mode',
      trigger: 'focus mode',
      steps: ['pause music', 'timer 25 minutes focus'],
    },
  ],
  mcpServers: [],
  panelWidth: 520,
  panelHeight: 690,
};

const VALID_MODES = new Set<AssistantMode>(['gemini-live', 'external-api', 'offline-local']);
const VALID_VOICE_MODES = new Set<VoiceInputMode>(['ptt', 'handsfree']);
const VALID_PAUSE = new Set<PauseTolerance>(['quick', 'normal', 'patient']);
const VALID_THEMES = new Set<ThemePreset>(['nebula', 'emerald', 'solar', 'crimson', 'slate']);
const VALID_AVATAR_STYLES = new Set<AvatarStyle>(['mr-handy', 'glass-orb']);
const VALID_AVATAR_SIZES = new Set<AvatarSize>(['small', 'medium', 'large']);
const VALID_BREVITY = new Set<VoiceBrevity>(['classic', 'terse']);
const VALID_EXT_PROV = new Set<ExternalProvider>(['none', 'openrouter', 'openai', 'custom']);
const VALID_DESKTOP_MODELS = new Set<DesktopAgentModel>(['gemini-4-neon', 'gemini-4-hydrogen']);
const VALID_DEEP_MODELS = new Set<DeepThinkerModel>(['auto', 'gemini-4-hydrogen', 'gemini-4-carbon', 'gemini-4-neon', 'external']);
const VALID_APPROVALS = new Set<AntigravityApproval>(['ask', 'auto']);
const VALID_ESCALATIONS = new Set<AntigravityEscalationMode>(['ask', 'auto', 'manual']);
const VALID_TTS_ENGINES = new Set<OfflineTtsEngine>(['auto', 'edge', 'piper', 'sapi']);

function sanitizeUrl(val: unknown, fallback: string): string {
  const s = String(val || '').trim();
  if (/^https?:\/\/[a-zA-Z0-9._:-]+(\/.*)?$/i.test(s)) return s.slice(0, 260);
  return fallback;
}

function sanitizeCommandPacks(raw: unknown, current?: CommandPackToggles): CommandPackToggles {
  const base = current ? { ...DEFAULT_COMMAND_PACKS, ...current } : { ...DEFAULT_COMMAND_PACKS };
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return base;
  const o = raw as Record<string, unknown>;
  return {
    mediaAudio: typeof o.mediaAudio === 'boolean' ? o.mediaAudio : base.mediaAudio,
    timersAlarms: typeof o.timersAlarms === 'boolean' ? o.timersAlarms : base.timersAlarms,
    appsWindows: typeof o.appsWindows === 'boolean' ? o.appsWindows : base.appsWindows,
    filesStorage: typeof o.filesStorage === 'boolean' ? o.filesStorage : base.filesStorage,
    uiAutomation: typeof o.uiAutomation === 'boolean' ? o.uiAutomation : base.uiAutomation,
    webSearch: typeof o.webSearch === 'boolean' ? o.webSearch : base.webSearch,
    companionBridge: typeof o.companionBridge === 'boolean' ? o.companionBridge : base.companionBridge,
  };
}

function sanitizeRoutines(raw: unknown): VoiceRoutine[] {
  if (!Array.isArray(raw)) return DEFAULT_SETTINGS.voiceRoutines;
  return raw
    .slice(0, 25)
    .filter((r) => r && typeof r === 'object')
    .map((r: Record<string, unknown>, idx) => ({
      id: String(r.id || `routine-${Date.now()}-${idx}`).slice(0, 60),
      name: String(r.name || 'Routine').trim().slice(0, 60) || 'Routine',
      trigger: String(r.trigger || r.name || '').trim().toLowerCase().slice(0, 80),
      steps: Array.isArray(r.steps)
        ? r.steps.map((s) => String(s || '').trim().slice(0, 200)).filter(Boolean).slice(0, 10)
        : [],
    }))
    .filter((r) => r.trigger && r.steps.length > 0);
}

function encryptInlineSecret(raw: string): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('enc:') || trimmed.startsWith('plain:')) return trimmed;
  try {
    if (safeStorage.isEncryptionAvailable()) {
      return `enc:${safeStorage.encryptString(trimmed).toString('base64')}`;
    }
  } catch {
    // fallback below
  }
  return `plain:${trimmed}`;
}

function decryptInlineSecret(stored: string): string {
  const s = String(stored || '').trim();
  if (!s) return '';
  try {
    if (s.startsWith('enc:')) {
      if (!safeStorage.isEncryptionAvailable()) return '';
      return safeStorage.decryptString(Buffer.from(s.slice(4), 'base64')).trim();
    }
    if (s.startsWith('plain:')) return s.slice(6).trim();
    return s;
  } catch {
    return '';
  }
}

function sanitizeMcpServers(raw: unknown, existingServers: McpServerConfig[] = []): McpServerConfig[] {
  if (!Array.isArray(raw)) return [];
  const existingMap = new Map((existingServers || []).map((s) => [s.id, s]));
  return raw
    .slice(0, 16)
    .filter((s) => s && typeof s === 'object')
    .map((s: Record<string, unknown>, idx) => {
      const id =
        String(s.id || `mcp-${Date.now()}-${idx}`).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40) || `mcp-${idx}`;
      const prev = existingMap.get(id);
      const transport = s.transport === 'http' ? 'http' : 'stdio';
      const url = typeof s.url === 'string' && /^https?:\/\//i.test(s.url.trim()) ? s.url.trim().slice(0, 320) : undefined;
      const command = String(s.command || '').trim().slice(0, 260);

      let bearerToken: string | undefined = prev?.bearerToken;
      if (typeof s.bearerToken === 'string') {
        const t = s.bearerToken.trim();
        if (t === '') {
          bearerToken = undefined;
        } else if (t !== '__KEEP_SECRET__') {
          bearerToken = encryptInlineSecret(t.slice(0, 600));
        }
      }

      const envObj: Record<string, string> = {};
      if (s.env && typeof s.env === 'object' && !Array.isArray(s.env)) {
        for (const [k, v] of Object.entries(s.env as Record<string, unknown>).slice(0, 20)) {
          if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(k)) {
            const valStr = String(v ?? '').trim();
            if (valStr === '__KEEP_SECRET__' && prev?.env?.[k]) {
              envObj[k] = prev.env[k];
            } else if (valStr) {
              envObj[k] = encryptInlineSecret(valStr.slice(0, 600));
            }
          }
        }
      } else if (prev?.env && s.env === undefined) {
        Object.assign(envObj, prev.env);
      }

      return {
        id,
        name: String(s.name || 'MCP Server').trim().slice(0, 60) || 'MCP Server',
        transport: (transport === 'http' || (!command && Boolean(url)) ? 'http' : 'stdio') as 'stdio' | 'http',
        command,
        args: Array.isArray(s.args)
          ? s.args.map((a) => String(a ?? '').slice(0, 260)).slice(0, 24)
          : [],
        url,
        bearerToken,
        env: Object.keys(envObj).length ? envObj : undefined,
        readOnly: Boolean(s.readOnly),
        presetId: typeof s.presetId === 'string' ? s.presetId.trim().slice(0, 40) || undefined : undefined,
        setupHint: typeof s.setupHint === 'string' ? s.setupHint.trim().slice(0, 340) || undefined : undefined,
        enabled: s.enabled !== false,
      };
    })
    .filter((s) => Boolean(s.command || s.url));
}

export class SettingsStore {
  private filePath: string;
  private historyPath: string;
  private settings: AuraSettings;
  private dragSaveTimer: NodeJS.Timeout | null = null;

  constructor() {
    const dir = app.getPath('userData');
    fs.mkdirSync(dir, { recursive: true });
    this.filePath = path.join(dir, 'mr-handy-settings.json');
    this.historyPath = path.join(dir, 'mr-handy-history.json');

    // Migrate non-secret preferences from earlier aura-assistant settings if present.
    const legacyPath = path.join(app.getPath('appData'), 'aura-assistant', 'aura-settings.json');
    if (!fs.existsSync(this.filePath) && fs.existsSync(legacyPath)) {
      try {
        const legacy = JSON.parse(fs.readFileSync(legacyPath, 'utf8'));
        delete legacy.geminiApiKeyEncrypted;
        delete legacy.externalApiKeyEncrypted;
        const migrated: AuraSettings = {
          ...DEFAULT_SETTINGS,
          ...legacy,
          setupCompleted: false,
          avatarStyle: 'mr-handy',
          geminiVoice: 'Charon',
          geminiAccent: 'en-GB',
          customPersona: DEFAULT_PERSONA,
        };
        atomicWriteFileSync(this.filePath, JSON.stringify(migrated, null, 2));
      } catch {
        // ignore migration error
      }
    }

    this.settings = this.load();
  }

  private load(): AuraSettings {
    try {
      if (fs.existsSync(this.filePath)) {
        const parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
        const merged: AuraSettings = { ...DEFAULT_SETTINGS, ...parsed };
        if (!merged.imageSaveDir || /[\\/]Pictures[\\/]Aura[\\/]?$/i.test(merged.imageSaveDir)) {
          merged.imageSaveDir = DEFAULT_SAVE_DIR;
        }
        if (!merged.customPersona) merged.customPersona = DEFAULT_PERSONA;
        merged.voiceRoutines = sanitizeRoutines(merged.voiceRoutines);
        merged.mcpServers = sanitizeMcpServers(merged.mcpServers);
        merged.commandPacks = sanitizeCommandPacks(merged.commandPacks);
        return merged;
      }
    } catch {
      // Fallback to defaults
    }
    return { ...DEFAULT_SETTINGS };
  }

  private save(asyncWrite = false): void {
    const json = JSON.stringify(this.settings, null, 2);
    if (asyncWrite) {
      void atomicWriteFileAsync(this.filePath, json);
    } else {
      atomicWriteFileSync(this.filePath, json);
    }
  }

  /**
   * Debounced async save for high-frequency orb drag coordinates so window movement stays silky smooth.
   */
  updateOrbPosition(x: number, y: number): void {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    this.settings.orbX = Math.round(x);
    this.settings.orbY = Math.round(y);
    if (this.dragSaveTimer) clearTimeout(this.dragSaveTimer);
    this.dragSaveTimer = setTimeout(() => {
      this.dragSaveTimer = null;
      this.save(true);
    }, 300);
  }

  getRaw(): AuraSettings {
    return { ...this.settings };
  }

  getGeminiApiKey(): string {
    if (process.env.GEMINI_API_KEY && !this.settings.geminiApiKeyEncrypted) {
      return process.env.GEMINI_API_KEY.trim();
    }
    const stored = this.settings.geminiApiKeyEncrypted;
    if (!stored) return '';
    try {
      if (stored.startsWith('enc:')) {
        if (!safeStorage.isEncryptionAvailable()) {
          // NEVER leak raw DPAPI ciphertext as a live API key header!
          return '';
        }
        const buf = Buffer.from(stored.slice(4), 'base64');
        return safeStorage.decryptString(buf).trim();
      }
      if (stored.startsWith('plain:')) {
        return stored.slice(6).trim();
      }
      return stored.trim();
    } catch {
      // Back up undecryptable key instead of silently destroying user data
      try {
        atomicWriteFileSync(`${this.filePath}.keybak`, stored);
      } catch {
        // ignore
      }
      return '';
    }
  }

  setGeminiApiKey(apiKey: string, skipSave = false): void {
    const trimmed = apiKey.trim();
    if (!trimmed) {
      delete this.settings.geminiApiKeyEncrypted;
      if (!skipSave) this.save();
      return;
    }
    if (safeStorage.isEncryptionAvailable()) {
      const encrypted = safeStorage.encryptString(trimmed).toString('base64');
      this.settings.geminiApiKeyEncrypted = `enc:${encrypted}`;
    } else {
      this.settings.geminiApiKeyEncrypted = `plain:${trimmed}`;
    }
    if (!skipSave) this.save();
  }

  getExternalApiKey(): string {
    const stored = this.settings.externalApiKeyEncrypted;
    if (!stored) return '';
    try {
      if (stored.startsWith('enc:')) {
        if (!safeStorage.isEncryptionAvailable()) {
          return '';
        }
        const buf = Buffer.from(stored.slice(4), 'base64');
        return safeStorage.decryptString(buf).trim();
      }
      if (stored.startsWith('plain:')) {
        return stored.slice(6).trim();
      }
      return stored.trim();
    } catch {
      return '';
    }
  }

  setExternalApiKey(apiKey: string, skipSave = false): void {
    const trimmed = apiKey.trim();
    if (!trimmed) {
      delete this.settings.externalApiKeyEncrypted;
      if (!skipSave) this.save();
      return;
    }
    if (safeStorage.isEncryptionAvailable()) {
      const encrypted = safeStorage.encryptString(trimmed).toString('base64');
      this.settings.externalApiKeyEncrypted = `enc:${encrypted}`;
    } else {
      this.settings.externalApiKeyEncrypted = `plain:${trimmed}`;
    }
    if (!skipSave) this.save();
  }

  /**
   * Schema-validated settings update (prevents arbitrary property injection from renderer IPC).
   */
  update(patch: Record<string, unknown>): PublicSettings {
    if (!patch || typeof patch !== 'object') return this.getPublic();
    const s = this.settings;

    if (typeof patch.geminiApiKey === 'string') this.setGeminiApiKey(patch.geminiApiKey, true);
    if (typeof patch.externalApiKey === 'string') this.setExternalApiKey(patch.externalApiKey, true);

    if (typeof patch.setupCompleted === 'boolean') s.setupCompleted = patch.setupCompleted;
    if (typeof patch.mode === 'string' && VALID_MODES.has(patch.mode as AssistantMode)) {
      s.mode = patch.mode as AssistantMode;
    }
    if (typeof patch.voiceInputMode === 'string' && VALID_VOICE_MODES.has(patch.voiceInputMode as VoiceInputMode)) {
      s.voiceInputMode = patch.voiceInputMode as VoiceInputMode;
    }
    if (typeof patch.pauseTolerance === 'string' && VALID_PAUSE.has(patch.pauseTolerance as PauseTolerance)) {
      s.pauseTolerance = patch.pauseTolerance as PauseTolerance;
    }
    if (typeof patch.pttHotkey === 'string' && patch.pttHotkey.trim().length > 0 && patch.pttHotkey.length <= 64) {
      s.pttHotkey = patch.pttHotkey.trim();
    }
    if (typeof patch.avatarStyle === 'string' && VALID_AVATAR_STYLES.has(patch.avatarStyle as AvatarStyle)) {
      s.avatarStyle = patch.avatarStyle as AvatarStyle;
    }
    if (typeof patch.avatarSize === 'string' && VALID_AVATAR_SIZES.has(patch.avatarSize as AvatarSize)) {
      s.avatarSize = patch.avatarSize as AvatarSize;
    }
    if (typeof patch.theme === 'string' && VALID_THEMES.has(patch.theme as ThemePreset)) {
      s.theme = patch.theme as ThemePreset;
    }
    if (typeof patch.panelOpacity === 'number' && Number.isFinite(patch.panelOpacity)) {
      s.panelOpacity = Math.max(80, Math.min(100, Math.round(patch.panelOpacity)));
    }
    if (typeof patch.imageSaveDir === 'string' && patch.imageSaveDir.trim()) {
      s.imageSaveDir = patch.imageSaveDir.trim().slice(0, 260);
    }
    if (typeof patch.mediaAutoCollapseSec === 'number' && Number.isFinite(patch.mediaAutoCollapseSec)) {
      s.mediaAutoCollapseSec = Math.max(0, Math.min(60, Math.round(patch.mediaAutoCollapseSec)));
    }
    if (typeof patch.externalProvider === 'string' && VALID_EXT_PROV.has(patch.externalProvider as ExternalProvider)) {
      s.externalProvider = patch.externalProvider as ExternalProvider;
    }
    if (typeof patch.externalBaseUrl === 'string') {
      s.externalBaseUrl = sanitizeUrl(patch.externalBaseUrl, s.externalBaseUrl);
    }
    if (typeof patch.externalFastModel === 'string') {
      s.externalFastModel = patch.externalFastModel.trim().slice(0, 120) || 'openrouter/free';
    }
    if (typeof patch.externalBalancedModel === 'string') {
      s.externalBalancedModel = patch.externalBalancedModel.trim().slice(0, 120);
    }
    if (typeof patch.externalModel === 'string') {
      s.externalModel = patch.externalModel.trim().slice(0, 120) || 'anthropic/claude-sonnet-4';
    }
    if (patch.intelligencePreset === 'auto' || patch.intelligencePreset === 'fast' || patch.intelligencePreset === 'max') {
      s.intelligencePreset = patch.intelligencePreset;
    }
    if (typeof patch.externalDesktopModel === 'string') {
      s.externalDesktopModel = patch.externalDesktopModel.trim().slice(0, 120);
    }
    if (typeof patch.externalVisionModel === 'string') {
      s.externalVisionModel = patch.externalVisionModel.trim().slice(0, 120);
    }
    if (typeof patch.externalSearchModel === 'string') {
      s.externalSearchModel = patch.externalSearchModel.trim().slice(0, 120);
    }
    if (typeof patch.externalImageModel === 'string') {
      s.externalImageModel = patch.externalImageModel.trim().slice(0, 120);
    }
    if (typeof patch.externalAutoRoute === 'boolean') s.externalAutoRoute = patch.externalAutoRoute;
    if (patch.commandPacks && typeof patch.commandPacks === 'object') {
      s.commandPacks = sanitizeCommandPacks(patch.commandPacks, s.commandPacks);
    }
    if (typeof patch.preferUiaFirst === 'boolean') s.preferUiaFirst = patch.preferUiaFirst;
    if (typeof patch.learnedSkillsEnabled === 'boolean') s.learnedSkillsEnabled = patch.learnedSkillsEnabled;
    if (typeof patch.wakeWordEnabled === 'boolean') s.wakeWordEnabled = patch.wakeWordEnabled;
    if (typeof patch.wakeWordPhrase === 'string') {
      s.wakeWordPhrase = patch.wakeWordPhrase.trim().slice(0, 60) || 'Hey Handy';
    }
    if (typeof patch.wakeWordSensitivity === 'number' && Number.isFinite(patch.wakeWordSensitivity)) {
      s.wakeWordSensitivity = Math.max(0.5, Math.min(0.96, patch.wakeWordSensitivity));
    }
    if (typeof patch.localQwenWebSearch === 'boolean') s.localQwenWebSearch = patch.localQwenWebSearch;
    if (typeof patch.smartEyeDiff === 'boolean') s.smartEyeDiff = patch.smartEyeDiff;
    if (typeof patch.activeAppContext === 'boolean') s.activeAppContext = patch.activeAppContext;
    if (typeof patch.geminiVoice === 'string' && patch.geminiVoice.trim()) {
      s.geminiVoice = patch.geminiVoice.trim().slice(0, 40);
    }
    if (typeof patch.geminiAccent === 'string' && patch.geminiAccent.trim()) {
      s.geminiAccent = patch.geminiAccent.trim().slice(0, 20);
    }
    if (typeof patch.voiceBrevity === 'string' && VALID_BREVITY.has(patch.voiceBrevity as VoiceBrevity)) {
      s.voiceBrevity = patch.voiceBrevity as VoiceBrevity;
    }
    if (typeof patch.memoryAutoInject === 'boolean') s.memoryAutoInject = patch.memoryAutoInject;
    if (typeof patch.customPersona === 'string') {
      s.customPersona = patch.customPersona.trim().slice(0, 1600) || DEFAULT_PERSONA;
    }
    if (
      patch.geminiThinkingLevel === 'minimal' ||
      patch.geminiThinkingLevel === 'low' ||
      patch.geminiThinkingLevel === 'medium'
    ) {
      s.geminiThinkingLevel = patch.geminiThinkingLevel;
    }
    if (typeof patch.preferHighPrecisionImage === 'boolean') {
      s.preferHighPrecisionImage = patch.preferHighPrecisionImage;
    }
    if (
      typeof patch.desktopAgentModel === 'string' &&
      VALID_DESKTOP_MODELS.has(patch.desktopAgentModel as DesktopAgentModel)
    ) {
      s.desktopAgentModel = patch.desktopAgentModel as DesktopAgentModel;
    }
    if (
      typeof patch.deepThinkerModel === 'string' &&
      VALID_DEEP_MODELS.has(patch.deepThinkerModel as DeepThinkerModel)
    ) {
      s.deepThinkerModel = patch.deepThinkerModel as DeepThinkerModel;
    }
    if (typeof patch.micDeviceId === 'string') s.micDeviceId = patch.micDeviceId.slice(0, 160);
    if (typeof patch.monitorMode === 'string' && patch.monitorMode.trim()) {
      s.monitorMode = patch.monitorMode.trim().slice(0, 40);
    }
    if (typeof patch.launchAtStartup === 'boolean') s.launchAtStartup = patch.launchAtStartup;
    if (typeof patch.autoCheckUpdates === 'boolean') s.autoCheckUpdates = patch.autoCheckUpdates;
    if (typeof patch.autoDownloadUpdates === 'boolean') s.autoDownloadUpdates = patch.autoDownloadUpdates;
    if (typeof patch.saveChatHistory === 'boolean') s.saveChatHistory = patch.saveChatHistory;
    if (typeof patch.lmStudioBaseUrl === 'string') {
      s.lmStudioBaseUrl = sanitizeUrl(patch.lmStudioBaseUrl, s.lmStudioBaseUrl);
    }
    if (typeof patch.lmStudioFastModel === 'string') {
      s.lmStudioFastModel = patch.lmStudioFastModel.trim().slice(0, 140);
    }
    if (typeof patch.lmStudioModel === 'string') {
      s.lmStudioModel = patch.lmStudioModel.trim().slice(0, 140) || 'qwen/qwen4-35b-a3b';
    }
    if (typeof patch.ollamaBaseUrl === 'string') {
      s.ollamaBaseUrl = sanitizeUrl(patch.ollamaBaseUrl, s.ollamaBaseUrl);
    }
    if (
      typeof patch.antigravityApproval === 'string' &&
      VALID_APPROVALS.has(patch.antigravityApproval as AntigravityApproval)
    ) {
      s.antigravityApproval = patch.antigravityApproval as AntigravityApproval;
    }
    if (
      typeof patch.autoEscalateAntigravity === 'string' &&
      VALID_ESCALATIONS.has(patch.autoEscalateAntigravity as AntigravityEscalationMode)
    ) {
      s.autoEscalateAntigravity = patch.autoEscalateAntigravity as AntigravityEscalationMode;
    }
    if (typeof patch.mouseGrabAbort === 'boolean') s.mouseGrabAbort = patch.mouseGrabAbort;
    if (typeof patch.offlineVoiceName === 'string') s.offlineVoiceName = patch.offlineVoiceName.slice(0, 120);
    if (typeof patch.offlineTtsEngine === 'string' && VALID_TTS_ENGINES.has(patch.offlineTtsEngine as OfflineTtsEngine)) {
      s.offlineTtsEngine = patch.offlineTtsEngine as OfflineTtsEngine;
    }
    if (typeof patch.focusSafePopups === 'boolean') s.focusSafePopups = patch.focusSafePopups;
    if (typeof patch.vadSensitivity === 'number' && Number.isFinite(patch.vadSensitivity)) {
      s.vadSensitivity = Math.max(0.004, Math.min(0.15, patch.vadSensitivity));
    }
    if (Array.isArray(patch.voiceRoutines)) s.voiceRoutines = sanitizeRoutines(patch.voiceRoutines);
    if (Array.isArray(patch.mcpServers)) s.mcpServers = sanitizeMcpServers(patch.mcpServers, s.mcpServers);
    if (typeof patch.orbX === 'number' && Number.isFinite(patch.orbX)) s.orbX = Math.round(patch.orbX);
    if (typeof patch.orbY === 'number' && Number.isFinite(patch.orbY)) s.orbY = Math.round(patch.orbY);
    if (typeof patch.panelWidth === 'number' && Number.isFinite(patch.panelWidth)) {
      s.panelWidth = Math.max(410, Math.min(1400, Math.round(patch.panelWidth)));
    }
    if (typeof patch.panelHeight === 'number' && Number.isFinite(patch.panelHeight)) {
      s.panelHeight = Math.max(500, Math.min(1100, Math.round(patch.panelHeight)));
    }

    this.save(false);
    return this.getPublic();
  }

  /**
   * Returns MCP server configurations with decrypted secrets for McpHubManager runtime use.
   * Never pass this to the renderer!
   */
  getDecryptedMcpServers(): McpServerConfig[] {
    return (this.settings.mcpServers || []).map((srv) => {
      let decEnv: Record<string, string> | undefined;
      if (srv.env) {
        decEnv = {};
        for (const [k, v] of Object.entries(srv.env)) {
          decEnv[k] = decryptInlineSecret(v);
        }
      }
      return {
        ...srv,
        bearerToken: srv.bearerToken ? decryptInlineSecret(srv.bearerToken) : undefined,
        env: decEnv,
      };
    });
  }

  getPublic(): PublicSettings {
    const key = this.getGeminiApiKey();
    const masked =
      key.length > 10 ? `${key.slice(0, 6)}••••••${key.slice(-4)}` : key ? '••••••••' : '';
    const extKey = this.getExternalApiKey();
    const extMasked =
      extKey.length > 10 ? `${extKey.slice(0, 6)}••••••${extKey.slice(-4)}` : extKey ? '••••••••' : '';
    const {
      geminiApiKeyEncrypted: _ignored,
      externalApiKeyEncrypted: _ignoredExt,
      ...rest
    } = this.settings;
    // Mask MCP bearer tokens & env values so secrets never leak to renderer IPC
    const safeMcpServers = (rest.mcpServers || []).map((srv) => ({
      ...srv,
      bearerToken: srv.bearerToken ? '__KEEP_SECRET__' : undefined,
      env: srv.env
        ? Object.fromEntries(Object.keys(srv.env).map((k) => [k, '__KEEP_SECRET__']))
        : undefined,
    }));
    return {
      ...rest,
      mcpServers: safeMcpServers,
      hasGeminiApiKey: Boolean(key),
      geminiApiKeyMasked: masked,
      hasExternalApiKey: Boolean(extKey),
      externalApiKeyMasked: extMasked,
    };
  }

  // Persistent Chat History (reads latest pending snapshot so back-to-back merges never lose turns!)
  loadHistory(): PersistedChatEntry[] {
    if (!this.settings.saveChatHistory) return [];
    try {
      const pending = getPendingSnapshot(this.historyPath);
      if (pending !== null) {
        const parsed = JSON.parse(pending);
        return Array.isArray(parsed) ? parsed.slice(-80) : [];
      }
      if (fs.existsSync(this.historyPath)) {
        const parsed = JSON.parse(fs.readFileSync(this.historyPath, 'utf8'));
        return Array.isArray(parsed) ? parsed.slice(-80) : [];
      }
    } catch {
      // ignore
    }
    return [];
  }

  saveHistory(entries: PersistedChatEntry[]): void {
    if (!this.settings.saveChatHistory) return;
    if (!Array.isArray(entries)) return;
    void atomicWriteFileAsync(this.historyPath, JSON.stringify(entries.slice(-80)));
  }

  mergeRemoteHistory(
    incoming: Array<{ id?: string; role: string; text: string; source?: string; timestamp?: number }>
  ): PersistedChatEntry[] {
    const existing = this.loadHistory();
    const seen = new Set<string>();
    const combined: PersistedChatEntry[] = [];
    const makeKey = (role: string, text: string, ts: number) =>
      `${role}|${text.trim().slice(0, 120)}|${Math.round(ts / 5000)}`;

    for (const e of existing) {
      const ts = typeof e.timestamp === 'number' ? e.timestamp : Date.now();
      const k = makeKey(e.role, e.text || '', ts);
      if (!seen.has(k) && (e.text || '').trim()) {
        seen.add(k);
        combined.push({ ...e, timestamp: ts });
      }
    }
    for (const r of incoming || []) {
      const role = r.role === 'user' || r.role === 'assistant' || r.role === 'system' ? r.role : 'assistant';
      const txt = String(r.text || '').trim();
      if (!txt) continue;
      const ts = typeof r.timestamp === 'number' && Number.isFinite(r.timestamp) ? r.timestamp : Date.now();
      const k = makeKey(role, txt, ts);
      if (!seen.has(k)) {
        seen.add(k);
        combined.push({
          role,
          text: txt.slice(0, 8000),
          source: r.source ? String(r.source).slice(0, 80) : undefined,
          timestamp: ts,
        });
      }
    }
    combined.sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0));
    const trimmed = combined.slice(-80);
    this.saveHistory(trimmed);
    return trimmed;
  }

  clearHistory(): void {
    // Synchronously commit an empty list so any in-flight async history save is invalidated and never resurrects old chat!
    atomicWriteFileSync(this.historyPath, '[]');
  }
}
