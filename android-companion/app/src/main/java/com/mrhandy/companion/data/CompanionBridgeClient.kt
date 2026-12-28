package com.mrhandy.companion.data

import android.os.Build
import android.os.Handler
import android.os.Looper
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.TimeUnit

data class BridgeSyncResult(
  val ok: Boolean,
  val profile: UserProfile? = null,
  val memories: List<MemoryEntry> = emptyList(),
  val routines: List<VoiceRoutine> = emptyList(),
  val chatHistory: List<ChatMessage> = emptyList(),
  val pendingFiles: List<BridgeFileItem> = emptyList(),
  val persona: String? = null,
  val lanUrl: String? = null,
  val tunnelUrl: String? = null,
  val shareApiKeysEnabled: Boolean = false,
  val error: String? = null
)

data class BridgePairResult(
  val ok: Boolean,
  val deviceId: String = "",
  val token: String = "",
  val lanUrl: String = "",
  val tunnelUrl: String = "",
  val keys: PropagatedKeys? = null,
  val sync: BridgeSyncResult? = null,
  val error: String? = null
)

data class BridgeChatResult(
  val ok: Boolean,
  val text: String = "",
  val model: String = "",
  val source: String = "",
  val error: String? = null
)

data class BridgeKeyPullResult(
  val ok: Boolean,
  val keys: PropagatedKeys? = null,
  val error: String? = null
)

/**
 * Authenticated HTTP + Auto-Reconnecting WebSocket client for Mr. Handy's Windows Companion Bridge:
 * - Dual-URL automatic switching: prefers fast direct Home Wi-Fi LAN URL when reachable, seamlessly falling back to Remote HTTPS Tunnel
 * - Supports QR / 6-digit pairing, secure API key propagation into Android Keystore, bidirectional Memory/Profile/Routine sync,
 *   Two-Tier Local Qwen / Tiered Gemini routing, Windows Neural TTS, and reverse Android tool RPCs over WebSocket.
 */
class CompanionBridgeClient(private val prefs: SecurePrefs) {
  private val jsonMedia = "application/json; charset=utf-8".toMediaType()
  private val mainHandler = Handler(Looper.getMainLooper())

  private val http = OkHttpClient.Builder()
    .connectTimeout(10, TimeUnit.SECONDS)
    .readTimeout(45, TimeUnit.SECONDS)
    .writeTimeout(20, TimeUnit.SECONDS)
    .pingInterval(25, TimeUnit.SECONDS)
    .build()

  private val fastProbeHttp = OkHttpClient.Builder()
    .connectTimeout(1600, TimeUnit.MILLISECONDS)
    .readTimeout(1600, TimeUnit.MILLISECONDS)
    .build()

  private val wsGen = java.util.concurrent.atomic.AtomicInteger(0)
  @Volatile private var ws: WebSocket? = null
  @Volatile private var activeBaseUrlCache: String = ""
  @Volatile private var activeBaseUrlAt: Long = 0L
  @Volatile private var wsIntentionalClose = false
  @Volatile private var wsReconnectAttempt = 0
  private var pendingReconnectRunnable: Runnable? = null

  private var wsOnConnected: ((Boolean) -> Unit)? = null
  private var wsOnSync: ((BridgeSyncResult) -> Unit)? = null
  private var wsOnChatUpdated: ((List<ChatMessage>) -> Unit)? = null
  private var wsOnFileReceived: ((BridgeFileItem) -> Unit)? = null
  private var wsOnRemoteToolCall: ((String, String, JSONObject, (JSONObject) -> Unit) -> Unit)? = null

  fun cleanBaseUrl(raw: String): String {
    var u = raw.trim().trimEnd('/')
    if (u.isNotBlank() && !u.startsWith("http://") && !u.startsWith("https://")) {
      u = if (u.contains("trycloudflare.com") || u.contains(".ts.net")) "https://$u" else "http://$u"
    }
    return u
  }

  fun invalidateRouteCache() {
    activeBaseUrlCache = ""
    activeBaseUrlAt = 0L
  }

