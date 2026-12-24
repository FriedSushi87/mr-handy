package com.mrhandy.companion.overlay

import android.app.PendingIntent
import android.content.Intent
import android.os.Build
import android.provider.Settings
import android.service.quicksettings.Tile
import android.service.quicksettings.TileService
import androidx.core.content.ContextCompat
import androidx.core.service.quicksettings.PendingIntentActivityWrapper
import androidx.core.service.quicksettings.TileServiceCompat
import com.mrhandy.companion.MainActivity
import com.mrhandy.companion.MrHandyApp

/**
 * Android Quick Settings Tile (in pull-down Notification Shade):
 * Lets the user summon or tuck away the floating Mr. Handy micro-robot from ANY app in one swipe!
 */
class HandyTileService : TileService() {

  override fun onStartListening() {
    super.onStartListening()
    syncTileState()
  }

  override fun onClick() {
    super.onClick()
    val app = application as? MrHandyApp ?: return
    if (!Settings.canDrawOverlays(this)) {
      val intent = Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      val wrapper = PendingIntentActivityWrapper(
        this,
        0,
        intent,
        PendingIntent.FLAG_UPDATE_CURRENT,
        false
      )
      TileServiceCompat.startActivityAndCollapse(this, wrapper)
      return
    }

    val isRunning = app.overlayActive.value
    val svcIntent = Intent(this, FloatingButlerService::class.java).apply {
      action = if (isRunning) FloatingButlerService.ACTION_TUCK else FloatingButlerService.ACTION_SHOW
    }
    ContextCompat.startForegroundService(this, svcIntent)
    syncTileState(!isRunning)
  }

  private fun syncTileState(forceActive: Boolean? = null) {
    val tile = qsTile ?: return
    val app = application as? MrHandyApp
    val active = forceActive ?: (app?.overlayActive?.value == true)
    tile.state = if (active) Tile.STATE_ACTIVE else Tile.STATE_INACTIVE
    tile.label = "Mr. Handy"
    if (Build.VERSION.SDK_INT >= 29) {
      tile.subtitle = if (active) "Floating" else "Tucked"
    }
    tile.updateTile()
  }
}
