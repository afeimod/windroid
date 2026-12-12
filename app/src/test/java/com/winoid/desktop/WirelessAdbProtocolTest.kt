package com.winoid.desktop

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.EOFException
import java.io.IOException
import java.net.ServerSocket
import java.net.Socket
import java.util.concurrent.CountDownLatch
import java.util.concurrent.ExecutionException
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.TimeoutException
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

class WirelessAdbProtocolTest {
    private fun incoming(vararg packets: Packet): ByteArray = packets.fold(ByteArray(0)) { all, packet -> all + encode(packet) }
    private fun connected(vararg packets: Packet, output: ByteArrayOutputStream = ByteArrayOutputStream()): WirelessAdbProtocol =
        WirelessAdbProtocol(ByteArrayInputStream(incoming(Packet(CNXN, VERSION, MAX_PAYLOAD), *packets)), output).also { it.finishConnect() }
    private fun assertIoError(expected: String, run: () -> Unit) {
        try { run(); fail("Expected IOException: $expected") }
        catch (error: IOException) { assertEquals(expected, error.message) }
    }

    @Test fun keepsFinalLargePayloadBeforeNormalRemoteClose() {
        val first = ByteArray(8192) { (it % 256).toByte() }
        val last = ByteArray(22033) { ((it + 73) % 256).toByte() }
        val session = connected(Packet(OKAY, 42, 1), Packet(WRTE, 42, 1, first), Packet(WRTE, 42, 1, last), Packet(CLSE, 42, 1))
        val result = session.runService("exec:screencap -p", 65536)
        assertArrayEquals(first + last, result.bytes)
        assertFalse(result.truncated)
    }

    @Test fun normalCloseOfEmptyCommandIsSuccessfulEof() {
        val session = connected(Packet(OKAY, 42, 1), Packet(CLSE, 42, 1))
        assertArrayEquals(ByteArray(0), session.runService("shell:input tap 10 10", 65536).bytes)
    }

    @Test fun immediatelyAvailableOkayCannotBeLostAndWritesAckEachPayload() {
        val output = ByteArrayOutputStream()
        val session = connected(Packet(OKAY, 42, 1), Packet(WRTE, 42, 1, "hello".toByteArray()), Packet(CLSE, 42, 1), output = output)
        assertEquals("hello", session.runService("shell:echo hello", 1024).bytes.toString(Charsets.UTF_8))
        val sent = WirelessAdbProtocol(ByteArrayInputStream(output.toByteArray()), ByteArrayOutputStream())
        val open = sent.read(); assertEquals(OPEN, open.command); assertEquals(1, open.arg0)
        val ack = sent.read(); assertEquals(OKAY, ack.command); assertEquals(1, ack.arg0); assertEquals(42, ack.arg1)
        assertEquals(CLSE, sent.read().command)
    }

    @Test fun supportsSeveralCommandsOnOneConnection() {
        val output = ByteArrayOutputStream()
        val session = connected(Packet(OKAY, 42, 1), Packet(WRTE, 42, 1, "one".toByteArray()), Packet(CLSE, 42, 1),
            Packet(OKAY, 43, 2), Packet(WRTE, 43, 2, "two".toByteArray()), Packet(CLSE, 43, 2), output = output)
        assertEquals("one", session.runService("shell:echo one", 1024).bytes.toString(Charsets.UTF_8))
        assertEquals("two", session.runService("shell:echo two", 1024).bytes.toString(Charsets.UTF_8))
        val sent = WirelessAdbProtocol(ByteArrayInputStream(output.toByteArray()), ByteArrayOutputStream())
        assertEquals(1, sent.read().arg0); sent.read(); sent.read()
        assertEquals(2, sent.read().arg0)
    }

    @Test fun unexpectedSocketEofIsNotSuccessfulStreamCompletion() {
        val session = connected(Packet(OKAY, 42, 1), Packet(WRTE, 42, 1, "incomplete".toByteArray()))
        try { session.runService("shell:echo incomplete", 1024); fail("Transport EOF must fail") }
        catch (_: EOFException) { }
    }

