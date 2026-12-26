package com.mrhandy.companion.voice

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import com.k2fsa.sherpa.onnx.OfflineTts
import com.k2fsa.sherpa.onnx.OfflineTtsConfig
import com.k2fsa.sherpa.onnx.OfflineTtsKokoroModelConfig
import com.k2fsa.sherpa.onnx.OfflineTtsModelConfig
import com.k2fsa.sherpa.onnx.OfflineTtsVitsModelConfig
import com.mrhandy.companion.data.OfflineVoicePack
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
import kotlin.math.abs
import kotlin.math.roundToInt

data class PiperVoiceStatus(
  val installed: Boolean,
  val sizeMb: Double = 0.0,
  val voiceLabel: String = "Piper Alan (UK)",
  val packId: String = OfflineVoicePack.PIPER_ALAN.id
)

/**
 * 100% Air-Gapped On-Device British Neural TTS Engine for Android (Sherpa-ONNX):
 * - Supports lightweight Piper VITS UK packs (~21-28 MB) AND expressive Kokoro-82M British Butler (~110 MB)
 * - Configurable Speech Speed (0.85x-1.50x), VITS Expressiveness (noiseScale/cadence), & Kokoro speaker ID
 * - Streams sentence-by-sentence directly into AudioTrack.MODE_STREAM (USAGE_MEDIA) so speech starts fast
 *   and barge-in stop() halts within ~50ms!
 */
class PiperOfflineTtsEngine(private val context: Context) {

  companion object {
    private const val ESPEAK_ZIP_URL =
      "https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/espeak-ng-data.zip"

    fun splitIntoSpeakableSentences(text: String): List<String> {
      val clean = text.replace(Regex("\\s+"), " ").trim()
      if (clean.isEmpty()) return emptyList()
      if (clean.length <= 130) return listOf(clean)
      val rawParts = clean.split(Regex("(?<=[.!?])\\s+")).map { it.trim() }.filter { it.isNotEmpty() }
      if (rawParts.size <= 1) return listOf(clean)
      val grouped = mutableListOf<String>()
      val cur = StringBuilder()
      for (part in rawParts) {
        if (cur.isEmpty()) {
          cur.append(part)
        } else if (cur.length < 65 && cur.length + 1 + part.length <= 155) {
          cur.append(' ').append(part)
        } else {
          grouped.add(cur.toString())
          cur.setLength(0)
          cur.append(part)
        }
      }
      if (cur.isNotEmpty()) grouped.add(cur.toString())
      return grouped
    }
  }

  private val voicesRoot: File = File(context.applicationContext.filesDir, "voices")
  private val http = OkHttpClient.Builder()
    .connectTimeout(15, TimeUnit.SECONDS)
    .readTimeout(180, TimeUnit.SECONDS)
    .followRedirects(true)
    .build()

  private val lock = Any()
  @Volatile private var engine: OfflineTts? = null
  @Volatile private var loadedPackId: String = ""
  @Volatile private var loadedExpressiveness: Float = 0.78f
  @Volatile private var activeTrack: AudioTrack? = null
  private val playGen = AtomicInteger(0)

  private fun packDir(pack: OfflineVoicePack): File = File(voicesRoot, pack.id)

  private fun findOnnxFile(dir: File): File? {
    if (!dir.isDirectory) return null
    return dir.listFiles()?.firstOrNull { it.isFile && it.name.endsWith(".onnx") && it.length() > 1_000_000L }
  }

  fun getStatus(packId: String = OfflineVoicePack.PIPER_ALAN.id): PiperVoiceStatus {
    val pack = OfflineVoicePack.fromId(packId)
    val dir = packDir(pack)
    val onnx = findOnnxFile(dir)
    val tokens = File(dir, "tokens.txt")
    val espeak = File(dir, "espeak-ng-data/phontab")
    val voicesOk = if (pack.isKokoro) File(dir, "voices.bin").isFile else true
    val ok = onnx != null && tokens.isFile && espeak.isFile && voicesOk
    val totalBytes = if (ok) dirSizeBytes(dir) else 0L
    return PiperVoiceStatus(
      installed = ok,
      sizeMb = totalBytes / (1024.0 * 1024.0),
      voiceLabel = pack.label,
      packId = pack.id
    )
  }

