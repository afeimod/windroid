package com.winoid.desktop

import android.view.MotionEvent

/** Retain timestamped samples through root partitioning, display mapping and Binder backpressure. */
internal object AppWindowMotionEvents {
    private const val MAX_HISTORY = 128

    fun map(event: MotionEvent, indices: List<Int> = (0 until event.pointerCount).toList(),
            downTime: Long = event.downTime, action: Int = event.action,
            scaleX: Float = 1f, scaleY: Float = 1f,
            maxX: Float = Float.POSITIVE_INFINITY, maxY: Float = Float.POSITIVE_INFINITY,
            deviceId: Int = event.deviceId, source: Int = event.source): MotionEvent {
        val properties = Array(indices.size) { target ->
            MotionEvent.PointerProperties().also { event.getPointerProperties(indices[target], it) }
        }
        fun coordinates(history: Int?) = Array(indices.size) { target ->
            MotionEvent.PointerCoords().also { p ->
                if (history == null) event.getPointerCoords(indices[target], p)
                else event.getHistoricalPointerCoords(indices[target], history, p)
                p.x = (p.x * scaleX).let { if (maxX.isFinite()) it.coerceIn(0f, maxX) else it }
                p.y = (p.y * scaleY).let { if (maxY.isFinite()) it.coerceIn(0f, maxY) else it }
            }
        }
        val first = (event.historySize - MAX_HISTORY).coerceAtLeast(0)
        val keepHistory = action and MotionEvent.ACTION_MASK == MotionEvent.ACTION_MOVE && event.historySize > 0
        val mapped = MotionEvent.obtain(downTime,
            if (keepHistory) event.getHistoricalEventTime(first) else event.eventTime,
            action, indices.size, properties, coordinates(if (keepHistory) first else null),
            event.metaState, event.buttonState, event.xPrecision, event.yPrecision,
            deviceId, event.edgeFlags, source, event.flags)
        if (keepHistory) {
            for (h in first + 1 until event.historySize) {
                mapped.addBatch(event.getHistoricalEventTime(h), coordinates(h), event.metaState)
            }
            mapped.addBatch(event.eventTime, coordinates(null), event.metaState)
        }
        return mapped
    }

    /** addBatch requires the same contact/device; never combine distinct gestures. */
    fun merge(previous: MotionEvent, latest: MotionEvent): MotionEvent {
        if (previous.downTime != latest.downTime || latest.eventTime < previous.eventTime) return latest
        val combined = MotionEvent.obtain(previous)
        try {
            for (h in 0 until latest.historySize) {
                combined.addBatch(latest.getHistoricalEventTime(h),
                    Array(latest.pointerCount) { i -> MotionEvent.PointerCoords().also { latest.getHistoricalPointerCoords(i, h, it) } },
                    latest.metaState)
            }
            combined.addBatch(latest.eventTime,
                Array(latest.pointerCount) { i -> MotionEvent.PointerCoords().also { latest.getPointerCoords(i, it) } },
                latest.metaState)
            return map(combined)
        } finally { combined.recycle() }
    }
}
