package com.winoid.desktop

import java.net.SocketTimeoutException
import java.util.concurrent.TimeUnit

internal object AppWindowStartupState {
    fun initial(serviceReady: Boolean): String = if (serviceReady) "preparing" else "checking_connection"

    fun fromBridgeStage(stage: String): String = when (stage) {
        "checking_connection" -> "checking_connection"
        "stale_connection", "reconnecting" -> "reconnecting"
        "bridge_connected" -> "preparing"
        "daemon_starting" -> "daemon_starting"
        "daemon_ready" -> "launching"
        else -> "preparing"
    }
}

/** One absolute budget is shared by recovery, daemon bootstrap, and window creation. */
internal class AppWindowStartupDeadline(
    timeoutMillis: Long = 45000,
    private val nowNanos: () -> Long = System::nanoTime
) {
    val deadlineNanos = nowNanos() + TimeUnit.MILLISECONDS.toNanos(timeoutMillis)

    fun remainingMillis(stageLimitMillis: Long): Long {
        val remaining = TimeUnit.NANOSECONDS.toMillis(deadlineNanos - nowNanos())
        if (remaining <= 0) throw SocketTimeoutException("window_start_timeout")
        return minOf(stageLimitMillis, remaining)
    }
}
