package com.mrhandy.companion.ui

import android.Manifest
import android.net.Uri
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.Chat
import androidx.compose.material.icons.automirrored.filled.HelpOutline
import androidx.compose.material.icons.automirrored.filled.Send
import androidx.compose.material.icons.automirrored.filled.VolumeUp
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.ContentCopy
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.Download
import androidx.compose.material.icons.filled.History
import androidx.compose.material.icons.filled.Key
import androidx.compose.material.icons.filled.Mic
import androidx.compose.material.icons.filled.PhoneAndroid
import androidx.compose.material.icons.filled.PictureInPictureAlt
import androidx.compose.material.icons.filled.QrCodeScanner
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material.icons.filled.Stop
import androidx.compose.material.icons.filled.SystemUpdate
import androidx.compose.material.icons.filled.UploadFile
import androidx.compose.material.icons.filled.Warning
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Slider
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.mrhandy.companion.BuildConfig
import com.mrhandy.companion.MrHandyApp
import com.mrhandy.companion.automation.HandyNotificationService
import com.mrhandy.companion.data.AppUpdateInfo
import com.mrhandy.companion.data.ButlerState
import com.mrhandy.companion.data.CommandPackToggles
import com.mrhandy.companion.data.ExecutionTarget
import com.mrhandy.companion.data.OfflineVoicePack
import com.mrhandy.companion.data.ProviderMode
import com.mrhandy.companion.data.ThemePalette
import com.mrhandy.companion.data.VoiceOutputMode
import com.mrhandy.companion.overlay.MrHandyAvatar
import kotlinx.coroutines.launch
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

private val HandyDarkBg = Color(0xFF090E1A)
private val HandySurface = Color(0xFF131B2E)
private val HandyAccent = Color(0xFF38BDF8)

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun MrHandyRootScreen(
  app: MrHandyApp,
  onToggleFloatingButler: (Boolean) -> Unit,
  onStopFloatingService: () -> Unit,
  onScanQrCode: ((String?, String?) -> Unit) -> Unit,
  onPickFileForPc: ((Uri?) -> Unit) -> Unit,
  onRequestRuntimePermissions: (Array<String>) -> Unit
) {
  val cfg by app.config.collectAsState()
  val state by app.butlerState.collectAsState()
  val audio by app.audioLevel.collectAsState()
  val statusLine by app.statusLine.collectAsState()
  val overlayActive by app.overlayActive.collectAsState()
  val bridgeOnline by app.bridgeOnline.collectAsState()
  val focusManager = LocalFocusManager.current

  var tabIndex by remember { mutableIntStateOf(0) }
  var showGuideDialog by remember { mutableStateOf(false) }
  val openChatTabEvent by app.openChatTabEvent.collectAsState()
  LaunchedEffect(openChatTabEvent) {
    if (openChatTabEvent > 0) tabIndex = 0
  }

  val accentColor = when (cfg.theme) {
    ThemePalette.EMERALD -> Color(0xFF3BE8B0)
    ThemePalette.NEBULA -> Color(0xFF6AA8FF)
    ThemePalette.SOLAR -> Color(0xFFFFB44D)
    ThemePalette.CRIMSON -> Color(0xFFFF6EA9)
    ThemePalette.SLATE -> Color(0xFF7DD3FC)
  }

  MaterialTheme(
    colorScheme = darkColorScheme(
      primary = accentColor,
      background = HandyDarkBg,
      surface = HandySurface,
      onBackground = Color(0xFFF1F5F9),
      onSurface = Color(0xFFF1F5F9)
    )
  ) {
    Scaffold(
      containerColor = HandyDarkBg,
      topBar = {
        TopAppBar(
          colors = TopAppBarDefaults.topAppBarColors(containerColor = Color(0xFF0E1526)),
          title = {
            Row(verticalAlignment = Alignment.CenterVertically) {
              MrHandyAvatar(
                state = state,
                audioLevel = audio,
                theme = cfg.theme,
                modifier = Modifier.size(40.dp)
              )
              Spacer(Modifier.width(8.dp))
              Column {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                  Text("Mr. Handy", fontWeight = FontWeight.Bold, fontSize = 16.sp, color = Color.White)
                  if (bridgeOnline) {
                    Surface(color = Color(0x3334D399), shape = RoundedCornerShape(999.dp)) {
                      Text(
                        "PC Linked",
                        color = Color(0xFF6EE7B7),
                        fontSize = 10.sp,
                        fontWeight = FontWeight.SemiBold,
                        modifier = Modifier.padding(horizontal = 6.dp, vertical = 2.dp)
                      )
                    }
                  }
                }
                Text(statusLine, fontSize = 11.sp, color = Color(0xFF94A3B8), maxLines = 1, overflow = TextOverflow.Ellipsis)
              }
            }
          },
          actions = {
            IconButton(
              onClick = { showGuideDialog = true },
              modifier = Modifier.size(36.dp)
            ) {
              Icon(
                Icons.AutoMirrored.Filled.HelpOutline,
                contentDescription = "Command Guide & How-To",
                tint = Color(0xFF7DD3FC),
                modifier = Modifier.size(21.dp)
              )
            }
            Surface(
              shape = RoundedCornerShape(999.dp),
              color = if (overlayActive) Color(0x3334D399) else Color(0x3338BDF8),
              modifier = Modifier
                .padding(end = 8.dp)
                .clickable { onToggleFloatingButler(!overlayActive) }
            ) {
              Row(
                modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp),
                verticalAlignment = Alignment.CenterVertically
              ) {
                Icon(
                  Icons.Default.PictureInPictureAlt,
                  contentDescription = null,
                  tint = if (overlayActive) Color(0xFF6EE7B7) else Color(0xFF7DD3FC),
                  modifier = Modifier.size(16.dp)
                )
                Spacer(Modifier.width(5.dp))
                Text(
                  text = if (overlayActive) "Tuck Robot" else "Float Robot",
                  color = Color.White,
                  fontSize = 11.sp,
                  fontWeight = FontWeight.SemiBold
                )
              }
            }
          }
        )
      },
      bottomBar = {
        NavigationBar(containerColor = Color(0xFF0E1526)) {
          NavigationBarItem(
            selected = tabIndex == 0,
            onClick = { tabIndex = 0 },
            icon = { Icon(Icons.AutoMirrored.Filled.Chat, contentDescription = null) },
            label = { Text("Chat", fontSize = 11.sp) }
          )
          NavigationBarItem(
            selected = tabIndex == 1,
            onClick = {
              app.refreshDeviceSnapshot()
              tabIndex = 1
            },
            icon = { Icon(Icons.Default.PhoneAndroid, contentDescription = null) },
            label = { Text("Device", fontSize = 11.sp) }
          )
          NavigationBarItem(
            selected = tabIndex == 2,
            onClick = { tabIndex = 2 },
            icon = { Icon(Icons.Default.History, contentDescription = null) },
            label = { Text("Activity", fontSize = 11.sp) }
          )
          NavigationBarItem(
            selected = tabIndex == 3,
            onClick = { tabIndex = 3 },
            icon = { Icon(Icons.Default.Settings, contentDescription = null) },
            label = { Text("Config", fontSize = 11.sp) }
          )
        }
      }
    ) { padding ->
      Box(
        modifier = Modifier
          .fillMaxSize()
          .padding(padding)
          .clickable(
            indication = null,
            interactionSource = remember { MutableInteractionSource() }
          ) {
            // Tapping outside text boxes immediately dismisses keyboard + Android Paste/Autofill toolbar!
            focusManager.clearFocus(force = true)
          }
      ) {
        when (tabIndex) {
          0 -> ConversationTab(app, onToggleFloatingButler, onScanQrCode)
          1 -> DeviceControlTab(app, onToggleFloatingButler, onStopFloatingService, onPickFileForPc, onRequestRuntimePermissions)
          2 -> AgentActivityTab(app)
          else -> ConfigurationTab(app, onScanQrCode)
        }
      }
      if (showGuideDialog) {
        CommandGuideDialog(
          onDismiss = { showGuideDialog = false },
          onRunExample = { cmd, target ->
            showGuideDialog = false
            app.setExecutionTarget(target)
            tabIndex = 0
            app.sendUserPrompt(cmd)
          }
        )
      }
    }
  }
}