  /**
   * Automatically resolves the fastest reachable Bridge URL:
   * 1. If Home Wi-Fi LAN URL is saved and responds within ~1.6s, use direct LAN (zero cloud hops!).
   * 2. Otherwise use the Remote HTTPS Tunnel / primary Bridge URL.
   */
  private fun resolveBestBaseUrl(forceRefresh: Boolean = false): String {
    val now = System.currentTimeMillis()
    if (!forceRefresh && activeBaseUrlCache.isNotBlank() && now - activeBaseUrlAt < 45_000L) {
      return activeBaseUrlCache
    }
    val cfg = prefs.loadConfig()
    val lan = cleanBaseUrl(cfg.bridgeLanUrl)
    val remote = cleanBaseUrl(cfg.bridgeUrl)

    if (lan.isNotBlank() && lan != remote) {
      try {
        val probe = Request.Builder().url("$lan/api/v1/health").get().build()
        fastProbeHttp.newCall(probe).execute().use { res ->
          if (res.isSuccessful) {
            activeBaseUrlCache = lan
            activeBaseUrlAt = now
            return lan
          }
        }
      } catch (_: Exception) {
        // Not on home Wi-Fi; fall back cleanly to remote tunnel
      }
    }

    val chosen = remote.ifBlank { lan }
    if (chosen.isNotBlank()) {
      activeBaseUrlCache = chosen
      activeBaseUrlAt = now
    }
    return chosen
  }

  private fun parseKeysJson(obj: JSONObject?): PropagatedKeys? {
    if (obj == null) return null
    val gem = obj.optString("geminiApiKey", "").trim()
    val ext = obj.optString("externalApiKey", "").trim()
    if (gem.isBlank() && ext.isBlank()) return null
    return PropagatedKeys(
      geminiApiKey = gem,
      externalApiKey = ext,
      externalProvider = obj.optString("externalProvider", "none"),
      externalBaseUrl = obj.optString("externalBaseUrl", "https://openrouter.ai/api/v1"),
      externalFastModel = obj.optString("externalFastModel", "openrouter/free"),
      externalBalancedModel = obj.optString("externalBalancedModel", ""),
      externalModel = obj.optString("externalModel", "anthropic/claude-sonnet-4"),
      externalDesktopModel = obj.optString("externalDesktopModel", ""),
      externalVisionModel = obj.optString("externalVisionModel", ""),
      externalSearchModel = obj.optString("externalSearchModel", ""),
      externalImageModel = obj.optString("externalImageModel", "")
    )
  }

  suspend fun pair(baseUrl: String, code: String, lanFallback: String = ""): BridgePairResult =
    withContext(Dispatchers.IO) {
      val candidates = listOf(cleanBaseUrl(baseUrl), cleanBaseUrl(lanFallback)).filter { it.isNotBlank() }.distinct()
      if (candidates.isEmpty()) {
        return@withContext BridgePairResult(false, error = "Enter your Home PC Bridge URL or scan the QR code.")
      }
      val payload = JSONObject()
        .put("code", code.filter { it.isDigit() })
        .put("deviceName", "${Build.MANUFACTURER} ${Build.MODEL}".trim())
        .put("platform", "android")

      var lastErr = "Pairing failed"
      for (cleanUrl in candidates) {
        val req = Request.Builder()
          .url("$cleanUrl/api/v1/pair")
          .post(payload.toString().toRequestBody(jsonMedia))
          .build()

        try {
          http.newCall(req).execute().use { res ->
            val body = res.body?.string().orEmpty()
            val json = JSONObject(body.ifBlank { "{}" })
            if (!res.isSuccessful || !json.optBoolean("ok", false)) {
              lastErr = json.optString("error", "HTTP ${res.code}")
              // If server explicitly rejected the code (401), don't retry another URL
              if (res.code == 401) {
                return@withContext BridgePairResult(false, error = lastErr)
              }
              return@use
            }
            val deviceId = json.optString("deviceId")
            val token = json.optString("token")
            val lanArr = json.optJSONArray("lanUrls")
            val firstLan = lanArr?.optString(0).orEmpty().ifBlank { lanFallback }
            val tunnel = json.optString("tunnelUrl", "").ifBlank {
              if (cleanUrl.startsWith("https://")) cleanUrl else ""
            }
            val keys = parseKeysJson(json.optJSONObject("keys"))
            val syncParsed = json.optJSONObject("sync")?.let { parseSyncJson(it) }
            invalidateRouteCache()
            return@withContext BridgePairResult(
              ok = true,
              deviceId = deviceId,
              token = token,
              lanUrl = firstLan,
              tunnelUrl = tunnel,
              keys = keys,
              sync = syncParsed
            )
          }
        } catch (e: Exception) {
          lastErr = e.message ?: "Pairing failed"
        }
      }
      BridgePairResult(false, error = lastErr)
    }

