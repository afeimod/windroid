package com.linbox.apps.browser

import org.junit.Assert.*
import org.junit.Test

class BrowserContextPolicyTest {
    private fun actions(target: BrowserContextTarget, clipboard: Boolean = true) =
        BrowserContextPolicy.entries(target, false, false, false, clipboard).map { it.action }.toSet()

    @Test fun privilegedSchemesNeverBecomeNavigationOrDownloads() {
        for (url in listOf("javascript:alert(1)", "file:///sdcard/private", "content://secrets/item", "intent://app", "about:config")) {
            assertFalse(url, BrowserContextPolicy.canNavigate(url))
            assertFalse(url, BrowserContextPolicy.canSave(url))
            val menu = actions(BrowserContextTarget(kind = "link", url = url))
            assertFalse(menu.contains(BrowserContextAction.OPEN_LINK))
            assertFalse(menu.contains(BrowserContextAction.SAVE_LINK))
            assertTrue(menu.contains(BrowserContextAction.COPY_LINK))
        }
        assertTrue(BrowserContextPolicy.canNavigate("https://example.com/path?q=1#part"))
        assertTrue(BrowserContextPolicy.canSave("blob:https://example.com/token"))
        assertTrue(BrowserContextPolicy.canSave("data:image/png;base64,AA=="))
        assertFalse(BrowserContextPolicy.canNavigate("https:relative"))
    }

    @Test fun linkedImageKeepsBothActualLinkAndImageActions() {
        val menu = actions(BrowserContextTarget(kind = "image", url = "https://cdn.example.com/full.png",
            linkUrl = "https://example.com/article", domAvailable = true))
        assertTrue(menu.containsAll(setOf(BrowserContextAction.OPEN_LINK, BrowserContextAction.SAVE_LINK,
            BrowserContextAction.PREVIEW, BrowserContextAction.SAVE_MEDIA, BrowserContextAction.COPY_MEDIA)))
    }

    @Test fun passwordsNeverExposeClipboardCopyCutOrSearch() {
        val menu = actions(BrowserContextTarget(password = true, editable = true, writable = true,
            selectedText = "even-if-bad-input", domAvailable = true))
        assertFalse(menu.contains(BrowserContextAction.COPY))
        assertFalse(menu.contains(BrowserContextAction.CUT))
        assertFalse(menu.contains(BrowserContextAction.SEARCH))
        assertTrue(menu.contains(BrowserContextAction.PASTE))
    }

    @Test fun readonlyTextCanCopyButCannotMutate() {
        val menu = actions(BrowserContextTarget(editable = true, writable = false, selectedText = "read only", domAvailable = true))
        assertTrue(menu.contains(BrowserContextAction.COPY))
        assertTrue(menu.contains(BrowserContextAction.SEARCH))
        assertFalse(menu.contains(BrowserContextAction.CUT))
        assertFalse(menu.contains(BrowserContextAction.PASTE))
    }

    @Test fun remoteFrameOrDisabledJavascriptDoesNotOfferDomCommands() {
        val menu = actions(BrowserContextTarget(domAvailable = false))
        assertFalse(menu.contains(BrowserContextAction.SELECT_ALL))
        assertFalse(menu.contains(BrowserContextAction.SOURCE))
        assertFalse(menu.contains(BrowserContextAction.SAVE_PAGE))
        assertTrue(menu.containsAll(setOf(BrowserContextAction.FIND, BrowserContextAction.HOME, BrowserContextAction.REFRESH)))
    }

    @Test fun mediaWithoutDownloadableUrlStillHasActualPlaybackControls() {
        val menu = actions(BrowserContextTarget(kind = "audio", domAvailable = true))
        assertTrue(menu.containsAll(setOf(BrowserContextAction.PLAY_PAUSE, BrowserContextAction.MUTE, BrowserContextAction.LOOP)))
        assertFalse(menu.contains(BrowserContextAction.SAVE_MEDIA))
        assertFalse(menu.contains(BrowserContextAction.COPY_MEDIA))
    }

    @Test fun navigationAndClipboardAvailabilityAreRepresentedHonestly() {
        val entries = BrowserContextPolicy.entries(BrowserContextTarget(editable = true, writable = true),
            canGoBack = false, canGoForward = true, loading = true, hasClipboard = false)
        assertFalse(entries.single { it.action == BrowserContextAction.BACK }.enabled)
        assertTrue(entries.single { it.action == BrowserContextAction.FORWARD }.enabled)
        assertFalse(entries.single { it.action == BrowserContextAction.PASTE }.enabled)
        assertTrue(entries.any { it.action == BrowserContextAction.STOP })
        assertFalse(entries.any { it.action == BrowserContextAction.REFRESH })
    }
}
