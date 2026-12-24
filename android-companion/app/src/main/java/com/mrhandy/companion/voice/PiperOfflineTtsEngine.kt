package com.mrhandy.companion.voice

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import com.k2fsa.sherpa.onnx.OfflineTts
import com.k2fsa.sherpa.onnx.OfflineTtsConfig
import com.k2fsa.sherpa.onnx.OfflineTtsModelConfig
import com.k2fsa.sherpa.onnx.OfflineTtsVitsModelConfig
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import okhttp3.Request
import org.apache.commons.compress.archivers.tar.TarArchiveInputStream
import org.apache.commons.compress.compressors.bzip2.BZip2CompressorInputStream
import java.io.BufferedInputStream
import java.io.File
import java.io.FileInputStream
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger
import java.util.zip.ZipInputStream
import kotlin.math.roundToInt

data class PiperVoiceStatus(
  val installed: Boolean,
  val sizeMb: Double = 0.0,
  val voiceLabel: String = "en_GB-alan-medium (int8)"
)

/**
 * 100% Air-Gapped On-Device British Neural TTS Engine for Android (Sherpa-ONNX + Piper Alan en_GB):
 * - Optional ~21 MB 1-click download directly inside Config (zero cloud dependency, $0)
 * - Extracts ONNX voice + tokens + espeak-ng phonemizer into app-private filesDir
 * - Streams synthesized PCM directly to Android AudioTrack with instant barge-in stop()
 */
class PiperOfflineTtsEngine(private val context: Context) {

  companion object {
    private const val MODEL_ARCHIVE_URL =
      "https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/vits-piper-en_GB-alan-medium-int8.tar.bz2"
    private const val ESPEAK_ZIP_URL =
      "https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/espeak-ng-data.zip"
  }

  private val voiceDir: File = File(context.applicationContext.filesDir, "voices/piper-alan")
  private val http = OkHttpClient.Builder()
    .connectTimeout(15, TimeUnit.SECONDS)
    .readTimeout(120, TimeUnit.SECONDS)
    .followRedirects(true)
    .build()

  private val lock = Any()
  @Volatile private var engine: OfflineTts? = null
  @Volatile private var activeTrack: AudioTrack? = null
  private val playGen = AtomicInteger(0)

  private fun findOnnxFile(): File? {
    if (!voiceDir.isDirectory) return null
    return voiceDir.listFiles()?.firstOrNull { it.isFile && it.name.endsWith(".onnx") && it.length() > 1_000_000L }
  }

  fun getStatus(): PiperVoiceStatus {
    val onnx = findOnnxFile()
    val tokens = File(voiceDir, "tokens.txt")
    val espeak = File(voiceDir, "espeak-ng-data/phontab")
    val ok = onnx != null && tokens.isFile && espeak.isFile
    val totalBytes = if (ok) dirSizeBytes(voiceDir) else 0L
    return PiperVoiceStatus(
      installed = ok,
      sizeMb = (totalBytes / (1024.0 * 1024.0))
    )
  }

  fun isInstalled(): Boolean = getStatus().installed

  private fun dirSizeBytes(f: File): Long {
    if (!f.exists()) return 0L
    if (f.isFile) return f.length()
    return f.listFiles()?.sumOf { dirSizeBytes(it) } ?: 0L
  }

  fun deleteVoicePack() {
    stop()
    synchronized(lock) {
      try { engine?.release() } catch (_: Exception) {}
      engine = null
    }
    try { voiceDir.deleteRecursively() } catch (_: Exception) {}
  }

  private fun ensureLoaded(): OfflineTts? {
    synchronized(lock) {
      engine?.let { return it }
      val onnx = findOnnxFile() ?: return null
      val tokens = File(voiceDir, "tokens.txt")
      val espeakDir = File(voiceDir, "espeak-ng-data")
      if (!tokens.isFile || !File(espeakDir, "phontab").isFile) return null
      return try {
        val cfg = OfflineTtsConfig(
          model = OfflineTtsModelConfig(
            vits = OfflineTtsVitsModelConfig(
              model = onnx.absolutePath,
              tokens = tokens.absolutePath,
              dataDir = espeakDir.absolutePath,
              lengthScale = 0.96f
            ),
            numThreads = Runtime.getRuntime().availableProcessors().coerceIn(2, 4),
            debug = false,
            provider = "cpu"
          ),
          maxNumSentences = 2
        )
        OfflineTts(assetManager = null, config = cfg).also { engine = it }
      } catch (_: Throwable) {
        null
      }
    }
  }

