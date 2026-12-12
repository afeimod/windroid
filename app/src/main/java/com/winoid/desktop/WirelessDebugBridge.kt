package com.winoid.desktop

import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.provider.Settings
import androidx.activity.ComponentActivity
import androidx.webkit.JavaScriptReplyProxy
import io.github.muntashirakon.adb.PairingConnectionCtx
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.Closeable
import java.io.DataInputStream
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.net.SocketTimeoutException
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.security.Principal
import java.security.PrivateKey
import java.security.SecureRandom
import java.security.cert.X509Certificate
import java.util.concurrent.ArrayBlockingQueue
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledExecutorService
import java.util.concurrent.ThreadPoolExecutor
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicLong
import java.util.concurrent.locks.ReentrantLock
import javax.net.ssl.KeyManager
import javax.net.ssl.SSLContext
import javax.net.ssl.SSLSocket
import javax.net.ssl.TrustManager
import javax.net.ssl.X509KeyManager
import javax.net.ssl.X509TrustManager

/** Only expose through MainActivity's trusted, main-frame WebMessage bridge. */
internal class WirelessDebugBridge(private val activity: ComponentActivity) : Closeable {
    private val worker = ThreadPoolExecutor(1, 1, 0, TimeUnit.MILLISECONDS, ArrayBlockingQueue(4))
    private val timer = Executors.newSingleThreadScheduledExecutor()
    @Volatile private var loadedIdentity: WirelessDebugIdentity? = null
    private val identityLock = Any()
    private val preferences by lazy { activity.getSharedPreferences("wireless_debug", android.content.Context.MODE_PRIVATE) }
    private val connectionLock = ReentrantLock()
    private val connectionGate = WirelessDebugConnectionGate(connectionLock)
    private val generation = AtomicLong()
    private val resourcesLock = Any()
    @Volatile private var connection: WirelessAdbTransport? = null
    @Volatile private var connecting: WirelessAdbTransport? = null
    @Volatile private var pairing: WirelessDebugTunnel? = null
    @Volatile private var endpoint = ""
    @Volatile private var transportState = "disconnected"
    @Volatile private var transportError = ""
    @Volatile private var verifiedAtNanos = 0L
    @Volatile private var closed = false
    @Volatile private var foreground = false
    @Volatile private var autoReconnect = true
    private val automaticRecoveryRunning = AtomicBoolean(false)
    @Volatile private var maintenance: java.util.concurrent.ScheduledFuture<*>? = null

    /** Called on the foreground Activity's resume; recovery never blocks the main thread. */
    internal fun onResume() {
        if (closed) return
        foreground = true
        autoReconnect = preferences.getBoolean("autoReconnect", true)
        maintenance?.cancel(false)
        maintenance = timer.scheduleWithFixedDelay({
            if (foreground && !closed) requestAutomaticRecovery()
        }, 60, 15, TimeUnit.SECONDS)
    }

    internal fun onPause() {
        foreground = false
        maintenance?.cancel(false)
        maintenance = null
    }

    private fun requestAutomaticRecovery() {
        if (closed || !foreground || !autoReconnect || !preferences.getBoolean("paired", false) ||
            !WirelessDebugIdentity.exists(activity.noBackupFilesDir) || !automaticRecoveryRunning.compareAndSet(false, true)) return
        val expected = generation.get()
        try {
            worker.execute {
                try {
                    if (!closed && foreground && autoReconnect && generation.get() == expected) {
                        ensureConnected(expected, System.nanoTime() + TimeUnit.SECONDS.toNanos(20))
                    }
                } catch (_: Exception) {
                    // A later foreground maintenance tick retries; keep the paired key untouched.
                } finally { automaticRecoveryRunning.set(false) }
            }
        } catch (_: java.util.concurrent.RejectedExecutionException) { automaticRecoveryRunning.set(false) }
    }

