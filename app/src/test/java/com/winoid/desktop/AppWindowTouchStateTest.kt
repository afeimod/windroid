package com.winoid.desktop

import org.junit.Assert.*
import org.junit.Test

class AppWindowTouchStateTest {
    private val native = AppWindowTouchState.Route.NATIVE
    private val bridge = AppWindowTouchState.Route.BRIDGE
    private val down = AppWindowTouchState.Action.DOWN
    private val move = AppWindowTouchState.Action.MOVE
    private val up = AppWindowTouchState.Action.UP
    private val cancel = AppWindowTouchState.Action.CANCEL

    @Test fun onlyDownIsHitTestedSoOwnedDragSurvivesLeavingAperture() {
        val state = AppWindowTouchState()
        assertNull(state.accept(bridge, down, 10, available = true, inside = false))
        assertNull(state.contact)
        assertEquals(20L, state.accept(bridge, down, 20, available = true)!!.downTime)
        assertEquals(20L, state.accept(bridge, move, 30, available = true, inside = false)!!.downTime)
        assertEquals(20L, state.accept(bridge, up, 40, available = true, inside = false)!!.downTime)
        assertNull(state.contact)
        assertNull(state.accept(bridge, move, 50, available = true))
    }

    @Test fun nativeAndBridgeCannotPressOrReleaseEachOthersContact() {
        for ((owner, other) in listOf(native to bridge, bridge to native)) {
            val state = AppWindowTouchState()
            state.accept(owner, down, 10, available = true)
            for (action in listOf(down, move, up, cancel)) {
                assertNull("$other must not send $action into $owner", state.accept(other, action, 20, available = true))
                assertEquals(AppWindowTouchState.Contact(owner, 10), state.contact)
            }
            assertNotNull(state.accept(owner, up, 30, available = true))
            assertNotNull(state.accept(other, down, 40, available = true))
        }
    }

    @Test fun unavailableWindowRejectsNewInputButCanReleaseItsOwnedContact() {
        val state = AppWindowTouchState()
        assertNull(state.accept(bridge, down, 10, available = false))
        state.accept(bridge, down, 20, available = true)
        assertNull(state.accept(bridge, move, 30, available = false))
        assertEquals(20L, state.contact!!.downTime)
        assertEquals(20L, state.accept(bridge, cancel, 40, available = false, inside = false)!!.downTime)
        assertNull(state.contact)
    }

    @Test fun replacementRetainsNativeDownTimeAndRejectsDelayedOldTail() {
        val state = AppWindowTouchState()
        assertEquals(5L, state.accept(native, down, 10, true, nativeDownTime = 5)!!.downTime)
        val replacement = state.accept(native, down, 30, true, nativeDownTime = 25)!!
        assertEquals(AppWindowTouchState.Contact(native, 5), replacement.replaced)
        assertEquals(25L, replacement.downTime)
        assertNull(state.accept(native, move, 40, true, nativeDownTime = 5))
        assertNull(state.accept(native, cancel, 50, true, nativeDownTime = 5))
        assertEquals(25L, state.contact!!.downTime)
        assertEquals(25L, state.accept(native, AppWindowTouchState.Action.POINTER_CHANGE, 60, true, nativeDownTime = 25)!!.downTime)
        assertEquals(25L, state.accept(native, up, 70, true, nativeDownTime = 25)!!.downTime)
        assertNull(state.contact)
    }

    @Test fun clicksAndWheelCannotInterruptAnOwnedContactAndClearRetiresItsTail() {
        val state = AppWindowTouchState()
        assertFalse(state.acceptsAtomic(available = false, inside = true))
        assertFalse(state.acceptsAtomic(available = true, inside = false))
        assertTrue(state.acceptsAtomic(available = true, inside = true))
        state.accept(native, down, 10, available = true)
        assertFalse(state.acceptsAtomic(available = true, inside = true))
        assertEquals(AppWindowTouchState.Contact(native, 10), state.clear())
        assertNull(state.accept(native, up, 20, available = true))
        assertTrue(state.acceptsAtomic(available = true, inside = true))
    }

    @Test fun layoutJitterAndHitTestUpdatesDoNotCancelOwnedDrag() {
        val original = AppWindowPageBounds.from(12.1f, 31.1f, 300.1f, 500.1f)
        val jittered = AppWindowPageBounds.from(12.9f, 31.9f, 300.9f, 500.9f)
        assertEquals(AppWindowPageBounds(12, 31, 301, 501), original)
        assertEquals(original, jittered)
        // Occluders, input holes, cursor and clip updates do not alter these page bounds.
        assertFalse(AppWindowTouchLayout.cancelsContact(true, false, false, original, jittered))
        assertTrue(AppWindowTouchLayout.cancelsContact(false, false, false, original, original))
        assertTrue(AppWindowTouchLayout.cancelsContact(true, false, true, original, original))
        assertTrue(AppWindowTouchLayout.cancelsContact(true, true, false, original, original))
        assertTrue(AppWindowTouchLayout.cancelsContact(true, false, false, original, original.copy(left = 13)))
        assertTrue(AppWindowTouchLayout.cancelsContact(true, false, false, original, original.copy(height = 502)))
    }
}
