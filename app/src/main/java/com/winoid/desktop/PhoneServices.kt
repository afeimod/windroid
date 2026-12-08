package com.winoid.desktop

import android.Manifest
import android.app.Activity
import android.app.PendingIntent
import android.app.role.RoleManager
import android.content.ContentProviderOperation
import android.content.ContentUris
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.database.Cursor
import android.media.MediaPlayer
import android.media.MediaRecorder
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.CalendarContract
import android.provider.ContactsContract
import android.provider.Telephony
import android.telecom.TelecomManager
import android.telephony.SmsManager
import androidx.activity.ComponentActivity
import androidx.activity.result.contract.ActivityResultContracts
import androidx.webkit.JavaScriptReplyProxy
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.TimeZone
import java.util.UUID
import java.util.concurrent.ArrayBlockingQueue
import java.util.concurrent.ThreadPoolExecutor
import java.util.concurrent.TimeUnit

/** Actual device providers; never opens an external contacts/calendar/messaging application. */
internal class PhoneServices(private val activity: ComponentActivity, private val otherBusy: () -> Boolean) {
    private class Failure(val code: String) : Exception(code)
    private data class Pending(val requestId: String, val reply: JavaScriptReplyProxy, val generation: Int)
    private val worker = ThreadPoolExecutor(1, 1, 0, TimeUnit.MILLISECONDS, ArrayBlockingQueue(16))
    @Volatile private var destroyed = false
    @Volatile private var generation = 0
    private var pending: Pending? = null
    val isBusy get() = pending != null
    private val resolver get() = activity.contentResolver
    private var recorder: MediaRecorder? = null
    private var recordingFile: File? = null
    private var startedAt = 0L
    private var player: MediaPlayer? = null
    private var playingId: String? = null
    private val prefs = activity.getSharedPreferences("phone-recordings", Context.MODE_PRIVATE)
    private val permissionHistory = activity.getSharedPreferences("desktop-permission-history", Context.MODE_PRIVATE)

