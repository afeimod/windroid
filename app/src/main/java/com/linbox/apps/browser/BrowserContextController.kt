package com.linbox.apps.browser

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.os.SystemClock
import android.webkit.WebView
import android.widget.Toast
import org.json.JSONObject
import org.json.JSONTokener
import java.util.UUID

/** All requests originate in native user input. There is deliberately no JavaScript interface. */
internal class BrowserContextController(
    private val view: WebView,
    private val tab: BrowserTab,
    private val manager: TabManager
) {
    private var request = 0L
    private var lastTime = -1000L
    private var lastX = -1f
    private var lastY = -1f

    fun invalidate() {
        request++
        lastTime = -1000L
        if (manager.activeTabId == tab.id) manager.ui?.onContextMenuDismiss()
    }

    fun isCurrent(target: BrowserContextTarget): Boolean =
        manager.hostVisible && manager.activeTabId == tab.id && !tab.destroyPending &&
            tab.webView === view && target.tabId == tab.id && target.epoch == tab.contextEpoch &&
            target.pageUrl == view.url.orEmpty() && tab.url == target.pageUrl

    fun show(x: Float, y: Float) {
        if (!manager.hostVisible || manager.activeTabId != tab.id || tab.webView !== view || !view.isShown) return
        val now = SystemClock.uptimeMillis()
        // showContextMenu / long-click / secondary UP can describe the same Chromium gesture.
        if (now - lastTime < 240 && kotlin.math.abs(lastX - x) < 8 && kotlin.math.abs(lastY - y) < 8) return
        lastTime = now; lastX = x; lastY = y
        val serial = ++request
        val epoch = tab.contextEpoch
        val page = view.url.orEmpty()
        val location = IntArray(2).also(view::getLocationInWindow)
        val scale = view.scale.takeIf { it.isFinite() && it > 0f } ?: 1f
        val token = UUID.randomUUID().toString()
        val hit = view.hitTestResult
        val fallback = when (hit?.type) {
            WebView.HitTestResult.ANCHOR_TYPE, WebView.HitTestResult.SRC_ANCHOR_TYPE ->
                BrowserContextTarget(kind = "link", url = hit.extra.orEmpty(), linkUrl = hit.extra.orEmpty())
            WebView.HitTestResult.IMAGE_TYPE, WebView.HitTestResult.SRC_IMAGE_ANCHOR_TYPE ->
                BrowserContextTarget(kind = "image", url = hit.extra.orEmpty())
            else -> BrowserContextTarget()
        }
        fun deliver(json: JSONObject?) {
            if (serial != request || epoch != tab.contextEpoch || manager.activeTabId != tab.id ||
                tab.webView !== view || !manager.hostVisible || view.url.orEmpty() != page || tab.url != page) return
            if (json?.optBoolean("cancelled") == true) return
            val target = if (json?.optBoolean("domAvailable") == true) BrowserContextTarget(
                kind = json.optString("kind", "page"),
                url = json.optString("url"), linkUrl = json.optString("linkUrl"),
                linkText = json.optString("linkText").take(16384), mimeType = json.optString("mimeType"),
                selectedText = if (json.optBoolean("password")) "" else json.optString("selectedText").take(1_048_576),
                editable = json.optBoolean("editable"), writable = json.optBoolean("writable"),
                password = json.optBoolean("password"), selectable = json.optBoolean("selectable"),
                canSelectAll = json.optBoolean("canSelectAll", true),
                domAvailable = true, paused = json.optBoolean("paused", true),
                muted = json.optBoolean("muted"), loop = json.optBoolean("loop"), token = token
            ) else fallback
            manager.ui?.onContextMenu(target.copy(tabId = tab.id, epoch = epoch, pageUrl = page,
                anchorX = location[0] + x, anchorY = location[1] + y))
        }
        // Enqueue immediately, before ExposedWebView returns null from startActionMode. Chromium
        // can clear its native selection when ActionMode is rejected; clone the DOM range first.
        if (view.settings.javaScriptEnabled) {
            runCatching {
                view.evaluateJavascript(BrowserContextScripts.collect(x / scale, y / scale, token)) { result ->
                    deliver(parse(result))
                }
            }.onFailure { deliver(null) }
        } else deliver(null)
    }

    fun reopen(target: BrowserContextTarget) {
        if (!isCurrent(target)) return
        lastTime = -1000L
        val location = IntArray(2).also(view::getLocationInWindow)
        show(target.anchorX - location[0], target.anchorY - location[1])
    }

    fun command(target: BrowserContextTarget, action: String, text: String = "", done: (JSONObject?) -> Unit = {}) {
        if (!isCurrent(target) || !target.domAvailable || target.token.isBlank()) return
        runCatching {
            view.evaluateJavascript(BrowserContextScripts.command(target.token, action, text)) { result ->
                if (!isCurrent(target)) return@evaluateJavascript
                val json = parse(result)
                if (json?.optBoolean("ok") != true) toast("目标或选区已变化，无法完成操作")
                else if (action == "playPause") {
                    view.postDelayed({
                        if (isCurrent(target)) view.evaluateJavascript(
                            "!!(window.__winoidContextTarget&&window.__winoidContextTarget.token===${JSONObject.quote(target.token)}&&window.__winoidContextTarget.mediaError)"
                        ) { error -> if (error == "true") toast("网页限制了播放，请点击网页中的播放按钮") }
                    }, 250)
                }
                done(json)
            }
        }.onFailure { toast("网页暂时无法执行此操作") }
    }

    fun copy(text: String, label: String = "网页内容") {
        val clipboard = view.context.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager ?: return
        clipboard.setPrimaryClip(ClipData.newPlainText(label, text))
    }

    fun clipboardText(): String? {
        val clipboard = view.context.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager ?: return null
        // Only called by an explicit Paste action. Do not coerce URIs or launch content providers.
        return clipboard.primaryClip?.takeIf { it.itemCount > 0 }?.getItemAt(0)?.text?.toString()?.take(1_048_576)
    }

    fun hasClipboardText(): Boolean {
        val clipboard = view.context.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager ?: return false
        return clipboard.hasPrimaryClip() && clipboard.primaryClipDescription?.hasMimeType("text/*") == true
    }

    private fun toast(message: String) { Toast.makeText(view.context, message, Toast.LENGTH_SHORT).show() }

    private fun parse(value: String?): JSONObject? = runCatching {
        when (val decoded = JSONTokener(value ?: "null").nextValue()) {
            is JSONObject -> decoded
            is String -> JSONObject(decoded)
            else -> null
        }
    }.getOrNull()
}
