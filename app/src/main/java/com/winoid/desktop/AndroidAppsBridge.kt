package com.winoid.desktop

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.ComponentName
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.content.pm.ResolveInfo
import android.graphics.Bitmap
import android.graphics.Canvas
import android.os.Handler
import android.os.Looper
import android.util.Base64
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.WebViewFeature
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.util.concurrent.ArrayBlockingQueue
import java.util.concurrent.RejectedExecutionException
import java.util.concurrent.ThreadPoolExecutor
import java.util.concurrent.TimeUnit

/** Shared request policy is kept free of Android calls so malformed requests can be tested on JVM. */
internal object AndroidAppsPolicy {
    const val DEFAULT_LIMIT = 40
    const val MAX_LIMIT = 100
    private val packagePattern = Regex("[A-Za-z_][A-Za-z0-9_]*(\\.[A-Za-z_][A-Za-z0-9_]*)*")
    private val activityPattern = Regex("[A-Za-z_$][A-Za-z0-9_$]*(\\.[A-Za-z_$][A-Za-z0-9_$]*)*")

    fun page(message: JSONObject): Pair<Int, Int>? {
        fun integer(key: String, fallback: Int): Int? {
            if (!message.has(key)) return fallback
            val number = message.opt(key) as? Number ?: return null
            val value = number.toDouble()
            if (!value.isFinite() || value != number.toInt().toDouble()) return null
            return number.toInt()
        }
        val offset = integer("offset", 0) ?: return null
        val limit = integer("limit", DEFAULT_LIMIT) ?: return null
        if (offset < 0 || limit < 1) return null
        return offset to limit.coerceAtMost(MAX_LIMIT)
    }

    fun component(message: JSONObject): Pair<String, String>? {
        val packageName = message.opt("packageName") as? String ?: return null
        val suppliedActivity = message.opt("activityName") as? String ?: return null
        if (packageName.length > 255 || suppliedActivity.length > 512 || !packagePattern.matches(packageName)) return null
        val activityName = if (suppliedActivity.startsWith('.')) packageName + suppliedActivity else suppliedActivity
        if (!activityPattern.matches(activityName)) return null
        return packageName to activityName
    }
}

/**
 * Launcher-only bridge. The caller must enforce the same trusted-origin/main-frame checks as
 * StorageBridge. Package visibility requires the MAIN/LAUNCHER <queries><intent> in the manifest;
 * QUERY_ALL_PACKAGES is neither required nor used. A shortcut click authorizes launch directly.
 */
internal class AndroidAppsBridge(private val activity: Activity) {
    private val main = Handler(Looper.getMainLooper())
    private val worker = ThreadPoolExecutor(1, 1, 0, TimeUnit.MILLISECONDS, ArrayBlockingQueue(8))
    @Volatile private var destroyed = false

    fun handle(type: String, message: JSONObject, requestId: String, reply: JavaScriptReplyProxy): Boolean {
        if (type != "androidApps") return false
        if (destroyed) return true
        when (message.optString("action")) {
            "list" -> {
                val page = AndroidAppsPolicy.page(message)
                if (page == null) send(reply, requestId, error = "invalid_pagination")
                else schedule(reply, requestId) { list(page.first, page.second) }
            }
            "launch" -> {
                val component = AndroidAppsPolicy.component(message)
                if (component == null) send(reply, requestId, error = "invalid_component")
                else schedule(reply, requestId) { launch(component.first, component.second, reply, requestId); null }
            }
            else -> send(reply, requestId, error = "unsupported_action")
        }
        return true
    }

    @Suppress("DEPRECATION")
    private fun launcherActivities(packageName: String? = null): List<ResolveInfo> {
        val intent = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
        if (packageName != null) intent.setPackage(packageName)
        return activity.packageManager.queryIntentActivities(intent, 0).filter { resolved ->
            val info = resolved.activityInfo
            info != null && info.exported && info.enabled && info.applicationInfo.enabled
        }.distinctBy { it.activityInfo.packageName to it.activityInfo.name }
    }