    fun handle(type: String, message: JSONObject, requestId: String, reply: JavaScriptReplyProxy): Boolean {
        if (type != "wirelessDebug") return false
        val action = message.optString("action")
        // These must never wait behind an OPEN, screencap, command, discovery or pairing handshake.
        if (action == "status") { send(reply, requestId, state()); return true }
        if (action == "disconnect") {
            preferences.edit().putBoolean("autoReconnect", false).apply()
            autoReconnect = false
            disconnect(); send(reply, requestId, state()); return true
        }
        if (action == "reconnect" || action == "connect" || action == "pair") {
            autoReconnect = true
            preferences.edit().putBoolean("autoReconnect", true).apply()
        }
        if (action == "settings") {
            try { activity.startActivity(Intent(Settings.ACTION_APPLICATION_DEVELOPMENT_SETTINGS)); send(reply, requestId, state()) }
            catch (_: Exception) { send(reply, requestId, error = "settings_unavailable") }
            return true
        }
        val host = message.optString("host").trim()
        val port = message.optInt("port", -1)
        val code = message.optString("code").toCharArray()
        message.remove("code")
        val command = message.optString("command")
        val requestedGeneration = generation.get()
        try {
            worker.execute {
                try {
                    checkCurrent(requestedGeneration)
                    val result = when (action) {
                        "pair" -> {
                            validateEndpoint(host, port)
                            require(code.size == 6 && code.all { it in '0'..'9' }) { "invalid_code" }
                            val password = String(code).toByteArray(Charsets.UTF_8)
                            val identity = identity(createIfMissing = true)
                            try {
                                // Pairing has its own pipe. Re-pairing must not destroy a working ADB session.
                                WirelessDebugTunnel(host, port).use { pipe ->
                                    synchronized(resourcesLock) { checkCurrent(requestedGeneration); pairing = pipe }
                                    val expired = AtomicBoolean(false)
                                    val expiry = timer.schedule({ expired.set(true); pipe.close() }, 20, TimeUnit.SECONDS)
                                    try {
                                        PairingConnectionCtx("127.0.0.1", pipe.port, password,
                                            identity.privateKey, identity.certificate, "winoid").use { it.start() }
                                        if (expired.get()) throw SocketTimeoutException("timeout")
                                        checkCurrent(requestedGeneration)
                                    } finally {
                                        expiry.cancel(false)
                                        synchronized(resourcesLock) { if (pairing === pipe) pairing = null }
                                    }
                                }
                            } finally { password.fill(0) }
                            savePairing(identity, host)
                            state()
                        }
                        "connect" -> {
                            validateEndpoint(host, port)
                            val deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(20)
                            withConnectionLock(requestedGeneration, deadline) {
                                val seconds = TimeUnit.NANOSECONDS.toSeconds(deadline - System.nanoTime())
                                if (seconds < 1) throw SocketTimeoutException("timeout")
                                connectEndpoint(host, port, requestedGeneration, minOf(15, seconds))
                            }
                            state()
                        }
                        "reconnect" -> { ensureConnected(requestedGeneration); state() }
                        "screen" -> {
                            val bytes = execute("exec:screencap -p", 8 * 1024 * 1024, 8).bytes
                            require(WirelessDebugScreenPolicy.isPng(bytes)) { "screen_capture_failed" }
                            val bitmap = BitmapFactory.decodeByteArray(bytes, 0, bytes.size) ?: throw IllegalStateException("screen_capture_failed")
                            try {
                                val sourceWidth = bitmap.width
                                val sourceHeight = bitmap.height
                                val scale = minOf(1f, 1280f / maxOf(sourceWidth, sourceHeight))
                                val scaled = if (scale < 1f) Bitmap.createScaledBitmap(bitmap,
                                    (sourceWidth * scale).toInt().coerceAtLeast(1),
                                    (sourceHeight * scale).toInt().coerceAtLeast(1), true) else bitmap
                                try {
                                    val jpeg = ByteArrayOutputStream().use { output ->
                                        check(scaled.compress(Bitmap.CompressFormat.JPEG, 72, output)) { "screen_capture_failed" }
                                        output.toByteArray()
                                    }
                                    state().put("image", android.util.Base64.encodeToString(jpeg, android.util.Base64.NO_WRAP))
                                        .put("width", sourceWidth).put("height", sourceHeight)
                                } finally { if (scaled !== bitmap) scaled.recycle() }
                            } finally { bitmap.recycle() }
                        }
                        "launchApp" -> {
                            val packageName = message.optString("packageName")
                            require(WirelessDebugScreenPolicy.isPackageName(packageName)) { "invalid_package" }
                            val output = execute("shell:monkey -p $packageName 1", 65536, 12).bytes.toString(Charsets.UTF_8)
                            require(!output.contains("No activities found", true) && !output.contains("monkey aborted", true)) { "app_not_found" }
                            state().put("launched", true).put("packageName", packageName)
                        }
                        "tap" -> {
                            val x = message.optInt("x", -1); val y = message.optInt("y", -1)
                            require(x in 0..10000 && y in 0..10000) { "invalid_touch" }
                            execute("shell:input tap $x $y", 65536, 5)
                            state().put("tapped", true)
                        }
                        "swipe" -> {
                            val x1 = message.optInt("x1", -1); val y1 = message.optInt("y1", -1)
                            val x2 = message.optInt("x2", -1); val y2 = message.optInt("y2", -1)
                            val duration = message.optInt("duration", 350)
                            require(x1 in 0..10000 && y1 in 0..10000 && x2 in 0..10000 && y2 in 0..10000 && duration in 40..1500) { "invalid_touch" }
                            execute("shell:input swipe $x1 $y1 $x2 $y2 $duration", 65536, 5)
                            state().put("swiped", true)
                        }
                        "shell" -> {
                            require(command.length <= 4096) { "invalid_command" }
                            validateCommand(command)
                            val result = execute("shell:$command", 65536, 15, truncate = true)
                            state().put("output", result.bytes.toString(Charsets.UTF_8)).put("truncated", result.truncated)
                                .put("exitCodeAvailable", false)
                        }
                        else -> throw IllegalArgumentException("unknown_action")
                    }
                    send(reply, requestId, result)
                } catch (error: Exception) {
                    send(reply, requestId, error = errorCode(error, action))
                } finally { code.fill('\u0000') }
            }
        } catch (_: java.util.concurrent.RejectedExecutionException) {
            code.fill('\u0000'); send(reply, requestId, error = "busy")
        }
        return true
    }

