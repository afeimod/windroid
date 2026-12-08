package com.winoid.desktop

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Matrix
import android.graphics.pdf.PdfRenderer
import android.media.ExifInterface
import android.media.MediaMetadataRetriever
import android.os.Build
import android.util.Base64
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.FilterInputStream
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream

/** Best-effort native previews. Runs only on DesktopMediaBridge's serial media worker. */
internal object MediaThumbnailRenderer {
    fun render(context: Context, source: DesktopMediaSource, maxEdge: Int, active: () -> Boolean): JSONObject {
        val type = MediaThumbnailPolicy.type(source.name, source.mime)
        fun unavailable() = JSONObject().put("available", false).put("kind", type.kind.value)
        var bitmap: Bitmap? = null
        try {
            checkActive(active)
            if (!type.supported || !MediaThumbnailPolicy.sourceBytesAllowed(type.kind, source.size)) return unavailable()
            bitmap = when (type.kind) {
                MediaThumbnailPolicy.Kind.IMAGE -> image(source, maxEdge, active)
                MediaThumbnailPolicy.Kind.VIDEO -> video(context, source, maxEdge, active)
                MediaThumbnailPolicy.Kind.AUDIO -> audio(context, source, maxEdge, active)
                MediaThumbnailPolicy.Kind.DOCUMENT -> document(context, source, maxEdge, active)
            } ?: return unavailable()
            checkActive(active)
            bitmap = replaceOwned(bitmap) { original ->
                val size = MediaThumbnailPolicy.fit(original.width, original.height, maxEdge)
                    ?: throw IOException("invalid_thumbnail_dimensions")
                if (size.width == original.width && size.height == original.height) original
                else Bitmap.createScaledBitmap(original, size.width, size.height, true)
            }
            // JPEG has no alpha; composite transparent image/artwork pixels onto a neutral white base.
            if (bitmap.hasAlpha()) bitmap = replaceOwned(bitmap) { original ->
                val flattened = Bitmap.createBitmap(original.width, original.height, Bitmap.Config.ARGB_8888)
                try {
                    Canvas(flattened).apply { drawColor(Color.WHITE); drawBitmap(original, 0f, 0f, null) }
                    flattened.setHasAlpha(false)
                    flattened
                } catch (failure: Throwable) { flattened.recycle(); throw failure }
            }
            val jpeg = jpeg(bitmap, active) ?: return unavailable()
            checkActive(active)
            return JSONObject().put("available", true).put("mime", "image/jpeg")
                .put("encoding", "base64").put("base64", Base64.encodeToString(jpeg, Base64.NO_WRAP))
                .put("width", bitmap.width).put("height", bitmap.height).put("kind", type.kind.value)
        } catch (failure: SecurityException) {
            throw failure
        } catch (failure: MediaFailure) {
            throw failure
        } catch (_: OutOfMemoryError) {
            return unavailable()
        } catch (_: Exception) {
            // Corrupt/unsupported codecs, missing artwork and non-seekable providers are ordinary misses.
            return unavailable()
        } finally {
            bitmap?.let { if (!it.isRecycled) it.recycle() }
        }
    }

