package com.winoid.desktop

internal object WirelessDebugScreenPolicy {
    private val packagePattern = Regex("[A-Za-z_][A-Za-z0-9_]*(\\.[A-Za-z_][A-Za-z0-9_]*)*")
    fun isPackageName(value: String): Boolean = value.length <= 255 && packagePattern.matches(value)
    fun isPng(bytes: ByteArray): Boolean = bytes.size >= 8 && bytes[0] == 0x89.toByte() &&
        bytes[1] == 0x50.toByte() && bytes[2] == 0x4e.toByte() && bytes[3] == 0x47.toByte() &&
        bytes[4] == 0x0d.toByte() && bytes[5] == 0x0a.toByte() && bytes[6] == 0x1a.toByte() && bytes[7] == 0x0a.toByte()
}