  fun isInstalled(packId: String = OfflineVoicePack.PIPER_ALAN.id): Boolean = getStatus(packId).installed

  fun findAnyInstalledPackId(preferredPackId: String): String? {
    if (isInstalled(preferredPackId)) return preferredPackId
    return OfflineVoicePack.entries.firstOrNull { isInstalled(it.id) }?.id
  }

  private fun dirSizeBytes(f: File): Long {
    if (!f.exists()) return 0L
    if (f.isFile) return f.length()
    return f.listFiles()?.sumOf { dirSizeBytes(it) } ?: 0L
  }

  fun deleteVoicePack(packId: String = OfflineVoicePack.PIPER_ALAN.id) {
    val pack = OfflineVoicePack.fromId(packId)
    stop()
    synchronized(lock) {
      if (loadedPackId == pack.id) {
        try { engine?.release() } catch (_: Exception) {}
        engine = null
        loadedPackId = ""
      }
    }
    try { packDir(pack).deleteRecursively() } catch (_: Exception) {}
  }

  private fun ensureLoaded(pack: OfflineVoicePack, expressiveness: Float): OfflineTts? {
    val expr = expressiveness.coerceIn(0.50f, 0.95f)
    synchronized(lock) {
      val needsReload = engine == null ||
        loadedPackId != pack.id ||
        (!pack.isKokoro && abs(loadedExpressiveness - expr) > 0.03f)
      if (!needsReload) return engine

      try { engine?.release() } catch (_: Exception) {}
      engine = null
      loadedPackId = ""

      val dir = packDir(pack)
      val onnx = findOnnxFile(dir) ?: return null
      val tokens = File(dir, "tokens.txt")
      val espeakDir = File(dir, "espeak-ng-data")
      if (!tokens.isFile || !File(espeakDir, "phontab").isFile) return null

      return try {
        val threads = Runtime.getRuntime().availableProcessors().coerceIn(2, 4)
        val modelCfg = if (pack.isKokoro) {
          val voicesBin = File(dir, "voices.bin")
          if (!voicesBin.isFile) return null
          OfflineTtsModelConfig(
            kokoro = OfflineTtsKokoroModelConfig(
              model = onnx.absolutePath,
              voices = voicesBin.absolutePath,
              tokens = tokens.absolutePath,
              dataDir = espeakDir.absolutePath,
              lengthScale = 1.0f
            ),
            numThreads = threads,
            debug = false,
            provider = "cpu"
          )
        } else {
          OfflineTtsModelConfig(
            vits = OfflineTtsVitsModelConfig(
              model = onnx.absolutePath,
              tokens = tokens.absolutePath,
              dataDir = espeakDir.absolutePath,
              noiseScale = expr,
              noiseScaleW = (expr + 0.12f).coerceIn(0.65f, 1.0f),
              lengthScale = 1.0f
            ),
            numThreads = threads,
            debug = false,
            provider = "cpu"
          )
        }
        val cfg = OfflineTtsConfig(
          model = modelCfg,
          maxNumSentences = 2
        )
        OfflineTts(assetManager = null, config = cfg).also {
          engine = it
          loadedPackId = pack.id
          loadedExpressiveness = expr
        }
      } catch (_: Throwable) {
        null
      }
    }
  }