  suspend fun pullKeysFromWindows(): BridgeKeyPullResult = withContext(Dispatchers.IO) {
    val url = resolveBestBaseUrl()
    val token = prefs.getBridgeToken()
    if (url.isBlank() || token.isBlank()) {
      return@withContext BridgeKeyPullResult(false, error = "Not paired with Home PC yet.")
    }

    val req = Request.Builder()
      .url("$url/api/v1/keys/pull")
      .header("Authorization", "Bearer $token")
      .post("{}".toRequestBody(jsonMedia))
      .build()

    try {
      http.newCall(req).execute().use { res ->
        val json = JSONObject(res.body?.string().orEmpty().ifBlank { "{}" })
        if (!res.isSuccessful || !json.optBoolean("ok", false)) {
          return@withContext BridgeKeyPullResult(false, error = json.optString("error", "HTTP ${res.code}"))
        }
        val keys = parseKeysJson(json)
        if (keys == null) {
          return@withContext BridgeKeyPullResult(false, error = "No Gemini or OpenRouter API keys are configured on your Home PC yet.")
        }
        BridgeKeyPullResult(ok = true, keys = keys)
      }
    } catch (e: Exception) {
      invalidateRouteCache()
      BridgeKeyPullResult(false, error = e.message ?: "Could not reach Home PC to pull keys.")
    }
  }

  suspend fun syncWithWindows(
    localProfile: UserProfile,
    localMemories: List<MemoryEntry>,
    localChat: List<ChatMessage> = emptyList()
  ): BridgeSyncResult = withContext(Dispatchers.IO) {
    val url = resolveBestBaseUrl()
    val token = prefs.getBridgeToken()
    if (url.isBlank() || token.isBlank()) {
      return@withContext BridgeSyncResult(false, error = "Not paired with Home PC yet.")
    }

    val memArr = JSONArray()
    for (m in localMemories.take(60)) {
      memArr.put(
        JSONObject()
          .put("id", m.id)
          .put("title", m.title)
          .put("category", m.category)
          .put("details", m.details)
          .put("status", m.status)
          .put("updatedAt", m.updatedAt)
      )
    }
    val chatArr = JSONArray()
    for (c in localChat.takeLast(50)) {
      chatArr.put(
        JSONObject()
          .put("id", c.id)
          .put("role", c.role)
          .put("text", c.text.take(4000))
          .put("source", c.source)
          .put("timestamp", c.timestampMs)
      )
    }
    val payload = JSONObject()
      .put(
        "profile",
        JSONObject()
          .put("location", localProfile.location)
          .put("browser", localProfile.browser)
          .put("musicService", localProfile.musicService)
          .put("units", localProfile.units)
          .put("editor", localProfile.editor)
      )
      .put("memories", memArr)
      .put("chatHistory", chatArr)

    val req = Request.Builder()
      .url("$url/api/v1/sync")
      .header("Authorization", "Bearer $token")
      .post(payload.toString().toRequestBody(jsonMedia))
      .build()

    try {
      http.newCall(req).execute().use { res ->
        val body = res.body?.string().orEmpty()
        val json = JSONObject(body.ifBlank { "{}" })
        if (!res.isSuccessful || !json.optBoolean("ok", false)) {
          return@withContext BridgeSyncResult(false, error = json.optString("error", "HTTP ${res.code}"))
        }
        parseSyncJson(json)
      }
    } catch (e: Exception) {
      invalidateRouteCache()
      BridgeSyncResult(false, error = e.message ?: "Sync failed")
    }
  }

