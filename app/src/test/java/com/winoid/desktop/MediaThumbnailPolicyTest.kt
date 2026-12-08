package com.winoid.desktop

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class MediaThumbnailPolicyTest {
    private val policy = MediaThumbnailPolicy

    @Test fun maxEdgeAcceptsOnlyBoundedIntegralNumbers() {
        assertEquals(160, policy.maxEdge(160))
        assertEquals(256, policy.maxEdge(256.0))
        assertEquals(1, policy.maxEdge(1L))
        for (invalid in listOf(null, "160", true, 0, -1, 257, 1.5, Double.NaN, Double.POSITIVE_INFINITY, Long.MAX_VALUE)) {
            assertNull("invalid maxEdge: $invalid", policy.maxEdge(invalid))
        }
    }

    @Test fun recognizesNormalizedMimeAndSafeNativeExtensionFallbacks() {
        assertEquals(MediaThumbnailPolicy.Type(MediaThumbnailPolicy.Kind.IMAGE, true), policy.type("photo", " IMAGE/JPEG; charset=binary "))
        assertEquals(MediaThumbnailPolicy.Type(MediaThumbnailPolicy.Kind.IMAGE, true), policy.type("photo.HEIC", "application/octet-stream"))
        assertEquals(MediaThumbnailPolicy.Type(MediaThumbnailPolicy.Kind.VIDEO, true), policy.type("movie.MP4", ""))
        assertEquals(MediaThumbnailPolicy.Type(MediaThumbnailPolicy.Kind.AUDIO, true), policy.type("song.OPUS", "binary/octet-stream"))
        assertEquals(MediaThumbnailPolicy.Type(MediaThumbnailPolicy.Kind.DOCUMENT, true), policy.type("book.PDF", "application/unknown"))
        assertEquals(MediaThumbnailPolicy.Type(MediaThumbnailPolicy.Kind.VIDEO, true), policy.type("movie", "video/x-matroska"))
    }

    @Test fun leavesSvgUnknownAndNonPdfDocumentsUnavailable() {
        assertEquals(MediaThumbnailPolicy.Type(MediaThumbnailPolicy.Kind.IMAGE, false), policy.type("vector.svg", "image/svg+xml"))
        assertEquals(MediaThumbnailPolicy.Type(MediaThumbnailPolicy.Kind.IMAGE, false), policy.type("vector.SVG", "application/octet-stream"))
        assertEquals(MediaThumbnailPolicy.Type(MediaThumbnailPolicy.Kind.DOCUMENT, false), policy.type("report.docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"))
        assertFalse(policy.type("payload.jpg", "application/x-executable").supported)
        assertFalse(policy.type("unknown", "application/octet-stream").supported)
    }

    @Test fun fitPreservesAspectRatioWithoutUpscaling() {
        assertEquals(MediaThumbnailPolicy.Size(160, 120), policy.fit(4000, 3000, 160))
        assertEquals(MediaThumbnailPolicy.Size(120, 160), policy.fit(3000, 4000, 160))
        assertEquals(MediaThumbnailPolicy.Size(25, 10), policy.fit(25, 10, 160))
        assertEquals(MediaThumbnailPolicy.Size(256, 1), policy.fit(100_000, 1, 256))
        assertEquals(MediaThumbnailPolicy.Size(1, 160), policy.fit(1, 100_000, 160))
        assertEquals(MediaThumbnailPolicy.Size(1, 1), policy.fit(4000, 3000, 1))
    }

    @Test fun samplesLargeImagesBeforeDecode() {
        assertEquals(16, policy.sampleSize(4000, 3000, 160))
        assertEquals(16, policy.sampleSize(3000, 4000, 160))
        assertEquals(1, policy.sampleSize(320, 200, 160))
        assertEquals(2, policy.sampleSize(321, 200, 160))
        assertEquals(512, policy.sampleSize(100_000, 1, 160))
        for (width in listOf(1, 159, 160, 161, 319, 320, 321, 4096, 100_000)) {
            for (height in listOf(1, 200, 3000)) {
                val sample = policy.sampleSize(width, height, 160) ?: continue
                assertEquals(0, sample and (sample - 1))
                assertTrue((maxOf(width, height).toLong() + sample - 1) / sample <= 320)
            }
        }
    }

    @Test fun rejectsInvalidAndEnormousDimensionsWithoutOverflow() {
        for ((width, height) in listOf(0 to 1, 1 to -1, 100_001 to 1, 20_000 to 20_000, Int.MAX_VALUE to Int.MAX_VALUE)) {
            assertFalse(policy.dimensionsAllowed(width, height))
            assertNull(policy.fit(width, height, 160))
            assertNull(policy.sampleSize(width, height, 160))
        }
        assertNull(policy.fit(10, 10, 257))
        assertNull(policy.sampleSize(10, 10, 0))
        assertTrue(policy.dimensionsAllowed(16_000, 16_000))
        assertTrue(policy.decodedImageAllowed(321, 200, 160))
        assertFalse(policy.decodedImageAllowed(4000, 3000, 160))
        assertFalse(policy.decodedImageAllowed(0, 10, 160))
    }

    @Test fun api26FramesRequireKnownSmallDimensions() {
        assertTrue(policy.legacyVideoAllowed(1920, 1080))
        assertTrue(policy.legacyVideoAllowed(1080, 1920))
        assertFalse(policy.legacyVideoAllowed(3840, 2160))
        assertFalse(policy.legacyVideoAllowed(4097, 1))
        assertFalse(policy.legacyVideoAllowed(0, 0))
        assertFalse(policy.legacyVideoAllowed(Int.MAX_VALUE, Int.MAX_VALUE))
    }

    @Test fun boundsSourceAndBase64PayloadSizes() {
        for (kind in MediaThumbnailPolicy.Kind.values()) {
            assertFalse(policy.sourceBytesAllowed(kind, 0))
            assertFalse(policy.sourceBytesAllowed(kind, -1))
            assertTrue(policy.sourceBytesAllowed(kind, 1024))
            assertFalse(policy.sourceBytesAllowed(kind, Long.MAX_VALUE))
        }
        assertTrue(policy.sourceBytesAllowed(MediaThumbnailPolicy.Kind.IMAGE, 64L * 1024 * 1024))
        assertFalse(policy.sourceBytesAllowed(MediaThumbnailPolicy.Kind.IMAGE, 64L * 1024 * 1024 + 1))
        assertFalse(policy.sourceBytesAllowed(MediaThumbnailPolicy.Kind.DOCUMENT, 32L * 1024 * 1024 + 1))
        assertTrue(policy.sourceBytesAllowed(MediaThumbnailPolicy.Kind.AUDIO, 1024L * 1024 * 1024))
        assertFalse(policy.sourceBytesAllowed(MediaThumbnailPolicy.Kind.AUDIO, 1024L * 1024 * 1024 + 1))
        assertTrue(policy.sourceBytesAllowed(MediaThumbnailPolicy.Kind.VIDEO, 32L * 1024 * 1024 * 1024))
        assertFalse(policy.sourceBytesAllowed(MediaThumbnailPolicy.Kind.VIDEO, 32L * 1024 * 1024 * 1024 + 1))
        assertEquals(96 * 1024, ((MediaThumbnailPolicy.MAX_JPEG_BYTES + 2) / 3) * 4)
    }
}
