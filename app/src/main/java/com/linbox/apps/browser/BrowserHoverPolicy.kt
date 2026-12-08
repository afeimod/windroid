package com.linbox.apps.browser

/** Pointer coordinates and dimensions are local View pixels, never CSS or dp values. */
internal data class BrowserHoverPoint(val x: Float, val y: Float, val inside: Boolean)

internal data class BrowserHoverEdges(val right: Boolean = false, val bottom: Boolean = false)

/** A resize/visibility change can invalidate a stationary host pointer's last sample. */
internal data class BrowserHoverSample(
    val point: BrowserHoverPoint,
    val viewportWidth: Int,
    val viewportHeight: Int
)

/** Suppresses unchanged virtual samples without swallowing resize or occlusion transitions. */
internal class BrowserHoverReplay {
    private var lastSample: BrowserHoverSample? = null

    fun shouldReport(sample: BrowserHoverSample): Boolean {
        if (lastSample == sample) return false
        lastSample = sample
        return true
    }

    fun reset() { lastSample = null }
}

internal object BrowserHoverPolicy {
    fun edges(point: BrowserHoverPoint?, width: Int, height: Int, thresholdPx: Float): BrowserHoverEdges {
        if (point == null || !point.inside || !point.x.isFinite() || !point.y.isFinite() ||
            width <= 0 || height <= 0 || !thresholdPx.isFinite() || thresholdPx <= 0f ||
            point.x < 0f || point.y < 0f || point.x >= width || point.y >= height) {
            return BrowserHoverEdges()
        }
        return BrowserHoverEdges(
            right = point.x >= width - thresholdPx,
            bottom = point.y >= height - thresholdPx
        )
    }
}

/** Retains early host samples until the scrollbar's Compose observer is installed. */
internal class BrowserHoverState {
    private var latest: BrowserHoverPoint? = null

    var observer: ((Float, Float, Boolean) -> Unit)? = null
        set(value) {
            field = value
            latest?.let { value?.invoke(it.x, it.y, it.inside) }
        }

    fun report(x: Float, y: Float, inside: Boolean) {
        if (!x.isFinite() || !y.isFinite()) return
        latest = BrowserHoverPoint(x, y, inside)
        observer?.invoke(x, y, inside)
    }

    fun clear() {
        latest?.let { report(it.x, it.y, inside = false) }
    }
}
