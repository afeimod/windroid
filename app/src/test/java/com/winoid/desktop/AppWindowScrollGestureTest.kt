package com.winoid.desktop

import java.util.ArrayDeque
import java.util.concurrent.Executor
import org.junit.Assert.*
import org.junit.Test

class AppWindowScrollGestureTest {
    @Test fun accumulatedWheelInputPreservesDirectionClampsAndDrainsExactlyOnce() {
        val pending = AppWindowScrollAccumulator()
        assertEquals(30f, pending.append(30f, 100f))
        assertEquals(80f, pending.append(50f, 100f))
        assertEquals(20f, pending.append(-60f, 100f))
        assertEquals(100f, pending.append(200f, 100f))
        assertEquals(100f, pending.take())
        assertEquals(0f, pending.take())
        pending.append(-15f, 100f)
        pending.clear()
        assertEquals(0f, pending.take())
    }

    private val down = AppWindowScrollGesture.Action.DOWN
    private val move = AppWindowScrollGesture.Action.MOVE
    private val up = AppWindowScrollGesture.Action.UP
    private val cancel = AppWindowScrollGesture.Action.CANCEL

    @Test fun swipeKeepsEveryMoveAndUsesActualDeliveryTimesWithoutFutureSamples() {
        var clock = 100L
        val samples = mutableListOf<AppWindowScrollGesture.Sample>()
        val pauses = mutableListOf<Long>()
        AppWindowScrollGesture.run({ clock }, { pauses += it; clock += it }, { true }) {
            assertEquals(clock, it.eventTime)
            samples += it
            clock += 3 // Include the Binder delivery duration in the next timestamp.
        }
        assertEquals(listOf(down, move, move, move, move, move, up), samples.map { it.action })
        assertEquals(List(6) { 12L }, pauses)
        assertTrue(samples.all { it.downTime == 100L })
        assertEquals(listOf(100L, 115L, 130L, 145L, 160L, 175L, 190L), samples.map { it.eventTime })
        assertEquals(listOf(0f, .2f, .4f, .6f, .8f, 1f, 1f), samples.map { it.progress })
    }

    @Test fun cancellationReleasesAtLastDeliveredPositionBeforeAnyFurtherMove() {
        var clock = 10L
        var pauses = 0
        var active = true
        val samples = mutableListOf<AppWindowScrollGesture.Sample>()
        AppWindowScrollGesture.run({ clock }, {
            clock += it
            if (++pauses == 3) active = false
        }, { active }, { samples += it })
        assertEquals(listOf(down, move, move, cancel), samples.map { it.action })
        assertEquals(.4f, samples.last().progress)
        assertEquals(46L, samples.last().eventTime)
        assertTrue(samples.all { it.downTime == 10L })
    }

    @Test fun retiredQueuedSwipeDoesNotPressAndRetirementBeforeUpCancels() {
        AppWindowScrollGesture.run({ fail("Retired swipe must not read time"); 0L },
            { fail("Retired swipe must not pause") }, { false }, { fail("Retired swipe must not inject") })
        var clock = 0L
        var pauses = 0
        var active = true
        val samples = mutableListOf<AppWindowScrollGesture.Sample>()
        AppWindowScrollGesture.run({ clock }, {
            clock += it
            if (++pauses == 6) active = false
        }, { active }, { samples += it })
        assertEquals(listOf(down, move, move, move, move, move, cancel), samples.map { it.action })
        assertEquals(1f, samples.last().progress)
        assertEquals(72L, samples.last().eventTime)
    }

    @Test fun wheelTaskCannotCoalesceItsSamplesOrBeOvertakenByAnotherContact() {
        val tasks = ArrayDeque<Runnable>()
        val executor = Executor { tasks.addLast(it) }
        val delivered = mutableListOf<String>()
        val queue = CoalescingInputQueue<String, String>(executor,
            { _, value -> delivered += value }, {})
        var clock = 0L
        var active = true
        queue.offerMove("app", "earlier-move")
        queue.offerOrdered {
            AppWindowScrollGesture.run({ clock }, {
                clock += it
                if (clock == 24L) {
                    // Simulate a new native DOWN while the wheel Binder task is running.
                    active = false
                    queue.offerOrdered { delivered += "native-down" }
                    queue.offerMove("app", "native-move")
                    queue.offerOrdered { delivered += "native-up" }
                }
            }, { active }, { delivered += "wheel-${it.action}" })
        }
        while (tasks.isNotEmpty()) tasks.removeFirst().run()
        assertEquals(listOf("earlier-move", "wheel-DOWN", "wheel-MOVE", "wheel-CANCEL",
            "native-down", "native-move", "native-up"), delivered)
    }
}