    @Test fun rejectsBadMagicChecksumAndExcessivePacketLength() {
        for (offset in listOf(20, 16, 12)) {
            val packet = encode(Packet(WRTE, 42, 1, byteArrayOf(1, 2, 3)))
            if (offset == 12) { packet[12] = 0x7f; packet[13] = 0xff.toByte(); packet[14] = 0xff.toByte(); packet[15] = 0x7f }
            else packet[offset] = (packet[offset].toInt() xor 0x7f).toByte()
            assertIoError("adb_protocol_error") { WirelessAdbProtocol(ByteArrayInputStream(packet), ByteArrayOutputStream()).read() }
        }
    }

    @Test fun rejectsLegacyAuthenticationAndPlainConnectionWithoutStls() {
        for (reply in listOf(Packet(0x48545541, 1, 0), Packet(CNXN, VERSION, MAX_PAYLOAD))) {
            val protocol = WirelessAdbProtocol(ByteArrayInputStream(encode(reply)), ByteArrayOutputStream())
            assertIoError("wireless_tls_unavailable") { protocol.beginTls() }
        }
    }

    @Test fun sendsStlsBeforeTlsUpgradeAndChecksNegotiatedPayloadLimit() {
        val output = ByteArrayOutputStream()
        WirelessAdbProtocol(ByteArrayInputStream(encode(Packet(STLS, STLS_VERSION, 0))), output).beginTls()
        val sent = WirelessAdbProtocol(ByteArrayInputStream(output.toByteArray()), ByteArrayOutputStream())
        assertEquals(CNXN, sent.read().command)
        assertEquals(STLS, sent.read().command)
        assertIoError("connect_failed") { WirelessAdbProtocol(ByteArrayInputStream(encode(Packet(CNXN, VERSION, MAX_PAYLOAD + 1))), output).finishConnect() }
    }

    @Test fun rejectsServiceFailureAndWrongRemoteStreamId() {
        assertIoError("service_rejected") { connected(Packet(CLSE, 0, 1)).runService("shell:false", 1024) }
        assertIoError("adb_protocol_error") {
            connected(Packet(OKAY, 42, 1), Packet(WRTE, 43, 1, "wrong".toByteArray())).runService("shell:echo wrong", 1024)
        }
    }

    @Test fun truncatesOnlyExplicitConsoleOutputAndSkipsItsLatePackets() {
        val session = connected(Packet(OKAY, 42, 1), Packet(WRTE, 42, 1, "too much text".toByteArray()),
            Packet(WRTE, 42, 1, "late data".toByteArray()), Packet(CLSE, 42, 1),
            Packet(OKAY, 43, 2), Packet(WRTE, 43, 2, "next".toByteArray()), Packet(CLSE, 43, 2))
        val first = session.runService("shell:large-command", 4, truncate = true)
        assertTrue(first.truncated); assertEquals("too ", first.bytes.toString(Charsets.UTF_8))
        assertEquals("next", session.runService("shell:echo next", 1024).bytes.toString(Charsets.UTF_8))
        assertIoError("screen_too_large") {
            connected(Packet(OKAY, 42, 1), Packet(WRTE, 42, 1, ByteArray(1025))).runService("exec:screencap -p", 1024)
        }
    }

    @Test fun socketCloseInterruptsBlockedCommandWithoutWaitingForEofOrProtocolLock() {
        val server = ServerSocket(0)
        val executor = Executors.newSingleThreadExecutor()
        var accepted: Socket? = null
        val ready = CountDownLatch(1)
        val client = Socket("127.0.0.1", server.localPort)
        try {
            accepted = server.accept()
            accepted.getOutputStream().write(incoming(Packet(CNXN, VERSION, MAX_PAYLOAD), Packet(OKAY, 42, 1)))
            accepted.getOutputStream().flush()
            val operation = executor.submit<WirelessAdbProtocol.Result> {
                val protocol = WirelessAdbProtocol(client.getInputStream(), client.getOutputStream())
                protocol.finishConnect(); ready.countDown()
                protocol.runService("shell:pending-command", 65536)
            }
            assertTrue(ready.await(2, TimeUnit.SECONDS))
            try { operation.get(100, TimeUnit.MILLISECONDS); fail("Expected blocked command") } catch (_: TimeoutException) { }
            client.close()
            try { operation.get(2, TimeUnit.SECONDS); fail("Expected cancellation") }
            catch (error: ExecutionException) { assertTrue(error.cause is IOException) }
        } finally { client.close(); accepted?.close(); server.close(); executor.shutdownNow() }
    }
}
