package com.linbox.core.input

import androidx.compose.runtime.DisposableEffect
import androidx.compose.ui.composed
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.layout.onGloballyPositioned
import java.util.UUID

/** Only actual input controls register here; full-screen Compose layout boxes never do. */
object DesktopInputHitRegions {
    private data class Region(val rect: Rect, val circle: Boolean)
    private val regions = mutableMapOf<String, Region>()
    private val outsideListeners = mutableMapOf<String, () -> Unit>()

    fun contains(windowX: Float, windowY: Float): Boolean = regions.values.any { region ->
        val r = region.rect
        if (windowX < r.left || windowX >= r.right || windowY < r.top || windowY >= r.bottom) false
        else if (!region.circle) true
        else {
            val rx = r.width / 2f
            val ry = r.height / 2f
            rx > 0f && ry > 0f &&
                ((windowX - r.center.x) / rx).let { it * it } +
                ((windowY - r.center.y) / ry).let { it * it } <= 1f
        }
    }

    internal fun register(id: String, rect: Rect?, circle: Boolean) {
        if (rect == null || rect.width <= 0f || rect.height <= 0f) regions.remove(id)
        else regions[id] = Region(rect, circle)
    }

    fun onOutsideTouch(id: String, listener: (() -> Unit)?) {
        if (listener == null) outsideListeners.remove(id) else outsideListeners[id] = listener
    }

    /** Dismiss popovers without sacrificing the desktop's first outside click. */
    fun outsideTouch() = outsideListeners.values.toList().forEach { it() }

    fun clear() {
        regions.clear()
        outsideListeners.clear()
    }
}

/** Lifecycle-bound window geometry: hiding/removing a control immediately unregisters it. */
fun Modifier.desktopInputHitRegion(circle: Boolean = false): Modifier = composed {
    val id = remember { UUID.randomUUID().toString() }
    DisposableEffect(id) {
        onDispose { DesktopInputHitRegions.register(id, null, circle) }
    }
    onGloballyPositioned { coordinates ->
        DesktopInputHitRegions.register(
            id,
            if (coordinates.isAttached) coordinates.boundsInWindowCompat() else null,
            circle
        )
    }
}
