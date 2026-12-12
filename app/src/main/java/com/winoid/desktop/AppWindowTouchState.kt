package com.winoid.desktop

import kotlin.math.ceil

/** UI-thread contact ownership shared by native and forwarded app-window input. */
internal class AppWindowTouchState {
    enum class Route { NATIVE, BRIDGE }
    enum class Action { DOWN, MOVE, POINTER_CHANGE, UP, CANCEL }
    data class Contact(val route: Route, val downTime: Long)
    data class Accepted(val downTime: Long, val replaced: Contact? = null)

    var contact: Contact? = null
        private set

    /**
     * Hit-test only DOWN. An owned stream may leave the aperture, and its terminal event must
     * still release the original display after the window becomes unavailable. Separate routes
     * cannot press or release one another's contact.
     */
    fun accept(route: Route, action: Action, now: Long, available: Boolean,
               inside: Boolean = true, nativeDownTime: Long? = null): Accepted? {
        val previous = contact
        if (action == Action.DOWN) {
            if (!available || !inside || previous != null && previous.route != route) return null
            contact = Contact(route, nativeDownTime ?: now)
            return Accepted(contact!!.downTime, previous)
        }
        if (previous == null || previous.route != route ||
            nativeDownTime != null && previous.downTime != nativeDownTime) return null
        val terminal = action == Action.UP || action == Action.CANCEL
        if (!terminal && !available) return null
        if (terminal) contact = null
        return Accepted(previous.downTime)
    }

    /** Clicks and synthetic wheel swipes must never interrupt a physical/forwarded contact. */
    fun acceptsAtomic(available: Boolean, inside: Boolean): Boolean = available && inside && contact == null

    fun clear(): Contact? = contact.also { contact = null }
}

/** Mirrors the actual integer child bounds, rather than cancelling on subpixel DOM jitter. */
internal data class AppWindowPageBounds(val left: Int, val top: Int, val width: Int, val height: Int) {
    companion object {
        fun from(left: Float, top: Float, width: Float, height: Float) = AppWindowPageBounds(
            left.toInt(), top.toInt(), ceil(width.toDouble()).toInt().coerceAtLeast(1),
            ceil(height.toDouble()).toInt().coerceAtLeast(1))
    }
}

internal object AppWindowTouchLayout {
    fun cancelsContact(visible: Boolean, oldTrackpad: Boolean, newTrackpad: Boolean,
                       previous: AppWindowPageBounds, next: AppWindowPageBounds): Boolean =
        !visible || oldTrackpad != newTrackpad || previous != next
}
