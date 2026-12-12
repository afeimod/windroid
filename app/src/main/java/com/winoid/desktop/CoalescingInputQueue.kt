package com.winoid.desktop

import java.util.concurrent.Executor
import java.util.concurrent.RejectedExecutionException

/**
 * Coalesces waiting move samples on a serial FIFO executor. Ordered tasks end every current
 * coalescing segment. A move task retires its segment before delivery, so it delivers one sample
 * and cannot consume later work ahead of a queued key, terminal event, or another session.
 *
 * [deliverMove] takes ownership of delivered samples; [discardMove] releases replaced/rejected ones.
 */
internal class CoalescingInputQueue<K, V>(
    private val executor: Executor,
    private val deliverMove: (K, V) -> Unit,
    private val discardMove: (V) -> Unit,
    private val mergeMove: (V, V) -> V = { _, latest -> latest }
) {
    private val lock = Any()
    private val pending = mutableMapOf<K, MoveTask>()

    private inner class MoveTask(val key: K, var sample: V) : Runnable {
        override fun run() {
            val current = synchronized(lock) {
                if (pending[key] === this) pending.remove(key)
                sample
            }
            deliverMove(key, current)
        }
    }

    fun offerMove(key: K, sample: V): Boolean = synchronized(lock) {
        val waiting = pending[key]
        if (waiting != null) {
            val previous = waiting.sample
            val merged = mergeMove(previous, sample)
            waiting.sample = merged
            if (merged !== previous) discardMove(previous)
            if (merged !== sample) discardMove(sample)
            true
        } else {
            val task = MoveTask(key, sample)
            pending[key] = task
            try {
                executor.execute(task)
                true
            } catch (_: RejectedExecutionException) {
                if (pending[key] === task) pending.remove(key)
                discardMove(sample)
                false
            }
        }
    }

    /** Caller retains ownership of any resources captured by a rejected ordered task. */
    fun offerOrdered(task: Runnable): Boolean = synchronized(lock) {
        // Keep already queued move tasks, but prevent samples after this boundary replacing them.
        pending.clear()
        try {
            executor.execute(task)
            true
        } catch (_: RejectedExecutionException) {
            false
        }
    }
}