    /** Reconnect first, then execute the one-shot command exactly once on that verified transport. */
    internal fun runShell(command: String, timeoutSeconds: Long = 12): String {
        ensureConnected()
        return runConnectedShell(command, TimeUnit.SECONDS.toMillis(timeoutSeconds.coerceIn(1, 30)))
    }

    /** Bootstrap diagnostics must not start a second hidden recovery or regenerate a pairing key. */
    internal fun runConnectedShell(command: String, timeoutMillis: Long): String {
        validateCommand(command)
        return executeMillis("shell:$command", 256 * 1024, timeoutMillis.coerceIn(1, 30000)).bytes.toString(Charsets.UTF_8)
    }

    /** Reuse the durable identity even if Android changed its ephemeral connect port. */
    internal fun ensureConnected(
        deadlineNanos: Long = System.nanoTime() + TimeUnit.SECONDS.toNanos(20),
        onState: (String) -> Unit = {}
    ) = ensureConnected(generation.get(), deadlineNanos, onState, forceProbe = false)

    internal fun revalidateConnected(deadlineNanos: Long, onState: (String) -> Unit = {}) =
        ensureConnected(generation.get(), deadlineNanos, onState, forceProbe = true)

    private fun ensureConnected(
        expectedGeneration: Long,
        deadlineNanos: Long = System.nanoTime() + TimeUnit.SECONDS.toNanos(20),
        onState: (String) -> Unit = {},
        forceProbe: Boolean = false
    ) {
        val deadline = minOf(deadlineNanos, System.nanoTime() + TimeUnit.SECONDS.toNanos(20))
        checkCurrent(expectedGeneration)
        val active = connection
        // An active TLS transport is the strongest immediately available signal that this
        // process still owns the Wireless debugging session. Do not gate a window launch on an
        // extra shell:true round-trip: some adbd builds delay/omit its close response, causing
        // probe() to tear down a valid socket and start a slow full mDNS rediscovery. The actual
        // bounded bootstrap command below will detect a genuinely stale transport.
        if (!forceProbe && active?.isConnected == true) {
            if (verifiedAtNanos == 0L) verifiedAtNanos = System.nanoTime()
            onState("bridge_connected")
            return
        }
        // Recovery may reuse a key, never create a replacement for the one Android paired.
        identity(createIfMissing = false)
        try {
            connectionGate.ensure(
                deadlineNanos = deadline,
                checkCurrent = { checkCurrent(expectedGeneration) },
                current = { connection?.takeIf { it.isConnected } },
                verify = { active, timeoutMillis ->
                    setTransportState(expectedGeneration, "checking"); onState("checking_connection")
                    active.probe(timeoutMillis)
                    verifiedAtNanos = System.nanoTime()
                    setTransportState(expectedGeneration, "connected")
                },
                discard = { stale ->
                    synchronized(resourcesLock) {
                        if (connection === stale) {
                            connection = null; endpoint = ""; verifiedAtNanos = 0L
                            transportState = "stale"; transportError = "connection_lost"
                        }
                    }
                    onState("stale_connection")
                    stale.close()
                },
                reconnect = {
                    checkCurrent(expectedGeneration)
                    setTransportState(expectedGeneration, "reconnecting"); onState("reconnecting")
                    val lastHost = preferences.getString("lastHost", "").orEmpty()
                    val lastPort = preferences.getInt("lastPort", 0)
                    val pairedHost = preferences.getString("pairedHost", "").orEmpty()
                    val localHosts = WirelessDebugDiscovery.localAddresses()
                    val saved = WirelessDebugReconnectPolicy.savedCandidates(
                        WirelessDebugDiscovery.Endpoint(lastHost, lastPort).takeIf { lastHost.isNotBlank() && lastPort in 1..65535 },
                        localHosts, preferences.getBoolean("lastIsLocal", false) ||
                            WirelessDebugEndpointPolicy.isLocalHost(lastHost, localHosts)
                    )
                    val failed = java.util.concurrent.ConcurrentHashMap.newKeySet<WirelessDebugDiscovery.Endpoint>()
                    val discovery = WirelessDebugDiscovery(activity)
                    WirelessDebugReconnectPolicy.recover(
                        saved = saved,
                        localHosts = localHosts,
                        deadlineNanos = deadline,
                        checkCurrent = { checkCurrent(expectedGeneration) },
                        openDiscovery = {
                            discovery.openEndpointSource(
                                setOf(lastHost, pairedHost).filter(String::isNotBlank).toSet(),
                                minOf(6000, TimeUnit.NANOSECONDS.toMillis(deadline - System.nanoTime()).coerceAtLeast(0)),
                                failed
                            ) { closed || generation.get() != expectedGeneration }
                        },
                        connect = { candidate, timeoutMillis ->
                            checkCurrent(expectedGeneration)
                            connectEndpointMillis(candidate.host, candidate.port, expectedGeneration, timeoutMillis)
                        }
                    )
                }
            )
            onState("bridge_connected")
        } catch (error: Exception) {
            if (generation.get() == expectedGeneration && !closed) {
                // A busy I/O owner is still a valid transport; never turn it into a stale one.
                setTransportState(expectedGeneration, if (connection?.isConnected == true) "connected" else "disconnected", errorCode(error, "reconnect"))
            }
            throw error
        }
    }

