package com.linbox.apps.browser

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.os.Handler
import android.os.Looper
import android.webkit.GeolocationPermissions
import android.webkit.PermissionRequest
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.*

/** Two explicit gates: a site prompt inside XP, then Android's runtime permission dialog. */
internal object BrowserPermissionBus {
    class Pending(
        val origin: String,
        val labels: List<String>,
        val permissions: Array<String>,
        val valid: () -> Boolean,
        val complete: (Set<String>) -> Unit,
        val source: PermissionRequest? = null
    )

    var pending by mutableStateOf<Pending?>(null)
        private set
    var awaitingSystem by mutableStateOf(false)
        private set
    var launchSystem: ((Array<String>) -> Unit)? = null
    private val handler = Handler(Looper.getMainLooper())
    private var expiry: Runnable? = null
    private var systemRequest: Pending? = null
    val isRequestingSystemPermission: Boolean get() = systemRequest != null

    private fun offer(request: Pending) {
        if (systemRequest != null) { request.complete(emptySet()); return }
        cancel()
        if (!request.valid() || !request.origin.startsWith("https://")) {
            request.complete(emptySet())
            return
        }
        pending = request
        expiry = Runnable { if (pending === request) cancel() }.also { handler.postDelayed(it, 120_000L) }
    }

    fun request(request: PermissionRequest, valid: () -> Boolean) {
        val supported = request.resources.filter {
            it == PermissionRequest.RESOURCE_VIDEO_CAPTURE || it == PermissionRequest.RESOURCE_AUDIO_CAPTURE
        }
        val permissions = supported.map {
            if (it == PermissionRequest.RESOURCE_VIDEO_CAPTURE) Manifest.permission.CAMERA else Manifest.permission.RECORD_AUDIO
        }.distinct().toTypedArray()
        if (permissions.isEmpty()) { request.deny(); return }
        offer(Pending(request.origin.toString(), supported.map {
            if (it == PermissionRequest.RESOURCE_VIDEO_CAPTURE) "Camera" else "Microphone"
        }, permissions, valid, { granted ->
            val resources = supported.filter {
                val permission = if (it == PermissionRequest.RESOURCE_VIDEO_CAPTURE) Manifest.permission.CAMERA else Manifest.permission.RECORD_AUDIO
                permission in granted
            }.toTypedArray()
            runCatching { if (resources.isEmpty()) request.deny() else request.grant(resources) }
        }, request))
    }

    fun requestLocation(origin: String, callback: GeolocationPermissions.Callback, valid: () -> Boolean) {
        offer(Pending(origin, listOf("Location"), arrayOf(Manifest.permission.ACCESS_COARSE_LOCATION, Manifest.permission.ACCESS_FINE_LOCATION), valid, { granted ->
            callback.invoke(origin, Manifest.permission.ACCESS_COARSE_LOCATION in granted || Manifest.permission.ACCESS_FINE_LOCATION in granted, false)
        }))
    }

    fun approve(context: Context) {
        val request = pending ?: return
        if (!request.valid()) { cancel(); return }
        val needed = request.permissions.filter { context.checkSelfPermission(it) != PackageManager.PERMISSION_GRANTED }
        if (needed.isEmpty()) {
            finish(request.permissions.toSet())
        } else {
            awaitingSystem = true
            systemRequest = request
            val launch = launchSystem
            if (launch == null) {
                systemRequest = null
                cancel()
            } else {
                runCatching { launch(needed.toTypedArray()) }.onFailure {
                    systemRequest = null
                    cancel()
                }
            }
        }
    }

    fun onSystemResult(context: Context) {
        val request = systemRequest ?: return
        systemRequest = null
        if (pending !== request) return
        val granted = request.permissions.filter { context.checkSelfPermission(it) == PackageManager.PERMISSION_GRANTED }.toSet()
        finish(granted)
    }

    private fun finish(granted: Set<String>) {
        val request = pending ?: return
        pending = null
        awaitingSystem = false
        expiry?.let(handler::removeCallbacks)
        expiry = null
        request.complete(if (request.valid()) granted else emptySet())
    }

    fun cancel(source: PermissionRequest? = null) {
        if (source != null && pending?.source !== source) {
            return
        }
        finish(emptySet())
    }
}

@Composable
internal fun BrowserPermissionPrompt() {
    val request = BrowserPermissionBus.pending ?: return
    val context = androidx.compose.ui.platform.LocalContext.current
    if (BrowserPermissionBus.awaitingSystem) return
    BrowserAlertDialog(
        onDismissRequest = { BrowserPermissionBus.cancel() },
        title = { Text("Website permission") },
        text = { Text("${request.origin}\n\nAllow access to ${request.labels.joinToString()}? Android will ask for device permission if needed.") },
        confirmButton = { TextButton(onClick = { BrowserPermissionBus.approve(context) }) { Text("Allow") } },
        dismissButton = { TextButton(onClick = { BrowserPermissionBus.cancel() }) { Text("Deny") } }
    )
}
