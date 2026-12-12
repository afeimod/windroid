package com.winoid.desktop

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.IOException
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger
import java.util.concurrent.atomic.AtomicReference
import java.util.concurrent.locks.ReentrantLock

class WirelessDebugReconnectPolicyTest {
    private class FakeSource(private val batches: MutableList<List<WirelessDebugDiscovery.Endpoint>>) : WirelessDebugEndpointSource {
        private var closed = false
        val excluded = mutableListOf<WirelessDebugDiscovery.Endpoint>()
        override val finished: Boolean get() = closed || batches.isEmpty()
        override fun poll(timeoutMillis: Long): List<WirelessDebugDiscovery.Endpoint> =
            if (batches.isEmpty()) emptyList() else batches.removeAt(0)
        override fun exclude(endpoint: WirelessDebugDiscovery.Endpoint) { excluded += endpoint }
        override fun close() { closed = true }
    }

    @Test fun savedEndpointAddsLoopbackOnlyWhenItIsKnownToBeLocal() {
        val remote = WirelessDebugDiscovery.Endpoint("192.168.1.20", 37001)
        assertEquals(listOf(remote), WirelessDebugReconnectPolicy.savedCandidates(remote, setOf("192.168.1.8"), false))
        assertEquals(listOf(WirelessDebugDiscovery.Endpoint("127.0.0.1", 37001), remote),
            WirelessDebugReconnectPolicy.savedCandidates(remote, setOf("192.168.1.8"), true))
        assertEquals(listOf(WirelessDebugDiscovery.Endpoint("127.0.0.1", 37001),
            WirelessDebugDiscovery.Endpoint(WirelessDebugEndpointPolicy.normalize("::1"), 37001)),
            WirelessDebugReconnectPolicy.savedCandidates(
                WirelessDebugDiscovery.Endpoint("::1", 37001), setOf("127.0.0.1", WirelessDebugEndpointPolicy.normalize("::1")), false))
    }

    @Test fun discoveredCandidatesPreferLocalAddressesAndNormalizeLoopback() {
        val candidates = WirelessDebugReconnectPolicy.discoveredCandidates(
            listOf(WirelessDebugDiscovery.Endpoint("192.168.1.20", 37002),
                WirelessDebugDiscovery.Endpoint("192.168.1.8", 37001)), setOf("192.168.1.8"))
        assertEquals(listOf(WirelessDebugDiscovery.Endpoint("192.168.1.8", 37001),
            WirelessDebugDiscovery.Endpoint("192.168.1.20", 37002)), candidates)
    }

    @Test fun discoveryStartsAndIsPolledBeforeSavedLanCandidateIsDialed() {
        val fresh = WirelessDebugDiscovery.Endpoint("192.168.1.8", 39001)
        val saved = WirelessDebugDiscovery.Endpoint("192.168.1.9", 37001)
        val events = mutableListOf<String>()
        val source = FakeSource(mutableListOf(listOf(fresh)))
        WirelessDebugReconnectPolicy.recover(
            saved = listOf(saved), localHosts = setOf("192.168.1.8"),
            deadlineNanos = System.nanoTime() + TimeUnit.SECONDS.toNanos(2),
            checkCurrent = {},
            openDiscovery = { events += "mdns-start"; source },
            connect = { endpoint, _ -> events += "connect:${endpoint.port}" }
        )
        assertEquals(listOf("mdns-start", "connect:39001"), events)
        assertTrue(source.finished)
    }

    @Test fun failedCachedPortIsExcludedAndNewDiscoveredPortCanRecover() {
        val stale = WirelessDebugDiscovery.Endpoint("192.168.1.8", 37001)
        val current = WirelessDebugDiscovery.Endpoint("192.168.1.8", 39001)
        val source = FakeSource(mutableListOf(listOf(stale), listOf(current)))
        val tried = mutableListOf<Int>()
        WirelessDebugReconnectPolicy.recover(
            saved = emptyList(), localHosts = setOf("192.168.1.8"),
            deadlineNanos = System.nanoTime() + TimeUnit.SECONDS.toNanos(2),
            checkCurrent = {}, openDiscovery = { source },
            connect = { endpoint, _ ->
                tried += endpoint.port
                if (endpoint.port == stale.port) throw IOException("refused")
            }
        )
        assertEquals(listOf(37001, 39001), tried)
        assertEquals(listOf(stale), source.excluded)
        assertTrue(source.finished)
    }

