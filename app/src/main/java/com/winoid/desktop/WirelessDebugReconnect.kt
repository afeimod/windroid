package com.winoid.desktop

import java.io.Closeable
import java.io.IOException
import java.net.SocketTimeoutException
import java.util.ArrayDeque
import java.util.concurrent.TimeUnit
import java.util.concurrent.locks.ReentrantLock

/** One connection owner across explicit connect, automatic recovery, and native bootstrap callers. */
internal class WirelessDebugConnectionGate(private val lock: ReentrantLock) {

    fun <T> withLock(deadlineNanos: Long, checkCurrent: () -> Unit, action: () -> T): T {
        while (true) {
            checkCurrent()
            val remaining = remainingMillis(deadlineNanos)
            if (remaining <= 0) throw SocketTimeoutException("timeout")
            if (lock.tryLock(minOf(100, remaining), TimeUnit.MILLISECONDS)) break
        }
        try { checkCurrent(); return action() } finally { lock.unlock() }
    }

    fun <C> ensure(
        deadlineNanos: Long,
        checkCurrent: () -> Unit,
        current: () -> C?,
        verify: (C, Long) -> Unit,
        discard: (C) -> Unit,
        reconnect: () -> Unit
    ) = withLock(deadlineNanos, checkCurrent) {
        val active = current()
        if (active != null) {
            try {
                // Socket.isClosed only describes this process. A completed ADB round trip also
                // detects a remote idle disconnect before the caller sends a bootstrap command.
                verify(active, minOf(1800, remainingMillis(deadlineNanos).coerceAtLeast(1)))
                checkCurrent()
                return@withLock
            } catch (error: Exception) {
                checkCurrent()
                // A different shell owns the transport's I/O lock. Do not close/reconnect it.
                if (error.message == "busy") throw error
                discard(active)
            }
        }
        checkCurrent()
        reconnect()
        checkCurrent()
    }

    private fun remainingMillis(deadlineNanos: Long): Long =
        TimeUnit.NANOSECONDS.toMillis(deadlineNanos - System.nanoTime()).coerceAtLeast(0)
}

/** Incremental discovery stays active while candidates connect; success/cancellation closes it. */
internal interface WirelessDebugEndpointSource : Closeable {
    val finished: Boolean
    fun poll(timeoutMillis: Long): List<WirelessDebugDiscovery.Endpoint>
    fun exclude(endpoint: WirelessDebugDiscovery.Endpoint)
}

/** Pure scheduling policy shared by Android recovery and deterministic JVM regressions. */
internal object WirelessDebugReconnectPolicy {
    private fun endpoint(value: WirelessDebugDiscovery.Endpoint) =
        value.copy(host = WirelessDebugEndpointPolicy.normalize(value.host))

    fun savedCandidates(
        saved: WirelessDebugDiscovery.Endpoint?, localHosts: Set<String>, savedIsLocal: Boolean
    ): List<WirelessDebugDiscovery.Endpoint> {
        if (saved == null || saved.host.isBlank() || saved.port !in 1..65535) return emptyList()
        val normalized = endpoint(saved)
        val local = localHosts.map(WirelessDebugEndpointPolicy::normalize).toSet()
        return buildList {
            // Only add a loopback alias when the saved endpoint was actually this device.
            // A manually selected remote phone must not silently become a local target.
            if (savedIsLocal || normalized.host in local) add(WirelessDebugDiscovery.Endpoint("127.0.0.1", saved.port))
            add(normalized)
        }.distinct()
    }

    fun discoveredCandidates(
        endpoints: List<WirelessDebugDiscovery.Endpoint>, localHosts: Set<String>
    ): List<WirelessDebugDiscovery.Endpoint> {
        val local = localHosts.map(WirelessDebugEndpointPolicy::normalize).toSet()
        return endpoints.map(::endpoint)
            .distinct()
            .sortedWith(compareBy { if (it.host in local) 0 else 1 })
    }

    fun recover(
        saved: List<WirelessDebugDiscovery.Endpoint>,
        localHosts: Set<String>,
        deadlineNanos: Long,
        checkCurrent: () -> Unit,
        openDiscovery: () -> WirelessDebugEndpointSource,
        connect: (WirelessDebugDiscovery.Endpoint, Long) -> Unit,
        nowNanos: () -> Long = System::nanoTime
    ) {
        fun remainingMillis() = TimeUnit.NANOSECONDS.toMillis(deadlineNanos - nowNanos()).coerceAtLeast(0)
        checkCurrent()
        // Start mDNS before dialing even the first saved address. In particular a changed Wi-Fi
        // IP cannot hold discovery behind a multi-second connect to yesterday's endpoint.
        openDiscovery().use { source ->
            val fallback = ArrayDeque(saved.map(::endpoint).distinct())
            val discovered = ArrayDeque<WirelessDebugDiscovery.Endpoint>()
            val attempted = linkedSetOf<WirelessDebugDiscovery.Endpoint>()
            var failure: Exception? = null
            fun collect(values: List<WirelessDebugDiscovery.Endpoint>) {
                for (candidate in discoveredCandidates(values, localHosts)) {
                    if (candidate !in attempted && candidate !in discovered) discovered.addLast(candidate)
                }
            }
            // Give a fresh advertisement a short head start when the only alternative is a
            // saved LAN IP. Known loopback ports can connect immediately while NSD is running.
            collect(source.poll(if (fallback.firstOrNull()?.host == "127.0.0.1") 0 else minOf(200, remainingMillis())))
            while (remainingMillis() > 0) {
                checkCurrent()
                collect(source.poll(0))
                val candidate = if (discovered.isNotEmpty()) discovered.removeFirst()
                    else if (fallback.isNotEmpty()) fallback.removeFirst() else null
                if (candidate == null) {
                    if (source.finished) break
                    collect(source.poll(minOf(100, remainingMillis())))
                    continue
                }
                if (!attempted.add(candidate)) continue
                // Failed cached announcements must not end discovery or consume the whole
                // round. Fresh TLS endpoints get longer than speculative saved-address probes.
                val fresh = candidate !in saved
                val attemptMillis = minOf(if (fresh) 3000L else 1200L, remainingMillis())
                if (attemptMillis <= 0) break
                try {
                    connect(candidate, attemptMillis)
                    checkCurrent()
                    return
                } catch (error: Exception) {
                    checkCurrent()
                    source.exclude(candidate)
                    failure = error
                }
            }
            checkCurrent()
            val cause = failure
            throw IOException(if (failure?.message == "pairing_required") "pairing_required" else "connect_failed", cause)
        }
    }
}
