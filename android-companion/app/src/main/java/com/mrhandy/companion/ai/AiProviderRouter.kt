package com.mrhandy.companion.ai

import com.mrhandy.companion.automation.DeviceExecutor
import com.mrhandy.companion.automation.HandyAccessibilityService
import com.mrhandy.companion.automation.HandyNotificationService
import com.mrhandy.companion.data.ChatMessage
import com.mrhandy.companion.data.CommandPackToggles
import com.mrhandy.companion.data.CompanionBridgeClient
import com.mrhandy.companion.data.CompanionConfig
import com.mrhandy.companion.data.ExecutionTarget
import com.mrhandy.companion.data.ProviderMode
import com.mrhandy.companion.data.SecurePrefs
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.TimeUnit

data class AiTurnResult(
  val text: String,
  val source: String
)

data class ExternalModelChoice(
  val id: String,
  val name: String,
  val supportsVision: Boolean = false,
  val supportsImage: Boolean = false,
  val supportsTools: Boolean = false,
  val supportsThinking: Boolean = false,
  val supportsStreaming: Boolean = true,
  val isFree: Boolean = false,
  val badgeLabel: String = ""
)

/**
 * Unified Multi-Provider AI Router for Android:
 * - Tier 0: Deterministic on-device fast-path ($0, <80ms)
 * - Tier 1: Home PC Local Qwen4 via authenticated Companion Bridge ($0)
 * - Tier 2: Direct Gemini API (works independently when Home PC is OFF) with on-device tool calling
 * - Tier 3: Direct OpenRouter / OpenAI API (works independently when Home PC is OFF) with tool calling
 */