// ==================== TAB 1: CONVERSATION ====================
@Composable
private fun ConversationTab(
  app: MrHandyApp,
  onToggleFloatingButler: (Boolean) -> Unit,
  onScanQrCode: ((String?, String?) -> Unit) -> Unit
) {
  val messages by app.messages.collectAsState()
  val state by app.butlerState.collectAsState()
  val target by app.target.collectAsState()
  val approval by app.pendingApproval.collectAsState()
  val liveTranscript by app.liveTranscript.collectAsState()
  val cfg by app.config.collectAsState()
  val perms by app.permissions.collectAsState()
  val clipboard = LocalClipboardManager.current
  val input by app.chatDraft.collectAsState()
  val streamingReply by app.streamingReply.collectAsState()
  var onboardingFeedback by remember { mutableStateOf("") }
  val listState = rememberLazyListState()

  LaunchedEffect(messages.size, streamingReply?.second?.length ?: 0) {
    val total = messages.size + (if (streamingReply != null) 1 else 0)
    if (total > 0) listState.animateScrollToItem(total - 1)
  }

  Column(modifier = Modifier.fillMaxSize().padding(horizontal = 12.dp, vertical = 8.dp)) {
    // Guided First-Run Onboarding Card (auto-hides once paired + overlay enabled, or when dismissed)
    val needsSetup = !cfg.onboardingDismissed && (!cfg.hasBridgeToken || !perms.overlayGranted)
    if (needsSetup) {
      Card(
        colors = CardDefaults.cardColors(containerColor = Color(0xFF102038)),
        shape = RoundedCornerShape(14.dp),
        modifier = Modifier
          .fillMaxWidth()
          .padding(bottom = 6.dp)
          .border(1.dp, Color(0x5538BDF8), RoundedCornerShape(14.dp))
      ) {
        Column(modifier = Modifier.padding(10.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
          Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
          ) {
            Text("Quick Setup Checklist", color = Color(0xFF7DD3FC), fontWeight = FontWeight.Bold, fontSize = 13.sp)
            Text(
              "Dismiss",
              color = Color(0xFF94A3B8),
              fontSize = 11.sp,
              modifier = Modifier.clickable { app.dismissOnboarding() }
            )
          }
          Row(horizontalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.horizontalScroll(rememberScrollState())) {
            if (!cfg.hasBridgeToken) {
              Button(
                onClick = {
                  onScanQrCode { raw, err ->
                    if (err != null) {
                      onboardingFeedback = err
                    } else if (raw != null) {
                      app.pairFromQrPayload(raw) { _, msg -> onboardingFeedback = msg }
                    }
                  }
                },
                modifier = Modifier.height(34.dp)
              ) {
                Icon(Icons.Default.QrCodeScanner, contentDescription = null, modifier = Modifier.size(16.dp))
                Spacer(Modifier.width(5.dp))
                Text("Scan PC QR Code", fontSize = 11.5.sp)
              }
            }
            if (!perms.overlayGranted) {
              OutlinedButton(
                onClick = { onToggleFloatingButler(true) },
                modifier = Modifier.height(34.dp)
              ) { Text("Enable Floating Robot", fontSize = 11.5.sp) }
            }
            if (!perms.accessibilityEnabled) {
              OutlinedButton(
                onClick = { app.executor.openAccessibilitySettings() },
                modifier = Modifier.height(34.dp)
              ) { Text("Enable Phone Control", fontSize = 11.5.sp) }
            }
          }
          if (onboardingFeedback.isNotBlank()) {
            Text(onboardingFeedback, color = Color(0xFF6EE7B7), fontSize = 11.sp)
          }
        }
      }
    }

    // Target switcher row
    Row(
      modifier = Modifier.fillMaxWidth(),
      horizontalArrangement = Arrangement.spacedBy(6.dp),
      verticalAlignment = Alignment.CenterVertically
    ) {
      ExecutionTarget.entries.forEach { t ->
        FilterChip(
          selected = target == t,
          onClick = { app.setExecutionTarget(t) },
          label = { Text(t.label, fontSize = 11.sp) }
        )
      }
      Spacer(Modifier.weight(1f))
      IconButton(onClick = { app.clearChat() }, modifier = Modifier.size(32.dp)) {
        Icon(Icons.Default.Delete, contentDescription = "Clear Chat", tint = Color(0xFF94A3B8), modifier = Modifier.size(18.dp))
      }
    }

    // Inline approval prompt
    approval?.let { req ->
      Card(
        colors = CardDefaults.cardColors(containerColor = Color(0xFF2E200D)),
        modifier = Modifier.fillMaxWidth().padding(vertical = 4.dp).border(1.dp, Color(0xFFF59E0B), RoundedCornerShape(12.dp))
      ) {
        Column(modifier = Modifier.padding(10.dp)) {
          Text("Confirmation Required (${req.target})", color = Color(0xFFFDE68A), fontWeight = FontWeight.Bold, fontSize = 12.sp)
          Text(req.summary, color = Color.White, fontSize = 12.sp)
          Spacer(Modifier.height(6.dp))
          Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Button(
              onClick = { app.resolveApproval(true) },
              colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF10B981))
            ) { Text("Approve") }
            OutlinedButton(onClick = { app.resolveApproval(false) }) { Text("Deny") }
          }
        }
      }
    }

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
              .clip(RoundedCornerShape(16.dp))
              .background(if (isUser) Color(0xFF2563EB) else HandySurface)
              .border(1.dp, if (isUser) Color(0x44FFFFFF) else Color(0x22FFFFFF), RoundedCornerShape(16.dp))
              .padding(12.dp)
          ) {
            Row(
              modifier = Modifier.fillMaxWidth(),
              horizontalArrangement = Arrangement.SpaceBetween,
              verticalAlignment = Alignment.CenterVertically
            ) {
              Text(
                msg.source.ifBlank { if (isUser) "You" else "Mr. Handy" },
                color = if (isUser) Color(0xFFDBEAFE) else Color(0xFF7DD3FC),
                fontSize = 10.sp,
                fontWeight = FontWeight.Bold
              )
              if (!isUser) {
                IconButton(
                  onClick = { clipboard.setText(AnnotatedString(msg.text)) },
                  modifier = Modifier.size(22.dp)
                ) {
                  Icon(Icons.Default.ContentCopy, contentDescription = "Copy", tint = Color(0xFF94A3B8), modifier = Modifier.size(14.dp))
                }
              }
            }
            Spacer(Modifier.height(3.dp))
            MarkdownText(msg.text, color = Color.White, fontSize = 13.5.sp, lineHeight = 19.sp)
          }
        }
      }
      streamingReply?.let { (src, partial) ->
        item(key = "streaming_live_main") {
          Box(modifier = Modifier.fillMaxWidth(), contentAlignment = Alignment.CenterStart) {
            Column(
              modifier = Modifier
                .fillMaxWidth(0.88f)
                .clip(RoundedCornerShape(16.dp))
                .background(HandySurface)
                .border(1.dp, Color(0x5538BDF8), RoundedCornerShape(16.dp))
                .padding(12.dp)
            ) {
              Text("$src • Streaming…", color = Color(0xFF7DD3FC), fontSize = 10.sp, fontWeight = FontWeight.Bold)
              Spacer(Modifier.height(3.dp))
              MarkdownText(partial, color = Color.White, fontSize = 13.5.sp, lineHeight = 19.sp)
            }
          }
        }
      }
    }

    // Quick Action Chips
    Row(
      modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(vertical = 6.dp),
      horizontalArrangement = Arrangement.spacedBy(6.dp)
    ) {
      listOf(
        "Look at my screen",
        "Weather",
        "Play Ott on Spotify",
        "Next alarm",
        "Calendar today",
        "Flashlight toggle",
        "Battery & storage",
        "Check notifications"
      ).forEach { chip ->
        Surface(
          shape = RoundedCornerShape(999.dp),
          color = HandySurface,
          modifier = Modifier
            .border(1.dp, Color(0x28FFFFFF), RoundedCornerShape(999.dp))
            .clickable { app.sendUserPrompt(chip) }
        ) {
          Text(chip, color = Color(0xFFE2E8F0), fontSize = 11.5.sp, modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp))
        }
      }
    }

    // Live Listening Transcript Banner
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
          text = if (liveTranscript.isNotBlank()) "🎤 \"$liveTranscript\"" else "🎤 Listening… speak clearly now",
          color = Color(0xFFFECACA),
          fontSize = 12.sp,
          fontWeight = FontWeight.Medium,
          maxLines = 2,
          overflow = TextOverflow.Ellipsis
        )
      }
    }

    // Composer Bar
    Row(
      modifier = Modifier.fillMaxWidth(),
      verticalAlignment = Alignment.CenterVertically,
      horizontalArrangement = Arrangement.spacedBy(8.dp)
    ) {
      val busyVoice = state == ButlerState.LISTENING || state == ButlerState.SPEAKING
      IconButton(
        onClick = { if (busyVoice) app.stopVoiceNow() else app.startVoiceCapture() },
        modifier = Modifier
          .size(46.dp)
          .clip(CircleShape)
          .background(if (busyVoice) Color(0xFFEF4444) else Color(0xFF0EA5E9))
      ) {
        Icon(if (busyVoice) Icons.Default.Stop else Icons.Default.Mic, contentDescription = "Voice", tint = Color.White)
      }

      OutlinedTextField(
        value = input,
        onValueChange = { app.setChatDraft(it) },
        placeholder = { Text("Ask Mr. Handy or control this phone…", fontSize = 13.sp) },
        singleLine = true,
        modifier = Modifier.weight(1f),
        shape = RoundedCornerShape(16.dp)
      )

      IconButton(
        onClick = {
          if (input.isNotBlank()) {
            val toSend = input
            app.setChatDraft("")
            app.sendUserPrompt(toSend, speakReply = app.config.value.autoSpeakTypedReplies)
          }
        },
        modifier = Modifier
          .size(46.dp)
          .clip(CircleShape)
          .background(Color(0xFF2563EB))
      ) {
        Icon(Icons.AutoMirrored.Filled.Send, contentDescription = "Send", tint = Color.White)
      }
    }
  }
}

