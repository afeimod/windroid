package com.anwindmusic.music

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class MusicScrollbarMetricsTest {
    @Test fun thumbSizeAndPositionFollowScrollableRange() {
        val metrics = musicScrollbarMetrics(viewportPx = 100f, contentPx = 500f, scrollPx = 250f)
        requireNotNull(metrics)
        assertEquals(0.2f, metrics.thumbFraction, 0.0001f)
        assertEquals(0.625f, metrics.progress, 0.0001f)
        assertEquals(400f, metrics.maxScrollPx, 0.0001f)
    }

    @Test fun nonScrollableAndInvalidMeasurementsHaveNoThumb() {
        assertNull(musicScrollbarMetrics(100f, 100f, 0f))
        assertNull(musicScrollbarMetrics(0f, 200f, 0f))
        assertNull(musicScrollbarMetrics(Float.NaN, 200f, 0f))
    }

    @Test fun leadingContentPaddingDoesNotJumpOnFirstPixelOfScroll() {
        val viewportPx = 100f
        val averageItemPx = 50f
        val contentPx = averageItemPx * 2 + 42f + 42f
        fun metricsAt(offsetPx: Int) = requireNotNull(musicScrollbarMetrics(
            viewportPx = viewportPx,
            contentPx = contentPx,
            scrollPx = musicLazyListScrollPx(
                averageItemPx = averageItemPx,
                firstVisibleItemIndex = 0,
                firstVisibleItemScrollOffset = offsetPx,
                maxScrollPx = contentPx - viewportPx,
                canScrollBackward = offsetPx > 0,
                canScrollForward = true
            )
        ))

        val initial = metricsAt(0)
        val afterOnePixel = metricsAt(1)
        assertEquals(84f, afterOnePixel.maxScrollPx, 0f)
        assertEquals(0f, initial.progress, 0f)
        assertEquals(1f / 84f, afterOnePixel.progress, 0.0001f)
        assertEquals(1f / 84f, afterOnePixel.progress - initial.progress, 0.0001f)
    }

    @Test fun scrollPositionIsClampedToTrackEnds() {
        assertEquals(0f, musicScrollbarMetrics(100f, 500f, -10f)!!.progress, 0f)
        assertEquals(1f, musicScrollbarMetrics(100f, 500f, 900f)!!.progress, 0f)
    }
}
