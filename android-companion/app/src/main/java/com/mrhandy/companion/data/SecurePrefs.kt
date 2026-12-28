package com.mrhandy.companion.data

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import org.json.JSONArray
import org.json.JSONObject
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * Hardware-backed Android Keystore (AES-256-GCM) credential vault + shared config store.
 * API keys and Windows Companion Bridge Bearer tokens are encrypted at rest and NEVER synced in plaintext.
 */
class SecurePrefs(context: Context) {
  private val prefs = context.applicationContext.getSharedPreferences("mr_handy_prefs", Context.MODE_PRIVATE)
  private val keyAlias = "mr_handy_master_aes_key"

  private fun getOrCreateKey(): SecretKey {
    val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
    val existing = ks.getKey(keyAlias, null) as? SecretKey
    if (existing != null) return existing

    val gen = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
    gen.init(
      KeyGenParameterSpec.Builder(
        keyAlias,
        KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
      )
        .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
        .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
        .setKeySize(256)
        .build()
    )
    return gen.generateKey()
  }

  private fun encryptSecret(plain: String): String {
    if (plain.isBlank()) return ""
    val cipher = Cipher.getInstance("AES/GCM/NoPadding")
    cipher.init(Cipher.ENCRYPT_MODE, getOrCreateKey())
    val iv = cipher.iv
    val ct = cipher.doFinal(plain.toByteArray(Charsets.UTF_8))
    val combined = ByteArray(1 + iv.size + ct.size)
    combined[0] = iv.size.toByte()
    System.arraycopy(iv, 0, combined, 1, iv.size)
    System.arraycopy(ct, 0, combined, 1 + iv.size, ct.size)
    return Base64.encodeToString(combined, Base64.NO_WRAP)
  }

  private fun decryptSecret(encoded: String?): String {
    if (encoded.isNullOrBlank()) return ""
    return try {
      val combined = Base64.decode(encoded, Base64.NO_WRAP)
      val ivLen = combined[0].toInt() and 0xFF
      if (ivLen < 8 || combined.size <= 1 + ivLen) return ""
      val iv = combined.copyOfRange(1, 1 + ivLen)
      val ct = combined.copyOfRange(1 + ivLen, combined.size)
      val cipher = Cipher.getInstance("AES/GCM/NoPadding")
      cipher.init(Cipher.DECRYPT_MODE, getOrCreateKey(), GCMParameterSpec(128, iv))
      String(cipher.doFinal(ct), Charsets.UTF_8)
    } catch (_: Exception) {
      ""
    }
  }

  fun getGeminiApiKey(): String = decryptSecret(prefs.getString("sec_gemini_key", ""))
  fun setGeminiApiKey(key: String) {
    prefs.edit().putString("sec_gemini_key", encryptSecret(key.trim())).apply()
  }

  fun getOpenRouterApiKey(): String = decryptSecret(prefs.getString("sec_openrouter_key", ""))
  fun setOpenRouterApiKey(key: String) {
    prefs.edit().putString("sec_openrouter_key", encryptSecret(key.trim())).apply()
  }

  fun getBridgeToken(): String = decryptSecret(prefs.getString("sec_bridge_token", ""))
  fun setBridgeToken(token: String) {
    prefs.edit().putString("sec_bridge_token", encryptSecret(token.trim())).apply()
  }

  fun getRemoteMcpToken(): String = decryptSecret(prefs.getString("sec_remote_mcp_token", ""))
  fun setRemoteMcpToken(token: String) {
    prefs.edit().putString("sec_remote_mcp_token", encryptSecret(token.trim())).apply()
  }