  suspend fun chatViaWindows(
    prompt: String,
    provider: String = "local-qwen",
    history: List<ChatMessage> = emptyList()
  ): BridgeChatResult = withContext(Dispatchers.IO) {
    val url = resolveBestBaseUrl()
    val token = prefs.getBridgeToken()
    if (url.isBlank() || token.isBlank()) {
      return@withContext BridgeChatResult(false, error = "Pair with your Home PC in Configuration first.")
    }

    val histArr = JSONArray()
    for (m in history.takeLast(8)) {
      if (m.role == "user" || m.role == "assistant") {
        histArr.put(JSONObject().put("role", m.role).put("text", m.text))
      }
    }
    val payload = JSONObject()
      .put("prompt", prompt)
      .put("provider", provider)
      .put("includeMemory", true)
      .put("history", histArr)

    val req = Request.Builder()
      .url("$url/api/v1/chat")
      .header("Authorization", "Bearer $token")
      .post(payload.toString().toRequestBody(jsonMedia))
      .build()

    try {
      http.newCall(req).execute().use { res ->
        val body = res.body?.string().orEmpty()
        val json = JSONObject(body.ifBlank { "{}" })
        if (!res.isSuccessful || !json.optBoolean("ok", false)) {
          return@withContext BridgeChatResult(false, error = json.optString("error", "HTTP ${res.code}"))
        }
        BridgeChatResult(
          ok = true,
          text = json.optString("text"),
          model = json.optString("model", "local"),
          source = json.optString("source", "Home PC")
        )
      }
    } catch (e: Exception) {
      invalidateRouteCache()
      BridgeChatResult(false, error = e.message ?: "Home PC unreachable")
    }
  }

  suspend fun sendPcAction(action: String, value: String? = null, kind: String = "quick_action"): Pair<Boolean, String> =
    withContext(Dispatchers.IO) {
      val url = resolveBestBaseUrl()
      val token = prefs.getBridgeToken()
      if (url.isBlank() || token.isBlank()) {
        return@withContext false to "Not paired with Home PC."
      }
      val payload = JSONObject().put("kind", kind)
      if (kind == "routine") {
        payload.put("trigger", action)
      } else if (kind == "pin_workshop") {
        payload.put("title", action).put("content", value.orEmpty())
      } else {
        payload.put("action", action)
        if (value != null) payload.put("value", value)
      }

      val req = Request.Builder()
        .url("$url/api/v1/pc/action")
        .header("Authorization", "Bearer $token")
        .post(payload.toString().toRequestBody(jsonMedia))
        .build()

      try {
        http.newCall(req).execute().use { res ->
          val json = JSONObject(res.body?.string().orEmpty().ifBlank { "{}" })
          val ok = res.isSuccessful && json.optBoolean("ok", false)
          val msg = json.optString("message", json.optString("error", "HTTP ${res.code}"))
          ok to msg
        }
      } catch (e: Exception) {
        invalidateRouteCache()
        false to (e.message ?: "PC action failed")
      }
    }

  suspend fun searchWebViaWindows(query: String): Pair<Boolean, String> = withContext(Dispatchers.IO) {
    val url = resolveBestBaseUrl()
    val token = prefs.getBridgeToken()
    if (url.isBlank() || token.isBlank()) return@withContext false to "Not paired"
    val req = Request.Builder()
      .url("$url/api/v1/web/search")
      .header("Authorization", "Bearer $token")
      .post(JSONObject().put("query", query).toString().toRequestBody(jsonMedia))
      .build()
    try {
      http.newCall(req).execute().use { res ->
        val json = JSONObject(res.body?.string().orEmpty().ifBlank { "{}" })
        if (!res.isSuccessful || !json.optBoolean("ok", false)) {
          return@withContext false to json.optString("error", "HTTP ${res.code}")
        }
        val ans = json.optString("answer", "").trim()
        if (ans.isBlank()) return@withContext false to "Empty web result"
        true to ans
      }
    } catch (e: Exception) {
      false to (e.message ?: "Bridge search unreachable")
    }
  }