  suspend fun downloadVoicePack(
    onProgress: (percent: Int, stage: String) -> Unit
  ): Pair<Boolean, String> = withContext(Dispatchers.IO) {
    val tmpDir = File(context.cacheDir, "piper_dl").apply { mkdirs() }
    val archiveFile = File(tmpDir, "alan.tar.bz2")
    val espeakZip = File(tmpDir, "espeak-ng-data.zip")
    try {
      stop()
      synchronized(lock) {
        try { engine?.release() } catch (_: Exception) {}
        engine = null
      }
      if (voiceDir.exists()) voiceDir.deleteRecursively()
      voiceDir.mkdirs()

      onProgress(2, "Downloading British neural voice (~21 MB)…")
      downloadFile(MODEL_ARCHIVE_URL, archiveFile) { pct ->
        onProgress(2 + (pct * 63 / 100), "Downloading Piper Alan voice ($pct%)…")
      }

      onProgress(66, "Extracting neural voice files…")
      extractTarBz2StrippingRoot(archiveFile, voiceDir)

      if (!File(voiceDir, "espeak-ng-data/phontab").isFile) {
        onProgress(78, "Downloading phonemizer data (~9 MB)…")
        downloadFile(ESPEAK_ZIP_URL, espeakZip) { pct ->
          onProgress(78 + (pct * 14 / 100), "Downloading phonemizer ($pct%)…")
        }
        onProgress(93, "Extracting phonemizer data…")
        extractZipSafely(espeakZip, voiceDir)
      }

      onProgress(97, "Verifying offline neural engine…")
      val loaded = ensureLoaded()
      if (loaded == null) {
        voiceDir.deleteRecursively()
        return@withContext false to "Voice downloaded, but Sherpa-ONNX failed to initialize the model."
      }
      onProgress(100, "British offline neural voice ready!")
      true to "Installed Piper British neural voice (Alan en_GB) — 100% offline!"
    } catch (e: Throwable) {
      try { voiceDir.deleteRecursively() } catch (_: Exception) {}
      false to (e.message ?: "Offline voice download failed")
    } finally {
      archiveFile.delete()
      espeakZip.delete()
    }
  }

  private fun downloadFile(url: String, dest: File, onPct: (Int) -> Unit) {
    val req = Request.Builder().url(url).build()
    http.newCall(req).execute().use { res ->
      if (!res.isSuccessful) throw RuntimeException("Download HTTP ${res.code}")
      val body = res.body ?: throw RuntimeException("Empty download body")
      val total = body.contentLength().coerceAtLeast(1L)
      var readSum = 0L
      var lastPct = -1
      body.byteStream().use { input ->
        dest.outputStream().use { out ->
          val buf = ByteArray(16_384)
          while (true) {
            val n = input.read(buf)
            if (n <= 0) break
            out.write(buf, 0, n)
            readSum += n
            val pct = ((readSum * 100) / total).toInt().coerceIn(0, 100)
            if (pct != lastPct) {
              lastPct = pct
              onPct(pct)
            }
          }
        }
      }
    }
  }

  private fun safeDestFile(root: File, relativePath: String): File? {
    val cleanRel = relativePath.replace('\\', '/').trimStart('/')
    if (cleanRel.isBlank() || cleanRel.contains("..")) return null
    val out = File(root, cleanRel).canonicalFile
    val rootCanon = root.canonicalPath
    if (out.path != rootCanon && !out.path.startsWith(rootCanon + File.separator)) return null
    return out
  }

  private fun extractTarBz2StrippingRoot(archive: File, destDir: File) {
    val buf = ByteArray(16_384)
    FileInputStream(archive).use { fis ->
      BufferedInputStream(fis).use { bis ->
        BZip2CompressorInputStream(bis).use { bzIn ->
          TarArchiveInputStream(bzIn).use { tar ->
            while (true) {
              val entry = tar.nextEntry ?: break
              val rawName = entry.name.replace('\\', '/').trimStart('/')
              val stripped = rawName.substringAfter('/', missingDelimiterValue = "")
              if (stripped.isBlank()) continue
              val outFile = safeDestFile(destDir, stripped) ?: continue
              if (entry.isDirectory) {
                outFile.mkdirs()
              } else {
                outFile.parentFile?.mkdirs()
                outFile.outputStream().use { out ->
                  while (true) {
                    val n = tar.read(buf)
                    if (n <= 0) break
                    out.write(buf, 0, n)
                  }
                }
              }
            }
          }
        }
      }
    }
  }

