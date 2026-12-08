package com.winoid.desktop

import android.os.SystemClock
import android.view.InputDevice
import android.view.MotionEvent
import android.view.View

/** Android's mouse stream has button transitions in addition to DOWN/UP.
 * Chromium consumes mouse DOWN/UP without emitting DOM mousedown/mouseup;
 * ACTION_BUTTON_PRESS/RELEASE carry the changed button and produce those events.
 * Keep this separate from Compose-only pointer injection.
 */
internal object WebViewMouseInput {
    data class Step(val action: Int, val buttons: Int, val actionButton: Int = 0,
                    val generic: Boolean = false, val outside: Boolean = false)

    fun protocol(action: Int, buttons: Int, changedButton: Int = MotionEvent.BUTTON_PRIMARY): List<Step> = when (action) {
        MotionEvent.ACTION_DOWN -> listOf(
            Step(MotionEvent.ACTION_DOWN, buttons),
            Step(MotionEvent.ACTION_BUTTON_PRESS, buttons, changedButton, true)
        )
        MotionEvent.ACTION_UP -> listOf(
            Step(MotionEvent.ACTION_BUTTON_RELEASE, buttons, changedButton, true),
            Step(MotionEvent.ACTION_UP, buttons)
        )
        // Release the real Chromium mouse button before clearing the Android touch
        // stream. Callers must suppress activation for cancelled desktop gestures.
        MotionEvent.ACTION_CANCEL -> listOf(
            Step(MotionEvent.ACTION_BUTTON_RELEASE, 0, changedButton, true, outside = true),
            Step(MotionEvent.ACTION_CANCEL, 0)
        )
        MotionEvent.ACTION_HOVER_MOVE -> listOf(Step(action, 0, generic = true))
        else -> listOf(Step(action, buttons))
    }

    // Android exposes getActionButton but hides its setter from the SDK. Probe
    // both lookup and round-trip instead of advertising broken trusted input on
    // an OEM/runtime that blocks this method. No hidden-API exemptions are used.
    private val buttonSetter by lazy {
        runCatching { MotionEvent::class.java.getMethod("setActionButton", Integer.TYPE) }.getOrNull()
    }
    private var supported: Boolean? = null

    fun isSupported(): Boolean {
        supported?.let { return it }
        val result = runCatching {
            val setter = buttonSetter ?: return@runCatching false
            val event = MotionEvent.obtain(0L, 0L, MotionEvent.ACTION_BUTTON_PRESS, 0f, 0f, 0)
            try {
                setter.invoke(event, MotionEvent.BUTTON_PRIMARY)
                event.actionButton == MotionEvent.BUTTON_PRIMARY
            } finally { event.recycle() }
        }.getOrDefault(false)
        supported = result
        return result
    }

    /** Cleanup steps are independent: failed BUTTON_RELEASE must not skip CANCEL. */
    internal fun deliverSteps(steps: List<Step>, bestEffort: Boolean = false, deliver: (Step) -> Unit): Boolean {
        var success = true
        for (step in steps) {
            if (runCatching { deliver(step) }.isFailure) {
                success = false
                if (!bestEffort) break
            }
        }
        return success
    }

    private fun dispatchStep(view: View, step: Step, x: Float, y: Float, downTime: Long) {
        val properties = arrayOf(MotionEvent.PointerProperties().apply {
            id = 0
            toolType = MotionEvent.TOOL_TYPE_MOUSE
        })
        val coordinates = arrayOf(MotionEvent.PointerCoords().apply {
            this.x = if (step.outside) -1f else x
            this.y = if (step.outside) -1f else y
            pressure = if (step.buttons == 0) 0f else 1f
            size = 1f
        })
        val event = MotionEvent.obtain(downTime, SystemClock.uptimeMillis(), step.action, 1,
            properties, coordinates, 0, step.buttons, 1f, 1f, 0, 0, InputDevice.SOURCE_MOUSE, 0)
        try {
            if (step.actionButton != 0) {
                buttonSetter!!.invoke(event, step.actionButton)
                check(event.actionButton == step.actionButton)
            }
            if (step.generic) view.dispatchGenericMotionEvent(event)
            else view.dispatchTouchEvent(event)
        } finally { event.recycle() }
    }

    /** Bypasses the capability latch, including after partially successful dispatch. */
    fun releaseBestEffort(view: View, x: Float, y: Float, downTime: Long,
                          changedButton: Int = MotionEvent.BUTTON_PRIMARY): Boolean =
        deliverSteps(protocol(MotionEvent.ACTION_CANCEL, 0, changedButton), bestEffort = true) {
            dispatchStep(view, it, x, y, downTime)
        }

    /** Returns false and permanently disables new injection after any runtime failure. */
    fun dispatch(view: View, action: Int, x: Float, y: Float, downTime: Long, buttons: Int,
                 changedButton: Int = MotionEvent.BUTTON_PRIMARY): Boolean {
        if (!isSupported()) {
            // Another view may have tripped the shared capability latch while
            // this view still owned a pressed stream. Never skip its cleanup.
            if (action != MotionEvent.ACTION_HOVER_MOVE) releaseBestEffort(view, x, y, downTime, changedButton)
            return false
        }
        val injected = deliverSteps(protocol(action, buttons, changedButton)) {
            dispatchStep(view, it, x, y, downTime)
        }
        if (!injected) {
            supported = false
            releaseBestEffort(view, x, y, downTime, changedButton)
        }
        return injected
    }
}
