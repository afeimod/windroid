package com.linbox.apps.browser

import java.net.URI

/** Keep homepage settings navigable and reject executable or local-file schemes. */
internal object BrowserSettingsPolicy {
    const val BUILT_IN_HOME = "linbox://home"

    fun homepage(input: String): String? {
        val value = input.trim()
        if (value.isEmpty() || value == BUILT_IN_HOME) return BUILT_IN_HOME
        val candidate = if ("://" in value) value else "https://$value"
        return runCatching {
            val uri = URI(candidate)
            if (uri.scheme.lowercase() !in setOf("http", "https") || uri.host.isNullOrBlank() || uri.rawUserInfo != null) null
            else candidate
        }.getOrNull()
    }
}
