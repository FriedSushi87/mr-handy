package com.mrhandy.companion.overlay

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.graphics.PixelFormat
import android.os.Build
import android.os.IBinder
import android.provider.Settings
import android.view.Gravity
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.View
import android.view.WindowInsets
import android.view.WindowManager
import android.widget.FrameLayout
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.core.content.ContextCompat
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.Send
import androidx.compose.material.icons.automirrored.filled.VolumeUp
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.KeyboardArrowUp
import androidx.compose.material.icons.filled.Mic
import androidx.compose.material.icons.filled.OpenInFull
import androidx.compose.material.icons.filled.Stop
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.ComposeView
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.app.NotificationCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.LifecycleRegistry
import androidx.lifecycle.ViewModelStore
import androidx.lifecycle.ViewModelStoreOwner
import androidx.lifecycle.setViewTreeLifecycleOwner
import androidx.lifecycle.setViewTreeViewModelStoreOwner
import androidx.savedstate.SavedStateRegistry
import androidx.savedstate.SavedStateRegistryController
import androidx.savedstate.SavedStateRegistryOwner
import androidx.savedstate.setViewTreeSavedStateRegistryOwner
import com.mrhandy.companion.MainActivity
import com.mrhandy.companion.MrHandyApp
import com.mrhandy.companion.automation.HandyAccessibilityService
import com.mrhandy.companion.data.ButlerState
import com.mrhandy.companion.data.ExecutionTarget
import com.mrhandy.companion.ui.MarkdownText
import kotlin.math.abs

/**
 * Floating Micro Mr. Handy Overlay Foreground Service:
 * - Floats the animated 3-armed Mr. Handy over any Android app
 * - Drag anywhere with smooth left/right edge-snapping
 * - Swipe UP into the top "↑ Tuck into Notification Bar" pill to hide into the notification shade
 * - Single Tap expands a sleek floating Chat Card right over the current app
 * - Long Press starts instant Push-to-Talk voice capture
 */
class FloatingButlerService : Service(), LifecycleOwner, SavedStateRegistryOwner, ViewModelStoreOwner {

  companion object {
    const val CHANNEL_ID = "mr_handy_floating_channel"
    const val NOTIF_ID = 4101
    const val ACTION_SHOW = "com.mrhandy.companion.ACTION_SHOW"
    const val ACTION_TUCK = "com.mrhandy.companion.ACTION_TUCK"
    const val ACTION_TOGGLE_CHAT = "com.mrhandy.companion.ACTION_TOGGLE_CHAT"
    const val ACTION_TALK = "com.mrhandy.companion.ACTION_TALK"
    const val ACTION_PAUSE_FOR_APP = "com.mrhandy.companion.ACTION_PAUSE_FOR_APP"
    const val ACTION_RESUME_FROM_APP = "com.mrhandy.companion.ACTION_RESUME_FROM_APP"
    const val ACTION_STOP = "com.mrhandy.companion.ACTION_STOP"
  }

  private val lifecycleRegistry = LifecycleRegistry(this)
  private val savedStateController = SavedStateRegistryController.create(this)
  private val store = ViewModelStore()
  override val lifecycle: Lifecycle get() = lifecycleRegistry
  override val savedStateRegistry: SavedStateRegistry get() = savedStateController.savedStateRegistry
  override val viewModelStore: ViewModelStore get() = store

  private lateinit var wm: WindowManager
  private lateinit var handyApp: MrHandyApp

  private var orbView: ComposeView? = null
  private var orbParams: WindowManager.LayoutParams? = null
  private var tuckZoneView: ComposeView? = null
  private var chatCardView: View? = null
  private val mainHandler = android.os.Handler(android.os.Looper.getMainLooper())
  private val showVoiceCaptionPill = mutableStateOf(false)

  private val draggingState = mutableStateOf(false)
  private val dragTiltDegState = mutableStateOf(0f)
  private val hoveringTuckZone = mutableStateOf(false)
  private var tuckedInNotif = false
  private var pausedForFullApp = false

