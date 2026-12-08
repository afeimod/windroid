package com.linbox.core.input.gamepad

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class GamepadFloatingBallLayoutPolicyTest {
    @Test
    fun landscapeSplitUsesAspectRatioInsteadOfFixedHeightThreshold() {
        // 2400x1080 at density 1.8, and the same physical viewport after a
        // 150% density scale: both remain landscape despite different dp heights.
        assertTrue(GamepadFloatingBallLayoutPolicy.shouldSplitPanels(1_333f, 600f, true))
        assertTrue(GamepadFloatingBallLayoutPolicy.shouldSplitPanels(889f, 400f, true))
        assertTrue(GamepadFloatingBallLayoutPolicy.shouldSplitPanels(1_778f, 800f, true))
        assertTrue(!GamepadFloatingBallLayoutPolicy.shouldSplitPanels(600f, 1_000f, true))
        assertTrue(!GamepadFloatingBallLayoutPolicy.shouldSplitPanels(1_333f, 600f, false))
    }

    @Test
    fun rightEdgeMenuRemainsInsideViewport() {
        val left = GamepadFloatingBallLayoutPolicy.leftForBall(
            ballLeft = 1_020f,
            ballSize = 28f,
            menuWidth = 280f,
            viewportWidth = 1_080f
        )

        assertEquals(768f, left, 0f)
        assertTrue(left >= 0f)
        assertTrue(left + 280f <= 1_080f)
        assertEquals(800f, GamepadFloatingBallLayoutPolicy.leftForBall(1_100f, 28f, 280f, 1_080f), 0f)
        assertEquals(0f, GamepadFloatingBallLayoutPolicy.leftForBall(-20f, 28f, 280f, 1_080f), 0f)
    }

    @Test
    fun measuredTallPanelIsClampedToBothVerticalEdges() {
        val top = GamepadFloatingBallLayoutPolicy.clampTop(
            candidateTop = 1_000f,
            menuHeight = 700f,
            viewportHeight = 720f,
            inset = 4f
        )
        assertEquals(16f, top, 0f)

        val topWhenAbove = GamepadFloatingBallLayoutPolicy.clampTop(
            candidateTop = -800f,
            menuHeight = 300f,
            viewportHeight = 720f,
            inset = 4f
        )
        assertEquals(4f, topWhenAbove, 0f)
    }

    @Test
    fun transientTinyViewportKeepsInsetWithinBounds() {
        assertEquals(0f, GamepadFloatingBallLayoutPolicy.clampTop(58f, 0f, 0f, 4f), 0f)
        assertEquals(0.5f, GamepadFloatingBallLayoutPolicy.clampTop(58f, 0f, 1f, 4f), 0f)
    }

    @Test
    fun placementUsesMeasuredHeightRegardlessOfTextScale() {
        for (textScale in listOf(0.85f, 1f, 1.4f)) {
            val height = 420f * textScale
            for (candidateTop in listOf(58f, 720f - 28f - 10f - height)) {
                val top = GamepadFloatingBallLayoutPolicy.clampTop(candidateTop, height, 720f, 4f)
                assertTrue(top >= 4f)
                assertTrue(top + height <= 716f)
            }
        }
    }
}
