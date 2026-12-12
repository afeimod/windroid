package com.winoid.desktop

import java.util.ArrayDeque
import java.util.concurrent.Executor
import java.util.concurrent.RejectedExecutionException
import org.junit.Assert.*
import org.junit.Test

class CoalescingInputQueueTest {
    private class DeferredExecutor : Executor {
        private val tasks = ArrayDeque<Runnable>()
        var reject = false
        val size get() = tasks.size
        override fun execute(command: Runnable) {
            if (reject) throw RejectedExecutionException("full")
            tasks.addLast(command)
        }
        fun runNext() { tasks.removeFirst().run() }
        fun drain() { while (tasks.isNotEmpty()) runNext() }
    }

    private data class Sample(val value: String, var releases: Int = 0)

    @Test fun waitingMovesReplaceAndReleaseOnlyTheEarlierSample() {
        val executor = DeferredExecutor()
        val delivered = mutableListOf<String>()
        val queue = CoalescingInputQueue<String, Sample>(executor,
            { _, sample -> delivered += sample.value; sample.releases++ }, { it.releases++ })
        val first = Sample("move-1")
        val last = Sample("move-2")
        assertTrue(queue.offerMove("app", first))
        assertTrue(queue.offerMove("app", last))
        assertEquals(1, executor.size)
        assertEquals(1, first.releases)
        assertEquals(0, last.releases)
        executor.drain()
        assertEquals(listOf("move-2"), delivered)
        assertEquals(1, first.releases)
        assertEquals(1, last.releases)
    }

    @Test fun moveCannotCrossAnyTerminalPointerOrKeyBoundary() {
        for (boundary in listOf("up", "cancel", "pointer-down", "pointer-up", "key")) {
            val executor = DeferredExecutor()
            val delivered = mutableListOf<String>()
            val queue = CoalescingInputQueue<String, String>(executor,
                { _, sample -> delivered += sample }, {})
            queue.offerOrdered { delivered += "down-1" }
            queue.offerMove("app", "move-1")
            queue.offerOrdered { delivered += boundary }
            queue.offerOrdered { delivered += "down-2" }
            queue.offerMove("app", "move-2")
            executor.drain()
            assertEquals(boundary, listOf("down-1", "move-1", boundary, "down-2", "move-2"), delivered)
        }
    }

    @Test fun aBoundaryOnAnotherSessionStillEndsEarlierCoalescingSegments() {
        val executor = DeferredExecutor()
        val delivered = mutableListOf<String>()
        val queue = CoalescingInputQueue<String, String>(executor,
            { key, sample -> delivered += "$key:$sample" }, {})
        queue.offerMove("first", "before")
        queue.offerOrdered { delivered += "second:key" }
        queue.offerMove("first", "after")
        executor.drain()
        assertEquals(listOf("first:before", "second:key", "first:after"), delivered)
    }

    @Test fun executingMoveRetiresItsSegmentAndLetsQueuedSessionsRunFirst() {
        val executor = DeferredExecutor()
        val delivered = mutableListOf<String>()
        lateinit var queue: CoalescingInputQueue<String, String>
        queue = CoalescingInputQueue(executor, { key, sample ->
            delivered += "$key:$sample"
            if (key == "first" && sample == "initial") {
                queue.offerMove("first", "intermediate")
                queue.offerMove("first", "latest")
            }
        }, {})
        queue.offerMove("first", "initial")
        queue.offerMove("second", "waiting")
        executor.runNext()
        assertEquals(listOf("first:initial"), delivered)
        assertEquals(2, executor.size)
        executor.drain()
        assertEquals(listOf("first:initial", "second:waiting", "first:latest"), delivered)
    }

    @Test fun resizeBarrierWaitsForInFlightDeliveryAndHeldKeyRelease() {
        val input = DeferredExecutor()
        val management = DeferredExecutor()
        val delivered = mutableListOf<String>()
        lateinit var queue: CoalescingInputQueue<String, String>
        queue = CoalescingInputQueue(input, { _, _ ->
            delivered += "motion-start"
            // Rotation may begin on the UI thread while this Binder delivery is still running.
            queue.offerOrdered { delivered += "key-up" }
            queue.offerOrdered { management.execute { delivered += "resize" } }
            assertEquals(0, management.size)
            delivered += "motion-returned"
        }, {})
        queue.offerMove("app", "in-flight")
        input.runNext()
        assertEquals(listOf("motion-start", "motion-returned"), delivered)
        assertEquals(0, management.size)
        input.runNext()
        assertEquals(listOf("motion-start", "motion-returned", "key-up"), delivered)
        assertEquals(0, management.size)
        input.runNext()
        assertEquals(1, management.size)
        management.drain()
        assertEquals(listOf("motion-start", "motion-returned", "key-up", "resize"), delivered)
    }

    @Test fun laterMovesNeverReleaseTheSampleAlreadyBeingDelivered() {
        val executor = DeferredExecutor()
        val active = Sample("active")
        val next = Sample("next")
        val last = Sample("last")
        val delivered = mutableListOf<String>()
        lateinit var queue: CoalescingInputQueue<String, Sample>
        queue = CoalescingInputQueue(executor, { _, sample ->
            delivered += sample.value
            if (sample === active) {
                queue.offerMove("app", next)
                queue.offerMove("app", last)
                assertEquals(0, active.releases)
                assertEquals(1, next.releases)
                assertEquals(0, last.releases)
            }
            sample.releases++
        }, { it.releases++ })
        queue.offerMove("app", active)
        executor.drain()
        assertEquals(listOf("active", "last"), delivered)
        for (sample in listOf(active, next, last)) assertEquals(sample.value, 1, sample.releases)
    }

    @Test fun rejectedMoveIsReleasedAndCannotLeaveAPendingReplaceTarget() {
        val executor = DeferredExecutor().apply { reject = true }
        val delivered = mutableListOf<String>()
        val queue = CoalescingInputQueue<String, Sample>(executor,
            { _, sample -> delivered += sample.value; sample.releases++ }, { it.releases++ })
        val rejected = Sample("rejected")
        assertFalse(queue.offerMove("app", rejected))
        assertEquals(1, rejected.releases)
        executor.reject = false
        val accepted = Sample("accepted")
        assertTrue(queue.offerMove("app", accepted))
        executor.drain()
        assertEquals(listOf("accepted"), delivered)
        assertEquals(1, rejected.releases)
        assertEquals(1, accepted.releases)
    }

    @Test fun rejectedBoundaryDoesNotPermitLaterMovesToReplaceEarlierSamples() {
        val executor = DeferredExecutor()
        val delivered = mutableListOf<String>()
        val queue = CoalescingInputQueue<String, String>(executor,
            { _, sample -> delivered += sample }, {})
        queue.offerMove("app", "before")
        executor.reject = true
        assertFalse(queue.offerOrdered { fail("Rejected boundary must not execute") })
        executor.reject = false
        queue.offerMove("app", "after")
        executor.drain()
        assertEquals(listOf("before", "after"), delivered)
    }
}
