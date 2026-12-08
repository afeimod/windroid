package com.anwindmusic.music

import org.junit.Assert.*
import org.junit.Test

class DesktopLyricsSnapshotTest {
    private val doc = LyricsDoc(listOf(LyricLine(1000, "first", "一"), LyricLine(3000, "second", "二")), "local")
    private fun snapshot(position: Long, playing: Boolean = true, loading: Boolean = false,
        preparing: Boolean = false, settings: MusicSettings = MusicSettings(desktopLyricsEnabled = true),
        lyrics: LyricsDoc? = doc, name: String? = "Song", durationMs: Long = 0L) = DesktopLyricsSnapshot.create(
            name, "Artist", lyrics, position, playing, preparing, loading, settings, durationMs)

    @Test fun keepsPairStableAndHighlightsLowerLineAtItsTimestamp() {
        val lyrics = LyricsDoc(listOf(
            LyricLine(1000, "first", "一"), LyricLine(3000, "second", "二"),
            LyricLine(5000, "third", "三")
        ), "local")
        val first = snapshot(1500, lyrics = lyrics)
        assertEquals("", first.text)
        assertEquals("", first.status)
        assertEquals("", first.title)
        assertEquals("", first.translation)
        assertEquals("", first.next)
        assertEquals(listOf("first", "second"), first.lines.map { it.text })
        assertEquals(listOf(true, false), first.lines.map { it.active })
        assertEquals(listOf(0, 1), first.lines.map { it.slot })
        val second = snapshot(3500, lyrics = lyrics)
        assertEquals(listOf("first", "second"), second.lines.map { it.text })
        assertEquals(listOf(false, true), second.lines.map { it.active })
        assertEquals(listOf(0, 1), second.lines.map { it.slot })
        val third = snapshot(5500, lyrics = lyrics)
        assertEquals(listOf("third"), third.lines.map { it.text })
        assertTrue(third.lines.single().active)
    }
    @Test fun beforeFirstTimestampShowsLyricsButNoPlaybackStatus() {
        assertEquals("", snapshot(0).text)
        assertEquals("", snapshot(0).translation)
        assertEquals("", snapshot(0).next)
        assertEquals(listOf("first", "second"), snapshot(0).lines.map { it.text })
        assertTrue(snapshot(0).lines.none { it.active })
    }
    @Test fun changingSongAndMissingLyricsCannotExposePreviousLineOrPlaybackText() {
        assertEquals("", snapshot(3500, lyrics = null).text)
        assertEquals("", snapshot(3500, lyrics = null).translation)
        assertEquals("", snapshot(3500, lyrics = null).next)
        assertEquals("", snapshot(3500, name = null).text)
        assertEquals("", snapshot(3500, name = null).title)
        assertEquals("", snapshot(3500, name = null).translation)
        assertEquals("", snapshot(3500, name = null).next)
    }
    @Test fun keepsAvailableLyricsVisibleDuringRefreshAndPreparation() {
        val refreshing = snapshot(1500, loading = true)
        assertTrue(refreshing.hasTimedLyrics)
        assertEquals(listOf("first", "second"), refreshing.lines.map { it.text })
        val preparing = snapshot(1500, preparing = true)
        assertTrue(preparing.hasTimedLyrics)
        assertEquals(listOf("first", "second"), preparing.lines.map { it.text })
        assertTrue(snapshot(1500, loading = true, lyrics = null).lines.isEmpty())
    }
    @Test fun appliesEnabledTranslationAndBoundedPresentationSettings() {
        val s = MusicSettings(desktopLyricsEnabled = false, showTranslation = false,
            desktopLyricsFontSize = 100, desktopLyricsColor = 0xffec4141.toInt(), desktopLyricsContextColor = 0xff336699.toInt(), desktopLyricsOpacity = Float.NaN)
        val out = snapshot(1500, settings = s)
        assertFalse(out.enabled)
        assertEquals("", out.translation)
        assertEquals(64, out.fontSize)
        assertEquals("#ec4141", out.color)
        assertEquals("#336699", out.contextColor)
        assertEquals(0f, out.opacity, 0.0001f)
        assertEquals(0f, snapshot(1500, settings = s.copy(desktopLyricsOpacity = -1f)).opacity, 0.0001f)
        assertEquals(0.65f, snapshot(1500, settings = s.copy(desktopLyricsOpacity = 0.65f)).opacity, 0.0001f)
    }
    @Test fun boundsLongUntrustedProviderText() {
        val long = "x".repeat(9000)
        val lyrics = LyricsDoc(listOf(LyricLine(0, long, long), LyricLine(1000, "current")), "provider")
        val settings = MusicSettings(desktopLyricsEnabled = true, desktopLyricsFullscreen = true, desktopLyricsLineCount = 1)
        val result = snapshot(500, lyrics = lyrics, name = long, settings = settings)
        assertEquals("", result.text)
        assertEquals("", result.translation)
        assertEquals(2048, result.lines.single().text.length)
        assertEquals(2048, result.lines.single().translation.length)
        assertEquals("", result.title)
    }