  suspend fun spawnWindowsAgent(
    kind: String,
    title: String,
    prompt: String,
    delayMinutes: Int? = null,
    intervalMinutes: Int? = null
  ): Pair<Boolean, String> = withContext(Dispatchers.IO) {
    val url = resolveBestBaseUrl()
    val token = prefs.getBridgeToken()
    if (url.isBlank() || token.isBlank()) return@withContext false to "Pair with your Home PC first."
    val payload = JSONObject()
      .put("kind", kind)
      .put("title", title.take(80))
      .put("prompt", prompt.take(1200))
    if (delayMinutes != null && delayMinutes > 0) payload.put("delayMinutes", delayMinutes)
    if (intervalMinutes != null && intervalMinutes > 0) payload.put("intervalMinutes", intervalMinutes)
    val req = Request.Builder()
      .url("$url/api/v1/agents")
      .header("Authorization", "Bearer $token")
      .post(payload.toString().toRequestBody(jsonMedia))
      .build()
    try {
      http.newCall(req).execute().use { res ->
        val json = JSONObject(res.body?.string().orEmpty().ifBlank { "{}" })
        if (!res.isSuccessful || !json.optBoolean("ok", false)) {
          return@withContext false to json.optString("error", "HTTP ${res.code}")
        }
        true to "Spawned Home PC $kind agent: \"$title\"."
      }
    } catch (e: Exception) {
      false to (e.message ?: "Could not spawn Home PC agent")
    }
  }

  suspend fun synthesizeWindowsTts(text: String, speed: Float = 1.15f): Pair<ByteArray?, String?> = withContext(Dispatchers.IO) {
    val url = resolveBestBaseUrl()
    val token = prefs.getBridgeToken()
    if (url.isBlank() || token.isBlank()) return@withContext null to "Not paired"

    val req = Request.Builder()
      .url("$url/api/v1/voice/tts")
      .header("Authorization", "Bearer $token")
      .post(JSONObject().put("text", text).put("speed", speed.toDouble()).toString().toRequestBody(jsonMedia))
      .build()

    try {
      http.newCall(req).execute().use { res ->
        val json = JSONObject(res.body?.string().orEmpty().ifBlank { "{}" })
        if (!res.isSuccessful || !json.optBoolean("ok", false)) {
          return@withContext null to json.optString("error", "HTTP ${res.code}")
        }
        val b64 = json.optString("audioBase64")
        if (b64.isBlank()) return@withContext null to "Empty audio"
        android.util.Base64.decode(b64, android.util.Base64.DEFAULT) to json.optString("mimeType", "audio/mpeg")
      }
    } catch (e: Exception) {
      null to e.message
    }
  }

  suspend fun uploadFileToPc(filename: String, mimeType: String, bytes: ByteArray): Pair<Boolean, String> =
    withContext(Dispatchers.IO) {
      val url = resolveBestBaseUrl()
      val token = prefs.getBridgeToken()
      if (url.isBlank() || token.isBlank()) return@withContext false to "Pair with your Home PC first."
      if (bytes.size > 18 * 1024 * 1024) return@withContext false to "File exceeds 18 MB transfer limit."

      val b64 = android.util.Base64.encodeToString(bytes, android.util.Base64.NO_WRAP)
      val payload = JSONObject()
        .put("filename", filename)
        .put("mimeType", mimeType.ifBlank { "application/octet-stream" })
        .put("dataBase64", b64)

      val req = Request.Builder()
        .url("$url/api/v1/files/upload")
        .header("Authorization", "Bearer $token")
        .post(payload.toString().toRequestBody(jsonMedia))
        .build()

      try {
        http.newCall(req).execute().use { res ->
          val json = JSONObject(res.body?.string().orEmpty().ifBlank { "{}" })
          if (!res.isSuccessful || !json.optBoolean("ok", false)) {
            return@withContext false to json.optString("error", "HTTP ${res.code}")
          }
          true to "Sent \"$filename\" to Home PC (Downloads\\MrHandy-Inbox)!"
        }
      } catch (e: Exception) {
        invalidateRouteCache()
        false to (e.message ?: "File upload failed")
      }
    }

