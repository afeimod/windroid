package com.winoid.desktop

import android.app.Activity
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import org.json.JSONArray
import org.json.JSONObject

/** Explicit, non-exported PendingIntent destination; persists per-part modem results. */
class SmsResultReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val id = intent.getStringExtra("id") ?: return
        val part = intent.getIntExtra("part", -1)
        val stage = intent.getStringExtra("stage") ?: return
        synchronized(LOCK) {
            val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            val row = try { JSONObject(prefs.getString(id, null) ?: return) } catch (_: Exception) { return }
            if (part !in 0 until row.optInt("parts")) return
            val codes = row.optJSONObject(if (stage == "sent") "sentCodes" else "deliveryCodes") ?: JSONObject()
            codes.put(part.toString(), resultCode)
            row.put(if (stage == "sent") "sentCodes" else "deliveryCodes", codes)
            val parts = row.optInt("parts")
            if (stage == "sent") {
                val failed = codes.keys().asSequence().map { codes.optInt(it) }.firstOrNull { it != Activity.RESULT_OK }
                row.put("sentParts", codes.keys().asSequence().count { codes.optInt(it) == Activity.RESULT_OK })
                row.put("status", when { failed != null -> "failed"; codes.length() == parts -> "sent"; else -> "submitted" })
                if (failed != null) row.put("errorCode", failed)
            } else if (stage == "delivery") {
                // A delivery callback is evidence of a report, not of the recipient reading it.
                var deliveryCode = 0
                val pdu = intent.getByteArrayExtra("pdu")
                if (pdu != null) try {
                    @Suppress("DEPRECATION")
                    val sms = if (intent.getStringExtra("format") != null) android.telephony.SmsMessage.createFromPdu(pdu, intent.getStringExtra("format")) else android.telephony.SmsMessage.createFromPdu(pdu)
                    if (sms != null && sms.isStatusReportMessage) deliveryCode = if (sms.status == 0) Activity.RESULT_OK else if (sms.status >= 64) sms.status else 0
                } catch (_: RuntimeException) { deliveryCode = 0 }
                codes.put(part.toString(), deliveryCode)
                val count = codes.keys().asSequence().count { codes.optInt(it) == Activity.RESULT_OK }
                row.put("deliveredParts", count).put("deliveryStatus", when {
                    codes.keys().asSequence().any { codes.optInt(it) != Activity.RESULT_OK && codes.optInt(it) != 0 } -> "failed"
                    count == parts -> "delivered"
                    else -> "pending"
                })
            } else return
            row.put("updated", System.currentTimeMillis())
            prefs.edit().putString(id, row.toString()).apply()
        }
    }
    companion object {
        private val LOCK = Any()
        private const val PREFS = "phone-sms-results"
        fun create(context: Context, id: String, number: String, body: String, parts: Int) = synchronized(LOCK) {
            val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            val records = prefs.all.entries.mapNotNull { entry -> try { entry.key to JSONObject(entry.value as String).optLong("created") } catch (_: Exception) { null } }.sortedByDescending { it.second }
            val edit = prefs.edit()
            records.drop(99).forEach { edit.remove(it.first) }
            edit.putString(id, JSONObject().put("id", id).put("number", number).put("body", body).put("created", System.currentTimeMillis())
                .put("status", "submitted").put("deliveryStatus", "pending").put("parts", parts).put("sentParts", 0).put("deliveredParts", 0).toString()).apply()
        }
        fun failed(context: Context, id: String, reason: String) = synchronized(LOCK) {
            val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            val row = try { JSONObject(prefs.getString(id, null) ?: return@synchronized) } catch (_: Exception) { return@synchronized }
            prefs.edit().putString(id, row.put("status", "failed").put("error", reason).toString()).apply()
        }
        fun list(context: Context, id: String = ""): JSONArray = synchronized(LOCK) {
            val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            val rows = prefs.all.entries.filter { id.isEmpty() || it.key == id }.mapNotNull {
                try { JSONObject(it.value as String).apply { remove("sentCodes"); remove("deliveryCodes") } } catch (_: Exception) { null }
            }.sortedByDescending { it.optLong("created") }.take(100)
            JSONArray(rows)
        }
    }
}
