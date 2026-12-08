package com.winoid.desktop

import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

class VideoPlaybackOptionsTest {
    @Test fun roundTripsPlatformOptionsAndOmitsUnavailableControls() {
        val options = VideoPlaybackOptions().update(JSONObject()
            .put("rate", 1.5).put("volume", 70).put("muted", true).put("aspect", "4:3")
            .put("subtitleDelayMs", -250).put("subtitleSize", 32).put("subtitleColor", "#aabbcc")
            .put("subtitleEncoding", "GB18030").put("repeat", "all").put("resume", false)
            .put("backgroundAudio", true).put("brightness", .5).put("shuffle", true))
        assertEquals(options, VideoPlaybackOptions().update(options.json()))
        assertEquals("#AABBCC", options.subtitleColor)
        assertFalse(options.json().has("decoder"))
        assertFalse(options.json().has("audioDelayMs"))
    }

    @Test fun rejectsRemovedKeysAndAmplificationBeyondPlatformVolume() {
        for (input in listOf(JSONObject().put("decoder", "software"), JSONObject().put("audioDelayMs", 100), JSONObject().put("volume", 101))) {
            assertThrows(IllegalArgumentException::class.java) { VideoPlaybackOptions().update(input) }
        }
        assertEquals(0, VideoPlaybackOptions().update(JSONObject().put("volume", 0)).volume)
        assertEquals(100, VideoPlaybackOptions().update(JSONObject().put("volume", 100)).volume)
    }

    @Test fun rejectsCoercionFractionalIntegersUnknownChoicesAndOutOfRangeValuesAtomically() {
        val original = VideoPlaybackOptions(volume = 70)
        val invalid = listOf(
            JSONObject().put("volume", "50"), JSONObject().put("volume", 1.5),
            JSONObject().put("muted", "false"), JSONObject().put("subtitleSize", 11),
            JSONObject().put("subtitleColor", 123456), JSONObject().put("subtitleColor", "#FFFFFFFF"),
            JSONObject().put("subtitleDelayMs", 600001), JSONObject().put("subtitleDelayMs", .5),
            JSONObject().put("subtitleEncoding", "UTF-7"), JSONObject().put("aspect", "stretch"),
            JSONObject().put("rate", 0), JSONObject().put("rate", 4.1), JSONObject().put("brightness", .01),
            JSONObject().put("volume", 20).put("repeat", "invalid")
        )
        invalid.forEach { assertThrows(IllegalArgumentException::class.java) { original.update(it) } }
        assertEquals(70, original.volume)
        assertEquals("off", original.repeat)
    }
}