  suspend fun listBridgeFiles(): Pair<Boolean, List<BridgeFileItem>> = withContext(Dispatchers.IO) {
    val url = resolveBestBaseUrl()
    val token = prefs.getBridgeToken()
    if (url.isBlank() || token.isBlank()) return@withContext false to emptyList()
    val req = Request.Builder()
      .url("$url/api/v1/files/list")
      .header("Authorization", "Bearer $token")
      .get()
      .build()
    try {
      http.newCall(req).execute().use { res ->
        val json = JSONObject(res.body?.string().orEmpty().ifBlank { "{}" })
        if (!res.isSuccessful || !json.optBoolean("ok", false)) return@withContext false to emptyList()
        true to parseFilesArray(json.optJSONArray("files"))
      }
    } catch (_: Exception) {
      false to emptyList()
    }
  }

  suspend fun downloadBridgeFile(item: BridgeFileItem, destDir: java.io.File): Pair<Boolean, String> =
    withContext(Dispatchers.IO) {
      val url = resolveBestBaseUrl()
      val token = prefs.getBridgeToken()
      if (url.isBlank() || token.isBlank()) return@withContext false to "Not paired with Home PC."
      val req = Request.Builder()
        .url("$url/api/v1/files/download?id=${android.net.Uri.encode(item.id)}")
        .header("Authorization", "Bearer $token")
        .get()
        .build()
      try {
        http.newCall(req).execute().use { res ->
          if (!res.isSuccessful) return@withContext false to "Download failed (HTTP ${res.code})"
          val bytes = res.body?.bytes() ?: return@withContext false to "Empty file response"
          destDir.mkdirs()
          val out = java.io.File(destDir, item.filename.replace(Regex("[^a-zA-Z0-9._ -]"), "_"))
          out.writeBytes(bytes)
          true to "Saved to ${out.absolutePath}"
        }
      } catch (e: Exception) {
        false to (e.message ?: "Download failed")
      }
    }

  fun connectWebSocket(
    onConnectedChange: (Boolean) -> Unit,
    onSyncEvent: (BridgeSyncResult) -> Unit,
    onChatEvent: (List<ChatMessage>) -> Unit = {},
    onFileEvent: (BridgeFileItem) -> Unit = {},
    onRemoteToolCall: (id: String, name: String, args: JSONObject, reply: (JSONObject) -> Unit) -> Unit
  ) {
    wsOnConnected = onConnectedChange
    wsOnSync = onSyncEvent
    wsOnChatUpdated = onChatEvent
    wsOnFileReceived = onFileEvent
    wsOnRemoteToolCall = onRemoteToolCall
    wsIntentionalClose = false
    wsReconnectAttempt = 0
    cancelPendingReconnect()
    val gen = wsGen.incrementAndGet()
    Thread { openWebSocketNow(gen) }.start()
  }

  private fun cancelPendingReconnect() {
    pendingReconnectRunnable?.let { mainHandler.removeCallbacks(it) }
    pendingReconnectRunnable = null
  }

  private fun scheduleReconnect(forGen: Int) {
    if (wsIntentionalClose || forGen != wsGen.get()) return
    val token = prefs.getBridgeToken()
    val cfg = prefs.loadConfig()
    if (token.isBlank() || (cfg.bridgeUrl.isBlank() && cfg.bridgeLanUrl.isBlank())) return
    cancelPendingReconnect()
    val delayMs = when (wsReconnectAttempt) {
      0 -> 2_000L
      1 -> 4_000L
      2 -> 8_000L
      3 -> 15_000L
      else -> 30_000L
    }
    wsReconnectAttempt++
    val r = Runnable {
      if (!wsIntentionalClose && forGen == wsGen.get()) {
        val nextGen = wsGen.incrementAndGet()
        Thread { openWebSocketNow(nextGen) }.start()
      }
    }
    pendingReconnectRunnable = r
    mainHandler.postDelayed(r, delayMs)
  }

