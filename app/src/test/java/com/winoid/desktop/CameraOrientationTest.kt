package com.winoid.desktop

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.math.abs
import kotlin.math.hypot

class CameraOrientationTest {
    private val epsilon = 0.002f
    private fun point(m: FloatArray, x: Float, y: Float) = floatArrayOf(
        m[0] * x + m[1] * y + m[2], m[3] * x + m[4] * y + m[5]
    )

    @Test fun portraitTextureAlreadyHasSensorRotation() {
        // A portrait-natural phone's 1280x720 sensor arrives in TextureView as 720x1280.
        // No additional 90-degree turn or reflection belongs in our transform.
        val identity = floatArrayOf(1f, 0f, 0f, 0f, 1f, 0f, 0f, 0f, 1f)
        for (sensor in listOf(90, 270)) {
            assertArrayEquals(identity, CameraOrientation.previewMatrix(720, 1280, 1280, 720, sensor, 0), epsilon)
        }
    }

    @Test fun landscapeAndReverseLandscapeRotateInOppositeDirections() {
        val landscape = CameraOrientation.previewMatrix(1280, 720, 1280, 720, 90, 90)
        assertArrayEquals(floatArrayOf(0f, 720f), point(landscape, 0f, 0f), epsilon)
        assertArrayEquals(floatArrayOf(0f, 0f), point(landscape, 1280f, 0f), epsilon)
        assertArrayEquals(floatArrayOf(1280f, 720f), point(landscape, 0f, 720f), epsilon)
        val reverse = CameraOrientation.previewMatrix(1280, 720, 1280, 720, 90, 270)
        assertArrayEquals(floatArrayOf(1280f, 0f), point(reverse, 0f, 0f), epsilon)
        assertArrayEquals(floatArrayOf(1280f, 720f), point(reverse, 1280f, 0f), epsilon)
        assertArrayEquals(floatArrayOf(0f, 0f), point(reverse, 0f, 720f), epsilon)
    }

    @Test fun upsideDownDisplayChangesMatrixWithoutChangingViewSize() {
        val upright = CameraOrientation.previewMatrix(720, 1280, 1280, 720, 90, 0)
        val flipped = CameraOrientation.previewMatrix(720, 1280, 1280, 720, 90, 180)
        assertArrayEquals(floatArrayOf(0f, 0f), point(upright, 0f, 0f), epsilon)
        assertArrayEquals(floatArrayOf(720f, 1280f), point(flipped, 0f, 0f), epsilon)
        assertArrayEquals(floatArrayOf(360f, 640f), point(flipped, 360f, 640f), epsilon)
    }

    @Test fun landscapeNaturalSensorsNeedNoArtificialPortraitTurn() {
        val identity = floatArrayOf(1f, 0f, 0f, 0f, 1f, 0f, 0f, 0f, 1f)
        for (sensor in listOf(0, 180)) {
            assertArrayEquals(identity, CameraOrientation.previewMatrix(1280, 720, 1280, 720, sensor, 0), epsilon)
        }
    }

    @Test fun allSensorAndDisplayRotationsPreserveAspectCenterAndSingleProducerMirror() {
        for (sensor in listOf(0, 90, 180, 270)) for (display in listOf(0, 90, 180, 270)) {
            val width = 694; val height = 413 // Deliberately unlike the 16:9 buffer.
            val m = CameraOrientation.previewMatrix(width, height, 1280, 720, sensor, display)
            assertArrayEquals(floatArrayOf(width / 2f, height / 2f), point(m, width / 2f, height / 2f), epsilon)
            // The preview producer owns front-camera mirroring. Our matrix must never add another.
            assertTrue(m[0] * m[4] - m[1] * m[3] > 0f)
            val naturalWidth = if (sensor % 180 == 0) 1280f else 720f
            val naturalHeight = if (sensor % 180 == 0) 720f else 1280f
            val xPixel = hypot(m[0], m[3]) * width / naturalWidth
            val yPixel = hypot(m[1], m[4]) * height / naturalHeight
            assertEquals(xPixel, yPixel, epsilon)
            val corners = listOf(point(m, 0f, 0f), point(m, width.toFloat(), 0f),
                point(m, 0f, height.toFloat()), point(m, width.toFloat(), height.toFloat()))
            assertTrue(corners.minOf { it[0] } <= epsilon)
            assertTrue(corners.maxOf { it[0] } >= width - epsilon)
            assertTrue(corners.minOf { it[1] } <= epsilon)
            assertTrue(corners.maxOf { it[1] } >= height - epsilon)
            assertTrue(abs(corners.minOf { it[0] }) < epsilon || abs(corners.minOf { it[1] }) < epsilon)
        }
    }

    @Test fun jpegRotationUsesLensFacingAndShutterDisplayRotationWithoutPreviewMirror() {
        // Typical portrait-natural phone: back sensor 90, front sensor 270.
        val displays = listOf(0, 90, 180, 270)
        assertEquals(listOf(90, 0, 270, 180), displays.map { CameraOrientation.jpegDegrees(90, it, false) })
        assertEquals(listOf(270, 0, 90, 180), displays.map { CameraOrientation.jpegDegrees(270, it, true) })
        for (sensor in displays) for (front in listOf(false, true)) for (display in displays) {
            val angle = CameraOrientation.jpegDegrees(sensor, display, front)
            assertTrue(angle in displays)
            val turn = if (front) display else -display
            assertEquals(((sensor + turn) % 360 + 360) % 360, angle)
            assertEquals(CameraOrientation.swapsDimensions(sensor, display), angle % 180 != 0)
        }
    }

    @Test fun dimensionSelectionIncludesBothLandscapeDirectionsAndNaturalLandscapeDevices() {
        assertFalse(CameraOrientation.swapsDimensions(90, 90))
        assertFalse(CameraOrientation.swapsDimensions(90, 270))
        assertTrue(CameraOrientation.swapsDimensions(90, 0))
        assertTrue(CameraOrientation.swapsDimensions(270, 180))
        assertFalse(CameraOrientation.swapsDimensions(0, 0))
        assertTrue(CameraOrientation.swapsDimensions(0, 90))
    }
}
