package com.mrhandy.companion.automation

import android.app.Notification
import android.app.RemoteInput
import android.content.Intent
import android.os.Bundle
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import com.mrhandy.companion.data.ActiveNotification
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow

/**
 * Live Notification Listener Bridge:
 * Lets Mr. Handy read active notifications, dismiss them, or send confirmed inline replies
 * via Android's standard RemoteInput API (no root required).
 */
class HandyNotificationService : NotificationListenerService() {

  companion object {
    @Volatile
    var instance: HandyNotificationService? = null
      private set

    private val _connected = MutableStateFlow(false)
    val connected: StateFlow<Boolean> = _connected

    private val _notifications = MutableStateFlow<List<ActiveNotification>>(emptyList())
    val notifications: StateFlow<List<ActiveNotification>> = _notifications
  }

  override fun onListenerConnected() {
    super.onListenerConnected()
    instance = this
    _connected.value = true
    refreshList()
  }

  override fun onListenerDisconnected() {
    super.onListenerDisconnected()
    if (instance === this) instance = null
    _connected.value = false
  }

  override fun onNotificationPosted(sbn: StatusBarNotification?) {
    refreshList()
  }

  override fun onNotificationRemoved(sbn: StatusBarNotification?) {
    refreshList()
  }

  fun refreshList() {
    try {
      val pm = packageManager
      val active = activeNotifications ?: emptyArray()
      val mapped = active
        .filter { it.packageName != packageName }
        .mapNotNull { sbn ->
          val extras = sbn.notification?.extras ?: return@mapNotNull null
          val title = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString()?.trim().orEmpty()
          val text = (extras.getCharSequence(Notification.EXTRA_BIG_TEXT)
            ?: extras.getCharSequence(Notification.EXTRA_TEXT))?.toString()?.trim().orEmpty()
          if (title.isEmpty() && text.isEmpty()) return@mapNotNull null
          val appLabel = try {
            val ai = pm.getApplicationInfo(sbn.packageName, 0)
            pm.getApplicationLabel(ai).toString()
          } catch (_: Exception) {
            sbn.packageName
          }
          val canReply = sbn.notification?.actions?.any { act ->
            act.remoteInputs?.isNotEmpty() == true
          } == true
          ActiveNotification(
            key = sbn.key,
            packageName = sbn.packageName,
            appName = appLabel,
            title = title.take(100),
            text = text.take(240),
            postTime = sbn.postTime,
            canReply = canReply
          )
        }
        .sortedByDescending { it.postTime }
        .take(30)
      _notifications.value = mapped
    } catch (_: Exception) {
      // ignore
    }
  }

  fun dismissByKey(key: String): Boolean {
    return try {
      cancelNotification(key)
      refreshList()
      true
    } catch (_: Exception) {
      false
    }
  }

  fun replyToNotification(key: String, replyText: String): Pair<Boolean, String> {
    val sbn = activeNotifications?.firstOrNull { it.key == key }
      ?: return false to "Notification no longer active."
    val replyAction = sbn.notification?.actions?.firstOrNull { !it.remoteInputs.isNullOrEmpty() }
      ?: return false to "This notification does not support inline reply."
    val remoteInput = replyAction.remoteInputs.first()
    return try {
      val fillIn = Intent()
      val bundle = Bundle().apply { putCharSequence(remoteInput.resultKey, replyText) }
      RemoteInput.addResultsToIntent(arrayOf(remoteInput), fillIn, bundle)
      replyAction.actionIntent.send(this, 0, fillIn)
      true to "Replied to ${sbn.packageName}."
    } catch (e: Exception) {
      false to (e.message ?: "Reply failed")
    }
  }
}