  fun loadConfig(): CompanionConfig {
    val rawGemModel = prefs.getString("gemini_model", "gemini-3.5-flash-lite") ?: "gemini-3.5-flash-lite"
    // Auto-migrate deprecated gemini-2.5-flash to gemini-3.5-flash-lite
    val migratedGemModel = if (rawGemModel.trim().equals("gemini-2.5-flash", ignoreCase = true) || rawGemModel.isBlank()) {
      prefs.edit().putString("gemini_model", "gemini-3.5-flash-lite").apply()
      "gemini-3.5-flash-lite"
    } else rawGemModel
    return CompanionConfig(
      providerMode = ProviderMode.fromId(prefs.getString("provider_mode", "auto")),
      intelligencePreset = prefs.getString("intelligence_preset", "auto") ?: "auto",
      geminiModel = migratedGemModel,
      geminiThinkingLevel = prefs.getString("gemini_thinking_level", "minimal") ?: "minimal",
      openRouterBaseUrl = prefs.getString("or_url", "https://openrouter.ai/api/v1") ?: "https://openrouter.ai/api/v1",
      openRouterFastModel = prefs.getString("or_fast", "openrouter/free") ?: "openrouter/free",
      openRouterBalancedModel = prefs.getString("or_balanced", "") ?: "",
      openRouterSmartModel = prefs.getString("or_smart", "anthropic/claude-sonnet-4") ?: "anthropic/claude-sonnet-4",
      openRouterDesktopModel = prefs.getString("or_desktop", "") ?: "",
      openRouterVisionModel = prefs.getString("or_vision", "") ?: "",
      openRouterSearchModel = prefs.getString("or_search", "") ?: "",
      openRouterImageModel = prefs.getString("or_image", "") ?: "",
      bridgeUrl = prefs.getString("bridge_url", "") ?: "",
      bridgeLanUrl = prefs.getString("bridge_lan_url", "") ?: "",
      bridgeDeviceId = prefs.getString("bridge_device_id", "") ?: "",
      remoteMcpUrl = prefs.getString("remote_mcp_url", "") ?: "",
      voiceMode = VoiceOutputMode.fromId(prefs.getString("voice_mode", "native")),
      preferredTtsVoice = prefs.getString("preferred_tts_voice", "") ?: "",
      offlineVoicePackId = prefs.getString("offline_voice_pack_id", "piper-alan") ?: "piper-alan",
      kokoroSpeakerId = prefs.getInt("kokoro_speaker_id", 9).coerceIn(0, 10),
      voiceSpeed = prefs.getFloat("voice_speed", 1.15f).coerceIn(0.85f, 1.50f),
      voiceExpressiveness = prefs.getFloat("voice_expressiveness", 0.78f).coerceIn(0.50f, 0.95f),
      autoSpeakTypedReplies = prefs.getBoolean("auto_speak_typed", true),
      commandPacks = CommandPackToggles(
        mediaAudio = prefs.getBoolean("pack_media_audio", true),
        timersAlarms = prefs.getBoolean("pack_timers_alarms", true),
        appsWindows = prefs.getBoolean("pack_apps_windows", true),
        filesStorage = prefs.getBoolean("pack_files_storage", true),
        uiAutomation = prefs.getBoolean("pack_ui_automation", true),
        webSearch = prefs.getBoolean("pack_web_search", true),
        companionBridge = prefs.getBoolean("pack_companion_bridge", true)
      ),
      theme = ThemePalette.fromId(prefs.getString("theme", "slate")),
      persona = prefs.getString("persona", CompanionConfig().persona) ?: CompanionConfig().persona,
      confirmDestructive = prefs.getBoolean("confirm_destructive", true),
      floatingSizeDp = prefs.getInt("floating_size_dp", 62).coerceIn(48, 84),
      githubRepo = prefs.getString("github_repo", "FriedSushi87/mr-handy") ?: "FriedSushi87/mr-handy",
      onboardingDismissed = prefs.getBoolean("onboarding_dismissed", false),
      hasGeminiKey = getGeminiApiKey().isNotBlank(),
      hasOpenRouterKey = getOpenRouterApiKey().isNotBlank(),
      hasBridgeToken = getBridgeToken().isNotBlank(),
      hasRemoteMcpToken = getRemoteMcpToken().isNotBlank()
    )
  }