  override fun onCreate() {
    super.onCreate()
    savedStateController.performAttach()
    savedStateController.performRestore(null)
    lifecycleRegistry.handleLifecycleEvent(Lifecycle.Event.ON_CREATE)
    lifecycleRegistry.handleLifecycleEvent(Lifecycle.Event.ON_START)
    lifecycleRegistry.handleLifecycleEvent(Lifecycle.Event.ON_RESUME)

    wm = getSystemService(Context.WINDOW_SERVICE) as WindowManager
    handyApp = application as MrHandyApp
    HandyAccessibilityService.onOverlayVisibilityForScreenshot = { visible ->
      mainHandler.post {
        val v = if (visible) View.VISIBLE else View.INVISIBLE
        orbView?.visibility = v
        chatCardView?.visibility = v
      }
    }
    ensureNotificationChannel()
    val notif = buildNotification(tucked = false)
    if (Build.VERSION.SDK_INT >= 34) {
      val hasMic = ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED
      val fgsType = if (hasMic) {
        ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE or ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE
      } else {
        ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE
      }
      startForeground(NOTIF_ID, notif, fgsType)
    } else {
      startForeground(NOTIF_ID, notif)
    }
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    when (intent?.action) {
      ACTION_STOP -> {
        removeAllOverlayViews()
        handyApp.setOverlayRunning(false)
        stopForeground(STOP_FOREGROUND_REMOVE)
        stopSelf()
        return START_NOT_STICKY
      }
      ACTION_TUCK -> {
        pausedForFullApp = false
        tuckIntoNotificationBar()
      }
      ACTION_PAUSE_FOR_APP -> {
        if (!tuckedInNotif && (orbView != null || chatCardView != null)) {
          pausedForFullApp = true
          chatCardView?.let { try { wm.removeView(it) } catch (_: Exception) {} }
          chatCardView = null
          handyApp.setOverlayExpanded(false)
          removeOrbView()
          removeTuckZone()
        }
      }
      ACTION_RESUME_FROM_APP -> {
        if (pausedForFullApp && !tuckedInNotif && Settings.canDrawOverlays(this)) {
          pausedForFullApp = false
          showOrb()
        }
      }
      ACTION_TALK -> {
        pausedForFullApp = false
        if (Settings.canDrawOverlays(this)) showOrb()
        handyApp.startVoiceCapture()
      }
      ACTION_TOGGLE_CHAT -> {
        pausedForFullApp = false
        if (Settings.canDrawOverlays(this)) {
          if (chatCardView == null) showExpandedChatOverlay() else hideExpandedChatOverlay()
        }
      }
      else -> {
        pausedForFullApp = false
        if (Settings.canDrawOverlays(this)) {
          tuckedInNotif = false
          showOrb()
          updateNotification(tucked = false)
        } else {
          handyApp.setOverlayRunning(false)
          stopSelf()
        }
      }
    }
    return START_STICKY
  }

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onDestroy() {
    HandyAccessibilityService.onOverlayVisibilityForScreenshot = null
    removeAllOverlayViews()
    handyApp.setOverlayRunning(false)
    lifecycleRegistry.handleLifecycleEvent(Lifecycle.Event.ON_PAUSE)
    lifecycleRegistry.handleLifecycleEvent(Lifecycle.Event.ON_STOP)
    lifecycleRegistry.handleLifecycleEvent(Lifecycle.Event.ON_DESTROY)
    store.clear()
    super.onDestroy()
  }

