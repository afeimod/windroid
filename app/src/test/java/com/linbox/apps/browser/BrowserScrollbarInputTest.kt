package com.linbox.apps.browser

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class BrowserScrollbarInputTest {
    private fun layout(horizontal: Boolean = true, vertical: Boolean = true) = BrowserScrollbarInput.Layout(
        width = 400, height = 300, strip = 16f, minThumb = 22f, arrowStep = 36,
        horizontal = BrowserScrollMetrics(range = 1200, extent = 400, offset = 0),
        vertical = BrowserScrollMetrics(range = 1500, extent = 300, offset = 0),
        showHorizontal = horizontal, showVertical = vertical
    )

    @Test fun desktopAtomicClickPagesBelowThumbWithoutMouseTypedMotionEvent() {
        val input = BrowserScrollbarInput()
        val result = input.handle("click", 392f, 190f, 1, layout())
        assertTrue(result.handled)
        assertEquals(BrowserScrollbarInput.Scroll(BrowserScrollbarInput.Axis.Vertical, 300), result.scroll)
        assertNull(result.dragging)
        assertFalse(input.handle("move", 392f, 200f, 1, layout()).handled)
    }

    @Test fun bothArrowsAndTrackPagingUseTheirOwnAxisRange() {
        val input = BrowserScrollbarInput()
        val config = layout().copy(
            horizontal = layout().horizontal.copy(offset = 500),
            vertical = layout().vertical.copy(offset = 600)
        )
        assertEquals(BrowserScrollbarInput.Scroll(BrowserScrollbarInput.Axis.Vertical, 564),
            input.handle("click", 392f, 5f, 1, config).scroll)
        assertEquals(BrowserScrollbarInput.Scroll(BrowserScrollbarInput.Axis.Vertical, 636),
            input.handle("click", 392f, 278f, 1, config).scroll)
        assertEquals(BrowserScrollbarInput.Scroll(BrowserScrollbarInput.Axis.Horizontal, 464),
            input.handle("click", 5f, 292f, 1, config).scroll)
        assertEquals(BrowserScrollbarInput.Scroll(BrowserScrollbarInput.Axis.Horizontal, 536),
            input.handle("click", 378f, 292f, 1, config).scroll)
        assertEquals(BrowserScrollbarInput.Scroll(BrowserScrollbarInput.Axis.Horizontal, 100),
            input.handle("click", 20f, 292f, 1, config).scroll)
    }

    @Test fun verticalThumbCaptureDragsOutsideViewportAndConsumesTerminalRelease() {
        val input = BrowserScrollbarInput()
        val down = input.handle("down", 392f, 25f, 1, layout())
        assertTrue(down.handled)
        assertEquals(BrowserScrollbarInput.Axis.Vertical, down.dragging)
        assertNull(down.scroll)
        val move = input.handle("move", 450f, 500f, 1, layout())
        assertEquals(BrowserScrollbarInput.Scroll(BrowserScrollbarInput.Axis.Vertical, 1200), move.scroll)
        assertTrue(input.handle("up", 450f, 500f, 0, layout()).handled)
        assertFalse(input.handle("move", 392f, 150f, 1, layout()).handled)
    }

    @Test fun horizontalThumbMovesAndDoesNotMutateVerticalScrollPosition() {
        val input = BrowserScrollbarInput()
        val config = layout().copy(vertical = layout().vertical.copy(offset = 623))
        assertEquals(BrowserScrollbarInput.Axis.Horizontal,
            input.handle("down", 25f, 292f, 1, config).dragging)
        val scroll = input.handle("move", 900f, 292f, 1, config).scroll!!
        val position = BrowserScrollPosition(0, 623).withHorizontalOffset(scroll.offset)
        assertEquals(BrowserScrollbarInput.Axis.Horizontal, scroll.axis)
        assertEquals(BrowserScrollPosition(800, 623), position)
    }

    @Test fun hiddenStripsContentAndReservedCornerNeverClaimInput() {
        val input = BrowserScrollbarInput()
        val config = layout()
        for ((x, y) in listOf(200f to 150f, 392f to 292f, -1f to 20f, 400f to 20f,
            Float.NaN to 20f, 20f to Float.POSITIVE_INFINITY)) {
            assertFalse(input.handle("down", x, y, 1, config).handled)
        }
        assertFalse(input.handle("click", 392f, 190f, 1, layout(vertical = false)).handled)
        assertFalse(input.handle("click", 190f, 292f, 1, layout(horizontal = false)).handled)
        assertFalse(input.handle("click", 392f, 190f, 1,
            config.copy(vertical = BrowserScrollMetrics(300, 300, 0))).handled)
    }

    @Test fun rightAndMiddleButtonsIncludingPrimaryChordsPassThrough() {
        for (buttons in listOf(0, 2, 4, 3, 5)) {
            val input = BrowserScrollbarInput()
            assertFalse(input.handle("down", 392f, 190f, buttons, layout()).handled)
            assertFalse(input.handle("click", 392f, 190f, buttons, layout()).handled)
            assertFalse(input.handle("up", 392f, 190f, 0, layout()).handled)
        }
    }

    @Test fun cancellationAndPrimaryReleaseWhileSecondaryHeldCannotLeaveStuckDrag() {
        val input = BrowserScrollbarInput()
        input.handle("down", 392f, 25f, 1, layout())
        assertTrue(input.handle("cancel", 0f, 0f, 0, layout()).handled)
        assertFalse(input.handle("move", 392f, 190f, 1, layout()).handled)
        input.handle("down", 392f, 25f, 1, layout())
        val release = input.handle("move", 392f, 190f, 2, layout())
        assertTrue(release.handled)
        assertNull(release.dragging)
        assertNull(release.scroll)
        assertFalse(input.handle("move", 392f, 200f, 1, layout()).handled)
    }

    @Test fun metricChangesAndViewportResizeDoNotDiscardActiveThumbCapture() {
        val input = BrowserScrollbarInput()
        input.handle("down", 392f, 25f, 1, layout())
        val changed = layout().copy(height = 450, vertical = BrowserScrollMetrics(2400, 450, 0))
        val result = input.handle("move", 392f, 500f, 1, changed)
        assertTrue(result.handled)
        assertEquals(BrowserScrollbarInput.Axis.Vertical, result.dragging)
        assertEquals(BrowserScrollbarInput.Scroll(BrowserScrollbarInput.Axis.Vertical, 1950), result.scroll)
        assertTrue(input.handle("up", 392f, 500f, 0, changed).handled)
    }

    @Test fun pagingCapturesStreamWithoutTurningPointerMovesIntoThumbDrag() {
        val input = BrowserScrollbarInput()
        assertEquals(300, input.handle("down", 392f, 190f, 1, layout()).scroll!!.offset)
        val move = input.handle("move", 392f, 200f, 1, layout())
        assertTrue(move.handled)
        assertNull(move.dragging)
        assertNull(move.scroll)
        assertTrue(input.handle("up", 392f, 200f, 0, layout()).handled)
    }
}
