package com.mrhandy.companion

import android.app.Application
import android.net.Uri
import android.os.Environment
import android.provider.OpenableColumns
import com.mrhandy.companion.ai.AiProviderRouter
import com.mrhandy.companion.ai.ClassifiedIntent
import com.mrhandy.companion.ai.ExternalModelChoice
import com.mrhandy.companion.ai.IntentClassifier
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import com.mrhandy.companion.automation.DeviceExecutor
import com.mrhandy.companion.automation.HandyAccessibilityService
import com.mrhandy.companion.automation.HandyNotificationService
import com.mrhandy.companion.data.AgentActivityItem
import com.mrhandy.companion.data.AppUpdateInfo
import com.mrhandy.companion.data.BridgeFileItem
import com.mrhandy.companion.data.ButlerState
import com.mrhandy.companion.data.ChatMessage
import com.mrhandy.companion.data.CompanionBridgeClient
import com.mrhandy.companion.data.CompanionConfig
import com.mrhandy.companion.data.DeviceHealthSnapshot
import com.mrhandy.companion.data.ExecutionTarget
import com.mrhandy.companion.data.GithubUpdateManager
import com.mrhandy.companion.data.MemoryEntry
import com.mrhandy.companion.data.PendingApproval
import com.mrhandy.companion.data.PermissionHealth
import com.mrhandy.companion.data.PropagatedKeys
import com.mrhandy.companion.data.SecurePrefs
import com.mrhandy.companion.data.UserProfile
import com.mrhandy.companion.data.VoiceOutputMode
import com.mrhandy.companion.data.VoiceRoutine
import com.mrhandy.companion.voice.TtsVoiceChoice
import com.mrhandy.companion.voice.VoiceManager
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import org.json.JSONObject

/**
 * Shared Application Container & Reactive State Repository.
 * Keeps MainActivity (4-tab full UI) and FloatingButlerService (floating micro-robot + chat sheet)
 * perfectly synchronized in real time!
 */
class MrHandyApp : Application() {

