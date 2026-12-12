package com.winoid.desktop

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class WirelessDebugScreenPolicyTest {
    @Test fun recognizesPngSignatureAndRejectsInvalidBytes() {
        val png = byteArrayOf(0x89.toByte(), 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)
        assertTrue(WirelessDebugScreenPolicy.isPng(png))
        assertFalse(WirelessDebugScreenPolicy.isPng(png.copyOf(7)))
        assertFalse(WirelessDebugScreenPolicy.isPng(byteArrayOf(0, 0, 0, 0, 0, 0, 0, 0)))
    }

    @Test fun validatesDottedAndroidPackageNames() {
        assertTrue(WirelessDebugScreenPolicy.isPackageName("com.example.app"))
        assertTrue(WirelessDebugScreenPolicy.isPackageName("_vendor.App_2"))
        assertFalse(WirelessDebugScreenPolicy.isPackageName("com..example"))
        assertFalse(WirelessDebugScreenPolicy.isPackageName(".com.example"))
        assertFalse(WirelessDebugScreenPolicy.isPackageName("com.example."))
        assertFalse(WirelessDebugScreenPolicy.isPackageName("com.example app"))
        assertFalse(WirelessDebugScreenPolicy.isPackageName(""))
    }
}
