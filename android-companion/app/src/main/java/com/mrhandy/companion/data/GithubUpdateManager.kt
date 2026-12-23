package com.mrhandy.companion.data

import android.content.Context
import android.content.Intent
import androidx.core.content.FileProvider
import com.mrhandy.companion.BuildConfig
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.security.MessageDigest
import java.util.concurrent.TimeUnit

/**
 * In-App GitHub Releases Updater for Mr. Handy Android Companion:
 * - Queries GitHub Releases API for the newest APK asset
 * - Downloads into cacheDir/updates/ with optional SHA-256 verification
 * - Launches Android's native 1-tap in-place APK installer via FileProvider
 */
class GithubUpdateManager(private val context: Context) {
  private val http = OkHttpClient.Builder()
    .connectTimeout(12, TimeUnit.SECONDS)
    .readTimeout(60, TimeUnit.SECONDS)
    .build()

  suspend fun checkLatestRelease(repo: String): AppUpdateInfo = withContext(Dispatchers.IO) {
    val cleanRepo = repo.trim().removePrefix("https://github.com/").trim('/')
    val current = BuildConfig.VERSION_NAME
    if (!cleanRepo.contains('/')) {
      return@withContext AppUpdateInfo(ok = false, currentVersion = current, error = "Invalid GitHub repo format (expected owner/repo).")
    }

    val req = Request.Builder()
      .url("https://api.github.com/repos/$cleanRepo/releases?per_page=8")
      .header("Accept", "application/vnd.github+json")
      .header("User-Agent", "MrHandy-Android/$current")
      .build()

    try {
      http.newCall(req).execute().use { res ->
        val body = res.body?.string().orEmpty()
        if (!res.isSuccessful) {
          return@withContext AppUpdateInfo(ok = false, currentVersion = current, error = "GitHub HTTP ${res.code}")
        }
        val arr = JSONArray(body.ifBlank { "[]" })
        for (i in 0 until arr.length()) {
          val rel = arr.optJSONObject(i) ?: continue
          if (rel.optBoolean("draft", false)) continue
          val assets = rel.optJSONArray("assets") ?: continue
          var apkUrl = ""
          var shaUrl = ""
          for (j in 0 until assets.length()) {
            val a = assets.optJSONObject(j) ?: continue
            val name = a.optString("name").lowercase()
            val dl = a.optString("browser_download_url")
            if (name.endsWith(".apk") && apkUrl.isBlank()) apkUrl = dl
            if ((name.endsWith(".apk.sha256") || name.contains("sha256")) && shaUrl.isBlank()) shaUrl = dl
          }
          if (apkUrl.isNotBlank()) {
            val tag = rel.optString("tag_name").removePrefix("v").removePrefix("android-v").trim()
            val newer = isNewerVersion(current, tag)
            return@withContext AppUpdateInfo(
              ok = true,
              updateAvailable = newer,
              currentVersion = current,
              latestVersion = tag,
              apkDownloadUrl = apkUrl,
              sha256Url = shaUrl,
              releaseNotes = rel.optString("body", "").take(300)
            )
          }
        }
        AppUpdateInfo(
          ok = true,
          updateAvailable = false,
          currentVersion = current,
          latestVersion = current,
          error = "No Android APK release published on $cleanRepo yet."
        )
      }
    } catch (e: Exception) {
      AppUpdateInfo(ok = false, currentVersion = current, error = e.message ?: "Update check failed")
    }
  }

  suspend fun downloadAndLaunchInstall(
    apkUrl: String,
    sha256Url: String = "",
    onProgress: (Int) -> Unit
  ): Pair<Boolean, String> = withContext(Dispatchers.IO) {
    try {
      val dir = File(context.cacheDir, "updates").apply { mkdirs() }
      val apkFile = File(dir, "mr-handy-update.apk")
      val req = Request.Builder().url(apkUrl).build()
      http.newCall(req).execute().use { res ->
        if (!res.isSuccessful) return@withContext false to "Download failed (HTTP ${res.code})"
        val body = res.body ?: return@withContext false to "Empty APK response"
        val total = body.contentLength().coerceAtLeast(1L)
        val digest = MessageDigest.getInstance("SHA-256")
        var readTotal = 0L
        body.byteStream().use { input ->
          apkFile.outputStream().use { out ->
            val buf = ByteArray(16_384)
            while (true) {
              val n = input.read(buf)
              if (n <= 0) break
              out.write(buf, 0, n)
              digest.update(buf, 0, n)
              readTotal += n
              onProgress(((readTotal * 100) / total).toInt().coerceIn(0, 100))
            }
          }
        }

        if (sha256Url.isNotBlank()) {
          val expectedHex = fetchExpectedSha256(sha256Url)
          if (expectedHex.isBlank()) {
            apkFile.delete()
            return@withContext false to "Could not verify SHA-256 checksum file. Update aborted for safety."
          }
          val actualHex = digest.digest().joinToString("") { "%02x".format(it) }
          if (!actualHex.equals(expectedHex, ignoreCase = true)) {
            apkFile.delete()
            return@withContext false to "SHA-256 verification failed! Download discarded."
          }
        }
      }

      val uri = FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", apkFile)
      val installIntent = Intent(Intent.ACTION_VIEW).apply {
        setDataAndType(uri, "application/vnd.android.package-archive")
        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
      }
      context.startActivity(installIntent)
      true to "Update downloaded — tap Install in Android's prompt."
    } catch (e: Exception) {
      false to (e.message ?: "APK download failed")
    }
  }

  private fun fetchExpectedSha256(url: String): String {
    return try {
      http.newCall(Request.Builder().url(url).build()).execute().use { res ->
        if (!res.isSuccessful) return ""
        val txt = res.body?.string().orEmpty()
        Regex("[0-9a-fA-F]{64}").find(txt)?.value.orEmpty()
      }
    } catch (_: Exception) {
      ""
    }
  }

  private fun isNewerVersion(current: String, latest: String): Boolean {
    if (latest.isBlank() || current == latest) return false
    val curNums = Regex("\\d+").findAll(current).mapNotNull { it.value.toIntOrNull() }.toList()
    val latNums = Regex("\\d+").findAll(latest).mapNotNull { it.value.toIntOrNull() }.toList()
    val maxLen = maxOf(curNums.size, latNums.size)
    for (i in 0 until maxLen) {
      val c = curNums.getOrElse(i) { 0 }
      val l = latNums.getOrElse(i) { 0 }
      if (l > c) return true
      if (l < c) return false
    }
    return latest != current
  }
}
