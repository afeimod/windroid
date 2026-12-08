package com.linbox.apps.browser

/** Physical-pixel input shared by native host routing and Compose's visible edge strips. */
internal class BrowserScrollbarInput {
    enum class Axis { Horizontal, Vertical }

    data class Layout(
        val width: Int,
        val height: Int,
        val strip: Float,
        val minThumb: Float,
        val arrowStep: Int,
        val horizontal: BrowserScrollMetrics,
        val vertical: BrowserScrollMetrics,
        val showHorizontal: Boolean,
        val showVertical: Boolean
    ) {
        fun metrics(axis: Axis) = if (axis == Axis.Vertical) vertical else horizontal
        fun length(axis: Axis): Float = if (axis == Axis.Vertical) {
            height - if (showHorizontal) strip else 0f
        } else {
            width - if (showVertical) strip else 0f
        }

        fun thumb(axis: Axis) = BrowserScrollbarGeometry.thumb(metrics(axis),
            (length(axis) - strip * 2f).coerceAtLeast(0f), minThumb)

        fun hit(x: Float, y: Float): Axis? {
            if (!x.isFinite() || !y.isFinite() || !strip.isFinite() || strip <= 0f ||
                x < 0f || y < 0f || x >= width || y >= height) return null
            return when {
                showVertical && vertical.isScrollable && x >= width - strip && y < length(Axis.Vertical) -> Axis.Vertical
                showHorizontal && horizontal.isScrollable && y >= height - strip && x < length(Axis.Horizontal) -> Axis.Horizontal
                else -> null
            }
        }
    }

    data class Scroll(val axis: Axis, val offset: Int)
    data class Result(val handled: Boolean, val scroll: Scroll? = null, val dragging: Axis? = null)
    private data class Capture(val axis: Axis, val grabFraction: Float?)
    private var capture: Capture? = null

    /**
     * down/click only claim a primary press inside an actually displayed scrollbar.
     * move/up/cancel belong to that capture even when the pointer leaves the viewport.
     * A click is atomic: the desktop's touchscreen-style tap need not masquerade as a mouse.
     */
    fun handle(action: String, x: Float, y: Float, buttons: Int, layout: Layout): Result {
        if (action == "up" || action == "cancel") {
            val handled = capture != null
            capture = null
            return Result(handled)
        }
        if (action == "move") {
            val held = capture ?: return Result(false)
            // Android can report primary release while another mouse button stays held.
            if (buttons and 1 == 0) {
                capture = null
                return Result(true)
            }
            val fraction = held.grabFraction ?: return Result(true)
            val thumb = layout.thumb(held.axis) ?: return Result(true, dragging = held.axis)
            val coordinate = if (held.axis == Axis.Vertical) y else x
            if (!coordinate.isFinite()) return Result(true, dragging = held.axis)
            val offset = BrowserScrollbarGeometry.scrollOffsetForThumb(
                coordinate - layout.strip - fraction * thumb.size, thumb)
            return Result(true, Scroll(held.axis, offset), held.axis)
        }
        if (action != "down" && action != "click") return Result(false)
        // Never steal right/middle clicks, including chords with the primary button.
        if (buttons != 1) return Result(false)
        val axis = layout.hit(x, y) ?: return Result(false)
        val thumb = layout.thumb(axis) ?: return Result(false)
        val metrics = layout.metrics(axis)
        val coordinate = if (axis == Axis.Vertical) y else x
        val inTrack = coordinate - layout.strip
        val scroll = when {
            coordinate < layout.strip -> Scroll(axis, (metrics.offset - layout.arrowStep).coerceAtLeast(0))
            coordinate >= layout.length(axis) - layout.strip ->
                Scroll(axis, (metrics.offset + layout.arrowStep).coerceAtMost(metrics.maxOffset))
            inTrack < thumb.offset || inTrack > thumb.offset + thumb.size ->
                Scroll(axis, BrowserScrollbarGeometry.pageTarget(metrics, inTrack, thumb))
            else -> null
        }
        val grab = if (scroll == null && thumb.size > 0f)
            ((inTrack - thumb.offset) / thumb.size).coerceIn(0f, 1f) else null
        // Paging and arrows capture the rest of their stream too, but are not thumb drags.
        capture = if (action == "down") Capture(axis, grab) else null
        return Result(true, scroll, if (action == "down" && grab != null) axis else null)
    }
}