  suspend fun downloadVoicePack(
    packId: String = OfflineVoicePack.PIPER_ALAN.id,
    onProgress: (percent: Int, stage: String) -> Unit
  ): Pair<Boolean, String> = withContext(Dispatchers.IO) {
    val pack = OfflineVoicePack.fromId(packId)
    val dir = packDir(pack)
    val tmpDir = File(context.cacheDir, "piper_dl").apply { mkdirs() }
    val archiveFile = File(tmpDir, "${pack.id}.tar.bz2")
    val espeakZip = File(tmpDir, "espeak-ng-data.zip")
    try {
      stop()
      synchronized(lock) {
        if (loadedPackId == pack.id) {
          try { engine?.release() } catch (_: Exception) {}
          engine = null
          loadedPackId = ""
        }
      }
      if (dir.exists()) dir.deleteRecursively()
      dir.mkdirs()

      onProgress(2, "Downloading ${pack.label}…")
      downloadFile(pack.archiveUrl, archiveFile) { pct ->
        onProgress(2 + (pct * 63 / 100), "Downloading ${pack.id} ($pct%)…")
      }

      onProgress(66, "Extracting neural voice files…")
      extractTarBz2StrippingRoot(archiveFile, dir)

      if (!File(dir, "espeak-ng-data/phontab").isFile) {
        onProgress(78, "Downloading phonemizer data (~9 MB)…")
        downloadFile(ESPEAK_ZIP_URL, espeakZip) { pct ->
          onProgress(78 + (pct * 14 / 100), "Downloading phonemizer ($pct%)…")
        }
        onProgress(93, "Extracting phonemizer data…")
        extractZipSafely(espeakZip, dir)
      }

      onProgress(97, "Verifying offline neural engine…")
      val loaded = ensureLoaded(pack, 0.78f)
      if (loaded == null) {
        dir.deleteRecursively()
        return@withContext false to "Voice downloaded, but Sherpa-ONNX failed to initialize ${pack.id}."
      }
      onProgress(100, "${pack.label} ready!")
      true to "Installed ${pack.label} — 100% offline!"
    } catch (e: Throwable) {
      try { dir.deleteRecursively() } catch (_: Exception) {}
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
    packId: String = OfflineVoicePack.PIPER_ALAN.id,
    speakerId: Int = 9,
    speed: Float = 1.15f,
    expressiveness: Float = 0.78f,
    onStart: () -> Unit,
    onDone: () -> Unit,
    onError: (() -> Unit)? = null
  ): Boolean {
    val resolvedId = findAnyInstalledPackId(packId) ?: return false
    val pack = OfflineVoicePack.fromId(resolvedId)
    val sentences = splitIntoSpeakableSentences(text)
    if (sentences.isEmpty()) return false
    val clampedSpeed = speed.coerceIn(0.85f, 1.50f)
    val sid = if (pack.isKokoro) speakerId.coerceIn(0, 10) else 0
    val myGen = playGen.incrementAndGet()
    stopTrackOnly()
    Thread {
      var track: AudioTrack? = null
      var failed = false
      var startedAudio = false
      var sr = 22050
      var bufBytes = 16_384
      try {
        if (myGen != playGen.get()) return@Thread
        val tts = ensureLoaded(pack, expressiveness)
        if (tts == null) {
          failed = true
          return@Thread
        }

        for (sentence in sentences) {
          if (myGen != playGen.get()) break
          val audio = tts.generate(text = sentence, sid = sid, speed = clampedSpeed)
          if (myGen != playGen.get()) break
          if (audio.samples.isEmpty()) continue

          val pcm = ShortArray(audio.samples.size) { i ->
            (audio.samples[i].coerceIn(-1f, 1f) * 32767f).roundToInt().toShort()
          }

          if (track == null) {
            sr = audio.sampleRate.coerceIn(8000, 48000)
            val minBuf = AudioTrack.getMinBufferSize(sr, AudioFormat.CHANNEL_OUT_MONO, AudioFormat.ENCODING_PCM_16BIT)
              .coerceAtLeast(4096)
            bufBytes = maxOf(minBuf * 4, 16_384)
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
          }

          var offset = 0
          val chunkSize = 4096
          while (offset < pcm.size && myGen == playGen.get()) {
            val count = minOf(chunkSize, pcm.size - offset)
            val written = track.write(pcm, offset, count, AudioTrack.WRITE_BLOCKING)
            if (written <= 0) break
            offset += written
          }
        }

        if (!startedAudio && myGen == playGen.get()) {
          failed = true
        } else if (myGen == playGen.get()) {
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
      loadedPackId = ""
    }
  }
}
