package com.winoid.desktop

import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test
import java.net.SocketTimeoutException
import java.util.concurrent.TimeUnit

class AppWindowStartupDeadlineTest {
    @Test fun existingBridgeConnectionIsShownAsVerificationUntilRecoveryIsNeeded() {
        assertEquals("checking_connection", AppWindowStartupState.initial(false))
        assertEquals("preparing", AppWindowStartupState.initial(true))
        assertEquals("checking_connection", AppWindowStartupState.fromBridgeStage("checking_connection"))
        assertEquals("reconnecting", AppWindowStartupState.fromBridgeStage("reconnecting"))
        assertEquals("reconnecting", AppWindowStartupState.fromBridgeStage("stale_connection"))
        assertEquals("preparing", AppWindowStartupState.fromBridgeStage("bridge_connected"))
        assertEquals("launching", AppWindowStartupState.fromBridgeStage("daemon_ready"))
    }

    @Test fun stageBudgetIsBoundedByOneAbsoluteDeadline() {
        var now = 0L
        val deadline = AppWindowStartupDeadline(timeoutMillis = 1000, nowNanos = { now })
        assertEquals(800L, deadline.remainingMillis(800))
        now += TimeUnit.MILLISECONDS.toNanos(400)
        assertEquals(600L, deadline.remainingMillis(800))
        now += TimeUnit.MILLISECONDS.toNanos(600)
        assertThrows(SocketTimeoutException::class.java) { deadline.remainingMillis(800) }
    }

    @Test fun shortRemainingDeadlineCapsLongStage() {
        var now = 10L
        val deadline = AppWindowStartupDeadline(timeoutMillis = 1000, nowNanos = { now })
        now += TimeUnit.MILLISECONDS.toNanos(975)
        assertEquals(25L, deadline.remainingMillis(12000))
    }
}
