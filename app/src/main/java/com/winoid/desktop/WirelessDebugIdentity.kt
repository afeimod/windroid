package com.winoid.desktop

import java.math.BigInteger
import java.security.KeyFactory
import java.security.KeyPairGenerator
import java.security.PrivateKey
import java.security.Signature
import java.security.cert.CertificateFactory
import java.security.cert.X509Certificate
import java.security.spec.PKCS8EncodedKeySpec
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone

/** App-private software RSA identity: the ADB library needs the RSA public key and a TLS certificate. */
internal class WirelessDebugIdentity(directory: File, createIfMissing: Boolean = true) {
    val privateKey: PrivateKey
    val certificate: X509Certificate
    val fingerprint: String
    init {
        // Activity recreation can overlap two bridges. Serialize the first write so a second
        // constructor cannot replace the identity that an in-flight pairing just registered.
        synchronized(identityLock) {
            val file = identityFile(directory)
            // A single atomic PKCS12 file prevents a crash from leaving a mismatched pair.
            val store = java.security.KeyStore.getInstance("PKCS12")
            val password = CharArray(0)
            if (file.exists()) {
                file.inputStream().use { store.load(it, password) }
            } else {
                check(createIfMissing) { "pairing_identity_missing" }
                store.load(null, password)
                val pair = KeyPairGenerator.getInstance("RSA").apply { initialize(2048) }.generateKeyPair()
                val cert = selfSigned(pair.private, pair.public.encoded)
                store.setKeyEntry("winoid", pair.private, password, arrayOf(cert))
                check(directory.isDirectory || directory.mkdirs()) { "Identity directory unavailable" }
                val temporary = File(directory, "wireless-adb-identity.tmp")
                try {
                    java.io.FileOutputStream(temporary).use { store.store(it, password); it.fd.sync() }
                    check(temporary.renameTo(file)) { "Identity write failed" }
                } finally { temporary.delete() }
            }
            privateKey = store.getKey("winoid", password) as PrivateKey
            certificate = store.getCertificate("winoid") as X509Certificate
            fingerprint = java.security.MessageDigest.getInstance("SHA-256")
                .digest(certificate.publicKey.encoded).joinToString("") { "%02x".format(it.toInt() and 0xff) }
        }
    }

    companion object {
        private val identityLock = Any()
        private fun identityFile(directory: File) = File(directory, "wireless-adb-identity.p12")
        fun exists(directory: File): Boolean = identityFile(directory).isFile
        /** Minimal DER certificate construction using public JCA APIs; no hidden Android APIs. */
        internal fun selfSigned(key: PrivateKey, publicKey: ByteArray): X509Certificate {
            fun der(tag: Int, content: ByteArray): ByteArray {
                val n = content.size
                val length = if (n < 128) byteArrayOf(n.toByte()) else {
                    val bytes = BigInteger.valueOf(n.toLong()).toByteArray().dropWhile { it == 0.toByte() }.toByteArray()
                    byteArrayOf((0x80 or bytes.size).toByte()) + bytes
                }
                return byteArrayOf(tag.toByte()) + length + content
            }
            fun seq(vararg parts: ByteArray) = der(0x30, parts.fold(ByteArray(0)) { a, b -> a + b })
            val algorithm = seq(der(6, byteArrayOf(0x2a,0x86.toByte(),0x48,0x86.toByte(),0xf7.toByte(),0x0d,1,1,11)), der(5, ByteArray(0)))
            val name = seq(der(0x31, seq(der(6, byteArrayOf(0x55,4,3)), der(12, "winoid wireless debugging".toByteArray()))))
            val format = SimpleDateFormat("yyyyMMddHHmmss'Z'", Locale.US).apply { timeZone = TimeZone.getTimeZone("UTC") }
            val now = System.currentTimeMillis()
            val validity = seq(der(0x18, format.format(Date(now - 86400000)).toByteArray()), der(0x18, format.format(Date(now + 10L * 365 * 86400000)).toByteArray()))
            val serial = BigInteger(128, java.security.SecureRandom()).add(BigInteger.ONE)
            val tbs = seq(der(0xa0, der(2, byteArrayOf(2))), der(2, serial.toByteArray()), algorithm, name, validity, name, publicKey)
            val signature = Signature.getInstance("SHA256withRSA").apply { initSign(key); update(tbs) }.sign()
            val encoded = seq(tbs, algorithm, der(3, byteArrayOf(0) + signature))
            return CertificateFactory.getInstance("X.509").generateCertificate(encoded.inputStream()) as X509Certificate
        }
    }
}