    private fun connectEndpoint(host: String, port: Int, expectedGeneration: Long, timeoutSeconds: Long) =
        connectEndpointMillis(host, port, expectedGeneration, TimeUnit.SECONDS.toMillis(timeoutSeconds.coerceAtLeast(1)))

    private fun connectEndpointMillis(host: String, port: Int, expectedGeneration: Long, timeoutMillis: Long) {
        validateEndpoint(host, port)
        checkCurrent(expectedGeneration)
        val identity = identity(createIfMissing = false)
        val candidate = WirelessAdbTransport(identity.privateKey, identity.certificate, timer)
        synchronized(resourcesLock) {
            checkCurrent(expectedGeneration); connecting = candidate
            transportState = "connecting"; transportError = ""
        }
        try {
            candidate.connectWithinMillis(host, port, timeoutMillis.coerceIn(1, 20000))
            // Commit the endpoint and pairing marker before publishing a successful connection.
            // Recovering with an existing key also repairs metadata lost before a process restart.
            check(preferences.edit().putString("lastHost", host).putInt("lastPort", port)
                .putBoolean("lastIsLocal", WirelessDebugEndpointPolicy.isLocalHost(host, WirelessDebugDiscovery.localAddresses()))
                .putBoolean("paired", true).putString("pairedFingerprint", identity.fingerprint)
                .putString("pairedHost", preferences.getString("pairedHost", "").orEmpty().ifBlank { host })
                .commit()) { "pairing_save_failed" }
            val previous = synchronized(resourcesLock) {
                checkCurrent(expectedGeneration)
                val previous = connection
                connection = candidate; connecting = null; endpoint = "$host:$port"
                transportState = "connected"; transportError = ""; verifiedAtNanos = System.nanoTime()
                previous
            }
            previous?.close()
        } catch (error: Exception) {
            candidate.close()
            synchronized(resourcesLock) {
                if (connecting === candidate) {
                    connecting = null
                    transportState = if (connection?.isConnected == true) "connected" else "disconnected"
                    transportError = errorCode(error, "connect")
                }
            }
            throw error
        }
    }

    private fun execute(service: String, limit: Int, timeoutSeconds: Long, truncate: Boolean = false): WirelessAdbProtocol.Result =
        executeMillis(service, limit, TimeUnit.SECONDS.toMillis(timeoutSeconds), truncate)

    private fun executeMillis(service: String, limit: Int, timeoutMillis: Long, truncate: Boolean = false): WirelessAdbProtocol.Result {
        val adb = connection?.takeIf { it.isConnected } ?: throw IllegalStateException("not_connected")
        try {
            val result = adb.executeWithinMillis(service, limit, timeoutMillis, truncate)
            if (connection === adb) verifiedAtNanos = System.nanoTime()
            return result
        }
        catch (error: Exception) {
            if (!adb.isConnected) synchronized(resourcesLock) {
                if (connection === adb) {
                    connection = null; endpoint = ""; verifiedAtNanos = 0L
                    transportState = "stale"; transportError = errorCode(error, "shell")
                }
            }
            throw error
        }
    }

    private fun identity(createIfMissing: Boolean): WirelessDebugIdentity = synchronized(identityLock) {
        val identity = loadedIdentity ?: WirelessDebugIdentity(activity.noBackupFilesDir, createIfMissing).also { loadedIdentity = it }
        val pairedFingerprint = preferences.getString("pairedFingerprint", "").orEmpty()
        check(createIfMissing || pairedFingerprint.isBlank() || pairedFingerprint == identity.fingerprint) { "pairing_identity_changed" }
        identity
    }

