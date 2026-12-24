package com.mrhandy.companion.voice

import android.content.Context
import android.content.Intent
import android.media.MediaPlayer
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.speech.tts.Voice
import com.mrhandy.companion.data.CompanionBridgeClient
import com.mrhandy.companion.data.VoiceOutputMode
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import java.io.File
import java.util.Locale

data class TtsVoiceChoice(
  val name: String,
  val label: String,
  val quality: Int,
  val isNetwork: Boolean
)

/**
 * Unified Android Voice Engine:
 * - Native SpeechRecognizer (fixed synchronous teardown so new sessions are never killed by queued stop callbacks)
 * - Smart British Neural TTS auto-selector (prefers QUALITY_VERY_HIGH / male UK neural voices over legacy robotic voices)
 * - Home PC Neural Voice Bridge (Edge en-GB-RyanNeural / 100% Offline Piper streamed from Windows)
 */
class VoiceManager(
  private val context: Context,
  private val bridge: CompanionBridgeClient,
  private val scope: CoroutineScope
) {
  private val mainHandler = Handler(Looper.getMainLooper())
  private var recognizer: SpeechRecognizer? = null
  private var tts: TextToSpeech? = null
  @Volatile private var ttsReady = false
  @Volatile private var preferredVoiceName = ""
  private var mediaPlayer: MediaPlayer? = null
  val piper = PiperOfflineTtsEngine(context)

  init {
    tts = TextToSpeech(context.applicationContext) { status ->
      if (status == TextToSpeech.SUCCESS) {
        ttsReady = true
        applyBestBritishVoice(preferredVoiceName)
      }
    }
  }

  private fun scoreBritishVoice(v: Voice): Int {
    val lang = v.locale?.language?.lowercase().orEmpty()
    val country = v.locale?.country?.uppercase().orEmpty()
    if (lang != "en") return -1000
    val name = v.name.lowercase()
    var score = 0
    score += when (country) {
      "GB" -> 500
      "AU" -> 220
      "IE" -> 200
      "US" -> 120
      else -> 50
    }
    score += when {
      v.quality >= Voice.QUALITY_VERY_HIGH -> 300
      v.quality >= Voice.QUALITY_HIGH -> 200
      v.quality >= Voice.QUALITY_NORMAL -> 80
      else -> -120
    }
    // Prefer crisp British male neural butler voices on Google TTS / Samsung TTS
    if (Regex("(gbd|rjs|gbb|fis|daniel|arthur|oliver|ryan|alan|male)").containsMatchIn(name)) score += 160
    if (name.contains("neural") || name.contains("wavenet") || name.contains("hd")) score += 140
    if (name.contains("local") && v.quality >= Voice.QUALITY_HIGH) score += 60
    if (!v.isNetworkConnectionRequired) score += 35
    if (v.features?.contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED) == true) score -= 900
    return score
  }

  fun listBritishVoices(): List<TtsVoiceChoice> {
    val engine = tts ?: return emptyList()
    if (!ttsReady) return emptyList()
    return try {
      val all = engine.voices.orEmpty()
        .filter { it.locale?.language?.equals("en", ignoreCase = true) == true }
        .filter { it.features?.contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED) != true }
        .sortedByDescending { scoreBritishVoice(it) }
        .take(12)
      all.map { v ->
        val region = v.locale?.country?.ifBlank { "EN" } ?: "EN"
        val qTag = when {
          v.quality >= Voice.QUALITY_VERY_HIGH -> "HD"
          v.quality >= Voice.QUALITY_HIGH -> "High"
          else -> "Std"
        }
        val netTag = if (v.isNetworkConnectionRequired) " • Online" else " • Offline"
        val shortName = v.name
          .removePrefix("en-gb-x-")
          .removePrefix("en-GB-x-")
          .removePrefix("en-us-x-")
          .removeSuffix("-local")
          .removeSuffix("-network")
        TtsVoiceChoice(
          name = v.name,
          label = "en-$region ($shortName • $qTag$netTag)",
          quality = v.quality,
          isNetwork = v.isNetworkConnectionRequired
        )
      }
    } catch (_: Exception) {
      emptyList()
    }
  }

  fun applyBestBritishVoice(preferred: String = "") {
    preferredVoiceName = preferred.trim()
    mainHandler.post {
      val engine = tts ?: return@post
      if (!ttsReady) return@post
      try {
        val voices = engine.voices.orEmpty()
          .filter { it.features?.contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED) != true }

        val chosen = if (preferredVoiceName.isNotBlank()) {
          voices.firstOrNull { it.name == preferredVoiceName }
        } else {
          null
        } ?: voices
          .filter { it.locale?.language?.equals("en", ignoreCase = true) == true }
          .maxByOrNull { scoreBritishVoice(it) }

        if (chosen != null) {
          engine.voice = chosen
        } else {
          val res = engine.setLanguage(Locale.UK)
          if (res == TextToSpeech.LANG_MISSING_DATA || res == TextToSpeech.LANG_NOT_SUPPORTED) {
            engine.setLanguage(Locale.US)
          }
        }
        engine.setPitch(0.96f)
        engine.setSpeechRate(1.03f)
      } catch (_: Exception) {
        engine.setLanguage(Locale.UK)
      }
    }
  }

  private fun destroyRecognizerSync() {
    try {
      recognizer?.cancel()
      recognizer?.destroy()
    } catch (_: Exception) {
      // ignore
    }
    recognizer = null
  }

  private fun stopSpeakingSync() {
    try { piper.stop() } catch (_: Exception) {}
    try { tts?.stop() } catch (_: Exception) {}
    try {
      mediaPlayer?.stop()
      mediaPlayer?.release()
    } catch (_: Exception) {}
    mediaPlayer = null
  }

  fun startListening(
    onPartial: (String) -> Unit,
    onResult: (String) -> Unit,
    onError: (String) -> Unit,
    onRms: (Float) -> Unit
  ) {
    mainHandler.post {
      // CRITICAL: clean up previous speaker & recognizer SYNCHRONOUSLY on main thread
      // (never post an async stopListening() behind startListening()!)
      stopSpeakingSync()
      destroyRecognizerSync()

      if (!SpeechRecognizer.isRecognitionAvailable(context)) {
        onError("Speech recognition service unavailable on this device.")
        return@post
      }

      val sr = try {
        SpeechRecognizer.createSpeechRecognizer(context.applicationContext)
      } catch (e: Exception) {
        onError("Could not start microphone: ${e.message}")
        return@post
      }
      recognizer = sr

      var latestPartial = ""
      var settled = false

      sr.setRecognitionListener(object : RecognitionListener {
        override fun onReadyForSpeech(params: Bundle?) {
          onPartial("")
        }
        override fun onBeginningOfSpeech() {}
        override fun onRmsChanged(rmsdB: Float) {
          val norm = ((rmsdB + 2f) / 12f).coerceIn(0f, 1f)
          onRms(norm)
        }
        override fun onBufferReceived(buffer: ByteArray?) {}
        override fun onEndOfSpeech() { onRms(0f) }

        override fun onError(error: Int) {
          if (settled) return
          settled = true
          onRms(0f)
          // If partial words were already recognized before timeout/no-match, use them!
          if (latestPartial.isNotBlank() && (error == SpeechRecognizer.ERROR_NO_MATCH || error == SpeechRecognizer.ERROR_SPEECH_TIMEOUT)) {
            val captured = latestPartial
            destroyRecognizerSync()
            onResult(captured)
            return
          }
          destroyRecognizerSync()
          val msg = when (error) {
            SpeechRecognizer.ERROR_NO_MATCH -> "Didn't catch any words — tap mic and speak."
            SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS -> "Grant Microphone permission first."
            SpeechRecognizer.ERROR_SPEECH_TIMEOUT -> "Listening timed out — tap mic to try again."
            SpeechRecognizer.ERROR_AUDIO -> "Microphone audio error (another app may hold mic)."
            SpeechRecognizer.ERROR_NETWORK, SpeechRecognizer.ERROR_NETWORK_TIMEOUT -> "Speech network unavailable."
            SpeechRecognizer.ERROR_RECOGNIZER_BUSY -> "Speech recognizer busy — try again."
            else -> "Voice input error ($error)"
          }
          onError(msg)
        }

        override fun onResults(results: Bundle?) {
          if (settled) return
          settled = true
          onRms(0f)
          val best = results
            ?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
            ?.firstOrNull()
            .orEmpty()
            .trim()
            .ifBlank { latestPartial }
          destroyRecognizerSync()
          if (best.isNotEmpty()) onResult(best) else onError("No speech recognized.")
        }

        override fun onPartialResults(partialResults: Bundle?) {
          val partial = partialResults
            ?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
            ?.firstOrNull()
            .orEmpty()
            .trim()
          if (partial.isNotEmpty()) {
            latestPartial = partial
            onPartial(partial)
          }
        }

        override fun onEvent(eventType: Int, params: Bundle?) {}
      })

      val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
        putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
        putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, context.packageName)
        putExtra(RecognizerIntent.EXTRA_LANGUAGE, Locale.getDefault().toLanguageTag())
        putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
        putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
        putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 1800L)
        putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS, 1500L)
      }
      try {
        sr.startListening(intent)
      } catch (e: Exception) {
        destroyRecognizerSync()
        onError("Mic start failed: ${e.message}")
      }
    }
  }

  fun stopListening() {
    mainHandler.post { destroyRecognizerSync() }
  }

  /**
   * Cross-platform Mr. Handy Speech Parity Filter (matched identically on Windows PC):
   * - Strips code blocks, raw URIs (spotify:..., https://..., file://...), and Markdown symbols
   * - Detects long bullet/numbered/table breakdowns (>= 3 rows): keeps full formatted text on screen
   *   while speaking ONLY the concise 1-2 sentence takeaway + "Full details are on your screen, sir."
   */
  fun prepareForSpeech(text: String, maxChars: Int = 420): String {
    val raw = text
      .replace(Regex("```[\\s\\S]*?```"), " ")
      .replace(Regex("\\((?:spotify|https?|file|mailto):[^)\\s]+\\)", RegexOption.IGNORE_CASE), "")
      .replace(Regex("\\b(?:spotify|https?|file|mailto):\\S+", RegexOption.IGNORE_CASE), "")
      .replace(Regex("\\[([^\\]]+)\\]\\(([^)]+)\\)"), "$1")
      .replace("\r\n", "\n")
      .trim()
    if (raw.isEmpty()) return ""

    val lines = raw.split('\n').map { it.trim() }.filter { it.isNotEmpty() }
    val listRe = Regex("^([-*•]|\\d+[.)])\\s+")
    val tableRe = Regex("^\\|.+\\|$")
    val isListOrTable: (String) -> Boolean = { l -> listRe.containsMatchIn(l) || tableRe.matches(l) }

    val listCount = lines.count(isListOrTable)
    var candidate = if (listCount >= 3) {
      val prose = lines
        .filter { !isListOrTable(it) && !Regex("^#{1,6}\\s+").containsMatchIn(it) && !Regex("^---+$").matches(it) }
        .map { it.replace(Regex("[*_`#>|]"), "").replace(Regex(":$"), ".").trim() }
        .filter { it.length > 2 }
      val intro = prose.firstOrNull().orEmpty()
      val outro = if (prose.size > 1) prose.last() else ""
      val combined = listOf(intro, outro).filter { it.isNotBlank() }.distinct().joinToString(" ")
      val base = combined.ifBlank { "I have gathered the full breakdown for you, sir." }
      if (Regex("\\bon your screen\\b", RegexOption.IGNORE_CASE).containsMatchIn(base)) base
      else "${base.trimEnd('.', '!', '?')}. Full details are on your screen, sir."
    } else {
      raw
        .replace(Regex("^#{1,6}\\s+", RegexOption.MULTILINE), "")
        .replace(Regex("^---+$", RegexOption.MULTILINE), " ")
        .replace(Regex("[*_`#>|]"), "")
        .replace(Regex("\\s+"), " ")
        .trim()
    }

    candidate = candidate.replace(Regex("\\s+"), " ").trim()
    if (candidate.length <= maxChars) return candidate
    val cut = candidate.take(maxChars)
    val lastStop = maxOf(cut.lastIndexOf(". "), cut.lastIndexOf("! "), cut.lastIndexOf("? "))
    if (lastStop > (maxChars * 0.45).toInt()) return cut.take(lastStop + 1).trim()
    val lastSpace = cut.lastIndexOf(' ')
    return "${(if (lastSpace > (maxChars * 0.55).toInt()) cut.take(lastSpace) else cut).trim()}."
  }

  fun speak(text: String, mode: VoiceOutputMode, onStart: () -> Unit, onDone: () -> Unit) {
    val clean = prepareForSpeech(text, 420)

    if (clean.isEmpty() || mode == VoiceOutputMode.MUTED) {
      onDone()
      return
    }

    stopSpeaking()

    if (mode == VoiceOutputMode.PIPER_OFFLINE) {
      val started = piper.speak(
        text = clean,
        onStart = { mainHandler.post { onStart() } },
        onDone = { mainHandler.post { onDone() } }
      )
      if (started) return
      // Graceful fallback if offline Piper pack hasn't been downloaded yet
      speakNative(clean, onStart, onDone)
      return
    }

    if (mode == VoiceOutputMode.WINDOWS_BRIDGE) {
      scope.launch(Dispatchers.IO) {
        val (bytes, _) = bridge.synthesizeWindowsTts(clean)
        if (bytes != null && bytes.isNotEmpty()) {
          playAudioBytes(bytes, onStart, onDone)
        } else if (piper.isInstalled()) {
          val started = piper.speak(
            text = clean,
            onStart = { mainHandler.post { onStart() } },
            onDone = { mainHandler.post { onDone() } }
          )
          if (!started) speakNative(clean, onStart, onDone)
        } else {
          speakNative(clean, onStart, onDone)
        }
      }
      return
    }

    speakNative(clean, onStart, onDone)
  }

  private fun playAudioBytes(bytes: ByteArray, onStart: () -> Unit, onDone: () -> Unit) {
    mainHandler.post {
      try {
        val tmp = File(context.cacheDir, "handy_tts_${System.currentTimeMillis()}.mp3")
        tmp.writeBytes(bytes)
        val mp = MediaPlayer().apply {
          setDataSource(tmp.absolutePath)
          setOnPreparedListener {
            onStart()
            start()
          }
          setOnCompletionListener {
            tmp.delete()
            release()
            if (mediaPlayer === this) mediaPlayer = null
            onDone()
          }
          setOnErrorListener { _, _, _ ->
            tmp.delete()
            release()
            if (mediaPlayer === this) mediaPlayer = null
            onDone()
            true
          }
          prepareAsync()
        }
        mediaPlayer = mp
      } catch (_: Exception) {
        onDone()
      }
    }
  }

  private fun speakNative(clean: String, onStart: () -> Unit, onDone: () -> Unit) {
    mainHandler.post {
      val engine = tts
      if (!ttsReady || engine == null) {
        onDone()
        return@post
      }
      val id = "handy_${System.currentTimeMillis()}"
      engine.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
        override fun onStart(utteranceId: String?) { onStart() }
        override fun onDone(utteranceId: String?) { onDone() }
        @Deprecated("Deprecated in Java")
        override fun onError(utteranceId: String?) { onDone() }
      })
      engine.speak(clean, TextToSpeech.QUEUE_FLUSH, null, id)
    }
  }

  fun stopSpeaking() {
    mainHandler.post { stopSpeakingSync() }
  }

  fun shutdown() {
    stopListening()
    stopSpeaking()
    piper.release()
    mainHandler.post {
      tts?.shutdown()
      tts = null
    }
  }
}
