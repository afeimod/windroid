package com.winoid.desktop

import org.junit.Assert.*
import org.junit.Test

class MusicPointerStreamTest {
    @Test fun acceptedDragKeepsItsOwnerOutsideTheViewport() {
        val stream = MusicPointerStream()
        stream.begin(999, 100L, 1, 20f, 30f)
        for (action in listOf("move", "up", "cancel")) {
            assertTrue(action, stream.accepts(action, 999, inside = false))
        }
        assertFalse(stream.accepts("down", 999, inside = false))
        assertFalse(stream.accepts("click", 999, inside = false))
        assertFalse(stream.accepts("scroll", 999, inside = false))
    }

    @Test fun anotherPointerCannotMoveOrReleaseTheEstablishedOwner() {
        val stream = MusicPointerStream()
        val owner = stream.begin(999, 100L, 1, 20f, 30f)
        for (action in listOf("move", "up", "cancel")) {
            assertFalse(action, stream.accepts(action, 1, inside = true))
        }
        assertFalse(stream.finish(1) { fail("Unowned release must not reach Android") })
        assertSame(owner, stream.current)
    }

    @Test fun terminalDeliveryRetiresOwnerAndItsButtonStateEvenWhenAndroidThrows() {
        val stream = MusicPointerStream()
        stream.begin(999, 100L, 1, -50f, 3000f)
        val failure = IllegalStateException("native release failed")
        try {
            stream.finish(999) { press ->
                assertEquals(999, press.id)
                assertEquals(100L, press.downTime)
                assertEquals(1, press.buttons)
                assertEquals(-50f, press.x, 0f)
                assertEquals(3000f, press.y, 0f)
                throw failure
            }
            fail("Expected the delivery failure")
        } catch (error: IllegalStateException) { assertSame(failure, error) }
        assertNull(stream.current)
        assertFalse(stream.accepts("move", 999, inside = true))
        assertFalse(stream.finish(999) { fail("Repeated terminal must not dispatch twice") })
    }

    @Test fun aReentrantNewStreamIsNotClearedByTheOldReleaseFinally() {
        val stream = MusicPointerStream()
        stream.begin(999, 100L, 1, 20f, 30f)
        assertTrue(stream.finish(999) { stream.begin(999, 200L, 2, 40f, 50f) })
        assertTrue(stream.owns(999))
        assertEquals(200L, stream.current?.downTime)
        assertEquals(2, stream.current?.buttons)
    }

    @Test fun lifecycleCancelRetiresOwnerBeforeAnotherGestureStarts() {
        val stream = MusicPointerStream()
        stream.begin(999, 100L, 1, 20f, 30f)
        assertTrue(stream.finish(999) {})
        assertNull(stream.current)
        assertFalse(stream.accepts("up", 999, inside = true))
        assertTrue(stream.accepts("down", 1, inside = true))
        val next = stream.begin(1, 200L, 1, 40f, 50f)
        assertFalse(stream.finish(999) { fail("Old owner cannot cancel the next pointer") })
        assertSame(next, stream.current)
    }
}
