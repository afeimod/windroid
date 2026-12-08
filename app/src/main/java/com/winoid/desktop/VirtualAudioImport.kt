package com.winoid.desktop

import java.io.File
import java.util.Base64
import java.util.UUID

/** Validates and stages a small audio file imported from the XP virtual filesystem. */
internal object VirtualAudioImport {
    const val MAX_BYTES = 16L * 1024L * 1024L

    data class Metadata(val displayName: String, val mime: String, val extension: String)

    private val mimeExtensions = mapOf(
        "audio/mpeg" to setOf("mp3", "mp2"),
        "audio/mp4" to setOf("m4a", "mp4"),
        "audio/aac" to setOf("aac"),
        "audio/flac" to setOf("flac"),
        "audio/wav" to setOf("wav"),
        "audio/x-wav" to setOf("wav"),
        "audio/wave" to setOf("wav"),
        "audio/vnd.wave" to setOf("wav"),
        "audio/ogg" to setOf("ogg", "oga", "opus"),
        "audio/opus" to setOf("opus"),
        "audio/x-ms-wma" to setOf("wma")
    )

    /** Cheap checks performed before scheduling decode/write work. */
    fun validateMetadata(name: String, rawMime: String, size: Long, base64Length: Int): Metadata {
        require(size in 1L..MAX_BYTES) { if (size > MAX_BYTES) "file_too_large" else "invalid_virtual_audio" }
        val encodedLength = ((size + 2L) / 3L) * 4L
        require(encodedLength <= Int.MAX_VALUE && base64Length.toLong() == encodedLength) { "invalid_virtual_audio" }
        val mime = rawMime.trim().lowercase().substringBefore(';')
        val allowed = mimeExtensions[mime] ?: throw IllegalArgumentException("unsupported_media_type")
        val leaf = name.trim().substringAfterLast('/').substringAfterLast('\\')
            .filterNot { it.isISOControl() || it in "<>:\"|?*" }
            .trim().take(180)
        require(leaf.isNotBlank()) { "invalid_virtual_audio" }
        val ext = leaf.substringAfterLast('.', "").lowercase()
        require(ext.isNotBlank() && ext in allowed) { "unsupported_media_type" }
        return Metadata(leaf, mime, ext)
    }

    /** Strict RFC 4648 Base64 decode; the caller verifies exact size after decoding. */
    fun decode(base64: String, expectedSize: Long): ByteArray {
        require(expectedSize in 1L..MAX_BYTES) { if (expectedSize > MAX_BYTES) "file_too_large" else "invalid_virtual_audio" }
        val expectedChars = ((expectedSize + 2L) / 3L) * 4L
        require(base64.length.toLong() == expectedChars && base64.length <= ((MAX_BYTES + 2) / 3 * 4).toInt()) {
            "invalid_virtual_audio"
        }
        require(base64.all { it in 'A'..'Z' || it in 'a'..'z' || it in '0'..'9' || it == '+' || it == '/' || it == '=' }) {
            "invalid_virtual_audio"
        }
        val bytes = try { Base64.getDecoder().decode(base64) }
        catch (_: IllegalArgumentException) { throw IllegalArgumentException("invalid_virtual_audio") }
        require(bytes.size.toLong() == expectedSize) { "invalid_virtual_audio" }
        return bytes
    }

    /** Writes to an app-private cache folder using a fresh, unguessable filename. */
    fun write(cacheDir: File, metadata: Metadata, bytes: ByteArray): File {
        require(bytes.isNotEmpty() && bytes.size.toLong() <= MAX_BYTES) { "invalid_virtual_audio" }
        val root = File(cacheDir, "music_virtual_imports")
        if (!root.isDirectory && !root.mkdirs()) throw IllegalStateException("virtual_import_failed")
        val temporary = File.createTempFile("virtual_", ".tmp", root)
        val target = File(root, "virtual_${UUID.randomUUID()}.${metadata.extension}")
        try {
            temporary.outputStream().use { out ->
                out.write(bytes)
                out.flush()
            }
            if (!temporary.renameTo(target)) throw IllegalStateException("virtual_import_failed")
            return target
        } catch (error: Exception) {
            temporary.delete()
            target.delete()
            throw error
        }
    }

    /** Keep a small rolling cache while retaining tracks referenced by live/recent/favorite state. */
    fun prune(cacheDir: File, preservedPaths: Set<String>, newestFilesToKeep: Int = 4) {
        val root = File(cacheDir, "music_virtual_imports")
        val files = root.listFiles()?.filter { it.isFile && it.name.startsWith("virtual_") }
            ?.sortedByDescending { it.lastModified() }.orEmpty()
        val newest = files.take(newestFilesToKeep.coerceAtLeast(0)).map { it.absolutePath }.toSet()
        files.forEach { file ->
            if (file.absolutePath !in preservedPaths && file.absolutePath !in newest) file.delete()
        }
    }
}
