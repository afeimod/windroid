package com.winoid.desktop

import android.content.Context
import android.net.nsd.NsdManager
import android.net.nsd.NsdServiceInfo
import android.net.wifi.WifiManager
import android.os.Build
import java.net.InetAddress
import java.net.NetworkInterface
import java.util.ArrayDeque
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean

/** Android changes the wireless-debug connect port independently of the pairing identity. */
internal class WirelessDebugDiscovery(context: Context) {
    internal data class Endpoint(val host: String, val port: Int)
    private val manager = context.getSystemService(Context.NSD_SERVICE) as? NsdManager
    private val wifi = context.applicationContext.getSystemService(Context.WIFI_SERVICE) as? WifiManager

    fun findEndpoints(
        preferredHosts: Set<String>, timeoutMillis: Long, failedEndpoints: Set<Endpoint> = emptySet(),
        cancelled: () -> Boolean
    ): List<Endpoint> {
        val source = openEndpointSource(preferredHosts, timeoutMillis, failedEndpoints, cancelled)
        source.use {
            val found = linkedSetOf<Endpoint>()
            val deadline = System.nanoTime() + TimeUnit.MILLISECONDS.toNanos(timeoutMillis.coerceIn(0, 6000))
            while (!cancelled() && !it.finished && System.nanoTime() < deadline) {
                val remaining = TimeUnit.NANOSECONDS.toMillis(deadline - System.nanoTime()).coerceAtLeast(0)
                found.addAll(it.poll(minOf(150, remaining)))
                if (found.any { endpoint -> WirelessDebugEndpointPolicy.isLocalHost(endpoint.host, localAddresses()) }) break
            }
            return if (cancelled()) emptyList() else found.toList()
        }
    }

