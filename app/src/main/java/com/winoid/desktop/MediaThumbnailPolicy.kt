package com.winoid.desktop

import java.util.Locale

/** Android-free limits shared by the native thumbnail decoders and focused JVM tests. */
internal object MediaThumbnailPolicy {
    const val DEFAULT_MAX_EDGE = 160
    const val MAX_EDGE = 256
    // Base64 expands these 72 KiB to at most 96 KiB (before the small JSON envelope).
    const val MAX_JPEG_BYTES = 72 * 1024
    const val MAX_ARTWORK_BYTES = 4 * 1024 * 1024
    const val MAX_SOURCE_DIMENSION = 100_000
    const val MAX_SOURCE_PIXELS = 256_000_000L
    const val MAX_LEGACY_VIDEO_PIXELS = 1920L * 1080

    enum class Kind(val value: String) { IMAGE("image"), VIDEO("video"), AUDIO("audio"), DOCUMENT("document") }
    data class Type(val kind: Kind, val supported: Boolean)
    data class Size(val width: Int, val height: Int)

    private val imageMimes = setOf(
        "image/jpeg", "image/jpg", "image/png", "image/gif", "image/webp", "image/bmp",
        "image/x-ms-bmp", "image/heic", "image/heif", "image/avif", "image/x-icon", "image/vnd.microsoft.icon"
    )
    private val extensionMimes = mapOf(
        "jpg" to "image/jpeg", "jpeg" to "image/jpeg", "jpe" to "image/jpeg",
        "png" to "image/png", "gif" to "image/gif", "webp" to "image/webp", "bmp" to "image/bmp",
        "heic" to "image/heic", "heif" to "image/heif", "avif" to "image/avif", "ico" to "image/x-icon",
        "svg" to "image/svg+xml", "mp4" to "video/mp4", "m4v" to "video/mp4", "mov" to "video/quicktime",
        "webm" to "video/webm", "mkv" to "video/x-matroska", "3gp" to "video/3gpp", "avi" to "video/x-msvideo",
        "mp3" to "audio/mpeg", "m4a" to "audio/mp4", "aac" to "audio/aac", "flac" to "audio/flac",
        "ogg" to "audio/ogg", "opus" to "audio/ogg", "wav" to "audio/wav", "pdf" to "application/pdf"
    )

    fun type(name: String, mime: String): Type {
        var normalized = mime.substringBefore(';').trim().lowercase(Locale.ROOT)
        if (normalized.isEmpty() || normalized in setOf("application/octet-stream", "binary/octet-stream", "application/unknown")) {
            normalized = extensionMimes[name.substringAfterLast('.', "").lowercase(Locale.ROOT)].orEmpty()
        }
        return when {
            normalized.startsWith("image/") -> Type(Kind.IMAGE, normalized in imageMimes)
            normalized.startsWith("video/") -> Type(Kind.VIDEO, true)
            normalized.startsWith("audio/") -> Type(Kind.AUDIO, true)
            else -> Type(Kind.DOCUMENT, normalized == "application/pdf")
        }
    }

    fun maxEdge(raw: Any?): Int? {
        if (raw !is Number) return null
        val value = raw.toDouble()
        if (!value.isFinite() || value != raw.toInt().toDouble()) return null
        return raw.toInt().takeIf { it in 1..MAX_EDGE }
    }

    fun sourceBytesAllowed(kind: Kind, bytes: Long): Boolean {
        val maximum = when (kind) {
            Kind.IMAGE -> 64L * 1024 * 1024
            Kind.AUDIO -> 1024L * 1024 * 1024
            Kind.VIDEO -> 32L * 1024 * 1024 * 1024
            Kind.DOCUMENT -> 32L * 1024 * 1024
        }
        return bytes in 1..maximum
    }

    fun dimensionsAllowed(width: Int, height: Int): Boolean =
        width in 1..MAX_SOURCE_DIMENSION && height in 1..MAX_SOURCE_DIMENSION &&
            width.toLong() * height <= MAX_SOURCE_PIXELS

    /** A power-of-two sample leaves at most twice the requested edge before exact scaling. */
    fun sampleSize(width: Int, height: Int, maxEdge: Int): Int? {
        if (!dimensionsAllowed(width, height) || maxEdge !in 1..MAX_EDGE) return null
        val target = maxEdge * 2
        val longest = maxOf(width, height).toLong()
        var sample = 1
        while ((longest + sample - 1) / sample > target) sample *= 2
        return sample
    }

    fun fit(width: Int, height: Int, maxEdge: Int): Size? {
        if (!dimensionsAllowed(width, height) || maxEdge !in 1..MAX_EDGE) return null
        val longest = maxOf(width, height)
        if (longest <= maxEdge) return Size(width, height)
        return Size(
            (width.toLong() * maxEdge / longest).toInt().coerceAtLeast(1),
            (height.toLong() * maxEdge / longest).toInt().coerceAtLeast(1)
        )
    }

    /** API 26 has no scaled frame extraction; never request an unbounded full-size frame. */
    fun legacyVideoAllowed(width: Int, height: Int): Boolean =
        dimensionsAllowed(width, height) && maxOf(width, height) <= 4096 &&
            width.toLong() * height <= MAX_LEGACY_VIDEO_PIXELS

    fun decodedImageAllowed(width: Int, height: Int, maxEdge: Int): Boolean =
        maxEdge in 1..MAX_EDGE && width in 1..(maxEdge * 2 + 1) && height in 1..(maxEdge * 2 + 1)
}
