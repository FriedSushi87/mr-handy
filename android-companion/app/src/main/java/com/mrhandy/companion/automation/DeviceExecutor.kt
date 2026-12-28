package com.mrhandy.companion.automation

import android.Manifest
import android.app.ActivityManager
import android.app.AlarmManager
import android.app.SearchManager
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CameraManager
import android.location.Geocoder
import android.location.LocationManager
import android.media.AudioManager
import android.net.Uri
import android.os.BatteryManager
import android.os.Build
import android.os.Environment
import android.os.StatFs
import android.provider.AlarmClock
import android.provider.CalendarContract
import android.provider.ContactsContract
import android.provider.MediaStore
import android.provider.Settings
import android.view.KeyEvent
import androidx.core.content.ContextCompat
import com.mrhandy.companion.data.DeviceHealthSnapshot
import com.mrhandy.companion.data.InstalledAppItem
import com.mrhandy.companion.data.PermissionHealth
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.net.URLEncoder
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import java.util.concurrent.TimeUnit

/**
 * Non-Root On-Device Executor for Android APIs:
 * - Device health (battery, storage, RAM, brightness, volume)
 * - Native 1-step Android daily intents: Media Play-From-Search (Spotify/YT Music), Media Controls,
 *   Alarms & Default Clock (AlarmManager + AlarmClock), Google Maps Navigation, Calls/SMS/Email/Inline-Reply,
 *   Calendar Events, Flashlight/Torch, Ringer/Volume/Brightness, Clipboard, URL & Camera
 * - Scoped user storage file operations (/sdcard)
 * - Installed app discovery & launching
 * - Delegates UI automation to HandyAccessibilityService & notifications to HandyNotificationService
 */
class DeviceExecutor(private val context: Context) {

  private val appCtx = context.applicationContext
  @Volatile private var torchEnabled = false
  private val netHttp = OkHttpClient.Builder()
    .connectTimeout(10, TimeUnit.SECONDS)
    .readTimeout(18, TimeUnit.SECONDS)
    .build()