    private fun image(source: DesktopMediaSource, maxEdge: Int, active: () -> Boolean): Bitmap? {
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        open(source, active).use { BitmapFactory.decodeStream(it, null, bounds) }
        val sample = MediaThumbnailPolicy.sampleSize(bounds.outWidth, bounds.outHeight, maxEdge) ?: return null
        checkActive(active)
        val orientation = try {
            open(source, active).use { ExifInterface(it).getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL) }
        } catch (failure: SecurityException) {
            throw failure
        } catch (failure: MediaFailure) {
            throw failure
        } catch (_: IOException) {
            ExifInterface.ORIENTATION_NORMAL
        } catch (_: IllegalArgumentException) {
            ExifInterface.ORIENTATION_NORMAL
        }
        val options = BitmapFactory.Options().apply {
            inSampleSize = sample
            inPreferredConfig = Bitmap.Config.ARGB_8888
            inScaled = false
        }
        val decoded = open(source, active).use { BitmapFactory.decodeStream(it, null, options) } ?: return null
        if (!MediaThumbnailPolicy.decodedImageAllowed(decoded.width, decoded.height, maxEdge)) {
            decoded.recycle()
            return null
        }
        return replaceOwned(decoded) { original ->
            val matrix = Matrix()
            when (orientation) {
                ExifInterface.ORIENTATION_FLIP_HORIZONTAL -> matrix.setScale(-1f, 1f)
                ExifInterface.ORIENTATION_ROTATE_180 -> matrix.setRotate(180f)
                ExifInterface.ORIENTATION_FLIP_VERTICAL -> matrix.setScale(1f, -1f)
                ExifInterface.ORIENTATION_TRANSPOSE -> { matrix.setRotate(90f); matrix.postScale(-1f, 1f) }
                ExifInterface.ORIENTATION_ROTATE_90 -> matrix.setRotate(90f)
                ExifInterface.ORIENTATION_TRANSVERSE -> { matrix.setRotate(-90f); matrix.postScale(-1f, 1f) }
                ExifInterface.ORIENTATION_ROTATE_270 -> matrix.setRotate(-90f)
                else -> return@replaceOwned original
            }
            Bitmap.createBitmap(original, 0, 0, original.width, original.height, matrix, true)
        }
    }

    private fun video(context: Context, source: DesktopMediaSource, maxEdge: Int, active: () -> Boolean): Bitmap? {
        val uri = source.nativeUri ?: return null
        val retriever = MediaMetadataRetriever()
        try {
            checkActive(active)
            retriever.setDataSource(context, uri)
            val width = retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_WIDTH)?.toIntOrNull() ?: return null
            val height = retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_HEIGHT)?.toIntOrNull() ?: return null
            // Metadata is inspected before any frame allocation, including on API 26.
            if (!MediaThumbnailPolicy.dimensionsAllowed(width, height)) return null
            checkActive(active)
            val frame = if (Build.VERSION.SDK_INT >= 27) {
                retriever.getScaledFrameAtTime(-1L, MediaMetadataRetriever.OPTION_CLOSEST_SYNC, maxEdge, maxEdge)
            } else {
                if (!MediaThumbnailPolicy.legacyVideoAllowed(width, height)) return null
                retriever.getFrameAtTime(-1L, MediaMetadataRetriever.OPTION_CLOSEST_SYNC)
            } ?: return null
            val allowed = if (Build.VERSION.SDK_INT >= 27) {
                MediaThumbnailPolicy.decodedImageAllowed(frame.width, frame.height, maxEdge)
            } else MediaThumbnailPolicy.legacyVideoAllowed(frame.width, frame.height)
            if (!allowed) { frame.recycle(); return null }
            return frame
        } finally {
            // release is available on the minimum API; close was added later.
            try { retriever.release() } catch (_: Exception) { }
        }
    }

    private fun audio(context: Context, source: DesktopMediaSource, maxEdge: Int, active: () -> Boolean): Bitmap? {
        val uri = source.nativeUri ?: return null
        val retriever = MediaMetadataRetriever()
        val artwork: ByteArray
        try {
            checkActive(active)
            retriever.setDataSource(context, uri)
            artwork = retriever.embeddedPicture ?: return null
        } finally {
            try { retriever.release() } catch (_: Exception) { }
        }
        // The platform supplies artwork as byte[]; source size is capped before this allocation.
        if (artwork.isEmpty() || artwork.size > MediaThumbnailPolicy.MAX_ARTWORK_BYTES) return null
        checkActive(active)
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeByteArray(artwork, 0, artwork.size, bounds)
        val sample = MediaThumbnailPolicy.sampleSize(bounds.outWidth, bounds.outHeight, maxEdge) ?: return null
        val options = BitmapFactory.Options().apply {
            inSampleSize = sample
            inPreferredConfig = Bitmap.Config.ARGB_8888
            inScaled = false
        }
        val decoded = BitmapFactory.decodeByteArray(artwork, 0, artwork.size, options) ?: return null
        if (!MediaThumbnailPolicy.decodedImageAllowed(decoded.width, decoded.height, maxEdge)) {
            decoded.recycle()
            return null
        }
        return decoded
    }

    private fun document(context: Context, source: DesktopMediaSource, maxEdge: Int, active: () -> Boolean): Bitmap? {
        val uri = source.nativeUri ?: return null
        checkActive(active)
        // PdfRenderer requires a seekable descriptor; streaming/cloud providers may be unavailable.
        val descriptor = context.contentResolver.openFileDescriptor(uri, "r") ?: return null
        descriptor.use { fd ->
            // A password-protected PDF is an ordinary unavailable preview; descriptor access
            // above still propagates real storage permission failures through the normal bridge.
            val opened = try { PdfRenderer(fd) } catch (_: SecurityException) { return null }
            opened.use { renderer ->
                if (renderer.pageCount <= 0) return null
                renderer.openPage(0).use { page ->
                    val size = MediaThumbnailPolicy.fit(page.width, page.height, maxEdge) ?: return null
                    checkActive(active)
                    val bitmap = Bitmap.createBitmap(size.width, size.height, Bitmap.Config.ARGB_8888)
                    try {
                        bitmap.eraseColor(Color.WHITE)
                        page.render(bitmap, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
                        bitmap.setHasAlpha(false)
                        return bitmap
                    } catch (failure: Throwable) { bitmap.recycle(); throw failure }
                }
            }
        }
    }

    private fun jpeg(bitmap: Bitmap, active: () -> Boolean): ByteArray? {
        for (quality in intArrayOf(82, 64, 45)) {
            checkActive(active)
            val output = BoundedOutput(MediaThumbnailPolicy.MAX_JPEG_BYTES)
            try {
                if (bitmap.compress(Bitmap.CompressFormat.JPEG, quality, output)) return output.bytes().takeIf { it.isNotEmpty() }
            } catch (_: OutputLimit) { /* Retry at a lower quality within the same hard byte bound. */ }
        }
        return null
    }

    /** Ownership transfers even when a transform fails, so OOM paths cannot strand a decoded bitmap. */
    private fun replaceOwned(bitmap: Bitmap, transform: (Bitmap) -> Bitmap): Bitmap {
        try {
            val replacement = transform(bitmap)
            if (replacement !== bitmap) bitmap.recycle()
            return replacement
        } catch (failure: Throwable) {
            if (!bitmap.isRecycled) bitmap.recycle()
            throw failure
        }
    }

    private fun checkActive(active: () -> Boolean) {
        if (!active() || Thread.currentThread().isInterrupted) throw MediaFailure("cancelled")
    }

    private fun open(source: DesktopMediaSource, active: () -> Boolean): InputStream {
        checkActive(active)
        return object : FilterInputStream(source.openRange(0, source.size)) {
            override fun read(): Int { checkActive(active); return `in`.read() }
            override fun read(buffer: ByteArray, offset: Int, length: Int): Int {
                checkActive(active)
                return `in`.read(buffer, offset, length)
            }
            override fun skip(count: Long): Long { checkActive(active); return `in`.skip(count) }
        }
    }

    private class OutputLimit : IOException("thumbnail_output_limit")
    private class BoundedOutput(private val maximum: Int) : OutputStream() {
        private val output = ByteArrayOutputStream(4096)
        override fun write(value: Int) {
            if (output.size() >= maximum) throw OutputLimit()
            output.write(value)
        }
        override fun write(buffer: ByteArray, offset: Int, length: Int) {
            if (length > maximum - output.size()) throw OutputLimit()
            output.write(buffer, offset, length)
        }
        fun bytes(): ByteArray = output.toByteArray()
    }
}
