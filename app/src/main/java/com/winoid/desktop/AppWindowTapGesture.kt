package com.winoid.desktop

/** A tap must have a distinct UP timestamp; some display input targets discard zero-duration taps. */
internal object AppWindowTapGesture {
    data class Sample(val down: Boolean, val downTime: Long, val eventTime: Long)

    fun run(now: () -> Long, pause: (Long) -> Unit, emit: (Sample) -> Unit) {
        val downTime = now()
        emit(Sample(true, downTime, downTime))
        pause(16)
        emit(Sample(false, downTime, maxOf(now(), downTime + 1)))
    }
}
