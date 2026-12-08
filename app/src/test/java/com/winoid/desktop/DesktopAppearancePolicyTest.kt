package com.winoid.desktop

import org.junit.Assert.*
import org.junit.Test

class DesktopAppearancePolicyTest {
    @Test fun nativePixelsMatchDesktopLogicalPixels() {
        val metrics = DesktopAppearancePolicy.resolve(0.75, 1.0, 1200.0, 540.0, 2400)
        assertEquals(1.5f, metrics.density, 0.00001f)
        assertEquals(18f, 12f * metrics.density * metrics.fontScale, 0.00001f)
    }

    @Test fun uiAndTextScalesRemainIndependent() {
        val normal = DesktopAppearancePolicy.resolve(1.0, 1.0, 1200.0, 540.0, 2400)
        val largerUi = DesktopAppearancePolicy.resolve(1.5, 1.0, 1200.0, 540.0, 2400)
        val largerText = DesktopAppearancePolicy.resolve(1.0, 1.4, 1200.0, 540.0, 2400)
        assertEquals(normal.density * 1.5f, largerUi.density, 0.00001f)
        assertEquals(normal.density, largerText.density, 0.00001f)
        assertEquals(1.4f, largerText.fontScale, 0.00001f)
    }

    @Test fun fitAndUiScaleExtremesRemainSupported() {
        for (scale in listOf(0.3375, 1.0, 3.75)) {
            for (font in listOf(0.85, 1.0, 1.4)) {
                val metrics = DesktopAppearancePolicy.resolve(scale, font, 1200.0, 540.0, 2400)
                assertEquals((2 * scale).toFloat(), metrics.density, 0.00001f)
                assertEquals(font.toFloat(), metrics.fontScale, 0.00001f)
            }
        }
    }

    @Test fun physicalResizeRecomputesDensityWithoutChangingPreferences() {
        val original = DesktopAppearancePolicy.resolve(0.8, 1.2, 1200.0, 540.0, 2400)
        val resized = DesktopAppearancePolicy.resolve(original.scale.toDouble(), original.fontScale.toDouble(),
            original.viewportWidth, original.viewportHeight, 1800)
        assertEquals(original.density * 0.75f, resized.density, 0.00001f)
        assertEquals(original.fontScale, resized.fontScale)
    }

    @Test fun invalidNonFiniteOrUnboundedValuesAreRejected() {
        for (value in listOf(Double.NaN, Double.POSITIVE_INFINITY, Double.NEGATIVE_INFINITY, 0.0, -1.0, 20.0)) {
            rejected { DesktopAppearancePolicy.resolve(value, 1.0, 1200.0, 540.0, 2400) }
        }
        for (value in listOf(Double.NaN, 0.84, 1.41)) {
            rejected { DesktopAppearancePolicy.resolve(1.0, value, 1200.0, 540.0, 2400) }
        }
    }

    @Test fun invalidViewportOrPhysicalMappingIsRejected() {
        for (value in listOf(Double.NaN, Double.POSITIVE_INFINITY, 0.0, -1.0, 100001.0)) {
            rejected { DesktopAppearancePolicy.resolve(1.0, 1.0, value, 540.0, 2400) }
            rejected { DesktopAppearancePolicy.resolve(1.0, 1.0, 1200.0, value, 2400) }
        }
        rejected { DesktopAppearancePolicy.resolve(1.0, 1.0, 1200.0, 540.0, 0) }
        rejected { DesktopAppearancePolicy.resolve(1.0, 1.0, 1.0, 540.0, 2400) }
    }

    private fun rejected(block: () -> Unit) {
        try {
            block()
            fail("Invalid appearance was accepted")
        } catch (expected: IllegalArgumentException) {
            assertEquals("invalid_appearance", expected.message)
        }
    }
}
