package com.linbox.apps.browser

import java.net.URI

/** The XP shell stores the C: drive and desktop preferences in its own protected web origin. */
internal object BrowserDataPolicy {
    private val protectedHosts = setOf("appassets.androidplatform.net", "linbox.local")

    fun mayClearWebsiteOrigin(origin: String): Boolean = runCatching {
        val uri = URI(origin)
        val host = uri.host?.lowercase() ?: return@runCatching false
        uri.scheme?.lowercase() in setOf("http", "https") && host !in protectedHosts
    }.getOrDefault(false)
}
