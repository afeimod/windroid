package com.winoid.desktop

import org.junit.Assert.*
import org.junit.Test

class TrackpadGestureSessionTest {
    @Test fun physicalUpRejectsQueuedDownAndMoveBeforeJavascriptReceivesEnd() {
        val sessions = TrackpadGestureSession()
        val first = sessions.observe("start", true)
        assertTrue(sessions.accepts(first))
        assertEquals(first, sessions.observe("end", false))
        assertFalse(sessions.accepts(first))
    }

    @Test fun additionalFingersShareTokenUntilLastContactEnds() {
        val sessions = TrackpadGestureSession()
        val first = sessions.observe("start", true)
        assertEquals(first, sessions.observe("start", true))
        assertEquals(first, sessions.observe("end", true))
        assertTrue(sessions.accepts(first))
        sessions.observe("end", false)
        assertFalse(sessions.accepts(first))
    }

    @Test fun delayedOldGestureCannotPressDuringNewPhysicalGesture() {
        val sessions = TrackpadGestureSession()
        val first = sessions.observe("start", true)
        sessions.observe("cancel", false)
        val second = sessions.observe("start", true)
        assertTrue(second > first)
        assertFalse(sessions.accepts(first))
        assertTrue(sessions.accepts(second))
        assertFalse(sessions.accepts(0))
    }

    @Test fun lifecycleInvalidationDoesNotReuseTheOldToken() {
        val sessions = TrackpadGestureSession()
        val first = sessions.observe("start", true)
        sessions.invalidate()
        assertFalse(sessions.accepts(first))
        // Root may still report cancellation of the old contacts after pause.
        assertEquals(first, sessions.observe("cancel", false))
        val second = sessions.observe("start", true)
        assertTrue(second > first)
        assertFalse(sessions.accepts(first))
    }
}
