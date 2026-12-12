package com.winoid.desktop

internal class AppWindowScrollAccumulator {
    private var accumulated = 0f

    fun append(delta: Float, limit: Float): Float {
        require(delta.isFinite() && limit.isFinite() && limit > 0f)
        accumulated = (accumulated + delta).coerceIn(-limit, limit)
        return accumulated
    }

    fun take(): Float = accumulated.also { accumulated = 0f }
    fun clear() { accumulated = 0f }
}

internal object AppWindowScrollGesture {
    enum class Action { DOWN, MOVE, UP, CANCEL }
    data class Sample(val action: Action, val downTime: Long, val eventTime: Long, val progress: Float)

    fun run(now: () -> Long, pause: (Long) -> Unit, active: () -> Boolean, emit: (Sample) -> Unit) {
        if (!active()) return
        val downTime = now()
        var progress = 0f
        fun send(action: Action) = emit(Sample(action, downTime, now(), progress))
        send(Action.DOWN)
        for (step in 1..5) {
            // Timestamp at delivery, rather than injecting events dated in the future. The short
            // pause is on the input executor, never the UI thread, and preserves gesture velocity.
            pause(12)
            if (!active()) { send(Action.CANCEL); return }
            progress = step / 5f
            send(Action.MOVE)
        }
        pause(12)
        send(if (active()) Action.UP else Action.CANCEL)
    }
}
