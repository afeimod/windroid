package com.winoid.desktop

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test
import java.io.IOException
import java.net.ServerSocket
import java.net.Socket
import java.nio.file.Files
import java.security.KeyStore
import java.security.SecureRandom
import java.security.cert.CertificateException
import java.security.cert.X509Certificate
import java.util.concurrent.CountDownLatch
import java.util.concurrent.ExecutionException
import java.util.concurrent.Executors
import java.util.concurrent.Future
import java.util.concurrent.TimeUnit
import java.util.concurrent.TimeoutException
import javax.net.ssl.KeyManagerFactory
import javax.net.ssl.SSLContext
import javax.net.ssl.SSLSocket
import javax.net.ssl.TrustManager
import javax.net.ssl.X509TrustManager
import com.winoid.desktop.WirelessAdbProtocol.Companion.CLSE
import com.winoid.desktop.WirelessAdbProtocol.Companion.CNXN
import com.winoid.desktop.WirelessAdbProtocol.Companion.MAX_PAYLOAD
import com.winoid.desktop.WirelessAdbProtocol.Companion.OKAY
import com.winoid.desktop.WirelessAdbProtocol.Companion.OPEN
import com.winoid.desktop.WirelessAdbProtocol.Companion.STLS
import com.winoid.desktop.WirelessAdbProtocol.Companion.STLS_VERSION
import com.winoid.desktop.WirelessAdbProtocol.Companion.VERSION
import com.winoid.desktop.WirelessAdbProtocol.Companion.WRTE
import com.winoid.desktop.WirelessAdbProtocol.Companion.encode
import com.winoid.desktop.WirelessAdbProtocol.Packet

/** Real TLS 1.3 with JDK JSSE. Android's native Conscrypt/provider and adbd still need device acceptance. */
class WirelessAdbTransportTlsTest {
    private class Fixture : AutoCloseable {
        val directory = Files.createTempDirectory("wireless-adb-tls-test-").toFile()
        val client = WirelessDebugIdentity(directory.resolve("client"))
        private val serverIdentity = WirelessDebugIdentity(directory.resolve("server"))
        val executor = Executors.newFixedThreadPool(2)
        private val timer = Executors.newSingleThreadScheduledExecutor()
        val listener = ServerSocket(0)
        @Volatile var rawServer: Socket? = null
        @Volatile var tlsServer: SSLSocket? = null
        val authenticated = CountDownLatch(1)
        val transport = WirelessAdbTransport(client.privateKey, client.certificate, timer,
            SSLContext.getInstance("TLSv1.3").provider)