// ==================== TAB 2: DEVICE CONTROL ====================
@Composable
private fun DeviceControlTab(
  app: MrHandyApp,
  onToggleFloatingButler: (Boolean) -> Unit,
  onStopFloatingService: () -> Unit,
  onPickFileForPc: ((Uri?) -> Unit) -> Unit,
  onRequestRuntimePermissions: (Array<String>) -> Unit
) {
  val health by app.health.collectAsState()
  val perms by app.permissions.collectAsState()
  val notifications by app.activeNotifications.collectAsState()
  val overlayActive by app.overlayActive.collectAsState()
  val bridgeFiles by app.bridgeFiles.collectAsState()
  val bridgeOnline by app.bridgeOnline.collectAsState()

  var brightnessSlider by remember(health.brightness) { mutableStateOf(health.brightness.toFloat()) }
  var volumeSlider by remember(health.mediaVolume) { mutableStateOf(health.mediaVolume.toFloat()) }
  var storageFolder by remember { mutableStateOf("Download") }
  var storageFiles by remember(storageFolder) { mutableStateOf(app.executor.listStorageFiles(storageFolder).second) }
  var fileBridgeStatus by remember { mutableStateOf("") }
  val apps = remember { app.executor.listLaunchableApps().take(16) }

  Column(
    modifier = Modifier
      .fillMaxSize()
      .verticalScroll(rememberScrollState())
      .padding(12.dp),
    verticalArrangement = Arrangement.spacedBy(12.dp)
  ) {
    // Device Health Card
    SectionCard("Device Health") {
      Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
        Column {
          Text(health.model.ifBlank { "Android Device" }, fontWeight = FontWeight.Bold, fontSize = 14.sp)
          Text(health.androidVersion, color = Color(0xFF94A3B8), fontSize = 12.sp)
        }
        IconButton(onClick = { app.refreshDeviceSnapshot() }) {
          Icon(Icons.Default.Refresh, contentDescription = "Refresh", tint = HandyAccent)
        }
      }
      Spacer(Modifier.height(6.dp))
      Text(
        "Battery: ${health.batteryPercent}%${if (health.isCharging) " (Charging)" else ""} • " +
          "Storage: ${String.format("%.1f", health.freeStorageGb)}/${String.format("%.1f", health.totalStorageGb)} GB free • " +
          "RAM: ${String.format("%.1f", health.availRamGb)}/${String.format("%.1f", health.totalRamGb)} GB avail",
        fontSize = 12.sp,
        color = Color(0xFFCBD5E1)
      )
    }

    // Floating Micro-Robot Controls
    SectionCard(
      title = "Floating Micro Mr. Handy",
      helpText = "Floats Mr. Handy over any Android app. He automatically hides while you are inside this full app and reappears on screen edge the moment you leave. Drag anywhere to edge-snap, tap to chat, tap outside to minimize, long-press to talk, or swipe up to tuck into the notification bar."
    ) {
      Text(
        "Auto-hides inside this full app and pops right back when you leave! Tap to expand chat, tap outside to minimize, swipe UP to tuck into the Notification Bar.",
        fontSize = 12.sp,
        color = Color(0xFF94A3B8)
      )
      Spacer(Modifier.height(8.dp))
      Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Button(onClick = { onToggleFloatingButler(!overlayActive) }) {
          Text(if (overlayActive) "Tuck to Notification Bar" else "Summon Floating Robot")
        }
        OutlinedButton(onClick = onStopFloatingService) {
          Text("Stop Service")
        }
      }
    }

    // Bidirectional File Bridge (Phone <-> Home PC)
    SectionCard(
      title = "PC ↔ Phone File Bridge",
      helpText = "Securely move files in either direction over your encrypted Companion Bridge. You can also share any photo, PDF, or file from any Android app using Android's Share menu -> Mr. Handy!"
    ) {
      Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
        Button(
          onClick = {
            onPickFileForPc { uri ->
              if (uri != null) {
                fileBridgeStatus = "Uploading to Home PC…"
                app.sendUriFileToHomePc(uri) { _, msg -> fileBridgeStatus = msg }
              }
            }
          },
          enabled = bridgeOnline
        ) {
          Icon(Icons.Default.UploadFile, contentDescription = null, modifier = Modifier.size(16.dp))
          Spacer(Modifier.width(6.dp))
          Text("Send File to PC", fontSize = 12.sp)
        }
        OutlinedButton(onClick = { app.refreshBridgeFiles() }) {
          Text("↻ Check Inbox", fontSize = 12.sp)
        }
      }
      if (!bridgeOnline) {
        Text(
          "Pair and connect to your Home PC in Config to transfer files.",
          fontSize = 11.sp,
          color = Color(0xFFFBBF24),
          modifier = Modifier.padding(top = 4.dp)
        )
      }
      if (fileBridgeStatus.isNotBlank()) {
        Text(fileBridgeStatus, fontSize = 11.5.sp, color = Color(0xFF6EE7B7), modifier = Modifier.padding(top = 4.dp))
      }
      if (bridgeFiles.isNotEmpty()) {
        Spacer(Modifier.height(6.dp))
        Text("Files sent from Home PC (${bridgeFiles.size}):", fontSize = 11.5.sp, color = Color(0xFF7DD3FC), fontWeight = FontWeight.SemiBold)
        bridgeFiles.take(8).forEach { f ->
          Row(
            modifier = Modifier.fillMaxWidth().padding(vertical = 3.dp),
            verticalAlignment = Alignment.CenterVertically
          ) {
            Column(modifier = Modifier.weight(1f)) {
              Text(f.filename, fontSize = 12.sp, color = Color.White, maxLines = 1, overflow = TextOverflow.Ellipsis)
              Text("${(f.sizeBytes / 1024).coerceAtLeast(1)} KB", fontSize = 10.5.sp, color = Color(0xFF94A3B8))
            }
            OutlinedButton(
              onClick = {
                fileBridgeStatus = "Downloading ${f.filename}…"
                app.downloadFileFromHomePc(f) { _, msg -> fileBridgeStatus = msg }
              },
              modifier = Modifier.height(32.dp)
            ) {
              Icon(Icons.Default.Download, contentDescription = null, modifier = Modifier.size(14.dp))
              Spacer(Modifier.width(4.dp))
              Text("Save", fontSize = 11.sp)
            }
          }
        }
      }
    }

    // Permission Health Checklist
    SectionCard("Non-Root Permission Health") {
      PermissionRow("Display Over Other Apps (Floating Robot)", perms.overlayGranted) {
        app.executor.openOverlayPermissionSettings()
      }
      PermissionRow("Accessibility Service (UI Tap/Swipe/Type)", perms.accessibilityEnabled) {
        app.executor.openAccessibilitySettings()
      }
      PermissionRow("Notification Access (Read & Reply)", perms.notificationAccessEnabled) {
        app.executor.openNotificationAccessSettings()
      }
      PermissionRow("Modify System Settings (Brightness)", perms.writeSettingsGranted) {
        app.executor.openWriteSettingsPermission()
      }
      PermissionRow("Contacts (Call & Text by Name)", perms.contactsGranted) {
        onRequestRuntimePermissions(arrayOf(Manifest.permission.READ_CONTACTS))
      }
      PermissionRow("Calendar (Read & Silent Create/Delete)", perms.calendarGranted) {
        onRequestRuntimePermissions(arrayOf(Manifest.permission.READ_CALENDAR, Manifest.permission.WRITE_CALENDAR))
      }
      PermissionRow("Location (Weather & Nearby Places)", perms.locationGranted) {
        onRequestRuntimePermissions(arrayOf(Manifest.permission.ACCESS_COARSE_LOCATION, Manifest.permission.ACCESS_FINE_LOCATION))
      }
      PermissionRow("SMS Inbox (Read Recent Texts)", perms.smsGranted) {
        onRequestRuntimePermissions(arrayOf(Manifest.permission.READ_SMS))
      }
      PermissionRow("All Files Access (/sdcard Browser)", perms.allFilesGranted) {
        app.executor.openAllFilesPermission()
      }
      Spacer(Modifier.height(4.dp))
      OutlinedButton(onClick = { app.executor.openAppDetailsSettings() }) {
        Text("Open App Info (Android 13+ Allow Restricted Settings)", fontSize = 11.5.sp)
      }
    }

    // Quick System Sliders & Panels
    SectionCard("Sound, Display & Connectivity") {
      Text("Brightness (${brightnessSlider.toInt()}/255)", fontSize = 12.sp)
      Slider(
        value = brightnessSlider,
        onValueChange = { brightnessSlider = it },
        onValueChangeFinished = { app.executor.setBrightness(brightnessSlider.toInt()) },
        valueRange = 10f..255f
      )
      Text("Media Volume (${volumeSlider.toInt()}/${health.mediaMaxVolume})", fontSize = 12.sp)
      Slider(
        value = volumeSlider,
        onValueChange = { volumeSlider = it },
        onValueChangeFinished = { app.executor.setMediaVolume(volumeSlider.toInt()) },
        valueRange = 0f..health.mediaMaxVolume.toFloat()
      )
      Row(horizontalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.horizontalScroll(rememberScrollState())) {
        listOf("wifi" to "Wi-Fi", "bluetooth" to "Bluetooth", "display" to "Display", "battery" to "Battery").forEach { (k, lbl) ->
          OutlinedButton(onClick = { app.executor.openSystemPanel(k) }) { Text(lbl, fontSize = 12.sp) }
        }
      }
    }

    // Quick App Launcher
    SectionCard("Quick Launch Apps (${apps.size})") {
      Row(
        modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
        horizontalArrangement = Arrangement.spacedBy(6.dp)
      ) {
        apps.forEach { item ->
          OutlinedButton(onClick = { app.executor.launchApp(item.packageName) }) {
            Text(item.label, fontSize = 11.5.sp, maxLines = 1)
          }
        }
      }
    }

    // Scoped Files Browser
    SectionCard("Storage Browser (/sdcard/$storageFolder)") {
      Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        listOf("Download", "Documents", "Pictures").forEach { dir ->
          FilterChip(
            selected = storageFolder == dir,
            onClick = {
              storageFolder = dir
              storageFiles = app.executor.listStorageFiles(dir).second
            },
            label = { Text(dir, fontSize = 11.sp) }
          )
        }
      }
      Spacer(Modifier.height(4.dp))
      if (storageFiles.isEmpty()) {
        Text("No files visible (or grant All Files Access above).", fontSize = 12.sp, color = Color(0xFF94A3B8))
      } else {
        storageFiles.take(10).forEach { f ->
          Text(
            "${if (f.isDirectory) "📁" else "📄"} ${f.name} (${f.length() / 1024} KB)",
            fontSize = 12.sp,
            color = Color(0xFFE2E8F0),
            modifier = Modifier.padding(vertical = 2.dp)
          )
        }
      }
    }

    // Live Notifications Feed
    SectionCard("Active Notifications (${notifications.size})") {
      if (notifications.isEmpty()) {
        Text("No active notifications captured yet.", fontSize = 12.sp, color = Color(0xFF94A3B8))
      } else {
        notifications.take(8).forEach { n ->
          Row(
            modifier = Modifier.fillMaxWidth().padding(vertical = 4.dp),
            verticalAlignment = Alignment.CenterVertically
          ) {
            Column(modifier = Modifier.weight(1f)) {
              Text("${n.appName} • ${n.title}", fontWeight = FontWeight.SemiBold, fontSize = 12.sp)
              Text(n.text, fontSize = 11.5.sp, color = Color(0xFF94A3B8), maxLines = 2, overflow = TextOverflow.Ellipsis)
            }
            OutlinedButton(onClick = { HandyNotificationService.instance?.dismissByKey(n.key) }) {
              Text("Dismiss", fontSize = 11.sp)
            }
          }
        }
      }
    }
  }
}