  fun saveConfig(cfg: CompanionConfig) {
    prefs.edit()
      .putString("provider_mode", cfg.providerMode.id)
      .putString("intelligence_preset", cfg.intelligencePreset.trim().ifBlank { "auto" })
      .putString("gemini_model", cfg.geminiModel.trim().ifBlank { "gemini-3.5-flash-lite" })
      .putString("gemini_thinking_level", cfg.geminiThinkingLevel.trim().ifBlank { "minimal" })
      .putString("or_url", cfg.openRouterBaseUrl.trim().ifBlank { "https://openrouter.ai/api/v1" })
      .putString("or_fast", cfg.openRouterFastModel.trim().ifBlank { "openrouter/free" })
      .putString("or_balanced", cfg.openRouterBalancedModel.trim())
      .putString("or_smart", cfg.openRouterSmartModel.trim().ifBlank { "anthropic/claude-sonnet-4" })
      .putString("or_desktop", cfg.openRouterDesktopModel.trim())
      .putString("or_vision", cfg.openRouterVisionModel.trim())
      .putString("or_search", cfg.openRouterSearchModel.trim())
      .putString("or_image", cfg.openRouterImageModel.trim())
      .putString("bridge_url", cfg.bridgeUrl.trim().trimEnd('/'))
      .putString("bridge_lan_url", cfg.bridgeLanUrl.trim().trimEnd('/'))
      .putString("bridge_device_id", cfg.bridgeDeviceId.trim())
      .putString("remote_mcp_url", cfg.remoteMcpUrl.trim())
      .putString("voice_mode", cfg.voiceMode.id)
      .putString("preferred_tts_voice", cfg.preferredTtsVoice.trim())
      .putString("offline_voice_pack_id", cfg.offlineVoicePackId.trim().ifBlank { "piper-alan" })
      .putInt("kokoro_speaker_id", cfg.kokoroSpeakerId.coerceIn(0, 10))
      .putFloat("voice_speed", cfg.voiceSpeed.coerceIn(0.85f, 1.50f))
      .putFloat("voice_expressiveness", cfg.voiceExpressiveness.coerceIn(0.50f, 0.95f))
      .putBoolean("auto_speak_typed", cfg.autoSpeakTypedReplies)
      .putBoolean("pack_media_audio", cfg.commandPacks.mediaAudio)
      .putBoolean("pack_timers_alarms", cfg.commandPacks.timersAlarms)
      .putBoolean("pack_apps_windows", cfg.commandPacks.appsWindows)
      .putBoolean("pack_files_storage", cfg.commandPacks.filesStorage)
      .putBoolean("pack_ui_automation", cfg.commandPacks.uiAutomation)
      .putBoolean("pack_web_search", cfg.commandPacks.webSearch)
      .putBoolean("pack_companion_bridge", cfg.commandPacks.companionBridge)
      .putString("theme", cfg.theme.id)
      .putString("persona", cfg.persona.trim().ifBlank { CompanionConfig().persona })
      .putBoolean("confirm_destructive", cfg.confirmDestructive)
      .putInt("floating_size_dp", cfg.floatingSizeDp.coerceIn(48, 84))
      .putString("github_repo", cfg.githubRepo.trim().ifBlank { "FriedSushi87/mr-handy" })
      .putBoolean("onboarding_dismissed", cfg.onboardingDismissed)
      .apply()
  }

  fun loadProfile(): UserProfile {
    val raw = prefs.getString("synced_profile", "") ?: ""
    if (raw.isBlank()) return UserProfile()
    return try {
      val j = JSONObject(raw)
      UserProfile(
        location = j.optString("location", ""),
        browser = j.optString("browser", ""),
        musicService = j.optString("musicService", ""),
        units = j.optString("units", "°F / mph"),
        editor = j.optString("editor", "")
      )
    } catch (_: Exception) {
      UserProfile()
    }
  }

  fun saveProfile(p: UserProfile) {
    val j = JSONObject()
      .put("location", p.location)
      .put("browser", p.browser)
      .put("musicService", p.musicService)
      .put("units", p.units)
      .put("editor", p.editor)
    prefs.edit().putString("synced_profile", j.toString()).apply()
  }

