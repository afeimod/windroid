package com.anwindmusic.music

import android.app.NotificationManager
import android.app.Service
import android.content.Context
import android.content.Intent
import android.os.IBinder

/** Removes playback notifications left by earlier versions; desktop playback has no Android service. */
object PlaybackServiceController {
    fun clearLegacyPlayback(context: Context) {
        context.stopService(Intent(context, PlaybackService::class.java))
        (context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager).cancel(10086)
    }
}

/** Compatibility endpoint for old service intents. It never starts playback or posts a notification. */
class PlaybackService : Service() {
    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        stopForeground(STOP_FOREGROUND_REMOVE)
        (getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager).cancel(10086)
        stopSelf()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        stopSelf(startId)
        return START_NOT_STICKY
    }
}
