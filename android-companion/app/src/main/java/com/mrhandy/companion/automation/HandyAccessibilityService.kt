package com.mrhandy.companion.automation

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.GestureDescription
import android.graphics.Bitmap
import android.graphics.Path
import android.graphics.Rect
import android.os.Build
import android.os.Bundle
import android.util.Base64
import android.view.Display
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference

/**
 * Non-root On-Device UI Automation Service.
 * - Aggregates descendant text & contentDescription onto clickable containers (fixes Spotify/YouTube unlabeled tabs!)
 * - Returns both interactive `elements` AND `visibleText` lines so Mr. Handy can read alarms, messages, and screens aloud
 * - Supports instant tap (by text or coordinates), swipe, text input, and system navigation
 */
class HandyAccessibilityService : AccessibilityService() {

  companion object {
    @Volatile
    var instance: HandyAccessibilityService? = null
      private set

    private val _connected = MutableStateFlow(false)
    val connected: StateFlow<Boolean> = _connected

    @Volatile
    var onOverlayVisibilityForScreenshot: ((Boolean) -> Unit)? = null
  }

  override fun onServiceConnected() {
    super.onServiceConnected()
    instance = this
    _connected.value = true
  }

  override fun onAccessibilityEvent(event: AccessibilityEvent?) {
    // Passive on-demand querying keeps idle CPU & battery at ~0%
  }

  override fun onInterrupt() {
    // no-op
  }

  override fun onDestroy() {
    super.onDestroy()
    if (instance === this) instance = null
    _connected.value = false
  }

  private fun collectDescendantLabel(node: AccessibilityNodeInfo?, maxDepth: Int = 3): String {
    if (node == null || maxDepth < 0) return ""
    val parts = LinkedHashSet<String>()
    fun gather(n: AccessibilityNodeInfo?, d: Int) {
      if (n == null || d > maxDepth || parts.size >= 4) return
      n.text?.toString()?.trim()?.takeIf { it.isNotEmpty() }?.let { parts.add(it.take(60)) }
      n.contentDescription?.toString()?.trim()?.takeIf { it.isNotEmpty() }?.let { parts.add(it.take(60)) }
      for (i in 0 until n.childCount) {
        if (parts.size >= 4) break
        gather(n.getChild(i), d + 1)
      }
    }
    gather(node, 0)
    return parts.joinToString(" • ").take(120)
  }

  fun dumpCompactUiTree(filter: String = "", maxNodes: Int = 65): JSONObject {
    val root = rootInActiveWindow
    val arr = JSONArray()
    val visibleText = LinkedHashSet<String>()
    val fLow = filter.trim().lowercase()
    var counter = 0

    fun walk(node: AccessibilityNodeInfo?, depth: Int) {
      if (node == null || depth > 22) return
      val ownText = node.text?.toString()?.trim().orEmpty()
      val ownDesc = node.contentDescription?.toString()?.trim().orEmpty()
      val resId = node.viewIdResourceName?.substringAfterLast('/')?.trim().orEmpty()
      val clickable = node.isClickable
      val scrollable = node.isScrollable
      val editable = node.isEditable
      val rect = Rect()
      node.getBoundsInScreen(rect)

      if (rect.width() > 0 && rect.height() > 0) {
        if (ownText.isNotEmpty() && visibleText.size < 40) {
          visibleText.add(ownText.take(120))
        } else if (ownDesc.isNotEmpty() && visibleText.size < 40) {
          visibleText.add(ownDesc.take(120))
        }

        val combinedLabel = when {
          ownText.isNotEmpty() -> ownText
          ownDesc.isNotEmpty() -> ownDesc
          clickable || editable -> collectDescendantLabel(node, 3)
          else -> ""
        }

        if (counter < maxNodes && (clickable || editable || scrollable || ownText.isNotEmpty() || ownDesc.isNotEmpty())) {
          val searchable = "$ownText $ownDesc $combinedLabel $resId".lowercase()
          val matches = fLow.isEmpty() || searchable.contains(fLow)
          if (matches && (clickable || editable || scrollable || fLow.isNotEmpty())) {
            counter++
            val item = JSONObject()
              .put("id", counter)
              .put("cx", rect.centerX())
              .put("cy", rect.centerY())
              .put("bounds", JSONArray(listOf(rect.left, rect.top, rect.right, rect.bottom)))
            if (combinedLabel.isNotEmpty()) item.put("label", combinedLabel.take(120))
            if (ownText.isNotEmpty() && ownText != combinedLabel) item.put("text", ownText.take(120))
            if (ownDesc.isNotEmpty() && ownDesc != combinedLabel) item.put("desc", ownDesc.take(120))
            if (resId.isNotEmpty()) item.put("resId", resId)
            if (clickable) item.put("clickable", true)
            if (scrollable) item.put("scrollable", true)
            if (editable) item.put("editable", true)
            arr.put(item)
          }
        }
      }

      for (i in 0 until node.childCount) {
        walk(node.getChild(i), depth + 1)
      }
    }

    walk(root, 0)
    return JSONObject()
      .put("package", root?.packageName?.toString().orEmpty())
      .put("count", arr.length())
      .put("visibleText", JSONArray(visibleText.toList()))
      .put("elements", arr)
  }