  fun loadMemories(): List<MemoryEntry> {
    val raw = prefs.getString("synced_memories", "") ?: ""
    if (raw.isBlank()) return emptyList()
    return try {
      val arr = JSONArray(raw)
      buildList {
        for (i in 0 until arr.length()) {
          val o = arr.optJSONObject(i) ?: continue
          add(
            MemoryEntry(
              id = o.optString("id"),
              title = o.optString("title"),
              category = o.optString("category", "note"),
              details = o.optString("details"),
              status = o.optString("status", "confirmed"),
              updatedAt = o.optLong("updatedAt", System.currentTimeMillis())
            )
          )
        }
      }
    } catch (_: Exception) {
      emptyList()
    }
  }

  fun saveMemories(list: List<MemoryEntry>) {
    val arr = JSONArray()
    for (m in list.take(60)) {
      arr.put(
        JSONObject()
          .put("id", m.id)
          .put("title", m.title)
          .put("category", m.category)
          .put("details", m.details)
          .put("status", m.status)
          .put("updatedAt", m.updatedAt)
      )
    }
    prefs.edit().putString("synced_memories", arr.toString()).apply()
  }

  fun loadRoutines(): List<VoiceRoutine> {
    val raw = prefs.getString("synced_routines", "") ?: ""
    if (raw.isBlank()) return emptyList()
    return try {
      val arr = JSONArray(raw)
      buildList {
        for (i in 0 until arr.length()) {
          val o = arr.optJSONObject(i) ?: continue
          val stepsArr = o.optJSONArray("steps") ?: JSONArray()
          val steps = List(stepsArr.length()) { idx -> stepsArr.optString(idx) }.filter { it.isNotBlank() }
          add(
            VoiceRoutine(
              id = o.optString("id"),
              name = o.optString("name"),
              trigger = o.optString("trigger"),
              steps = steps
            )
          )
        }
      }
    } catch (_: Exception) {
      emptyList()
    }
  }

  fun saveRoutines(list: List<VoiceRoutine>) {
    val arr = JSONArray()
    for (r in list.take(25)) {
      arr.put(
        JSONObject()
          .put("id", r.id)
          .put("name", r.name)
          .put("trigger", r.trigger)
          .put("steps", JSONArray(r.steps))
      )
    }
    prefs.edit().putString("synced_routines", arr.toString()).apply()
  }

  fun loadChatHistory(): List<ChatMessage> {
    val raw = prefs.getString("persisted_chat_history", "") ?: ""
    if (raw.isBlank()) return emptyList()
    return try {
      val arr = JSONArray(raw)
      buildList {
        for (i in 0 until arr.length()) {
          val o = arr.optJSONObject(i) ?: continue
          val txt = o.optString("text").trim()
          if (txt.isEmpty()) continue
          add(
            ChatMessage(
              id = o.optString("id").ifBlank { java.util.UUID.randomUUID().toString() },
              role = o.optString("role", "assistant"),
              text = txt,
              source = o.optString("source", ""),
              timestampMs = o.optLong("timestampMs", System.currentTimeMillis())
            )
          )
        }
      }
    } catch (_: Exception) {
      emptyList()
    }
  }

  fun saveChatHistory(list: List<ChatMessage>) {
    val arr = JSONArray()
    for (m in list.takeLast(80)) {
      arr.put(
        JSONObject()
          .put("id", m.id)
          .put("role", m.role)
          .put("text", m.text.take(4000))
          .put("source", m.source)
          .put("timestampMs", m.timestampMs)
      )
    }
    prefs.edit().putString("persisted_chat_history", arr.toString()).apply()
  }

  fun getSavedOrbPosition(): Pair<Int, Int>? {
    if (!prefs.contains("orb_pos_x") || !prefs.contains("orb_pos_y")) return null
    return prefs.getInt("orb_pos_x", -1) to prefs.getInt("orb_pos_y", -1)
  }

  fun saveOrbPosition(x: Int, y: Int) {
    prefs.edit().putInt("orb_pos_x", x).putInt("orb_pos_y", y).apply()
  }
}
