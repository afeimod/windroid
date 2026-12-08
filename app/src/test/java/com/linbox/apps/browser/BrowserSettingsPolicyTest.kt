package com.linbox.apps.browser

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class BrowserSettingsPolicyTest {
    @Test fun blankRestoresBuiltInHome() {
        assertEquals("linbox://home", BrowserSettingsPolicy.homepage("  "))
        assertEquals("linbox://home", BrowserSettingsPolicy.homepage("linbox://home"))
    }

    @Test fun bareHostGetsHttpsAndWhitespaceIsTrimmed() {
        assertEquals("https://example.com/home?q=one#top", BrowserSettingsPolicy.homepage(" example.com/home?q=one#top "))
    }

    @Test fun explicitHttpAndHttpsRemainUnchanged() {
        assertEquals("http://192.168.1.1:8080/", BrowserSettingsPolicy.homepage("http://192.168.1.1:8080/"))
        assertEquals("https://example.com/", BrowserSettingsPolicy.homepage("https://example.com/"))
    }

    @Test fun executableAndLocalSchemesAreRejected() {
        listOf("javascript:alert(1)", "file:///sdcard/a.html", "content://media/1", "data:text/html,hi", "linbox://other").forEach {
            assertNull(it, BrowserSettingsPolicy.homepage(it))
        }
    }

    @Test fun malformedOrCredentialBearingAddressesAreRejected() {
        listOf("https://", "https:///path", "not a hostname", "https://user:password@example.com", "https://example.com/\nnext").forEach {
            assertNull(it, BrowserSettingsPolicy.homepage(it))
        }
    }
}