  fun tapCoords(x: Float, y: Float): Boolean {
    val path = Path().apply { moveTo(x, y) }
    val stroke = GestureDescription.StrokeDescription(path, 0, 70)
    return dispatchGesture(GestureDescription.Builder().addStroke(stroke).build(), null, null)
  }

  fun tapByText(query: String): Pair<Boolean, String> {
    val root = rootInActiveWindow ?: return false to "No active window visible."
    val q = query.trim().lowercase()
    if (q.isEmpty()) return false to "Empty target text."

    val matches = root.findAccessibilityNodeInfosByText(query)
    val chosen = matches.firstOrNull { it.isClickable } ?: matches.firstOrNull()
    if (chosen != null) {
      var cur: AccessibilityNodeInfo? = chosen
      while (cur != null) {
        if (cur.isClickable && cur.performAction(AccessibilityNodeInfo.ACTION_CLICK)) {
          return true to "Clicked \"${chosen.text ?: chosen.contentDescription ?: query}\""
        }
        cur = cur.parent
      }
      val r = Rect()
      chosen.getBoundsInScreen(r)
      if (r.width() > 0 && r.height() > 0) {
        tapCoords(r.centerX().toFloat(), r.centerY().toFloat())
        return true to "Tapped (${r.centerX()}, ${r.centerY()}) on \"$query\""
      }
    }

    // Fallback scan across content descriptions & aggregated descendant labels
    val tree = dumpCompactUiTree(filter = q, maxNodes = 8)
    val els = tree.optJSONArray("elements")
    if (els != null && els.length() > 0) {
      val first = els.getJSONObject(0)
      val cx = first.optDouble("cx").toFloat()
      val cy = first.optDouble("cy").toFloat()
      tapCoords(cx, cy)
      return true to "Tapped (${cx.toInt()}, ${cy.toInt()}) on \"${first.optString("label", first.optString("text", query))}\""
    }
    return false to "No UI element matching \"$query\" found on screen."
  }

  fun swipeDirection(direction: String): Boolean {
    val dm = resources.displayMetrics
    val w = dm.widthPixels.toFloat()
    val h = dm.heightPixels.toFloat()
    val cx = w * 0.5f
    val cy = h * 0.5f
    val (x1, y1, x2, y2) = when (direction.lowercase()) {
      "up" -> listOf(cx, h * 0.74f, cx, h * 0.26f)
      "down" -> listOf(cx, h * 0.26f, cx, h * 0.74f)
      "left" -> listOf(w * 0.8f, cy, w * 0.2f, cy)
      else -> listOf(w * 0.2f, cy, w * 0.8f, cy)
    }
    val path = Path().apply {
      moveTo(x1, y1)
      lineTo(x2, y2)
    }
    val stroke = GestureDescription.StrokeDescription(path, 0, 280)
    return dispatchGesture(GestureDescription.Builder().addStroke(stroke).build(), null, null)
  }