    private fun savePairing(identity: WirelessDebugIdentity, host: String) {
        check(preferences.edit().putString("pairedHost", host).putBoolean("paired", true)
            .putString("pairedFingerprint", identity.fingerprint).commit()) { "pairing_save_failed" }
    }

    private fun setTransportState(expectedGeneration: Long, value: String, error: String = "") = synchronized(resourcesLock) {
        checkCurrent(expectedGeneration)
        transportState = value; transportError = error
    }

    private inline fun <T> withConnectionLock(expectedGeneration: Long, deadlineNanos: Long, body: () -> T): T {
        while (true) {
            checkCurrent(expectedGeneration)
            val remaining = TimeUnit.NANOSECONDS.toMillis(deadlineNanos - System.nanoTime())
            if (remaining <= 0) throw SocketTimeoutException("timeout")
            if (connectionLock.tryLock(minOf(100, remaining), TimeUnit.MILLISECONDS)) break
        }
        try { checkCurrent(expectedGeneration); return body() } finally { connectionLock.unlock() }
    }
    private fun checkCurrent(expectedGeneration: Long) {
        check(!closed && generation.get() == expectedGeneration) { "cancelled" }
    }
    private fun state(): JSONObject {
        val active = connection
        val socketConnected = active?.isConnected == true
        val ageMillis = if (verifiedAtNanos == 0L) Long.MAX_VALUE else
            TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - verifiedAtNanos).coerceAtLeast(0)
        val actualState = when {
            transportState in setOf("checking", "connecting", "reconnecting") -> transportState
            !socketConnected && transportState == "stale" -> "stale"
            !socketConnected -> "disconnected"
            ageMillis > 20_000 -> "unverified"
            else -> "connected"
        }
        val identityFilePresent = WirelessDebugIdentity.exists(activity.noBackupFilesDir)
        val identityCheck: Result<WirelessDebugIdentity> = if (identityFilePresent) runCatching { identity(createIfMissing = false) }
            else Result.failure(IllegalStateException("pairing_identity_missing"))
        val identityValid = identityCheck.isSuccess
        return JSONObject().put("supported", true).put("connected", socketConnected && actualState == "connected")
            .put("socketConnected", socketConnected).put("connectionState", actualState).put("connectionError", transportError)
            .put("windowServiceState", if (AppWindowService.ready()) "ready" else "stopped")
            .put("endpoint", if (socketConnected) endpoint else "").put("screenMirroring", true).put("transport", "ADB TLS")
            .put("identitySaved", identityValid).put("identityFilePresent", identityFilePresent)
            .put("identityError", if (identityValid) "" else identityCheck.exceptionOrNull()?.message.orEmpty())
            .put("canReconnect", identityValid)
            .put("paired", identityValid && preferences.getBoolean("paired", false))
            .put("pairedHost", preferences.getString("pairedHost", "").orEmpty())
            .put("lastHost", preferences.getString("lastHost", "").orEmpty())
            .put("lastPort", preferences.getInt("lastPort", 0))
    }
    private fun disconnect() {
        val resources = synchronized(resourcesLock) {
            generation.incrementAndGet()
            val closing = listOf(connection, connecting, pairing)
            connection = null; connecting = null; pairing = null; endpoint = ""
            verifiedAtNanos = 0L; transportState = "disconnected"; transportError = ""
            closing
        }
        resources.forEach { try { it?.close() } catch (_: Exception) { } }
    }
    private fun send(reply: JavaScriptReplyProxy, requestId: String, data: JSONObject? = null, error: String? = null) {
        activity.runOnUiThread {
            if (!closed) try { reply.postMessage(JSONObject().put("type", "wirelessDebug").put("requestId", requestId)
                .put("ok", error == null).apply { if (error != null) put("error", error) else put("data", data) }.toString()) } catch (_: Exception) { }
        }
    }
    override fun close() { onPause(); closed = true; disconnect(); worker.shutdownNow(); timer.shutdownNow() }
    companion object {
        internal fun validateEndpoint(host: String, port: Int) {
            val ipv4 = host.split('.').let { it.size == 4 && it.all { s -> s.isNotEmpty() && s.length <= 3 && s.all(Char::isDigit) && (s.toIntOrNull() ?: 256) in 0..255 } }
            val ipv6 = ':' in host && host.all { it in "0123456789abcdefABCDEF:" } && runCatching { InetAddress.getByName(host).address.size == 16 }.getOrDefault(false)
            require((ipv4 || ipv6) && port in 1..65535) { "invalid_endpoint" }
        }
        private fun validateCommand(command: String) {
            require(command.isNotBlank() && command.length <= 65536 && '\u0000' !in command) { "invalid_command" }
        }
        private fun errorCode(error: Exception, action: String): String = when {
            error is SocketTimeoutException -> "timeout"
            error.message in setOf("invalid_endpoint", "invalid_code", "invalid_command", "invalid_package", "invalid_touch",
                "screen_capture_failed", "screen_too_large", "app_not_found", "unknown_action", "not_connected", "cancelled", "pairing_required", "busy", "connect_failed",
                "pairing_identity_missing", "pairing_identity_changed", "pairing_save_failed", "wireless_tls_unavailable") -> error.message!!
            action == "pair" -> "pair_failed"
            action == "connect" || action == "reconnect" -> "connect_failed"
            error.message == "service_rejected" && action == "screen" -> "screen_capture_failed"
            else -> "connection_lost"
        }
    }
}