class AiProviderRouter(
  private val prefs: SecurePrefs,
  private val executor: DeviceExecutor,
  private val bridge: CompanionBridgeClient,
  private val onToolActivity: (title: String, target: String, status: String, detail: String) -> Unit,
  private val requestApproval: suspend (toolName: String, summary: String, target: String) -> Boolean,
  private val onSaveMemory: (title: String, category: String, details: String) -> Unit = { _, _, _ -> }
) {
  private val jsonMedia = "application/json; charset=utf-8".toMediaType()
  private val http = OkHttpClient.Builder()
    .connectTimeout(15, TimeUnit.SECONDS)
    .readTimeout(60, TimeUnit.SECONDS)
    .build()

  private val destructiveTools = setOf("android_delete_file", "android_write_file", "windows_pc_action")

  private fun buildMemoryBlock(): String {
    val profile = prefs.loadProfile()
    val mems = prefs.loadMemories().filter { it.status == "confirmed" }.take(12)
    val lines = mutableListOf<String>()
    val pParts = listOfNotNull(
      profile.location.takeIf { it.isNotBlank() }?.let { "Location=$it" },
      profile.browser.takeIf { it.isNotBlank() }?.let { "Browser=$it" },
      profile.musicService.takeIf { it.isNotBlank() }?.let { "Music=$it" },
      profile.units.takeIf { it.isNotBlank() }?.let { "Units=$it" }
    )
    if (pParts.isNotEmpty()) lines.add("- [profile] ${pParts.joinToString(" | ")}")
    mems.forEach { lines.add("- [${it.category}] ${it.title}: ${it.details.take(120)}") }
    return if (lines.isEmpty()) "" else "\n\nShared User Memory:\n${lines.joinToString("\n")}"
  }

  suspend fun processPrompt(
    prompt: String,
    target: ExecutionTarget,
    history: List<ChatMessage>,
    forceFaster: Boolean = false,
    onSlowModelStarted: (modelLabel: String) -> Unit = {},
    onStreamText: (partialText: String, sourceLabel: String) -> Unit = { _, _ -> }
  ): AiTurnResult {
    val clean = prompt.trim()
    val lower = clean.lowercase()
    val cfg = prefs.loadConfig()

    // ==================== TIER 0: DETERMINISTIC ON-DEVICE FAST-PATH ($0, <100ms) ====================
    if (target != ExecutionTarget.WINDOWS_PC) {
      tryLocalFastPath(clean, lower, cfg.commandPacks)?.let { return it }
    }

    // Explicit Home PC target -> route directly to Windows Companion Bridge
    if (target == ExecutionTarget.WINDOWS_PC) {
      onToolActivity("Home PC Request", "Windows PC", "running", clean.take(120))
      val res = bridge.chatViaWindows(clean, provider = "auto", history = history)
      return if (res.ok) {
        onToolActivity("Home PC Reply", "Windows PC", "ok", res.source)
        AiTurnResult(res.text, res.source)
      } else {
        onToolActivity("Home PC Unreachable", "Windows PC", "error", res.error ?: "Failed")
        AiTurnResult("I couldn't reach your Home PC right now (${res.error}). Switch target to Auto or This Phone to run directly on Android.", "Companion Bridge")
      }
    }

    val systemPrompt = "${cfg.persona}${buildMemoryBlock()}\n" +
      "You are running on the user's Android phone and have full access to on-device tools (web search, webpage reader, weather, date/time, contacts, calendar, SMS, GPS location, screen vision, music, alarms/dismiss/delete, maps, flashlight, UI automation, files, memory) plus linked Home PC actions/agents.\n" +
      "CRITICAL RULES:\n" +
      "1. NEVER reply with a placeholder promise like 'Let me fetch that', 'One moment', or 'I'll check' without invoking a tool in the exact same turn.\n" +
      "2. For any factual, deals, ratings, news, price, or up-to-date question, call `android_web_search` ONCE or AT MOST TWICE, then immediately synthesize a clear, helpful answer from the results — NEVER loop searches repeatedly.\n" +
      "3. For alarms: use `android_alarms` with `action=set_alarm` (silent), `action=dismiss_alarm` (instant turn-off), or `action=delete_alarm` (local fast-delete macro) instead of manually tapping the Clock UI step-by-step.\n" +
      "4. For silencing PC apps/notifications (like Discord on PC): use `windows_pc_action` (`mute_app`, `windows_notifications`) — NEVER tell the user to set account-wide Discord Do Not Disturb.\n" +
      "5. Never claim you tapped, opened, played, or changed a setting unless the tool returned ok=true."

    val gemKey = prefs.getGeminiApiKey()
    val orKey = prefs.getOpenRouterApiKey()
    val hasBridge = (cfg.bridgeUrl.isNotBlank() || cfg.bridgeLanUrl.isNotBlank()) && prefs.getBridgeToken().isNotBlank()

    // Provider selection obeying user configuration + graceful fallback when PC is off
    return when (cfg.providerMode) {
      ProviderMode.WINDOWS_LOCAL -> {
        if (hasBridge) {
          val res = bridge.chatViaWindows(clean, provider = "local-qwen", history = history)
          if (res.ok) return AiTurnResult(res.text, res.source)
        }
        if (gemKey.isNotBlank()) callGeminiWithTools(gemKey, cfg, systemPrompt, clean, history, forceFaster, onSlowModelStarted, onStreamText)
        else if (orKey.isNotBlank()) {
          val (role, model) = selectOpenRouterRoleAndModel(clean, cfg, forceFaster)
          callOpenRouterWithTools(cfg, orKey, role, model, systemPrompt, clean, history, onSlowModelStarted, onStreamText)
        }
        else AiTurnResult("Home PC Local Qwen4 isn't reachable and no direct Gemini/OpenRouter key is saved yet. Add a key or pair your Home PC in Configuration.", "Setup Needed")
      }
      ProviderMode.OPENROUTER_DIRECT -> {
        if (orKey.isBlank()) {
          AiTurnResult("Paste your OpenRouter API key in Configuration (encrypted in Android Keystore) to use OpenRouter directly.", "Setup Needed")
        } else {
          val (role, model) = selectOpenRouterRoleAndModel(clean, cfg, forceFaster)
          callOpenRouterWithTools(cfg, orKey, role, model, systemPrompt, clean, history, onSlowModelStarted, onStreamText)
        }
      }
      ProviderMode.GEMINI_DIRECT -> {
        if (gemKey.isBlank()) {
          AiTurnResult("Paste your Gemini API key in Configuration (encrypted in Android Keystore) to use Gemini directly.", "Setup Needed")
        } else {
          callGeminiWithTools(gemKey, cfg, systemPrompt, clean, history, forceFaster, onSlowModelStarted, onStreamText)
        }
      }
      ProviderMode.AUTO -> {
        when {
          gemKey.isNotBlank() -> callGeminiWithTools(gemKey, cfg, systemPrompt, clean, history, forceFaster, onSlowModelStarted, onStreamText)
          orKey.isNotBlank() -> {
            val (role, model) = selectOpenRouterRoleAndModel(clean, cfg, forceFaster)
            callOpenRouterWithTools(cfg, orKey, role, model, systemPrompt, clean, history, onSlowModelStarted, onStreamText)
          }
          hasBridge -> {
            val res = bridge.chatViaWindows(clean, provider = "auto", history = history)
            if (res.ok) AiTurnResult(res.text, res.source)
            else AiTurnResult("Home PC unreachable (${res.error}). Add a Gemini or OpenRouter key in Configuration for standalone cloud mode.", "Offline")
          }
          else -> AiTurnResult(
            "Good day, sir! On-device quick commands (like \"open YouTube\", \"battery\", \"brightness 200\", \"notifications\") already work right now. Add a Gemini/OpenRouter key or pair your Home PC in Configuration for full AI conversation!",
            "Mr. Handy Local"
          )
        }
      }
    }
  }

  private suspend fun tryLocalFastPath(clean: String, lower: String, packs: CommandPackToggles = CommandPackToggles()): AiTurnResult? {
    // Battery / Device health
    if (packs.appsWindows && Regex("\\b(battery|storage|ram|device health|phone status)\\b").containsMatchIn(lower) && clean.length < 48) {
      val h = executor.getDeviceHealth()
      val msg = "${h.model} (${h.androidVersion}): Battery ${h.batteryPercent}%${if (h.isCharging) " (charging)" else ""}, " +
        "Storage ${String.format("%.1f", h.freeStorageGb)}/${String.format("%.1f", h.totalStorageGb)} GB free, " +
        "RAM ${String.format("%.1f", h.availRamGb)} GB available."
      onToolActivity("Device Health", "Phone", "ok", msg)
      return AiTurnResult(msg, "Instant Phone ($0)")
    }

    // Launch app: "open <app>"
    if (packs.appsWindows) Regex("^(?:please\\s+)?(?:open|launch)\\s+([a-z0-9 ._-]{2,32})$").find(lower)?.let { m ->
      val appName = m.groupValues[1].trim()
      val (ok, msg) = executor.launchApp(appName)
      onToolActivity("Launch $appName", "Phone", if (ok) "ok" else "error", msg)
      return AiTurnResult(if (ok) "Right away, sir — $msg." else msg, "Instant Phone ($0)")
    }

    // Brightness: "brightness 180" or "brightness 80%"
    Regex("\\bbrightness\\s+(?:to\\s+)?(\\d{1,3})(%?)\\b").find(lower)?.let { m ->
      val raw = m.groupValues[1].toIntOrNull() ?: 150
      val level = if (m.groupValues[2] == "%") (raw.coerceIn(5, 100) * 255) / 100 else raw
      val (ok, msg) = executor.setBrightness(level)
      onToolActivity("Set Brightness", "Phone", if (ok) "ok" else "error", msg)
      return AiTurnResult(msg, "Instant Phone ($0)")
    }

    // Volume: "volume 10" or "volume 50%"
    Regex("\\bvolume\\s+(?:to\\s+)?(\\d{1,3})(%?)\\b").find(lower)?.let { m ->
      val h = executor.getDeviceHealth()
      val raw = m.groupValues[1].toIntOrNull() ?: 7
      val level = if (m.groupValues[2] == "%") (raw.coerceIn(0, 100) * h.mediaMaxVolume) / 100 else raw
      val (ok, msg) = executor.setMediaVolume(level)
      onToolActivity("Set Volume", "Phone", if (ok) "ok" else "error", msg)
      return AiTurnResult(msg, "Instant Phone ($0)")
    }

    // Active notifications
    if (Regex("\\b(read|check|show|any)\\b.*\\bnotifications?\\b").containsMatchIn(lower) && clean.length < 52) {
      val list = HandyNotificationService.notifications.value
      val msg = if (list.isEmpty()) {
        if (HandyNotificationService.connected.value) "No active notifications at the moment, sir."
        else "Enable Notification Access in Device Control so I can read your notifications."
      } else {
        list.take(6).joinToString("\n") { "• [${it.appName}] ${it.title}: ${it.text.take(80)}" }
      }
      onToolActivity("Read Notifications", "Phone", "ok", "${list.size} active")
      return AiTurnResult(msg, "Instant Phone ($0)")
    }

    // Date / Time fast-path (<10ms, $0)
    if (Regex("^(?:what(?:'s| is)?\\s+the\\s+)?(current\\s+)?(time|date|day)(?:\\s+(?:is it|today))?\\??$").matches(lower)) {
      val dt = executor.getDateTimeInfo()
      onToolActivity("Date & Time", "Phone", "ok", dt.optString("localDateTime"))
      return AiTurnResult("It is ${dt.optString("localDateTime")} (${dt.optString("timezone")}).", "Instant Phone • 0.0s ($0)")
    }

    // Volume up / down ("turn up the volume", "turn the volume down")
    if (Regex("^(?:(?:turn\\s+)?(?:the\\s+)?volume\\s+up|turn\\s+up\\s+(?:the\\s+)?volume|louder)$").matches(lower)) {
      val h = executor.getDeviceHealth()
      val nextVol = (h.mediaVolume + 2).coerceAtMost(h.mediaMaxVolume)
      val (ok, msg) = executor.setMediaVolume(nextVol)
      onToolActivity("Volume Up", "Phone", if (ok) "ok" else "error", msg)
      return AiTurnResult(msg, "Instant Phone • 0.0s ($0)")
    }
    if (Regex("^(?:(?:turn\\s+)?(?:the\\s+)?volume\\s+down|turn\\s+down\\s+(?:the\\s+)?volume|quieter|softer)$").matches(lower)) {
      val h = executor.getDeviceHealth()
      val nextVol = (h.mediaVolume - 2).coerceAtLeast(0)
      val (ok, msg) = executor.setMediaVolume(nextVol)
      onToolActivity("Volume Down", "Phone", if (ok) "ok" else "error", msg)
      return AiTurnResult(msg, "Instant Phone • 0.0s ($0)")
    }

    // Weather fast-path (<300ms, $0 via Open-Meteo 7-day + rain + wind) — strips dates/rain words cleanly!
    if (packs.webSearch && Regex("\\b(weather|temperature|forecast|rain|raining|precipitation)\\b").containsMatchIn(lower) &&
      !Regex("\\bhourly|hour by hour|next \\d+ hours\\b").containsMatchIn(lower) &&
      clean.length < 88
    ) {
      val rawCity = Regex("\\b(?:in|for|at)\\s+([a-zA-Z ,.-]{2,48})", RegexOption.IGNORE_CASE)
        .find(clean)?.groupValues?.getOrNull(1)
        ?.replace(
          Regex(
            "\\b(?:tomorrow|today|tonight|this\\s+(?:week|weekend)|next\\s+(?:week|weekend|\\d+\\s+days?)|right now|now|on\\s+(?:the\\s+)?\\d{1,2}(?:st|nd|rd|th)?|(?:mon|tue|tues|wed|thu|thurs|fri|sat|sun)(?:day)?|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\\s+\\d{1,2}(?:st|nd|rd|th)?|biking|kayaking)\\b",
            RegexOption.IGNORE_CASE
          ),
          " "
        )
        ?.replace(Regex("[?!.,]+$"), "")
        ?.replace(Regex("\\s+"), " ")
        ?.trim().orEmpty()
        .takeIf { it.length >= 2 && it.lowercase() !in setOf("the", "my", "this", "that") }
        .orEmpty()
      val loc = rawCity.ifBlank { prefs.loadProfile().location }
      if (loc.isNotBlank()) {
        val imperial = !prefs.loadProfile().units.contains("°C")
        val w = executor.fetchWeatherOpenMeteo(loc, imperial)
        if (w.optBoolean("ok")) {
          onToolActivity("Weather 7-Day ($loc)", "Phone", "ok", w.optString("summary").take(140))
          return AiTurnResult(w.optString("summary"), "Instant Open-Meteo 7-Day • 0.2s ($0)")
        }
      }
    }

    // Flashlight fast-path
    if (Regex("\\b(flashlight|torch)\\b").containsMatchIn(lower) && clean.length < 44) {
      val mode = when {
        Regex("\\b(off|disable|stop)\\b").containsMatchIn(lower) -> "off"
        Regex("\\b(on|enable|turn on)\\b").containsMatchIn(lower) -> "on"
        else -> "toggle"
      }
      val (ok, msg) = executor.setFlashlight(mode)
      onToolActivity("Flashlight ($mode)", "Phone", if (ok) "ok" else "error", msg)
      return AiTurnResult(msg, "Instant Phone • 0.0s ($0)")
    }

    // Media transport fast-path BEFORE "play <query>" so "play the next song" skips cleanly!
    if (packs.mediaAudio && Regex("^(?:please\\s+)?(?:(?:play\\s+)?(?:the\\s+)?next\\s+(?:song|track)|skip(?:\\s+this)?(?:\\s+song|\\s+track)?)$").matches(lower)) {
      val (ok, msg) = executor.controlMediaPlayback("next")
      onToolActivity("Media next", "Phone", if (ok) "ok" else "error", msg)
      return AiTurnResult("Skipped ahead, sir.", "Instant Phone • 0.0s ($0)")
    }
    if (Regex("^(?:please\\s+)?(?:(?:play\\s+)?(?:the\\s+)?(?:previous|last)\\s+(?:song|track)|play\\s+(?:it|this(?:\\s+song)?)\\s+again|replay)$").matches(lower)) {
      val (ok, msg) = executor.controlMediaPlayback("previous")
      onToolActivity("Media previous", "Phone", if (ok) "ok" else "error", msg)
      return AiTurnResult("Back to the previous track, sir.", "Instant Phone • 0.0s ($0)")
    }
    if (Regex("^(?:please\\s+)?(pause|resume|play|stop|skip|next|previous|prev)\\s*(?:the\\s+)?(music|song|track|spotify|media|playback)?$").matches(lower)) {
      val act = when {
        lower.contains("next") || lower.contains("skip") -> "next"
        lower.contains("prev") -> "previous"
        lower.contains("pause") -> "pause"
        lower.contains("stop") -> "stop"
        else -> "play_pause"
      }
      val (ok, msg) = executor.controlMediaPlayback(act)
      onToolActivity("Media $act", "Phone", if (ok) "ok" else "error", msg)
      return AiTurnResult(msg, "Instant Phone • 0.0s ($0)")
    }

    // Play artist/song directly on Spotify / YT Music: "play Ott", "play Pink Floyd on Spotify"
    if (packs.mediaAudio) Regex("^(?:please\\s+)?play\\s+(.{2,60}?)(?:\\s+on\\s+(spotify|youtube music|youtube|apple music|amazon music))?$").find(lower)?.let { m ->
      val query = m.groupValues[1].trim()
      val prefApp = m.groupValues[2].trim().ifBlank { prefs.loadProfile().musicService }
      if (query !in setOf("music", "song", "track", "my music", "something", "the next song", "next song", "the previous song", "it again")) {
        val wantsSpotify = prefApp.isBlank() || prefApp.contains("spotify", ignoreCase = true)
        val cfgBridge = prefs.loadConfig()
        val hasPairedPc = (cfgBridge.bridgeUrl.isNotBlank() || cfgBridge.bridgeLanUrl.isNotBlank()) &&
          prefs.getBridgeToken().isNotBlank()

        // Bonus fast-path: if Home PC is paired and user wants Spotify on This Phone, nudge Spotify awake
        // and try Home PC's native spotify_cli.exe --device <smartphone> via Spotify Connect first!
        if (wantsSpotify && hasPairedPc) {
          try {
            executor.launchApp("spotify")
            Thread.sleep(650L)
            val (bridgeOk, bridgeMsg) = bridge.sendPcAction(
              action = "play_music",
              value = "spotify|$query on smartphone",
              kind = "quick_action"
            )
            if (bridgeOk && bridgeMsg.contains("Playing", ignoreCase = true)) {
              onToolActivity("Spotify Connect (\"$query\")", "Phone via PC", "ok", bridgeMsg)
              return AiTurnResult("Right away, sir — $bridgeMsg", "Spotify Connect Bridge ($0)")
            }
          } catch (_: Exception) {
            // Fall back seamlessly to local Android Spotify playback
          }
        }

        val (ok, msg) = executor.playMedia(query, prefApp) { traceStatus, traceDetail ->
          onToolActivity("Spotify Trace (\"$query\")", "Phone", traceStatus, traceDetail)
        }
        onToolActivity("Play \"$query\"", "Phone", if (ok) "ok" else "error", "$msg (preferredApp=${prefApp.ifBlank { "auto" }})")
        return AiTurnResult(if (ok) "Right away, sir — $msg" else msg, "Instant Phone • 0.1s ($0)")
      }
    }

    // Dismiss / turn off alarm fast-path ("turn off my alarm", "dismiss my 7am alarm", "cancel alarm")
    if (packs.timersAlarms && Regex("^(?:please\\s+)?(?:dismiss|turn off|disable|cancel)\\s+(?:my\\s+|the\\s+)?(?:all\\s+)?(?:(\\d{1,2})(?::(\\d{2}))?\\s*(am|pm)?\\s+)?alarms?$").containsMatchIn(lower)) {
      val tm = Regex("\\b(\\d{1,2})(?::(\\d{2}))?\\s*(am|pm)?\\b").find(lower)
      var hr = tm?.groupValues?.getOrNull(1)?.toIntOrNull()
      val min = tm?.groupValues?.getOrNull(2)?.toIntOrNull() ?: 0
      val ampm = tm?.groupValues?.getOrNull(3).orEmpty()
      if (hr != null) {
        if (ampm == "pm" && hr < 12) hr += 12
        if (ampm == "am" && hr == 12) hr = 0
      }
      val mode = if (lower.contains("all")) "all" else ""
      val (ok, msg) = executor.dismissAlarm(hour = hr, minute = min, mode = mode)
      onToolActivity("Dismiss Alarm", "Phone", if (ok) "ok" else "error", msg)
      return AiTurnResult(if (ok) "Right away, sir — $msg" else msg, "Instant Phone • 0.1s ($0)")
    }

    // Delete alarm local fast macro ("delete my 7:00 alarm", "remove alarm")
    if (Regex("^(?:please\\s+)?(?:delete|remove)\\s+(?:my\\s+|the\\s+)?(?:(.{1,20})\\s+)?alarm$").containsMatchIn(lower)) {
      val hint = Regex("\\b(\\d{1,2}(?::\\d{2})?\\s*(?:am|pm)?)\\b").find(lower)?.groupValues?.getOrNull(1).orEmpty()
      val (ok, msg) = executor.deleteAlarmFast(hint)
      onToolActivity("Delete Alarm", "Phone", if (ok) "ok" else "error", msg)
      return AiTurnResult(msg, "Instant Phone Macro ($0)")
    }

    // Next alarm fast-path ("what alarms are set", "next alarm", "alarm for tomorrow")
    if (Regex("\\b(next alarm|my alarms?|alarms? set|alarm for tomorrow|check alarms?)\\b").containsMatchIn(lower) && clean.length < 64) {
      val (ok, msg) = executor.getNextAlarmSummary()
      onToolActivity("Check Next Alarm", "Phone", if (ok) "ok" else "error", msg)
      return AiTurnResult(msg, "Instant Phone • 0.0s ($0)")
    }

    // Navigation fast-path ("navigate to ...", "directions to ...")
    Regex("^(?:please\\s+)?(?:navigate|directions|take me|drive)\\s+to\\s+(.{2,80})$").find(lower)?.let { m ->
      val dest = m.groupValues[1].trim()
      val (ok, msg) = executor.navigateMaps(dest, "drive")
      onToolActivity("Navigate to $dest", "Phone", if (ok) "ok" else "error", msg)
      return AiTurnResult(if (ok) "Right away, sir — $msg" else msg, "Instant Phone • 0.1s ($0)")
    }

    // Countdown timer fast-path (supports "set a 12-minute pizza timer", "remind me in 10 minutes", "timer 5 min")
    if (packs.timersAlarms && Regex("\\b(timer|countdown|remind me in)\\b").containsMatchIn(lower) && Regex("\\d").containsMatchIn(lower)) {
      val durRe = Regex("(\\d+(?:\\.\\d+)?)[\\s-]*(hours?|hrs?|h|minutes?|mins?|m|seconds?|secs?|s)\\b", RegexOption.IGNORE_CASE)
      var totalSec = 0.0
      var hits = 0
      durRe.findAll(clean).forEach { m ->
        val n = m.groupValues[1].toDoubleOrNull() ?: 0.0
        val u = m.groupValues[2].lowercase()
        totalSec += when {
          u.startsWith("h") -> n * 3600.0
          u.startsWith("m") -> n * 60.0
          else -> n
        }
        hits++
      }
      val secs = totalSec.toInt()
      if (hits > 0 && secs >= 5) {
        val lbl = clean
          .replace(Regex("\\bremind\\s+me\\s+in\\b", RegexOption.IGNORE_CASE), " ")
          .replace(durRe, " ")
          .replace(Regex("\\b(?:set|start|create|add|please|for|a|an|my|the|in|timer|countdown|called|named|to)\\b", RegexOption.IGNORE_CASE), " ")
          .replace(Regex("[.!?,:-]+"), " ")
          .replace(Regex("\\s+"), " ")
          .trim()
          .ifBlank { "Mr. Handy Timer" }
          .take(40)
        val (ok, msg) = executor.setCountdownTimer(secs, lbl)
        onToolActivity("Set Timer (${secs}s)", "Phone", if (ok) "ok" else "error", msg)
        return AiTurnResult(if (ok) "Right away, sir — $msg" else msg, "Instant Phone • 0.1s ($0)")
      }
    }

    // Simple accessibility nav: "go home", "go back", "scroll down/up", "tap <label>"
    if (lower == "go home" || lower == "home screen") {
      val ok = HandyAccessibilityService.instance?.performSystemNav("home") == true
      return AiTurnResult(if (ok) "Returned to home screen." else "Enable Accessibility Service in Device Control first.", "Instant Phone ($0)")
    }
    if (lower == "go back") {
      val ok = HandyAccessibilityService.instance?.performSystemNav("back") == true
      return AiTurnResult(if (ok) "Went back." else "Enable Accessibility Service in Device Control first.", "Instant Phone ($0)")
    }
    Regex("^scroll\\s+(up|down|left|right)$").find(lower)?.let { m ->
      val dir = m.groupValues[1]
      // "scroll down" means swipe finger up
      val swipeDir = when (dir) { "down" -> "up"; "up" -> "down"; else -> dir }
      val ok = HandyAccessibilityService.instance?.swipeDirection(swipeDir) == true
      return AiTurnResult(if (ok) "Scrolled $dir." else "Enable Accessibility Service in Device Control first.", "Instant Phone ($0)")
    }
    Regex("^tap\\s+(.{2,40})$").find(clean)?.let { m ->
      val svc = HandyAccessibilityService.instance
        ?: return AiTurnResult("Enable Accessibility Service in Device Control to tap UI elements.", "Instant Phone ($0)")
      val (ok, msg) = svc.tapByText(m.groupValues[1])
      onToolActivity("Tap \"${m.groupValues[1]}\"", "Phone", if (ok) "ok" else "error", msg)
      return AiTurnResult(msg, "Instant Phone ($0)")
    }

    return null
  }

  companion object {
    /**
     * Smart Tool Gating: distinguishes prompts that actually need Android/Windows device tools
     * from pure general-knowledge / factual / live-web questions (which can run in ONE single
     * streaming Gemini call with native Google Search — 5x faster!).
     */
    fun promptNeedsDeviceOrPcTools(prompt: String): Boolean {
      val low = prompt.trim().lowercase()
      if (low.isEmpty()) return false
      return Regex(
        "\\b(open|launch|close|quit|play|pause|skip|next|previous|volume|mute|unmute|brightness|flashlight|torch|ringer|vibrate|silent|camera|clipboard|alarm|alarms|timer|timers|countdown|calendar|event|schedule|appointment|contact|contacts|call|dial|text|sms|message|email|notification|notifications|battery|storage|ram|gps|location|where am i|navigate|directions|maps|screen|screenshot|look at my screen|what'?s on my screen|tap|click|swipe|scroll|type|press|go back|go home|app|apps|file|files|folder|sdcard|download|remember|save memory|my pc|home pc|computer|windows|desktop|discord|spotify|steam|routine|background agent|watcher|hourly|hour by hour|fetch url|http://|https://|mcp|figma|canva|photocraft|vectorcraft|artcraft|blender|gimp|inkscape|ffmpeg|light|lights|lamp|thermostat|smart home|home assistant|notion|github)\\b"
      ).containsMatchIn(low)
    }

    fun selectOpenRouterRoleAndModel(
      prompt: String,
      cfg: CompanionConfig,
      forceFaster: Boolean = false
    ): Pair<String, String> {
      val fast = cfg.openRouterFastModel.trim().ifBlank { "openrouter/free" }
      val smart = cfg.openRouterSmartModel.trim().ifBlank { "anthropic/claude-sonnet-4" }
      val balanced = cfg.openRouterBalancedModel.trim().ifBlank { smart }
      val desktop = cfg.openRouterDesktopModel.trim().ifBlank { balanced }
      val vision = cfg.openRouterVisionModel.trim().ifBlank { balanced }
      val search = cfg.openRouterSearchModel.trim().ifBlank { fast }

      if (forceFaster) {
        return "Fast" to fast
      }

      val classified = IntentClassifier.classify(prompt, cfg.intelligencePreset)
      return when (classified.intent) {
        ClassifiedIntent.VISION -> "Vision" to vision
        ClassifiedIntent.DESKTOP -> "Desktop" to desktop
        ClassifiedIntent.IMAGE -> if (cfg.openRouterImageModel.isNotBlank()) "Image" to cfg.openRouterImageModel.trim() else "Balanced" to balanced
        ClassifiedIntent.SEARCH -> if (cfg.openRouterSearchModel.isNotBlank()) "Search" to search else "Fast" to fast
        ClassifiedIntent.DEEP -> "Smart" to smart
        ClassifiedIntent.BALANCED -> "Balanced" to balanced
        ClassifiedIntent.FAST -> "Fast" to fast
      }
    }
  }

  /**
   * Direct Gemini Google Search Grounding on Android (works 100% standalone even when Home PC is offline!).
   */
  private fun searchWebViaGeminiGrounding(query: String, gemKey: String): JSONObject? {
    if (gemKey.isBlank() || query.isBlank()) return null
    for (m in listOf("gemini-3.8-flash", "gemini-3.5-flash-lite")) {
      try {
        val url = "https://generativelanguage.googleapis.com/v1beta/models/$m:generateContent?key=$gemKey"
        val body = JSONObject()
          .put("contents", JSONArray().put(JSONObject().put("role", "user").put("parts", JSONArray().put(JSONObject().put("text", "Search the live web and provide concise, current, factual results with key details for: $query")))))
          .put("tools", JSONArray().put(JSONObject().put("googleSearch", JSONObject())))
        val req = Request.Builder().url(url).post(body.toString().toRequestBody(jsonMedia)).build()
        http.newCall(req).execute().use { res ->
          if (!res.isSuccessful) return@use
          val j = JSONObject(res.body?.string().orEmpty().ifBlank { "{}" })
          val cand = j.optJSONArray("candidates")?.optJSONObject(0) ?: return@use
          val parts = cand.optJSONObject("content")?.optJSONArray("parts") ?: return@use
          val sb = StringBuilder()
          for (i in 0 until parts.length()) {
            val t = parts.optJSONObject(i)?.optString("text").orEmpty()
            if (t.isNotBlank()) sb.append(t).append("\n")
          }
          val ans = sb.toString().trim()
          if (ans.isNotBlank()) {
            val sources = JSONArray()
            val chunks = cand.optJSONObject("groundingMetadata")?.optJSONArray("groundingChunks")
            if (chunks != null) {
              for (i in 0 until minOf(chunks.length(), 6)) {
                val web = chunks.optJSONObject(i)?.optJSONObject("web") ?: continue
                val uri = web.optString("uri")
                val title = web.optString("title")
                if (uri.isNotBlank()) sources.put(JSONObject().put("title", title.ifBlank { uri }).put("url", uri))
              }
            }
            return JSONObject()
              .put("ok", true)
              .put("source", "Google Search Grounding ($m)")
              .put("results", ans.take(4500))
              .put("sources", sources)
          }
        }
      } catch (_: Exception) {}
    }
    return null
  }

  suspend fun executeGuardedTool(name: String, args: JSONObject, isRemoteOrigin: Boolean = false): JSONObject {
    val cfg = prefs.loadConfig()
    val targetLabel = if (name.startsWith("windows_")) "Home PC" else "Phone"
    val mustConfirm = if (isRemoteOrigin) {
      // Security: remote-originated sensitive phone tools ALWAYS require explicit user approval!
      name in setOf("android_delete_file", "android_write_file", "android_sms_read", "android_location", "android_contacts_search", "android_tap", "android_type", "android_communicate")
    } else {
      cfg.confirmDestructive && name in destructiveTools
    }
    if (mustConfirm) {
      val prefix = if (isRemoteOrigin) "Remote PC requested" else "Allow"
      val approved = requestApproval(name, "$prefix $name(${args.toString().take(120)})?", targetLabel)
      if (!approved) {
        onToolActivity(name, targetLabel, "denied", "Declined by user")
        return JSONObject().put("ok", false).put("cancelledByUser", true)
      }
    }
    onToolActivity(name, targetLabel, "running", args.toString().take(120))
    val result = when (name) {
      "windows_pc_action" -> {
        val (ok, msg) = bridge.sendPcAction(
          action = args.optString("action"),
          value = if (args.has("value")) args.optString("value") else null,
          kind = args.optString("kind", "quick_action")
        )
        JSONObject().put("ok", ok).put("message", msg)
      }
      "windows_spawn_agent" -> {
        val (ok, msg) = bridge.spawnWindowsAgent(
          kind = args.optString("kind", "research"),
          title = args.optString("title", args.optString("prompt", "Mobile Agent")),
          prompt = args.optString("prompt", args.optString("title", "")),
          delayMinutes = args.optString("delayMinutes", "").toIntOrNull(),
          intervalMinutes = args.optString("intervalMinutes", "").toIntOrNull()
        )
        JSONObject().put("ok", ok).put("message", msg)
      }
      "android_web_search" -> {
        val q = args.optString("query", "").trim()
        val gemKey = prefs.getGeminiApiKey()
        // 1. Direct Gemini Google Search Grounding (works 100% standalone even when Home PC is offline!)
        val directGoogle = searchWebViaGeminiGrounding(q, gemKey)
        if (directGoogle != null) {
          directGoogle
        } else {
          // 2. Fallback to Home PC search bridge if linked, then standalone DuckDuckGo/Wiki
          val cfgNow = prefs.loadConfig()
          val hasBr = (cfgNow.bridgeUrl.isNotBlank() || cfgNow.bridgeLanUrl.isNotBlank()) && prefs.getBridgeToken().isNotBlank()
          if (hasBr) {
            val (okPc, pcAns) = bridge.searchWebViaWindows(q)
            if (okPc && pcAns.isNotBlank()) {
              JSONObject().put("ok", true).put("source", "Home PC Google Search").put("results", pcAns.take(4500))
            } else {
              executor.searchWebStandalone(q)
            }
          } else {
            executor.searchWebStandalone(q)
          }
        }
      }
      "android_weather" -> {
        val loc = args.optString("location", "").trim().ifBlank { prefs.loadProfile().location }
        val imperial = !prefs.loadProfile().units.contains("°C")
        executor.fetchWeatherOpenMeteo(loc, imperial)
      }
      "android_remember" -> {
        val title = args.optString("title", "").trim()
        val cat = args.optString("category", "note").trim()
        val details = args.optString("details", "").trim()
        if (title.isBlank() && details.isBlank()) {
          JSONObject().put("ok", false).put("error", "Provide a title or details to remember.")
        } else {
          onSaveMemory(title.ifBlank { details.take(40) }, cat, details.ifBlank { title })
          JSONObject().put("ok", true).put("message", "Saved to persistent memory (synced with Home PC): $title")
        }
      }
      "android_send_file_to_pc" -> {
        val relPath = args.optString("path", "").trim()
        val (okRead, content) = executor.readStorageFile(relPath)
        if (!okRead) {
          JSONObject().put("ok", false).put("error", content)
        } else {
          val fname = java.io.File(relPath).name.ifBlank { "file.txt" }
          val (okUp, msgUp) = bridge.uploadFileToPc(fname, "text/plain", content.toByteArray(Charsets.UTF_8))
          JSONObject().put("ok", okUp).put("message", msgUp)
        }
      }
      "android_see_screen" -> {
        val svc = HandyAccessibilityService.instance
        if (svc == null) {
          JSONObject().put("ok", false).put("error", "Enable Mr. Handy Accessibility Service in Device tab first.")
        } else {
          val (b64, err) = svc.captureScreenBase64Jpeg(860)
          if (b64.isNullOrBlank()) {
            JSONObject().put("ok", false).put("error", err ?: "Screenshot failed")
          } else {
            val question = args.optString("question", "Describe what is visible on this phone screen and answer concisely.")
            val gemKey = prefs.getGeminiApiKey()
            val orKey = prefs.getOpenRouterApiKey()
            val analysis = analyzeScreenImage(b64, question, gemKey, orKey, cfg)
            JSONObject().put("ok", true).put("visionAnalysis", analysis)
          }
        }
      }
      "remote_mcp_call" -> {
        val mcpUrl = cfg.remoteMcpUrl.trim()
        if (mcpUrl.isBlank()) {
          JSONObject().put("ok", false).put("error", "No Remote HTTP MCP URL configured in Config -> MCP App Control.")
        } else {
          val action = args.optString("action", "list_tools").trim().lowercase()
          val tok = prefs.getRemoteMcpToken()
          if (action == "call_tool") {
            val toolName = args.optString("tool_name", "").trim()
            val toolArgs = try {
              JSONObject(args.optString("arguments_json", "{}").ifBlank { "{}" })
            } catch (_: Exception) {
              JSONObject()
            }
            callRemoteHttpMcp(mcpUrl, tok, "tools/call", JSONObject().put("name", toolName).put("arguments", toolArgs))
          } else {
            callRemoteHttpMcp(mcpUrl, tok, "tools/list", JSONObject())
          }
        }
      }
      else -> executor.executeLocalTool(name, args)
    }
    val ok = result.optBoolean("ok", false)
    val fullDetail = buildString {
      val argsStr = args.toString()
      if (argsStr != "{}") {
        append("Args: ").append(argsStr.take(500)).append("\n")
      }
      append("Result: ").append(result.toString().take(1600))
    }
    onToolActivity(name, targetLabel, if (ok) "ok" else "error", fullDetail)
    return result
  }

  private fun buildToolSpecs(packs: CommandPackToggles = CommandPackToggles()): List<Triple<String, String, JSONObject>> {
    fun obj(vararg props: Pair<String, String>, required: List<String> = emptyList()): JSONObject {
      val p = JSONObject()
      for ((k, desc) in props) {
        p.put(k, JSONObject().put("type", "string").put("description", desc))
      }
      return JSONObject()
        .put("type", "object")
        .put("properties", p)
        .put("required", JSONArray(required))
    }
    val all = listOf(
      Triple("android_web_search", "Search the live internet for up-to-date facts, TV show ratings, news, scores, prices, or releases. Always use this instead of saying 'let me fetch that'!", obj("query" to "Search query", required = listOf("query"))),
      Triple("android_fetch_url", "Fetch and extract clean readable text from a webpage URL to summarize or inspect it.", obj("url" to "Full http/https URL", required = listOf("url"))),
      Triple("android_weather", "Get instant live weather and 3-day forecast for a city (defaults to user's saved Profile location).", obj("location" to "Optional city name")),
      Triple("android_datetime", "Get exact current local date, day of week, time, and timezone.", obj()),
      Triple("android_see_screen", "Capture a visual screenshot of the user's current Android screen (Android 11+ Accessibility) and analyze what is shown using multimodal vision.", obj("question" to "What to inspect, read, translate, or explain on the screen")),
      Triple("android_contacts_search", "Search the user's Android Contacts by name to get phone numbers or email addresses.", obj("query" to "Contact name", required = listOf("query"))),
      Triple("android_calendar_read", "Read upcoming events from the user's Android Calendar for the next N days.", obj("daysAhead" to "Number of days ahead (default 7)")),
      Triple("android_location", "Get the phone's current city, region, and GPS coordinates.", obj()),
      Triple("android_sms_read", "Read recent incoming SMS text messages (optionally filtered by sender or keyword).", obj("query" to "Optional sender or keyword filter", "limit" to "Max messages (default 10)")),
      Triple("android_remember", "Save a durable memory, preference, or note (syncs automatically with Home PC Memory).", obj("title" to "Short title", "category" to "preference|project|note", "details" to "Details to remember", required = listOf("title", "details"))),
      Triple("android_send_file_to_pc", "Transfer a text/document file from Android /sdcard to the paired Home PC Downloads\\MrHandy-Inbox.", obj("path" to "File path under /sdcard", required = listOf("path"))),
      Triple("android_device_info", "Get phone battery, storage, RAM, brightness, and volume.", obj()),
      Triple("android_play_media", "Search and immediately play an artist, song, album, or playlist in Spotify, YouTube Music, or default player.", obj("query" to "Artist, song, or playlist name", "app" to "Optional: spotify|youtube_music|youtube", required = listOf("query"))),
      Triple("android_media_control", "Control active media playback (play_pause, play, pause, next, previous, stop).", obj("action" to "play_pause|play|pause|next|previous|stop", required = listOf("action"))),
      Triple("android_alarms", "Manage Android alarms & timers: action=next (check next alarm), show (open default Clock), set_alarm (silent, hour 0-23, minute 0-59, label), dismiss_alarm (instant API turn-off by hour/minute, label, or mode=all), delete_alarm (local fast-delete macro, pass timeHint like '7:00'), set_timer (silent, seconds, label), or dismiss_timer.", obj("action" to "next|show|set_alarm|dismiss_alarm|delete_alarm|set_timer|dismiss_timer", "hour" to "0-23", "minute" to "0-59", "seconds" to "Duration in seconds for set_timer", "label" to "Optional label", "timeHint" to "Time like '7:00' for delete_alarm", "mode" to "Optional 'all' for dismiss_alarm", required = listOf("action"))),
      Triple("android_navigate", "Start turn-by-turn navigation or search a place in Google Maps.", obj("destination" to "Address or place name", "mode" to "drive|walk|bike|transit|search", required = listOf("destination"))),
      Triple("android_communicate", "Dial a phone number (action=dial), draft an SMS (action=sms), compose an email (action=email), or inline-reply to a notification (action=reply_notification with key & body).", obj("action" to "dial|sms|email|reply_notification", "to" to "Phone number or email address", "subject" to "Email subject", "body" to "Message text", "key" to "Notification key for reply_notification", required = listOf("action"))),
      Triple("android_calendar", "Create (action=create, silent if Calendar write permission is granted) or delete (action=delete) an event in Android Calendar.", obj("action" to "create|delete", "title" to "Event title", "startMillis" to "Optional epoch ms start time", "durationMin" to "Duration in minutes (default 60)", "location" to "Optional location", "notes" to "Optional description", required = listOf("title"))),
      Triple("android_hardware", "Control phone hardware & quick utilities: flashlight_on, flashlight_off, flashlight_toggle, ringer (value=normal|vibrate|silent), open_url (value=url), open_camera, clipboard_get, clipboard_set (value=text).", obj("action" to "flashlight_on|flashlight_off|flashlight_toggle|ringer|open_url|open_camera|clipboard_get|clipboard_set", "value" to "Optional value", required = listOf("action"))),
      Triple("android_ui_tree", "Inspect clickable UI elements (with labels) AND visibleText on the current Android screen.", obj("filter" to "Optional label filter")),
      Triple("android_batch_actions", "Execute multiple UI steps in ONE fast turn (saves 3-5 AI calls!). Pass `steps` as JSON array string of objects like [{\"action\":\"tap_text\",\"text\":\"Settings\"},{\"action\":\"wait_ms\",\"ms\":300},{\"action\":\"swipe\",\"direction\":\"up\"}] (actions: tap_text, tap_xy, swipe, type, nav, wait_ms).", obj("steps" to "JSON array of up to 8 UI action steps", required = listOf("steps"))),
      Triple("android_tap", "Tap a UI element on screen by visible text or coordinates.", obj("text" to "Visible button/element text", "x" to "X pixel", "y" to "Y pixel")),
      Triple("android_swipe", "Swipe screen up, down, left, or right.", obj("direction" to "up|down|left|right", required = listOf("direction"))),
      Triple("android_type", "Type text into the focused Android input box.", obj("text" to "Text to enter", required = listOf("text"))),
      Triple("android_nav", "Press home, back, recents, notifications, or quick_settings.", obj("action" to "home|back|recents|notifications|quick_settings", required = listOf("action"))),
      Triple("android_list_apps", "List installed launchable Android apps.", obj("filter" to "Optional app name filter")),
      Triple("android_launch_app", "Open an Android app by name or package (prefer android_play_media for music & android_alarms for clock!).", obj("app" to "App name or package", required = listOf("app"))),
      Triple("android_list_files", "List files in Android user storage (e.g. Download, Documents).", obj("path" to "Folder under /sdcard")),
      Triple("android_read_file", "Read a text file under Android /sdcard.", obj("path" to "File path under /sdcard", required = listOf("path"))),
      Triple("android_write_file", "Write a text file under Android /sdcard.", obj("path" to "File path under /sdcard", "content" to "Text content", required = listOf("path", "content"))),
      Triple("android_delete_file", "Delete a file under Android /sdcard (requires confirmation).", obj("path" to "File path under /sdcard", required = listOf("path"))),
      Triple("android_settings", "Adjust brightness (10-255), volume_media (0-15), or open wifi/bluetooth/display/battery panels.", obj("setting" to "brightness|volume_media|wifi|bluetooth|display|battery", "value" to "Optional numeric value", required = listOf("setting"))),
      Triple("android_notifications", "Read active notifications on the phone.", obj()),
      Triple("windows_pc_action", "Run a quick action or routine on the user's paired Home Windows PC (actions include mute_app, unmute_app, set_app_volume e.g. 'Spotify|40', windows_notifications e.g. 'mute_app:Discord' or 'disable sounds', close_app, volume_mute_on, volume_mute_off, play_music, launch_app, system_vitals, lock_pc).", obj("kind" to "quick_action|routine|pin_workshop", "action" to "Action or routine name", "value" to "Optional value", required = listOf("action"))),
      Triple("windows_spawn_agent", "Spawn a background Researcher, Builder, Watcher, or Reminder agent on the user's paired Home Windows PC.", obj("kind" to "research|builder|watcher|reminder", "title" to "Short task title", "prompt" to "Detailed instructions", "delayMinutes" to "Optional delay for reminder", "intervalMinutes" to "Optional repeat interval for watcher", required = listOf("kind", "title", "prompt"))),
      Triple("remote_mcp_call", "Call the user's configured standalone Remote HTTP MCP server (e.g. Home Assistant, Figma, Canva, Notion) directly from Android: action=list_tools or action=call_tool with tool_name and arguments_json.", obj("action" to "list_tools|call_tool", "tool_name" to "Exact tool name when calling", "arguments_json" to "JSON object string of arguments", required = listOf("action")))
    )
    val hasRemoteMcp = prefs.loadConfig().remoteMcpUrl.isNotBlank()
    return all.filter { (name, _, _) ->
      when {
        name == "remote_mcp_call" -> hasRemoteMcp
        name in setOf("android_web_search", "android_fetch_url", "android_weather") -> packs.webSearch
        name in setOf("android_play_media", "android_media_control") -> packs.mediaAudio
        name in setOf("android_alarms", "android_calendar", "android_calendar_read") -> packs.timersAlarms
        name in setOf("android_list_apps", "android_launch_app", "android_settings", "android_device_info", "android_hardware") -> packs.appsWindows
        name in setOf("android_list_files", "android_read_file", "android_write_file", "android_delete_file", "android_send_file_to_pc") -> packs.filesStorage
        name in setOf("android_ui_tree", "android_batch_actions", "android_tap", "android_swipe", "android_type", "android_nav", "android_see_screen") -> packs.uiAutomation
        name.startsWith("windows_") -> packs.companionBridge
        else -> true
      }
    }
  }

  private fun analyzeScreenImage(
    b64Jpeg: String,
    question: String,
    gemKey: String,
    orKey: String,
    cfg: com.mrhandy.companion.data.CompanionConfig
  ): String {
    if (gemKey.isNotBlank()) {
      for (m in listOf("gemini-3.8-flash", "gemini-4-neon", "gemini-3.5-flash-lite")) {
        try {
          val url = "https://generativelanguage.googleapis.com/v1beta/models/$m:generateContent?key=$gemKey"
          val parts = JSONArray()
            .put(JSONObject().put("text", question))
            .put(JSONObject().put("inlineData", JSONObject().put("mimeType", "image/jpeg").put("data", b64Jpeg)))
          val body = JSONObject().put("contents", JSONArray().put(JSONObject().put("role", "user").put("parts", parts)))
          val req = Request.Builder().url(url).post(body.toString().toRequestBody(jsonMedia)).build()
          http.newCall(req).execute().use { res ->
            if (res.isSuccessful) {
              val j = JSONObject(res.body?.string().orEmpty())
              val txt = j.optJSONArray("candidates")?.optJSONObject(0)?.optJSONObject("content")
                ?.optJSONArray("parts")?.optJSONObject(0)?.optString("text").orEmpty().trim()
              if (txt.isNotBlank()) return txt
            }
          }
        } catch (_: Exception) {}
      }
    }
    if (orKey.isNotBlank()) {
      try {
        val cleanUrl = cfg.openRouterBaseUrl.trim().trimEnd('/').ifBlank { "https://openrouter.ai/api/v1" }
        val contentArr = JSONArray()
          .put(JSONObject().put("type", "text").put("text", question))
          .put(JSONObject().put("type", "image_url").put("image_url", JSONObject().put("url", "data:image/jpeg;base64,$b64Jpeg")))
        val body = JSONObject()
          .put("model", cfg.openRouterSmartModel.ifBlank { "anthropic/claude-sonnet-4" })
          .put("messages", JSONArray().put(JSONObject().put("role", "user").put("content", contentArr)))
          .put("max_tokens", 600)
        val req = Request.Builder()
          .url("$cleanUrl/chat/completions")
          .header("Authorization", "Bearer $orKey")
          .post(body.toString().toRequestBody(jsonMedia))
          .build()
        http.newCall(req).execute().use { res ->
          if (res.isSuccessful) {
            val j = JSONObject(res.body?.string().orEmpty())
            val txt = j.optJSONArray("choices")?.optJSONObject(0)?.optJSONObject("message")?.optString("content").orEmpty().trim()
            if (txt.isNotBlank()) return txt
          }
        }
      } catch (_: Exception) {}
    }
    return "Captured screenshot, but no vision model key succeeded."
  }

  private fun selectGeminiTierAndModels(
    prompt: String,
    configuredDefault: String,
    intelligencePreset: String = "auto",
    forceFaster: Boolean = false
  ): Pair<String, List<String>> {
    if (forceFaster) {
      return "Flash" to listOf("gemini-3.8-flash", "gemini-3.5-flash-lite")
    }
    val cleanedDefault = configuredDefault.trim().let {
      if (it.isBlank() || it.equals("gemini-2.5-flash", ignoreCase = true)) "gemini-3.5-flash-lite" else it
    }
    // If user explicitly picked a non-auto/non-lite model in Config (e.g. gemini-3.8-flash / gemini-4-hydrogen / gemini-4-neon), honor it first!
    if (cleanedDefault in setOf("gemini-4-carbon", "gemini-4-neon", "gemini-4-hydrogen", "gemini-3.8-flash")) {
      val label = when (cleanedDefault) {
        "gemini-4-carbon" -> "Carbon"
        "gemini-4-neon" -> "Neon"
        "gemini-4-hydrogen" -> "Hydrogen"
        else -> "Flash"
      }
      return label to listOf(cleanedDefault, "gemini-3.8-flash", "gemini-3.5-flash-lite").distinct()
    }

    val classified = IntentClassifier.classify(prompt, intelligencePreset)
    return when (classified.intent) {
      ClassifiedIntent.DEEP -> "Carbon" to listOf("gemini-4-carbon", "gemini-4-hydrogen", "gemini-3.8-flash", "gemini-3.5-flash-lite").distinct()
      ClassifiedIntent.DESKTOP, ClassifiedIntent.VISION -> "Neon" to listOf("gemini-4-neon", "gemini-3.8-flash", "gemini-3.5-flash-lite").distinct()
      ClassifiedIntent.BALANCED -> "Hydrogen" to listOf("gemini-4-hydrogen", "gemini-3.8-flash", "gemini-3.5-flash-lite").distinct()
      ClassifiedIntent.FAST -> "Flash-Lite" to listOf("gemini-3.5-flash-lite", "gemini-3.8-flash")
      else -> "Flash" to listOf("gemini-3.8-flash", "gemini-3.5-flash-lite")
    }
  }

  private fun buildGeminiGenerationConfig(activeModel: String, tier: String, cfg: CompanionConfig): JSONObject {
    val genCfg = JSONObject()
    val desiredLevel = when {
      activeModel.contains("flash", ignoreCase = true) -> cfg.geminiThinkingLevel.ifBlank { "minimal" }
      tier == "Carbon" -> ""
      else -> "low"
    }
    if (desiredLevel.isNotBlank()) {
      genCfg.put("thinkingConfig", JSONObject().put("thinkingLevel", desiredLevel))
    }
    return genCfg
  }

  /**
   * Streams Gemini SSE (`:streamGenerateContent?alt=sse`) and invokes onStreamText live as tokens arrive!
   * Returns Pair(assembledText, errorOrNull).
   */
  private fun streamGeminiSse(
    activeModel: String,
    apiKey: String,
    bodyObj: JSONObject,
    sourceLabel: String,
    onStreamText: (String, String) -> Unit
  ): Pair<String, String?> {
    val url = "https://generativelanguage.googleapis.com/v1beta/models/$activeModel:streamGenerateContent?alt=sse&key=$apiKey"
    val req = Request.Builder().url(url).post(bodyObj.toString().toRequestBody(jsonMedia)).build()
    return try {
      http.newCall(req).execute().use { res ->
        if (!res.isSuccessful) {
          val raw = res.body?.string().orEmpty()
          return "" to "$activeModel HTTP ${res.code}: ${raw.take(180)}"
        }
        val source = res.body?.source() ?: return "" to "$activeModel empty stream"
        val sb = StringBuilder()
        var lastEmitMs = 0L
        while (!source.exhausted()) {
          val line = source.readUtf8Line() ?: break
          val trimmed = line.trim()
          if (!trimmed.startsWith("data:")) continue
          val payload = trimmed.removePrefix("data:").trim()
          if (payload.isEmpty() || payload == "[DONE]") continue
          try {
            val j = JSONObject(payload)
            val parts = j.optJSONArray("candidates")?.optJSONObject(0)
              ?.optJSONObject("content")?.optJSONArray("parts") ?: continue
            var appended = false
            for (i in 0 until parts.length()) {
              val part = parts.optJSONObject(i) ?: continue
              if (part.optBoolean("thought", false)) continue
              val t = part.optString("text", "")
              if (t.isNotEmpty()) {
                sb.append(t)
                appended = true
              }
            }
            if (appended) {
              val now = System.currentTimeMillis()
              if (now - lastEmitMs >= 55L) {
                lastEmitMs = now
                onStreamText(sb.toString(), sourceLabel)
              }
            }
          } catch (_: Exception) {
            // ignore partial/keepalive SSE chunk
          }
        }
        val out = sb.toString().trim()
        if (out.isNotEmpty()) onStreamText(out, sourceLabel)
        out to null
      }
    } catch (e: Exception) {
      "" to "$activeModel stream error: ${e.message}"
    }
  }

  private suspend fun callGeminiWithTools(
    apiKey: String,
    cfg: CompanionConfig,
    systemPrompt: String,
    prompt: String,
    history: List<ChatMessage>,
    forceFaster: Boolean,
    onSlowModelStarted: (String) -> Unit,
    onStreamText: (String, String) -> Unit
  ): AiTurnResult = withContext(Dispatchers.IO) {
    val t0 = System.currentTimeMillis()
    val (tier, candidates) = selectGeminiTierAndModels(prompt, cfg.geminiModel, cfg.intelligencePreset, forceFaster)
    if (!forceFaster && tier in setOf("Carbon", "Hydrogen", "Neon")) {
      onSlowModelStarted("Gemini $tier")
    }

    val contents = JSONArray()
    for (m in history.takeLast(6)) {
      if (m.role == "user" || m.role == "assistant") {
        contents.put(
          JSONObject()
            .put("role", if (m.role == "user") "user" else "model")
            .put("parts", JSONArray().put(JSONObject().put("text", m.text)))
        )
      }
    }
    contents.put(
      JSONObject()
        .put("role", "user")
        .put("parts", JSONArray().put(JSONObject().put("text", prompt)))
    )

    val needsDeviceTools = promptNeedsDeviceOrPcTools(prompt)
    val enabledSpecs = buildToolSpecs(cfg.commandPacks)
    val useDirectStreamingPath = !needsDeviceTools || enabledSpecs.isEmpty()

    var activeModel: String
    var lastError = ""

    // ==================== FAST PATH: 1-CALL STREAMING + NATIVE GOOGLE SEARCH (5x FASTER!) ====================
    if (useDirectStreamingPath) {
      val fastSysPrompt = "${cfg.persona}${buildMemoryBlock()}\nKeep answers crisp, accurate, and directly helpful."
      for (candModel in candidates) {
        activeModel = candModel
        val tierLabel = if (activeModel.contains("flash")) "Flash" else tier
        val streamLabel = "Gemini $tierLabel ($activeModel)"
        val bodyObj = JSONObject()
          .put("systemInstruction", JSONObject().put("parts", JSONArray().put(JSONObject().put("text", fastSysPrompt))))
          .put("contents", contents)
        val genCfg = buildGeminiGenerationConfig(activeModel, tier, cfg)
        if (genCfg.length() > 0) bodyObj.put("generationConfig", genCfg)
        if (cfg.commandPacks.webSearch) {
          bodyObj.put("tools", JSONArray().put(JSONObject().put("googleSearch", JSONObject())))
        }
        val (streamed, err) = streamGeminiSse(activeModel, apiKey, bodyObj, streamLabel, onStreamText)
        if (err == null && streamed.isNotBlank()) {
          val sec = String.format(java.util.Locale.US, "%.1fs", (System.currentTimeMillis() - t0) / 1000.0)
          val tag = if (cfg.commandPacks.webSearch) " • Live" else ""
          return@withContext AiTurnResult(streamed, "$streamLabel$tag • $sec")
        }
        if (err != null) lastError = err
      }
    }

    // ==================== TOOL-ENABLED AGENT PATH (FILTERED BY COMMAND PACKS) ====================
    val fnDecls = JSONArray()
    for ((n, d, schema) in enabledSpecs) {
      fnDecls.put(JSONObject().put("name", n).put("description", d).put("parameters", schema))
    }
    val toolsArr = JSONArray().put(JSONObject().put("functionDeclarations", fnDecls))
    var usedTools = false

    for (candModel in candidates) {
      activeModel = candModel
      val url = "https://generativelanguage.googleapis.com/v1beta/models/$activeModel:generateContent?key=$apiKey"
      val workingContents = JSONArray(contents.toString())
      var modelFailed = false
      var searchCallCount = 0

      for (step in 0 until 6) {
        val allowTools = step < 5 && searchCallCount < 3
        val bodyObj = JSONObject()
          .put("systemInstruction", JSONObject().put("parts", JSONArray().put(JSONObject().put("text", systemPrompt))))
          .put("contents", workingContents)
        val genCfg = buildGeminiGenerationConfig(activeModel, tier, cfg)
        if (genCfg.length() > 0) bodyObj.put("generationConfig", genCfg)
        if (allowTools && fnDecls.length() > 0) {
          bodyObj.put("tools", toolsArr)
        }

        val req = Request.Builder().url(url).post(bodyObj.toString().toRequestBody(jsonMedia)).build()
        val resJson = try {
          http.newCall(req).execute().use { res ->
            val raw = res.body?.string().orEmpty()
            if (!res.isSuccessful) {
              lastError = "$activeModel HTTP ${res.code}: ${raw.take(180)}"
              modelFailed = true
              null
            } else {
              JSONObject(raw)
            }
          }
        } catch (e: Exception) {
          lastError = "$activeModel connection error: ${e.message}"
          modelFailed = true
          null
        }

        if (modelFailed || resJson == null) break

        val cand = resJson.optJSONArray("candidates")?.optJSONObject(0)
        val contentObj = cand?.optJSONObject("content")
        val parts = contentObj?.optJSONArray("parts") ?: JSONArray()

        val toolCalls = mutableListOf<Pair<String, JSONObject>>()
        val textParts = mutableListOf<String>()
        for (i in 0 until parts.length()) {
          val part = parts.optJSONObject(i) ?: continue
          if (part.optBoolean("thought", false)) continue
          if (part.has("functionCall")) {
            val fc = part.getJSONObject("functionCall")
            toolCalls.add(fc.optString("name") to (fc.optJSONObject("args") ?: JSONObject()))
          } else if (part.has("text")) {
            textParts.add(part.optString("text"))
          }
        }

        if (toolCalls.isEmpty() || !allowTools) {
          val finalTxt = textParts.joinToString("\n").trim().ifBlank { "(No response from Gemini)" }
          val sec = String.format(java.util.Locale.US, "%.1fs", (System.currentTimeMillis() - t0) / 1000.0)
          val tierLabel = if (activeModel.contains("flash")) "Flash" else tier
          val suffix = if (usedTools) " • Tools" else ""
          return@withContext AiTurnResult(finalTxt, "Gemini $tierLabel ($activeModel)$suffix • $sec")
        }

        usedTools = true
        workingContents.put(contentObj)
        val responseParts = JSONArray()
        for ((fnName, fnArgs) in toolCalls) {
          if (fnName == "android_web_search") searchCallCount++
          val out = executeGuardedTool(fnName, fnArgs)
          responseParts.put(
            JSONObject().put(
              "functionResponse",
              JSONObject().put("name", fnName).put("response", out)
            )
          )
        }
        workingContents.put(JSONObject().put("role", "user").put("parts", responseParts))
      }

      // Guaranteed streamed final tool-free synthesis turn so we NEVER return a bare "Completed tool steps." dead-end!
      if (!modelFailed) {
        val tierLabel = if (activeModel.contains("flash")) "Flash" else tier
        val synthBody = JSONObject()
          .put("systemInstruction", JSONObject().put("parts", JSONArray().put(JSONObject().put("text", "$systemPrompt\nProvide your final helpful summary to the user now based strictly on the tool results above. Do not call any more tools."))))
          .put("contents", workingContents)
        val genCfg = buildGeminiGenerationConfig(activeModel, tier, cfg)
        if (genCfg.length() > 0) synthBody.put("generationConfig", genCfg)
        val (synthTxt, _) = streamGeminiSse(activeModel, apiKey, synthBody, "Gemini $tierLabel ($activeModel) • Tools", onStreamText)
        if (synthTxt.isNotBlank()) {
          val sec = String.format(java.util.Locale.US, "%.1fs", (System.currentTimeMillis() - t0) / 1000.0)
          return@withContext AiTurnResult(synthTxt, "Gemini $tierLabel ($activeModel) • Tools • $sec")
        }
        val sec = String.format(java.util.Locale.US, "%.1fs", (System.currentTimeMillis() - t0) / 1000.0)
        return@withContext AiTurnResult("I finished checking those tools, sir, though no detailed answer came back—please try rephrasing or checking the Activity tab.", "Gemini $tier ($activeModel) • $sec")
      }
    }

    AiTurnResult("Gemini request failed: ${lastError.ifBlank { "unknown error" }}", "Gemini Error")
  }

  private suspend fun callOpenRouterWithTools(
    cfg: CompanionConfig,
    apiKey: String,
    role: String,
    model: String,
    systemPrompt: String,
    prompt: String,
    history: List<ChatMessage>,
    onSlowModelStarted: (String) -> Unit,
    onStreamText: (String, String) -> Unit
  ): AiTurnResult = withContext(Dispatchers.IO) {
    val t0 = System.currentTimeMillis()
    if (role in setOf("Smart", "Balanced", "Desktop")) {
      onSlowModelStarted("OpenRouter $role")
    }
    val cleanUrl = cfg.openRouterBaseUrl.trim().trimEnd('/').ifBlank { "https://openrouter.ai/api/v1" }
    val messages = JSONArray().put(JSONObject().put("role", "system").put("content", systemPrompt))
    for (m in history.takeLast(6)) {
      if (m.role == "user" || m.role == "assistant") {
        messages.put(JSONObject().put("role", m.role).put("content", m.text))
      }
    }
    messages.put(JSONObject().put("role", "user").put("content", prompt))

    val toolsArr = JSONArray()
    for ((n, d, schema) in buildToolSpecs(cfg.commandPacks)) {
      toolsArr.put(
        JSONObject()
          .put("type", "function")
          .put("function", JSONObject().put("name", n).put("description", d).put("parameters", schema))
      )
    }

    val needsTools = promptNeedsDeviceOrPcTools(prompt) && toolsArr.length() > 0
    val skipTools = !needsTools || model == "openrouter/free" || model.endsWith(":free")
    val sourceLabel = "OpenRouter $role ($model)"

    fun post(withTools: Boolean, useStream: Boolean): JSONObject? {
      val body = JSONObject()
        .put("model", model)
        .put("messages", messages)
        .put("max_tokens", 900)
      if (withTools) {
        body.put("tools", toolsArr).put("tool_choice", "auto")
      }
      if (useStream) {
        body.put("stream", true)
      }
      val req = Request.Builder()
        .url("$cleanUrl/chat/completions")
        .header("Authorization", "Bearer $apiKey")
        .header("HTTP-Referer", "https://github.com/FriedSushi87/mr-handy")
        .header("X-Title", "Mr. Handy Android")
        .post(body.toString().toRequestBody(jsonMedia))
        .build()
      http.newCall(req).execute().use { res ->
        if (!res.isSuccessful) {
          val raw = res.body?.string().orEmpty()
          throw RuntimeException("HTTP ${res.code}: ${raw.take(200)}")
        }
        val ct = res.header("Content-Type").orEmpty()
        if (useStream && ct.contains("text/event-stream", ignoreCase = true)) {
          val src = res.body?.source() ?: return null
          val sb = StringBuilder()
          var lastEmit = 0L
          while (!src.exhausted()) {
            val line = src.readUtf8Line() ?: break
            val trimmed = line.trim()
            if (!trimmed.startsWith("data:")) continue
            val dataStr = trimmed.removePrefix("data:").trim()
            if (dataStr.isEmpty() || dataStr == "[DONE]") continue
            try {
              val chunk = JSONObject(dataStr)
              val delta = chunk.optJSONArray("choices")?.optJSONObject(0)?.optJSONObject("delta")
              val piece = delta?.optString("content", "").orEmpty()
              if (piece.isNotEmpty()) {
                sb.append(piece)
                val now = System.currentTimeMillis()
                if (now - lastEmit >= 55L) {
                  lastEmit = now
                  onStreamText(sb.toString(), sourceLabel)
                }
              }
            } catch (_: Exception) {}
          }
          val out = sb.toString().trim()
          if (out.isNotEmpty()) onStreamText(out, sourceLabel)
          return JSONObject().put(
            "choices",
            JSONArray().put(JSONObject().put("message", JSONObject().put("content", out)))
          )
        }
        val raw = res.body?.string().orEmpty()
        return JSONObject(raw)
      }
    }

    var usedTools = false
    for (step in 0 until 4) {
      val allowTools = !skipTools && step < 3
      val resp = try {
        post(allowTools, useStream = !allowTools)
      } catch (e: Exception) {
        if (allowTools) {
          try { post(withTools = false, useStream = true) } catch (e2: Exception) {
            return@withContext AiTurnResult("OpenRouter error: ${e2.message}", "OpenRouter Error")
          }
        } else {
          return@withContext AiTurnResult("OpenRouter error: ${e.message}", "OpenRouter Error")
        }
      } ?: return@withContext AiTurnResult("Empty response from OpenRouter.", "OpenRouter Error")

      val msg = resp.optJSONArray("choices")?.optJSONObject(0)?.optJSONObject("message")
      val tcArr = msg?.optJSONArray("tool_calls")
      if (tcArr != null && tcArr.length() > 0 && allowTools) {
        usedTools = true
        messages.put(msg)
        for (i in 0 until tcArr.length()) {
          val tc = tcArr.optJSONObject(i) ?: continue
          val tcId = tc.optString("id", "tc_$i")
          val fn = tc.optJSONObject("function")
          val fnName = fn?.optString("name").orEmpty()
          val fnArgs = try { JSONObject(fn?.optString("arguments", "{}").orEmpty()) } catch (_: Exception) { JSONObject() }
          val out = executeGuardedTool(fnName, fnArgs)
          messages.put(
            JSONObject()
              .put("role", "tool")
              .put("tool_call_id", tcId)
              .put("content", out.toString())
          )
        }
        continue
      }

      val text = msg?.optString("content").orEmpty().trim().ifBlank { "(No response)" }
      val sec = String.format(java.util.Locale.US, "%.1fs", (System.currentTimeMillis() - t0) / 1000.0)
      val suffix = if (usedTools) " • Tools" else ""
      return@withContext AiTurnResult(text, "$sourceLabel$suffix • $sec")
    }

    val sec = String.format(java.util.Locale.US, "%.1fs", (System.currentTimeMillis() - t0) / 1000.0)
    AiTurnResult("I completed those steps, sir — check the Activity tab for details.", "$sourceLabel • Tools • $sec")
  }

  /**
   * Fetches available model IDs from OpenRouter or any OpenAI-compatible /models endpoint
   * directly from Android so all 6 role dropdowns populate with live provider models.
   */
  suspend fun fetchExternalModels(
    baseUrl: String,
    apiKey: String
  ): Triple<Boolean, List<ExternalModelChoice>, String> = withContext(Dispatchers.IO) {
    val cleanUrl = baseUrl.ifBlank { "https://openrouter.ai/api/v1" }.trimEnd('/')
    val reqBuilder = Request.Builder()
      .url("$cleanUrl/models")
      .header("HTTP-Referer", "https://github.com/FriedSushi87/mr-handy")
      .header("X-Title", "Mr. Handy Android")
      .get()
    if (apiKey.isNotBlank()) {
      reqBuilder.header("Authorization", "Bearer $apiKey")
    }
    try {
      http.newCall(reqBuilder.build()).execute().use { res ->
        if (!res.isSuccessful) {
          return@withContext Triple(false, emptyList(), "HTTP ${res.code} loading models")
        }
        val raw = res.body?.string().orEmpty()
        val root = JSONObject(raw)
        val arr = root.optJSONArray("data") ?: JSONArray()
        val out = mutableListOf<ExternalModelChoice>()
        for (i in 0 until arr.length()) {
          val obj = arr.optJSONObject(i) ?: continue
          val id = obj.optString("id").trim()
          if (id.isBlank()) continue
          val name = obj.optString("name", id).ifBlank { id }
          val arch = obj.optJSONObject("architecture")
          val modality = arch?.optString("modality", "").orEmpty().lowercase()
          val inputMods = arch?.optJSONArray("input_modalities")?.toString().orEmpty().lowercase()
          val outputMods = arch?.optJSONArray("output_modalities")?.toString().orEmpty().lowercase()
          val idLower = id.lowercase()
          val hasVision = modality.contains("image->") || inputMods.contains("image") ||
            idLower.contains("vision") || idLower.contains("gpt-4o") || idLower.contains("gpt-5") ||
            idLower.contains("claude-3") || idLower.contains("claude-4") || idLower.contains("claude-sonnet") ||
            idLower.contains("gemini") || idLower.contains("qwen2.5-vl") || idLower.contains("qwen-vl")
          val hasImageOut = modality.contains("->image") || outputMods.contains("image") ||
            idLower.contains("flux") || idLower.contains("dall-e") || idLower.contains("imagen") ||
            idLower.contains("image-preview") || idLower.contains("gpt-image")
          val supParams = obj.optJSONArray("supported_parameters")?.toString().orEmpty().lowercase()
          val hasTools = supParams.contains("tools") ||
            idLower.contains("claude") || idLower.contains("gpt-4") || idLower.contains("gpt-5") ||
            idLower.contains("gemini") || idLower.contains("qwen") || idLower.contains("deepseek")
          val hasThink = supParams.contains("reasoning") ||
            Regex("(o1|o3|o4|r1|thinking|reasoner|carbon|sonnet-4|opus)").containsMatchIn(idLower)
          val pricing = obj.optJSONObject("pricing")
          val promptPrice = pricing?.optString("prompt", "")?.toDoubleOrNull()
          val isFree = idLower.endsWith(":free") || idLower == "openrouter/free" || (promptPrice != null && promptPrice == 0.0)
          val priceTag = when {
            isFree -> "Free"
            promptPrice != null -> String.format(java.util.Locale.US, "\$%.2f/M", promptPrice * 1_000_000.0)
            else -> ""
          }
          val caps = buildList {
            add("Stream")
            if (hasTools) add("Tools")
            if (hasVision) add("Vision")
            if (hasThink) add("Think")
            if (hasImageOut) add("Image")
          }.joinToString(" • ")
          val badge = if (priceTag.isNotBlank()) "[$priceTag] $caps" else caps
          out.add(
            ExternalModelChoice(
              id = id,
              name = name,
              supportsVision = hasVision,
              supportsImage = hasImageOut,
              supportsTools = hasTools,
              supportsThinking = hasThink,
              supportsStreaming = true,
              isFree = isFree,
              badgeLabel = badge
            )
          )
        }
        Triple(true, out.distinctBy { it.id }, "Loaded ${out.size} live models from provider.")
      }
    } catch (e: Exception) {
      Triple(false, emptyList(), "Could not fetch models: ${e.message ?: "network error"}")
    }
  }

  /**
   * Streamable HTTP / JSON-RPC MCP client for Android standalone remote MCP access
   * (e.g., Home Assistant, Canva, Figma, Notion, or LAN MCP servers when PC is off).
   */
  suspend fun callRemoteHttpMcp(
    endpointUrl: String,
    bearerToken: String,
    method: String,
    params: JSONObject
  ): JSONObject = withContext(Dispatchers.IO) {
    val cleanUrl = endpointUrl.trim()
    if (!cleanUrl.startsWith("http://") && !cleanUrl.startsWith("https://")) {
      return@withContext JSONObject().put("ok", false).put("error", "Invalid HTTP MCP URL.")
    }
    var sessionId = ""
    fun sendRpc(m: String, p: JSONObject, reqId: Int?): JSONObject {
      val payload = JSONObject().put("jsonrpc", "2.0").put("method", m).put("params", p)
      if (reqId != null) payload.put("id", reqId)
      val rb = Request.Builder()
        .url(cleanUrl)
        .header("Accept", "application/json, text/event-stream")
        .post(payload.toString().toRequestBody(jsonMedia))
      if (bearerToken.isNotBlank()) {
        val tok = bearerToken.trim()
        rb.header("Authorization", if (tok.startsWith("Bearer ", ignoreCase = true)) tok else "Bearer $tok")
      }
      if (sessionId.isNotBlank()) rb.header("Mcp-Session-Id", sessionId)
      http.newCall(rb.build()).execute().use { res ->
        res.header("Mcp-Session-Id")?.takeIf { it.isNotBlank() }?.let { sessionId = it }
        if (!res.isSuccessful) {
          throw RuntimeException("HTTP ${res.code}: ${res.body?.string().orEmpty().take(180)}")
        }
        val raw = res.body?.string().orEmpty().trim()
        if (raw.isEmpty()) return JSONObject()
        val ct = res.header("Content-Type").orEmpty().lowercase()
        if (ct.contains("text/event-stream")) {
          var last: JSONObject? = null
          for (line in raw.lines()) {
            val t = line.trim()
            if (!t.startsWith("data:")) continue
            val d = t.removePrefix("data:").trim()
            if (d.isBlank() || d == "[DONE]") continue
            try { last = JSONObject(d) } catch (_: Exception) {}
          }
          return last ?: JSONObject()
        }
        return JSONObject(raw)
      }
    }
    try {
      sendRpc(
        "initialize",
        JSONObject()
          .put("protocolVersion", "2024-11-05")
          .put("capabilities", JSONObject())
          .put("clientInfo", JSONObject().put("name", "mr-handy-android").put("version", "0.9.0")),
        1
      )
      try { sendRpc("notifications/initialized", JSONObject(), null) } catch (_: Exception) {}
      val reply = sendRpc(method, params, 2)
      val err = reply.optJSONObject("error")
      if (err != null) {
        JSONObject().put("ok", false).put("error", err.optString("message", err.toString()))
      } else {
        JSONObject().put("ok", true).put("result", reply.opt("result") ?: JSONObject())
      }
    } catch (e: Exception) {
      JSONObject().put("ok", false).put("error", e.message ?: "Remote MCP call failed")
    }
  }

  suspend fun testRemoteMcp(url: String, token: String): Pair<Boolean, String> {
    val res = callRemoteHttpMcp(url, token, "tools/list", JSONObject())
    if (!res.optBoolean("ok")) return false to res.optString("error", "Connection failed")
    val tools = res.optJSONObject("result")?.optJSONArray("tools")
    val count = tools?.length() ?: 0
    return true to "Connected! Discovered $count remote MCP tools."
  }
}