    /** Starts bounded mDNS discovery and returns while resolution callbacks keep enqueueing endpoints. */
    @Suppress("DEPRECATION")
    fun openEndpointSource(
        preferredHosts: Set<String>, timeoutMillis: Long, failedEndpoints: Set<Endpoint> = emptySet(),
        cancelled: () -> Boolean
    ): WirelessDebugEndpointSource {
        val nsd = manager ?: return EmptyWirelessDebugEndpointSource
        val budgetMillis = timeoutMillis.coerceIn(0, 6000)
        if (cancelled() || budgetMillis <= 0) return EmptyWirelessDebugEndpointSource
        val local = localAddresses()
        val preferred = preferredHosts.map(WirelessDebugEndpointPolicy::normalize).toSet()
        val rejected = failedEndpoints.map {
            Endpoint(WirelessDebugEndpointPolicy.normalize(it.host), it.port)
        }.toSet()
        val deadline = System.nanoTime() + TimeUnit.MILLISECONDS.toNanos(budgetMillis)
        val source = object : WirelessDebugEndpointSource {
            private val closed = AtomicBoolean(false)
            private val results = LinkedBlockingQueue<Endpoint>()
            private val seen = ConcurrentHashMap.newKeySet<Endpoint>()
            private val excluded = ConcurrentHashMap.newKeySet<Endpoint>().apply { addAll(rejected) }
            private val serviceKeys = ConcurrentHashMap.newKeySet<String>()
            private val resolveLock = Any()
            private val pendingServices = ArrayDeque<NsdServiceInfo>()
            private var activeResolver: NsdManager.ResolveListener? = null
            private var activeAccepting: AtomicBoolean? = null
            private var activeSinceNanos = 0L
            private val multicast = runCatching {
                wifi?.createMulticastLock("winoid-wireless-adb-discovery")?.apply { setReferenceCounted(false) }
            }.getOrNull()
            private val multicastHeld = AtomicBoolean(false)

            private val listener = object : NsdManager.DiscoveryListener {
                override fun onDiscoveryStarted(type: String) = Unit
                override fun onDiscoveryStopped(type: String) = Unit
                override fun onStartDiscoveryFailed(type: String, code: Int) { close() }
                override fun onStopDiscoveryFailed(type: String, code: Int) = Unit
                override fun onServiceLost(info: NsdServiceInfo) = Unit
                override fun onServiceFound(info: NsdServiceInfo) {
                    if (finished || info.serviceType.trimEnd('.') != SERVICE_TYPE.trimEnd('.')) return
                    val key = "${info.serviceName}:${info.serviceType}"
                    if (serviceKeys.size >= MAX_SERVICES || !serviceKeys.add(key)) return
                    synchronized(resolveLock) {
                        if (!finished) pendingServices.addLast(info)
                    }
                    resolveNext()
                }
            }

            private val remainingMillis: Long
                get() = TimeUnit.NANOSECONDS.toMillis(deadline - System.nanoTime()).coerceAtLeast(0)

            override val finished: Boolean
                get() = closed.get() || cancelled() || remainingMillis <= 0

            fun start() {
                try {
                    try {
                        multicast?.acquire()
                        if (multicast?.isHeld == true) multicastHeld.set(true)
                    } catch (_: Exception) { /* Optional on devices that filter mDNS without it. */ }
                    if (finished) { close(); return }
                    nsd.discoverServices(SERVICE_TYPE, NsdManager.PROTOCOL_DNS_SD, listener)
                } catch (_: Exception) { close() }
            }

            private fun enqueue(addresses: List<InetAddress>, port: Int) {
                if (finished || port !in 1..65535) return
                val allowed = WirelessDebugEndpointPolicy.allowedEndpoints(addresses, port, preferred, local, excluded.toSet())
                allowed.forEach { endpoint ->
                    val value = normalized(endpoint)
                    if (!finished && value !in excluded && seen.add(value)) results.offer(value)
                }
            }

            private fun resolveNext() {
                val service: NsdServiceInfo
                val accepting = AtomicBoolean(true)
                val resolver: NsdManager.ResolveListener
                synchronized(resolveLock) {
                    if (finished || activeResolver != null || pendingServices.isEmpty()) return
                    service = pendingServices.removeFirst()
                    resolver = object : NsdManager.ResolveListener {
                        private fun finish(addresses: List<InetAddress>?, port: Int) {
                            if (!accepting.compareAndSet(true, false)) return
                            if (addresses != null) enqueue(addresses, port)
                            synchronized(resolveLock) {
                                if (activeResolver === this) {
                                    activeResolver = null
                                    activeAccepting = null
                                    activeSinceNanos = 0
                                }
                            }
                            resolveNext()
                        }
                        override fun onResolveFailed(info: NsdServiceInfo, code: Int) = finish(null, 0)
                        override fun onServiceResolved(info: NsdServiceInfo) {
                            if (info.port !in 1..65535) { finish(null, 0); return }
                            val addresses = if (Build.VERSION.SDK_INT >= 34)
                                info.hostAddresses.ifEmpty { listOfNotNull(info.host) }
                            else listOfNotNull(info.host)
                            finish(addresses, info.port)
                        }
                    }
                    activeResolver = resolver
                    activeAccepting = accepting
                    activeSinceNanos = System.nanoTime()
                }
                if (finished) { abandon(resolver, accepting); return }
                try { nsd.resolveService(service, resolver) }
                catch (_: Exception) { abandon(resolver, accepting); resolveNext() }
            }

            /** Older Android has no public resolve-cancel API, so retain one in-flight resolver. */
            private fun abandon(resolver: NsdManager.ResolveListener, accepting: AtomicBoolean) {
                accepting.set(false)
                synchronized(resolveLock) {
                    if (activeResolver === resolver) {
                        activeResolver = null
                        activeAccepting = null
                        activeSinceNanos = 0
                    }
                }
                if (Build.VERSION.SDK_INT >= 34) try { nsd.stopServiceResolution(resolver) } catch (_: Exception) { }
            }

            private fun expireResolverIfNecessary() {
                if (Build.VERSION.SDK_INT < 34) return
                val expired = synchronized(resolveLock) {
                    val resolver = activeResolver
                    val accepting = activeAccepting
                    if (resolver != null && accepting != null && System.nanoTime() - activeSinceNanos >= RESOLVE_TIMEOUT_NANOS) {
                        accepting.set(false)
                        activeResolver = null
                        activeAccepting = null
                        activeSinceNanos = 0
                        resolver
                    } else null
                }
                if (expired != null) {
                    try { nsd.stopServiceResolution(expired) } catch (_: Exception) { }
                    resolveNext()
                }
            }

            override fun poll(timeoutMillis: Long): List<Endpoint> {
                if (finished) return emptyList()
                expireResolverIfNecessary()
                val wait = minOf(timeoutMillis.coerceAtLeast(0), remainingMillis)
                val first = try { results.poll(wait, TimeUnit.MILLISECONDS) }
                    catch (_: InterruptedException) { Thread.currentThread().interrupt(); return emptyList() }
                    ?: return emptyList()
                if (finished) return emptyList()
                val batch = mutableListOf(first)
                results.drainTo(batch)
                return batch.filterNot { it in excluded }
            }

            override fun exclude(endpoint: Endpoint) {
                val value = normalized(endpoint)
                excluded.add(value)
                results.remove(value)
            }

            override fun close() {
                if (!closed.compareAndSet(false, true)) return
                val pair = synchronized(resolveLock) {
                    val pending = activeResolver to activeAccepting
                    activeResolver = null
                    activeAccepting = null
                    activeSinceNanos = 0
                    pendingServices.clear()
                    pending
                }
                pair.second?.set(false)
                if (Build.VERSION.SDK_INT >= 34 && pair.first != null)
                    try { nsd.stopServiceResolution(pair.first!!) } catch (_: Exception) { }
                try { nsd.stopServiceDiscovery(listener) } catch (_: Exception) { }
                try { if (multicastHeld.compareAndSet(true, false) && multicast?.isHeld == true) multicast.release() }
                    catch (_: Exception) { }
                results.clear()
            }

            private fun normalized(endpoint: Endpoint) =
                Endpoint(WirelessDebugEndpointPolicy.normalize(endpoint.host), endpoint.port)
        }
        source.start()
        return source
    }