/** A single synchronous reader owns each TLS socket. No upstream AdbStream EOF or OPEN wait races. */
internal class WirelessAdbTransport(
    private val privateKey: PrivateKey,
    private val certificate: X509Certificate,
    private val timer: ScheduledExecutorService,
    private val tlsProvider: java.security.Provider = org.conscrypt.Conscrypt.newProvider()
) : Closeable {
    private val ioLock = ReentrantLock()
    private val resourceLock = Any()
    @Volatile private var raw: Socket? = null
    @Volatile private var tls: SSLSocket? = null
    @Volatile private var protocol: WirelessAdbProtocol? = null
    @Volatile private var ended = false
    @Volatile private var established = false
    val isConnected: Boolean get() = established && !ended && tls?.isClosed == false

    fun connect(host: String, port: Int, timeoutSeconds: Long) =
        connectWithinMillis(host, port, TimeUnit.SECONDS.toMillis(timeoutSeconds.coerceAtLeast(1)))

    fun connectWithinMillis(host: String, port: Int, timeoutMillis: Long) {
        val timeout = timeoutMillis.coerceIn(1, 20000)
        withDeadlineMillis(timeout) {
            val socket = Socket()
            synchronized(resourceLock) { check(!ended) { "cancelled" }; raw = socket }
            socket.tcpNoDelay = true
            socket.connect(InetSocketAddress(host, port), timeout.toInt())
            socket.soTimeout = timeout.toInt()
            val plain = WirelessAdbProtocol(socket.getInputStream(), socket.getOutputStream())
            plain.beginTls()
            val context = tlsContext()
            val secure = context.socketFactory.createSocket(socket, host, port, true) as SSLSocket
            synchronized(resourceLock) {
                if (ended) { secure.close(); throw IOException("cancelled") }
                tls = secure
            }
            secure.enabledProtocols = arrayOf("TLSv1.3")
            secure.soTimeout = timeout.toInt()
            secure.startHandshake()
            val session = WirelessAdbProtocol(secure.getInputStream(), secure.getOutputStream())
            session.finishConnect()
            if (ended) throw IOException("cancelled")
            protocol = session
            established = true
        }
    }

    /** A harmless ADB shell round trip detects remote idle closure before a bootstrap request. */
    fun probe(timeoutMillis: Long) {
        val timeout = timeoutMillis.coerceIn(1, 1800)
        val deadline = System.nanoTime() + TimeUnit.MILLISECONDS.toNanos(timeout)
        if (!ioLock.tryLock(timeout, TimeUnit.MILLISECONDS)) throw IOException("busy")
        try {
            check(isConnected) { "not_connected" }
            val remaining = TimeUnit.NANOSECONDS.toMillis(deadline - System.nanoTime())
            if (remaining <= 0) throw IOException("busy")
            withDeadlineMillis(remaining) {
                tls!!.soTimeout = remaining.toInt().coerceAtLeast(1)
                // `true` is read-only and intentionally distinct from the caller's one-shot command.
                protocol!!.runService("shell:true", 1024, false)
            }
        } finally { ioLock.unlock() }
    }

    fun execute(service: String, limit: Int, timeoutSeconds: Long, truncate: Boolean): WirelessAdbProtocol.Result =
        executeWithinMillis(service, limit, TimeUnit.SECONDS.toMillis(timeoutSeconds), truncate)

    fun executeWithinMillis(service: String, limit: Int, timeoutMillis: Long, truncate: Boolean = false): WirelessAdbProtocol.Result {
        val timeout = timeoutMillis.coerceAtLeast(1)
        val deadline = System.nanoTime() + TimeUnit.MILLISECONDS.toNanos(timeout)
        if (!ioLock.tryLock(timeout, TimeUnit.MILLISECONDS)) throw IOException("busy")
        try {
            check(isConnected) { "not_connected" }
            val remainingMillis = TimeUnit.NANOSECONDS.toMillis(deadline - System.nanoTime())
            if (remainingMillis <= 0) throw IOException("busy")
            return withDeadlineMillis(remainingMillis) {
                tls!!.soTimeout = remainingMillis.coerceAtMost(Int.MAX_VALUE.toLong()).toInt().coerceAtLeast(1)
                protocol!!.runService(service, limit, truncate)
            }
        } finally { ioLock.unlock() }
    }

    private inline fun <T> withDeadlineMillis(timeoutMillis: Long, action: () -> T): T {
        val timedOut = AtomicBoolean(false)
        val expiry = timer.schedule({ timedOut.set(true); close() }, timeoutMillis, TimeUnit.MILLISECONDS)
        try {
            val result = action()
            if (timedOut.get()) throw SocketTimeoutException("timeout")
            return result
        } catch (error: Exception) {
            close()
            if (timedOut.get() || error is SocketTimeoutException) throw SocketTimeoutException("timeout").apply { initCause(error) }
            throw error
        } finally { expiry.cancel(false) }
    }

    private fun tlsContext(): SSLContext {
        val keyManager = object : X509KeyManager {
            override fun getClientAliases(keyType: String?, issuers: Array<out Principal>?): Array<String> = arrayOf("winoid")
            override fun chooseClientAlias(keyTypes: Array<out String>?, issuers: Array<out Principal>?, socket: Socket?): String = "winoid"
            override fun getServerAliases(keyType: String?, issuers: Array<out Principal>?): Array<String>? = null
            override fun chooseServerAlias(keyType: String?, issuers: Array<out Principal>?, socket: Socket?): String? = null
            override fun getCertificateChain(alias: String?): Array<X509Certificate> = arrayOf(certificate)
            override fun getPrivateKey(alias: String?): PrivateKey = privateKey
        }
        // Android's paired adbd uses a self-signed server certificate, not Web PKI or a DNS name.
        // STLS is mandatory and adbd authenticates the saved RSA client identity created at pairing.
        // Targets are explicit literal endpoints or discovered local/previously paired addresses only.
        val pairedAdbTrust = object : X509TrustManager {
            override fun checkClientTrusted(chain: Array<out X509Certificate>?, authType: String?) = Unit
            override fun checkServerTrusted(chain: Array<out X509Certificate>?, authType: String?) {
                require(!chain.isNullOrEmpty()) { "connect_failed" }
            }
            override fun getAcceptedIssuers(): Array<X509Certificate> = emptyArray()
        }
        return SSLContext.getInstance("TLSv1.3", tlsProvider).apply {
            init(arrayOf<KeyManager>(keyManager), arrayOf<TrustManager>(pairedAdbTrust), SecureRandom())
        }
    }

    override fun close() {
        val sockets = synchronized(resourceLock) {
            ended = true; established = false
            // Raw socket shutdown interrupts TLS reads without waiting for an SSL close_notify write.
            val result = listOf(raw, tls)
            tls = null; raw = null; protocol = null
            result
        }
        // Never join a reader thread or acquire ioLock here: status/disconnect run on the UI thread.
        sockets.forEach { try { it?.close() } catch (_: Exception) { } }
    }
}