  fun typeIntoFocused(text: String): Boolean {
    val root = rootInActiveWindow ?: return false
    val focused = root.findFocus(AccessibilityNodeInfo.FOCUS_INPUT) ?: return false
    val args = Bundle().apply {
      putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, text)
    }
    return focused.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args)
  }

  fun performSystemNav(action: String): Boolean {
    val code = when (action.lowercase()) {
      "home" -> GLOBAL_ACTION_HOME
      "back" -> GLOBAL_ACTION_BACK
      "recents" -> GLOBAL_ACTION_RECENTS
      "notifications" -> GLOBAL_ACTION_NOTIFICATIONS
      "quick_settings" -> GLOBAL_ACTION_QUICK_SETTINGS
      else -> return false
    }
    return performGlobalAction(code)
  }

  /**
   * Local Tier-2 Kotlin UI Macro: reliably locates and taps Spotify/YouTube's primary Play button
   * (matches Play/Shuffle Play labels AND Spotify's view IDs directly on AccessibilityNodeInfo,
   * polling up to ~5.5s for slow cold starts & ignoring bottom mini-player bars).
   */
  fun tapSpotifyPlayIfVisible(queryHint: String = "", diagOut: StringBuilder? = null): Boolean {
    val dm = resources.displayMetrics
    val minY = (dm.heightPixels * 0.10f).toInt()
    val maxY = (dm.heightPixels * 0.84f).toInt()
    val cleanHint = queryHint.trim().lowercase()

    fun findMediaWindowRoot(): AccessibilityNodeInfo? {
      try {
        for (win in windows.orEmpty()) {
          val r = win.root ?: continue
          val p = r.packageName?.toString().orEmpty()
          if (p.contains("spotify", ignoreCase = true) || p.contains("youtube", ignoreCase = true)) {
            return r
          }
        }
      } catch (_: Exception) {}
      val active = rootInActiveWindow
      val p = active?.packageName?.toString().orEmpty()
      return if (p.contains("spotify", ignoreCase = true) || p.contains("youtube", ignoreCase = true)) active else null
    }

    fun findPlayNode(
      root: AccessibilityNodeInfo,
      allowFirstPopularTrack: Boolean,
      sampleLabels: MutableList<String>? = null
    ): Triple<AccessibilityNodeInfo?, Boolean, String> {
      val queue = ArrayDeque<AccessibilityNodeInfo>()
      queue.add(root)
      var alreadyPlaying = false
      var bestPlay: AccessibilityNodeInfo? = null
      var bestPriority = -1
      var bestReason = ""
      var popularHeaderBottom = -1
      val popularCandidates = mutableListOf<Triple<Int, AccessibilityNodeInfo, String>>()
      val rect = Rect()

      while (queue.isNotEmpty()) {
        val node = queue.removeFirst()
        for (i in 0 until node.childCount) {
          node.getChild(i)?.let { queue.add(it) }
        }
        val desc = node.contentDescription?.toString().orEmpty().trim()
        val txt = node.text?.toString().orEmpty().trim()
        val label = desc.ifBlank { txt }
        val resId = node.viewIdResourceName?.lowercase().orEmpty()
        node.getBoundsInScreen(rect)
        val cy = rect.centerY()
        val w = rect.width()
        val h = rect.height()
        if (w < 20 || h < 20 || cy < minY || cy > maxY) continue

        if (sampleLabels != null && sampleLabels.size < 18 && (label.isNotBlank() || resId.contains("play"))) {
          val shortId = resId.substringAfterLast('/')
          sampleLabels.add("${label.take(26)}[id=$shortId,c=${node.isClickable},${w}x${h}@$cy]")
        }

        val lowLabel = label.lowercase()
        if (lowLabel == "popular" || lowLabel == "top songs") {
          popularHeaderBottom = rect.bottom
        }

        // Track clickable song rows below "Popular" (supports 1080p & 1440p high-DPI row heights)
        if (allowFirstPopularTrack && node.isClickable && w > dm.widthPixels * 0.50f && h in 60..360) {
          if (!Regex("follow|following|shuffle|share|more options|search|home|library|premium|create|about|discography").containsMatchIn(lowLabel)) {
            popularCandidates.add(Triple(rect.top, node, label.ifBlank { "popular-row@$cy" }))
          }
        }

        // If the primary header play/pause button ALREADY says Pause for this artist, Spotify is already playing!
        if (Regex("^pause(\\b|\\s|$)").containsMatchIn(lowLabel) &&
          ((cleanHint.isNotBlank() && lowLabel.contains(cleanHint)) || (resId.contains("play") && cy < dm.heightPixels * 0.68f))
        ) {
          alreadyPlaying = true
        }

        if (Regex("queue|playlist|player|next|previous|device|connect|video|podcast|autoplay|currently playing").containsMatchIn(lowLabel)) {
          continue
        }

        val isPlayId = resId.contains("button_play_and_pause") ||
          resId.contains("header_play") ||
          resId.contains("play_button") ||
          resId.contains("play_pause") ||
          resId.contains("btn_play") ||
          resId.endsWith("/play")
        val isPlayLabel = Regex("^(?:shuffle\\s+)?play(\\b|\\s|$)").containsMatchIn(lowLabel) ||
          (cleanHint.isNotBlank() && lowLabel.contains("play") && lowLabel.contains(cleanHint))

        if (!isPlayId && !isPlayLabel) continue
        if (isPlayId && lowLabel.startsWith("pause")) {
          alreadyPlaying = true
          continue
        }

        var clickableNode: AccessibilityNodeInfo? = node
        var depth = 0
        while (clickableNode != null && !clickableNode.isClickable && depth < 3) {
          clickableNode = clickableNode.parent
          depth++
        }
        val target = if (clickableNode != null && clickableNode.isClickable) clickableNode else node
        var priority = 1
        if (isPlayId) priority += 4
        if (cleanHint.isNotBlank() && lowLabel.contains(cleanHint)) priority += 6
        if (lowLabel == "play" || lowLabel == "shuffle play") priority += 3
        if (w in 64..380 && h in 64..380) priority += 3 // Big green circular artist Play button (1080p-1440p)

        if (priority > bestPriority) {
          bestPriority = priority
          bestPlay = target
          bestReason = "playNode(label='${label.take(28)}',id='${resId.substringAfterLast('/')}',prio=$priority,pos=${rect.centerX()}x$cy)"
        }
      }

      if (bestPlay == null && !alreadyPlaying && allowFirstPopularTrack && popularHeaderBottom > 0) {
        val firstRow = popularCandidates
          .filter { it.first >= popularHeaderBottom - 12 }
          .minByOrNull { it.first }
        if (firstRow != null) {
          bestPlay = firstRow.second
          bestReason = "popularRow('${firstRow.third.take(28)}',top=${firstRow.first})"
        }
      }
      return Triple(bestPlay, alreadyPlaying, bestReason)
    }

    var lastSample = ""
    for (attempt in 0 until 10) {
      val root = findMediaWindowRoot()
      if (root != null) {
        val sample = if (attempt == 9 || attempt == 4) mutableListOf<String>() else null
        val (playNode, alreadyPlaying, reason) = findPlayNode(
          root,
          allowFirstPopularTrack = attempt >= 4,
          sampleLabels = sample
        )
        if (sample != null && sample.isNotEmpty()) lastSample = sample.joinToString("; ")
        if (alreadyPlaying) {
          diagOut?.append("\na11yResult=alreadyPlaying(attempt=$attempt)")
          return true
        }
        if (playNode != null) {
          val r = Rect()
          playNode.getBoundsInScreen(r)
          val clicked = playNode.performAction(AccessibilityNodeInfo.ACTION_CLICK)
          if (clicked) {
            diagOut?.append("\na11yResult=clicked:$reason(attempt=$attempt)")
            return true
          }
          if (r.width() > 0 && r.height() > 0) {
            val tapped = tapCoords(r.centerX().toFloat(), r.centerY().toFloat())
            diagOut?.append("\na11yResult=gestureTap:$reason(tapped=$tapped,attempt=$attempt)")
            return tapped
          }
        }
      }
      try { Thread.sleep(550) } catch (_: InterruptedException) { break }
    }
    if (lastSample.isNotBlank()) {
      diagOut?.append("\nspotifyNodes=")?.append(lastSample)
    } else {
      diagOut?.append("\nspotifyNodes=(no Spotify window found across ${windows?.size ?: 0} windows)")
    }
    return false
  }

  /**
   * Local Tier-2 Kotlin UI Macro (~1.2s, $0): locates and deletes a matching alarm inside the Clock app
   * without burning 3-4 sequential cloud LLM round-trips!
   */
  fun deleteAlarmLocallyInClockUi(timeHint: String = ""): Pair<Boolean, String> {
    val hint = timeHint.trim().lowercase()
    try { Thread.sleep(650) } catch (_: InterruptedException) {}

    fun findAndTapDelete(): Boolean {
      val del = tapByText("Delete")
      if (del.first) return true
      val rem = tapByText("Remove")
      return rem.first
    }

    val tree = dumpCompactUiTree(maxNodes = 60)
    val els = tree.optJSONArray("elements") ?: JSONArray()
    var targetEl: JSONObject? = null
    if (hint.isNotEmpty()) {
      val cleanHint = hint.replace(Regex("\\s*(am|pm)$"), "").trim()
      for (i in 0 until els.length()) {
        val el = els.optJSONObject(i) ?: continue
        val textBlob = "${el.optString("label")} ${el.optString("text")} ${el.optString("desc")}".lowercase()
        if (textBlob.contains(cleanHint) && el.optBoolean("clickable", false)) {
          targetEl = el
          break
        }
      }
    }
    if (targetEl == null && els.length() > 0) {
      for (i in 0 until els.length()) {
        val el = els.optJSONObject(i) ?: continue
        val textBlob = "${el.optString("label")} ${el.optString("text")} ${el.optString("desc")}"
        if (Regex("\\b\\d{1,2}:\\d{2}\\b").containsMatchIn(textBlob) && el.optBoolean("clickable", false)) {
          targetEl = el
          break
        }
      }
    }

    if (targetEl != null) {
      tapCoords(targetEl.optDouble("cx").toFloat(), targetEl.optDouble("cy").toFloat())
      try { Thread.sleep(500) } catch (_: InterruptedException) {}
      if (findAndTapDelete()) {
        return true to "Deleted your ${if (hint.isNotEmpty()) "$timeHint " else ""}alarm."
      }
      val expand = tapByText("Expand")
      if (expand.first) {
        try { Thread.sleep(450) } catch (_: InterruptedException) {}
        if (findAndTapDelete()) {
          return true to "Deleted your ${if (hint.isNotEmpty()) "$timeHint " else ""}alarm."
        }
      }
    } else if (findAndTapDelete()) {
      return true to "Deleted alarm."
    }

    return false to "Opened your Clock app, but couldn't find the Delete button automatically."
  }

  /**
   * Non-root Android 11+ Screen Vision snapshot (zero MediaProjection dialog!).
   * Briefly hides Mr. Handy's floating overlay so the underlying screen is 100% unobstructed.
   */
  fun captureScreenBase64Jpeg(maxWidth: Int = 860): Pair<String?, String?> {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) {
      return null to "Screen vision requires Android 11 or newer."
    }
    val latch = CountDownLatch(1)
    val b64Ref = AtomicReference<String?>(null)
    val errRef = AtomicReference<String?>(null)

    try {
      onOverlayVisibilityForScreenshot?.invoke(false)
      try { Thread.sleep(190) } catch (_: InterruptedException) {}
      takeScreenshot(
        Display.DEFAULT_DISPLAY,
        mainExecutor,
        object : TakeScreenshotCallback {
          override fun onSuccess(screenshot: ScreenshotResult) {
            try {
              val hwBuf = screenshot.hardwareBuffer
              val cs = screenshot.colorSpace
              val hwBmp = Bitmap.wrapHardwareBuffer(hwBuf, cs)
              hwBuf.close()
              if (hwBmp == null) {
                errRef.set("Could not wrap screenshot buffer.")
                latch.countDown()
                return
              }
              val soft = hwBmp.copy(Bitmap.Config.ARGB_8888, false)
              hwBmp.recycle()
              val scaled = if (soft.width > maxWidth && soft.width > 0) {
                val targetH = ((soft.height.toLong() * maxWidth) / soft.width).toInt().coerceAtLeast(1)
                Bitmap.createScaledBitmap(soft, maxWidth, targetH, true).also {
                  if (it !== soft) soft.recycle()
                }
              } else soft

              val out = ByteArrayOutputStream()
              scaled.compress(Bitmap.CompressFormat.JPEG, 72, out)
              scaled.recycle()
              b64Ref.set(Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP))
            } catch (e: Exception) {
              errRef.set(e.message ?: "Screenshot encoding failed")
            } finally {
              latch.countDown()
            }
          }

          override fun onFailure(errorCode: Int) {
            errRef.set("Android screenshot capture failed (code $errorCode).")
            latch.countDown()
          }
        }
      )
      if (!latch.await(6, TimeUnit.SECONDS)) {
        return null to "Screen capture timed out."
      }
      return b64Ref.get() to errRef.get()
    } catch (e: Exception) {
      return null to (e.message ?: "Screen capture failed")
    } finally {
      onOverlayVisibilityForScreenshot?.invoke(true)
    }
  }
}