// ==================== TAB 3: AGENT ACTIVITY ====================
@Composable
private fun AgentActivityTab(app: MrHandyApp) {
  val logs by app.activityLog.collectAsState()
  val routines by app.routines.collectAsState()
  val bridgeOnline by app.bridgeOnline.collectAsState()
  val timeFmt = remember { SimpleDateFormat("HH:mm:ss", Locale.getDefault()) }

  Column(
    modifier = Modifier
      .fillMaxSize()
      .verticalScroll(rememberScrollState())
      .padding(12.dp),
    verticalArrangement = Arrangement.spacedBy(12.dp)
  ) {
    SectionCard("Cross-Device Bridge Status") {
      Text(
        if (bridgeOnline) "🟢 Connected live to Home Windows PC via WebSocket"
        else "⚪ Standalone Mobile Mode (Pair with Home PC in Config for Local Qwen4 + PC Control)",
        fontSize = 12.5.sp,
        color = if (bridgeOnline) Color(0xFF6EE7B7) else Color(0xFFCBD5E1)
      )
      if (routines.isNotEmpty()) {
        Spacer(Modifier.height(8.dp))
        Text("Synced Voice Routines (Tap to Run on Home PC):", fontSize = 11.5.sp, color = Color(0xFF94A3B8))
        Spacer(Modifier.height(4.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.horizontalScroll(rememberScrollState())) {
          routines.forEach { r ->
            OutlinedButton(onClick = {
              app.appScope.launch {
                val (ok, msg) = app.bridge.sendPcAction(r.trigger, kind = "routine")
                app.recordActivity("Routine: ${r.name}", "Home PC", if (ok) "ok" else "error", msg)
              }
            }) {
              Text("⚡ ${r.name}", fontSize = 11.5.sp)
            }
          }
        }
      }
    }

    SectionCard("Tool & Agent Execution History (${logs.size})") {
      if (logs.isEmpty()) {
        Text("No tool calls recorded yet — ask Mr. Handy to check battery, launch an app, or run a routine!", fontSize = 12.sp, color = Color(0xFF94A3B8))
      } else {
        logs.take(30).forEach { item ->
          val badgeColor = when (item.status) {
            "ok" -> Color(0xFF34D399)
            "denied" -> Color(0xFFFBBF24)
            "error" -> Color(0xFFF87171)
            else -> Color(0xFF38BDF8)
          }
          Column(
            modifier = Modifier
              .fillMaxWidth()
              .padding(vertical = 4.dp)
              .clip(RoundedCornerShape(10.dp))
              .background(Color(0xFF0C1324))
              .padding(9.dp)
          ) {
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
              Text("${item.title} (${item.target})", fontWeight = FontWeight.SemiBold, fontSize = 12.sp, color = Color.White)
              Text(
                "${item.status.uppercase()} • ${timeFmt.format(Date(item.timestampMs))}",
                fontSize = 10.sp,
                fontWeight = FontWeight.Bold,
                color = badgeColor
              )
            }
            if (item.detail.isNotBlank()) {
              Text(item.detail, fontSize = 11.5.sp, color = Color(0xFF94A3B8), maxLines = 3, overflow = TextOverflow.Ellipsis)
            }
            if (item.undoLabel.isNotBlank()) {
              Spacer(Modifier.height(6.dp))
              OutlinedButton(
                onClick = { app.runUndoAction(item) },
                modifier = Modifier.height(30.dp)
              ) {
                Text("↩ Undo: ${item.undoLabel}", fontSize = 11.sp)
              }
            }
          }
        }
      }
    }
  }
}

