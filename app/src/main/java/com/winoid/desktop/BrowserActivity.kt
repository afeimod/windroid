package com.winoid.desktop

import java.net.URI
import java.util.Locale

/** Shared URL policy only. The former standalone BrowserActivity path has been removed. */
internal object BrowserUrlPolicy {
    fun normalize(value: String): String? {
        val text = value.trim()
        if (text.isEmpty() || text.length > 4096 || text.any { it.isWhitespace() || it.isISOControl() || it == '\\' }) return null
        return try {
            val uri = URI(text)
            val scheme = uri.scheme?.lowercase(Locale.ROOT)
            if (scheme !in setOf("http", "https") || uri.isOpaque || uri.rawUserInfo != null ||
                uri.rawAuthority?.contains('@') == true || uri.host.isNullOrBlank() ||
                uri.port !in -1..65535 || uri.host.equals("appassets.androidplatform.net", true)
            ) null else uri.toASCIIString()
        } catch (_: Exception) {
            null
        }
    }
}