  private fun ensureNotificationChannel() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val nm = getSystemService(NotificationManager::class.java)
      val ch = NotificationChannel(
        CHANNEL_ID,
        "Mr. Handy Floating Butler",
        NotificationManager.IMPORTANCE_LOW
      ).apply {
        description = "Keeps Mr. Handy floating or tucked ready in your notification bar"
        setShowBadge(false)
      }
      nm.createNotificationChannel(ch)
    }
  }

  private fun servicePendingIntent(action: String, reqCode: Int): PendingIntent {
    val intent = Intent(this, FloatingButlerService::class.java).apply { this.action = action }
    val flags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      PendingIntent.getForegroundService(this, reqCode, intent, flags)
    } else {
      PendingIntent.getService(this, reqCode, intent, flags)
    }
  }

  private fun buildNotification(tucked: Boolean): Notification {
    val openAppIntent = PendingIntent.getActivity(
      this,
      10,
      Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )

    val title = if (tucked) "Mr. Handy tucked away" else "Mr. Handy is floating"
    val body = if (tucked) "Tap Summon to pop Mr. Handy back onto screen" else "Tap robot to chat • Swipe up to tuck away"

    val builder = NotificationCompat.Builder(this, CHANNEL_ID)
      .setSmallIcon(android.R.drawable.ic_btn_speak_now)
      .setContentTitle(title)
      .setContentText(body)
      .setOngoing(true)
      .setSilent(true)
      .setContentIntent(if (tucked) servicePendingIntent(ACTION_SHOW, 11) else openAppIntent)

    if (tucked) {
      builder.addAction(0, "Summon Robot", servicePendingIntent(ACTION_SHOW, 12))
    } else {
      builder.addAction(0, "Tuck Away", servicePendingIntent(ACTION_TUCK, 13))
    }
    builder.addAction(0, "Talk", servicePendingIntent(ACTION_TALK, 14))
    builder.addAction(0, "Stop", servicePendingIntent(ACTION_STOP, 15))
    return builder.build()
  }

  private fun updateNotification(tucked: Boolean) {
    val nm = getSystemService(NotificationManager::class.java)
    nm.notify(NOTIF_ID, buildNotification(tucked))
  }

  private fun tuckIntoNotificationBar() {
    tuckedInNotif = true
    hideExpandedChatOverlay()
    removeOrbView()
    removeTuckZone()
    handyApp.setOverlayRunning(false)
    updateNotification(tucked = true)
  }

  private fun overlayType(): Int =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
    } else {
      @Suppress("DEPRECATION")
      WindowManager.LayoutParams.TYPE_PHONE
    }

  private fun attachLifecycleOwners(view: View) {
    view.setViewTreeLifecycleOwner(this)
    view.setViewTreeViewModelStoreOwner(this)
    view.setViewTreeSavedStateRegistryOwner(this)
  }

  private fun showOrb() {
    handyApp.setOverlayRunning(true)
    if (orbView != null) return

    val dm = resources.displayMetrics
    val density = dm.density
    val sizeDp = handyApp.config.value.floatingSizeDp.coerceIn(52, 84)
    val orbPx = (sizeDp * density).toInt()

    val savedPos = handyApp.prefs.getSavedOrbPosition()
    val defaultX = dm.widthPixels - orbPx - (24 * density).toInt()
    val defaultY = (dm.heightPixels * 0.28f).toInt()
    val params = WindowManager.LayoutParams(
      orbPx + (26 * density).toInt(),
      orbPx + (38 * density).toInt(),
      overlayType(),
      WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
      PixelFormat.TRANSLUCENT
    ).apply {
      gravity = Gravity.TOP or Gravity.START
      x = (savedPos?.first?.takeIf { it >= 0 } ?: defaultX).coerceIn(0, dm.widthPixels - width)
      y = (savedPos?.second?.takeIf { it >= 0 } ?: defaultY).coerceIn(0, dm.heightPixels - height)
    }
    orbParams = params

    val cv = ComposeView(this).apply {
      attachLifecycleOwners(this)
      setContent {
        val state by handyApp.butlerState.collectAsState()
        val audio by handyApp.audioLevel.collectAsState()
        val cfg by handyApp.config.collectAsState()
        val pending by handyApp.pendingApproval.collectAsState()
        val transcript by handyApp.liveTranscript.collectAsState()
        val isDragging by draggingState
        val dragTilt by dragTiltDegState
        val captionActive by showVoiceCaptionPill

        Column(
          modifier = Modifier.fillMaxSize(),
          horizontalAlignment = Alignment.CenterHorizontally,
          verticalArrangement = Arrangement.Center
        ) {
          Box(contentAlignment = Alignment.Center) {
            MrHandyAvatar(
              state = state,
              audioLevel = audio,
              theme = cfg.theme,
              dragTiltDeg = dragTilt,
              modifier = Modifier.size(sizeDp.dp)
            )
            if (pending != null && !isDragging) {
              Box(
                modifier = Modifier
                  .align(Alignment.TopEnd)
                  .padding(4.dp)
                  .size(12.dp)
                  .clip(CircleShape)
                  .background(Color(0xFFF59E0B))
              )
            }
          }
          if (!isDragging && (state == ButlerState.LISTENING || state == ButlerState.THINKING || state == ButlerState.SPEAKING || captionActive)) {
            val badgeText = when (state) {
              ButlerState.LISTENING -> if (transcript.isNotBlank()) "🎤 $transcript" else "🎤 Listening…"
              ButlerState.THINKING -> "Thinking…"
              ButlerState.SPEAKING -> "Speaking…"
              else -> ""
            }
            if (badgeText.isNotBlank()) {
              Surface(
                shape = RoundedCornerShape(999.dp),
                color = if (state == ButlerState.LISTENING) Color(0xEE0F3A2E) else Color(0xEE0B101D),
                modifier = Modifier.padding(top = 2.dp)
              ) {
                Text(
                  text = badgeText,
                  color = if (state == ButlerState.LISTENING) Color(0xFF6EE7B7) else Color(0xFF93C5FD),
                  fontSize = 9.5.sp,
                  fontWeight = FontWeight.SemiBold,
                  maxLines = 1,
                  overflow = TextOverflow.Ellipsis,
                  modifier = Modifier.padding(horizontal = 6.dp, vertical = 2.dp)
                )
              }
            }
          }
        }
      }
    }

    // Native touch handler: drag + edge-snap, swipe-up tuck, single-tap to chat,
    // AND zero-expand voice via double-tap OR quick hold (320ms) so underlying screen stays visible!
    var startRawX = 0f
    var startRawY = 0f
    var lastRawX = 0f
    var startWinX = 0
    var startWinY = 0
    var downTime = 0L
    var lastTapUpTime = 0L
    var moved = false
    var longPressFired = false
    val touchSlop = (10 * density)
    val tuckThresholdY = (115 * density)

    val singleTapRunnable = Runnable {
      if (!moved && !longPressFired) {
        val st = handyApp.butlerState.value
        if (st == ButlerState.LISTENING || st == ButlerState.SPEAKING) {
          handyApp.stopVoiceNow()
          showVoiceCaptionPill.value = false
        } else {
          showExpandedChatOverlay()
        }
      }
    }

    val longPressRunnable = Runnable {
      if (!moved) {
        longPressFired = true
        showVoiceCaptionPill.value = true
        handyApp.startVoiceCapture()
      }
    }

    cv.setOnTouchListener { v, ev ->
      when (ev.actionMasked) {
        MotionEvent.ACTION_DOWN -> {
          startRawX = ev.rawX
          startRawY = ev.rawY
          lastRawX = ev.rawX
          startWinX = params.x
          startWinY = params.y
          downTime = System.currentTimeMillis()
          moved = false
          longPressFired = false
          dragTiltDegState.value = 0f
          v.removeCallbacks(singleTapRunnable)
          v.postDelayed(longPressRunnable, 320L)
          true
        }
        MotionEvent.ACTION_MOVE -> {
          val dx = ev.rawX - startRawX
          val dy = ev.rawY - startRawY
          val stepDx = ev.rawX - lastRawX
          lastRawX = ev.rawX
          if (!moved && (abs(dx) > touchSlop || abs(dy) > touchSlop)) {
            moved = true
            v.removeCallbacks(longPressRunnable)
            v.removeCallbacks(singleTapRunnable)
            draggingState.value = true
            showTuckZone()
          }
          if (moved) {
            params.x = (startWinX + dx.toInt()).coerceIn(0, dm.widthPixels - params.width)
            params.y = (startWinY + dy.toInt()).coerceIn(0, dm.heightPixels - params.height)
            dragTiltDegState.value = (dragTiltDegState.value * 0.55f + (stepDx / density) * 0.85f).coerceIn(-15f, 15f)
            hoveringTuckZone.value = ev.rawY < tuckThresholdY
            try { wm.updateViewLayout(v, params) } catch (_: Exception) {}
          }
          true
        }
        MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
          v.removeCallbacks(longPressRunnable)
          draggingState.value = false
          dragTiltDegState.value = 0f
          val shouldTuck = moved && ev.rawY < tuckThresholdY
          hoveringTuckZone.value = false
          removeTuckZone()

          if (shouldTuck) {
            tuckIntoNotificationBar()
          } else if (moved) {
            val mid = params.x + params.width / 2
            params.x = if (mid < dm.widthPixels / 2) (8 * density).toInt() else dm.widthPixels - params.width - (8 * density).toInt()
            handyApp.prefs.saveOrbPosition(params.x, params.y)
            try { wm.updateViewLayout(v, params) } catch (_: Exception) {}
          } else if (!longPressFired && System.currentTimeMillis() - downTime < 310L) {
            val now = System.currentTimeMillis()
            if (now - lastTapUpTime < 280L) {
              // Double-tap -> immediate zero-expand voice capture!
              lastTapUpTime = 0L
              v.removeCallbacks(singleTapRunnable)
              showVoiceCaptionPill.value = true
              handyApp.startVoiceCapture()
            } else {
              lastTapUpTime = now
              v.postDelayed(singleTapRunnable, 260L)
            }
          }
          true
        }
        else -> false
      }
    }

    orbView = cv
    try {
      wm.addView(cv, params)
    } catch (_: Exception) {
      orbView = null
    }
  }

  private fun showTuckZone() {
    if (tuckZoneView != null) return
    val dm = resources.displayMetrics
    val density = dm.density
    val params = WindowManager.LayoutParams(
      WindowManager.LayoutParams.WRAP_CONTENT,
      WindowManager.LayoutParams.WRAP_CONTENT,
      overlayType(),
      WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE,
      PixelFormat.TRANSLUCENT
    ).apply {
      gravity = Gravity.TOP or Gravity.CENTER_HORIZONTAL
      y = (36 * density).toInt()
    }

    val cv = ComposeView(this).apply {
      attachLifecycleOwners(this)
      setContent {
        val hot by hoveringTuckZone
        Row(
          modifier = Modifier
            .clip(RoundedCornerShape(999.dp))
            .background(if (hot) Color(0xEE0F766E) else Color(0xDD0B1120))
            .border(
              1.5.dp,
              if (hot) Color(0xFF38F5B8) else Color(0x8838BDF8),
              RoundedCornerShape(999.dp)
            )
            .padding(horizontal = 16.dp, vertical = 9.dp),
          verticalAlignment = Alignment.CenterVertically
        ) {
          Icon(
            Icons.Default.KeyboardArrowUp,
            contentDescription = null,
            tint = if (hot) Color(0xFF99FFD8) else Color(0xFF7DD3FC),
            modifier = Modifier.size(18.dp)
          )
          Spacer(Modifier.width(6.dp))
          Text(
            text = if (hot) "Release to tuck into Notification Bar" else "Swipe up to tuck away",
            color = Color.White,
            fontSize = 12.sp,
            fontWeight = FontWeight.SemiBold
          )
        }
      }
    }
    tuckZoneView = cv
    try { wm.addView(cv, params) } catch (_: Exception) { tuckZoneView = null }
  }

  private fun removeTuckZone() {
    tuckZoneView?.let {
      try { wm.removeView(it) } catch (_: Exception) {}
    }
    tuckZoneView = null
  }

  private fun showExpandedChatOverlay() {
    if (chatCardView != null) return
    removeOrbView()
    handyApp.setOverlayExpanded(true)

    val params = WindowManager.LayoutParams(
      WindowManager.LayoutParams.MATCH_PARENT,
      WindowManager.LayoutParams.MATCH_PARENT,
      overlayType(),
      0,
      PixelFormat.TRANSLUCENT
    ).apply {
      gravity = Gravity.BOTTOM or Gravity.CENTER_HORIZONTAL
      @Suppress("DEPRECATION")
      softInputMode = WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
        fitInsetsTypes = WindowInsets.Type.statusBars() or WindowInsets.Type.navigationBars() or WindowInsets.Type.ime()
      }
    }

    val imeBottomPxState = mutableStateOf(0)
    // Intercept Back key on the overlay container to collapse smoothly back to the floating micro-robot
    val container = object : FrameLayout(this) {
      override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        if (event.keyCode == KeyEvent.KEYCODE_BACK && event.action == KeyEvent.ACTION_UP) {
          hideExpandedChatOverlay()
          return true
        }
        return super.dispatchKeyEvent(event)
      }
    }
    attachLifecycleOwners(container)
    ViewCompat.setOnApplyWindowInsetsListener(container) { v, insets ->
      val imeBottom = insets.getInsets(WindowInsetsCompat.Type.ime()).bottom
      imeBottomPxState.value = imeBottom
      ViewCompat.onApplyWindowInsets(v, insets)
    }

    val cv = ComposeView(this).apply {
      attachLifecycleOwners(this)
      setContent {
        MaterialTheme(colorScheme = darkColorScheme(primary = Color(0xFF38BDF8))) {
          val focusManager = LocalFocusManager.current
          val imeBottomPx by imeBottomPxState
          val imeOpen = imeBottomPx > 0
          // Full-screen translucent scrim: tapping anywhere outside the floating chat card clears focus (closes Paste/Autofill popups) and collapses back to the robot!
          BoxWithConstraints(
            modifier = Modifier
              .fillMaxSize()
              .background(Color(0x5A020617))
              .statusBarsPadding()
              .navigationBarsPadding()
              .imePadding()
              .clickable(
                indication = null,
                interactionSource = remember { MutableInteractionSource() }
              ) {
                focusManager.clearFocus(force = true)
                hideExpandedChatOverlay()
              },
            contentAlignment = Alignment.BottomCenter
          ) {
            val compactForKeyboard = imeOpen || maxHeight < 520.dp
            Box(
              modifier = Modifier
                .fillMaxWidth(0.94f)
                .fillMaxHeight(if (compactForKeyboard) 0.92f else 0.64f)
                .padding(bottom = if (compactForKeyboard) 8.dp else 18.dp, top = if (compactForKeyboard) 8.dp else 12.dp)
                .clickable(
                  indication = null,
                  interactionSource = remember { MutableInteractionSource() }
                ) {
                  // Tapping empty area inside card clears text focus so Paste/Autofill toolbar dismisses cleanly!
                  focusManager.clearFocus(force = true)
                }
            ) {
              FloatingChatCard(
                app = handyApp,
                onCollapseToOrb = { hideExpandedChatOverlay() },
                onTuckToNotif = { tuckIntoNotificationBar() },
                onOpenFullApp = {
                  handyApp.requestOpenChatTab()
                  hideExpandedChatOverlay()
                  startActivity(Intent(this@FloatingButlerService, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                }
              )
            }
          }
        }
      }
    }
    container.addView(cv, FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT))

    chatCardView = container
    try {
      wm.addView(container, params)
    } catch (_: Exception) {
      chatCardView = null
      showOrb()
    }
  }

  private fun hideExpandedChatOverlay() {
    chatCardView?.let {
      try { wm.removeView(it) } catch (_: Exception) {}
    }
    chatCardView = null
    handyApp.setOverlayExpanded(false)
    if (!tuckedInNotif && Settings.canDrawOverlays(this)) {
      showOrb()
    }
  }

  private fun removeOrbView() {
    orbView?.let {
      try { wm.removeView(it) } catch (_: Exception) {}
    }
    orbView = null
  }

  private fun removeAllOverlayViews() {
    removeTuckZone()
    chatCardView?.let { try { wm.removeView(it) } catch (_: Exception) {} }
    chatCardView = null
    removeOrbView()
  }
}

