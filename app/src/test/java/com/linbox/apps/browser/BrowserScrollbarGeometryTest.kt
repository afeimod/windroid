package com.linbox.apps.browser

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class BrowserScrollbarGeometryTest {
    @Test fun axisIsHiddenWhenThereIsNoActualOverflow() {
        assertNull(BrowserScrollbarGeometry.thumb(BrowserScrollMetrics(range = 100, extent = 100), 300f, 22f))
        assertNull(BrowserScrollbarGeometry.thumb(BrowserScrollMetrics(range = 90, extent = 100), 300f, 22f))
        assertNull(BrowserScrollbarGeometry.thumb(BrowserScrollMetrics(range = 200, extent = 0), 300f, 22f))
        assertNull(BrowserScrollbarGeometry.thumb(BrowserScrollMetrics(range = 200, extent = 100), 0f, 22f))
    }

    @Test fun thumbUsesViewportRatioAndMinimumSizeWithinTrack() {
        val thumb = BrowserScrollbarGeometry.thumb(
            BrowserScrollMetrics(range = 1000, extent = 200, offset = 0),
            trackSize = 200f,
            minThumbSize = 22f
        )
        assertNotNull(thumb)
        assertEquals(40f, thumb!!.size, 0.001f)
        assertEquals(0f, thumb.offset, 0.001f)
        assertEquals(160f, thumb.travel, 0.001f)

        val shortContent = BrowserScrollbarGeometry.thumb(
            BrowserScrollMetrics(range = 1000, extent = 50, offset = 0), 30f, 22f
        )!!
        assertEquals(22f, shortContent.size, 0.001f)
        assertTrue(shortContent.size <= 30f)
    }

    @Test fun offsetAndThumbPositionsClampAndReachBothEnds() {
        val metrics = BrowserScrollMetrics(range = 1200, extent = 200, offset = 0)
        val thumb = BrowserScrollbarGeometry.thumb(metrics, 300f, 22f)!!
        assertEquals(0f, thumb.offset, 0f)
        assertEquals(0, BrowserScrollbarGeometry.scrollOffsetForThumb(-50f, thumb))
        assertEquals(metrics.maxOffset,
            BrowserScrollbarGeometry.scrollOffsetForThumb(thumb.travel + 50f, thumb))

        val atEnd = BrowserScrollbarGeometry.thumb(metrics.copy(offset = metrics.maxOffset), 300f, 22f)!!
        assertEquals(atEnd.travel, atEnd.offset, 0.001f)
        val midScroll = BrowserScrollbarGeometry.scrollOffsetForThumb(atEnd.travel / 2f, atEnd)
        assertEquals(metrics.maxOffset / 2, midScroll)
    }

    @Test fun trackPagingMovesByOneViewportAndStopsAtBounds() {
        val metrics = BrowserScrollMetrics(range = 1000, extent = 200, offset = 400)
        val thumb = BrowserScrollbarGeometry.thumb(metrics, 300f, 22f)!!
        assertEquals(200, BrowserScrollbarGeometry.pageTarget(metrics, thumb.offset - 1f, thumb))
        assertEquals(600, BrowserScrollbarGeometry.pageTarget(metrics, thumb.offset + thumb.size + 1f, thumb))
        assertEquals(400, BrowserScrollbarGeometry.pageTarget(metrics, thumb.offset + 1f, thumb))

        assertEquals(0, BrowserScrollbarGeometry.pageTarget(
            metrics.copy(offset = 100), 0f,
            BrowserScrollbarGeometry.thumb(metrics.copy(offset = 100), 300f, 22f)!!
        ))
        assertEquals(800, BrowserScrollbarGeometry.pageTarget(
            metrics.copy(offset = 750), 300f,
            BrowserScrollbarGeometry.thumb(metrics.copy(offset = 750), 300f, 22f)!!
        ))
    }

    @Test fun eachAxisUpdatePreservesTheOtherAxis() {
        val start = BrowserScrollPosition(horizontal = 75, vertical = 420)
        assertEquals(BrowserScrollPosition(horizontal = 180, vertical = 420), start.withHorizontalOffset(180))
        assertEquals(BrowserScrollPosition(horizontal = 75, vertical = 40), start.withVerticalOffset(40))
    }

    @Test fun layoutOrScaleMetricChangesRecomputeThumbWithoutChangingTheOtherAxis() {
        val vertical = BrowserScrollMetrics(range = 2400, extent = 600, offset = 900)
        val horizontal = BrowserScrollMetrics(range = 1400, extent = 700, offset = 350)
        val oldV = BrowserScrollbarGeometry.thumb(vertical, 500f, 22f)!!
        val oldH = BrowserScrollbarGeometry.thumb(horizontal, 300f, 22f)!!
        val resizedV = BrowserScrollbarGeometry.thumb(vertical.copy(extent = 900), 700f, 22f)!!
        val resizedH = BrowserScrollbarGeometry.thumb(horizontal.copy(range = 2100), 400f, 22f)!!

        assertTrue(oldV.size != resizedV.size)
        assertTrue(oldH.size != resizedH.size)
        assertEquals(900, vertical.offset)
        assertEquals(350, horizontal.offset)
    }
}
