package com.winoid.desktop

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.telecom.Call
import android.telecom.CallAudioState
import android.telecom.InCallService
import android.telecom.VideoProfile
import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID

/** Telecom binds only after the user grants the default dialer role. All state comes from real Calls. */
class DesktopCallService : InCallService() {
    class Failure(val code: String) : Exception(code)
    private val callbacks = mutableMapOf<Call, Call.Callback>()
    override fun onCreate() { super.onCreate(); instance = this }
    override fun onCallAdded(call: Call) {
        super.onCallAdded(call)
        liveCalls[UUID.randomUUID().toString()] = call
        val callback = object : Call.Callback() {
            override fun onStateChanged(call: Call, state: Int) { updateNotification() }
            override fun onDetailsChanged(call: Call, details: Call.Details) { updateNotification() }
        }
        callbacks[call] = callback; call.registerCallback(callback)
        updateNotification()
        if (call.state == Call.STATE_RINGING) onIncomingCall?.invoke()
    }
    override fun onCallRemoved(call: Call) {
        callbacks.remove(call)?.let(call::unregisterCallback)
        liveCalls.entries.removeAll { it.value === call }
        updateNotification(); super.onCallRemoved(call)
    }
    @Deprecated("Platform legacy audio state callback remains supported for minSdk 26")
    override fun onCallAudioStateChanged(audioState: CallAudioState) { super.onCallAudioStateChanged(audioState); audio = audioState; updateNotification() }
    override fun onDestroy() {
        callbacks.forEach { (call, cb) -> call.unregisterCallback(cb) }; callbacks.clear()
        if (instance === this) { instance = null; liveCalls.clear(); audio = null }
        getSystemService(NotificationManager::class.java)?.cancel(NOTIFICATION_ID)
        super.onDestroy()
    }
    private fun updateNotification() {
        val manager = getSystemService(NotificationManager::class.java) ?: return
        if (liveCalls.isEmpty()) { manager.cancel(NOTIFICATION_ID); return }
        manager.createNotificationChannel(NotificationChannel(CHANNEL, "winoid 通话", NotificationManager.IMPORTANCE_HIGH))
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return
        val selected = liveCalls.entries.firstOrNull { it.value.state == Call.STATE_RINGING } ?: liveCalls.entries.last()
        val call = selected.value
        val open = PendingIntent.getActivity(this, 61, Intent(this, MainActivity::class.java).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP); putExtra("phoneUi", true)
        }, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        val n = Notification.Builder(this, CHANNEL).setSmallIcon(android.R.drawable.sym_action_call)
            .setContentTitle(if (call.state == Call.STATE_RINGING) "winoid 来电" else "winoid 通话")
            .setContentText(call.details?.handle?.schemeSpecificPart ?: "未知号码")
            .setCategory(Notification.CATEGORY_CALL).setOngoing(call.state != Call.STATE_DISCONNECTED).setContentIntent(open)
            .setVisibility(Notification.VISIBILITY_PRIVATE)
        fun action(command: String) = PendingIntent.getBroadcast(this, 0, Intent(this, CallActionReceiver::class.java).apply {
            data = android.net.Uri.parse("winoid-call://${selected.key}/$command"); putExtra("id", selected.key); putExtra("command", command)
        }, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        if (call.state == Call.STATE_RINGING) n.addAction(Notification.Action.Builder(null, "接听", action("answer")).build())
        n.addAction(Notification.Action.Builder(null, if (call.state == Call.STATE_RINGING) "拒接" else "挂断", action(if (call.state == Call.STATE_RINGING) "reject" else "disconnect")).build())
        if (call.state == Call.STATE_RINGING && (Build.VERSION.SDK_INT < 34 || manager.canUseFullScreenIntent())) n.setFullScreenIntent(open, true)
        manager.notify(NOTIFICATION_ID, n.build())
    }
    companion object {
        private const val CHANNEL = "winoid-calls"
        private const val NOTIFICATION_ID = 2601
        var onIncomingCall: (() -> Unit)? = null
        fun notificationsAvailable(context: Context): Boolean {
            val manager = context.getSystemService(NotificationManager::class.java) ?: return false
            if (!manager.areNotificationsEnabled()) return false
            if (Build.VERSION.SDK_INT >= 33 && context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return false
            return manager.getNotificationChannel(CHANNEL)?.importance != NotificationManager.IMPORTANCE_NONE
        }
        private var instance: DesktopCallService? = null
        private val liveCalls = linkedMapOf<String, Call>()
        private var audio: CallAudioState? = null
        fun snapshot(): JSONObject {
            val out = JSONArray()
            liveCalls.forEach { (id, call) ->
                val details = call.details
                val state = call.state
                val active = state == Call.STATE_ACTIVE
                out.put(JSONObject().put("id", id).put("number", details?.handle?.schemeSpecificPart ?: "")
                    .put("state", when (state) {
                        Call.STATE_NEW -> "new"; Call.STATE_CONNECTING -> "connecting"; Call.STATE_DIALING -> "dialing"; Call.STATE_RINGING -> "ringing"
                        Call.STATE_ACTIVE -> "active"; Call.STATE_HOLDING -> "holding"; Call.STATE_DISCONNECTED -> "disconnected"; Call.STATE_DISCONNECTING -> "disconnecting"; else -> "unknown"
                    }).put("canAnswer", state == Call.STATE_RINGING).put("canHangup", state != Call.STATE_DISCONNECTED && state != Call.STATE_DISCONNECTING)
                    .put("canHold", details?.can(Call.Details.CAPABILITY_HOLD) == true && (active || state == Call.STATE_HOLDING))
                    .put("canMute", details?.can(Call.Details.CAPABILITY_MUTE) == true && active)
                    .put("muted", audio?.isMuted ?: false).put("speaker", audio?.route == CallAudioState.ROUTE_SPEAKER))
            }
            return JSONObject().put("calls", out).put("inCallServiceBound", instance != null)
        }
        fun control(m: JSONObject): JSONObject {
            val service = instance ?: throw Failure("in_call_service_unavailable")
            val call = liveCalls[m.optString("id")] ?: throw Failure("call_not_found")
            when (m.optString("command")) {
                "answer" -> { if (call.state != Call.STATE_RINGING) throw Failure("invalid_call_state"); call.answer(VideoProfile.STATE_AUDIO_ONLY) }
                "reject" -> { if (call.state != Call.STATE_RINGING) throw Failure("invalid_call_state"); call.reject(false, null) }
                "disconnect" -> { if (call.state == Call.STATE_DISCONNECTED) throw Failure("invalid_call_state"); call.disconnect() }
                "hold" -> { if (call.state != Call.STATE_ACTIVE || !call.details.can(Call.Details.CAPABILITY_HOLD)) throw Failure("unsupported_call_control"); call.hold() }
                "unhold" -> { if (call.state != Call.STATE_HOLDING) throw Failure("invalid_call_state"); call.unhold() }
                "mute" -> { if (!call.details.can(Call.Details.CAPABILITY_MUTE)) throw Failure("unsupported_call_control"); service.setMuted(m.optBoolean("enabled")) }
                "speaker" -> {
                    val route = if (m.optBoolean("enabled")) CallAudioState.ROUTE_SPEAKER else CallAudioState.ROUTE_WIRED_OR_EARPIECE
                    if (audio == null || audio!!.supportedRouteMask and route == 0) throw Failure("unsupported_call_control")
                    @Suppress("DEPRECATION")
                    service.setAudioRoute(route)
                }
                "dtmf" -> {
                    val digit = m.optString("digit")
                    if (call.state != Call.STATE_ACTIVE || digit.length != 1 || digit[0] !in "0123456789*#") throw Failure("invalid_request")
                    call.playDtmfTone(digit[0]); android.os.Handler(android.os.Looper.getMainLooper()).postDelayed({ call.stopDtmfTone() }, 180)
                }
                else -> throw Failure("unsupported_call_control")
            }
            return snapshot().put("requested", true)
        }
    }
}

class CallActionReceiver : android.content.BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        try { DesktopCallService.control(JSONObject().put("id", intent.getStringExtra("id")).put("command", intent.getStringExtra("command"))) }
        catch (_: Exception) { /* A removed call or revoked role cannot be reported as controlled. */ }
    }
}