// ==================== TAB 4: CONFIGURATION ====================
@Composable
private fun ConfigurationTab(
  app: MrHandyApp,
  onScanQrCode: ((String?, String?) -> Unit) -> Unit
) {
  val cfg by app.config.collectAsState()
  val memories by app.memories.collectAsState()
  val profile by app.profile.collectAsState()

  var providerMode by remember(cfg) { mutableStateOf(cfg.providerMode) }
  var geminiModel by remember(cfg) { mutableStateOf(cfg.geminiModel) }
  var geminiThinkingLevel by remember(cfg) { mutableStateOf(cfg.geminiThinkingLevel) }
  var geminiKeyInput by remember { mutableStateOf("") }
  var orUrl by remember(cfg) { mutableStateOf(cfg.openRouterBaseUrl) }
  var orFast by remember(cfg) { mutableStateOf(cfg.openRouterFastModel) }
  var orSmart by remember(cfg) { mutableStateOf(cfg.openRouterSmartModel) }
  var orDesktop by remember(cfg) { mutableStateOf(cfg.openRouterDesktopModel) }
  var orVision by remember(cfg) { mutableStateOf(cfg.openRouterVisionModel) }
  var orSearch by remember(cfg) { mutableStateOf(cfg.openRouterSearchModel) }
  var orImage by remember(cfg) { mutableStateOf(cfg.openRouterImageModel) }
  var orKeyInput by remember { mutableStateOf("") }
  var voiceMode by remember(cfg) { mutableStateOf(cfg.voiceMode) }
  var preferredVoice by remember(cfg) { mutableStateOf(cfg.preferredTtsVoice) }
  var offlinePackId by remember(cfg) { mutableStateOf(cfg.offlineVoicePackId) }
  var kokoroSpeakerId by remember(cfg) { mutableIntStateOf(cfg.kokoroSpeakerId) }
  var voiceSpeed by remember(cfg) { mutableStateOf(cfg.voiceSpeed) }
  var voiceExpressiveness by remember(cfg) { mutableStateOf(cfg.voiceExpressiveness) }
  var autoSpeakTyped by remember(cfg) { mutableStateOf(cfg.autoSpeakTypedReplies) }
  var commandPacks by remember(cfg) { mutableStateOf(cfg.commandPacks) }
  var theme by remember(cfg) { mutableStateOf(cfg.theme) }
  var confirmDestructive by remember(cfg) { mutableStateOf(cfg.confirmDestructive) }
  var floatingSize by remember(cfg) { mutableStateOf(cfg.floatingSizeDp.toFloat()) }
  var githubRepo by remember(cfg) { mutableStateOf(cfg.githubRepo) }

  var bridgeUrlInput by remember(cfg) { mutableStateOf(cfg.bridgeUrl) }
  var bridgeLanInput by remember(cfg) { mutableStateOf(cfg.bridgeLanUrl) }
  var pairCodeInput by remember { mutableStateOf("") }
  var feedback by remember { mutableStateOf("") }

  var updateInfo by remember { mutableStateOf<AppUpdateInfo?>(null) }
  var updateProgress by remember { mutableIntStateOf(-1) }
  var modelMenuOpen by remember { mutableStateOf(false) }
  val britishVoices = remember { app.listBritishVoices() }
  val geminiPresets = listOf(
    "gemini-3.5-flash-lite" to "Auto Smart (3.5 Flash-Lite -> Hydrogen/Neon/Carbon)",
    "gemini-3.8-flash" to "Gemini 3.8 Flash (Fast & Capable)",
    "gemini-4-hydrogen" to "Gemini 4 Hydrogen (Coding & Reasoning)",
    "gemini-4-neon" to "Gemini 4 Neon (Frontier MCP & Tools)",
    "gemini-4-carbon" to "Gemini 4 Carbon (Deep Thinker — Slower/Pricier)"
  )

  Column(
    modifier = Modifier
      .fillMaxSize()
      .verticalScroll(rememberScrollState())
      .padding(12.dp),
    verticalArrangement = Arrangement.spacedBy(12.dp)
  ) {
    // Home PC Companion Pairing (QR Code + Dual LAN/Remote URLs + API Key Sync)
    SectionCard(
      title = "Pair with Home Windows PC (Companion Bridge)",
      helpText = "Connects your phone to your Home PC for bidirectional chat sync, memory sync, file transfers, PC controls, and $0 Local Qwen4. When you're home on Wi-Fi it automatically prefers your LAN URL; when away it switches to your Remote URL (Tailscale or Cloudflare Tunnel)."
    ) {
      Text(
        "Scan the QR code in Windows Settings -> Companion Bridge for instant setup (auto-fills Remote + Home Wi-Fi LAN URLs & syncs API keys into Android Keystore), or enter manually below.",
        fontSize = 11.5.sp,
        color = Color(0xFF94A3B8)
      )
      Spacer(Modifier.height(8.dp))
      Button(
        onClick = {
          onScanQrCode { raw, err ->
            if (err != null) {
              feedback = err
            } else if (raw != null) {
              app.pairFromQrPayload(raw) { _, msg -> feedback = msg }
            }
          }
        },
        modifier = Modifier.fillMaxWidth()
      ) {
        Icon(Icons.Default.QrCodeScanner, contentDescription = null, modifier = Modifier.size(18.dp))
        Spacer(Modifier.width(8.dp))
        Text("Scan Windows PC Pairing QR Code")
      }
      Spacer(Modifier.height(8.dp))
      OutlinedTextField(
        value = bridgeUrlInput,
        onValueChange = { bridgeUrlInput = it },
        label = { Text("Remote / Primary Bridge URL") },
        placeholder = { Text("https://xxxx.trycloudflare.com") },
        singleLine = true,
        modifier = Modifier.fillMaxWidth()
      )
      Spacer(Modifier.height(6.dp))
      OutlinedTextField(
        value = bridgeLanInput,
        onValueChange = { bridgeLanInput = it },
        label = { Text("Home Wi-Fi LAN URL (Auto-preferred when home)") },
        placeholder = { Text("http://192.168.0.96:17892") },
        singleLine = true,
        modifier = Modifier.fillMaxWidth()
      )
      Spacer(Modifier.height(6.dp))
      Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
        OutlinedTextField(
          value = pairCodeInput,
          onValueChange = { pairCodeInput = it.filter { ch -> ch.isDigit() }.take(6) },
          label = { Text("6-Digit Code") },
          singleLine = true,
          modifier = Modifier.weight(1f)
        )
        Button(onClick = {
          app.pairWithHomePc(bridgeUrlInput, pairCodeInput, lanFallback = bridgeLanInput) { ok, msg ->
            feedback = msg
            if (ok) pairCodeInput = ""
          }
        }) { Text("Pair") }
      }
      if (cfg.hasBridgeToken) {
        Spacer(Modifier.height(8.dp))
        Row(
          horizontalArrangement = Arrangement.spacedBy(8.dp),
          modifier = Modifier.horizontalScroll(rememberScrollState())
        ) {
          OutlinedButton(onClick = { app.syncNowWithHomePc { _, msg -> feedback = msg } }) {
            Text("↻ Sync Memory (${memories.size})")
          }
          OutlinedButton(onClick = { app.pullApiKeysFromHomePc { _, msg -> feedback = msg } }) {
            Icon(Icons.Default.Key, contentDescription = null, modifier = Modifier.size(15.dp))
            Spacer(Modifier.width(4.dp))
            Text("Pull API Keys from PC")
          }
        }
      }
      if (profile.location.isNotBlank() || profile.musicService.isNotBlank()) {
        Text(
          "Synced Profile: Location=${profile.location.ifBlank { "—" }} • Music=${profile.musicService.ifBlank { "—" }} • Units=${profile.units}",
          fontSize = 11.sp,
          color = Color(0xFF7DD3FC),
          modifier = Modifier.padding(top = 4.dp)
        )
      }
    }

    // Model Provider & Android Keystore Credentials
    SectionCard(
      title = "AI Provider & Android Keystore Keys",
      helpText = "Auto uses on-device fast commands ($0), then calls your saved Gemini or OpenRouter key directly (so your phone works even when your PC is off!), or routes to your Home PC. All keys are hardware-encrypted in Android Keystore."
    ) {
      Row(horizontalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.horizontalScroll(rememberScrollState())) {
        ProviderMode.entries.forEach { m ->
          FilterChip(selected = providerMode == m, onClick = { providerMode = m }, label = { Text(m.label, fontSize = 11.sp) })
        }
      }
      Spacer(Modifier.height(6.dp))
      val activePresetLabel = geminiPresets.firstOrNull { it.first == geminiModel }?.second ?: geminiModel
      Box(modifier = Modifier.fillMaxWidth()) {
        OutlinedButton(
          onClick = { modelMenuOpen = true },
          modifier = Modifier.fillMaxWidth()
        ) {
          Text(
            "Gemini Model: $activePresetLabel ▾",
            fontSize = 12.sp,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.weight(1f)
          )
        }
        DropdownMenu(
          expanded = modelMenuOpen,
          onDismissRequest = { modelMenuOpen = false }
        ) {
          geminiPresets.forEach { (id, label) ->
            DropdownMenuItem(
              text = { Text(label, fontSize = 12.5.sp) },
              onClick = {
                geminiModel = id
                modelMenuOpen = false
              }
            )
          }
        }
      }
      Spacer(Modifier.height(6.dp))
      Text("Gemini Thinking Speed (Flash / Everyday Chat):", fontSize = 11.sp, color = Color(0xFF94A3B8))
      Row(horizontalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.horizontalScroll(rememberScrollState())) {
        listOf("minimal" to "Minimal (Fastest)", "low" to "Low (Balanced)", "medium" to "Medium (Deeper)").forEach { (lvl, lbl) ->
          FilterChip(
            selected = geminiThinkingLevel == lvl,
            onClick = { geminiThinkingLevel = lvl },
            label = { Text(lbl, fontSize = 11.sp) }
          )
        }
      }
      Spacer(Modifier.height(6.dp))
      OutlinedTextField(
        value = geminiKeyInput,
        onValueChange = { geminiKeyInput = it },
        label = { Text(if (cfg.hasGeminiKey) "Gemini Key (Saved in Keystore ✓ — paste to replace)" else "Gemini API Key (Android Keystore)") },
        visualTransformation = PasswordVisualTransformation(),
        singleLine = true,
        modifier = Modifier.fillMaxWidth()
      )
      Spacer(Modifier.height(6.dp))
      OutlinedTextField(
        value = orFast,
        onValueChange = { orFast = it },
        label = { Text("OpenRouter Fast Model (Everyday Chat)") },
        singleLine = true,
        modifier = Modifier.fillMaxWidth()
      )
      Spacer(Modifier.height(6.dp))
      OutlinedTextField(
        value = orSmart,
        onValueChange = { orSmart = it },
        label = { Text("OpenRouter Smart Model (Reasoning & Code)") },
        singleLine = true,
        modifier = Modifier.fillMaxWidth()
      )
      Spacer(Modifier.height(6.dp))
      OutlinedTextField(
        value = orDesktop,
        onValueChange = { orDesktop = it },
        label = { Text("OpenRouter Desktop/MCP Model (Blank = Smart)") },
        singleLine = true,
        modifier = Modifier.fillMaxWidth()
      )
      Spacer(Modifier.height(6.dp))
      OutlinedTextField(
        value = orVision,
        onValueChange = { orVision = it },
        label = { Text("OpenRouter Vision Model (Blank = Smart)") },
        singleLine = true,
        modifier = Modifier.fillMaxWidth()
      )
      Spacer(Modifier.height(6.dp))
      OutlinedTextField(
        value = orSearch,
        onValueChange = { orSearch = it },
        label = { Text("OpenRouter Web Search Model (Blank = Fast)") },
        singleLine = true,
        modifier = Modifier.fillMaxWidth()
      )
      Spacer(Modifier.height(6.dp))
      OutlinedTextField(
        value = orImage,
        onValueChange = { orImage = it },
        label = { Text("OpenRouter Image Gen Model (Optional)") },
        singleLine = true,
        modifier = Modifier.fillMaxWidth()
      )
      Spacer(Modifier.height(6.dp))
      OutlinedTextField(
        value = orKeyInput,
        onValueChange = { orKeyInput = it },
        label = { Text(if (cfg.hasOpenRouterKey) "OpenRouter Key (Saved in Keystore ✓ — paste to replace)" else "OpenRouter API Key (Android Keystore)") },
        visualTransformation = PasswordVisualTransformation(),
        singleLine = true,
        modifier = Modifier.fillMaxWidth()
      )
    }

    // Voice, Appearance & Safety
    SectionCard(
      title = "Voice, Appearance & Safety",
      helpText = "Pick 'Home PC Neural Voice' when paired for Microsoft Edge / Piper British butler audio streamed from Windows, or pick a high-definition offline Android UK voice for standalone use."
    ) {
      Row(horizontalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.horizontalScroll(rememberScrollState())) {
        VoiceOutputMode.entries.forEach { vm ->
          FilterChip(selected = voiceMode == vm, onClick = { voiceMode = vm }, label = { Text(vm.label, fontSize = 11.sp) })
        }
      }
      if (voiceMode == VoiceOutputMode.ANDROID_NATIVE && britishVoices.isNotEmpty()) {
        Spacer(Modifier.height(6.dp))
        Text("Android HD British Voice (Auto picks best HD UK voice):", fontSize = 11.sp, color = Color(0xFF94A3B8))
        Row(horizontalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.horizontalScroll(rememberScrollState())) {
          FilterChip(
            selected = preferredVoice.isBlank(),
            onClick = { preferredVoice = "" },
            label = { Text("Auto Best UK HD", fontSize = 11.sp) }
          )
          britishVoices.take(8).forEach { v ->
            FilterChip(
              selected = preferredVoice == v.name,
              onClick = { preferredVoice = v.name },
              label = { Text(v.label, fontSize = 11.sp) }
            )
          }
        }
      }
      Spacer(Modifier.height(6.dp))
      Text("Speech Speed: ${String.format(Locale.US, "%.2fx", voiceSpeed)} (applies to Piper, Kokoro, Native & PC)", fontSize = 11.5.sp, color = Color(0xFFCBD5E1))
      Slider(value = voiceSpeed, onValueChange = { voiceSpeed = it }, valueRange = 0.85f..1.50f)
      Text("Piper Expressiveness / Intonation: ${String.format(Locale.US, "%.2f", voiceExpressiveness)}", fontSize = 11.5.sp, color = Color(0xFFCBD5E1))
      Slider(value = voiceExpressiveness, onValueChange = { voiceExpressiveness = it }, valueRange = 0.50f..0.95f)
      OutlinedButton(onClick = {
        app.previewVoice(
          mode = voiceMode,
          preferredVoiceName = preferredVoice,
          speed = voiceSpeed,
          expressiveness = voiceExpressiveness,
          offlinePackId = offlinePackId,
          kokoroSpeakerId = kokoroSpeakerId
        )
      }) {
        Icon(Icons.AutoMirrored.Filled.VolumeUp, contentDescription = null, modifier = Modifier.size(16.dp))
        Spacer(Modifier.width(6.dp))
        Text("Test Butler Voice", fontSize = 12.sp)
      }
      Spacer(Modifier.height(8.dp))

      // 100% Air-Gapped Offline British Neural Voice Pack Picker (Piper VITS & Kokoro-82M)
      val selectedPack = OfflineVoicePack.fromId(offlinePackId)
      var piperStatus by remember(offlinePackId) { mutableStateOf(app.voice.piper.getStatus(offlinePackId)) }
      var piperDownloading by remember { mutableStateOf(false) }
      var piperProgress by remember { mutableStateOf(0) }
      var piperStage by remember { mutableStateOf("") }

      Column(
        modifier = Modifier
          .fillMaxWidth()
          .clip(RoundedCornerShape(10.dp))
          .background(Color(0xFF0C1324))
          .border(1.dp, if (piperStatus.installed) Color(0x5534D399) else Color(0x28FFFFFF), RoundedCornerShape(10.dp))
          .padding(10.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp)
      ) {
        Row(
          modifier = Modifier.fillMaxWidth(),
          horizontalArrangement = Arrangement.SpaceBetween,
          verticalAlignment = Alignment.CenterVertically
        ) {
          Text("🎙 Offline British Neural Voice Packs", fontWeight = FontWeight.SemiBold, fontSize = 12.sp, color = Color.White)
          Text(
            if (piperStatus.installed) "Installed (${String.format(Locale.US, "%.1f", piperStatus.sizeMb)} MB)" else "Not installed",
            fontSize = 10.5.sp,
            color = if (piperStatus.installed) Color(0xFF6EE7B7) else Color(0xFF94A3B8)
          )
        }
        Row(horizontalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.horizontalScroll(rememberScrollState())) {
          OfflineVoicePack.entries.forEach { pack ->
            val shortLbl = when (pack) {
              OfflineVoicePack.PIPER_ALAN -> "Piper Alan (21 MB)"
              OfflineVoicePack.PIPER_NORTHERN -> "Piper Northern UK (21 MB)"
              OfflineVoicePack.PIPER_CORI -> "Piper Cori HD (28 MB)"
              OfflineVoicePack.KOKORO_BRITISH -> "Kokoro Butler ⭐ (~110 MB)"
            }
            FilterChip(
              selected = offlinePackId == pack.id,
              onClick = {
                offlinePackId = pack.id
                piperStatus = app.voice.piper.getStatus(pack.id)
              },
              label = { Text(shortLbl, fontSize = 11.sp) }
            )
          }
        }
        if (selectedPack.isKokoro) {
          Text("Kokoro British Speaker:", fontSize = 11.sp, color = Color(0xFF94A3B8))
          Row(horizontalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.horizontalScroll(rememberScrollState())) {
            listOf(
              9 to "George (Butler)",
              10 to "Lewis (UK Male)",
              7 to "Emma (UK Female)",
              8 to "Isabella (UK)",
              5 to "Adam (US)"
            ).forEach { (sid, lbl) ->
              FilterChip(
                selected = kokoroSpeakerId == sid,
                onClick = { kokoroSpeakerId = sid },
                label = { Text(lbl, fontSize = 11.sp) }
              )
            }
          }
        }
        Text(
          if (selectedPack.isKokoro)
            "Kokoro-82M delivers dramatically warmer, livelier British butler phrasing 100% offline on-device (same Sherpa-ONNX engine)."
          else
            "Lightweight ~${selectedPack.approxMb} MB Piper ONNX neural voice — ultra-fast offline speech even when Home PC is asleep.",
          fontSize = 11.sp,
          color = Color(0xFF94A3B8),
          lineHeight = 15.sp
        )
        if (piperDownloading) {
          LinearProgressIndicator(
            progress = { (piperProgress / 100f).coerceIn(0f, 1f) },
            modifier = Modifier.fillMaxWidth()
          )
          Text(piperStage.ifBlank { "Downloading ($piperProgress%)…" }, fontSize = 11.sp, color = Color(0xFF7DD3FC))
        } else if (piperStage.isNotBlank()) {
          Text(piperStage, fontSize = 11.sp, color = Color(0xFF93C5FD))
        }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
          if (!piperStatus.installed) {
            Button(
              enabled = !piperDownloading,
              onClick = {
                val targetId = selectedPack.id
                piperDownloading = true
                piperProgress = 0
                piperStage = "Starting download…"
                app.appScope.launch {
                  val (ok, msg) = app.voice.piper.downloadVoicePack(targetId) { pct, stage ->
                    app.appScope.launch {
                      piperProgress = pct
                      piperStage = stage
                    }
                  }
                  piperDownloading = false
                  piperStatus = app.voice.piper.getStatus(targetId)
                  piperStage = msg
                  if (ok) {
                    voiceMode = VoiceOutputMode.PIPER_OFFLINE
                    app.updateConfiguration(
                      cfg.copy(
                        voiceMode = VoiceOutputMode.PIPER_OFFLINE,
                        offlineVoicePackId = targetId,
                        kokoroSpeakerId = kokoroSpeakerId,
                        voiceSpeed = voiceSpeed,
                        voiceExpressiveness = voiceExpressiveness
                      )
                    )
                  }
                }
              }
            ) { Text("Download (~${selectedPack.approxMb} MB)", fontSize = 11.5.sp) }
          } else {
            OutlinedButton(onClick = {
              app.previewVoice(
                mode = VoiceOutputMode.PIPER_OFFLINE,
                preferredVoiceName = "",
                speed = voiceSpeed,
                expressiveness = voiceExpressiveness,
                offlinePackId = selectedPack.id,
                kokoroSpeakerId = kokoroSpeakerId
              )
            }) {
              Text("Test Voice", fontSize = 11.5.sp)
            }
            OutlinedButton(onClick = {
              app.voice.piper.deleteVoicePack(selectedPack.id)
              piperStatus = app.voice.piper.getStatus(selectedPack.id)
              piperStage = "Removed ${selectedPack.id}."
            }) {
              Text("Delete", fontSize = 11.5.sp, color = Color(0xFFFCA5A5))
            }
          }
        }
      }
      Spacer(Modifier.height(6.dp))
      Spacer(Modifier.height(6.dp))
      Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically
      ) {
        Text("Auto-speak typed replies (voice always speaks)", fontSize = 12.sp)
        Switch(checked = autoSpeakTyped, onCheckedChange = { autoSpeakTyped = it })
      }
      Spacer(Modifier.height(8.dp))
      Row(horizontalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.horizontalScroll(rememberScrollState())) {
        ThemePalette.entries.forEach { t ->
          FilterChip(selected = theme == t, onClick = { theme = t }, label = { Text(t.label, fontSize = 11.sp) })
        }
      }
      Spacer(Modifier.height(6.dp))
      Text("Floating Micro-Robot Size: ${floatingSize.toInt()} dp", fontSize = 12.sp)
      Slider(value = floatingSize, onValueChange = { floatingSize = it }, valueRange = 48f..84f)
      Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically
      ) {
        Text("Require confirmation for destructive/PC tools", fontSize = 12.5.sp)
        Switch(checked = confirmDestructive, onCheckedChange = { confirmDestructive = it })
      }
    }

    // Optional Per-Category Command Pack Toggles (Speed & Privacy)
    SectionCard(
      title = "Optional Command Packs",
      helpText = "Turn off any tool category you don't need—disabled packs skip both local fast-paths and AI tool schemas for faster responses."
    ) {
      Row(horizontalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.horizontalScroll(rememberScrollState())) {
        FilterChip(selected = commandPacks.mediaAudio, onClick = { commandPacks = commandPacks.copy(mediaAudio = !commandPacks.mediaAudio) }, label = { Text("Media & Audio", fontSize = 11.sp) })
        FilterChip(selected = commandPacks.timersAlarms, onClick = { commandPacks = commandPacks.copy(timersAlarms = !commandPacks.timersAlarms) }, label = { Text("Timers & Alarms", fontSize = 11.sp) })
        FilterChip(selected = commandPacks.appsWindows, onClick = { commandPacks = commandPacks.copy(appsWindows = !commandPacks.appsWindows) }, label = { Text("Apps & System", fontSize = 11.sp) })
        FilterChip(selected = commandPacks.filesStorage, onClick = { commandPacks = commandPacks.copy(filesStorage = !commandPacks.filesStorage) }, label = { Text("Files", fontSize = 11.sp) })
      }
      Spacer(Modifier.height(4.dp))
      Row(horizontalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.horizontalScroll(rememberScrollState())) {
        FilterChip(selected = commandPacks.uiAutomation, onClick = { commandPacks = commandPacks.copy(uiAutomation = !commandPacks.uiAutomation) }, label = { Text("UI Automation", fontSize = 11.sp) })
        FilterChip(selected = commandPacks.webSearch, onClick = { commandPacks = commandPacks.copy(webSearch = !commandPacks.webSearch) }, label = { Text("Web Search", fontSize = 11.sp) })
        FilterChip(selected = commandPacks.companionBridge, onClick = { commandPacks = commandPacks.copy(companionBridge = !commandPacks.companionBridge) }, label = { Text("Home PC Bridge", fontSize = 11.sp) })
      }
    }

    // In-App GitHub Releases Updater
    SectionCard(
      title = "App Updates (GitHub Releases)",
      helpText = "Checks your GitHub repository's Releases page for newer signed Mr. Handy Android APKs, verifies the SHA-256 checksum, and installs in-place while preserving your keys and permissions."
    ) {
      Text("Installed version: v${BuildConfig.VERSION_NAME} (code ${BuildConfig.VERSION_CODE})", fontSize = 12.sp, color = Color(0xFF94A3B8))
      Spacer(Modifier.height(6.dp))
      OutlinedTextField(
        value = githubRepo,
        onValueChange = { githubRepo = it },
        label = { Text("GitHub Repository (owner/repo)") },
        singleLine = true,
        modifier = Modifier.fillMaxWidth()
      )
      Spacer(Modifier.height(8.dp))
      Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
        OutlinedButton(onClick = {
          feedback = "Checking GitHub Releases…"
          app.checkForAppUpdate { info ->
            updateInfo = info
            feedback = when {
              !info.ok -> info.error
              info.updateAvailable -> "Update available: v${info.latestVersion}!"
              info.error.isNotBlank() -> info.error
              else -> "Mr. Handy is up to date (v${info.currentVersion})."
            }
          }
        }) {
          Icon(Icons.Default.SystemUpdate, contentDescription = null, modifier = Modifier.size(16.dp))
          Spacer(Modifier.width(6.dp))
          Text("Check for Updates", fontSize = 12.sp)
        }
        val avail = updateInfo
        if (avail != null && avail.updateAvailable && avail.apkDownloadUrl.isNotBlank()) {
          Button(onClick = {
            updateProgress = 0
            app.downloadAndInstallUpdate(
              avail,
              onProgress = { pct -> updateProgress = pct },
              onDone = { _, msg ->
                updateProgress = -1
                feedback = msg
              }
            )
          }) {
            Text(if (updateProgress >= 0) "Downloading $updateProgress%" else "Install v${avail.latestVersion}")
          }
        }
      }
    }

    if (feedback.isNotBlank()) {
      Text(feedback, color = Color(0xFF6EE7B7), fontSize = 12.sp, fontWeight = FontWeight.Medium)
    }

    Button(
      onClick = {
        app.updateConfiguration(
          updated = cfg.copy(
            providerMode = providerMode,
            geminiModel = geminiModel,
            geminiThinkingLevel = geminiThinkingLevel,
            openRouterBaseUrl = orUrl,
            openRouterFastModel = orFast,
            openRouterSmartModel = orSmart,
            openRouterDesktopModel = orDesktop,
            openRouterVisionModel = orVision,
            openRouterSearchModel = orSearch,
            openRouterImageModel = orImage,
            bridgeUrl = bridgeUrlInput.trim().trimEnd('/'),
            bridgeLanUrl = bridgeLanInput.trim().trimEnd('/'),
            voiceMode = voiceMode,
            preferredTtsVoice = preferredVoice,
            offlineVoicePackId = offlinePackId,
            kokoroSpeakerId = kokoroSpeakerId,
            voiceSpeed = voiceSpeed,
            voiceExpressiveness = voiceExpressiveness,
            autoSpeakTypedReplies = autoSpeakTyped,
            commandPacks = commandPacks,
            theme = theme,
            confirmDestructive = confirmDestructive,
            floatingSizeDp = floatingSize.toInt(),
            githubRepo = githubRepo.trim()
          ),
          newGeminiKey = geminiKeyInput.takeIf { it.isNotBlank() },
          newOpenRouterKey = orKeyInput.takeIf { it.isNotBlank() }
        )
        geminiKeyInput = ""
        orKeyInput = ""
        feedback = "Configuration saved securely!"
      },
      modifier = Modifier.fillMaxWidth()
    ) {
      Text("Save Configuration")
    }
  }
}