/** Minimal ADB framing, intentionally independent of Android so real packet/EOF regressions run on JVM. */
internal class WirelessAdbProtocol(private val input: InputStream, private val output: OutputStream) {
    internal data class Packet(val command: Int, val arg0: Int, val arg1: Int, val payload: ByteArray = ByteArray(0))
    internal data class Result(val bytes: ByteArray, val truncated: Boolean)
    private var localId = 0
    private var maxPayload = MAX_PAYLOAD

    fun beginTls() {
        write(Packet(CNXN, VERSION, MAX_PAYLOAD, "host::\u0000".toByteArray(Charsets.UTF_8)))
        val packet = read()
        if (packet.command != STLS || packet.arg0 < STLS_VERSION) throw IOException("wireless_tls_unavailable")
        write(Packet(STLS, STLS_VERSION, 0))
    }
    fun finishConnect() {
        val packet = read()
        if (packet.command != CNXN || packet.arg0 < MIN_VERSION || packet.arg1 !in 1..MAX_PAYLOAD) throw IOException("connect_failed")
        maxPayload = packet.arg1
    }
    fun runService(service: String, limit: Int, truncate: Boolean = false): Result {
        require(service.isNotBlank() && '\u0000' !in service && service.toByteArray(Charsets.UTF_8).size + 1 <= maxPayload) { "invalid_command" }
        val id = ++localId
        write(Packet(OPEN, id, 0, (service + '\u0000').toByteArray(Charsets.UTF_8)))
        val result = ByteArrayOutputStream()
        var remoteId = 0
        while (true) {
            val packet = read()
            // CLSE/WRTE for a stream closed locally after truncation may still be in flight.
            if (packet.arg1 != id) {
                if (packet.command == WRTE) write(Packet(CLSE, packet.arg1, packet.arg0))
                continue
            }
            when (packet.command) {
                OKAY -> {
                    if (packet.arg0 == 0 || remoteId != 0 && remoteId != packet.arg0) throw IOException("adb_protocol_error")
                    remoteId = packet.arg0
                }
                WRTE -> {
                    if (remoteId == 0 || remoteId != packet.arg0) throw IOException("adb_protocol_error")
                    val remaining = limit - result.size()
                    if (packet.payload.size > remaining) {
                        if (!truncate) throw IOException("screen_too_large")
                        result.write(packet.payload, 0, remaining.coerceAtLeast(0))
                        write(Packet(CLSE, id, remoteId))
                        return Result(result.toByteArray(), true)
                    }
                    result.write(packet.payload)
                    write(Packet(OKAY, id, remoteId))
                }
                CLSE -> {
                    if (remoteId == 0) throw IOException("service_rejected")
                    if (packet.arg0 != 0 && packet.arg0 != remoteId) throw IOException("adb_protocol_error")
                    write(Packet(CLSE, id, remoteId))
                    return Result(result.toByteArray(), false)
                }
                else -> throw IOException("adb_protocol_error")
            }
        }
    }
    internal fun read(): Packet {
        val header = ByteArray(24)
        DataInputStream(input).readFully(header)
        val fields = ByteBuffer.wrap(header).order(ByteOrder.LITTLE_ENDIAN)
        val command = fields.int; val arg0 = fields.int; val arg1 = fields.int
        val length = fields.int; val checksum = fields.int; val magic = fields.int
        if (magic != command.inv() || length !in 0..maxPayload) throw IOException("adb_protocol_error")
        val payload = ByteArray(length)
        DataInputStream(input).readFully(payload)
        // TLS adbd may omit the checksum with protocol 0x01000001. Nonzero values still must match.
        if (checksum != 0 && checksum != payload.sumOf { it.toInt() and 0xff }) throw IOException("adb_protocol_error")
        return Packet(command, arg0, arg1, payload)
    }
    private fun write(packet: Packet) {
        output.write(encode(packet)); output.flush()
    }
    companion object {
        const val CNXN = 0x4e584e43
        const val STLS = 0x534c5453
        const val OPEN = 0x4e45504f
        const val OKAY = 0x59414b4f
        const val CLSE = 0x45534c43
        const val WRTE = 0x45545257
        const val VERSION = 0x01000001
        const val MIN_VERSION = 0x01000000
        const val STLS_VERSION = 0x01000000
        const val MAX_PAYLOAD = 1024 * 1024
        internal fun encode(packet: Packet): ByteArray = ByteBuffer.allocate(24 + packet.payload.size)
            .order(ByteOrder.LITTLE_ENDIAN).putInt(packet.command).putInt(packet.arg0).putInt(packet.arg1)
            .putInt(packet.payload.size).putInt(packet.payload.sumOf { it.toInt() and 0xff }).putInt(packet.command.inv())
            .put(packet.payload).array()
    }
}

