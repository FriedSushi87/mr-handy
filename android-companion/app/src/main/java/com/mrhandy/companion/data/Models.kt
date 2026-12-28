package com.mrhandy.companion.data

enum class ButlerState {
  IDLE,
  LISTENING,
  THINKING,
  SPEAKING,
  ACTING,
  ERROR
}

enum class ExecutionTarget(val label: String) {
  AUTO("Auto"),
  PHONE("This Phone"),
  WINDOWS_PC("Home PC")
}

enum class ProviderMode(val id: String, val label: String) {
  GEMINI_DIRECT("gemini", "Gemini Direct (Cloud)"),
  OPENROUTER_DIRECT("openrouter", "OpenRouter Direct (300+ Models)"),
  WINDOWS_LOCAL("windows-local", "Home PC Local Qwen4 ($0)"),
  AUTO("auto", "Auto (Fast-Path -> Local/Cloud)");

  companion object {
    fun fromId(id: String?): ProviderMode = entries.firstOrNull { it.id == id } ?: AUTO
  }
}

enum class VoiceOutputMode(val id: String, val label: String) {
  PIPER_OFFLINE("piper", "Offline British Neural (Piper / Kokoro)"),
  ANDROID_NATIVE("native", "Android System TTS (Offline)"),
  WINDOWS_BRIDGE("windows", "Home PC Neural Voice (Edge/Piper)"),
  MUTED("muted", "Silent (Text Only)");

  companion object {
    fun fromId(id: String?): VoiceOutputMode = entries.firstOrNull { it.id == id } ?: ANDROID_NATIVE
  }
}

enum class OfflineVoicePack(
  val id: String,
  val label: String,
  val archiveUrl: String,
  val approxMb: Int,
  val isKokoro: Boolean,
  val defaultSpeakerId: Int = 0
) {
  PIPER_ALAN(
    id = "piper-alan",
    label = "Piper Alan (UK • ~21 MB • Ultra-Fast)",
    archiveUrl = "https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/vits-piper-en_GB-alan-medium-int8.tar.bz2",
    approxMb = 21,
    isKokoro = false
  ),
  PIPER_NORTHERN(
    id = "piper-northern",
    label = "Piper Northern Male (UK • ~21 MB • Warm)",
    archiveUrl = "https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/vits-piper-en_GB-northern_english_male-medium-int8.tar.bz2",
    approxMb = 21,
    isKokoro = false
  ),
  PIPER_CORI(
    id = "piper-cori",
    label = "Piper Cori HD (UK Female • ~28 MB)",
    archiveUrl = "https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/vits-piper-en_GB-cori-high-int8.tar.bz2",
    approxMb = 28,
    isKokoro = false
  ),
  KOKORO_BRITISH(
    id = "kokoro-en",
    label = "Kokoro-82M British Butler (~110 MB • Most Expressive)",
    archiveUrl = "https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/kokoro-int8-en-v0_19.tar.bz2",
    approxMb = 110,
    isKokoro = true,
    defaultSpeakerId = 9 // bm_george
  );

  companion object {
    fun fromId(id: String?): OfflineVoicePack = entries.firstOrNull { it.id == id } ?: PIPER_ALAN
  }
}

data class CommandPackToggles(
  val mediaAudio: Boolean = true,
  val timersAlarms: Boolean = true,
  val appsWindows: Boolean = true,
  val filesStorage: Boolean = true,
  val uiAutomation: Boolean = true,
  val webSearch: Boolean = true,
  val companionBridge: Boolean = true
)

enum class ThemePalette(val id: String, val label: String) {
  SLATE("slate", "Chrome Slate"),
  EMERALD("emerald", "Vault Emerald"),
  NEBULA("nebula", "Astra Nebula"),
  SOLAR("solar", "Nuka Amber"),
  CRIMSON("crimson", "Crimson Pulse");

  companion object {
    fun fromId(id: String?): ThemePalette = entries.firstOrNull { it.id == id } ?: SLATE
  }
}

data class ChatMessage(
  val id: String = java.util.UUID.randomUUID().toString(),
  val role: String, // "user" | "assistant" | "system"
  val text: String,
  val source: String = "",
  val timestampMs: Long = System.currentTimeMillis()
)

data class UserProfile(
  val location: String = "",
  val browser: String = "",
  val musicService: String = "",
  val units: String = "°F / mph",
  val editor: String = ""
)

data class MemoryEntry(
  val id: String,
  val title: String,
  val category: String,
  val details: String,
  val status: String = "confirmed",
  val updatedAt: Long = System.currentTimeMillis()
)

data class VoiceRoutine(
  val id: String,
  val name: String,
  val trigger: String,
  val steps: List<String>
)