        fun server(rejectClient: Boolean = false, action: (WirelessAdbProtocol, SSLSocket) -> Unit): Future<Unit> = executor.submit<Unit> {
            val raw = listener.accept(); rawServer = raw; raw.soTimeout = 5000
            val before = WirelessAdbProtocol(raw.getInputStream(), raw.getOutputStream())
            assertEquals(CNXN, before.read().command)
            raw.getOutputStream().write(encode(Packet(STLS, STLS_VERSION, 0))); raw.getOutputStream().flush()
            assertEquals(STLS, before.read().command)
            val store = KeyStore.getInstance("PKCS12").apply {
                load(null, CharArray(0))
                setKeyEntry("server", serverIdentity.privateKey, CharArray(0), arrayOf(serverIdentity.certificate))
            }
            val keys = KeyManagerFactory.getInstance(KeyManagerFactory.getDefaultAlgorithm()).apply { init(store, CharArray(0)) }
            val trust = object : X509TrustManager {
                override fun getAcceptedIssuers(): Array<X509Certificate> = emptyArray()
                override fun checkServerTrusted(chain: Array<out X509Certificate>?, authType: String?) = Unit
                override fun checkClientTrusted(chain: Array<out X509Certificate>?, authType: String?) {
                    if (rejectClient || chain.isNullOrEmpty() ||
                        !chain.first().publicKey.encoded.contentEquals(client.certificate.publicKey.encoded)) throw CertificateException("Unpaired client")
                    chain.first().verify(client.certificate.publicKey)
                }
            }
            val context = SSLContext.getInstance("TLSv1.3").apply { init(keys.keyManagers, arrayOf<TrustManager>(trust), SecureRandom()) }
            val secure = context.socketFactory.createSocket(raw, "127.0.0.1", listener.localPort, true) as SSLSocket
            tlsServer = secure
            secure.useClientMode = false; secure.needClientAuth = true; secure.enabledProtocols = arrayOf("TLSv1.3"); secure.soTimeout = 5000
            secure.startHandshake()
            assertEquals("TLSv1.3", secure.session.protocol)
            assertArrayEquals(client.certificate.publicKey.encoded, secure.session.peerCertificates.first().publicKey.encoded)
            authenticated.countDown()
            secure.getOutputStream().write(encode(Packet(CNXN, VERSION, MAX_PAYLOAD))); secure.getOutputStream().flush()
            action(WirelessAdbProtocol(secure.getInputStream(), secure.getOutputStream()), secure)
        }
        fun connect() { transport.connect("127.0.0.1", listener.localPort, 5) }
        fun send(socket: SSLSocket, vararg packets: Packet) {
            packets.forEach { socket.getOutputStream().write(encode(it)) }; socket.getOutputStream().flush()
        }
        override fun close() {
            transport.close(); rawServer?.close(); tlsServer?.close(); listener.close()
            executor.shutdownNow(); timer.shutdownNow()
            val tempRoot = java.io.File(requireNotNull(System.getProperty("java.io.tmpdir"))).canonicalPath
            require(directory.canonicalPath.startsWith(tempRoot + "/wireless-adb-tls-test-"))
            directory.deleteRecursively()
        }
    }

    @Test fun clientIdentityAuthenticatesAndNormalClseKeepsTlsConnectionReusable() {
        Fixture().use { fixture ->
            val payload = ByteArray(35001) { (it % 251).toByte() }
            val done = fixture.server { protocol, socket ->
                repeat(2) { index ->
                    val open = protocol.read(); assertEquals(OPEN, open.command); assertEquals(index + 1, open.arg0)
                    val remote = 42 + index
                    fixture.send(socket, Packet(OKAY, remote, open.arg0), Packet(WRTE, remote, open.arg0, payload), Packet(CLSE, remote, open.arg0))
                    assertEquals(OKAY, protocol.read().command)
                    assertEquals(CLSE, protocol.read().command)
                }
            }
            fixture.connect()
            assertTrue(fixture.authenticated.await(2, TimeUnit.SECONDS))
            repeat(2) { assertArrayEquals(payload, fixture.transport.execute("shell:echo complete", 65536, 5, false).bytes) }
            assertTrue(fixture.transport.isConnected)
            done.get(5, TimeUnit.SECONDS)
        }
    }

    @Test fun livenessProbeIsReadOnlyAndLeavesTransportReusable() {
        Fixture().use { fixture ->
            val done = fixture.server { protocol, socket ->
                val probe = protocol.read()
                assertEquals(OPEN, probe.command)
                assertEquals("shell:true\u0000", probe.payload.toString(Charsets.UTF_8))
                fixture.send(socket, Packet(OKAY, 42, probe.arg0), Packet(CLSE, 42, probe.arg0))
                assertEquals(CLSE, protocol.read().command)
                val next = protocol.read()
                assertEquals("shell:echo next\u0000", next.payload.toString(Charsets.UTF_8))
                fixture.send(socket, Packet(OKAY, 43, next.arg0), Packet(CLSE, 43, next.arg0))
                assertEquals(CLSE, protocol.read().command)
            }
            fixture.connect()
            fixture.transport.probe(1800)
            assertTrue(fixture.transport.isConnected)
            fixture.transport.execute("shell:echo next", 1024, 3, false)
            done.get(5, TimeUnit.SECONDS)
        }
    }