/** Cancellable timeout adapter only for upstream pairing; active ADB commands use direct TLS sockets. */
private class WirelessDebugTunnel(host: String, remotePort: Int) : Closeable {
    private val server = ServerSocket(0, 1, InetAddress.getByName("127.0.0.1"))
    val port = server.localPort
    @Volatile private var local: Socket? = null
    @Volatile private var remote: Socket? = null
    private val ended = AtomicBoolean(false)
    init {
        Thread({
            try {
                server.soTimeout = 20000
                val client = server.accept(); local = client; server.close()
                if (ended.get()) { client.close(); return@Thread }
                val peer = Socket(); remote = peer
                if (ended.get()) { peer.close(); return@Thread }
                peer.connect(InetSocketAddress(host, remotePort), 10000)
                Thread({ copy(client, peer) }, "wireless-pair-upload").apply { isDaemon = true; start() }
                copy(peer, client)
            } catch (_: Exception) { close() }
        }, "wireless-pair-connect").apply { isDaemon = true; start() }
    }
    private fun copy(source: Socket, target: Socket) {
        try {
            val input = source.getInputStream(); val output = target.getOutputStream(); val buffer = ByteArray(8192)
            while (!ended.get()) { val n = input.read(buffer); if (n < 0) break; output.write(buffer, 0, n); output.flush() }
        } catch (_: Exception) { } finally { close() }
    }
    override fun close() {
        ended.set(true)
        for (socket in listOf(local, remote)) try { socket?.close() } catch (_: Exception) { }
        try { server.close() } catch (_: Exception) { }
    }
}