@Composable
private fun SectionCard(
  title: String,
  helpText: String? = null,
  content: @Composable () -> Unit
) {
  var showTip by remember { mutableStateOf(false) }
  Card(
    colors = CardDefaults.cardColors(containerColor = HandySurface),
    shape = RoundedCornerShape(16.dp),
    modifier = Modifier.fillMaxWidth().border(1.dp, Color(0x1EFFFFFF), RoundedCornerShape(16.dp))
  ) {
    Column(modifier = Modifier.padding(14.dp)) {
      Row(
        modifier = Modifier.fillMaxWidth(),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween
      ) {
        Text(title, fontWeight = FontWeight.Bold, fontSize = 14.sp, color = Color(0xFFE0F2FE), modifier = Modifier.weight(1f))
        if (!helpText.isNullOrBlank()) {
          IconButton(onClick = { showTip = true }, modifier = Modifier.size(26.dp)) {
            Icon(
              Icons.AutoMirrored.Filled.HelpOutline,
              contentDescription = "Help for $title",
              tint = Color(0xFF7DD3FC),
              modifier = Modifier.size(17.dp)
            )
          }
        }
      }
      Spacer(Modifier.height(8.dp))
      content()
    }
  }
  if (showTip && !helpText.isNullOrBlank()) {
    AlertDialog(
      onDismissRequest = { showTip = false },
      containerColor = Color(0xFF0F172A),
      title = { Text(title, color = Color(0xFF7DD3FC), fontWeight = FontWeight.Bold, fontSize = 16.sp) },
      text = { Text(helpText, color = Color(0xFFE2E8F0), fontSize = 13.sp, lineHeight = 19.sp) },
      confirmButton = {
        TextButton(onClick = { showTip = false }) { Text("Got it", color = Color(0xFF38BDF8)) }
      }
    )
  }
}

