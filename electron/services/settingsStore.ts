import { app, safeStorage } from 'electron';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export type AssistantMode = 'gemini-live' | 'external-api' | 'offline-local';
export type AntigravityApproval = 'ask' | 'auto';
export type VoiceInputMode = 'ptt' | 'handsfree';
export type ThemePreset = 'nebula' | 'emerald' | 'solar' | 'crimson' | 'slate';
export type DesktopAgentModel = 'gemini-4-neon' | 'gemini-4-hydrogen';
export type DeepThinkerModel = 'auto' | 'gemini-4-carbon' | 'gemini-4-neon' | 'external';
export type ExternalProvider = 'none' | 'openrouter' | 'openai' | 'custom';
export type PauseTolerance = 'quick' | 'normal' | 'patient';
export type AvatarStyle = 'mr-handy' | 'glass-orb';
export type AvatarSize = 'small' | 'medium' | 'large';
export type VoiceBrevity = 'classic' | 'terse';

export interface VoiceRoutine {
  id: string;
  name: string;
  trigger: string;
  steps: string[]; // e.g. ["open steam", "open discord", "volume up"]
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
  externalModel: string;
  externalAutoRoute: boolean;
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
  lmStudioModel: string;
  ollamaBaseUrl: string;
  antigravityCommand: string;
  antigravityApproval: AntigravityApproval;
  mouseGrabAbort: boolean;
  offlineVoiceName: string;
  vadSensitivity: number;
  voiceRoutines: VoiceRoutine[];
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
  externalModel: 'anthropic/claude-sonnet-4',
  externalAutoRoute: true,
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
  deepThinkerModel: 'gemini-4-carbon',
  micDeviceId: '',
  monitorMode: 'cursor',
  launchAtStartup: false,
  autoCheckUpdates: true,
  autoDownloadUpdates: false,
  saveChatHistory: true,
  lmStudioBaseUrl: 'http://127.0.0.1:1234/v1',
  lmStudioModel: 'qwen/qwen4-35b-a3b',
  ollamaBaseUrl: 'http://127.0.0.1:11434',
  antigravityCommand: 'agy',
  antigravityApproval: 'ask',
  mouseGrabAbort: true,
  offlineVoiceName: '',
  vadSensitivity: 0.018,
  voiceRoutines: [
    {
      id: 'routine-gaming',
      name: 'Gaming Mode',
      trigger: 'gaming mode',
      steps: ['open steam', 'open discord', 'volume up'],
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
  panelWidth: 520,
  panelHeight: 690,
};

export class SettingsStore {
  private filePath: string;
  private historyPath: string;
  private settings: AuraSettings;

  constructor() {
    const dir = app.getPath('userData');
    fs.mkdirSync(dir, { recursive: true });
    this.filePath = path.join(dir, 'mr-handy-settings.json');
    this.historyPath = path.join(dir, 'mr-handy-history.json');

    // Migrate non-secret preferences from earlier aura-assistant settings if present.
    // Note: Do NOT copy geminiApiKeyEncrypted because Electron safeStorage encrypts per app userData Local State.
    const legacyPath = path.join(app.getPath('appData'), 'aura-assistant', 'aura-settings.json');
    if (!fs.existsSync(this.filePath) && fs.existsSync(legacyPath)) {
      try {
        const legacy = JSON.parse(fs.readFileSync(legacyPath, 'utf8'));
        delete legacy.geminiApiKeyEncrypted;
        const migrated: AuraSettings = {
          ...DEFAULT_SETTINGS,
          ...legacy,
          setupCompleted: false, // Prompt once so user can paste their Gemini API key for Mr. Handy
          avatarStyle: 'mr-handy',
          geminiVoice: 'Charon',
          geminiAccent: 'en-GB',
          customPersona: DEFAULT_PERSONA,
        };
        fs.writeFileSync(this.filePath, JSON.stringify(migrated, null, 2), 'utf8');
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
        return merged;
      }
    } catch {
      // Fallback to defaults
    }
    return { ...DEFAULT_SETTINGS };
  }

  private save(): void {
    fs.writeFileSync(this.filePath, JSON.stringify(this.settings, null, 2), 'utf8');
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
      if (stored.startsWith('enc:') && safeStorage.isEncryptionAvailable()) {
        const buf = Buffer.from(stored.slice(4), 'base64');
        return safeStorage.decryptString(buf).trim();
      }
      if (stored.startsWith('plain:')) {
        return stored.slice(6).trim();
      }
      return stored.trim();
    } catch {
      // Clear undecryptable stale ciphertext (e.g. copied from another app profile)
      delete this.settings.geminiApiKeyEncrypted;
      this.save();
      return '';
    }
  }

  setGeminiApiKey(apiKey: string): void {
    const trimmed = apiKey.trim();
    if (!trimmed) {
      delete this.settings.geminiApiKeyEncrypted;
      this.save();
      return;
    }
    if (safeStorage.isEncryptionAvailable()) {
      const encrypted = safeStorage.encryptString(trimmed).toString('base64');
      this.settings.geminiApiKeyEncrypted = `enc:${encrypted}`;
    } else {
      this.settings.geminiApiKeyEncrypted = `plain:${trimmed}`;
    }
    this.save();
  }

  getExternalApiKey(): string {
    const stored = this.settings.externalApiKeyEncrypted;
    if (!stored) return '';
    try {
      if (stored.startsWith('enc:') && safeStorage.isEncryptionAvailable()) {
        const buf = Buffer.from(stored.slice(4), 'base64');
        return safeStorage.decryptString(buf).trim();
      }
      if (stored.startsWith('plain:')) {
        return stored.slice(6).trim();
      }
      return stored.trim();
    } catch {
      delete this.settings.externalApiKeyEncrypted;
      this.save();
      return '';
    }
  }

  setExternalApiKey(apiKey: string): void {
    const trimmed = apiKey.trim();
    if (!trimmed) {
      delete this.settings.externalApiKeyEncrypted;
      this.save();
      return;
    }
    if (safeStorage.isEncryptionAvailable()) {
      const encrypted = safeStorage.encryptString(trimmed).toString('base64');
      this.settings.externalApiKeyEncrypted = `enc:${encrypted}`;
    } else {
      this.settings.externalApiKeyEncrypted = `plain:${trimmed}`;
    }
    this.save();
  }

  update(
    patch: Partial<Omit<AuraSettings, 'geminiApiKeyEncrypted' | 'externalApiKeyEncrypted'>> & {
      geminiApiKey?: string;
      externalApiKey?: string;
    }
  ): PublicSettings {
    const { geminiApiKey, externalApiKey, ...rest } = patch;
    if (typeof geminiApiKey === 'string') {
      this.setGeminiApiKey(geminiApiKey);
    }
    if (typeof externalApiKey === 'string') {
      this.setExternalApiKey(externalApiKey);
    }
    this.settings = { ...this.settings, ...rest };
    this.save();
    return this.getPublic();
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
    return {
      ...rest,
      hasGeminiApiKey: Boolean(key),
      geminiApiKeyMasked: masked,
      hasExternalApiKey: Boolean(extKey),
      externalApiKeyMasked: extMasked,
    };
  }

  // Persistent Chat History (text + links only so file stays tiny and instant)
  loadHistory(): PersistedChatEntry[] {
    if (!this.settings.saveChatHistory) return [];
    try {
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
    try {
      fs.writeFileSync(this.historyPath, JSON.stringify(entries.slice(-80), null, 2), 'utf8');
    } catch {
      // ignore
    }
  }

  clearHistory(): void {
    try {
      if (fs.existsSync(this.historyPath)) fs.unlinkSync(this.historyPath);
    } catch {
      // ignore
    }
  }
}