  fun getPermissionHealth(): PermissionHealth {
    val overlay = Settings.canDrawOverlays(appCtx)
    val a11y = HandyAccessibilityService.connected.value
    val notifListener = HandyNotificationService.connected.value
    val mic = ContextCompat.checkSelfPermission(appCtx, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED
    val postNotif = if (Build.VERSION.SDK_INT >= 33) {
      ContextCompat.checkSelfPermission(appCtx, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED
    } else true
    val allFiles = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
      Environment.isExternalStorageManager()
    } else {
      ContextCompat.checkSelfPermission(appCtx, Manifest.permission.READ_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED
    }
    val writeSettings = Settings.System.canWrite(appCtx)
    val contacts = ContextCompat.checkSelfPermission(appCtx, Manifest.permission.READ_CONTACTS) == PackageManager.PERMISSION_GRANTED
    val calendar = ContextCompat.checkSelfPermission(appCtx, Manifest.permission.READ_CALENDAR) == PackageManager.PERMISSION_GRANTED
    val location = ContextCompat.checkSelfPermission(appCtx, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED ||
      ContextCompat.checkSelfPermission(appCtx, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
    val sms = ContextCompat.checkSelfPermission(appCtx, Manifest.permission.READ_SMS) == PackageManager.PERMISSION_GRANTED
    return PermissionHealth(
      overlayGranted = overlay,
      accessibilityEnabled = a11y,
      notificationAccessEnabled = notifListener,
      micGranted = mic,
      notificationsPostGranted = postNotif,
      allFilesGranted = allFiles,
      writeSettingsGranted = writeSettings,
      contactsGranted = contacts,
      calendarGranted = calendar,
      locationGranted = location,
      smsGranted = sms
    )
  }

  fun openOverlayPermissionSettings() {
    val intent = Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:${appCtx.packageName}"))
      .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    appCtx.startActivity(intent)
  }

  fun openAccessibilitySettings() {
    appCtx.startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
  }

  fun openNotificationAccessSettings() {
    appCtx.startActivity(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
  }

  fun openWriteSettingsPermission() {
    val intent = Intent(Settings.ACTION_MANAGE_WRITE_SETTINGS, Uri.parse("package:${appCtx.packageName}"))
      .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    appCtx.startActivity(intent)
  }

  fun openAllFilesPermission() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
      val intent = Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION, Uri.parse("package:${appCtx.packageName}"))
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      appCtx.startActivity(intent)
    }
  }

  fun openAppDetailsSettings() {
    val intent = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:${appCtx.packageName}"))
      .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    appCtx.startActivity(intent)
  }

  fun getDeviceHealth(): DeviceHealthSnapshot {
    val bm = appCtx.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
    val level = bm?.getIntExtra(BatteryManager.EXTRA_LEVEL, -1) ?: -1
    val scale = bm?.getIntExtra(BatteryManager.EXTRA_SCALE, 100) ?: 100
    val pct = if (level >= 0 && scale > 0) (level * 100) / scale else 0
    val status = bm?.getIntExtra(BatteryManager.EXTRA_STATUS, -1) ?: -1
    val charging = status == BatteryManager.BATTERY_STATUS_CHARGING || status == BatteryManager.BATTERY_STATUS_FULL

    val stat = StatFs(Environment.getDataDirectory().path)
    val totalGb = (stat.totalBytes.toDouble() / (1024.0 * 1024.0 * 1024.0))
    val freeGb = (stat.availableBytes.toDouble() / (1024.0 * 1024.0 * 1024.0))

    val am = appCtx.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
    val memInfo = ActivityManager.MemoryInfo()
    am.getMemoryInfo(memInfo)
    val availRamGb = memInfo.availMem.toDouble() / (1024.0 * 1024.0 * 1024.0)
    val totalRamGb = memInfo.totalMem.toDouble() / (1024.0 * 1024.0 * 1024.0)

    val brightness = try {
      Settings.System.getInt(appCtx.contentResolver, Settings.System.SCREEN_BRIGHTNESS)
    } catch (_: Exception) {
      128
    }

    val audio = appCtx.getSystemService(Context.AUDIO_SERVICE) as AudioManager
    val vol = audio.getStreamVolume(AudioManager.STREAM_MUSIC)
    val maxVol = audio.getStreamMaxVolume(AudioManager.STREAM_MUSIC).coerceAtLeast(1)

    return DeviceHealthSnapshot(
      model = "${Build.MANUFACTURER} ${Build.MODEL}".trim(),
      androidVersion = "Android ${Build.VERSION.RELEASE} (API ${Build.VERSION.SDK_INT})",
      batteryPercent = pct,
      isCharging = charging,
      freeStorageGb = freeGb,
      totalStorageGb = totalGb,
      availRamGb = availRamGb,
      totalRamGb = totalRamGb,
      brightness = brightness,
      mediaVolume = vol,
      mediaMaxVolume = maxVol
    )
  }

  fun listLaunchableApps(filter: String = "", includeSystem: Boolean = false): List<InstalledAppItem> {
    val pm = appCtx.packageManager
    val intent = Intent(Intent.ACTION_MAIN, null).addCategory(Intent.CATEGORY_LAUNCHER)
    val resolved = pm.queryIntentActivities(intent, 0)
    val fLow = filter.trim().lowercase()
    return resolved
      .mapNotNull { ri ->
        val ai = ri.activityInfo?.applicationInfo ?: return@mapNotNull null
        val isSys = (ai.flags and ApplicationInfo.FLAG_SYSTEM) != 0
        if (!includeSystem && isSys && ai.packageName !in setOf(
            "com.android.settings", "com.android.chrome", "com.google.android.youtube",
            "com.google.android.gm", "com.google.android.apps.maps", "com.google.android.deskclock",
            "com.google.android.calendar", "com.google.android.apps.messaging"
          )
        ) return@mapNotNull null
        val label = ri.loadLabel(pm).toString().trim().ifBlank { ai.packageName }
        if (fLow.isNotEmpty() && !label.lowercase().contains(fLow) && !ai.packageName.lowercase().contains(fLow)) {
          return@mapNotNull null
        }
        InstalledAppItem(packageName = ai.packageName, label = label, isSystem = isSys)
      }
      .distinctBy { it.packageName }
      .sortedBy { it.label.lowercase() }
  }

  fun launchApp(nameOrPackage: String): Pair<Boolean, String> {
    val q = nameOrPackage.trim()
    if (q.isEmpty()) return false to "App name is empty."
    val pm = appCtx.packageManager

    // Try exact package first
    pm.getLaunchIntentForPackage(q)?.let { intent ->
      intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      appCtx.startActivity(intent)
      return true to "Opened $q"
    }

    // Fuzzy match against launchable apps
    val apps = listLaunchableApps(includeSystem = true)
    val qLow = q.lowercase()
    val match = apps.firstOrNull { it.label.lowercase() == qLow }
      ?: apps.firstOrNull { it.label.lowercase().startsWith(qLow) }
      ?: apps.firstOrNull { it.label.lowercase().contains(qLow) || it.packageName.lowercase().contains(qLow) }
      ?: return false to "Could not find an installed app matching \"$q\"."

    val launch = pm.getLaunchIntentForPackage(match.packageName)
      ?: return false to "App ${match.label} cannot be launched directly."
    launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    appCtx.startActivity(launch)
    return true to "Opened ${match.label}"
  }

  // ==================== NATIVE 1-STEP ANDROID DAILY COMMANDS ====================

  private fun resolveSpotifyUri(query: String): String {
    val cleanQ = query.trim()
    if (Regex("^(?:my\\s+)?liked\\s+songs?$", RegexOption.IGNORE_CASE).matches(cleanQ)) {
      return "spotify:collection:tracks"
    }
    val fastHttp = netHttp.newBuilder()
      .connectTimeout(1800, TimeUnit.MILLISECONDS)
      .readTimeout(2000, TimeUnit.MILLISECONDS)
      .build()

    fun lookupWikidata(term: String): String {
      return try {
        val enc = URLEncoder.encode(term, "UTF-8")
        val sReq = Request.Builder()
          .url("https://www.wikidata.org/w/api.php?action=wbsearchentities&search=$enc&language=en&limit=8&format=json")
          .header("User-Agent", "MrHandyAndroid/0.9")
          .build()
        val ids = fastHttp.newCall(sReq).execute().use { res ->
          if (!res.isSuccessful) return ""
          val arr = JSONObject(res.body?.string().orEmpty()).optJSONArray("search") ?: return ""
          (0 until arr.length()).mapNotNull { arr.optJSONObject(it)?.optString("id")?.takeIf { id -> id.isNotBlank() } }
        }
        if (ids.isEmpty()) return ""
        val eReq = Request.Builder()
          .url("https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${ids.joinToString("|")}&props=claims&format=json")
          .header("User-Agent", "MrHandyAndroid/0.9")
          .build()
        fastHttp.newCall(eReq).execute().use { res ->
          if (!res.isSuccessful) return ""
          parseSpotifyUriFromWikidataJson(res.body?.string().orEmpty(), ids)
        }
      } catch (_: Exception) {
        ""
      }
    }

    var uri = lookupWikidata(cleanQ)
    if (uri.isBlank()) uri = lookupWikidata("$cleanQ musician")
    if (uri.isBlank()) uri = lookupWikidata("$cleanQ band")
    if (uri.isBlank()) {
      // Normalize via iTunes Search API (~150ms) and retry Wikidata with music qualifier
      try {
        val enc = URLEncoder.encode(cleanQ, "UTF-8")
        val iReq = Request.Builder()
          .url("https://itunes.apple.com/search?term=$enc&limit=2&media=music")
          .header("User-Agent", "MrHandyAndroid/0.9")
          .build()
        val artistName = fastHttp.newCall(iReq).execute().use { res ->
          if (!res.isSuccessful) ""
          else JSONObject(res.body?.string().orEmpty()).optJSONArray("results")?.optJSONObject(0)?.optString("artistName").orEmpty()
        }
        if (artistName.isNotBlank()) {
          if (!artistName.equals(cleanQ, ignoreCase = true)) {
            uri = lookupWikidata(artistName)
          }
          if (uri.isBlank()) uri = lookupWikidata("$artistName singer")
        }
      } catch (_: Exception) {}
    }
    return uri.ifBlank { buildFallbackSpotifyUri(cleanQ) }
  }

  fun playMedia(
    query: String,
    preferredApp: String = "",
    onTrace: (status: String, detail: String) -> Unit = { _, _ -> }
  ): Pair<Boolean, String> {
    val cleanQuery = query.trim()
    if (cleanQuery.isEmpty()) return false to "Specify an artist, song, or playlist to play."

    val pm = appCtx.packageManager
    val targetPkg = when {
      preferredApp.contains("spotify", true) -> "com.spotify.music"
      preferredApp.contains("youtube_music", true) || preferredApp.contains("yt music", true) -> "com.google.android.apps.youtube.music"
      preferredApp.contains("youtube", true) -> "com.google.android.youtube"
      preferredApp.contains("apple", true) -> "com.apple.android.music"
      preferredApp.contains("amazon", true) -> "com.amazon.mp3"
      pm.getLaunchIntentForPackage("com.spotify.music") != null -> "com.spotify.music"
      pm.getLaunchIntentForPackage("com.google.android.apps.youtube.music") != null -> "com.google.android.apps.youtube.music"
      else -> ""
    }

    // 1. Spotify: Warm-launch Spotify's normal launcher activity first (prevents cold-start deep-link crashes
    // on newer Spotify Android builds), then navigate via official https://open.spotify.com/... App Link
    // with EXTRA_REFERRER and NO FLAG_ACTIVITY_CLEAR_TOP!
    if (targetPkg == "com.spotify.music") {
      Thread {
        val trace = StringBuilder()
        try {
          val spotifyUri = resolveSpotifyUri(cleanQuery)
          val openUrl = toSpotifyWebUrl(spotifyUri, cleanQuery)
          trace.append("query=").append(cleanQuery)
            .append("\nresolvedUri=").append(spotifyUri)
            .append("\nopenUrl=").append(openUrl)

          val fgPkg = HandyAccessibilityService.instance?.rootInActiveWindow?.packageName?.toString().orEmpty()
          val alreadyInSpotify = fgPkg.equals("com.spotify.music", ignoreCase = true)
          trace.append("\nalreadyForeground=").append(alreadyInSpotify)

          if (!alreadyInSpotify) {
            val launch = pm.getLaunchIntentForPackage("com.spotify.music")
            if (launch != null) {
              launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
              appCtx.startActivity(launch)
              trace.append("\nwarmLaunch=started")
              Thread.sleep(1300)
            } else {
              trace.append("\nwarmLaunch=null")
            }
          }

          val appLinkIntent = Intent(Intent.ACTION_VIEW, Uri.parse(openUrl)).apply {
            setPackage("com.spotify.music")
            putExtra(Intent.EXTRA_REFERRER, Uri.parse("android-app://${appCtx.packageName}"))
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
          }
          var navMode = "open.spotify.com"
          try {
            if (appLinkIntent.resolveActivity(pm) != null) {
              appCtx.startActivity(appLinkIntent)
            } else {
              navMode = "spotify-scheme"
              val schemeIntent = Intent(Intent.ACTION_VIEW, Uri.parse(spotifyUri)).apply {
                setPackage("com.spotify.music")
                putExtra(Intent.EXTRA_REFERRER, Uri.parse("android-app://${appCtx.packageName}"))
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
              }
              appCtx.startActivity(schemeIntent)
            }
          } catch (e: Exception) {
            navMode = "fallback-exception:${e.message}"
          }
          trace.append("\nnavMode=").append(navMode)

          Thread.sleep(1600)
          val a11ySvc = HandyAccessibilityService.instance
          val afterPkg = a11ySvc?.rootInActiveWindow?.packageName?.toString().orEmpty()
          val tapped = a11ySvc?.tapSpotifyPlayIfVisible(cleanQuery, trace) ?: false
          trace.append("\na11yConnected=").append(a11ySvc != null)
            .append("\nforegroundAfter=").append(afterPkg.ifBlank { "(unknown)" })
            .append("\ntappedPlay=").append(tapped)
          onTrace(if (tapped) "ok" else "running", trace.toString())
        } catch (e: Exception) {
          trace.append("\nerror=").append(e.message ?: e.javaClass.simpleName)
          onTrace("error", trace.toString())
        }
      }.start()
      return true to "Playing \"$cleanQuery\" on Spotify."
    }

    // 2. Non-Spotify players (YouTube Music, Apple Music, Amazon Music): official MEDIA_PLAY_FROM_SEARCH
    try {
      val intent = Intent(MediaStore.INTENT_ACTION_MEDIA_PLAY_FROM_SEARCH).apply {
        putExtra(SearchManager.QUERY, cleanQuery)
        if (targetPkg.isNotBlank()) setPackage(targetPkg)
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      }
      if (intent.resolveActivity(pm) != null) {
        appCtx.startActivity(intent)
        val appLabel = when (targetPkg) {
          "com.google.android.apps.youtube.music" -> "YouTube Music"
          "com.google.android.youtube" -> "YouTube"
          "com.apple.android.music" -> "Apple Music"
          else -> "your music player"
        }
        Thread {
          try {
            Thread.sleep(1350)
            HandyAccessibilityService.instance?.tapSpotifyPlayIfVisible(cleanQuery)
          } catch (_: Exception) {}
        }.start()
        return true to "Playing \"$cleanQuery\" on $appLabel."
      }
    } catch (_: Exception) {
      // fall through
    }

    return try {
      val generic = Intent(MediaStore.INTENT_ACTION_MEDIA_PLAY_FROM_SEARCH).apply {
        putExtra(SearchManager.QUERY, cleanQuery)
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      }
      appCtx.startActivity(generic)
      true to "Requested playback for \"$cleanQuery\"."
    } catch (e: Exception) {
      false to "Could not start media playback: ${e.message}"
    }
  }

  fun controlMediaPlayback(action: String): Pair<Boolean, String> {
    val audio = appCtx.getSystemService(Context.AUDIO_SERVICE) as AudioManager
    val keyCode = when (action.lowercase()) {
      "play" -> KeyEvent.KEYCODE_MEDIA_PLAY
      "pause" -> KeyEvent.KEYCODE_MEDIA_PAUSE
      "play_pause", "toggle" -> KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE
      "next", "skip" -> KeyEvent.KEYCODE_MEDIA_NEXT
      "previous", "prev", "back" -> KeyEvent.KEYCODE_MEDIA_PREVIOUS
      "stop" -> KeyEvent.KEYCODE_MEDIA_STOP
      else -> KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE
    }
    audio.dispatchMediaKeyEvent(KeyEvent(KeyEvent.ACTION_DOWN, keyCode))
    audio.dispatchMediaKeyEvent(KeyEvent(KeyEvent.ACTION_UP, keyCode))
    return true to "Media command sent: $action."
  }

  fun getNextAlarmSummary(): Pair<Boolean, String> {
    val am = appCtx.getSystemService(Context.ALARM_SERVICE) as AlarmManager
    val info = am.nextAlarmClock
      ?: return true to "No upcoming alarms are currently scheduled on this phone."
    val fmt = SimpleDateFormat("EEE, MMM d 'at' h:mm a", Locale.getDefault())
    val whenStr = fmt.format(Date(info.triggerTime))
    val pkg = info.showIntent?.creatorPackage.orEmpty()
    val pkgNote = if (pkg.isNotBlank()) " (set by $pkg)" else ""
    return true to "Your next alarm is set for $whenStr$pkgNote."
  }

  fun showDefaultAlarms(): Pair<Boolean, String> {
    return try {
      // First check nextAlarmClock's showIntent (opens the exact clock app that owns the user's alarms!)
      val am = appCtx.getSystemService(Context.ALARM_SERVICE) as AlarmManager
      val nextShow = am.nextAlarmClock?.showIntent
      if (nextShow != null) {
        nextShow.send()
        return true to "Opened your clock app's alarms."
      }
      val intent = Intent(AlarmClock.ACTION_SHOW_ALARMS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      appCtx.startActivity(intent)
      true to "Opened your default Clock app alarms."
    } catch (e: Exception) {
      false to "Could not open default Clock alarms: ${e.message}"
    }
  }

  fun setAlarm(hour: Int, minute: Int, label: String = "", skipUi: Boolean = true): Pair<Boolean, String> {
    return try {
      val intent = Intent(AlarmClock.ACTION_SET_ALARM).apply {
        putExtra(AlarmClock.EXTRA_HOUR, hour.coerceIn(0, 23))
        putExtra(AlarmClock.EXTRA_MINUTES, minute.coerceIn(0, 59))
        if (label.isNotBlank()) putExtra(AlarmClock.EXTRA_MESSAGE, label.take(60))
        putExtra(AlarmClock.EXTRA_SKIP_UI, skipUi)
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      }
      appCtx.startActivity(intent)
      true to String.format(Locale.US, "Set alarm for %02d:%02d%s.", hour, minute, if (label.isNotBlank()) " ($label)" else "")
    } catch (e: Exception) {
      false to "Could not set alarm: ${e.message}"
    }
  }

  fun dismissAlarm(hour: Int? = null, minute: Int? = null, label: String = "", mode: String = ""): Pair<Boolean, String> {
    return try {
      val intent = Intent(AlarmClock.ACTION_DISMISS_ALARM).apply {
        val searchMode = when {
          mode.equals("all", ignoreCase = true) -> AlarmClock.ALARM_SEARCH_MODE_ALL
          hour != null -> {
            putExtra(AlarmClock.EXTRA_HOUR, hour.coerceIn(0, 23))
            putExtra(AlarmClock.EXTRA_MINUTES, (minute ?: 0).coerceIn(0, 59))
            AlarmClock.ALARM_SEARCH_MODE_TIME
          }
          label.isNotBlank() -> {
            putExtra(AlarmClock.EXTRA_MESSAGE, label.take(60))
            AlarmClock.ALARM_SEARCH_MODE_LABEL
          }
          else -> AlarmClock.ALARM_SEARCH_MODE_NEXT
        }
        putExtra(AlarmClock.EXTRA_ALARM_SEARCH_MODE, searchMode)
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      }
      if (intent.resolveActivity(appCtx.packageManager) == null) {
        return showDefaultAlarms()
      }
      appCtx.startActivity(intent)
      val desc = when {
        mode.equals("all", true) -> "all alarms"
        hour != null -> String.format(Locale.US, "your %02d:%02d alarm", hour, minute ?: 0)
        label.isNotBlank() -> "your \"$label\" alarm"
        else -> "your next alarm"
      }
      true to "Dismissed $desc."
    } catch (e: Exception) {
      false to "Could not dismiss alarm via Clock API: ${e.message}"
    }
  }

  fun dismissTimer(): Pair<Boolean, String> {
    return try {
      val intent = Intent(AlarmClock.ACTION_DISMISS_TIMER).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      if (intent.resolveActivity(appCtx.packageManager) == null) {
        return showDefaultAlarms()
      }
      appCtx.startActivity(intent)
      true to "Dismissed active timer."
    } catch (e: Exception) {
      false to "Could not dismiss timer: ${e.message}"
    }
  }

  fun deleteAlarmFast(timeHint: String = ""): Pair<Boolean, String> {
    val svc = HandyAccessibilityService.instance
      ?: return false to "Enable Accessibility Service in Device Control to delete alarms automatically (or use dismiss_alarm to turn it off)."
    val (opened, openMsg) = showDefaultAlarms()
    if (!opened) return false to openMsg
    return svc.deleteAlarmLocallyInClockUi(timeHint)
  }

  fun setCountdownTimer(seconds: Int, label: String = "", skipUi: Boolean = true): Pair<Boolean, String> {
    val sec = seconds.coerceAtLeast(1)
    return try {
      val intent = Intent(AlarmClock.ACTION_SET_TIMER).apply {
        putExtra(AlarmClock.EXTRA_LENGTH, sec)
        if (label.isNotBlank()) putExtra(AlarmClock.EXTRA_MESSAGE, label.take(60))
        putExtra(AlarmClock.EXTRA_SKIP_UI, skipUi)
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      }
      appCtx.startActivity(intent)
      val mins = sec / 60
      val rem = sec % 60
      val nice = when {
        mins > 0 && rem > 0 -> "${mins}m ${rem}s"
        mins > 0 -> "$mins minute${if (mins == 1) "" else "s"}"
        else -> "$sec seconds"
      }
      true to "Started a $nice timer${if (label.isNotBlank()) " ($label)" else ""}."
    } catch (e: Exception) {
      false to "Could not start timer: ${e.message}"
    }
  }

  fun navigateMaps(destination: String, mode: String = "drive"): Pair<Boolean, String> {
    val dest = destination.trim()
    if (dest.isEmpty()) return false to "Destination is empty."
    val modeCode = when (mode.lowercase()) {
      "walk", "walking" -> "w"
      "bike", "bicycle" -> "b"
      "transit" -> "r"
      else -> "d"
    }
    return try {
      val geoIntent = Intent(Intent.ACTION_VIEW, Uri.parse("geo:0,0?q=${Uri.encode(dest)}")).apply {
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      }
      if (mode.lowercase() == "search") {
        appCtx.startActivity(geoIntent)
      } else {
        val navIntent = Intent(Intent.ACTION_VIEW, Uri.parse("google.navigation:q=${Uri.encode(dest)}&mode=$modeCode")).apply {
          setPackage("com.google.android.apps.maps")
          addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        if (navIntent.resolveActivity(appCtx.packageManager) != null) {
          appCtx.startActivity(navIntent)
        } else {
          appCtx.startActivity(geoIntent)
        }
      }
      true to "Launched navigation to \"$dest\"."
    } catch (e: Exception) {
      false to "Could not launch Maps: ${e.message}"
    }
  }

  fun dialNumber(phoneNumber: String): Pair<Boolean, String> {
    val clean = phoneNumber.trim()
    if (clean.isEmpty()) return false to "No phone number provided."
    return try {
      val intent = Intent(Intent.ACTION_DIAL, Uri.parse("tel:${Uri.encode(clean)}")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      appCtx.startActivity(intent)
      true to "Opened dialer for $clean."
    } catch (e: Exception) {
      false to "Could not open dialer: ${e.message}"
    }
  }

  fun composeSms(to: String, body: String): Pair<Boolean, String> {
    return try {
      val intent = Intent(Intent.ACTION_SENDTO, Uri.parse("smsto:${Uri.encode(to.trim())}")).apply {
        putExtra("sms_body", body)
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      }
      appCtx.startActivity(intent)
      true to "Opened SMS draft to ${to.ifBlank { "recipient" }}."
    } catch (e: Exception) {
      false to "Could not open SMS app: ${e.message}"
    }
  }

  fun composeEmail(to: String, subject: String, body: String): Pair<Boolean, String> {
    return try {
      val intent = Intent(Intent.ACTION_SENDTO, Uri.parse("mailto:${Uri.encode(to.trim())}")).apply {
        if (subject.isNotBlank()) putExtra(Intent.EXTRA_SUBJECT, subject)
        if (body.isNotBlank()) putExtra(Intent.EXTRA_TEXT, body)
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      }
      appCtx.startActivity(intent)
      true to "Opened email draft to ${to.ifBlank { "recipient" }}."
    } catch (e: Exception) {
      false to "Could not open email app: ${e.message}"
    }
  }

  fun createCalendarEvent(title: String, startMs: Long, durationMin: Int, location: String, notes: String): Pair<Boolean, String> {
    val cleanTitle = title.ifBlank { "Mr. Handy Event" }
    val start = if (startMs > 0) startMs else System.currentTimeMillis() + 3600_000L
    val end = start + durationMin.coerceAtLeast(15) * 60_000L

    // Fast Tier-1 silent Calendar insert when WRITE_CALENDAR is granted (<100ms, zero UI pop-up!)
    if (ContextCompat.checkSelfPermission(appCtx, Manifest.permission.WRITE_CALENDAR) == PackageManager.PERMISSION_GRANTED &&
      ContextCompat.checkSelfPermission(appCtx, Manifest.permission.READ_CALENDAR) == PackageManager.PERMISSION_GRANTED
    ) {
      try {
        var calId = -1L
        appCtx.contentResolver.query(
          CalendarContract.Calendars.CONTENT_URI,
          arrayOf(CalendarContract.Calendars._ID, CalendarContract.Calendars.IS_PRIMARY),
          "${CalendarContract.Calendars.VISIBLE} = 1",
          null,
          "${CalendarContract.Calendars.IS_PRIMARY} DESC"
        )?.use { c ->
          if (c.moveToFirst()) calId = c.getLong(0)
        }
        if (calId > 0) {
          val values = android.content.ContentValues().apply {
            put(CalendarContract.Events.CALENDAR_ID, calId)
            put(CalendarContract.Events.TITLE, cleanTitle)
            put(CalendarContract.Events.DTSTART, start)
            put(CalendarContract.Events.DTEND, end)
            put(CalendarContract.Events.EVENT_TIMEZONE, TimeZone.getDefault().id)
            if (location.isNotBlank()) put(CalendarContract.Events.EVENT_LOCATION, location)
            if (notes.isNotBlank()) put(CalendarContract.Events.DESCRIPTION, notes)
          }
          val inserted = appCtx.contentResolver.insert(CalendarContract.Events.CONTENT_URI, values)
          if (inserted != null) {
            return true to "Added \"$cleanTitle\" directly to your Calendar."
          }
        }
      } catch (_: Exception) {
        // fallback to ACTION_INSERT UI
      }
    }

    return try {
      val intent = Intent(Intent.ACTION_INSERT).apply {
        data = CalendarContract.Events.CONTENT_URI
        putExtra(CalendarContract.Events.TITLE, cleanTitle)
        putExtra(CalendarContract.EXTRA_EVENT_BEGIN_TIME, start)
        putExtra(CalendarContract.EXTRA_EVENT_END_TIME, end)
        if (location.isNotBlank()) putExtra(CalendarContract.Events.EVENT_LOCATION, location)
        if (notes.isNotBlank()) putExtra(CalendarContract.Events.DESCRIPTION, notes)
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      }
      appCtx.startActivity(intent)
      true to "Opened calendar event draft: \"$cleanTitle\"."
    } catch (e: Exception) {
      false to "Could not open Calendar: ${e.message}"
    }
  }

  fun deleteCalendarEventByTitle(titleQuery: String): Pair<Boolean, String> {
    if (ContextCompat.checkSelfPermission(appCtx, Manifest.permission.WRITE_CALENDAR) != PackageManager.PERMISSION_GRANTED) {
      return false to "Grant Calendar permission in Device tab -> Permission Health to delete events silently."
    }
    val q = titleQuery.trim()
    if (q.isEmpty()) return false to "Specify the event title to delete."
    return try {
      val now = System.currentTimeMillis() - 86_400_000L
      val deleted = appCtx.contentResolver.delete(
        CalendarContract.Events.CONTENT_URI,
        "${CalendarContract.Events.TITLE} LIKE ? AND ${CalendarContract.Events.DTSTART} >= ?",
        arrayOf("%$q%", now.toString())
      )
      if (deleted > 0) true to "Deleted $deleted calendar event(s) matching \"$q\"."
      else false to "No upcoming calendar event matched \"$q\"."
    } catch (e: Exception) {
      false to "Could not delete calendar event: ${e.message}"
    }
  }

  fun setFlashlight(mode: String): Pair<Boolean, String> {
    return try {
      val cm = appCtx.getSystemService(Context.CAMERA_SERVICE) as CameraManager
      val camId = cm.cameraIdList.firstOrNull { id ->
        cm.getCameraCharacteristics(id).get(CameraCharacteristics.FLASH_INFO_AVAILABLE) == true
      } ?: return false to "No flashlight hardware found on this device."
      val target = when (mode.lowercase()) {
        "on", "true", "enable" -> true
        "off", "false", "disable" -> false
        else -> !torchEnabled
      }
      cm.setTorchMode(camId, target)
      torchEnabled = target
      true to if (target) "Flashlight turned ON." else "Flashlight turned OFF."
    } catch (e: Exception) {
      false to "Could not control flashlight: ${e.message}"
    }
  }

  fun setRingerMode(mode: String): Pair<Boolean, String> {
    return try {
      val audio = appCtx.getSystemService(Context.AUDIO_SERVICE) as AudioManager
      val target = when (mode.lowercase()) {
        "silent", "mute" -> AudioManager.RINGER_MODE_SILENT
        "vibrate" -> AudioManager.RINGER_MODE_VIBRATE
        else -> AudioManager.RINGER_MODE_NORMAL
      }
      audio.ringerMode = target
      true to "Ringer mode set to ${mode.lowercase()}."
    } catch (e: Exception) {
      false to "Could not change ringer mode (Do Not Disturb access may be required): ${e.message}"
    }
  }

  fun openUrl(rawUrl: String): Pair<Boolean, String> {
    val u = rawUrl.trim().let { if (it.startsWith("http://") || it.startsWith("https://")) it else "https://$it" }
    return try {
      appCtx.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(u)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
      true to "Opened $u"
    } catch (e: Exception) {
      false to "Could not open URL: ${e.message}"
    }
  }

  fun openCamera(): Pair<Boolean, String> {
    return try {
      appCtx.startActivity(Intent(MediaStore.INTENT_ACTION_STILL_IMAGE_CAMERA).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
      true to "Opened Camera."
    } catch (e: Exception) {
      false to "Could not open Camera: ${e.message}"
    }
  }

  fun getClipboardText(): Pair<Boolean, String> {
    return try {
      val cm = appCtx.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
      val txt = cm.primaryClip?.getItemAt(0)?.coerceToText(appCtx)?.toString().orEmpty()
      true to if (txt.isBlank()) "(Clipboard is empty or restricted in background)" else txt.take(2000)
    } catch (e: Exception) {
      false to "Clipboard read failed: ${e.message}"
    }
  }

  fun setClipboardText(text: String): Pair<Boolean, String> {
    return try {
      val cm = appCtx.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
      cm.setPrimaryClip(ClipData.newPlainText("Mr. Handy", text))
      true to "Copied text to clipboard."
    } catch (e: Exception) {
      false to "Clipboard write failed: ${e.message}"
    }
  }

  // ==================== LIVE INFO, CONTACTS, CALENDAR, LOCATION & SMS ====================

  fun getDateTimeInfo(): JSONObject {
    val now = Date()
    val tz = TimeZone.getDefault()
    return JSONObject()
      .put("ok", true)
      .put("localDateTime", SimpleDateFormat("EEEE, MMMM d, yyyy 'at' h:mm a", Locale.getDefault()).format(now))
      .put("isoDate", SimpleDateFormat("yyyy-MM-dd", Locale.US).format(now))
      .put("time24h", SimpleDateFormat("HH:mm", Locale.US).format(now))
      .put("timezone", tz.id)
      .put("epochMillis", now.time)
  }

  fun searchContacts(query: String): JSONObject {
    if (ContextCompat.checkSelfPermission(appCtx, Manifest.permission.READ_CONTACTS) != PackageManager.PERMISSION_GRANTED) {
      return JSONObject().put("ok", false).put("error", "Grant Contacts permission in Device tab -> Permission Health first.")
    }
    val q = query.trim()
    if (q.isEmpty()) return JSONObject().put("ok", false).put("error", "Specify a contact name to search.")
    val results = JSONArray()
    val seen = HashSet<String>()
    try {
      val proj = arrayOf(
        ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME,
        ContactsContract.CommonDataKinds.Phone.NUMBER
      )
      appCtx.contentResolver.query(
        ContactsContract.CommonDataKinds.Phone.CONTENT_URI,
        proj,
        "${ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME} LIKE ?",
        arrayOf("%$q%"),
        "${ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME} ASC"
      )?.use { c ->
        while (c.moveToNext() && results.length() < 12) {
          val name = c.getString(0).orEmpty().trim()
          val num = c.getString(1).orEmpty().trim()
          val key = "$name|$num"
          if (name.isNotEmpty() && num.isNotEmpty() && seen.add(key)) {
            results.put(JSONObject().put("name", name).put("phone", num))
          }
        }
      }
      // Also search emails if fewer than 10 matches
      appCtx.contentResolver.query(
        ContactsContract.CommonDataKinds.Email.CONTENT_URI,
        arrayOf(ContactsContract.CommonDataKinds.Email.DISPLAY_NAME, ContactsContract.CommonDataKinds.Email.ADDRESS),
        "${ContactsContract.CommonDataKinds.Email.DISPLAY_NAME} LIKE ?",
        arrayOf("%$q%"),
        null
      )?.use { c ->
        while (c.moveToNext() && results.length() < 16) {
          val name = c.getString(0).orEmpty().trim()
          val email = c.getString(1).orEmpty().trim()
          val key = "$name|$email"
          if (name.isNotEmpty() && email.isNotEmpty() && seen.add(key)) {
            results.put(JSONObject().put("name", name).put("email", email))
          }
        }
      }
      return JSONObject().put("ok", true).put("count", results.length()).put("contacts", results)
    } catch (e: Exception) {
      return JSONObject().put("ok", false).put("error", e.message ?: "Contacts lookup failed")
    }
  }

  fun readCalendarEvents(daysAhead: Int = 7): JSONObject {
    if (ContextCompat.checkSelfPermission(appCtx, Manifest.permission.READ_CALENDAR) != PackageManager.PERMISSION_GRANTED) {
      return JSONObject().put("ok", false).put("error", "Grant Calendar permission in Device tab -> Permission Health first.")
    }
    val days = daysAhead.coerceIn(1, 31)
    val startMs = System.currentTimeMillis() - 3600_000L
    val endMs = System.currentTimeMillis() + days.toLong() * 86_400_000L
    val fmt = SimpleDateFormat("EEE, MMM d h:mm a", Locale.getDefault())
    val arr = JSONArray()
    try {
      val builder = CalendarContract.Instances.CONTENT_URI.buildUpon()
      android.content.ContentUris.appendId(builder, startMs)
      android.content.ContentUris.appendId(builder, endMs)
      val proj = arrayOf(
        CalendarContract.Instances.TITLE,
        CalendarContract.Instances.BEGIN,
        CalendarContract.Instances.END,
        CalendarContract.Instances.EVENT_LOCATION
      )
      appCtx.contentResolver.query(
        builder.build(),
        proj,
        null,
        null,
        "${CalendarContract.Instances.BEGIN} ASC"
      )?.use { c ->
        while (c.moveToNext() && arr.length() < 25) {
          val title = c.getString(0).orEmpty().ifBlank { "(Untitled)" }
          val begin = c.getLong(1)
          val end = c.getLong(2)
          val loc = c.getString(3).orEmpty()
          arr.put(
            JSONObject()
              .put("title", title)
              .put("start", fmt.format(Date(begin)))
              .put("end", fmt.format(Date(end)))
              .put("location", loc)
          )
        }
      }
      return JSONObject().put("ok", true).put("daysAhead", days).put("count", arr.length()).put("events", arr)
    } catch (e: Exception) {
      return JSONObject().put("ok", false).put("error", e.message ?: "Calendar read failed")
    }
  }

  @Suppress("DEPRECATION")
  fun getCurrentLocation(): JSONObject {
    val hasFine = ContextCompat.checkSelfPermission(appCtx, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
    val hasCoarse = ContextCompat.checkSelfPermission(appCtx, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED
    if (!hasFine && !hasCoarse) {
      return JSONObject().put("ok", false).put("error", "Grant Location permission in Device tab -> Permission Health first.")
    }
    return try {
      val lm = appCtx.getSystemService(Context.LOCATION_SERVICE) as LocationManager
      val providers = listOf(LocationManager.FUSED_PROVIDER, LocationManager.GPS_PROVIDER, LocationManager.NETWORK_PROVIDER)
      var best: android.location.Location? = null
      for (p in providers) {
        val loc = try { lm.getLastKnownLocation(p) } catch (_: Exception) { null }
        if (loc != null && (best == null || loc.time > best.time)) best = loc
      }
      if (best == null) {
        return JSONObject().put("ok", false).put("error", "No recent GPS fix cached yet. Open Maps briefly or enable Location.")
      }
      var city = ""
      var region = ""
      try {
        val addrs = Geocoder(appCtx, Locale.getDefault()).getFromLocation(best.latitude, best.longitude, 1)
        val a = addrs?.firstOrNull()
        city = a?.locality ?: a?.subAdminArea ?: ""
        region = listOfNotNull(a?.adminArea, a?.countryCode).joinToString(", ")
      } catch (_: Exception) {}
      JSONObject()
        .put("ok", true)
        .put("latitude", best.latitude)
        .put("longitude", best.longitude)
        .put("city", city)
        .put("region", region)
        .put("label", listOf(city, region).filter { it.isNotBlank() }.joinToString(", ").ifBlank { "${best.latitude}, ${best.longitude}" })
    } catch (e: Exception) {
      JSONObject().put("ok", false).put("error", e.message ?: "Location lookup failed")
    }
  }

  fun readRecentSms(query: String = "", limit: Int = 10): JSONObject {
    if (ContextCompat.checkSelfPermission(appCtx, Manifest.permission.READ_SMS) != PackageManager.PERMISSION_GRANTED) {
      return JSONObject().put("ok", false).put("error", "Grant SMS permission in Device tab -> Permission Health first.")
    }
    val qLow = query.trim().lowercase()
    val max = limit.coerceIn(1, 20)
    val fmt = SimpleDateFormat("MMM d h:mm a", Locale.getDefault())
    val arr = JSONArray()
    try {
      appCtx.contentResolver.query(
        Uri.parse("content://sms/inbox"),
        arrayOf("address", "body", "date"),
        null,
        null,
        "date DESC"
      )?.use { c ->
        while (c.moveToNext() && arr.length() < max) {
          val from = c.getString(0).orEmpty()
          val body = c.getString(1).orEmpty()
          val ts = c.getLong(2)
          if (qLow.isNotEmpty() && !from.lowercase().contains(qLow) && !body.lowercase().contains(qLow)) continue
          arr.put(
            JSONObject()
              .put("from", from)
              .put("body", body.take(260))
              .put("time", fmt.format(Date(ts)))
          )
        }
      }
      return JSONObject().put("ok", true).put("count", arr.length()).put("messages", arr)
    } catch (e: Exception) {
      return JSONObject().put("ok", false).put("error", e.message ?: "SMS read failed")
    }
  }

  fun fetchWeatherOpenMeteo(locationQuery: String, imperial: Boolean = true): JSONObject {
    val q = locationQuery.trim()
    if (q.isEmpty()) return JSONObject().put("ok", false).put("error", "Provide a city name or set your Location in Profile.")
    return try {
      val geoUrl = "https://geocoding-api.open-meteo.com/v1/search?name=${URLEncoder.encode(q, "UTF-8")}&count=1&language=en&format=json"
      val geoJson = netHttp.newCall(Request.Builder().url(geoUrl).get().build()).execute().use { res ->
        JSONObject(res.body?.string().orEmpty().ifBlank { "{}" })
      }
      val first = geoJson.optJSONArray("results")?.optJSONObject(0)
        ?: return JSONObject().put("ok", false).put("error", "Could not locate \"$q\".")
      val lat = first.getDouble("latitude")
      val lon = first.getDouble("longitude")
      val place = listOf(first.optString("name"), first.optString("admin1"), first.optString("country_code"))
        .filter { it.isNotBlank() }.joinToString(", ")

      val tempUnit = if (imperial) "fahrenheit" else "celsius"
      val windUnit = if (imperial) "mph" else "kmh"
      val wUrl = "https://api.open-meteo.com/v1/forecast?latitude=$lat&longitude=$lon" +
        "&current=temperature_2m,apparent_temperature,relative_humidity_2m,wind_speed_10m,weather_code" +
        "&hourly=temperature_2m,precipitation_probability,weather_code" +
        "&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,wind_speed_10m_max&forecast_days=7" +
        "&temperature_unit=$tempUnit&wind_speed_unit=$windUnit&timezone=auto"
      val wJson = netHttp.newCall(Request.Builder().url(wUrl).get().build()).execute().use { res ->
        JSONObject(res.body?.string().orEmpty().ifBlank { "{}" })
      }
      val cur = wJson.optJSONObject("current") ?: JSONObject()
      val daily = wJson.optJSONObject("daily") ?: JSONObject()
      val unitSym = if (imperial) "°F" else "°C"
      fun wmoLabel(code: Int): String = when (code) {
        0 -> "Clear"
        1 -> "Mainly clear"
        2 -> "Partly cloudy"
        3 -> "Overcast"
        45, 48 -> "Foggy"
        51, 53, 55 -> "Drizzle"
        61, 63, 65 -> "Rain"
        71, 73, 75 -> "Snow"
        80, 81, 82 -> "Rain showers"
        95, 96, 99 -> "Thunderstorm"
        else -> "Clear"
      }
      val nowCond = wmoLabel(cur.optInt("weather_code", 0))
      val sb = StringBuilder()
      sb.append("**$place:** Now ${cur.optDouble("temperature_2m").toInt()}$unitSym ")
      sb.append("(feels like ${cur.optDouble("apparent_temperature").toInt()}$unitSym), $nowCond, ")
      sb.append("wind ${cur.optDouble("wind_speed_10m").toInt()} $windUnit, humidity ${cur.optInt("relative_humidity_2m")}%.")
      val dTimes = daily.optJSONArray("time")
      val dHi = daily.optJSONArray("temperature_2m_max")
      val dLo = daily.optJSONArray("temperature_2m_min")
      val dPop = daily.optJSONArray("precipitation_probability_max")
      val dCode = daily.optJSONArray("weather_code")
      val dWind = daily.optJSONArray("wind_speed_10m_max")
      if (dTimes != null && dTimes.length() > 0) {
        sb.append("\n\n**7-Day Forecast:**")
        val count = minOf(7, dTimes.length())
        for (i in 0 until count) {
          val dt = dTimes.optString(i, "")
          val tag = when (i) { 0 -> "Today ($dt)"; 1 -> "Tomorrow ($dt)"; else -> dt }
          val hi = dHi?.optDouble(i)?.toInt()
          val lo = dLo?.optDouble(i)?.toInt()
          val pop = dPop?.optInt(i, -1) ?: -1
          val wMax = dWind?.optDouble(i)?.toInt()
          val cond = wmoLabel(dCode?.optInt(i, 0) ?: 0)
          sb.append("\n- **$tag:** ")
          if (hi != null && lo != null) sb.append("$hi$unitSym / $lo$unitSym • ")
          sb.append(cond)
          if (pop >= 0) sb.append(" • $pop% rain")
          if (wMax != null && wMax > 0) sb.append(" • wind $wMax $windUnit")
        }
      }
      val summary = sb.toString()
      JSONObject()
        .put("ok", true)
        .put("place", place)
        .put("summary", summary)
        .put("current", cur)
        .put("daily", daily)
    } catch (e: Exception) {
      JSONObject().put("ok", false).put("error", e.message ?: "Weather lookup failed")
    }
  }

  private fun decodeHtmlEntities(raw: String): String =
    raw.replace(Regex("<[^>]+>"), " ")
      .replace("&amp;", "&")
      .replace("&quot;", "\"")
      .replace("&#39;", "'")
      .replace("&lt;", "<")
      .replace("&gt;", ">")
      .replace("&nbsp;", " ")
      .replace(Regex("\\s+"), " ")
      .trim()

  fun searchWebStandalone(query: String): JSONObject {
    val q = query.trim()
    if (q.isEmpty()) return JSONObject().put("ok", false).put("error", "Search query is empty.")
    val lines = mutableListOf<String>()
    val sources = JSONArray()

    fun runDuckDuckGo(term: String) {
      try {
        val url = "https://html.duckduckgo.com/html/?q=${URLEncoder.encode(term, "UTF-8")}"
        val req = Request.Builder()
          .url(url)
          .header("User-Agent", "Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36")
          .get()
          .build()
        val html = netHttp.newCall(req).execute().use { res -> if (res.isSuccessful) res.body?.string().orEmpty() else "" }
        val titleRe = Regex("""<a[^>]*class="result__a"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)</a>""", RegexOption.IGNORE_CASE)
        val snipRe = Regex("""<a[^>]*class="result__snippet"[^>]*>([\s\S]*?)</a>""", RegexOption.IGNORE_CASE)
        val titles = titleRe.findAll(html).take(6).toList()
        val snips = snipRe.findAll(html).take(6).toList()
        titles.forEachIndexed { idx, m ->
          val t = decodeHtmlEntities(m.groupValues[2])
          val s = snips.getOrNull(idx)?.groupValues?.getOrNull(1)?.let { decodeHtmlEntities(it) }.orEmpty()
          var href = m.groupValues[1]
          Regex("uddg=([^&]+)").find(href)?.let { u ->
            href = try { java.net.URLDecoder.decode(u.groupValues[1], "UTF-8") } catch (_: Exception) { href }
          }
          if (t.isNotBlank()) {
            lines.add("${idx + 1}. $t${if (s.isNotBlank()) " — $s" else ""}")
            sources.put(JSONObject().put("title", t).put("url", href))
          }
        }
      } catch (_: Exception) {}
    }

    // 1. DuckDuckGo HTML search ($0, zero API key!) — auto-strip literal quotes on 0-result retry!
    runDuckDuckGo(q)
    if (lines.isEmpty() && (q.contains('"') || q.contains('\''))) {
      val stripped = q.replace("\"", "").replace("'", "").replace(Regex("\\s+"), " ").trim()
      if (stripped.isNotBlank() && stripped != q) runDuckDuckGo(stripped)
    }

    // 2. Wikipedia OpenSearch + Summary fallback if DuckDuckGo returned few results
    if (lines.size < 2) {
      val wikiQuery = q.replace("\"", "").trim()
      try {
        val wikiUrl = "https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${URLEncoder.encode(wikiQuery, "UTF-8")}&utf8=&format=json&srlimit=4"
        val wJson = netHttp.newCall(Request.Builder().url(wikiUrl).header("User-Agent", "MrHandyAndroid/0.9").get().build())
          .execute().use { JSONObject(it.body?.string().orEmpty().ifBlank { "{}" }) }
        val arr = wJson.optJSONObject("query")?.optJSONArray("search") ?: JSONArray()
        for (i in 0 until arr.length()) {
          val item = arr.optJSONObject(i) ?: continue
          val t = item.optString("title")
          val s = decodeHtmlEntities(item.optString("snippet"))
          if (t.isNotBlank()) lines.add("Wiki: $t — $s")
        }
      } catch (_: Exception) {}
    }

    return if (lines.isNotEmpty()) {
      JSONObject()
        .put("ok", true)
        .put("results", lines.joinToString("\n"))
        .put("sources", sources)
    } else {
      JSONObject().put("ok", false).put("error", "No live web results returned for \"$q\".")
    }
  }

  fun fetchReadableWebpage(rawUrl: String): JSONObject {
    val u = rawUrl.trim().let { if (it.startsWith("http://") || it.startsWith("https://")) it else "https://$it" }
    return try {
      val req = Request.Builder()
        .url(u)
        .header("User-Agent", "Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36")
        .get()
        .build()
      netHttp.newCall(req).execute().use { res ->
        if (!res.isSuccessful) return JSONObject().put("ok", false).put("error", "HTTP ${res.code} fetching $u")
        val raw = res.body?.string().orEmpty().take(180_000)
        val noScripts = raw
          .replace(Regex("<script[\\s\\S]*?</script>", RegexOption.IGNORE_CASE), " ")
          .replace(Regex("<style[\\s\\S]*?</style>", RegexOption.IGNORE_CASE), " ")
          .replace(Regex("<noscript[\\s\\S]*?</noscript>", RegexOption.IGNORE_CASE), " ")
        val clean = decodeHtmlEntities(noScripts).take(5500)
        JSONObject().put("ok", true).put("url", u).put("text", clean)
      }
    } catch (e: Exception) {
      JSONObject().put("ok", false).put("error", e.message ?: "Failed to fetch webpage")
    }
  }

  fun setMediaVolume(level: Int): Pair<Boolean, String> {
    val audio = appCtx.getSystemService(Context.AUDIO_SERVICE) as AudioManager
    val max = audio.getStreamMaxVolume(AudioManager.STREAM_MUSIC)
    val clamped = level.coerceIn(0, max)
    audio.setStreamVolume(AudioManager.STREAM_MUSIC, clamped, 0)
    return true to "Media volume set to $clamped/$max."
  }

  fun setBrightness(level: Int): Pair<Boolean, String> {
    if (!Settings.System.canWrite(appCtx)) {
      openWriteSettingsPermission()
      return false to "Grant 'Modify system settings' permission to adjust brightness."
    }
    val clamped = level.coerceIn(10, 255)
    Settings.System.putInt(appCtx.contentResolver, Settings.System.SCREEN_BRIGHTNESS_MODE, Settings.System.SCREEN_BRIGHTNESS_MODE_MANUAL)
    Settings.System.putInt(appCtx.contentResolver, Settings.System.SCREEN_BRIGHTNESS, clamped)
    return true to "Screen brightness set to $clamped/255."
  }

  fun openSystemPanel(panel: String): Pair<Boolean, String> {
    val action = when (panel.lowercase()) {
      "wifi", "internet" -> if (Build.VERSION.SDK_INT >= 29) Settings.Panel.ACTION_INTERNET_CONNECTIVITY else Settings.ACTION_WIFI_SETTINGS
      "bluetooth" -> Settings.ACTION_BLUETOOTH_SETTINGS
      "volume" -> if (Build.VERSION.SDK_INT >= 29) Settings.Panel.ACTION_VOLUME else Settings.ACTION_SOUND_SETTINGS
      "display" -> Settings.ACTION_DISPLAY_SETTINGS
      "battery" -> Intent.ACTION_POWER_USAGE_SUMMARY
      else -> Settings.ACTION_SETTINGS
    }
    appCtx.startActivity(Intent(action).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    return true to "Opened $panel settings."
  }

  private fun resolveScopedStorageFile(relativePath: String): File {
    val root = Environment.getExternalStorageDirectory().canonicalFile
    val cleaned = relativePath.trim()
      .removePrefix("/sdcard")
      .removePrefix("/storage/emulated/0")
      .trimStart('/')
    val candidate = if (cleaned.isEmpty()) root else File(root, cleaned).canonicalFile
    if (candidate != root && !candidate.path.startsWith(root.path + File.separator)) {
      throw SecurityException("Path escapes user storage root.")
    }
    return candidate
  }

  fun listStorageFiles(relativePath: String = "Download"): Pair<Boolean, List<File>> {
    return try {
      val dir = resolveScopedStorageFile(relativePath)
      val list = dir.listFiles()?.sortedWith(compareBy<File> { !it.isDirectory }.thenBy { it.name.lowercase() })
        ?: emptyList()
      true to list.take(80)
    } catch (_: Exception) {
      false to emptyList()
    }
  }

  companion object {
    internal fun parseSpotifyUriFromWikidataJson(jsonStr: String, orderedIds: List<String>): String {
      // Pure Kotlin parser (works identically on Android runtime AND headless JVM unit tests without org.json stubs)
      fun extractClaimValue(scope: String, prop: String): String {
        val propIdx = scope.indexOf("\"$prop\"")
        if (propIdx < 0) return ""
        val window = scope.substring(propIdx, minOf(scope.length, propIdx + 420))
        val m = Regex("\"datavalue\"\\s*:\\s*\\{[^}]*\"value\"\\s*:\\s*\"([A-Za-z0-9]{10,40})\"").find(window)
        return m?.groupValues?.getOrNull(1).orEmpty()
      }
      for (id in orderedIds) {
        val idIdx = jsonStr.indexOf("\"$id\"")
        if (idIdx < 0) continue
        val nextIdPos = orderedIds
          .filter { it != id }
          .map { jsonStr.indexOf("\"$it\"", idIdx + id.length + 2) }
          .filter { it > idIdx }
          .minOrNull() ?: jsonStr.length
        val slice = jsonStr.substring(idIdx, nextIdPos)
        val trackId = extractClaimValue(slice, "P2207")
        if (trackId.isNotBlank()) return "spotify:track:$trackId"
        val artistId = extractClaimValue(slice, "P1902")
        if (artistId.isNotBlank()) return "spotify:artist:$artistId"
      }
      return ""
    }

    internal fun buildFallbackSpotifyUri(query: String): String {
      val cleanQ = query.trim()
      if (Regex("^(?:my\\s+)?liked\\s+songs?$", RegexOption.IGNORE_CASE).matches(cleanQ)) {
        return "spotify:collection:tracks"
      }
      return "spotify:search:${URLEncoder.encode(cleanQ, "UTF-8").replace("+", "%20")}"
    }

    internal fun toSpotifyWebUrl(spotifyUri: String, rawQuery: String): String {
      val clean = spotifyUri.trim()
      val parts = clean.split(":")
      if (parts.size >= 3 && parts[0].equals("spotify", ignoreCase = true)) {
        when (parts[1].lowercase()) {
          "artist", "track", "album", "playlist" -> return "https://open.spotify.com/${parts[1].lowercase()}/${parts[2]}"
          "collection" -> return "https://open.spotify.com/collection/tracks"
        }
      }
      val enc = URLEncoder.encode(rawQuery.trim(), "UTF-8").replace("+", "%20")
      return "https://open.spotify.com/search/$enc"
    }

    /**
     * API-26-compatible bounded stream reader (avoids java.io.InputStream.readNBytes which requires Android API 33!).
     */
    internal fun readBoundedBytes(input: java.io.InputStream, maxBytes: Int): ByteArray {
      if (maxBytes <= 0) return ByteArray(0)
      val out = java.io.ByteArrayOutputStream(minOf(maxBytes, 8192))
      val buf = ByteArray(minOf(maxBytes, 8192))
      var remaining = maxBytes
      while (remaining > 0) {
        val read = input.read(buf, 0, minOf(buf.size, remaining))
        if (read <= 0) break
        out.write(buf, 0, read)
        remaining -= read
      }
      return out.toByteArray()
    }
  }

  fun readStorageFile(relativePath: String): Pair<Boolean, String> {
    return try {
      val f = resolveScopedStorageFile(relativePath)
      if (!f.exists() || !f.isFile) return false to "File not found: $relativePath"
      val bytes = f.inputStream().use { readBoundedBytes(it, 48 * 1024) }
      true to String(bytes, Charsets.UTF_8)
    } catch (e: Exception) {
      false to (e.message ?: "Read failed (grant All Files Access in Device Control if needed).")
    }
  }

  fun writeStorageFile(relativePath: String, content: String): Pair<Boolean, String> {
    return try {
      val f = resolveScopedStorageFile(relativePath)
      f.parentFile?.mkdirs()
      f.writeText(content, Charsets.UTF_8)
      true to "Saved ${content.length} chars to ${f.name}."
    } catch (e: Exception) {
      false to (e.message ?: "Write failed (grant All Files Access in Device Control if needed).")
    }
  }

  fun deleteStorageFile(relativePath: String): Pair<Boolean, String> {
    return try {
      val f = resolveScopedStorageFile(relativePath)
      val root = Environment.getExternalStorageDirectory().canonicalFile
      if (f == root) return false to "Refused to delete storage root."
      val ok = f.deleteRecursively()
      ok to if (ok) "Deleted ${f.name}." else "Could not delete ${f.name}."
    } catch (e: Exception) {
      false to (e.message ?: "Delete failed")
    }
  }

  /**
   * Unified tool execution entrypoint used by BOTH local LLM tool calls AND reverse Windows WebSocket RPCs.
   */
  fun executeLocalTool(name: String, args: JSONObject): JSONObject {
    return when (name) {
      "android_datetime" -> getDateTimeInfo()
      "android_contacts_search" -> searchContacts(args.optString("query", ""))
      "android_calendar_read" -> readCalendarEvents(args.optString("daysAhead", "7").toIntOrNull() ?: 7)
      "android_location" -> getCurrentLocation()
      "android_sms_read" -> readRecentSms(args.optString("query", ""), args.optString("limit", "10").toIntOrNull() ?: 10)
      "android_weather" -> fetchWeatherOpenMeteo(args.optString("location", ""), imperial = args.optString("units", "F") != "C")
      "android_fetch_url" -> fetchReadableWebpage(args.optString("url", ""))
      "android_web_search" -> searchWebStandalone(args.optString("query", ""))
      "android_device_info" -> {
        val h = getDeviceHealth()
        JSONObject()
          .put("ok", true)
          .put("model", h.model)
          .put("android", h.androidVersion)
          .put("batteryPercent", h.batteryPercent)
          .put("charging", h.isCharging)
          .put("freeStorageGb", String.format(Locale.US, "%.1f", h.freeStorageGb))
          .put("totalStorageGb", String.format(Locale.US, "%.1f", h.totalStorageGb))
          .put("availRamGb", String.format(Locale.US, "%.1f", h.availRamGb))
          .put("brightness", h.brightness)
          .put("mediaVolume", "${h.mediaVolume}/${h.mediaMaxVolume}")
      }
      "android_play_media" -> {
        val (ok, msg) = playMedia(args.optString("query", ""), args.optString("app", ""))
        JSONObject().put("ok", ok).put("message", msg)
      }
      "android_media_control" -> {
        val (ok, msg) = controlMediaPlayback(args.optString("action", "play_pause"))
        JSONObject().put("ok", ok).put("message", msg)
      }
      "android_alarms" -> {
        val action = args.optString("action", "next").lowercase()
        val (ok, msg) = when (action) {
          "show", "list", "open" -> showDefaultAlarms()
          "set_alarm" -> setAlarm(
            args.optString("hour", "7").toIntOrNull() ?: 7,
            args.optString("minute", "0").toIntOrNull() ?: 0,
            args.optString("label", "")
          )
          "dismiss_alarm", "cancel_alarm", "turn_off_alarm" -> dismissAlarm(
            hour = args.optString("hour", "").toIntOrNull(),
            minute = args.optString("minute", "").toIntOrNull(),
            label = args.optString("label", ""),
            mode = args.optString("mode", "")
          )
          "delete_alarm", "remove_alarm" -> deleteAlarmFast(args.optString("timeHint", args.optString("label", "")))
          "dismiss_timer", "cancel_timer" -> dismissTimer()
          "set_timer" -> setCountdownTimer(
            args.optString("seconds", "60").toIntOrNull() ?: 60,
            args.optString("label", "")
          )
          else -> getNextAlarmSummary()
        }
        JSONObject().put("ok", ok).put("message", msg)
      }
      "android_navigate" -> {
        val (ok, msg) = navigateMaps(args.optString("destination", ""), args.optString("mode", "drive"))
        JSONObject().put("ok", ok).put("message", msg)
      }
      "android_communicate" -> {
        val act = args.optString("action", "sms").lowercase()
        val (ok, msg) = when (act) {
          "dial", "call" -> dialNumber(args.optString("to", ""))
          "email" -> composeEmail(args.optString("to", ""), args.optString("subject", ""), args.optString("body", ""))
          "reply_notification" -> {
            val svc = HandyNotificationService.instance
            val key = args.optString("key", "")
            val body = args.optString("body", "")
            if (svc == null) false to "Enable Notification Access in Device Control first."
            else svc.replyToNotification(key, body)
          }
          else -> composeSms(args.optString("to", ""), args.optString("body", ""))
        }
        JSONObject().put("ok", ok).put("message", msg)
      }
      "android_calendar" -> {
        val act = args.optString("action", "create").lowercase()
        val (ok, msg) = if (act == "delete" || act == "remove") {
          deleteCalendarEventByTitle(args.optString("title", ""))
        } else {
          createCalendarEvent(
            title = args.optString("title", "Mr. Handy Event"),
            startMs = args.optString("startMillis", "0").toLongOrNull() ?: 0L,
            durationMin = args.optString("durationMin", "60").toIntOrNull() ?: 60,
            location = args.optString("location", ""),
            notes = args.optString("notes", "")
          )
        }
        JSONObject().put("ok", ok).put("message", msg)
      }
      "android_hardware" -> {
        val act = args.optString("action", "").lowercase()
        val value = args.optString("value", "")
        val (ok, msg) = when (act) {
          "flashlight_on" -> setFlashlight("on")
          "flashlight_off" -> setFlashlight("off")
          "flashlight_toggle", "flashlight" -> setFlashlight("toggle")
          "ringer" -> setRingerMode(value.ifBlank { "normal" })
          "open_url" -> openUrl(value)
          "open_camera" -> openCamera()
          "clipboard_get" -> getClipboardText()
          "clipboard_set" -> setClipboardText(value)
          else -> false to "Unknown hardware action: $act"
        }
        JSONObject().put("ok", ok).put("message", msg)
      }
      "android_ui_tree" -> {
        val svc = HandyAccessibilityService.instance
          ?: return JSONObject().put("ok", false).put("error", "Enable Mr. Handy Accessibility Service in Device Control tab first.")
        svc.dumpCompactUiTree(args.optString("filter", "")).put("ok", true)
      }
      "android_tap" -> {
        val svc = HandyAccessibilityService.instance
          ?: return JSONObject().put("ok", false).put("error", "Enable Mr. Handy Accessibility Service first.")
        val text = args.optString("text", "")
        if (text.isNotBlank()) {
          val (ok, msg) = svc.tapByText(text)
          JSONObject().put("ok", ok).put("message", msg)
        } else {
          val ok = svc.tapCoords(args.optDouble("x").toFloat(), args.optDouble("y").toFloat())
          JSONObject().put("ok", ok).put("message", if (ok) "Tapped." else "Tap failed.")
        }
      }
      "android_swipe" -> {
        val svc = HandyAccessibilityService.instance
          ?: return JSONObject().put("ok", false).put("error", "Enable Mr. Handy Accessibility Service first.")
        val dir = args.optString("direction", "up")
        val ok = svc.swipeDirection(dir)
        JSONObject().put("ok", ok).put("message", "Swiped $dir")
      }
      "android_type" -> {
        val svc = HandyAccessibilityService.instance
          ?: return JSONObject().put("ok", false).put("error", "Enable Mr. Handy Accessibility Service first.")
        val ok = svc.typeIntoFocused(args.optString("text", ""))
        JSONObject().put("ok", ok).put("message", if (ok) "Typed text." else "No focused text field.")
      }
      "android_nav" -> {
        val svc = HandyAccessibilityService.instance
          ?: return JSONObject().put("ok", false).put("error", "Enable Mr. Handy Accessibility Service first.")
        val act = args.optString("action", "home")
        val ok = svc.performSystemNav(act)
        JSONObject().put("ok", ok).put("message", "Navigation: $act")
      }
      "android_batch_actions" -> {
        val svc = HandyAccessibilityService.instance
          ?: return JSONObject().put("ok", false).put("error", "Enable Mr. Handy Accessibility Service first.")
        val stepsArr = args.optJSONArray("steps")
          ?: run {
            val raw = args.optString("steps", "").trim()
            if (raw.startsWith("[")) try { JSONArray(raw) } catch (_: Exception) { null } else null
          }
          ?: return JSONObject().put("ok", false).put("error", "steps array is required.")
        val log = mutableListOf<String>()
        val count = minOf(stepsArr.length(), 8)
        for (i in 0 until count) {
          val st = stepsArr.optJSONObject(i) ?: continue
          val action = st.optString("action", "").lowercase()
          when (action) {
            "tap_text", "tap" -> {
              val t = st.optString("text", "")
              if (t.isNotBlank()) {
                val (ok, msg) = svc.tapByText(t)
                log.add("${i + 1}. tap \"$t\": ${if (ok) "OK" else msg}")
                if (!ok) break
              } else {
                val ok = svc.tapCoords(st.optDouble("x").toFloat(), st.optDouble("y").toFloat())
                log.add("${i + 1}. tap(${st.optInt("x")},${st.optInt("y")}): ${if (ok) "OK" else "FAIL"}")
              }
            }
            "tap_xy" -> {
              val ok = svc.tapCoords(st.optDouble("x").toFloat(), st.optDouble("y").toFloat())
              log.add("${i + 1}. tap(${st.optInt("x")},${st.optInt("y")}): ${if (ok) "OK" else "FAIL"}")
            }
            "swipe" -> {
              val dir = st.optString("direction", "up")
              val ok = svc.swipeDirection(dir)
              log.add("${i + 1}. swipe $dir: ${if (ok) "OK" else "FAIL"}")
            }
            "type" -> {
              val txt = st.optString("text", "")
              val ok = svc.typeIntoFocused(txt)
              log.add("${i + 1}. type: ${if (ok) "OK" else "No focused input"}")
            }
            "nav" -> {
              val navAct = st.optString("value", st.optString("nav", "back"))
              val ok = svc.performSystemNav(navAct)
              log.add("${i + 1}. nav $navAct: ${if (ok) "OK" else "FAIL"}")
            }
            "wait_ms" -> {
              val ms = st.optLong("ms", 350L).coerceIn(100L, 1200L)
              try { Thread.sleep(ms) } catch (_: InterruptedException) {}
              log.add("${i + 1}. wait ${ms}ms")
            }
          }
          if (i < count - 1) {
            try { Thread.sleep(240L) } catch (_: InterruptedException) {}
          }
        }
        val tree = svc.dumpCompactUiTree(maxNodes = 25)
        JSONObject()
          .put("ok", true)
          .put("executed", log.size)
          .put("log", log.joinToString("\n"))
          .put("afterScreen", tree)
      }
      "android_list_apps" -> {
        val apps = listLaunchableApps(args.optString("filter", "")).take(60)
        val arr = JSONArray()
        apps.forEach { arr.put(JSONObject().put("label", it.label).put("package", it.packageName)) }
        JSONObject().put("ok", true).put("count", apps.size).put("apps", arr)
      }
      "android_launch_app" -> {
        val (ok, msg) = launchApp(args.optString("app", ""))
        if (ok) {
          try { Thread.sleep(750) } catch (_: InterruptedException) {}
        }
        JSONObject().put("ok", ok).put("message", msg)
      }
      "android_list_files" -> {
        val (ok, files) = listStorageFiles(args.optString("path", "Download"))
        val arr = JSONArray()
        files.forEach { arr.put(JSONObject().put("name", it.name).put("isDir", it.isDirectory).put("bytes", it.length())) }
        JSONObject().put("ok", ok).put("count", files.size).put("files", arr)
      }
      "android_read_file" -> {
        val (ok, text) = readStorageFile(args.optString("path", ""))
        JSONObject().put("ok", ok).put("content", text)
      }
      "android_write_file" -> {
        val (ok, msg) = writeStorageFile(args.optString("path", ""), args.optString("content", ""))
        JSONObject().put("ok", ok).put("message", msg)
      }
      "android_delete_file" -> {
        val (ok, msg) = deleteStorageFile(args.optString("path", ""))
        JSONObject().put("ok", ok).put("message", msg)
      }
      "android_settings" -> {
        val setting = args.optString("setting", "").lowercase()
        val value = args.optString("value", "")
        val (ok, msg) = when (setting) {
          "brightness" -> setBrightness(value.toIntOrNull() ?: 160)
          "volume", "volume_media" -> setMediaVolume(value.toIntOrNull() ?: 8)
          else -> openSystemPanel(setting.ifBlank { "wifi" })
        }
        JSONObject().put("ok", ok).put("message", msg)
      }
      "android_notifications" -> {
        val list = HandyNotificationService.notifications.value
        val arr = JSONArray()
        list.forEach {
          arr.put(
            JSONObject()
              .put("key", it.key)
              .put("app", it.appName)
              .put("title", it.title)
              .put("text", it.text)
              .put("canReply", it.canReply)
          )
        }
        JSONObject().put("ok", true).put("count", list.size).put("notifications", arr)
      }
      else -> JSONObject().put("ok", false).put("error", "Unknown Android tool: $name")
    }
  }
}