    @Test fun livenessProbeDetectsRemoteIdleClosure() {
        Fixture().use { fixture ->
            // Simulate a remote TCP loss, not JSSE's graceful close_notify exchange (which
            // can wait for the idle peer and turn this fixture into a five-second close race).
            val done = fixture.server { _, _ -> requireNotNull(fixture.rawServer).close() }
            fixture.connect()
            done.get(5, TimeUnit.SECONDS)
            try { fixture.transport.probe(1800); fail("Remote closure must fail the probe") }
            catch (_: IOException) { }
            assertFalse(fixture.transport.isConnected)
        }
    }

    @Test fun rejectsClientWhenPairedIdentityDoesNotMatch() {
        Fixture().use { fixture ->
            val done = fixture.server(rejectClient = true) { _, _ -> fail("Rejected client must not reach ADB") }
            try { fixture.connect(); fail("TLS client authentication must fail") } catch (_: IOException) { }
            assertFalse(fixture.transport.isConnected)
            try { done.get(5, TimeUnit.SECONDS); fail("Server must reject client") }
            catch (error: ExecutionException) { assertTrue(error.cause is IOException) }
        }
    }

    @Test fun disconnectInterruptsTlsReadAndLeavesConnectionFalse() {
        Fixture().use { fixture ->
            val opened = CountDownLatch(1)
            val release = CountDownLatch(1)
            val done = fixture.server { protocol, socket ->
                val open = protocol.read()
                fixture.send(socket, Packet(OKAY, 42, open.arg0)); opened.countDown()
                release.await(5, TimeUnit.SECONDS)
            }
            fixture.connect()
            val command = fixture.executor.submit<WirelessAdbProtocol.Result> { fixture.transport.execute("shell:pending", 65536, 5, false) }
            assertTrue(opened.await(2, TimeUnit.SECONDS))
            fixture.transport.close()
            try { command.get(2, TimeUnit.SECONDS); fail("Expected cancelled TLS read") }
            catch (error: ExecutionException) { assertTrue(error.cause is IOException) }
            assertFalse(fixture.transport.isConnected)
            release.countDown(); done.get(5, TimeUnit.SECONDS)
        }
    }

    @Test fun disconnectInterruptsPendingTlsHandshake() {
        Fixture().use { fixture ->
            val upgrade = CountDownLatch(1)
            val release = CountDownLatch(1)
            val server = fixture.executor.submit<Unit> {
                val raw = fixture.listener.accept(); fixture.rawServer = raw; raw.soTimeout = 5000
                val before = WirelessAdbProtocol(raw.getInputStream(), raw.getOutputStream())
                assertEquals(CNXN, before.read().command)
                raw.getOutputStream().write(encode(Packet(STLS, STLS_VERSION, 0))); raw.getOutputStream().flush()
                assertEquals(STLS, before.read().command); upgrade.countDown()
                release.await(5, TimeUnit.SECONDS)
            }
            val connecting = fixture.executor.submit<Unit> { fixture.connect() }
            assertTrue(upgrade.await(2, TimeUnit.SECONDS))
            fixture.transport.close()
            try { connecting.get(2, TimeUnit.SECONDS); fail("Expected cancelled TLS handshake") }
            catch (error: ExecutionException) { assertTrue(error.cause is IOException || error.cause?.message == "cancelled") }
            assertFalse(fixture.transport.isConnected)
            release.countDown(); server.get(5, TimeUnit.SECONDS)
        }
    }

    @Test fun deadlineClosesRealTlsSocketInsteadOfLeavingCommandBlocked() {
        Fixture().use { fixture ->
            val release = CountDownLatch(1)
            val done = fixture.server { protocol, socket ->
                val open = protocol.read()
                fixture.send(socket, Packet(OKAY, 42, open.arg0))
                release.await(5, TimeUnit.SECONDS)
            }
            fixture.connect()
            val command = fixture.executor.submit<WirelessAdbProtocol.Result> { fixture.transport.execute("shell:pending", 65536, 1, false) }
            try { command.get(3, TimeUnit.SECONDS); fail("Expected hard deadline") }
            catch (error: ExecutionException) { assertTrue(error.cause is java.net.SocketTimeoutException) }
            assertFalse(fixture.transport.isConnected)
            release.countDown(); done.get(5, TimeUnit.SECONDS)
        }
    }
}