    @Test fun rendersBoundedRowsAroundCurrentLineAndCalculatesKaraokeProgress() {
        val lyrics = LyricsDoc(listOf(
            LyricLine(0, "zero", "零"), LyricLine(3000, "one", "一"),
            LyricLine(6000, "two", "二"), LyricLine(9000, "three", "三")
        ), "local")
        val out = snapshot(4500, lyrics = lyrics, settings = MusicSettings(
            desktopLyricsEnabled = true, desktopLyricsFullscreen = true, desktopLyricsLineCount = 3, desktopLyricsKtv = true
        ))
        assertEquals(listOf("zero", "one", "two"), out.lines.map { it.text })
        assertEquals(listOf(false, true, false), out.lines.map { it.active })
        assertEquals(listOf(0f, .5f, 0f), out.lines.map { it.progress })
        assertEquals(listOf("零", "一", "二"), out.lines.map { it.translation })
    }

    @Test fun desktopLyricLineCountIsClampedAndKaraokeProgressReflectsPlaybackPosition() {
        val lyrics = LyricsDoc(listOf(
            LyricLine(0, "zero"), LyricLine(3000, "one"),
            LyricLine(6000, "two"), LyricLine(9000, "three")
        ), "local")
        val out = snapshot(4500, playing = false, lyrics = lyrics, durationMs = 12000L, settings = MusicSettings(
            desktopLyricsEnabled = true, desktopLyricsFullscreen = true, desktopLyricsLineCount = 99, desktopLyricsKtv = true
        ))
        assertEquals(4, out.lines.size)
        assertEquals(listOf(false, true, false, false), out.lines.map { it.active })
        assertEquals(.5f, out.lines[1].progress, .0001f)
    }

    @Test fun pairedModeSkipsBlankTimestampRowsAndKeepsTheNextRealLyricVisible() {
        val lyrics = LyricsDoc(listOf(
            LyricLine(1000, "first"), LyricLine(2000, "   "), LyricLine(4000, "second"),
            LyricLine(5000, ""), LyricLine(7000, "third")
        ), "local")
        val beforeFirst = snapshot(0, lyrics = lyrics)
        assertEquals(listOf("first", "second"), beforeFirst.lines.map { it.text })
        assertFalse(beforeFirst.lines.any { it.text.isBlank() })
        val gap = snapshot(3000, lyrics = lyrics)
        assertEquals(listOf("first", "second"), gap.lines.map { it.text })
        assertTrue(gap.lines.first().active)
        val nextGap = snapshot(6000, lyrics = lyrics)
        assertEquals(listOf("first", "second"), nextGap.lines.map { it.text })
        assertEquals(listOf(false, true), nextGap.lines.map { it.active })
    }

    @Test fun pairModeAlternatesSlotsAndRestoresThePairAfterSeekingBackwards() {
        val lyrics = LyricsDoc((0..5).map { LyricLine(it * 1000L, "line-$it") }, "local")
        for (index in listOf(0, 1, 2, 3, 4, 5, 2, 1, 0)) {
            val out = snapshot(index * 1000L + 500, lyrics = lyrics)
            val pairStart = index / 2 * 2
            assertEquals(listOf("line-$pairStart", "line-${pairStart + 1}"), out.lines.map { it.text })
            assertEquals(listOf(index % 2 == 0, index % 2 == 1), out.lines.map { it.active })
            assertEquals(listOf(0, 1), out.lines.map { it.slot })
        }
    }

    @Test fun lockedSettingIsCarriedWithTheVisibleLyricSnapshot() {
        val locked = snapshot(3500, settings = MusicSettings(desktopLyricsEnabled = true, desktopLyricsLocked = true))
        assertTrue(locked.locked)
        assertTrue(locked.enabled)
        assertEquals(listOf("first", "second"), locked.lines.map { it.text })
        assertEquals(listOf(false, true), locked.lines.map { it.active })
        assertFalse(snapshot(3500).locked)
    }
}
