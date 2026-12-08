package com.winoid.desktop

/** Keeps native paint at the latest absolute desktop anchor across layout refreshes. */
internal class NativeLyricsDragPosition {
    private var layoutX = 0f
    private var layoutY = 0f
    private var targetX: Float? = null
    private var targetY: Float? = null

    val offsetX: Float get() = targetX?.minus(layoutX) ?: 0f
    val offsetY: Float get() = targetY?.minus(layoutY) ?: 0f

    fun moveTo(x: Float, y: Float) {
        if (!x.isFinite() || !y.isFinite()) return
        targetX = x
        targetY = y
    }

    fun applyLayout(x: Float, y: Float) {
        require(x.isFinite() && y.isFinite())
        layoutX = x
        layoutY = y
        // The new geometry already contains the drag transform.
        targetX = null
        targetY = null
    }

    fun clear() {
        layoutX = 0f
        layoutY = 0f
        targetX = null
        targetY = null
    }
}
