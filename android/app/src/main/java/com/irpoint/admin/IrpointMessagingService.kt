package com.irpoint.admin

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import android.util.Log
import androidx.core.app.NotificationCompat
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage

class IrpointMessagingService : FirebaseMessagingService() {
  override fun onMessageReceived(message: RemoteMessage) {
    val title = message.notification?.title ?: "IRPoint"
    val body = message.notification?.body
      ?: message.data["message"]
      ?: "Notifikasi baru"

    showNotification(title, body)
  }

  override fun onNewToken(token: String) {
    Log.i("IRPoint", "FCM token: $token")
  }

  private fun showNotification(title: String, body: String) {
    val channelId = "IRPOINT_ALERTS"
    val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager

    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val channel = NotificationChannel(
        channelId,
        getString(R.string.channel_name),
        NotificationManager.IMPORTANCE_HIGH
      )
      channel.description = getString(R.string.channel_desc)
      manager.createNotificationChannel(channel)
    }

    val intent = Intent(this, MainActivity::class.java)
    val flags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    val pendingIntent = PendingIntent.getActivity(this, 0, intent, flags)

    val notification = NotificationCompat.Builder(this, channelId)
      .setSmallIcon(R.drawable.ic_notification)
      .setContentTitle(title)
      .setContentText(body)
      .setStyle(NotificationCompat.BigTextStyle().bigText(body))
      .setPriority(NotificationCompat.PRIORITY_HIGH)
      .setAutoCancel(true)
      .setContentIntent(pendingIntent)
      .build()

    manager.notify(System.currentTimeMillis().toInt(), notification)
  }
}