    companion object {
        private const val SERVICE_TYPE = "_adb-tls-connect._tcp."
        private const val MAX_SERVICES = 32
        private val RESOLVE_TIMEOUT_NANOS = TimeUnit.MILLISECONDS.toNanos(1500)

        internal fun localAddresses(): Set<String> = buildSet {
            add("127.0.0.1")
            add(WirelessDebugEndpointPolicy.normalize("::1"))
            try {
                val interfaces = NetworkInterface.getNetworkInterfaces() ?: return@buildSet
                while (interfaces.hasMoreElements()) {
                    val addresses = interfaces.nextElement().inetAddresses
                    while (addresses.hasMoreElements()) {
                        val address = addresses.nextElement()
                        if (!address.isLinkLocalAddress) address.hostAddress?.let { add(WirelessDebugEndpointPolicy.normalize(it)) }
                    }
                }
            } catch (_: Exception) { }
        }
    }
}

private object EmptyWirelessDebugEndpointSource : WirelessDebugEndpointSource {
    override val finished = true
    override fun poll(timeoutMillis: Long) = emptyList<WirelessDebugDiscovery.Endpoint>()
    override fun exclude(endpoint: WirelessDebugDiscovery.Endpoint) = Unit
    override fun close() = Unit
}

/** Do not connect merely because another device on the LAN advertises an ADB service. */
internal object WirelessDebugEndpointPolicy {
    fun normalize(host: String): String = try {
        InetAddress.getByName(host.substringBefore('%')).hostAddress?.substringBefore('%') ?: host
    } catch (_: Exception) { host }
    fun isLocalHost(host: String, localHosts: Set<String>): Boolean =
        normalize(host) in localHosts.map(::normalize).toSet()
    fun isAllowed(host: String, preferredHosts: Set<String>, localHosts: Set<String>): Boolean {
        val normalized = normalize(host)
        return normalized in preferredHosts.map(::normalize) || normalized in localHosts.map(::normalize)
    }
    fun allowedEndpoints(
        addresses: Iterable<InetAddress>, port: Int, preferredHosts: Set<String>, localHosts: Set<String>,
        failedEndpoints: Set<WirelessDebugDiscovery.Endpoint>
    ): List<WirelessDebugDiscovery.Endpoint> {
        if (port !in 1..65535) return emptyList()
        val failed = failedEndpoints.map { WirelessDebugDiscovery.Endpoint(normalize(it.host), it.port) }.toSet()
        // Exclude failed cached ports before returning the local match, so a newer port remains visible.
        return allowedAddresses(addresses, preferredHosts, localHosts)
            .map { WirelessDebugDiscovery.Endpoint(it, port) }.filterNot { it in failed }
    }
    fun allowedAddresses(addresses: Iterable<InetAddress>, preferredHosts: Set<String>, localHosts: Set<String>): List<String> =
        addresses.filterNot { it.isLinkLocalAddress || it.isMulticastAddress || it.isAnyLocalAddress }
            .mapNotNull { it.hostAddress?.let(::normalize) }
            .filter { isAllowed(it, preferredHosts, localHosts) }.distinct()
            .sortedWith(compareBy<String> { if (isLocalHost(it, localHosts)) 0 else 1 }.thenBy { if (':' in it) 1 else 0 })
}
