package com.linbox.apps.browser

import org.junit.Assert.*
import org.junit.Test

class BrowserPreferencesTest {
    @Test fun defaultsPreserveExistingBehavior() {
        val prefs = BrowserPreferences()
        assertTrue(prefs.javaScriptEnabled)
        assertTrue(prefs.loadImages)
        assertTrue(prefs.acceptCookies)
        assertFalse(prefs.acceptThirdPartyCookies)
        assertTrue(prefs.allowPopups)
        assertFalse(prefs.mediaRequiresGesture)
        assertTrue(prefs.rememberHistory)
        assertTrue(prefs.blockMixedContent)
        assertEquals(100, prefs.textZoom)
    }

    @Test fun normalizesCorruptStoredValues() {
        val low = BrowserPreferences(textZoom = Int.MIN_VALUE, searchEngine = "javascript:alert(1)", textEncoding = "unknown").normalized()
        val high = BrowserPreferences(textZoom = Int.MAX_VALUE, textEncoding = "gbk").normalized()
        assertEquals(50, low.textZoom)
        assertEquals("bing", low.searchEngine)
        assertEquals("UTF-8", low.textEncoding)
        assertEquals(200, high.textZoom)
        assertEquals("GBK", high.textEncoding)
        assertEquals(high, high.normalized())
    }

    @Test fun searchCannotInjectParametersOrFragments() {
        val url = BrowserPreferences().searchUrl(" 中文 &q=unsafe#fragment ")
        assertEquals("https://www.bing.com/search?q=%E4%B8%AD%E6%96%87%20%26q%3Dunsafe%23fragment", url)
        assertFalse(url.contains("#"))
        assertEquals(1, url.count { it == '?' })
    }

    @Test fun allSearchChoicesUseTheSelectedProvider() {
        val expected = mapOf("bing" to "https://www.bing.com/search?q=hello", "baidu" to "https://www.baidu.com/s?wd=hello",
            "google" to "https://www.google.com/search?q=hello", "duckduckgo" to "https://duckduckgo.com/?q=hello")
        expected.forEach { (engine, url) -> assertEquals(url, BrowserPreferences(searchEngine = engine).searchUrl("hello")) }
    }

    @Test fun contentChangesRequireReloadButLiveControlsDoNot() {
        val base = BrowserPreferences()
        listOf(base.copy(javaScriptEnabled = false), base.copy(loadImages = false),
            base.copy(domStorageEnabled = false), base.copy(blockMixedContent = false), base.copy(textEncoding = "GBK"))
            .forEach { assertTrue(it.requiresReloadFrom(base)) }
        listOf(base, base.copy(textZoom = 150), base.copy(rememberHistory = false),
            base.copy(allowPopups = false), base.copy(allowCamera = false), base.copy(mediaRequiresGesture = true),
            base.copy(acceptThirdPartyCookies = true)).forEach { assertFalse(it.requiresReloadFrom(base)) }
    }

    @Test fun deniedCapabilitiesCannotBeGrantedByAnOlderPendingPrompt() {
        val camera = "android.webkit.resource.VIDEO_CAPTURE"
        val microphone = "android.webkit.resource.AUDIO_CAPTURE"
        val deniedCamera = BrowserPreferences(allowCamera = false)
        assertFalse(deniedCamera.permitsMediaRequest(arrayOf(camera)))
        assertFalse(deniedCamera.permitsMediaRequest(arrayOf(camera, microphone)))
        assertTrue(deniedCamera.permitsMediaRequest(arrayOf(microphone)))
        assertFalse(BrowserPreferences(allowMicrophone = false).permitsMediaRequest(arrayOf(microphone)))
    }

    @Test fun unknownOrEmptyMediaRequestsAreDenied() {
        assertFalse(BrowserPreferences().permitsMediaRequest(emptyArray()))
        assertFalse(BrowserPreferences().permitsMediaRequest(arrayOf("android.webkit.resource.PROTECTED_MEDIA_ID")))
        assertTrue(BrowserPreferences().permitsMediaRequest(arrayOf("android.webkit.resource.AUDIO_CAPTURE")))
    }
}