  private fun openWebSocketNow(myGen: Int) {
    if (wsIntentionalClose || myGen != wsGen.get()) return
    val onConnectedChange = wsOnConnected ?: return
    val onSyncEvent = wsOnSync ?: return
    val onChatEvent = wsOnChatUpdated
    val onFileEvent = wsOnFileReceived
    val onRemoteToolCall = wsOnRemoteToolCall ?: return
    try { ws?.close(1000, "Reconnecting") } catch (_: Exception) {}
    ws = null

    val url = resolveBestBaseUrl(forceRefresh = wsReconnectAttempt > 0)
    if (wsIntentionalClose || myGen != wsGen.get()) return
    val token = prefs.getBridgeToken()
    if (url.isBlank() || token.isBlank()) {
      onConnectedChange(false)
      return
    }
    val wsUrl = url.replaceFirst("https://", "wss://").replaceFirst("http://", "ws://") + "/ws"
    val req = Request.Builder()
      .url(wsUrl)
      .header("Authorization", "Bearer $token")
      .build()

    val socket = http.newWebSocket(
      req,
      object : WebSocketListener() {
        override fun onOpen(webSocket: WebSocket, response: Response) {
          if (myGen != wsGen.get()) {
            try { webSocket.close(1000, "Superseded") } catch (_: Exception) {}
            return
          }
          wsReconnectAttempt = 0
          onConnectedChange(true)
        }

        override fun onMessage(webSocket: WebSocket, text: String) {
          if (myGen != wsGen.get()) return
          try {
            val env = JSONObject(text)
            val type = env.optString("type")
            val payload = env.optJSONObject("payload")
            when (type) {
              "hello" -> {
                payload?.optJSONObject("sync")?.let { onSyncEvent(parseSyncJson(it)) }
              }
              "event:sync-updated", "event:memory-updated" -> {
                if (payload != null) onSyncEvent(parseSyncJson(payload))
              }
              "event:chat-updated" -> {
                val arr = payload?.optJSONArray("chatHistory")
                if (arr != null) onChatEvent?.invoke(parseChatArray(arr))
              }
              "event:file-received" -> {
                if (payload != null) {
                  val f = BridgeFileItem(
                    id = payload.optString("id"),
                    filename = payload.optString("filename", "file"),
                    mimeType = payload.optString("mimeType", "application/octet-stream"),
                    sizeBytes = payload.optLong("sizeBytes", 0L),
                    direction = payload.optString("direction", "pc_to_phone"),
                    createdAt = payload.optLong("createdAt", System.currentTimeMillis())
                  )
                  if (f.id.isNotBlank()) onFileEvent?.invoke(f)
                }
              }
              "rpc:tool-call" -> {
                val id = env.optString("id")
                val name = payload?.optString("name").orEmpty()
                val args = payload?.optJSONObject("args") ?: JSONObject()
                if (id.isNotBlank() && name.isNotBlank()) {
                  onRemoteToolCall(id, name, args) { resultJson ->
                    val replyEnv = JSONObject()
                      .put("type", "rpc:tool-result")
                      .put("id", id)
                      .put("payload", resultJson)
                      .put("ts", System.currentTimeMillis())
                    webSocket.send(replyEnv.toString())
                  }
                }
              }
            }
          } catch (_: Exception) {
            // ignore malformed frame
          }
        }

        override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
          if (myGen != wsGen.get()) return
          onConnectedChange(false)
          if (code != 4003 && !wsIntentionalClose) scheduleReconnect(myGen)
        }

        override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
          if (myGen != wsGen.get()) return
          onConnectedChange(false)
          invalidateRouteCache()
          if (response?.code != 401 && !wsIntentionalClose) scheduleReconnect(myGen)
        }
      }
    )
    if (myGen != wsGen.get()) {
      try { socket.close(1000, "Superseded") } catch (_: Exception) {}
    } else {
      ws = socket
    }
  }

  fun disconnectWebSocket() {
    wsIntentionalClose = true
    wsGen.incrementAndGet()
    cancelPendingReconnect()
    try { ws?.close(1000, "Client closing") } catch (_: Exception) {}
    ws = null
  }

  private fun parseChatArray(arr: JSONArray?): List<ChatMessage> {
    if (arr == null) return emptyList()
    return buildList {
      for (i in 0 until arr.length()) {
        val c = arr.optJSONObject(i) ?: continue
        val txt = c.optString("text").trim()
        if (txt.isEmpty()) continue
        add(
          ChatMessage(
            id = c.optString("id").ifBlank { "sync-${c.optLong("timestamp")}-$i" },
            role = c.optString("role", "assistant"),
            text = txt,
            source = c.optString("source", "Home PC"),
            timestampMs = c.optLong("timestamp", System.currentTimeMillis())
          )
        )
      }
    }
  }

  private fun parseFilesArray(arr: JSONArray?): List<BridgeFileItem> {
    if (arr == null) return emptyList()
    return buildList {
      for (i in 0 until arr.length()) {
        val f = arr.optJSONObject(i) ?: continue
        val id = f.optString("id")
        if (id.isBlank()) continue
        add(
          BridgeFileItem(
            id = id,
            filename = f.optString("filename", "file"),
            mimeType = f.optString("mimeType", "application/octet-stream"),
            sizeBytes = f.optLong("sizeBytes", 0L),
            direction = f.optString("direction", "pc_to_phone"),
            createdAt = f.optLong("createdAt", System.currentTimeMillis())
          )
        )
      }
    }
  }

  private fun parseSyncJson(json: JSONObject): BridgeSyncResult {
    val pObj = json.optJSONObject("profile")
    val profile = pObj?.let {
      UserProfile(
        location = it.optString("location", ""),
        browser = it.optString("browser", ""),
        musicService = it.optString("musicService", ""),
        units = it.optString("units", "°F / mph"),
        editor = it.optString("editor", "")
      )
    }

    val memArr = json.optJSONArray("memories") ?: JSONArray()
    val memories = buildList {
      for (i in 0 until memArr.length()) {
        val m = memArr.optJSONObject(i) ?: continue
        add(
          MemoryEntry(
            id = m.optString("id"),
            title = m.optString("title"),
            category = m.optString("category", "note"),
            details = m.optString("details"),
            status = m.optString("status", "confirmed"),
            updatedAt = m.optLong("updatedAt", System.currentTimeMillis())
          )
        )
      }
    }

    val routArr = json.optJSONArray("routines") ?: JSONArray()
    val routines = buildList {
      for (i in 0 until routArr.length()) {
        val r = routArr.optJSONObject(i) ?: continue
        val stArr = r.optJSONArray("steps") ?: JSONArray()
        add(
          VoiceRoutine(
            id = r.optString("id"),
            name = r.optString("name"),
            trigger = r.optString("trigger"),
            steps = List(stArr.length()) { idx -> stArr.optString(idx) }.filter { it.isNotBlank() }
          )
        )
      }
    }

    val chatHistory = parseChatArray(json.optJSONArray("chatHistory"))
    val pendingFiles = parseFilesArray(json.optJSONArray("pendingFiles"))
    val persona = json.optJSONObject("config")?.optString("persona")?.takeIf { it.isNotBlank() }
    val lanUrl = json.optJSONArray("lanUrls")?.optString(0)?.takeIf { it.isNotBlank() }
    val tsUrl = json.optJSONArray("tailscaleUrls")?.optString(0)?.takeIf { it.isNotBlank() }
    val tunnelUrl = json.optString("tunnelUrl", "").takeIf { it.isNotBlank() } ?: tsUrl
    val shareKeys = json.optBoolean("shareApiKeysEnabled", false)
    return BridgeSyncResult(
      ok = true,
      profile = profile,
      memories = memories,
      routines = routines,
      chatHistory = chatHistory,
      pendingFiles = pendingFiles,
      persona = persona,
      lanUrl = lanUrl,
      tunnelUrl = tunnelUrl,
      shareApiKeysEnabled = shareKeys
    )
  }
}
