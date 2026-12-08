package com.linbox.apps.browser

import org.junit.Assert.*
import org.junit.Test

class BrowserDataPolicyTest {
    @Test fun desktopDriveAndPackagedResourceOriginsAreProtected() {
        listOf("https://appassets.androidplatform.net", "https://appassets.androidplatform.net:443",
            "http://APPASSETS.ANDROIDPLATFORM.NET", "https://linbox.local", "http://linbox.local:8080")
            .forEach { assertFalse(it, BrowserDataPolicy.mayClearWebsiteOrigin(it)) }
    }

    @Test fun onlyRealHttpWebsiteOriginsCanBeCleared() {
        listOf("https://example.com", "http://localhost:8080", "https://appassets.androidplatform.net.example.com",
            "https://linbox.local.example.com").forEach { assertTrue(it, BrowserDataPolicy.mayClearWebsiteOrigin(it)) }
    }

    @Test fun malformedAndDeviceUriSchemesAreNotDeleted() {
        listOf("", "not a URL", "file:///android_asset/www/index.html", "content://downloads/file", "linbox://home",
            "javascript:alert(1)", "data:text/html,hello", "https://", "ftp://example.com")
            .forEach { assertFalse(it, BrowserDataPolicy.mayClearWebsiteOrigin(it)) }
    }
}
