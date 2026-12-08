package com.anwindmusic.music

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class MusicEngineLyricsRefreshTest {
    @Test fun sameSongRefreshFailureRetainsExistingLyrics() {
        val current = LyricsDoc(listOf(LyricLine(0, "current")), "local")
        assertEquals(current, preserveLyricsAfterRefresh(current, null, sameSong = true))
    }

    @Test fun successfulRefreshReplacesLyricsAndNewSongFailureClearsThem() {
        val current = LyricsDoc(listOf(LyricLine(0, "old")), "local")
        val fetched = LyricsDoc(listOf(LyricLine(0, "fresh")), "provider")
        assertEquals(fetched, preserveLyricsAfterRefresh(current, fetched, sameSong = true))
        assertNull(preserveLyricsAfterRefresh(current, null, sameSong = false))
    }
}
