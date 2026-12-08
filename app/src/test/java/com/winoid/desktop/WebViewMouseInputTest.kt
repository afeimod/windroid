package com.winoid.desktop

import android.view.MotionEvent
import org.junit.Assert.*
import org.junit.Test

/** A contract regression for Chromium EventForwarder: Android DOWN/UP are
 * consumed transport events, BUTTON_PRESS/RELEASE are the DOM transitions.
 * This is not a WebView/device test.
 */
class WebViewMouseInputTest {
    private class ChromiumMouse {
        var pressed = false
        var activations = 0
        var dragged = false
        fun accept(steps: List<WebViewMouseInput.Step>) {
            for (step in steps) when (step.action) {
                MotionEvent.ACTION_BUTTON_PRESS -> {
                    require(step.generic && step.actionButton == MotionEvent.BUTTON_PRIMARY)
                    pressed = true
                }
                MotionEvent.ACTION_MOVE -> if (pressed) dragged = true
                MotionEvent.ACTION_BUTTON_RELEASE -> {
                    require(step.generic && step.actionButton == MotionEvent.BUTTON_PRIMARY)
                    if (pressed && !step.outside && !dragged) activations++
                    pressed = false
                    dragged = false
                }
                // Chromium deliberately does not translate mouse DOWN/UP to DOM.
                MotionEvent.ACTION_DOWN, MotionEvent.ACTION_UP -> Unit
            }
        }
    }

    @Test fun legacyDownUpCannotActivateChromium() {
        val chromium = ChromiumMouse()
        chromium.accept(listOf(WebViewMouseInput.Step(MotionEvent.ACTION_DOWN, 1),
            WebViewMouseInput.Step(MotionEvent.ACTION_UP, 0)))
        assertEquals(0, chromium.activations)
    }

    @Test fun clickContainsChangedButtonTransitionsAndActivatesOnce() {
        val chromium = ChromiumMouse()
        val down = WebViewMouseInput.protocol(MotionEvent.ACTION_DOWN, MotionEvent.BUTTON_PRIMARY)
        val up = WebViewMouseInput.protocol(MotionEvent.ACTION_UP, 0)
        assertEquals(listOf(MotionEvent.ACTION_DOWN, MotionEvent.ACTION_BUTTON_PRESS,
            MotionEvent.ACTION_BUTTON_RELEASE, MotionEvent.ACTION_UP), (down + up).map { it.action })
        chromium.accept(down + up)
        assertEquals(1, chromium.activations)
        assertFalse(chromium.pressed)
    }

    @Test fun pressedMovesDragAndReleaseClearsTheButton() {
        val chromium = ChromiumMouse()
        chromium.accept(WebViewMouseInput.protocol(MotionEvent.ACTION_DOWN, 1))
        chromium.accept(WebViewMouseInput.protocol(MotionEvent.ACTION_MOVE, 1))
        assertTrue(chromium.dragged)
        chromium.accept(WebViewMouseInput.protocol(MotionEvent.ACTION_UP, 0))
        assertFalse(chromium.pressed)
        assertEquals(0, chromium.activations)
    }

    @Test fun partialDownFailureStillAllowsIndependentReleaseCleanup() {
        val delivered = mutableListOf<Int>()
        val down = WebViewMouseInput.deliverSteps(WebViewMouseInput.protocol(MotionEvent.ACTION_DOWN, 1)) {
            delivered.add(it.action)
            if (it.action == MotionEvent.ACTION_BUTTON_PRESS) error("injected OEM dispatch failure")
        }
        assertFalse(down)
        assertTrue(WebViewMouseInput.deliverSteps(WebViewMouseInput.protocol(MotionEvent.ACTION_CANCEL, 0), bestEffort = true) {
            delivered.add(it.action)
        })
        assertEquals(listOf(MotionEvent.ACTION_DOWN, MotionEvent.ACTION_BUTTON_PRESS,
            MotionEvent.ACTION_BUTTON_RELEASE, MotionEvent.ACTION_CANCEL), delivered)
    }

    @Test fun releaseFailureDoesNotPreventAndroidCancel() {
        val delivered = mutableListOf<Int>()
        val result = WebViewMouseInput.deliverSteps(WebViewMouseInput.protocol(MotionEvent.ACTION_CANCEL, 0), bestEffort = true) {
            delivered.add(it.action)
            if (it.action == MotionEvent.ACTION_BUTTON_RELEASE) error("injected setter failure")
        }
        assertFalse(result)
        assertEquals(listOf(MotionEvent.ACTION_BUTTON_RELEASE, MotionEvent.ACTION_CANCEL), delivered)
    }

    @Test fun failedUpCleanupDoesNotGenerateAnotherClick() {
        val chromium = ChromiumMouse()
        chromium.accept(WebViewMouseInput.protocol(MotionEvent.ACTION_DOWN, 1))
        val succeeded = WebViewMouseInput.deliverSteps(WebViewMouseInput.protocol(MotionEvent.ACTION_UP, 0)) {
            chromium.accept(listOf(it))
            if (it.action == MotionEvent.ACTION_BUTTON_RELEASE) error("failure after activation")
        }
        assertFalse(succeeded)
        assertEquals(1, chromium.activations)
        chromium.accept(WebViewMouseInput.protocol(MotionEvent.ACTION_CANCEL, 0))
        assertEquals(1, chromium.activations)
        assertFalse(chromium.pressed)
    }

    @Test fun cancelReleasesOutsideWithoutActivationAndNextClickWorks() {
        val chromium = ChromiumMouse()
        chromium.accept(WebViewMouseInput.protocol(MotionEvent.ACTION_DOWN, 1))
        val cancel = WebViewMouseInput.protocol(MotionEvent.ACTION_CANCEL, 0)
        assertEquals(MotionEvent.ACTION_BUTTON_RELEASE, cancel.first().action)
        assertTrue(cancel.first().outside)
        assertEquals(MotionEvent.ACTION_CANCEL, cancel.last().action)
        chromium.accept(cancel)
        assertFalse(chromium.pressed)
        assertEquals(0, chromium.activations)
        chromium.accept(WebViewMouseInput.protocol(MotionEvent.ACTION_DOWN, 1) +
            WebViewMouseInput.protocol(MotionEvent.ACTION_UP, 0))
        assertEquals(1, chromium.activations)
    }
}
