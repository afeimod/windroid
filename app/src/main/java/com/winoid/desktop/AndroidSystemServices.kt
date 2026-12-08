package com.winoid.desktop

import android.Manifest
import android.app.Activity
import android.content.ClipData
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.provider.MediaStore
import android.util.Base64
import androidx.activity.ComponentActivity
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.FileProvider
import androidx.webkit.JavaScriptReplyProxy
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.File
import java.util.UUID
import java.util.concurrent.Executors
import java.util.concurrent.RejectedExecutionException

/** Narrow, trusted-desktop services. Calls and paid messages always stay behind system UI. */
internal class AndroidSystemServices(
    private val activity: ComponentActivity,
    private val otherBusy: () -> Boolean
) {
    private data class Capture(val requestId: String, val reply: JavaScriptReplyProxy, val file: File, val uri: Uri, val type: String)
    private var capture: Capture? = null
    private var captureInvalidated = false
    private val photos = LinkedHashMap<String, File>()
    private val worker = Executors.newSingleThreadExecutor()
    @Volatile private var destroyed = false
    val isBusy: Boolean get() = capture != null

    private val permissionLauncher = activity.registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (captureInvalidated) finishCapture(error = "cancelled")
        else if (granted) launchCapture() else finishCapture(error = "permission_denied")
    }
    private val captureLauncher = activity.registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        val pending = capture ?: return@registerForActivityResult
        if (captureInvalidated) {
            finishCapture(error = "cancelled")
            return@registerForActivityResult
        }
        revoke(pending.uri)
        if (result.resultCode != Activity.RESULT_OK || !pending.file.isFile || pending.file.length() == 0L) {
            finishCapture(error = if (result.resultCode == Activity.RESULT_OK) "capture_failed" else "cancelled")
        } else {
            try {
                worker.execute {
                    val id = UUID.randomUUID().toString()
                    val preview = preview(pending.file)
                    activity.runOnUiThread {
                        if (destroyed || capture !== pending) return@runOnUiThread
                        if (captureInvalidated) {
                            finishCapture(error = "cancelled")
                            return@runOnUiThread
                        }
                        photos[id] = pending.file
                        // Limit only the in-memory capabilities; saved photographs are retained.
                        while (photos.size > 64) photos.remove(photos.keys.first())
                        capture = null
                        send(pending.reply, pending.requestId, pending.type, JSONObject().apply {
                            put("captured", true)
                            put("photo", JSONObject().put("id", id).put("name", pending.file.name)
                                .put("mime", "image/jpeg").put("size", pending.file.length()).put("modified", pending.file.lastModified()))
                            put("name", pending.file.name)
                            put("relativePath", "Pictures/winoid/${pending.file.name}")
                            put("storageScope", "app")
                            if (preview != null) put("preview", preview)
                        })
                    }
                }
            } catch (_: RejectedExecutionException) { finishCapture(error = "cancelled") }
        }
    }

    fun handle(type: String, message: JSONObject, requestId: String, reply: JavaScriptReplyProxy): Boolean {
        when (type) {
            "systemDial" -> {
                val number = number(message.optString("number"))
                if (number == null) send(reply, requestId, type, error = "invalid_number")
                else dispatch(type, requestId, reply, Intent(Intent.ACTION_DIAL, Uri.fromParts("tel", number, null)))
            }
            "systemSms" -> {
                val number = number(message.optString("number"))
                val body = message.optString("body")
                if (number == null || body.length > 3000) send(reply, requestId, type, error = "invalid_request")
                else dispatch(type, requestId, reply, Intent(Intent.ACTION_SENDTO, Uri.fromParts("smsto", number, null))
                    .putExtra("sms_body", body))
            }
            "systemEmail" -> {
                val address = message.optString("address").trim()
                val subject = message.optString("subject")
                val body = message.optString("body")
                if (address.length > 320 || address.any { it.isWhitespace() || it == '<' || it == '>' } ||
                    (address.isNotEmpty() && '@' !in address) || subject.length > 256 || body.length > 3000) {
                    send(reply, requestId, type, error = "invalid_request")
                } else {
                    val uri = Uri.parse("mailto:${Uri.encode(address)}?subject=${Uri.encode(subject)}&body=${Uri.encode(body)}")
                    dispatch(type, requestId, reply, Intent(Intent.ACTION_SENDTO, uri)
                        .putExtra(Intent.EXTRA_EMAIL, arrayOf(address)).putExtra(Intent.EXTRA_SUBJECT, subject).putExtra(Intent.EXTRA_TEXT, body))
                }
            }
            "systemCamera" -> beginCapture(requestId, reply)
            "systemPhotoOpen" -> {
                val file = photos[message.optString("photoId")]
                if (file == null || !file.isFile) send(reply, requestId, type, error = "invalid_id")
                else {
                    val uri = FileProvider.getUriForFile(activity, "${activity.packageName}.systemfiles", file)
                    dispatch(type, requestId, reply, Intent(Intent.ACTION_VIEW).setDataAndType(uri, "image/jpeg").apply {
                        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                        clipData = ClipData.newRawUri(file.name, uri)
                    })
                }
            }
            "systemAction" -> {
                val action = message.optString("action")
                when (action) {
                    "appPermissions" -> dispatch(type, requestId, reply, Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                        Uri.parse("package:${activity.packageName}")))
                    "camera" -> beginCapture(requestId, reply, type)
                    "dialer" -> dispatch(type, requestId, reply, Intent(Intent.ACTION_DIAL, Uri.fromParts("tel", "", null)))
                    "contacts" -> dispatch(type, requestId, reply, Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_APP_CONTACTS))
                    "recorder" -> dispatch(type, requestId, reply, Intent(MediaStore.Audio.Media.RECORD_SOUND_ACTION))
                    "gallery" -> dispatch(type, requestId, reply, Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_APP_GALLERY))
                    "alarm" -> dispatch(type, requestId, reply, Intent(android.provider.AlarmClock.ACTION_SHOW_ALARMS))
                    "maps" -> dispatch(type, requestId, reply, Intent(Intent.ACTION_VIEW, Uri.parse("geo:0,0")))
                    "calendar" -> dispatch(type, requestId, reply, Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_APP_CALENDAR))
                    else -> {
                        val destination = SETTINGS[action]
                        if (destination == null) send(reply, requestId, type, error = "invalid_action")
                        else dispatch(type, requestId, reply, Intent(destination), fallback = Intent(android.provider.Settings.ACTION_SETTINGS))
                    }
                }
            }
            else -> return false
        }
        return true
    }

    private fun number(raw: String): String? = raw.trim().takeIf { it.length <= 64 && it.all { c -> c in "0123456789+*#()., -" } }

    private fun dispatch(type: String, requestId: String, reply: JavaScriptReplyProxy, intent: Intent, fallback: Intent? = null) {
        if (destroyed) return
        if (isBusy || otherBusy()) { send(reply, requestId, type, error = "picker_busy"); return }
        try {
            activity.startActivity(intent)
            send(reply, requestId, type, JSONObject().put("opened", true).put("requiresSystemConfirmation", type in setOf("systemDial", "systemSms", "systemEmail")))
        } catch (_: android.content.ActivityNotFoundException) {
            if (fallback == null) send(reply, requestId, type, error = "system_app_unavailable")
            else try {
                activity.startActivity(fallback)
                send(reply, requestId, type, JSONObject().put("opened", true).put("fallback", true))
            } catch (_: Exception) { send(reply, requestId, type, error = "system_app_unavailable") }
        } catch (_: SecurityException) { send(reply, requestId, type, error = "permission_denied") }
    }

    private fun beginCapture(requestId: String, reply: JavaScriptReplyProxy, type: String = "systemCamera") {
        if (isBusy || otherBusy()) { send(reply, requestId, type, error = "picker_busy"); return }
        try {
            val root = activity.getExternalFilesDir(null) ?: File(activity.filesDir, "DesktopFiles")
            val directory = File(root, "Pictures/winoid")
            if (!directory.isDirectory && !directory.mkdirs()) throw java.io.IOException("camera_directory")
            val file = File.createTempFile("winoid-${System.currentTimeMillis()}-", ".jpg", directory)
            val uri = FileProvider.getUriForFile(activity, "${activity.packageName}.systemfiles", file)
            captureInvalidated = false
            capture = Capture(requestId, reply, file, uri, type)
            if (activity.checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) launchCapture()
            else permissionLauncher.launch(Manifest.permission.CAMERA)
        } catch (_: Exception) {
            if (capture != null) finishCapture(error = "camera_unavailable")
            else send(reply, requestId, type, error = "camera_unavailable")
        }
    }

    private fun launchCapture() {
        val pending = capture ?: return
        if (destroyed) return
        val intent = Intent(MediaStore.ACTION_IMAGE_CAPTURE).apply {
            putExtra(MediaStore.EXTRA_OUTPUT, pending.uri)
            addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_READ_URI_PERMISSION)
            clipData = ClipData.newRawUri("winoid camera output", pending.uri)
        }
        try { captureLauncher.launch(intent) }
        catch (_: SecurityException) { finishCapture(error = "permission_denied") }
        catch (_: RuntimeException) { finishCapture(error = "camera_unavailable") }
    }

    private fun finishCapture(error: String) {
        val pending = capture ?: return
        capture = null
        captureInvalidated = false
        revoke(pending.uri)
        pending.file.delete()
        send(pending.reply, pending.requestId, pending.type, error = error)
    }

    private fun preview(file: File): JSONObject? = try {
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeFile(file.path, bounds)
        val options = BitmapFactory.Options().apply {
            inSampleSize = 1
            while (bounds.outWidth / inSampleSize > 960 || bounds.outHeight / inSampleSize > 960) inSampleSize *= 2
        }
        BitmapFactory.decodeFile(file.path, options)?.let { bitmap ->
            try {
                val output = ByteArrayOutputStream()
                bitmap.compress(Bitmap.CompressFormat.JPEG, 75, output)
                JSONObject().put("encoding", "base64").put("mime", "image/jpeg")
                    .put("base64", Base64.encodeToString(output.toByteArray(), Base64.NO_WRAP))
                    .put("width", bitmap.width).put("height", bitmap.height)
            } finally { bitmap.recycle() }
        }
    } catch (_: Exception) { null }

    private fun revoke(uri: Uri) {
        try { activity.revokeUriPermission(uri, Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_READ_URI_PERMISSION) }
        catch (_: RuntimeException) { }
    }

    private fun send(reply: JavaScriptReplyProxy, requestId: String, type: String, data: JSONObject? = null, error: String? = null) {
        activity.runOnUiThread {
            if (destroyed || activity.isDestroyed) return@runOnUiThread
            try {
                reply.postMessage(JSONObject().put("type", type).put("requestId", requestId).put("ok", error == null).apply {
                    if (data != null) put("data", data)
                    if (error != null) put("error", error)
                }.toString())
            } catch (_: RuntimeException) { /* Only the originating trusted document can receive the response. */ }
        }
    }

    fun cancelPending() {
        val pending = capture ?: return
        // Keep the slot occupied until its system callback arrives; an old result must
        // never complete a new desktop document's capture request.
        captureInvalidated = true
        revoke(pending.uri)
    }

    fun destroy() {
        destroyed = true
        capture?.let { revoke(it.uri); if (it.file.length() == 0L) it.file.delete() }
        capture = null
        captureInvalidated = false
        photos.clear()
        worker.shutdownNow()
    }

    companion object {
        private val SETTINGS = mapOf(
            "settings" to "android.settings.SETTINGS",
            "wifi" to "android.settings.WIFI_SETTINGS",
            "bluetooth" to "android.settings.BLUETOOTH_SETTINGS",
            "display" to "android.settings.DISPLAY_SETTINGS",
            "sound" to "android.settings.SOUND_SETTINGS",
            "dateTime" to "android.settings.DATE_SETTINGS",
            "inputMethod" to "android.settings.INPUT_METHOD_SETTINGS",
            "accessibility" to "android.settings.ACCESSIBILITY_SETTINGS",
            "power" to "android.settings.BATTERY_SAVER_SETTINGS",
            "applications" to "android.settings.APPLICATION_SETTINGS",
            "defaults" to "android.settings.MANAGE_DEFAULT_APPS_SETTINGS",
            "printing" to "android.settings.ACTION_PRINT_SETTINGS",
            "security" to "android.settings.SECURITY_SETTINGS",
            "updates" to "android.settings.SYSTEM_UPDATE_SETTINGS",
            "deviceInfo" to "android.settings.DEVICE_INFO_SETTINGS",
            "storage" to "android.settings.INTERNAL_STORAGE_SETTINGS",
            "accounts" to "android.settings.SYNC_SETTINGS",
            "tts" to "com.android.settings.TTS_SETTINGS",
            "vpn" to "android.settings.VPN_SETTINGS"
        )
    }
}
