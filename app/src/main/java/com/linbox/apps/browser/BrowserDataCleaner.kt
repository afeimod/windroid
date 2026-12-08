package com.linbox.apps.browser

import android.content.Context
import android.webkit.CookieManager
import android.webkit.WebStorage
import android.webkit.WebView
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import kotlin.coroutines.resume

/** Only the categories explicitly selected by the user are cleared. Files and bookmarks are untouched. */
internal object BrowserDataCleaner {
    suspend fun clear(
        context: Context,
        history: Boolean,
        cache: Boolean,
        cookies: Boolean,
        siteStorage: Boolean
    ): String {
        val results = mutableListOf<String>()
        suspend fun perform(label: String, action: suspend () -> Unit) {
            try {
                action()
                results += "$label：已清理"
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (error: Exception) {
                results += "$label：失败（${error.message ?: error.javaClass.simpleName}）"
            }
        }
        if (history) perform("浏览历史") {
            BrowserEngine.clearHistory()
            withContext(Dispatchers.Main.immediate) {
                BrowserSessions.forEachTab { tab ->
                    tab.webView?.clearHistory()
                    tab.canGoBack = tab.webView?.canGoBack() == true
                    tab.canGoForward = tab.webView?.canGoForward() == true
                }
            }
        }
        if (cache) perform("网页缓存") {
            withContext(Dispatchers.Main.immediate) {
                var view: WebView? = null
                BrowserSessions.forEachTab { if (view == null) view = it.webView }
                if (view != null) view!!.clearCache(true)
                else {
                    val temporary = WebView(context.applicationContext)
                    try { temporary.clearCache(true) } finally { temporary.destroy() }
                }
            }
        }
        if (cookies) perform("Cookie") {
            withContext(Dispatchers.Main.immediate) {
                val manager = CookieManager.getInstance()
                suspendCancellableCoroutine<Unit> { continuation ->
                    manager.removeAllCookies {
                        manager.flush()
                        if (continuation.isActive) continuation.resume(Unit)
                    }
                }
            }
        }
        if (siteStorage) perform("网站存储") {
            withContext(Dispatchers.Main.immediate) {
                val storage = WebStorage.getInstance()
                val origins = readOrigins(storage)
                val targets = origins.keys.filterIsInstance<String>().filter(BrowserDataPolicy::mayClearWebsiteOrigin)
                targets.forEach(storage::deleteOrigin)
                val remaining = readOrigins(storage).keys.filterIsInstance<String>()
                    .filter(BrowserDataPolicy::mayClearWebsiteOrigin).toSet()
                if (targets.any { it in remaining }) throw IllegalStateException("部分网站存储仍在使用，请关闭网页后重试")
            }
        }
        return results.joinToString("\n").ifEmpty { "未选择清理项目。" } +
            if (siteStorage) "\n已保留 XP 桌面文件、桌面设置与内置资源存储。" else ""
    }

    private suspend fun readOrigins(storage: WebStorage): Map<*, *> = suspendCancellableCoroutine { continuation ->
        storage.getOrigins { origins ->
            if (continuation.isActive) continuation.resume(origins ?: emptyMap<String, Any>())
        }
    }
}
