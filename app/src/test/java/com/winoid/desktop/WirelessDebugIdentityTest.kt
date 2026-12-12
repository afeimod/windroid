package com.winoid.desktop

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

class WirelessDebugIdentityTest {
    @Test fun reconnectDoesNotSilentlyCreateReplacementIdentityWhenMissing() {
        val directory = java.nio.file.Files.createTempDirectory("wireless-adb-missing-identity-").toFile()
        try {
            val error = runCatching { WirelessDebugIdentity(directory, createIfMissing = false) }.exceptionOrNull()
            assertEquals("pairing_identity_missing", error?.message)
            assertFalse(File(directory, "wireless-adb-identity.p12").exists())
        } finally {
            directory.deleteRecursively()
        }
    }

    @Test fun identityKeyAndCertificateSurviveBridgeRecreation() {
        val directory = java.nio.file.Files.createTempDirectory("wireless-adb-identity-").toFile()
        try {
            val first = WirelessDebugIdentity(directory)
            val keyBytes = first.privateKey.encoded
            val certificateBytes = first.certificate.encoded
            assertTrue(File(directory, "wireless-adb-identity.p12").isFile)

            val restored = WirelessDebugIdentity(directory)
            assertArrayEquals(keyBytes, restored.privateKey.encoded)
            assertArrayEquals(certificateBytes, restored.certificate.encoded)
        } finally {
            directory.deleteRecursively()
        }
    }
}
