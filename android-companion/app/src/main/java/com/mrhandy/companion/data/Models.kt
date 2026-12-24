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
  PIPER_OFFLINE("piper", "Offline British Neural (Piper Alan)"),
  ANDROID_NATIVE("native", "Android System TTS (Offline)"),
  WINDOWS_BRIDGE("windows", "Home PC Neural Voice (Edge/Piper)"),
  MUTED("muted", "Silent (Text Only)");

  companion object {
    fun fromId(id: String?): VoiceOutputMode = entries.firstOrNull { it.id == id } ?: ANDROID_NATIVE
  }
}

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
  val externalModel: String = "anthropic/claude-sonnet-4"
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
  val geminiModel: String = "gemini-3.5-flash-lite",
  val openRouterBaseUrl: String = "https://openrouter.ai/api/v1",
  val openRouterFastModel: String = "openrouter/free",
  val openRouterSmartModel: String = "anthropic/claude-sonnet-4",
  val bridgeUrl: String = "",
  val bridgeLanUrl: String = "",
  val bridgeDeviceId: String = "",
  val voiceMode: VoiceOutputMode = VoiceOutputMode.ANDROID_NATIVE,
  val preferredTtsVoice: String = "",
  val autoSpeakTypedReplies: Boolean = true,
  val theme: ThemePalette = ThemePalette.SLATE,
  val persona: String = "You are Mr. Handy, a cheerful, dignified, witty British gentleman robot butler running on Android. Keep replies concise and genuinely helpful.",
  val confirmDestructive: Boolean = true,
  val floatingSizeDp: Int = 62,
  val githubRepo: String = "FriedSushi87/mr-handy",
  val onboardingDismissed: Boolean = false,
  val hasGeminiKey: Boolean = false,
  val hasOpenRouterKey: Boolean = false,
  val hasBridgeToken: Boolean = false
)
