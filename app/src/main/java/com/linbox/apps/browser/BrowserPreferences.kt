package com.linbox.apps.browser

import java.net.URLEncoder

/** Browser-wide Internet options. Defaults preserve the existing browser behavior. */
data class BrowserPreferences(
    val javaScriptEnabled: Boolean = true,
    val loadImages: Boolean = true,
    val domStorageEnabled: Boolean = true,
    val acceptCookies: Boolean = true,
    val acceptThirdPartyCookies: Boolean = false,
    val allowPopups: Boolean = true,
    val mediaRequiresGesture: Boolean = false,
    val textZoom: Int = 100,
    val rememberHistory: Boolean = true,
    val blockMixedContent: Boolean = true,
    val allowCamera: Boolean = true,
    val allowMicrophone: Boolean = true,
    val allowLocation: Boolean = true,
    val searchEngine: String = "bing",
    val textEncoding: String = "UTF-8"
) {
    fun normalized(): BrowserPreferences = copy(
        textZoom = textZoom.coerceIn(50, 200),
        searchEngine = searchEngine.takeIf { it in SEARCH_ENGINES } ?: "bing",
        textEncoding = TEXT_ENCODINGS.firstOrNull { it.equals(textEncoding, ignoreCase = true) } ?: "UTF-8"
    )

    /** Search text is encoded as a query value; it can never inject another URL parameter. */
    fun searchUrl(query: String): String {
        val encoded = URLEncoder.encode(query.trim(), "UTF-8").replace("+", "%20")
        val prefix = when (normalized().searchEngine) {
            "baidu" -> "https://www.baidu.com/s?wd="
            "google" -> "https://www.google.com/search?q="
            "duckduckgo" -> "https://duckduckgo.com/?q="
            else -> "https://www.bing.com/search?q="
        }
        return prefix + encoded
    }

    /** Text zoom and request permissions apply live; document-content options need a reload. */
    internal fun requiresReloadFrom(previous: BrowserPreferences): Boolean =
        javaScriptEnabled != previous.javaScriptEnabled ||
            loadImages != previous.loadImages ||
            domStorageEnabled != previous.domStorageEnabled ||
            blockMixedContent != previous.blockMixedContent ||
            textEncoding != previous.textEncoding

    internal fun permitsMediaRequest(resources: Array<String>): Boolean = resources.isNotEmpty() && resources.all { resource ->
        when (resource) {
            "android.webkit.resource.VIDEO_CAPTURE" -> allowCamera
            "android.webkit.resource.AUDIO_CAPTURE" -> allowMicrophone
            else -> false
        }
    }

    companion object {
        val SEARCH_ENGINES: Set<String> = setOf("bing", "baidu", "google", "duckduckgo")
        val TEXT_ENCODINGS: Set<String> = linkedSetOf("UTF-8", "GBK", "GB18030", "ISO-8859-1")
    }
}
