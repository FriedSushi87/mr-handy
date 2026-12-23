package com.mrhandy.companion

import android.Manifest
import android.app.AlertDialog
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.ContextCompat
import com.google.mlkit.vision.barcode.common.Barcode
import com.google.mlkit.vision.codescanner.GmsBarcodeScannerOptions
import com.google.mlkit.vision.codescanner.GmsBarcodeScanning
import com.mrhandy.companion.overlay.FloatingButlerService
import com.mrhandy.companion.ui.MrHandyRootScreen

class MainActivity : ComponentActivity() {

  private var pendingFilePickCallback: ((Uri?) -> Unit)? = null

  private val permLauncher = registerForActivityResult(
    ActivityResultContracts.RequestMultiplePermissions()
  ) {
    (application as? MrHandyApp)?.refreshDeviceSnapshot()
  }

  private val filePickerLauncher = registerForActivityResult(
    ActivityResultContracts.OpenDocument()
  ) { uri ->
    pendingFilePickCallback?.invoke(uri)
    pendingFilePickCallback = null
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    val handyApp = application as MrHandyApp

    val toRequest = mutableListOf(Manifest.permission.RECORD_AUDIO)
    if (Build.VERSION.SDK_INT >= 33) {
      toRequest.add(Manifest.permission.POST_NOTIFICATIONS)
    }
    permLauncher.launch(toRequest.toTypedArray())

    handleIncomingIntent(intent, handyApp)

    setContent {
      MrHandyRootScreen(
        app = handyApp,
        onToggleFloatingButler = { enable ->
          if (enable) {
            if (!Settings.canDrawOverlays(this)) {
              handyApp.executor.openOverlayPermissionSettings()
            } else {
              val intent = Intent(this, FloatingButlerService::class.java).apply {
                action = FloatingButlerService.ACTION_SHOW
              }
              ContextCompat.startForegroundService(this, intent)
              Toast.makeText(this, "Floating Mr. Handy ready — he appears whenever you leave this app!", Toast.LENGTH_SHORT).show()
            }
          } else {
            val intent = Intent(this, FloatingButlerService::class.java).apply {
              action = FloatingButlerService.ACTION_TUCK
            }
            ContextCompat.startForegroundService(this, intent)
          }
        },
        onStopFloatingService = {
          val intent = Intent(this, FloatingButlerService::class.java).apply {
            action = FloatingButlerService.ACTION_STOP
          }
          startService(intent)
        },
        onScanQrCode = { onResult ->
          launchQrScanner(onResult)
        },
        onPickFileForPc = { onPicked ->
          pendingFilePickCallback = onPicked
          filePickerLauncher.launch(arrayOf("*/*"))
        },
        onRequestRuntimePermissions = { perms ->
          permLauncher.launch(perms)
        }
      )
    }
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    (application as? MrHandyApp)?.let { handleIncomingIntent(intent, it) }
  }

  @Suppress("DEPRECATION")
  private fun handleIncomingIntent(intent: Intent?, handyApp: MrHandyApp) {
    if (intent == null) return
    if (intent.action == Intent.ACTION_ASSIST) {
      handyApp.startVoiceCapture()
      return
    }
    val data = intent.data
    if (data != null && data.scheme.equals("mrhandy", ignoreCase = true) && data.host.equals("pair", ignoreCase = true)) {
      val targetUrl = data.getQueryParameter("url").orEmpty().ifBlank { "unknown server" }
      AlertDialog.Builder(this)
        .setTitle("Confirm Home PC Pairing")
        .setMessage("Pair Mr. Handy with:\n$targetUrl\n\nOnly approve if you generated this pairing link yourself.")
        .setPositiveButton("Pair") { _, _ ->
          handyApp.pairFromQrPayload(data.toString()) { _, msg ->
            Toast.makeText(this, msg, Toast.LENGTH_LONG).show()
          }
        }
        .setNegativeButton("Cancel", null)
        .show()
      return
    }

    if (intent.action == Intent.ACTION_SEND) {
      val streamUri = if (Build.VERSION.SDK_INT >= 33) {
        intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java)
      } else {
        intent.getParcelableExtra(Intent.EXTRA_STREAM)
      }
      if (streamUri != null) {
        Toast.makeText(this, "Sending shared file to Home PC…", Toast.LENGTH_SHORT).show()
        handyApp.sendUriFileToHomePc(streamUri) { _, msg ->
          Toast.makeText(this, msg, Toast.LENGTH_LONG).show()
        }
      } else {
        val sharedText = intent.getStringExtra(Intent.EXTRA_TEXT)?.trim().orEmpty()
        if (sharedText.isNotEmpty()) {
          handyApp.sendUserPrompt(sharedText, speakReply = false)
        }
      }
    }
  }

  private fun launchQrScanner(onResult: (String?, String?) -> Unit) {
    try {
      val opts = GmsBarcodeScannerOptions.Builder()
        .setBarcodeFormats(Barcode.FORMAT_QR_CODE)
        .enableAutoZoom()
        .build()
      val scanner = GmsBarcodeScanning.getClient(this, opts)
      scanner.startScan()
        .addOnSuccessListener { barcode ->
          val raw = barcode.rawValue.orEmpty().trim()
          if (raw.isNotBlank()) onResult(raw, null)
          else onResult(null, "Empty QR code.")
        }
        .addOnCanceledListener {
          onResult(null, null)
        }
        .addOnFailureListener { e ->
          onResult(null, "QR scanner unavailable (${e.message ?: "use manual code"}). Paste link or enter code below.")
        }
    } catch (e: Exception) {
      onResult(null, "QR scanner unavailable (${e.message}). Enter URL + 6-digit code below.")
    }
  }

  override fun onResume() {
    super.onResume()
    val handyApp = application as? MrHandyApp ?: return
    handyApp.refreshDeviceSnapshot()
    // Auto-hide the floating micro-robot while inside the full Mr. Handy app so it doesn't clutter the UI
    if (handyApp.overlayActive.value) {
      try {
        startService(Intent(this, FloatingButlerService::class.java).apply {
          action = FloatingButlerService.ACTION_PAUSE_FOR_APP
        })
      } catch (_: Exception) {}
    }
  }

  override fun onPause() {
    super.onPause()
    val handyApp = application as? MrHandyApp ?: return
    // Automatically pop Mr. Handy right back onto screen edge when leaving the full app!
    if (handyApp.overlayActive.value) {
      try {
        startService(Intent(this, FloatingButlerService::class.java).apply {
          action = FloatingButlerService.ACTION_RESUME_FROM_APP
        })
      } catch (_: Exception) {}
    }
  }
}