@Composable
private fun CommandGuideDialog(
  onDismiss: () -> Unit,
  onRunExample: (String, ExecutionTarget) -> Unit
) {
  val phoneCommands = listOf(
    "What are the season ratings for Severance?" to "Live web search (PC Google Search or standalone DuckDuckGo/Wiki)",
    "Look at my screen and summarize it" to "Non-root Android 11+ Screen Vision (Eye mode for phone!)",
    "What's the weather right now?" to "Instant $0 Open-Meteo weather using Profile or GPS location",
    "What's on my calendar tomorrow?" to "Reads your Android Calendar schedule",
    "Text Mom I'm on my way" to "Looks up Contacts by name and drafts SMS",
    "Read my recent text messages" to "Checks recent SMS inbox messages",
    "Remember I parked on Level 3B" to "Saves to Persistent Memory & syncs straight to your Home PC",
    "Play Ott on Spotify" to "Starts music playback directly in Spotify or YouTube Music",
    "Pause music / Next song" to "Controls active media playback instantly ($0)",
    "What is my next alarm?" to "Reads next scheduled alarm or opens your default Clock app",
    "Set a timer for 10 minutes" to "Starts a native countdown timer in your default Clock",
    "Navigate to nearest coffee shop" to "Launches turn-by-turn Google Maps directions",
    "Turn on flashlight" to "Toggles camera LED torch instantly ($0)",
    "Check notifications" to "Reads active notifications (and can inline-reply!)",
    "Battery & storage" to "Instant phone vitals, free storage, and RAM ($0)"
  )
  val pcCommands = listOf(
    "Check my PC system vitals" to "Reads Home PC CPU, RAM, and top processes",
    "Spawn a PC watcher for GPU deals on Slickdeals" to "Creates a real Background Agent/Watcher on your Home PC",
    "Pause music on my PC" to "Controls Windows media, volume, or launches PC apps",
    "Run Gaming Mode routine" to "Executes your Windows Voice Routines remotely",
    "Pin a note to my Workshop" to "Saves cards directly onto your Windows Workshop board",
    "Ask Local Qwen ($0)" to "Routes heavy prompts through your Home PC's GPU"
  )

  AlertDialog(
    onDismissRequest = onDismiss,
    containerColor = Color(0xFF0B1120),
    title = {
      Column {
        Text("Mr. Handy Command Guide", color = Color.White, fontWeight = FontWeight.Bold, fontSize = 17.sp)
        Text("Tap any example below to run it immediately!", color = Color(0xFF94A3B8), fontSize = 11.5.sp)
      }
    },
    text = {
      Column(
        modifier = Modifier
          .fillMaxWidth()
          .heightIn(max = 430.dp)
          .verticalScroll(rememberScrollState()),
        verticalArrangement = Arrangement.spacedBy(8.dp)
      ) {
        Text("📱 This Phone Commands", color = Color(0xFF7DD3FC), fontWeight = FontWeight.Bold, fontSize = 13.sp)
        phoneCommands.forEach { (cmd, desc) ->
          Column(
            modifier = Modifier
              .fillMaxWidth()
              .clip(RoundedCornerShape(10.dp))
              .background(Color(0xFF151E32))
              .clickable { onRunExample(cmd, ExecutionTarget.PHONE) }
              .padding(horizontal = 10.dp, vertical = 7.dp)
          ) {
            Text("“$cmd”", color = Color.White, fontWeight = FontWeight.SemiBold, fontSize = 12.5.sp)
            Text(desc, color = Color(0xFF94A3B8), fontSize = 11.sp)
          }
        }

        Spacer(Modifier.height(4.dp))
        Text("🖥️ Linked Home PC Commands", color = Color(0xFF6EE7B7), fontWeight = FontWeight.Bold, fontSize = 13.sp)
        pcCommands.forEach { (cmd, desc) ->
          Column(
            modifier = Modifier
              .fillMaxWidth()
              .clip(RoundedCornerShape(10.dp))
              .background(Color(0xFF151E32))
              .clickable { onRunExample(cmd, ExecutionTarget.WINDOWS_PC) }
              .padding(horizontal = 10.dp, vertical = 7.dp)
          ) {
            Text("“$cmd”", color = Color.White, fontWeight = FontWeight.SemiBold, fontSize = 12.5.sp)
            Text(desc, color = Color(0xFF94A3B8), fontSize = 11.sp)
          }
        }

        Spacer(Modifier.height(4.dp))
        Text("🤖 Floating Robot & File Bridge", color = Color(0xFFFDE68A), fontWeight = FontWeight.Bold, fontSize = 13.sp)
        Text(
          "• Tap robot -> Expand floating chat (tap outside or Back to minimize)\n" +
            "• Long-press robot -> Instant Push-to-Talk voice\n" +
            "• Swipe UP -> Tuck neatly into Notification Bar\n" +
            "• Auto-hides while inside this full app and reappears when you leave\n" +
            "• Share any photo/PDF from any Android app -> Mr. Handy to send straight to your PC's Downloads\\MrHandy-Inbox!",
          color = Color(0xFFCBD5E1),
          fontSize = 11.5.sp,
          lineHeight = 17.sp
        )
      }
    },
    confirmButton = {
      TextButton(onClick = onDismiss) { Text("Close", color = Color(0xFF38BDF8)) }
    }
  )
}

@Composable
private fun PermissionRow(label: String, granted: Boolean, onFix: () -> Unit) {
  Row(
    modifier = Modifier.fillMaxWidth().padding(vertical = 4.dp),
    verticalAlignment = Alignment.CenterVertically
  ) {
    Icon(
      if (granted) Icons.Default.CheckCircle else Icons.Default.Warning,
      contentDescription = null,
      tint = if (granted) Color(0xFF34D399) else Color(0xFFFBBF24),
      modifier = Modifier.size(18.dp)
    )
    Spacer(Modifier.width(8.dp))
    Text(label, fontSize = 12.sp, color = Color.White, modifier = Modifier.weight(1f))
    if (!granted) {
      OutlinedButton(onClick = onFix, modifier = Modifier.height(30.dp)) {
        Text("Enable", fontSize = 11.sp)
      }
    } else {
      Text("Ready", fontSize = 11.sp, color = Color(0xFF6EE7B7), fontWeight = FontWeight.SemiBold)
    }
  }
}