    private fun list(offset: Int, limit: Int): JSONObject {
        val manager = activity.packageManager
        val entries = launcherActivities().map { resolved ->
            val label = try { resolved.loadLabel(manager).toString().take(256) }
                catch (_: RuntimeException) { resolved.activityInfo.packageName }
            resolved to label
        }.sortedWith(compareBy<Pair<ResolveInfo, String>> { it.second.lowercase(java.util.Locale.ROOT) }
            .thenBy { it.first.activityInfo.packageName }.thenBy { it.first.activityInfo.name })
        val start = offset.coerceAtMost(entries.size)
        val end = (start.toLong() + limit).coerceAtMost(entries.size.toLong()).toInt()
        val apps = JSONArray()
        for (index in start until end) {
            if (destroyed || Thread.currentThread().isInterrupted) return JSONObject()
            val (resolved, label) = entries[index]
            val info = resolved.activityInfo
            apps.put(JSONObject().apply {
                put("packageName", info.packageName)
                put("activityName", info.name)
                put("label", label)
                put("system", info.applicationInfo.flags and
                    (ApplicationInfo.FLAG_SYSTEM or ApplicationInfo.FLAG_UPDATED_SYSTEM_APP) != 0)
                put("icon", icon(resolved))
            })
        }
        return JSONObject().apply {
            put("apps", apps)
            put("offset", start)
            put("limit", limit)
            put("total", entries.size)
            put("hasMore", end < entries.size)
            put("nextOffset", if (end < entries.size) end else JSONObject.NULL)
        }
    }

    private fun icon(resolved: ResolveInfo): String {
        val bitmap = Bitmap.createBitmap(48, 48, Bitmap.Config.ARGB_8888)
        try {
            val drawable = try { resolved.loadIcon(activity.packageManager) }
                catch (_: RuntimeException) { activity.packageManager.defaultActivityIcon }
            drawable.setBounds(0, 0, bitmap.width, bitmap.height)
            drawable.draw(Canvas(bitmap))
            val bytes = ByteArrayOutputStream().use { stream ->
                bitmap.compress(Bitmap.CompressFormat.PNG, 100, stream)
                stream.toByteArray()
            }
            return "data:image/png;base64," + Base64.encodeToString(bytes, Base64.NO_WRAP)
        } finally {
            bitmap.recycle()
        }
    }

    private fun launch(packageName: String, activityName: String, reply: JavaScriptReplyProxy, requestId: String) {
        // Resolve the exact launcher entry again; never accept a URI, arbitrary action or intent extras.
        val exists = launcherActivities(packageName).any {
            it.activityInfo.packageName == packageName && it.activityInfo.name == activityName
        }
        if (!exists) {
            send(reply, requestId, error = "app_not_launchable")
            return
        }
        main.post {
            if (destroyed || activity.isDestroyed || activity.isFinishing) return@post
            try {
                activity.startActivity(Intent(Intent.ACTION_MAIN).apply {
                    addCategory(Intent.CATEGORY_LAUNCHER)
                    component = ComponentName(packageName, activityName)
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED)
                })
                send(reply, requestId, JSONObject().put("launched", true)
                    .put("packageName", packageName).put("activityName", activityName))
            } catch (_: ActivityNotFoundException) {
                send(reply, requestId, error = "app_not_launchable")
            } catch (_: SecurityException) {
                send(reply, requestId, error = "permission_denied")
            } catch (_: RuntimeException) {
                send(reply, requestId, error = "launch_failed")
            }
        }
    }

    private fun schedule(reply: JavaScriptReplyProxy, requestId: String, work: () -> JSONObject?) {
        try {
            worker.execute {
                if (destroyed) return@execute
                try {
                    work()?.let { send(reply, requestId, it) }
                } catch (_: SecurityException) {
                    send(reply, requestId, error = "permission_denied")
                } catch (_: Exception) {
                    send(reply, requestId, error = "apps_unavailable")
                }
            }
        } catch (_: RejectedExecutionException) {
            send(reply, requestId, error = "apps_busy")
        }
    }

    private fun send(reply: JavaScriptReplyProxy, requestId: String, data: JSONObject? = null, error: String? = null) {
        main.post {
            if (destroyed || activity.isDestroyed || !WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) return@post
            try {
                reply.postMessage(JSONObject().apply {
                    put("type", "androidApps")
                    put("requestId", requestId)
                    put("ok", error == null)
                    if (data != null) put("data", data)
                    if (error != null) put("error", error)
                }.toString())
            } catch (_: RuntimeException) {
                // WebView navigation or teardown can invalidate a reply proxy.
            }
        }
    }

    fun destroy() {
        destroyed = true
        worker.shutdownNow()
        main.removeCallbacksAndMessages(null)
    }
}
