package com.linbox.apps.browser

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class BrowserHoverPolicyTest {
    @Test fun earlyHoverSurvivesUntilObserverAndViewportAreReady() {
        val state = BrowserHoverState()
        val point = BrowserHoverPoint(490f, 390f, true)
        state.report(point.x, point.y, point.inside)
        var replayed: BrowserHoverPoint? = null
        state.observer = { x, y, inside -> replayed = BrowserHoverPoint(x, y, inside) }
        assertEquals(point, replayed)
        assertEquals(BrowserHoverEdges(), BrowserHoverPolicy.edges(replayed, 0, 0, 28f))
        // No second pointer event occurs between these measurements.
        assertEquals(BrowserHoverEdges(right = true, bottom = true),
            BrowserHoverPolicy.edges(replayed, 500, 400, 28f))
    }

    @Test fun stationaryHoverReevaluatesAfterViewportResize() {
        val point = BrowserHoverPoint(490f, 190f, true)
        assertEquals(BrowserHoverEdges(right = true), BrowserHoverPolicy.edges(point, 500, 400, 28f))
        assertEquals(BrowserHoverEdges(), BrowserHoverPolicy.edges(point, 700, 400, 28f))
        assertEquals(BrowserHoverEdges(bottom = true), BrowserHoverPolicy.edges(point, 700, 200, 28f))
    }

    @Test fun physicalPixelThresholdRevealsInsideContentBeforeTheResizeEdge() {
        // 28dp at density 2 is 56 physical pixels. The cursor is still 40px
        // inside content, well before the outer resize-grip input holes.
        val point = BrowserHoverPoint(960f, 300f, true)
        assertTrue(BrowserHoverPolicy.edges(point, 1000, 800, 56f).right)
        assertFalse(BrowserHoverPolicy.edges(point, 1000, 800, 28f).right)
        assertFalse(BrowserHoverPolicy.edges(point.copy(inside = false), 1000, 800, 56f).right)
        assertEquals(BrowserHoverEdges(), BrowserHoverPolicy.edges(point.copy(x = 1000f), 1000, 800, 56f))
        assertEquals(BrowserHoverEdges(), BrowserHoverPolicy.edges(point.copy(y = -1f), 1000, 800, 56f))
    }

    @Test fun unchangedVirtualSamplesDoNotOverwritePhysicalMouseHover() {
        val replay = BrowserHoverReplay()
        val sample = BrowserHoverSample(BrowserHoverPoint(490f, 190f, true), 500, 400)
        assertTrue(replay.shouldReport(sample))
        assertFalse(replay.shouldReport(sample))
        // After a native physical-mouse hover event, unrelated cursor artwork or
        // layout messages containing the same virtual sample remain suppressed.
        assertFalse(replay.shouldReport(sample.copy()))
        replay.reset()
        assertTrue(replay.shouldReport(sample))
    }

    @Test fun stationaryHostSampleReplaysAfterResizeMovementAndOcclusion() {
        val replay = BrowserHoverReplay()
        val sample = BrowserHoverSample(BrowserHoverPoint(490f, 190f, true), 500, 400)
        assertTrue(replay.shouldReport(sample))
        assertTrue(replay.shouldReport(sample.copy(viewportWidth = 700)))
        val movedSlot = sample.copy(point = sample.point.copy(x = 470f))
        assertTrue(replay.shouldReport(movedSlot))
        val occluded = movedSlot.copy(point = movedSlot.point.copy(inside = false))
        assertTrue(replay.shouldReport(occluded))
        assertFalse(replay.shouldReport(occluded))
        assertTrue(replay.shouldReport(movedSlot))
    }

    @Test fun clearAndObserverReplacementCannotReplayStaleVisibleHover() {
        val state = BrowserHoverState()
        val samples = mutableListOf<BrowserHoverPoint>()
        state.observer = { x, y, inside -> samples += BrowserHoverPoint(x, y, inside) }
        state.report(490f, 190f, true)
        state.clear()
        assertFalse(samples.last().inside)
        state.observer = null
        var rebound: BrowserHoverPoint? = null
        state.observer = { x, y, inside -> rebound = BrowserHoverPoint(x, y, inside) }
        assertEquals(BrowserHoverPoint(490f, 190f, false), rebound)
        assertEquals(2, samples.size)
    }
}