    private val permissionLauncher = activity.registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) {
        val p = pending ?: return@registerForActivityResult
        pending = null
        if (p.generation != generation) send(p, error = "cancelled") else send(p, permissions())
    }
    private val roleLauncher = activity.registerForActivityResult(ActivityResultContracts.StartActivityForResult()) {
        val p = pending ?: return@registerForActivityResult
        pending = null
        if (p.generation != generation) send(p, error = "cancelled")
        else if (!defaultDialer()) send(p, error = "role_denied") else send(p, callState())
    }

    fun handle(type: String, message: JSONObject, requestId: String, reply: JavaScriptReplyProxy): Boolean {
        if (type != "phone") return false
        val p = Pending(requestId, reply, generation)
        val action = message.optString("action")
        try {
            when (action) {
                "permissions" -> requestPermissions(message, p)
                "status" -> send(p, permissions().put("calls", DesktopCallService.snapshot().optJSONArray("calls"))
                    .put("smsSends", SmsResultReceiver.list(activity)).put("recorder", recordingState()))
                "callRole" -> requestRole(p)
                "callState" -> send(p, callState())
                "callPlace" -> { requirePermission("call"); confirm(message); placeCall(message); send(p, JSONObject().put("submitted", true).put("defaultDialer", defaultDialer())) }
                "callControl" -> { if (!defaultDialer()) throw Failure("dialer_role_required"); send(p, DesktopCallService.control(message)) }
                "smsSend" -> { requirePermission("smsSend"); confirm(message); send(p, sendSms(message)) }
                "smsStatus" -> send(p, JSONObject().put("sends", SmsResultReceiver.list(activity, message.optString("id"))))
                "recorderStart" -> { requirePermission("record"); startRecording(); send(p, recordingState()) }
                "recorderStop" -> send(p, stopRecording())
                "recorderList" -> send(p, recordings())
                "recorderPlay" -> { play(message.optString("id")); send(p, recordingState()) }
                "recorderPause" -> { stopPlayback(); send(p, recordingState()) }
                else -> {
                    if (action !in DATA_ACTIONS) throw Failure("unsupported_action")
                    try {
                        worker.execute {
                            try {
                                if (destroyed || p.generation != generation) throw Failure("cancelled")
                                val result = when (action) {
                                    "contactsList" -> { requirePermission("contacts"); contacts(message) }
                                    "contactsCreate", "contactsUpdate" -> { requirePermission("contacts"); saveContact(message, action == "contactsUpdate") }
                                    "contactsDelete" -> { requirePermission("contacts"); confirm(message); deleteContact(message) }
                                    "calendarCalendars" -> { requirePermission("calendar"); calendars() }
                                    "calendarEvents" -> { requirePermission("calendar"); events(message) }
                                    "calendarCreate", "calendarUpdate" -> { requirePermission("calendar"); saveEvent(message, action == "calendarUpdate") }
                                    "calendarDelete" -> { requirePermission("calendar"); confirm(message); deleteEvent(message) }
                                    "smsThreads" -> { requirePermission("smsRead"); smsThreads(message) }
                                    "smsMessages" -> { requirePermission("smsRead"); smsMessages(message) }
                                    else -> throw Failure("unsupported_action")
                                }
                                send(p, result)
                            } catch (e: Exception) { failure(p, e) }
                        }
                    } catch (_: java.util.concurrent.RejectedExecutionException) { throw Failure("busy") }
                }
            }
        } catch (e: Exception) { failure(p, e) }
        return true
    }

    private fun has(permission: String) = activity.checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED
    private fun requirePermission(group: String) { if (PERMISSIONS.getValue(group).any { !has(it) }) throw Failure("permission_denied") }
    private fun confirm(m: JSONObject) { if (!m.optBoolean("confirm", false)) throw Failure("confirmation_required") }
    private fun permissions(): JSONObject {
        val groups = JSONObject()
        PERMISSIONS.forEach { (name, values) ->
            val missing = values.filterNot(::has)
            val settingsRequired = missing.any {
                permissionHistory.getBoolean(it, false) && !activity.shouldShowRequestPermissionRationale(it)
            }
            val granted = when (name) {
                "notifications" -> DesktopCallService.notificationsAvailable(activity)
                "location" -> has(Manifest.permission.ACCESS_COARSE_LOCATION) || has(Manifest.permission.ACCESS_FINE_LOCATION)
                else -> missing.isEmpty()
            }
            groups.put(name, JSONObject().put("granted", granted)
                .put("approximateOnly", name == "location" && granted && !has(Manifest.permission.ACCESS_FINE_LOCATION))
                .put("settingsRequired", !granted && (settingsRequired || name == "notifications" && missing.isEmpty()))
                .put("permissions", JSONArray(values.toList())))
        }
        return JSONObject().put("permissions", groups).put("defaultDialer", defaultDialer())
            .put("smsDefaultRoleRequired", false).put("smsRestrictedBySystem", true)
    }
    private fun requestPermissions(m: JSONObject, p: Pending) {
        if (isBusy || otherBusy()) throw Failure("picker_busy")
        val groups = m.optJSONArray("groups") ?: throw Failure("invalid_request")
        if (groups.length() !in 1..PERMISSIONS.size) throw Failure("invalid_request")
        val needed = linkedSetOf<String>()
        for (i in 0 until groups.length()) needed.addAll(PERMISSIONS[groups.optString(i)]?.toList() ?: throw Failure("invalid_request"))
        val missing = needed.filterNot(::has)
        if (missing.isEmpty()) { send(p, permissions()); return }
        pending = p
        try {
            permissionHistory.edit().apply { missing.forEach { putBoolean(it, true) } }.apply()
            permissionLauncher.launch(missing.toTypedArray())
        } catch (e: RuntimeException) { pending = null; throw e }
    }
    private fun defaultDialer(): Boolean = activity.getSystemService(TelecomManager::class.java)?.defaultDialerPackage == activity.packageName
    private fun requestRole(p: Pending) {
        if (isBusy || otherBusy()) throw Failure("picker_busy")
        if (!DesktopCallService.notificationsAvailable(activity)) throw Failure("call_notifications_required")
        if (defaultDialer()) { send(p, callState()); return }
        val intent = if (Build.VERSION.SDK_INT >= 29) {
            val roles = activity.getSystemService(RoleManager::class.java) ?: throw Failure("role_unavailable")
            if (!roles.isRoleAvailable(RoleManager.ROLE_DIALER)) throw Failure("role_unavailable")
            roles.createRequestRoleIntent(RoleManager.ROLE_DIALER)
        } else Intent(TelecomManager.ACTION_CHANGE_DEFAULT_DIALER).putExtra(TelecomManager.EXTRA_CHANGE_DEFAULT_DIALER_PACKAGE_NAME, activity.packageName)
        pending = p
        try { roleLauncher.launch(intent) } catch (e: RuntimeException) { pending = null; throw e }
    }
    private fun callState() = DesktopCallService.snapshot().put("defaultDialer", defaultDialer())
    private fun placeCall(m: JSONObject) {
        if (!defaultDialer()) throw Failure("dialer_role_required")
        val number = number(m.optString("number"))
        val telecom = activity.getSystemService(TelecomManager::class.java) ?: throw Failure("telephony_unavailable")
        // Default dialers must leave emergency handling to the system's preloaded dialer.
        @Suppress("DEPRECATION")
        val emergency = if (Build.VERSION.SDK_INT >= 29) activity.getSystemService(android.telephony.TelephonyManager::class.java)?.isEmergencyNumber(number) == true else android.telephony.PhoneNumberUtils.isEmergencyNumber(number)
        if (emergency) throw Failure("emergency_system_dialer_required")
        if (!DesktopCallService.notificationsAvailable(activity)) throw Failure("call_notifications_required")
        // Permissions may be revoked between the explicit user action and Telecom.
        if (activity.checkSelfPermission(Manifest.permission.READ_PHONE_STATE) != PackageManager.PERMISSION_GRANTED ||
            activity.checkSelfPermission(Manifest.permission.CALL_PHONE) != PackageManager.PERMISSION_GRANTED) throw Failure("permission_denied")
        try {
            val account = telecom.getDefaultOutgoingPhoneAccount("tel")
            if (account == null && telecom.callCapablePhoneAccounts.size > 1) throw Failure("phone_account_selection_required")
            val extras = Bundle().apply { if (account != null) putParcelable(TelecomManager.EXTRA_PHONE_ACCOUNT_HANDLE, account) }
            telecom.placeCall(Uri.fromParts("tel", number, null), extras)
        } catch (_: SecurityException) { throw Failure("permission_denied") }
    }
    private fun number(raw: String): String {
        val n = raw.trim()
        if (n.isEmpty() || n.length > 64 || n.any { it !in "0123456789+*#()., -" }) throw Failure("invalid_number")
        return n
    }
    private fun text(m: JSONObject, key: String, max: Int, required: Boolean = false): String {
        val v = m.optString(key).trim()
        if (v.length > max || '\u0000' in v || required && v.isEmpty()) throw Failure("invalid_request")
        return v
    }
    private fun id(m: JSONObject, key: String = "id"): Long = m.optString(key).toLongOrNull()?.takeIf { it > 0 } ?: throw Failure("invalid_id")
    private fun page(m: JSONObject, max: Int = 200): Pair<Int, Int> {
        val offset = m.optInt("offset", 0); val limit = m.optInt("limit", 100)
        if (offset !in 0..10000 || limit !in 1..max) throw Failure("invalid_request")
        return offset to limit
    }
    private fun Cursor.s(column: String): String = getString(getColumnIndexOrThrow(column)) ?: ""
    private fun Cursor.l(column: String): Long = getLong(getColumnIndexOrThrow(column))
    private fun Cursor.b(column: String): Boolean = getInt(getColumnIndexOrThrow(column)) != 0

    private fun contacts(m: JSONObject): JSONObject {
        val (offset, limit) = page(m)
        val query = text(m, "query", 128)
        val result = JSONArray()
        // Use RawContact IDs so update/delete never silently changes every linked account.
        
        val projection = arrayOf(ContactsContract.RawContacts._ID, ContactsContract.RawContacts.CONTACT_ID, ContactsContract.RawContacts.RAW_CONTACT_IS_READ_ONLY)
        var skipped = 0; var more = false
        resolver.query(ContactsContract.RawContacts.CONTENT_URI, projection, "${ContactsContract.RawContacts.DELETED}=0", null, "${ContactsContract.RawContacts._ID} DESC")?.use { c ->
            while (c.moveToNext()) {
                val rawId = c.l(ContactsContract.RawContacts._ID)
                var name = ""; var phone = ""; var email = ""
                resolver.query(ContactsContract.Data.CONTENT_URI,
                    arrayOf(ContactsContract.Data.MIMETYPE, ContactsContract.Data.DATA1),
                    "${ContactsContract.Data.RAW_CONTACT_ID}=?", arrayOf(rawId.toString()), null)?.use { d ->
                    while (d.moveToNext()) when (d.getString(0)) {
                        ContactsContract.CommonDataKinds.StructuredName.CONTENT_ITEM_TYPE -> name = d.getString(1) ?: ""
                        ContactsContract.CommonDataKinds.Phone.CONTENT_ITEM_TYPE -> if (phone.isEmpty()) phone = d.getString(1) ?: ""
                        ContactsContract.CommonDataKinds.Email.CONTENT_ITEM_TYPE -> if (email.isEmpty()) email = d.getString(1) ?: ""
                    }
                }
                if (query.isNotEmpty() && !"$name $phone $email".contains(query, true)) continue
                if (skipped++ < offset) continue
                if (result.length() >= limit) { more = true; break }
                result.put(JSONObject().put("id", rawId.toString()).put("contactId", c.l(ContactsContract.RawContacts.CONTACT_ID).toString())
                    .put("name", name).put("number", phone).put("email", email).put("readOnly", c.b(ContactsContract.RawContacts.RAW_CONTACT_IS_READ_ONLY)))
            }
        } ?: throw Failure("provider_unavailable")
        return JSONObject().put("contacts", result).put("nextOffset", if (more) offset + result.length() else JSONObject.NULL)
    }
    private fun requireWritableContact(rawId: Long) {
        
        resolver.query(ContentUris.withAppendedId(ContactsContract.RawContacts.CONTENT_URI, rawId), arrayOf(ContactsContract.RawContacts.RAW_CONTACT_IS_READ_ONLY, ContactsContract.RawContacts.DELETED), null, null, null)?.use { c ->
            if (!c.moveToFirst() || c.b(ContactsContract.RawContacts.DELETED)) throw Failure("not_found")
            if (c.b(ContactsContract.RawContacts.RAW_CONTACT_IS_READ_ONLY)) throw Failure("read_only")
            return
        }
        throw Failure("provider_unavailable")
    }
    private fun saveContact(m: JSONObject, update: Boolean): JSONObject {
        val name = text(m, "name", 256, true); val phone = text(m, "number", 128); val email = text(m, "email", 320)
        val rawId = if (update) id(m) else -1L
        if (update) requireWritableContact(rawId)
        val ops = arrayListOf<ContentProviderOperation>()
        if (!update) ops.add(ContentProviderOperation.newInsert(ContactsContract.RawContacts.CONTENT_URI)
            .withValue(ContactsContract.RawContacts.ACCOUNT_TYPE, null).withValue(ContactsContract.RawContacts.ACCOUNT_NAME, null).build())
        fun datum(mime: String, value: String) {
            if (update) {
                // Replace this applet's primary editable field while preserving other numbers.
                var dataId: Long? = null
                resolver.query(ContactsContract.Data.CONTENT_URI, arrayOf(ContactsContract.Data._ID),
                    "${ContactsContract.Data.RAW_CONTACT_ID}=? AND ${ContactsContract.Data.MIMETYPE}=?",
                    arrayOf(rawId.toString(), mime), "${ContactsContract.Data._ID} ASC")?.use { if (it.moveToFirst()) dataId = it.getLong(0) }
                if (dataId != null) {
                    ops.add(ContentProviderOperation.newUpdate(ContentUris.withAppendedId(ContactsContract.Data.CONTENT_URI, dataId!!))
                        .withValue(ContactsContract.Data.DATA1, value).build()); return
                }
            }
            val op = ContentProviderOperation.newInsert(ContactsContract.Data.CONTENT_URI).withValue(ContactsContract.Data.MIMETYPE, mime).withValue(ContactsContract.Data.DATA1, value)
            if (update) op.withValue(ContactsContract.Data.RAW_CONTACT_ID, rawId) else op.withValueBackReference(ContactsContract.Data.RAW_CONTACT_ID, 0)
            ops.add(op.build())
        }
        datum(ContactsContract.CommonDataKinds.StructuredName.CONTENT_ITEM_TYPE, name)
        datum(ContactsContract.CommonDataKinds.Phone.CONTENT_ITEM_TYPE, phone)
        datum(ContactsContract.CommonDataKinds.Email.CONTENT_ITEM_TYPE, email)
        val applied = resolver.applyBatch(ContactsContract.AUTHORITY, ops)
        val savedId = if (update) rawId else applied.firstOrNull()?.uri?.let(ContentUris::parseId) ?: throw Failure("save_failed")
        return JSONObject().put("saved", true).put("id", savedId.toString())
    }
    private fun deleteContact(m: JSONObject): JSONObject {
        val rawId = id(m); requireWritableContact(rawId)
        val count = resolver.delete(ContentUris.withAppendedId(ContactsContract.RawContacts.CONTENT_URI, rawId), null, null)
        if (count != 1) throw Failure("delete_failed")
        return JSONObject().put("deleted", true).put("id", rawId.toString())
    }

    private fun calendars(): JSONObject {
        val result = JSONArray(); 
        resolver.query(CalendarContract.Calendars.CONTENT_URI, arrayOf(CalendarContract.Calendars._ID, CalendarContract.Calendars.CALENDAR_DISPLAY_NAME, CalendarContract.Calendars.ACCOUNT_NAME, CalendarContract.Calendars.CALENDAR_ACCESS_LEVEL, CalendarContract.Calendars.CALENDAR_TIME_ZONE), null, null, "${CalendarContract.Calendars.CALENDAR_DISPLAY_NAME} ASC")?.use { c ->
            while (c.moveToNext() && result.length() < 200) result.put(JSONObject().put("id", c.l(CalendarContract.Calendars._ID).toString()).put("name", c.s(CalendarContract.Calendars.CALENDAR_DISPLAY_NAME))
                .put("account", c.s(CalendarContract.Calendars.ACCOUNT_NAME)).put("readOnly", c.l(CalendarContract.Calendars.CALENDAR_ACCESS_LEVEL) < CalendarContract.Calendars.CAL_ACCESS_CONTRIBUTOR).put("timeZone", c.s(CalendarContract.Calendars.CALENDAR_TIME_ZONE)))
        } ?: throw Failure("provider_unavailable")
        return JSONObject().put("calendars", result)
    }
    private fun calendarWritable(calendarId: Long) {
        
        resolver.query(ContentUris.withAppendedId(CalendarContract.Calendars.CONTENT_URI, calendarId), arrayOf(CalendarContract.Calendars.CALENDAR_ACCESS_LEVEL), null, null, null)?.use { c ->
            if (!c.moveToFirst()) throw Failure("not_found")
            if (c.getInt(0) < CalendarContract.Calendars.CAL_ACCESS_CONTRIBUTOR) throw Failure("read_only")
            return
        }; throw Failure("provider_unavailable")
    }
    private fun events(m: JSONObject): JSONObject {
        val start = m.optLong("start", -1); val end = m.optLong("end", -1); val limit = m.optInt("limit", 200)
        if (start < 0 || end <= start || end - start > 366L * 86400000L || limit !in 1..300) throw Failure("invalid_range")
        
        val uri = CalendarContract.Instances.CONTENT_URI.buildUpon(); ContentUris.appendId(uri, start); ContentUris.appendId(uri, end)
        val calendarId = if (m.has("calendarId") && m.optString("calendarId").isNotEmpty()) id(m, "calendarId") else null
        val projection = arrayOf(CalendarContract.Instances.EVENT_ID, CalendarContract.Instances.CALENDAR_ID, CalendarContract.Instances.TITLE, CalendarContract.Instances.DESCRIPTION, CalendarContract.Instances.EVENT_LOCATION, CalendarContract.Instances.BEGIN, CalendarContract.Instances.END, CalendarContract.Instances.ALL_DAY, CalendarContract.Instances.EVENT_TIMEZONE, CalendarContract.Instances.RRULE, CalendarContract.Instances.CALENDAR_ACCESS_LEVEL)
        val out = JSONArray()
        resolver.query(uri.build(), projection, calendarId?.let { "${CalendarContract.Instances.CALENDAR_ID}=?" }, calendarId?.let { arrayOf(it.toString()) }, "${CalendarContract.Instances.BEGIN} ASC")?.use { c ->
            while (c.moveToNext() && out.length() < limit) {
                val recurring = c.s(CalendarContract.Instances.RRULE).isNotEmpty()
                out.put(JSONObject().put("id", c.l(CalendarContract.Instances.EVENT_ID).toString()).put("calendarId", c.l(CalendarContract.Instances.CALENDAR_ID).toString()).put("title", c.s(CalendarContract.Instances.TITLE))
                    .put("description", c.s(CalendarContract.Instances.DESCRIPTION)).put("location", c.s(CalendarContract.Instances.EVENT_LOCATION)).put("start", c.l(CalendarContract.Instances.BEGIN)).put("end", c.l(CalendarContract.Instances.END))
                    .put("allDay", c.b(CalendarContract.Instances.ALL_DAY)).put("timeZone", c.s(CalendarContract.Instances.EVENT_TIMEZONE)).put("recurring", recurring)
                    .put("readOnly", recurring || c.l(CalendarContract.Instances.CALENDAR_ACCESS_LEVEL) < CalendarContract.Calendars.CAL_ACCESS_CONTRIBUTOR))
            }
        } ?: throw Failure("provider_unavailable")
        return JSONObject().put("events", out).put("truncated", out.length() >= limit)
    }
    private fun writableEvent(eventId: Long): Long {
        
        resolver.query(ContentUris.withAppendedId(CalendarContract.Events.CONTENT_URI, eventId), arrayOf(CalendarContract.Events.CALENDAR_ID, CalendarContract.Events.RRULE, CalendarContract.Events.RDATE, CalendarContract.Events.ORIGINAL_ID), null, null, null)?.use { c ->
            if (!c.moveToFirst()) throw Failure("not_found")
            if (c.s(CalendarContract.Events.RRULE).isNotEmpty() || c.s(CalendarContract.Events.RDATE).isNotEmpty() || !c.isNull(c.getColumnIndexOrThrow(CalendarContract.Events.ORIGINAL_ID))) throw Failure("recurring_read_only")
            return c.l(CalendarContract.Events.CALENDAR_ID).also(::calendarWritable)
        }; throw Failure("provider_unavailable")
    }
    private fun saveEvent(m: JSONObject, update: Boolean): JSONObject {
        val eventId = if (update) id(m) else -1L
        val calendarId = if (update) writableEvent(eventId) else id(m, "calendarId").also(::calendarWritable)
        val start = m.optLong("start", -1); val end = m.optLong("end", -1)
        if (start < 0 || end <= start || end - start > 366L * 86400000L) throw Failure("invalid_range")
        val allDay = m.optBoolean("allDay", false)
        val zone = if (allDay) "UTC" else text(m, "timeZone", 128).ifEmpty { TimeZone.getDefault().id }
        if (zone !in TimeZone.getAvailableIDs()) throw Failure("invalid_timezone")
        if (allDay && (start % 86400000L != 0L || end % 86400000L != 0L)) throw Failure("all_day_requires_utc_midnight")
        
        val values = ContentValues().apply {
            put(CalendarContract.Events.CALENDAR_ID, calendarId); put(CalendarContract.Events.TITLE, text(m, "title", 256, true)); put(CalendarContract.Events.DESCRIPTION, text(m, "description", 2000))
            put(CalendarContract.Events.EVENT_LOCATION, text(m, "location", 256)); put(CalendarContract.Events.DTSTART, start); put(CalendarContract.Events.DTEND, end); put(CalendarContract.Events.ALL_DAY, if (allDay) 1 else 0); put(CalendarContract.Events.EVENT_TIMEZONE, zone)
        }
        val resultId = if (update) {
            if (resolver.update(ContentUris.withAppendedId(CalendarContract.Events.CONTENT_URI, eventId), values, null, null) != 1) throw Failure("save_failed")
            eventId
        } else resolver.insert(CalendarContract.Events.CONTENT_URI, values)?.let(ContentUris::parseId) ?: throw Failure("save_failed")
        return JSONObject().put("saved", true).put("id", resultId.toString())
    }
    private fun deleteEvent(m: JSONObject): JSONObject {
        val eventId = id(m); writableEvent(eventId)
        if (resolver.delete(ContentUris.withAppendedId(CalendarContract.Events.CONTENT_URI, eventId), null, null) != 1) throw Failure("delete_failed")
        return JSONObject().put("deleted", true).put("id", eventId.toString())
    }

    private fun smsMessages(m: JSONObject): JSONObject {
        val (offset, limit) = page(m)
        val where = arrayListOf<String>(); val args = arrayListOf<String>()
        if (m.has("threadId")) { where.add("thread_id=?"); args.add(id(m, "threadId").toString()) }
        when (m.optString("box", "all")) { "inbox" -> where.add("type=1"); "sent" -> where.add("type=2"); "all" -> {}; else -> throw Failure("invalid_request") }
        val out = JSONArray(); var skipped = 0; var more = false
        resolver.query(Telephony.Sms.CONTENT_URI, arrayOf("_id", "thread_id", "address", "body", "date", "type", "read", "status"), where.joinToString(" AND ").ifEmpty { null }, args.toTypedArray(), "date DESC")?.use { c ->
            while (c.moveToNext()) {
                if (skipped++ < offset) continue
                if (out.length() >= limit) { more = true; break }
                out.put(JSONObject().put("id", c.l("_id").toString()).put("threadId", c.l("thread_id").toString()).put("address", c.s("address"))
                    .put("body", c.s("body")).put("date", c.l("date")).put("type", c.l("type")).put("read", c.b("read")).put("status", c.l("status")))
            }
        } ?: throw Failure("provider_unavailable")
        return JSONObject().put("messages", out).put("nextOffset", if (more) offset + out.length() else JSONObject.NULL)
    }
    private fun smsThreads(m: JSONObject): JSONObject {
        val (offset, limit) = page(m)
        val rows = linkedMapOf<Long, JSONObject>()
        var scanned = 0
        resolver.query(Telephony.Sms.CONTENT_URI, arrayOf("thread_id", "address", "body", "date", "read"), null, null, "date DESC")?.use { c ->
            while (c.moveToNext() && scanned++ < 20000) {
                val thread = c.l("thread_id")
                val row = rows.getOrPut(thread) { JSONObject().put("id", thread.toString()).put("address", c.s("address")).put("body", c.s("body")).put("snippet", c.s("body"))
                    .put("date", c.l("date")).put("count", 0).put("unread", 0) }
                row.put("count", row.optInt("count") + 1)
                if (!c.b("read")) row.put("unread", row.optInt("unread") + 1)
            }
        } ?: throw Failure("provider_unavailable")
        return JSONObject().put("threads", JSONArray(rows.values.drop(offset).take(limit)))
            .put("nextOffset", if (rows.size > offset + limit) offset + limit else JSONObject.NULL).put("truncated", scanned >= 20000)
    }
    @Suppress("DEPRECATION")
    private fun sendSms(m: JSONObject): JSONObject {
        val to = number(m.optString("number")); val body = text(m, "body", 3000, true)
        if (!activity.packageManager.hasSystemFeature(PackageManager.FEATURE_TELEPHONY)) throw Failure("telephony_unavailable")
        val manager = if (m.has("subscriptionId")) {
            val subscriptionId = m.optInt("subscriptionId", -1)
            if (subscriptionId < 0) throw Failure("invalid_request")
            SmsManager.getSmsManagerForSubscriptionId(subscriptionId)
        } else SmsManager.getDefault()
        val parts = manager.divideMessage(body)
        if (parts.isEmpty() || parts.size > 20) throw Failure("message_too_long")
        val sendId = UUID.randomUUID().toString()
        SmsResultReceiver.create(activity, sendId, to, body, parts.size)
        fun intents(stage: String): ArrayList<PendingIntent> = ArrayList(parts.indices.map { index ->
            PendingIntent.getBroadcast(activity, 0, Intent(activity, SmsResultReceiver::class.java).apply {
                action = "${activity.packageName}.SMS_RESULT"; data = Uri.parse("winoid-sms://$sendId/$stage/$index")
                putExtra("id", sendId); putExtra("part", index); putExtra("stage", stage)
            }, PendingIntent.FLAG_UPDATE_CURRENT or (if (stage == "delivery" && Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0) or (if (stage == "sent") PendingIntent.FLAG_IMMUTABLE else 0))
        })
        try { manager.sendMultipartTextMessage(to, null, parts, intents("sent"), intents("delivery")) }
        catch (e: Exception) { SmsResultReceiver.failed(activity, sendId, "submission_failed"); throw e }
        return JSONObject().put("id", sendId).put("status", "submitted").put("parts", parts.size).put("number", to).put("created", System.currentTimeMillis())
    }

    private fun recordingsDirectory(): File = File(activity.filesDir, "PhoneRecordings").apply { if (!isDirectory && !mkdirs()) throw Failure("storage_unavailable") }
    private fun recordingState() = JSONObject().put("recording", recorder != null).put("startedAt", if (recorder != null) startedAt else JSONObject.NULL)
        .put("playingId", playingId ?: JSONObject.NULL)
    @Suppress("DEPRECATION")
    private fun startRecording() {
        if (recorder != null) throw Failure("already_recording")
        if (!activity.lifecycle.currentState.isAtLeast(androidx.lifecycle.Lifecycle.State.RESUMED)) throw Failure("foreground_required")
        stopPlayback()
        val file = File(recordingsDirectory(), "${UUID.randomUUID()}.m4a")
        val r = if (Build.VERSION.SDK_INT >= 31) MediaRecorder(activity) else MediaRecorder()
        try {
            r.setAudioSource(MediaRecorder.AudioSource.MIC); r.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4)
            r.setAudioEncoder(MediaRecorder.AudioEncoder.AAC); r.setAudioEncodingBitRate(96000); r.setAudioSamplingRate(44100)
            r.setOutputFile(file.path); r.setMaxDuration(30 * 60 * 1000)
            r.setOnInfoListener { _, what, _ -> if (what == MediaRecorder.MEDIA_RECORDER_INFO_MAX_DURATION_REACHED) try { stopRecording() } catch (_: Exception) {} }
            r.setOnErrorListener { _, _, _ -> try { stopRecording() } catch (_: Exception) {} }
            r.prepare(); r.start(); recordingFile = file; startedAt = System.currentTimeMillis(); recorder = r
        } catch (e: Exception) { r.release(); file.delete(); throw e }
    }
    private fun stopRecording(): JSONObject {
        val r = recorder ?: throw Failure("not_recording")
        val file = recordingFile ?: throw Failure("recording_failed")
        recorder = null; recordingFile = null
        val duration = System.currentTimeMillis() - startedAt
        try { r.stop() } catch (e: RuntimeException) { file.delete(); throw Failure("recording_too_short") } finally { r.release() }
        val item = JSONObject().put("id", file.nameWithoutExtension).put("name", "录音-${java.text.SimpleDateFormat("yyyyMMdd-HHmmss", java.util.Locale.ROOT).format(java.util.Date(startedAt))}.m4a")
            .put("durationMs", duration).put("created", startedAt).put("size", file.length()).put("mime", "audio/mp4")
        prefs.edit().putString(file.nameWithoutExtension, item.toString()).apply()
        return recordingState().put("entry", item)
    }
    private fun recordings(): JSONObject {
        val out = JSONArray()
        prefs.all.values.mapNotNull { try { JSONObject(it as String) } catch (_: Exception) { null } }.sortedByDescending { it.optLong("created") }.take(200).forEach {
            val key = it.optString("id"); if (key.matches(UUID_PATTERN) && File(recordingsDirectory(), "$key.m4a").isFile) out.put(it)
        }
        return recordingState().put("recordings", out)
    }
    private fun play(key: String) {
        if (recorder != null) throw Failure("already_recording")
        if (!key.matches(UUID_PATTERN)) throw Failure("invalid_id")
        val f = File(recordingsDirectory(), "$key.m4a"); if (!f.isFile) throw Failure("not_found")
        stopPlayback()
        val p = MediaPlayer()
        try {
            p.setDataSource(f.path); p.setOnCompletionListener { stopPlayback() }; p.setOnErrorListener { _, _, _ -> stopPlayback(); true }
            p.prepare(); p.start(); player = p; playingId = key
        } catch (e: Exception) { p.release(); throw e }
    }
    private fun stopPlayback() { player?.release(); player = null; playingId = null }
    fun pause() { stopPlayback(); if (recorder != null) try { stopRecording() } catch (_: Exception) {} }
    fun onDesktopReload() { generation++; pause() }
    fun destroy() { destroyed = true; generation++; pause(); worker.shutdownNow() }
    private fun failure(p: Pending, e: Exception) = send(p, error = when (e) {
        is Failure -> e.code
        is DesktopCallService.Failure -> e.code
        is SecurityException -> "permission_denied"
        is UnsupportedOperationException -> "operation_unavailable"
        is android.content.OperationApplicationException -> "provider_rejected"
        is IllegalArgumentException -> "invalid_request"
        else -> "operation_failed"
    })
    private fun send(p: Pending, data: JSONObject? = null, error: String? = null) {
        activity.runOnUiThread {
            if (destroyed || activity.isDestroyed || p.generation != generation) return@runOnUiThread
            try { p.reply.postMessage(JSONObject().put("type", "phone").put("requestId", p.requestId).put("ok", error == null).apply {
                if (data != null) put("data", data)
                if (error != null) { put("error", error); put("data", permissions()) }
            }.toString()) } catch (_: RuntimeException) {}
        }
    }
    companion object {
        private val UUID_PATTERN = Regex("[a-f0-9-]{36}")
        private val DATA_ACTIONS = setOf("contactsList", "contactsCreate", "contactsUpdate", "contactsDelete", "calendarCalendars", "calendarEvents", "calendarCreate", "calendarUpdate", "calendarDelete", "smsThreads", "smsMessages")
        private val PERMISSIONS = mapOf(
            "contacts" to arrayOf(Manifest.permission.READ_CONTACTS, Manifest.permission.WRITE_CONTACTS),
            "calendar" to arrayOf(Manifest.permission.READ_CALENDAR, Manifest.permission.WRITE_CALENDAR),
            "smsRead" to arrayOf(Manifest.permission.READ_SMS), "smsSend" to arrayOf(Manifest.permission.SEND_SMS),
            "call" to arrayOf(Manifest.permission.CALL_PHONE, Manifest.permission.READ_PHONE_STATE),
            "record" to arrayOf(Manifest.permission.RECORD_AUDIO),
            "camera" to arrayOf(Manifest.permission.CAMERA),
            "audio" to arrayOf(if (Build.VERSION.SDK_INT >= 33) Manifest.permission.READ_MEDIA_AUDIO else Manifest.permission.READ_EXTERNAL_STORAGE),
            "notifications" to if (Build.VERSION.SDK_INT >= 33) arrayOf(Manifest.permission.POST_NOTIFICATIONS) else emptyArray(),
            "location" to arrayOf(Manifest.permission.ACCESS_COARSE_LOCATION, Manifest.permission.ACCESS_FINE_LOCATION)
        )
    }
}