data class AgentActivityItem(
  val id: String = java.util.UUID.randomUUID().toString(),
  val title: String,
  val target: String,
  val status: String, // "running" | "ok" | "denied" | "error"
  val detail: String,
  val timestampMs: Long = System.currentTimeMillis(),
  val undoLabel: String = "",
  val undoActionKind: String = "", // "pc_action" | "phone_prompt"
  val undoActionName: String = "",
  val undoActionValue: String = ""
)

data class PendingApproval(
  val id: String = java.util.UUID.randomUUID().toString(),
  val toolName: String,
  val summary: String,
  val target: String
)

data class ActiveNotification(
  val key: String,
  val packageName: String,
  val appName: String,
  val title: String,
  val text: String,
  val postTime: Long,
  val canReply: Boolean
)

data class InstalledAppItem(
  val packageName: String,
  val label: String,
  val isSystem: Boolean
)

data class DeviceHealthSnapshot(
  val model: String = "",
  val androidVersion: String = "",
  val batteryPercent: Int = 0,
  val isCharging: Boolean = false,
  val freeStorageGb: Double = 0.0,
  val totalStorageGb: Double = 0.0,
  val availRamGb: Double = 0.0,
  val totalRamGb: Double = 0.0,
  val brightness: Int = 128,
  val mediaVolume: Int = 7,
  val mediaMaxVolume: Int = 15
)

data class PermissionHealth(
  val overlayGranted: Boolean = false,
  val accessibilityEnabled: Boolean = false,
  val notificationAccessEnabled: Boolean = false,
  val micGranted: Boolean = false,
  val notificationsPostGranted: Boolean = true,
  val allFilesGranted: Boolean = false,
  val writeSettingsGranted: Boolean = false,
  val contactsGranted: Boolean = false,
  val calendarGranted: Boolean = false,
  val locationGranted: Boolean = false,
  val smsGranted: Boolean = false
)

data class PropagatedKeys(
  val geminiApiKey: String = "",
  val externalApiKey: String = "",
  val externalProvider: String = "none",
  val externalBaseUrl: String = "https://openrouter.ai/api/v1",
  val externalFastModel: String = "openrouter/free",
  val externalBalancedModel: String = "",
  val externalModel: String = "anthropic/claude-sonnet-4",
  val externalDesktopModel: String = "",
  val externalVisionModel: String = "",
  val externalSearchModel: String = "",
  val externalImageModel: String = ""
)

data class AppUpdateInfo(
  val ok: Boolean,
  val updateAvailable: Boolean = false,
  val currentVersion: String = "",
  val latestVersion: String = "",
  val apkDownloadUrl: String = "",
  val sha256Url: String = "",
  val releaseNotes: String = "",
  val error: String = ""
)

data class BridgeFileItem(
  val id: String,
  val filename: String,
  val mimeType: String,
  val sizeBytes: Long,
  val direction: String,
  val createdAt: Long
)

data class CompanionConfig(
  val providerMode: ProviderMode = ProviderMode.AUTO,
  val intelligencePreset: String = "auto", // "auto" | "fast" | "max"
  val geminiModel: String = "gemini-3.5-flash-lite",
  val geminiThinkingLevel: String = "minimal", // "minimal" | "low" | "medium"
  val openRouterBaseUrl: String = "https://openrouter.ai/api/v1",
  val openRouterFastModel: String = "openrouter/free",
  val openRouterBalancedModel: String = "",
  val openRouterSmartModel: String = "anthropic/claude-sonnet-4",
  val openRouterDesktopModel: String = "",
  val openRouterVisionModel: String = "",
  val openRouterSearchModel: String = "",
  val openRouterImageModel: String = "",
  val bridgeUrl: String = "",
  val bridgeLanUrl: String = "",
  val bridgeDeviceId: String = "",
  val remoteMcpUrl: String = "",
  val voiceMode: VoiceOutputMode = VoiceOutputMode.ANDROID_NATIVE,
  val preferredTtsVoice: String = "",
  val offlineVoicePackId: String = "piper-alan",
  val kokoroSpeakerId: Int = 9, // 9=bm_george, 10=bm_lewis, 7=bf_emma, 8=bf_isabella
  val voiceSpeed: Float = 1.15f,
  val voiceExpressiveness: Float = 0.78f,
  val autoSpeakTypedReplies: Boolean = true,
  val commandPacks: CommandPackToggles = CommandPackToggles(),
  val theme: ThemePalette = ThemePalette.SLATE,
  val persona: String = "You are Mr. Handy, a cheerful, dignified, witty British gentleman robot butler running on Android. Keep replies concise and genuinely helpful.",
  val confirmDestructive: Boolean = true,
  val floatingSizeDp: Int = 62,
  val githubRepo: String = "FriedSushi87/mr-handy",
  val onboardingDismissed: Boolean = false,
  val hasGeminiKey: Boolean = false,
  val hasOpenRouterKey: Boolean = false,
  val hasBridgeToken: Boolean = false,
  val hasRemoteMcpToken: Boolean = false
)
