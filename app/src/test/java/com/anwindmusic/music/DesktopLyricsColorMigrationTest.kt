package com.anwindmusic.music

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Test

class DesktopLyricsColorMigrationTest {
    @Test fun oldDefaultBecomesWhiteAndCustomColorsSurvive() {
        assertEquals(0xFFFFFFFF.toInt(), readDesktopLyricsContextColor(JSONObject()))
        assertEquals(0xFFFFFFFF.toInt(), readDesktopLyricsContextColor(JSONObject().put("desktopLyricsContextColor", 0xFFD5D5DE.toInt())))
        assertEquals(0xFF336699.toInt(), readDesktopLyricsContextColor(JSONObject().put("desktopLyricsContextColor", 0xFF336699.toInt())))
    }

    @Test fun explicitGraySelectionInCurrentVersionSurvives() {
        val settings = JSONObject().put("desktopLyricsContextColor", 0xFFD5D5DE.toInt()).put("desktopLyricsColorVersion", 2)
        assertEquals(0xFFD5D5DE.toInt(), readDesktopLyricsContextColor(settings))
    }
}
