package com.winoid.desktop

import org.junit.Assert.assertEquals
import org.junit.Test

class NativeLyricsDragPositionTest {
    @Test fun refreshedGeometryKeepsPaintAtTheSameScreenPosition() {
        val drag = NativeLyricsDragPosition()
        drag.applyLayout(100f, 80f)
        drag.moveTo(155f, 112f)
        assertEquals(55f, drag.offsetX, 0f)
        assertEquals(32f, drag.offsetY, 0f)
        drag.applyLayout(155f, 112f)
        assertEquals(0f, drag.offsetX, 0f)
        assertEquals(0f, drag.offsetY, 0f)
        drag.moveTo(117f, 101f)
        assertEquals(-38f, drag.offsetX, 0f)
        assertEquals(-11f, drag.offsetY, 0f)
    }

    @Test fun invalidCoordinatesAndNewSessionCannotReuseOldDrag() {
        val drag = NativeLyricsDragPosition()
        drag.applyLayout(50f, 30f)
        drag.moveTo(75f, 45f)
        drag.moveTo(Float.NaN, 90f)
        assertEquals(25f, drag.offsetX, 0f)
        assertEquals(15f, drag.offsetY, 0f)
        drag.clear()
        drag.applyLayout(22f, 14f)
        assertEquals(0f, drag.offsetX, 0f)
        assertEquals(0f, drag.offsetY, 0f)
    }
}