  private fun extractZipSafely(zipFile: File, destDir: File) {
    val buf = ByteArray(16_384)
    ZipInputStream(BufferedInputStream(FileInputStream(zipFile))).use { zis ->
      while (true) {
        val entry = zis.nextEntry ?: break
        val outFile = safeDestFile(destDir, entry.name) ?: continue
        if (entry.isDirectory) {
          outFile.mkdirs()
        } else {
          outFile.parentFile?.mkdirs()
          outFile.outputStream().use { out ->
            while (true) {
              val n = zis.read(buf)
              if (n <= 0) break
              out.write(buf, 0, n)
            }
          }
        }
        zis.closeEntry()
      }
    }
  }

  fun speak(
    text: String,
    onStart: () -> Unit,
    onDone: () -> Unit,
    onError: (() -> Unit)? = null
  ): Boolean {
    if (!isInstalled()) return false
    val myGen = playGen.incrementAndGet()
    stopTrackOnly()
    Thread {
      var track: AudioTrack? = null
      var failed = false
      var startedAudio = false
      try {
        if (myGen != playGen.get()) return@Thread
        val tts = ensureLoaded()
        if (tts == null) {
          failed = true
          return@Thread
        }
        if (myGen != playGen.get()) return@Thread
        val audio = tts.generate(text = text, sid = 0, speed = 1.03f)
        if (myGen != playGen.get()) return@Thread
        if (audio.samples.isEmpty()) {
          failed = true
          return@Thread
        }
        val sr = audio.sampleRate.coerceIn(8000, 48000)
        val pcm = ShortArray(audio.samples.size) { i ->
          (audio.samples[i].coerceIn(-1f, 1f) * 32767f).roundToInt().toShort()
        }
        val minBuf = AudioTrack.getMinBufferSize(sr, AudioFormat.CHANNEL_OUT_MONO, AudioFormat.ENCODING_PCM_16BIT)
          .coerceAtLeast(4096)
        val bufBytes = maxOf(minBuf * 4, 16_384)
        track = AudioTrack.Builder()
          .setAudioAttributes(
            AudioAttributes.Builder()
              .setUsage(AudioAttributes.USAGE_MEDIA)
              .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
              .build()
          )
          .setAudioFormat(
            AudioFormat.Builder()
              .setSampleRate(sr)
              .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
              .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
              .build()
          )
          .setBufferSizeInBytes(bufBytes)
          .setTransferMode(AudioTrack.MODE_STREAM)
          .build()

        if (track.state != AudioTrack.STATE_INITIALIZED || myGen != playGen.get()) {
          if (myGen == playGen.get()) failed = true
          return@Thread
        }

        activeTrack = track
        startedAudio = true
        onStart()
        track.play()

        // Stream PCM in 4096-sample chunks so long utterances never exceed AudioFlinger static buffer limits
        // and barge-in stop() halts cleanly within ~50ms
        var offset = 0
        val chunkSize = 4096
        while (offset < pcm.size && myGen == playGen.get()) {
          val count = minOf(chunkSize, pcm.size - offset)
          val written = track.write(pcm, offset, count, AudioTrack.WRITE_BLOCKING)
          if (written <= 0) break
          offset += written
        }

        // Let the tail buffer finish playing out cleanly if not interrupted
        if (myGen == playGen.get()) {
          val tailMs = ((bufBytes.toLong() * 500L) / (sr.toLong() * 2L)).coerceIn(80L, 450L)
          val tailEnd = System.currentTimeMillis() + tailMs
          while (myGen == playGen.get() && System.currentTimeMillis() < tailEnd) {
            Thread.sleep(30)
          }
        }
      } catch (_: Throwable) {
        if (!startedAudio && myGen == playGen.get()) failed = true
      } finally {
        try {
          track?.stop()
          track?.release()
        } catch (_: Exception) {}
        if (activeTrack === track) activeTrack = null
        if (failed && onError != null) {
          onError()
        } else {
          onDone()
        }
      }
    }.start()
    return true
  }

  private fun stopTrackOnly() {
    val t = activeTrack
    activeTrack = null
    if (t != null) {
      try { t.pause(); t.flush(); t.stop() } catch (_: Exception) {}
    }
  }

  fun stop() {
    playGen.incrementAndGet()
    stopTrackOnly()
  }

  fun release() {
    stop()
    synchronized(lock) {
      try { engine?.release() } catch (_: Exception) {}
      engine = null
    }
  }
}