    @Test fun generationCancellationStopsCandidateLoopAndClosesDiscovery() {
        val first = WirelessDebugDiscovery.Endpoint("192.168.1.8", 37001)
        val second = WirelessDebugDiscovery.Endpoint("192.168.1.8", 39001)
        val source = FakeSource(mutableListOf(listOf(first), listOf(second)))
        val attempts = AtomicInteger()
        try {
            WirelessDebugReconnectPolicy.recover(
                saved = emptyList(), localHosts = setOf("192.168.1.8"),
                deadlineNanos = System.nanoTime() + TimeUnit.SECONDS.toNanos(2),
                checkCurrent = { if (attempts.get() > 0) throw IllegalStateException("cancelled") },
                openDiscovery = { source },
                connect = { _, _ -> attempts.incrementAndGet(); throw IOException("lost") }
            )
            throw AssertionError("Expected generation cancellation")
        } catch (error: IllegalStateException) { assertEquals("cancelled", error.message) }
        assertEquals(1, attempts.get())
        assertTrue(source.finished)
    }

    @Test fun finalCandidateFailureDeterminesReportedCause() {
        val first = WirelessDebugDiscovery.Endpoint("192.168.1.8", 37001)
        val second = WirelessDebugDiscovery.Endpoint("192.168.1.9", 37002)
        val source = FakeSource(mutableListOf(listOf(first), listOf(second)))
        try {
            WirelessDebugReconnectPolicy.recover(
                saved = emptyList(), localHosts = emptySet(),
                deadlineNanos = System.nanoTime() + TimeUnit.SECONDS.toNanos(2),
                checkCurrent = {}, openDiscovery = { source },
                connect = { endpoint, _ ->
                    if (endpoint == first) throw IOException("pairing_required")
                    throw IOException("timeout")
                }
            )
            throw AssertionError("Expected candidate failures")
        } catch (error: IOException) {
            assertEquals("connect_failed", error.message)
            assertEquals("timeout", error.cause?.message)
        }
    }

    @Test fun lastPairingFailureIsReportedWhenItIsTheRelevantCandidate() {
        val first = WirelessDebugDiscovery.Endpoint("192.168.1.8", 37001)
        val source = FakeSource(mutableListOf())
        try {
            WirelessDebugReconnectPolicy.recover(
                saved = listOf(first), localHosts = emptySet(),
                deadlineNanos = System.nanoTime() + TimeUnit.SECONDS.toNanos(2),
                checkCurrent = {}, openDiscovery = { source },
                connect = { _, _ -> throw IOException("pairing_required") }
            )
            throw AssertionError("Expected pairing failure")
        } catch (error: IOException) {
            assertEquals("pairing_required", error.message)
            assertEquals("pairing_required", error.cause?.message)
        }
    }

    @Test fun staleConnectionIsDiscardedBeforeExactlyOneReconnect() {
        val gate = WirelessDebugConnectionGate(ReentrantLock())
        val original = Any()
        val replacement = Any()
        val current = AtomicReference<Any?>(original)
        val discarded = mutableListOf<Any>()
        var reconnects = 0
        gate.ensure(
            System.nanoTime() + TimeUnit.SECONDS.toNanos(1), {}, { current.get() },
            { _, _ -> throw IOException("stale") }, { old -> discarded += old; current.set(null) },
            { reconnects++; current.set(replacement) }
        )
        assertEquals(listOf(original), discarded)
        assertEquals(1, reconnects)
        assertTrue(current.get() === replacement)
    }

    @Test fun connectionGateSerializesConcurrentBootstrapReconnects() {
        val gate = WirelessDebugConnectionGate(ReentrantLock())
        val current = AtomicReference<Any?>(null)
        val reconnects = AtomicInteger()
        val firstInsideReconnect = CountDownLatch(1)
        val releaseReconnect = CountDownLatch(1)
        val pool = Executors.newFixedThreadPool(2)
        try {
            val connect = {
                gate.ensure(
                    System.nanoTime() + TimeUnit.SECONDS.toNanos(3), {}, { current.get() }, { _, _ -> }, { }, {
                        reconnects.incrementAndGet()
                        firstInsideReconnect.countDown()
                        check(releaseReconnect.await(2, TimeUnit.SECONDS))
                        current.set(Any())
                    }
                )
            }
            val first = pool.submit { connect() }
            assertTrue(firstInsideReconnect.await(1, TimeUnit.SECONDS))
            val second = pool.submit { connect() }
            releaseReconnect.countDown()
            first.get(2, TimeUnit.SECONDS)
            second.get(2, TimeUnit.SECONDS)
            assertEquals(1, reconnects.get())
            assertTrue(current.get() != null)
        } finally {
            releaseReconnect.countDown()
            pool.shutdownNow()
        }
    }
}
