package com.winoid.desktop

import org.junit.Assert.assertEquals
import org.junit.Test

class AppWindowCoordinateMapTest {
    @Test fun viewportAxesUseIndependentNativeScaleAndWindowOffset() {
        val map = AppWindowCoordinateMap.between(
            desktopWidth = 1080,
            desktopHeight = 2400,
            viewportWidth = 360f,
            viewportHeight = 750f,
            desktopLeft = 0,
            desktopTop = 24,
            hostLeft = 0,
            hostTop = 0
        )

        assertEquals(3f, map.scaleX, 0f)
        assertEquals(3.2f, map.scaleY, 0.0001f)
        assertEquals(Pair(153f, 344f), map.point(51f, 100f))
    }

    @Test fun equalViewportsPreserveUniformDeviceScale() {
        val map = AppWindowCoordinateMap.between(1080, 2400, 360f, 800f, 0, 50, 0, 10)
        assertEquals(Pair(300f, 115f), map.point(100f, 25f))
    }
}