  val appScope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)

  lateinit var prefs: SecurePrefs
    private set
  lateinit var executor: DeviceExecutor
    private set
  lateinit var bridge: CompanionBridgeClient
    private set
  lateinit var voice: VoiceManager
    private set
  lateinit var router: AiProviderRouter
    private set
  lateinit var updater: GithubUpdateManager
    private set

  private val _config = MutableStateFlow(CompanionConfig())
  val config: StateFlow<CompanionConfig> = _config

  private val _butlerState = MutableStateFlow(ButlerState.IDLE)
  val butlerState: StateFlow<ButlerState> = _butlerState

  private val _audioLevel = MutableStateFlow(0f)
  val audioLevel: StateFlow<Float> = _audioLevel

  private val _liveTranscript = MutableStateFlow("")
  val liveTranscript: StateFlow<String> = _liveTranscript

  private val _chatDraft = MutableStateFlow("")
  val chatDraft: StateFlow<String> = _chatDraft

  private val _streamingReply = MutableStateFlow<Pair<String, String>?>(null)
  val streamingReply: StateFlow<Pair<String, String>?> = _streamingReply

  private val _slowThinkingModel = MutableStateFlow<String?>(null)
  val slowThinkingModel: StateFlow<String?> = _slowThinkingModel

  private var activePromptJob: Job? = null
  private var activePromptText: String = ""
  private var activePromptSpeak: Boolean = true

  private val _speakingMessageId = MutableStateFlow<String?>(null)
  val speakingMessageId: StateFlow<String?> = _speakingMessageId

  private val _openChatTabEvent = MutableStateFlow(0)
  val openChatTabEvent: StateFlow<Int> = _openChatTabEvent

  fun requestOpenChatTab() {
    _openChatTabEvent.value += 1
  }

  private val _statusLine = MutableStateFlow("At your service, sir!")
  val statusLine: StateFlow<String> = _statusLine

  private val _target = MutableStateFlow(ExecutionTarget.AUTO)
  val target: StateFlow<ExecutionTarget> = _target

  private val _messages = MutableStateFlow(
    listOf(
      ChatMessage(
        role = "assistant",
        text = "Good day, sir! Mr. Handy is ready on Android. Tap the floating robot anytime to expand chat, tap outside to minimize, or swipe me up into the notification bar.",
        source = "Mr. Handy"
      )
    )
  )
  val messages: StateFlow<List<ChatMessage>> = _messages

  private val _activityLog = MutableStateFlow<List<AgentActivityItem>>(emptyList())
  val activityLog: StateFlow<List<AgentActivityItem>> = _activityLog

  private val _pendingApproval = MutableStateFlow<PendingApproval?>(null)
  val pendingApproval: StateFlow<PendingApproval?> = _pendingApproval
  private var approvalDeferred: CompletableDeferred<Boolean>? = null

  private val _bridgeOnline = MutableStateFlow(false)
  val bridgeOnline: StateFlow<Boolean> = _bridgeOnline

  private val _overlayActive = MutableStateFlow(false)
  val overlayActive: StateFlow<Boolean> = _overlayActive

  private val _overlayExpanded = MutableStateFlow(false)
  val overlayExpanded: StateFlow<Boolean> = _overlayExpanded

  private val _profile = MutableStateFlow(UserProfile())
  val profile: StateFlow<UserProfile> = _profile

  private val _memories = MutableStateFlow<List<MemoryEntry>>(emptyList())
  val memories: StateFlow<List<MemoryEntry>> = _memories

  private val _routines = MutableStateFlow<List<VoiceRoutine>>(emptyList())
  val routines: StateFlow<List<VoiceRoutine>> = _routines

  private val _health = MutableStateFlow(DeviceHealthSnapshot())
  val health: StateFlow<DeviceHealthSnapshot> = _health

  private val _permissions = MutableStateFlow(PermissionHealth())
  val permissions: StateFlow<PermissionHealth> = _permissions

  private val _bridgeFiles = MutableStateFlow<List<BridgeFileItem>>(emptyList())
  val bridgeFiles: StateFlow<List<BridgeFileItem>> = _bridgeFiles

  val activeNotifications = HandyNotificationService.notifications
  val accessibilityConnected = HandyAccessibilityService.connected
  val notificationListenerConnected = HandyNotificationService.connected

  override fun onCreate() {
    super.onCreate()
    prefs = SecurePrefs(this)
    executor = DeviceExecutor(this)
    bridge = CompanionBridgeClient(prefs)
    voice = VoiceManager(this, bridge, appScope)
    updater = GithubUpdateManager(this)

    _config.value = prefs.loadConfig()
    _profile.value = prefs.loadProfile()
    _memories.value = prefs.loadMemories()
    _routines.value = prefs.loadRoutines()
    val savedChat = prefs.loadChatHistory()
    if (savedChat.isNotEmpty()) {
      _messages.value = savedChat
    }
    voice.applyBestBritishVoice(_config.value.preferredTtsVoice)
    voice.updateVoiceTuning(
      speed = _config.value.voiceSpeed,
      expressiveness = _config.value.voiceExpressiveness,
      offlinePackId = _config.value.offlineVoicePackId,
      kokoroSpeakerId = _config.value.kokoroSpeakerId
    )

    router = AiProviderRouter(
      prefs = prefs,
      executor = executor,
      bridge = bridge,
      onToolActivity = { title, target, status, detail ->
        recordActivity(title, target, status, detail)
      },
      requestApproval = { toolName, summary, target ->
        awaitUserApproval(toolName, summary, target)
      },
      onSaveMemory = { title, category, details ->
        savePhoneMemory(title, category, details)
      }
    )

    refreshDeviceSnapshot()
    reconnectBridgeWebSocket()
  }

  fun setOverlayRunning(running: Boolean) {
    _overlayActive.value = running
    if (!running) _overlayExpanded.value = false
  }

  fun setOverlayExpanded(expanded: Boolean) {
    _overlayExpanded.value = expanded
  }

  fun setExecutionTarget(next: ExecutionTarget) {
    _target.value = next
  }

  fun setChatDraft(text: String) {
    _chatDraft.value = text
  }

  fun refreshDeviceSnapshot() {
    _health.value = executor.getDeviceHealth()
    _permissions.value = executor.getPermissionHealth()
  }

  fun recordActivity(title: String, target: String, status: String, detail: String) {
    val lowTitle = title.lowercase()
    val lowDetail = detail.lowercase()
    var undoLabel = ""
    var undoKind = ""
    var undoName = ""
    var undoVal = ""

    if (status == "ok") {
      when {
        lowTitle.contains("flashlight") && lowDetail.contains("on") -> {
          undoLabel = "Turn Flashlight OFF"; undoKind = "phone_prompt"; undoName = "turn off flashlight"
        }
        lowTitle.contains("flashlight") && lowDetail.contains("off") -> {
          undoLabel = "Turn Flashlight ON"; undoKind = "phone_prompt"; undoName = "turn on flashlight"
        }
        lowTitle.contains("set alarm") || (lowTitle == "android_alarms" && lowDetail.contains("set alarm")) -> {
          undoLabel = "Dismiss Alarm"; undoKind = "phone_prompt"; undoName = "dismiss my alarm"
        }
        (lowTitle.contains("windows_pc_action") || lowTitle.contains("home pc")) &&
          Regex("muted\\s+([a-z0-9._-]+)", RegexOption.IGNORE_CASE).containsMatchIn(detail) -> {
          val appMatch = Regex("muted\\s+([a-z0-9._-]+)", RegexOption.IGNORE_CASE).find(detail)?.groupValues?.getOrNull(1).orEmpty()
          if (appMatch.isNotBlank() && appMatch.lowercase() !in setOf("system", "audio")) {
            undoLabel = "Unmute $appMatch"; undoKind = "pc_action"; undoName = "unmute_app"; undoVal = appMatch
          } else {
            undoLabel = "Unmute PC"; undoKind = "pc_action"; undoName = "volume_mute_off"
          }
        }
        (lowTitle.contains("windows_pc_action") || lowTitle.contains("home pc")) &&
          lowDetail.contains("disabled windows notification") -> {
          undoLabel = "Re-enable PC Notifications"; undoKind = "pc_action"; undoName = "windows_notifications"; undoVal = "enable all"
        }
      }
    }

    val item = AgentActivityItem(
      title = title,
      target = target,
      status = status,
      detail = detail,
      undoLabel = undoLabel,
      undoActionKind = undoKind,
      undoActionName = undoName,
      undoActionValue = undoVal
    )
    _activityLog.update { (listOf(item) + it).take(80) }
  }

  fun runUndoAction(item: AgentActivityItem) {
    if (item.undoActionKind == "pc_action" && item.undoActionName.isNotBlank()) {
      appScope.launch {
        val (ok, msg) = bridge.sendPcAction(
          action = item.undoActionName,
          value = item.undoActionValue.ifBlank { null },
          kind = "quick_action"
        )
        recordActivity("Undo: ${item.undoLabel}", "Home PC", if (ok) "ok" else "error", msg)
      }
    } else if (item.undoActionKind == "phone_prompt" && item.undoActionName.isNotBlank()) {
      sendUserPrompt(item.undoActionName, speakReply = false)
    }
  }

  private suspend fun awaitUserApproval(toolName: String, summary: String, target: String): Boolean {
    val def = CompletableDeferred<Boolean>()
    approvalDeferred?.complete(false)
    approvalDeferred = def
    _pendingApproval.value = PendingApproval(toolName = toolName, summary = summary, target = target)
    _statusLine.value = "Approval requested: $toolName"
    return try {
      def.await()
    } finally {
      _pendingApproval.value = null
      approvalDeferred = null
    }
  }

  fun resolveApproval(allow: Boolean) {
    approvalDeferred?.complete(allow)
  }

  private fun appendMessageAndPersist(msg: ChatMessage) {
    _messages.update {
      val updated = (it + msg).takeLast(100)
      prefs.saveChatHistory(updated)
      updated
    }
  }

  private fun mergeSyncedChat(remote: List<ChatMessage>) {
    if (remote.isEmpty()) return
    _messages.update { existing ->
      val seen = HashSet<String>()
      val merged = mutableListOf<ChatMessage>()
      fun keyOf(m: ChatMessage) = "${m.role}|${m.text.trim().take(120)}|${m.timestampMs / 8000L}"
      for (e in existing) {
        val k = keyOf(e)
        if (seen.add(k)) merged.add(e)
      }
      for (r in remote) {
        val k = keyOf(r)
        if (seen.add(k)) merged.add(r)
      }
      val sorted = merged.sortedBy { it.timestampMs }.takeLast(100)
      prefs.saveChatHistory(sorted)
      sorted
    }
  }

  fun sendUserPrompt(prompt: String, speakReply: Boolean = true) {
    val clean = prompt.trim()
    if (clean.isEmpty()) return

    appendMessageAndPersist(ChatMessage(role = "user", text = clean, source = _target.value.label))
    activePromptText = clean
    activePromptSpeak = speakReply
    launchPromptExecution(clean, speakReply, forceFaster = false)
  }

  fun answerNowFaster() {
    val prompt = activePromptText.trim()
    if (prompt.isEmpty()) return
    activePromptJob?.cancel()
    activePromptJob = null
    _slowThinkingModel.value = null
    _streamingReply.value = null
    IntentClassifier.recordCorrection(prompt, ClassifiedIntent.FAST)
    _statusLine.value = "Switching to faster model…"
    launchPromptExecution(prompt, activePromptSpeak, forceFaster = true)
  }

  private fun launchPromptExecution(clean: String, speakReply: Boolean, forceFaster: Boolean) {
    activePromptJob?.cancel()
    _butlerState.value = ButlerState.THINKING
    _statusLine.value = if (forceFaster) "Answering faster…" else "Thinking…"
    _slowThinkingModel.value = null

    activePromptJob = appScope.launch {
      _streamingReply.value = null
      try {
        val result = router.processPrompt(
          prompt = clean,
          target = _target.value,
          history = _messages.value,
          forceFaster = forceFaster,
          onSlowModelStarted = { modelLabel ->
            _slowThinkingModel.value = modelLabel
            _statusLine.value = "$modelLabel working…"
          },
          onStreamText = { partial, src ->
            _streamingReply.value = src to partial
          }
        )
        _slowThinkingModel.value = null
        _streamingReply.value = null
        appendMessageAndPersist(ChatMessage(role = "assistant", text = result.text, source = result.source))
        _statusLine.value = result.source
        // Push local phone chat turns to Windows PC in background so both histories stay unified
        if (_bridgeOnline.value && _target.value != ExecutionTarget.WINDOWS_PC) {
          appScope.launch(Dispatchers.IO) {
            bridge.syncWithWindows(_profile.value, _memories.value, _messages.value.takeLast(30))
          }
        }
        if (speakReply) {
          voice.speak(
            text = result.text,
            mode = _config.value.voiceMode,
            onStart = {
              _butlerState.value = ButlerState.SPEAKING
              _audioLevel.value = 0.45f
            },
            onDone = {
              _butlerState.value = ButlerState.IDLE
              _audioLevel.value = 0f
            }
          )
        } else {
          _butlerState.value = ButlerState.IDLE
        }
      } catch (_: CancellationException) {
        _slowThinkingModel.value = null
        _streamingReply.value = null
      } catch (e: Exception) {
        _slowThinkingModel.value = null
        _streamingReply.value = null
        _butlerState.value = ButlerState.ERROR
        val err = e.message ?: "Request failed"
        _statusLine.value = err.take(60)
        appendMessageAndPersist(ChatMessage(role = "system", text = err, source = "Error"))
      }
    }
  }

  fun startVoiceCapture() {
    _liveTranscript.value = ""
    _butlerState.value = ButlerState.LISTENING
    _statusLine.value = "Listening…"
    voice.startListening(
      onPartial = { partial ->
        _liveTranscript.value = partial
        _statusLine.value = if (partial.isNotBlank()) "Heard: \"$partial\"" else "Listening…"
      },
      onResult = { heard ->
        _liveTranscript.value = ""
        sendUserPrompt(heard, speakReply = true)
      },
      onError = { err ->
        _liveTranscript.value = ""
        _butlerState.value = ButlerState.IDLE
        _audioLevel.value = 0f
        _statusLine.value = err
      },
      onRms = { lvl -> _audioLevel.value = lvl }
    )
  }

  fun stopVoiceNow() {
    _liveTranscript.value = ""
    _speakingMessageId.value = null
    voice.stopListening()
    voice.stopSpeaking()
    _butlerState.value = ButlerState.IDLE
    _audioLevel.value = 0f
    _statusLine.value = "Standing by"
  }

  fun listBritishVoices(): List<TtsVoiceChoice> = voice.listBritishVoices()

  fun speakMessageText(text: String, messageId: String? = null) {
    val clean = text.trim()
    if (clean.isEmpty()) return
    _speakingMessageId.value = messageId
    voice.speak(
      text = clean,
      mode = _config.value.voiceMode,
      onStart = {
        _butlerState.value = ButlerState.SPEAKING
        _audioLevel.value = 0.45f
      },
      onDone = {
        _speakingMessageId.value = null
        _butlerState.value = ButlerState.IDLE
        _audioLevel.value = 0f
      }
    )
  }

  fun fetchOpenRouterModels(
    baseUrl: String,
    apiKeyOverride: String? = null,
    onDone: (Boolean, List<ExternalModelChoice>, String) -> Unit
  ) {
    appScope.launch {
      val key = apiKeyOverride?.takeIf { it.isNotBlank() } ?: prefs.getOpenRouterApiKey()
      val (ok, list, msg) = router.fetchExternalModels(baseUrl, key)
      onDone(ok, list, msg)
    }
  }

  fun testRemoteMcp(
    url: String,
    tokenOverride: String? = null,
    onDone: (Boolean, String) -> Unit
  ) {
    appScope.launch {
      val tok = tokenOverride?.takeIf { it.isNotBlank() } ?: prefs.getRemoteMcpToken()
      val (ok, msg) = router.testRemoteMcp(url, tok)
      onDone(ok, msg)
    }
  }

  fun quickSaveConfig(updated: CompanionConfig) {
    val prev = _config.value
    prefs.saveConfig(updated)
    _config.value = prefs.loadConfig()
    voice.updateVoiceTuning(
      speed = _config.value.voiceSpeed,
      expressiveness = _config.value.voiceExpressiveness,
      offlinePackId = _config.value.offlineVoicePackId,
      kokoroSpeakerId = _config.value.kokoroSpeakerId
    )
    voice.applyBestBritishVoice(_config.value.preferredTtsVoice)
    if (prev.bridgeUrl != updated.bridgeUrl || prev.bridgeLanUrl != updated.bridgeLanUrl) {
      bridge.invalidateRouteCache()
      reconnectBridgeWebSocket()
    }
  }

  fun previewVoice(
    mode: VoiceOutputMode,
    preferredVoiceName: String,
    speed: Float = _config.value.voiceSpeed,
    expressiveness: Float = _config.value.voiceExpressiveness,
    offlinePackId: String = _config.value.offlineVoicePackId,
    kokoroSpeakerId: Int = _config.value.kokoroSpeakerId
  ) {
    voice.updateVoiceTuning(speed, expressiveness, offlinePackId, kokoroSpeakerId)
    voice.applyBestBritishVoice(preferredVoiceName)
    voice.speak(
      text = "Good day, sir! Mr. Handy reporting for duty on your Android device.",
      mode = mode,
      onStart = {
        _butlerState.value = ButlerState.SPEAKING
        _audioLevel.value = 0.45f
      },
      onDone = {
        _butlerState.value = ButlerState.IDLE
        _audioLevel.value = 0f
      }
    )
  }

  fun savePhoneMemory(title: String, category: String, details: String) {
    val entry = MemoryEntry(
      id = "mob-${System.currentTimeMillis()}",
      title = title.take(80),
      category = category.ifBlank { "note" },
      details = details.take(400),
      status = "confirmed",
      updatedAt = System.currentTimeMillis()
    )
    _memories.update {
      val next = (listOf(entry) + it).take(60)
      prefs.saveMemories(next)
      next
    }
    recordActivity("Saved Memory", "Phone", "ok", entry.title)
    if (_bridgeOnline.value) {
      appScope.launch(Dispatchers.IO) {
        bridge.syncWithWindows(_profile.value, _memories.value, _messages.value.takeLast(30))
      }
    }
  }

  fun dismissOnboarding() {
    val next = prefs.loadConfig().copy(onboardingDismissed = true)
    prefs.saveConfig(next)
    _config.value = prefs.loadConfig()
  }

  fun updateConfiguration(
    updated: CompanionConfig,
    newGeminiKey: String? = null,
    newOpenRouterKey: String? = null,
    newRemoteMcpToken: String? = null
  ) {
    if (!newGeminiKey.isNullOrBlank()) prefs.setGeminiApiKey(newGeminiKey)
    if (!newOpenRouterKey.isNullOrBlank()) prefs.setOpenRouterApiKey(newOpenRouterKey)
    if (!newRemoteMcpToken.isNullOrBlank()) prefs.setRemoteMcpToken(newRemoteMcpToken)
    prefs.saveConfig(updated)
    _config.value = prefs.loadConfig()
    voice.updateVoiceTuning(
      speed = _config.value.voiceSpeed,
      expressiveness = _config.value.voiceExpressiveness,
      offlinePackId = _config.value.offlineVoicePackId,
      kokoroSpeakerId = _config.value.kokoroSpeakerId
    )
    voice.applyBestBritishVoice(_config.value.preferredTtsVoice)
    bridge.invalidateRouteCache()
    reconnectBridgeWebSocket()
  }

  private fun applyPropagatedKeys(keys: PropagatedKeys): String {
    var count = 0
    val labels = mutableListOf<String>()
    if (keys.geminiApiKey.isNotBlank()) {
      prefs.setGeminiApiKey(keys.geminiApiKey)
      count++
      labels.add("Gemini")
    }
    if (keys.externalApiKey.isNotBlank()) {
      prefs.setOpenRouterApiKey(keys.externalApiKey)
      count++
      labels.add(if (keys.externalProvider == "openai") "OpenAI" else "OpenRouter")
    }
    val cur = prefs.loadConfig()
    prefs.saveConfig(
      cur.copy(
        openRouterBaseUrl = keys.externalBaseUrl.ifBlank { cur.openRouterBaseUrl },
        openRouterFastModel = keys.externalFastModel.ifBlank { cur.openRouterFastModel },
        openRouterBalancedModel = keys.externalBalancedModel.ifBlank { cur.openRouterBalancedModel },
        openRouterSmartModel = keys.externalModel.ifBlank { cur.openRouterSmartModel },
        openRouterDesktopModel = keys.externalDesktopModel.ifBlank { cur.openRouterDesktopModel },
        openRouterVisionModel = keys.externalVisionModel.ifBlank { cur.openRouterVisionModel },
        openRouterSearchModel = keys.externalSearchModel.ifBlank { cur.openRouterSearchModel },
        openRouterImageModel = keys.externalImageModel.ifBlank { cur.openRouterImageModel }
      )
    )
    _config.value = prefs.loadConfig()
    return if (count > 0) "Saved ${labels.joinToString(" + ")} key(s) into Android Keystore." else ""
  }

  fun pairFromQrPayload(raw: String, onDone: (Boolean, String) -> Unit) {
    val clean = raw.trim()
    var url = ""
    var lan = ""
    var code = ""
    try {
      if (clean.startsWith("mrhandy://", ignoreCase = true)) {
        val uri = Uri.parse(clean)
        url = uri.getQueryParameter("remote")?.takeIf { it.isNotBlank() }
          ?: uri.getQueryParameter("url").orEmpty()
        lan = uri.getQueryParameter("lan").orEmpty()
        code = uri.getQueryParameter("code").orEmpty()
      } else if (clean.startsWith("{")) {
        val j = JSONObject(clean)
        url = j.optString("remote").ifBlank { j.optString("url") }
        lan = j.optString("lan")
        code = j.optString("code")
      } else {
        // Handle clipboard format: "https://... | code=123456"
        val urlMatch = Regex("https?://[^\\s|]+").find(clean)
        val codeMatch = Regex("(?:code\\s*=\\s*|\\b)(\\d{6})\\b").find(clean)
        url = urlMatch?.value.orEmpty()
        code = codeMatch?.groupValues?.getOrNull(1).orEmpty()
      }
    } catch (_: Exception) {
      // fall through
    }
    if (url.isBlank() && lan.isBlank()) {
      onDone(false, "Could not find a Bridge URL in that QR code.")
      return
    }
    if (code.length != 6) {
      onDone(false, "Could not find a 6-digit pairing code in that QR code.")
      return
    }
    pairWithHomePc(url.ifBlank { lan }, code, lanFallback = lan, onDone = onDone)
  }

  fun pairWithHomePc(
    url: String,
    code: String,
    lanFallback: String = "",
    onDone: (Boolean, String) -> Unit
  ) {
    appScope.launch {
      val res = bridge.pair(url, code, lanFallback)
      if (res.ok && res.token.isNotBlank()) {
        prefs.setBridgeToken(res.token)
        val cur = prefs.loadConfig()
        val savedRemote = res.tunnelUrl.ifBlank { url.trim().trimEnd('/') }
        val savedLan = res.lanUrl.ifBlank { lanFallback.trim().trimEnd('/') }.ifBlank { cur.bridgeLanUrl }
        prefs.saveConfig(
          cur.copy(
            bridgeUrl = savedRemote,
            bridgeLanUrl = savedLan,
            bridgeDeviceId = res.deviceId
          )
        )
        _config.value = prefs.loadConfig()
        res.sync?.let { applySyncResult(it) }
        val keyMsg = res.keys?.let { applyPropagatedKeys(it) }.orEmpty()
        reconnectBridgeWebSocket()
        recordActivity("Paired with Home PC", "Windows PC", "ok", "Device ID: ${res.deviceId}${if (keyMsg.isNotBlank()) " • $keyMsg" else ""}")
        val summary = buildString {
          append("Paired with Home PC! Synced ${_memories.value.size} memories & ${_routines.value.size} routines.")
          if (keyMsg.isNotBlank()) append(" $keyMsg")
        }
        _statusLine.value = "Paired with Home PC ✓"
        onDone(true, summary)
      } else {
        onDone(false, res.error ?: "Pairing failed")
      }
    }
  }

  fun pullApiKeysFromHomePc(onDone: (Boolean, String) -> Unit = { _, _ -> }) {
    appScope.launch {
      val res = bridge.pullKeysFromWindows()
      if (res.ok && res.keys != null) {
        val msg = applyPropagatedKeys(res.keys).ifBlank { "No API keys found on Home PC." }
        recordActivity("Synced API Keys from PC", "Windows PC", "ok", msg)
        _statusLine.value = msg
        onDone(true, msg)
      } else {
        onDone(false, res.error ?: "Could not pull API keys from Home PC.")
      }
    }
  }

  fun syncNowWithHomePc(onDone: (Boolean, String) -> Unit) {
    appScope.launch {
      val res = bridge.syncWithWindows(_profile.value, _memories.value, _messages.value.takeLast(50))
      if (res.ok) {
        applySyncResult(res)
        recordActivity("Synced Memory & Chat", "Windows PC", "ok", "${res.memories.size} memories • ${res.chatHistory.size} chats")
        onDone(true, "Synced ${res.memories.size} memories, ${res.routines.size} routines & chat history with Home PC!")
      } else {
        onDone(false, res.error ?: "Sync failed")
      }
    }
  }

  private fun applySyncResult(res: com.mrhandy.companion.data.BridgeSyncResult) {
    res.profile?.let {
      prefs.saveProfile(it)
      _profile.value = it
    }
    if (res.memories.isNotEmpty()) {
      prefs.saveMemories(res.memories)
      _memories.value = res.memories
    }
    if (res.routines.isNotEmpty()) {
      prefs.saveRoutines(res.routines)
      _routines.value = res.routines
    }
    if (res.chatHistory.isNotEmpty()) {
      mergeSyncedChat(res.chatHistory)
    }
    if (res.pendingFiles.isNotEmpty()) {
      _bridgeFiles.value = res.pendingFiles
    }
    val cur = prefs.loadConfig()
    val nextCfg = cur.copy(
      persona = res.persona?.takeIf { it.isNotBlank() } ?: cur.persona,
      bridgeLanUrl = res.lanUrl?.takeIf { it.isNotBlank() } ?: cur.bridgeLanUrl,
      bridgeUrl = res.tunnelUrl?.takeIf { it.isNotBlank() } ?: cur.bridgeUrl
    )
    if (nextCfg != cur) {
      prefs.saveConfig(nextCfg)
      _config.value = prefs.loadConfig()
    }
    if (res.shareApiKeysEnabled && !nextCfg.hasGeminiKey && !nextCfg.hasOpenRouterKey) {
      pullApiKeysFromHomePc()
    }
  }

  fun sendUriFileToHomePc(uri: Uri, onDone: (Boolean, String) -> Unit) {
    appScope.launch(Dispatchers.IO) {
      try {
        var name = "shared-file"
        contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { c ->
          if (c.moveToFirst()) {
            val idx = c.getColumnIndex(OpenableColumns.DISPLAY_NAME)
            if (idx >= 0) name = c.getString(idx) ?: name
          }
        }
        val mime = contentResolver.getType(uri) ?: "application/octet-stream"
        val bytes = contentResolver.openInputStream(uri)?.use { it.readBytes() }
        if (bytes == null) {
          appScope.launch { onDone(false, "Could not read selected file.") }
          return@launch
        }
        val (ok, msg) = bridge.uploadFileToPc(name, mime, bytes)
        recordActivity("Send File -> PC", "Windows PC", if (ok) "ok" else "error", "$name (${bytes.size / 1024} KB)")
        appScope.launch {
          if (ok) appendMessageAndPersist(ChatMessage(role = "system", text = "📤 $msg", source = "File Bridge"))
          onDone(ok, msg)
        }
      } catch (e: Exception) {
        appScope.launch { onDone(false, e.message ?: "File transfer failed") }
      }
    }
  }

  fun refreshBridgeFiles() {
    appScope.launch {
      val (ok, files) = bridge.listBridgeFiles()
      if (ok) _bridgeFiles.value = files.filter { it.direction == "pc_to_phone" }
    }
  }

  fun downloadFileFromHomePc(item: BridgeFileItem, onDone: (Boolean, String) -> Unit) {
    appScope.launch {
      val dlDir = java.io.File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS), "MrHandy")
      val (ok, msg) = bridge.downloadBridgeFile(item, dlDir)
      recordActivity("Download File <- PC", "Phone", if (ok) "ok" else "error", "${item.filename}: $msg")
      onDone(ok, msg)
    }
  }

  fun reconnectBridgeWebSocket() {
    bridge.connectWebSocket(
      onConnectedChange = { online ->
        _bridgeOnline.value = online
        if (online) {
          refreshBridgeFiles()
          val cur = prefs.loadConfig()
          if (!cur.hasGeminiKey && !cur.hasOpenRouterKey) {
            pullApiKeysFromHomePc()
          }
        }
      },
      onSyncEvent = { syncRes -> applySyncResult(syncRes) },
      onChatEvent = { syncedMsgs -> mergeSyncedChat(syncedMsgs) },
      onFileEvent = { fileItem ->
        _bridgeFiles.update { listOf(fileItem) + it.filterNot { existing -> existing.id == fileItem.id } }
        appendMessageAndPersist(
          ChatMessage(
            role = "system",
            text = "📥 Home PC sent \"${fileItem.filename}\" (${fileItem.sizeBytes / 1024} KB). Open Device tab -> PC File Bridge to download!",
            source = "File Bridge"
          )
        )
        _statusLine.value = "File received from PC: ${fileItem.filename}"
      },
      onRemoteToolCall = { _, name, args, reply ->
        appScope.launch(Dispatchers.IO) {
          recordActivity("Remote PC -> Phone: $name", "Phone", "running", args.toString().take(100))
          val out = router.executeGuardedTool(name, args, isRemoteOrigin = true)
          recordActivity("Remote PC -> Phone: $name", "Phone", if (out.optBoolean("ok")) "ok" else "error", out.toString().take(120))
          reply(out)
        }
      }
    )
  }

  fun checkForAppUpdate(onDone: (AppUpdateInfo) -> Unit) {
    appScope.launch {
      val info = updater.checkLatestRelease(_config.value.githubRepo)
      onDone(info)
    }
  }

  fun downloadAndInstallUpdate(
    info: AppUpdateInfo,
    onProgress: (Int) -> Unit,
    onDone: (Boolean, String) -> Unit
  ) {
    appScope.launch {
      val (ok, msg) = updater.downloadAndLaunchInstall(info.apkDownloadUrl, info.sha256Url, onProgress)
      onDone(ok, msg)
    }
  }

  fun clearChat() {
    val reset = listOf(
      ChatMessage(role = "assistant", text = "Chat cleared. Ready at your service, sir!", source = "Mr. Handy")
    )
    _messages.value = reset
    prefs.saveChatHistory(reset)
  }
}
