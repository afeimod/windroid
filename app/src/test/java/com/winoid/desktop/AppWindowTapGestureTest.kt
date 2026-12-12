package com.winoid.desktop

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class AppWindowTapGestureTest {
    @Test fun tapHasOrderedNonZeroDurationAndKeepsOneContactDownTime() {
        var clock = 100L
        val pauses = mutableListOf<Long>()
        val samples = mutableListOf<AppWindowTapGesture.Sample>()
        AppWindowTapGesture.run({ clock }, { pauses += it; clock += it }, { samples += it })
        assertEquals(listOf(true, false), samples.map { it.down })
        assertEquals(listOf(100L, 100L), samples.map { it.downTime })
        assertEquals(100L, samples.first().eventTime)
        assertTrue(samples.last().eventTime > samples.first().eventTime)
        assertEquals(listOf(16L), pauses)
    }

    @Test fun clockThatDoesNotAdvanceStillProducesValidUpTimestamp() {
        val samples = mutableListOf<AppWindowTapGesture.Sample>()
        AppWindowTapGesture.run({ 50L }, {}, { samples += it })
        assertEquals(51L, samples.last().eventTime)
    }
}