@Composable
private fun FloatingChatCard(
  app: MrHandyApp,
  onCollapseToOrb: () -> Unit,
  onTuckToNotif: () -> Unit,
  onOpenFullApp: () -> Unit
) {
  val messages by app.messages.collectAsState()
  val state by app.butlerState.collectAsState()
  val audio by app.audioLevel.collectAsState()
  val status by app.statusLine.collectAsState()
  val target by app.target.collectAsState()
  val cfg by app.config.collectAsState()
  val approval by app.pendingApproval.collectAsState()
  val bridgeOnline by app.bridgeOnline.collectAsState()
  val liveTranscript by app.liveTranscript.collectAsState()
  val draft by app.chatDraft.collectAsState()
  val streamingReply by app.streamingReply.collectAsState()
  val speakingMsgId by app.speakingMessageId.collectAsState()
  val listState = rememberLazyListState()

  LaunchedEffect(messages.size, streamingReply?.second?.length ?: 0) {
    val total = messages.size + (if (streamingReply != null) 1 else 0)
    if (total > 0) listState.animateScrollToItem(total - 1)
  }

  Surface(
    modifier = Modifier
      .fillMaxSize()
      .border(1.dp, Color(0x38FFFFFF), RoundedCornerShape(22.dp)),
    shape = RoundedCornerShape(22.dp),
    color = Color(0xF60F172A)
  ) {
    Column(modifier = Modifier.fillMaxSize().padding(12.dp)) {
      // Top header: tap mini Mr. Handy to collapse right back into floating micro-robot!
      Row(
        modifier = Modifier.fillMaxWidth(),
        verticalAlignment = Alignment.CenterVertically
      ) {
        Box(
          modifier = Modifier
            .size(44.dp)
            .clip(CircleShape)
            .clickable { onCollapseToOrb() },
          contentAlignment = Alignment.Center
        ) {
          MrHandyAvatar(state = state, audioLevel = audio, theme = cfg.theme, modifier = Modifier.size(44.dp))
        }
        Spacer(Modifier.width(8.dp))
        Column(modifier = Modifier.weight(1f)) {
          Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            Text("Mr. Handy", color = Color.White, fontWeight = FontWeight.Bold, fontSize = 15.sp)
            Box(
              modifier = Modifier
                .size(8.dp)
                .clip(CircleShape)
                .background(if (bridgeOnline) Color(0xFF34D399) else Color(0xFFF59E0B))
            )
          }
          Text(status, color = Color(0xFF94A3B8), fontSize = 11.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        // Quick target pill
        Surface(
          shape = RoundedCornerShape(999.dp),
          color = Color(0x2838BDF8),
          modifier = Modifier.clickable {
            val next = when (target) {
              ExecutionTarget.AUTO -> ExecutionTarget.PHONE
              ExecutionTarget.PHONE -> ExecutionTarget.WINDOWS_PC
              ExecutionTarget.WINDOWS_PC -> ExecutionTarget.AUTO
            }
            app.setExecutionTarget(next)
          }
        ) {
          Text(
            text = target.label,
            color = Color(0xFF7DD3FC),
            fontSize = 11.sp,
            fontWeight = FontWeight.SemiBold,
            modifier = Modifier.padding(horizontal = 9.dp, vertical = 4.dp)
          )
        }
        IconButton(onClick = onOpenFullApp, modifier = Modifier.size(34.dp)) {
          Icon(Icons.Default.OpenInFull, contentDescription = "Open Full App", tint = Color(0xFFCBD5E1), modifier = Modifier.size(18.dp))
        }
        IconButton(onClick = onTuckToNotif, modifier = Modifier.size(34.dp)) {
          Icon(Icons.Default.KeyboardArrowUp, contentDescription = "Tuck to Notification Bar", tint = Color(0xFFCBD5E1), modifier = Modifier.size(20.dp))
        }
        IconButton(onClick = onCollapseToOrb, modifier = Modifier.size(34.dp)) {
          Icon(Icons.Default.Close, contentDescription = "Collapse to Robot", tint = Color(0xFFCBD5E1), modifier = Modifier.size(18.dp))
        }
      }

      // Inline Approval Banner if a sensitive action is waiting
      approval?.let { req ->
        Spacer(Modifier.height(6.dp))
        Column(
          modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(12.dp))
            .background(Color(0xFF2D210E))
            .border(1.dp, Color(0xFFF59E0B), RoundedCornerShape(12.dp))
            .padding(10.dp)
        ) {
          Text("Confirm Action (${req.target})", color = Color(0xFFFDE68A), fontWeight = FontWeight.Bold, fontSize = 12.sp)
          Text(req.summary, color = Color.White, fontSize = 12.sp)
          Spacer(Modifier.height(6.dp))
          Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Button(
              onClick = { app.resolveApproval(true) },
              colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF10B981)),
              modifier = Modifier.height(32.dp)
            ) { Text("Approve", fontSize = 12.sp) }
            OutlinedButton(
              onClick = { app.resolveApproval(false) },
              modifier = Modifier.height(32.dp)
            ) { Text("Deny", fontSize = 12.sp, color = Color.White) }
          }
        }
      }

      Spacer(Modifier.height(8.dp))

      // Chat Messages
      LazyColumn(
        state = listState,
        modifier = Modifier.weight(1f).fillMaxWidth(),
        verticalArrangement = Arrangement.spacedBy(8.dp)
      ) {
        items(messages, key = { it.id }) { msg ->
          val isUser = msg.role == "user"
          Box(
            modifier = Modifier.fillMaxWidth(),
            contentAlignment = if (isUser) Alignment.CenterEnd else Alignment.CenterStart
          ) {
            Column(
              modifier = Modifier
                .fillMaxWidth(0.88f)
                .clip(RoundedCornerShape(14.dp))
                .background(if (isUser) Color(0xFF2563EB) else Color(0xFF1B2336))
                .border(1.dp, if (isUser) Color(0x38FFFFFF) else Color(0x26FFFFFF), RoundedCornerShape(14.dp))
                .padding(horizontal = 11.dp, vertical = 8.dp)
            ) {
              Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
              ) {
                Text(
                  msg.source.ifBlank { if (isUser) "You" else "Mr. Handy" },
                  color = if (isUser) Color(0xFFDBEAFE) else Color(0xFF93C5FD),
                  fontSize = 10.sp,
                  fontWeight = FontWeight.Bold
                )
                if (!isUser) {
                  val isReplayingThis = state == ButlerState.SPEAKING && speakingMsgId == msg.id
                  IconButton(
                    onClick = {
                      if (isReplayingThis) app.stopVoiceNow()
                      else app.speakMessageText(msg.text, msg.id)
                    },
                    modifier = Modifier.size(20.dp)
                  ) {
                    Icon(
                      if (isReplayingThis) Icons.Default.Stop else Icons.AutoMirrored.Filled.VolumeUp,
                      contentDescription = "Speak reply",
                      tint = if (isReplayingThis) Color(0xFFF87171) else Color(0xFF94A3B8),
                      modifier = Modifier.size(13.dp)
                    )
                  }
                }
              }
              MarkdownText(msg.text, color = Color.White, fontSize = 13.sp, lineHeight = 18.sp)
            }
          }
        }
        streamingReply?.let { (src, partial) ->
          item(key = "streaming_live_overlay") {
            Box(modifier = Modifier.fillMaxWidth(), contentAlignment = Alignment.CenterStart) {
              Column(
                modifier = Modifier
                  .fillMaxWidth(0.88f)
                  .clip(RoundedCornerShape(14.dp))
                  .background(Color(0xFF151E32))
                  .border(1.dp, Color(0x5538BDF8), RoundedCornerShape(14.dp))
                  .padding(horizontal = 11.dp, vertical = 8.dp)
              ) {
                Text("$src • Streaming…", color = Color(0xFF7DD3FC), fontSize = 10.sp, fontWeight = FontWeight.Bold)
                MarkdownText(partial, color = Color.White, fontSize = 13.sp, lineHeight = 18.sp)
              }
            }
          }
        }
      }

      Spacer(Modifier.height(6.dp))

      // Live listening transcript banner
      if (state == ButlerState.LISTENING) {
        Row(
          modifier = Modifier
            .fillMaxWidth()
            .padding(bottom = 6.dp)
            .clip(RoundedCornerShape(10.dp))
            .background(Color(0x33EF4444))
            .border(1.dp, Color(0x88EF4444), RoundedCornerShape(10.dp))
            .padding(horizontal = 10.dp, vertical = 6.dp),
          verticalAlignment = Alignment.CenterVertically
        ) {
          Text(
            text = if (liveTranscript.isNotBlank()) "🎤 \"$liveTranscript\"" else "🎤 Listening… speak now",
            color = Color(0xFFFECACA),
            fontSize = 12.sp,
            fontWeight = FontWeight.Medium,
            maxLines = 2,
            overflow = TextOverflow.Ellipsis
          )
        }
      }

      // Input + Voice Bar
      Row(
        modifier = Modifier.fillMaxWidth(),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(6.dp)
      ) {
        val activeVoice = state == ButlerState.LISTENING || state == ButlerState.SPEAKING
        IconButton(
          onClick = { if (activeVoice) app.stopVoiceNow() else app.startVoiceCapture() },
          modifier = Modifier
            .size(42.dp)
            .clip(CircleShape)
            .background(if (activeVoice) Color(0xFFEF4444) else Color(0xFF0EA5E9))
        ) {
          Icon(
            if (activeVoice) Icons.Default.Stop else Icons.Default.Mic,
            contentDescription = "Voice",
            tint = Color.White
          )
        }

        OutlinedTextField(
          value = draft,
          onValueChange = { app.setChatDraft(it) },
          placeholder = { Text("Ask Mr. Handy…", fontSize = 13.sp) },
          singleLine = true,
          modifier = Modifier.weight(1f),
          colors = OutlinedTextFieldDefaults.colors(
            focusedBorderColor = Color(0xFF38BDF8),
            unfocusedBorderColor = Color(0x44FFFFFF),
            focusedTextColor = Color.White,
            unfocusedTextColor = Color.White
          ),
          shape = RoundedCornerShape(14.dp)
        )

        IconButton(
          onClick = {
            if (draft.isNotBlank()) {
              val toSend = draft
              app.setChatDraft("")
              app.sendUserPrompt(toSend, speakReply = cfg.autoSpeakTypedReplies)
            }
          },
          modifier = Modifier
            .size(42.dp)
            .clip(CircleShape)
            .background(Color(0xFF2563EB))
        ) {
          Icon(Icons.AutoMirrored.Filled.Send, contentDescription = "Send", tint = Color.White, modifier = Modifier.size(19.dp))
        }
      }
    }
  }
}
