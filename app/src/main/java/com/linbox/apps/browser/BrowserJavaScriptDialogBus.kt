package com.linbox.apps.browser

import com.linbox.core.input.keyboardAware
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.webkit.JsPromptResult
import android.webkit.JsResult
import android.webkit.WebView
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier

/** JavaScript dialogs share the clipped XP modal portal, including prompt input. */
internal object BrowserJavaScriptDialogBus {
    class Request(
        val owner: WebView?,
        val origin: String,
        val message: String,
        val initialValue: String?,
        val alert: Boolean,
        val valid: () -> Boolean,
        val result: JsResult
    )

    var pending by mutableStateOf<Request?>(null)
        private set
    private val handler = Handler(Looper.getMainLooper())
    private var expiry: Runnable? = null

    fun show(view: WebView?, url: String?, message: String?, result: JsResult?, initialValue: String? = null, alert: Boolean = false, valid: () -> Boolean) {
        if (result == null) return
        cancel()
        if (!valid()) { result.cancel(); return }
        val origin = runCatching {
            val uri = Uri.parse(url.orEmpty())
            if (uri.host != null) "${uri.scheme}://${uri.encodedAuthority}" else "Website"
        }.getOrDefault("Website")
        val request = Request(view, origin, message.orEmpty().take(16_384), initialValue, alert, valid, result)
        pending = request
        expiry = Runnable { if (pending === request) cancel() }.also { handler.postDelayed(it, 120_000L) }
    }

    fun complete(accepted: Boolean, value: String = "") {
        val request = pending ?: return
        pending = null
        expiry?.let(handler::removeCallbacks)
        expiry = null
        runCatching {
            if (!accepted || !request.valid()) request.result.cancel()
            else if (request.result is JsPromptResult) request.result.confirm(value)
            else request.result.confirm()
        }
    }

    fun cancel(owner: WebView? = null) {
        if (owner == null || pending?.owner === owner) complete(false)
    }
}

@Composable
internal fun BrowserJavaScriptDialog() {
    val request = BrowserJavaScriptDialogBus.pending ?: return
    var value by remember(request) { mutableStateOf(request.initialValue.orEmpty()) }
    BrowserAlertDialog(
        onDismissRequest = { BrowserJavaScriptDialogBus.cancel() },
        title = { Text(request.origin) },
        text = {
            Column {
                Text(request.message)
                if (request.result is JsPromptResult) {
                    OutlinedTextField(value = value, onValueChange = { value = it }, keyboardOptions = androidx.compose.foundation.text.KeyboardOptions(), modifier = Modifier.fillMaxWidth().keyboardAware(value = { value }, onValue = { value = it }))
                }
            }
        },
        confirmButton = { TextButton(onClick = { BrowserJavaScriptDialogBus.complete(true, value) }) { Text("OK") } },
        dismissButton = if (request.alert) null else {
            { TextButton(onClick = { BrowserJavaScriptDialogBus.cancel() }) { Text("Cancel") } }
        }
    )
}
