package com.winoid.desktop

import org.junit.Assert.assertEquals
import org.junit.Test

class MediaMimeTest {
    @Test fun textNamesResolveWithoutDependingOnProviderMimeOrPlatformExtensionTables() {
        for ((name, expected) in listOf(
            "notes.TXT" to "text/plain", "lyrics.LRC" to "text/plain",
            "script.py" to "text/x-python", "settings.JSON" to "application/json",
            "events.yaml" to "text/yaml", "captions.srt" to "text/plain"
        )) {
            for (reported in listOf(null, "application/octet-stream", "binary/octet-stream", "application/unknown", "application/x-python")) {
                assertEquals("$name reported as $reported", expected, resolvedStorageMime(name, reported))
            }
        }
    }

    @Test fun declaredTextMimesRemainNormalizedWhenNoKnownExtensionIsPresent() {
        assertEquals("application/json", resolvedStorageMime("data", " Application/JSON; charset=utf-8 "))
        assertEquals("text/plain", resolvedStorageMime("notes", "TEXT/PLAIN"))
    }

    @Test fun existingAudioFallbackStillCorrectsGenericAndWrongProviderMimes() {
        assertEquals("audio/mpeg", resolvedStorageMime("song.MP3", "application/octet-stream"))
        assertEquals("audio/flac", resolvedStorageMime("song.flac", "text/plain"))
        assertEquals("audio/mp4", resolvedStorageMime("song.m4a", null))
        assertEquals("audio/ogg", resolvedStorageMime("song.opus", "application/unknown"))
    }
}
