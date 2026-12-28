/**
 * Mr. Handy — Shared Cross-Platform Ecosystem Protocol & Sync Schemas
 * Zero Electron dependencies: shared between Windows Companion Bridge, Android Companion App,
 * and future CLI/Web clients.
 *
 * SECURITY RULE: API keys (Gemini / OpenRouter / OpenAI) are NEVER included in SharedEcosystemConfig.
 * Each device stores its own API credentials locally (Windows DPAPI vs Android Keystore).
 */

export type ExecutionTarget = 'windows' | 'android' | 'auto';
export type CompanionProvider = 'auto' | 'local-qwen' | 'external' | 'gemini';

export interface SharedUserProfile {
  location: string;
  browser: string;
  musicService: string;
  units: string;
  editor: string;
}

export interface SharedMemoryEntry {
  id: string;
  title: string;
  category: 'preference' | 'project' | 'note';
  details: string;
  status: 'confirmed' | 'suggested';
  updatedAt: number;
}

export interface SharedVoiceRoutine {
  id: string;
  name: string;
  trigger: string;
  steps: string[];
}

export interface SharedEcosystemConfig {
  persona: string;
  voiceBrevity: 'classic' | 'terse';
  geminiVoice: string;
  geminiAccent: string;
  offlineVoiceName: string;
  memoryAutoInject: boolean;
  externalProvider: 'none' | 'openrouter' | 'openai' | 'custom';
  externalBaseUrl: string;
  externalFastModel: string;
  externalBalancedModel?: string;
  externalModel: string;
  externalDesktopModel?: string;
  externalVisionModel?: string;
  externalSearchModel?: string;
  externalImageModel?: string;
  externalAutoRoute: boolean;
  deepThinkerModel: string;
  commandPacks?: {
    mediaAudio: boolean;
    timersAlarms: boolean;
    appsWindows: boolean;
    filesStorage: boolean;
    uiAutomation: boolean;
    webSearch: boolean;
    companionBridge: boolean;
  };
  updatedAt: number;
}

export interface SharedChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  text: string;
  source?: string;
  timestamp: number;
}

export interface SharedFileTransferItem {
  id: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  direction: 'pc_to_phone' | 'phone_to_pc';
  createdAt: number;
  localPath?: string;
}

export interface CompanionSyncPayload {
  profile: SharedUserProfile;
  profileTimestamps?: Partial<Record<keyof SharedUserProfile, number>>;
  memories: SharedMemoryEntry[];
  deletedIds?: Record<string, number>;
  routines: SharedVoiceRoutine[];
  config: SharedEcosystemConfig;
  timers: Array<{ id: string; label: string; durationSec: number; endsAt: number; remainingSec: number }>;
  chatHistory?: SharedChatMessage[];
  pendingFiles?: SharedFileTransferItem[];
  lanUrls?: string[];
  tailscaleUrls?: string[];
  tunnelUrl?: string;
  shareApiKeysEnabled?: boolean;
  serverVersion: string;
  syncedAt: number;
}

export interface PairedDeviceRecord {
  id: string;
  name: string;
  platform: 'android' | 'ios' | 'web' | 'other';
  tokenHash: string; // SHA-256 hex of device Bearer token (raw token never persisted!)
  createdAt: number;
  lastSeenAt: number;
  permissions: {
    sync: boolean;
    localLlm: boolean;
    voiceBridge: boolean;
    pcControl: boolean;
  };
}

export interface PublicPairedDevice {
  id: string;
  name: string;
  platform: string;
  createdAt: number;
  lastSeenAt: number;
  online: boolean;
  permissions: PairedDeviceRecord['permissions'];
}

export interface CompanionChatRequest {
  prompt: string;
  provider?: CompanionProvider;
  history?: Array<{ role: 'user' | 'assistant'; text: string }>;
  imageBase64?: string;
  includeMemory?: boolean;
  clientTools?: Array<{
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  }>;
}

export interface CompanionChatResponse {
  ok: boolean;
  text: string;
  model: string;
  source: string;
  links?: Array<{ title: string; url: string }>;
  toolCalls?: Array<{ id: string; name: string; args: Record<string, unknown> }>;
  error?: string;
}

export interface CompanionWsEnvelope {
  type:
    | 'hello'
    | 'ping'
    | 'pong'
    | 'event:memory-updated'
    | 'event:timers-updated'
    | 'event:agents-updated'
    | 'event:sync-updated'
    | 'event:chat-updated'
    | 'event:file-received'
    | 'rpc:tool-call'
    | 'rpc:tool-result';
  id?: string;
  payload?: unknown;
  ts: number;
}
