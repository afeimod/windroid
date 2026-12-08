package com.winoid.desktop

import android.app.Activity
import android.content.Context
import android.graphics.BitmapFactory
import android.net.Uri
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.WebViewFeature
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileInputStream
import java.io.FilterInputStream
import java.io.IOException
import java.io.InputStream
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.RejectedExecutionException
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicLong

internal class MediaFailure(val code: String) : IOException(code)

/** Internal media access resolved exclusively from StorageBridge opaque IDs. */
internal class DesktopMediaSource(
    val name: String,
    val mime: String,
    val size: Long,
    val nativeUri: Uri?,
    private val openRangeFn: (Long, Long) -> InputStream
) {
    fun openRange(offset: Long, length: Long): InputStream {
        require(offset >= 0 && length >= 0 && offset <= size && length <= size - offset) { "invalid_range" }
        return openRangeFn(offset, length)
    }
}

/** A bounded byte range over a previously resolved storage entry. */
internal data class MediaByteRange(val start: Long, val endInclusive: Long) {
    val length: Long get() = endInclusive - start + 1

    companion object {
        fun parse(header: String?, size: Long): MediaByteRange? {
            if (header == null || size <= 0) return null
            val value = header.trim()
            if (!value.startsWith("bytes=", ignoreCase = true) || value.indexOf(',') >= 0) return null
            val spec = value.substringAfter('=', "")
            val match = RANGE_SPEC.matchEntire(spec) ?: return null
            val first = match.groupValues[1]
            val last = match.groupValues[2]
            if (first.isEmpty() && last.isEmpty()) return null
            return try {
                if (first.isEmpty()) {
                    val suffixLength = last.toLong()
                    if (suffixLength <= 0) null else MediaByteRange((size - suffixLength).coerceAtLeast(0), size - 1)
                } else {
                    val start = first.toLong()
                    if (start >= size) return null
                    val requestedEnd = last.takeIf { it.isNotEmpty() }?.toLong() ?: (size - 1)
                    if (requestedEnd < start) null else MediaByteRange(start, requestedEnd.coerceAtMost(size - 1))
                }
            } catch (_: NumberFormatException) { null }
        }

        private val RANGE_SPEC = Regex("([0-9]*)-([0-9]*)")
    }
}

/**
 * Serves short-lived media leases from trusted local WebView requests. Storage IDs and native
 * content Uris are never returned to JavaScript. Background copies are app-private and durable.
 */
internal class DesktopMediaBridge(
    private val activity: Activity,
    private val storage: StorageBridge
) {
    private data class Lease(
        val source: DesktopMediaSource,
        val expiresAt: Long,
        val generation: Long,
        val activeStreams: MutableSet<InputStream> = LinkedHashSet()
    )
    private data class Background(val mime: String, val size: Long)

    private val worker: ExecutorService = Executors.newSingleThreadExecutor { task ->
        Thread(task, "winoid-desktop-media").apply { isDaemon = true }
    }
    private val cleanup: ExecutorService = Executors.newCachedThreadPool { task ->
        Thread(task, "winoid-media-cleanup").apply { isDaemon = true }
    }
    private val lifecycleLock = Any()
    private val epoch = AtomicLong(0)
    private val leases = ConcurrentHashMap<String, Lease>()
    private val backgrounds = activity.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    private val backgroundRoot = File(activity.filesDir, BACKGROUND_DIR)
    private val origin = "https://$ASSET_HOST"
    @Volatile private var destroyed = false

    fun handle(type: String, message: JSONObject, requestId: String, reply: JavaScriptReplyProxy): Boolean {
        if (type != "desktopMedia") return false
        val generation = epoch.get()
        when (message.optString("action")) {
            "open" -> resolve(message, requestId, reply, generation) { resolved ->
                val source = normalizeSource(resolved)
                requireOpenable(source)
                val token = newLease(source, generation)
                JSONObject().put("assetToken", token).put("name", source.name)
                    .put("mime", source.mime).put("size", source.size)
                    .put("url", "$origin/__media/$token")
            }
            "thumbnail" -> resolve(message, requestId, reply, generation) { source ->
                val maxEdge = if (message.has("maxEdge")) {
                    MediaThumbnailPolicy.maxEdge(message.opt("maxEdge")) ?: throw MediaFailure("invalid_request")
                } else MediaThumbnailPolicy.DEFAULT_MAX_EDGE
                MediaThumbnailRenderer.render(activity, normalizeSource(source), maxEdge) { isCurrent(generation) }
            }
            "readText" -> resolve(message, requestId, reply, generation) { source ->
                val maximum = integer(message, "maxBytes", DEFAULT_TEXT_BYTES, 1, MAX_TEXT_BYTES)
                requireText(source)
                if (source.size > maximum) throw MediaFailure("file_too_large")
                val bytes = source.openRange(0, source.size).use { readExactly(it, source.size, maximum, generation) }
                JSONObject().put("name", source.name).put("mime", source.mime)
                    .put("encoding", "base64").put("base64", android.util.Base64.encodeToString(bytes, android.util.Base64.NO_WRAP))
                    .put("bytes", bytes.size)
            }
            "importBackground" -> resolve(message, requestId, reply, generation) { source -> importBackground(source, generation) }
            "openBackground" -> submit(requestId, reply, generation) {
                val id = validAssetId(message.optString("assetId"))
                val meta = background(id) ?: throw MediaFailure("invalid_id")
                val file = backgroundFile(id)
                if (!file.isFile) throw MediaFailure("not_found")
                backgroundData(id, meta)
            }
            "removeBackground" -> submit(requestId, reply, generation) {
                val id = validAssetId(message.optString("assetId"))
                val key = BG_PREFIX + id
                val raw = backgrounds.getString(key, null) ?: throw MediaFailure("invalid_id")
                if (background(id) == null) throw MediaFailure("invalid_id")
                val file = backgroundFile(id)
                if (!backgrounds.edit().remove(key).commit()) throw MediaFailure("remove_failed")
                if (!file.delete() && file.exists()) {
                    backgrounds.edit().putString(key, raw).commit()
                    throw MediaFailure("remove_failed")
                }
                JSONObject().put("assetId", id).put("removed", true)
            }
            "release" -> submit(requestId, reply, generation) {
                val token = validAssetId(message.optString("assetToken"))
                val lease = leases.remove(token)
                lease?.let { closeLease(it) }
                JSONObject().put("assetToken", token).put("released", lease != null)
            }
            else -> send(reply, requestId, error = "unsupported_action", generation = generation)
        }
        return true
    }

    /** Native-only URI handoff for MusicController. URI never enters the JS message. */
    fun resolveAudio(
        session: String,
        id: String,
        callback: (uri: Uri?, name: String?, mime: String?, error: String?) -> Unit
    ) {
        val generation = epoch.get()
        storage.resolveMedia(session, id) { result ->
            if (!isCurrent(generation)) {
                callback(null, null, null, "stale_session")
                return@resolveMedia
            }
            val source = result.getOrNull()
            val error = result.exceptionOrNull()?.let(::errorCode)
            if (source == null) callback(null, null, null, error ?: "storage_unavailable")
            else {
                val mime = audioMime(source)
                if (mime == null) callback(null, null, null, "unsupported_type")
                else if (source.nativeUri == null) callback(null, null, null, "uri_unavailable")
                else callback(source.nativeUri, source.name, mime, null)
            }
        }
    }

    /** Native-only video handoff. Large videos and provider URIs never cross the JS bridge. */
    fun resolveVideo(session: String, id: String, callback: (Uri?, String?, String?, String?) -> Unit) {
        val generation = epoch.get()
        storage.resolveMedia(session, id, allowUnknownSize = true) { result ->
            if (!isCurrent(generation)) { callback(null, null, null, "stale_session"); return@resolveMedia }
            val source = result.getOrNull()
            if (source == null) { callback(null, null, null, result.exceptionOrNull()?.let(::errorCode) ?: "storage_unavailable"); return@resolveMedia }
            val mime = when (source.name.substringAfterLast('.', "").lowercase(java.util.Locale.ROOT)) {
                "mp4", "m4v" -> "video/mp4"
                "mkv" -> "video/x-matroska"
                "webm" -> "video/webm"
                "3gp", "3gpp" -> "video/3gpp"
                "mov" -> "video/quicktime"
                "avi" -> "video/x-msvideo"
                "ts", "m2ts", "mts", "m2t" -> "video/mp2t"
                "mpg", "mpeg", "mpe", "m1v", "m2v", "vob", "vro", "mod" -> "video/mpeg"
                "flv", "f4v" -> "video/x-flv"
                "wmv", "asf" -> "video/x-ms-asf"
                "ogv", "ogm" -> "video/ogg"
                "rm", "rmvb" -> "video/vnd.rn-realvideo"
                "divx" -> "video/x-msvideo"
                "3g2" -> "video/3gpp2"
                "h264", "264" -> "video/h264"
                "h265", "265", "hevc" -> "video/hevc"
                else -> source.mime
            }
            when {
                !mime.startsWith("video/") -> callback(null, null, null, "unsupported_type")
                source.size == 0L -> callback(null, null, null, "empty_source")
                source.nativeUri?.scheme !in setOf("content", "file") -> callback(null, null, null, "uri_unavailable")
                else -> callback(source.nativeUri, source.name, mime, null)
            }
        }
    }

    private fun audioMime(source: DesktopMediaSource): String? {
        val extensionMime = when (source.name.substringAfterLast('.', "").lowercase(java.util.Locale.ROOT)) {
            "mp3" -> "audio/mpeg"
            "flac" -> "audio/flac"
            "m4a" -> "audio/mp4"
            "opus" -> "audio/ogg"
            else -> null
        }
        return if (source.mime.startsWith("audio/")) source.mime else extensionMime
    }

    /** Call before asset-loader/local-asset checks. Only same-origin endpoint paths are handled. */
    fun intercept(request: WebResourceRequest): WebResourceResponse? {
        val url = request.url ?: return null
        if (!url.host.equals(ASSET_HOST, true)) return null
        val path = url.encodedPath ?: return null
        if (!path.startsWith("/__media/")) return null
        if (!url.scheme.equals("https", true) || url.encodedUserInfo != null || url.port != -1 ||
            url.encodedQuery != null || url.encodedFragment != null) return emptyResponse(404, "Not Found")
        if (request.isForMainFrame) return emptyResponse(404, "Not Found")
        if (request.method !in setOf("GET", "HEAD")) return emptyResponse(405, "Method Not Allowed")
        val parts = path.removePrefix("/__media/").split('/')
        return when {
            parts.size == 1 -> serveLease(parts[0], request)
            parts.size == 2 && parts[0] == "background" -> serveBackground(parts[1], request)
            else -> emptyResponse(404, "Not Found")
        }
    }

    private fun serveLease(token: String, request: WebResourceRequest): WebResourceResponse {
        val id = validAssetIdOrNull(token) ?: return emptyResponse(404, "Not Found")
        val lease = leases[id] ?: return emptyResponse(404, "Not Found")
        if (lease.generation != epoch.get() || System.nanoTime() > lease.expiresAt) {
            if (leases.remove(id, lease)) scheduleClose(lease)
            return emptyResponse(410, "Gone")
        }
        return streamResponse(lease.source.mime, lease.source.size, request) { start, length ->
            if (lease.generation != epoch.get() || leases[id] !== lease) throw IOException("stale_media")
            val stream = lease.source.openRange(start, length)
            synchronized(lease.activeStreams) {
                if (lease.generation != epoch.get() || leases[id] !== lease) {
                    runCatching { stream.close() }
                    throw IOException("stale_media")
                }
                lease.activeStreams.add(stream)
            }
            LeaseInputStream(stream) { synchronized(lease.activeStreams) { lease.activeStreams.remove(stream) } }
        }
    }

    private fun serveBackground(idPart: String, request: WebResourceRequest): WebResourceResponse {
        val id = validAssetIdOrNull(idPart) ?: return emptyResponse(404, "Not Found")
        val meta = background(id) ?: return emptyResponse(404, "Not Found")
        val file = backgroundFile(id)
        if (!file.isFile || file.length() != meta.size) return emptyResponse(404, "Not Found")
        return streamResponse(meta.mime, meta.size, request) { start, length ->
            val checked = file.canonicalFile
            if (checked.parentFile != backgroundRoot.canonicalFile || !checked.isFile || checked.length() != meta.size) {
                throw IOException("background_unavailable")
            }
            FileInputStream(checked).apply { channel.position(start) }.let { LimitedInputStream(it, length) }
        }
    }

    private fun streamResponse(
        mime: String,
        size: Long,
        request: WebResourceRequest,
        open: (Long, Long) -> InputStream
    ): WebResourceResponse {
        val rangeHeader = request.requestHeaders.entries.firstOrNull { it.key.equals("Range", true) }?.value
        val headers = linkedMapOf(
            "Accept-Ranges" to "bytes",
            "Cache-Control" to "no-store, max-age=0",
            "X-Content-Type-Options" to "nosniff"
        )
        if (rangeHeader == null) {
            headers["Content-Length"] = size.toString()
            val body = if (request.method == "HEAD" || size == 0L) ByteArrayInputStream(ByteArray(0)) else try {
                open(0, size)
            } catch (_: Exception) { return emptyResponse(404, "Not Found") }
            return WebResourceResponse(mime, null, 200, "OK", headers, body)
        }
        val range = MediaByteRange.parse(rangeHeader, size)
            ?: return WebResourceResponse("text/plain", "UTF-8", 416, "Range Not Satisfiable",
                headers + ("Content-Range" to "bytes */$size"), ByteArrayInputStream(ByteArray(0)))
        headers["Content-Length"] = range.length.toString()
        headers["Content-Range"] = "bytes ${range.start}-${range.endInclusive}/$size"
        val body = if (request.method == "HEAD") ByteArrayInputStream(ByteArray(0)) else try {
            open(range.start, range.length)
        } catch (_: Exception) { return emptyResponse(404, "Not Found") }
        return WebResourceResponse(mime, null, 206, "Partial Content", headers, body)
    }

    private fun resolve(
        message: JSONObject,
        requestId: String,
        reply: JavaScriptReplyProxy,
        generation: Long,
        transform: (DesktopMediaSource) -> JSONObject
    ) {
        val session = message.optString("session")
        val id = message.optString("id")
        if (!validSessionId(session) || validAssetIdOrNull(id) == null) {
            send(reply, requestId, error = "invalid_request", generation = generation)
            return
        }
        storage.resolveMedia(session, id) { result ->
            if (!isCurrent(generation)) return@resolveMedia
            val source = result.getOrNull()
            if (source == null) {
                send(reply, requestId, error = result.exceptionOrNull()?.let(::errorCode) ?: "storage_unavailable", generation = generation)
                return@resolveMedia
            }
            submit(requestId, reply, generation) { transform(source) }
        }
    }

    private fun importBackground(source: DesktopMediaSource, generation: Long): JSONObject {
        requireBackgroundImage(source)
        if (source.size <= 0L) throw MediaFailure("empty_source")
        if (source.size > MAX_BACKGROUND_BYTES) throw MediaFailure("file_too_large")
        if (!isCurrent(generation)) throw MediaFailure("cancelled")
        val root = ensureBackgroundRoot()
        val id = UUID.randomUUID().toString()
        val temporary = File(root, "$id.tmp")
        val destination = File(root, "$id.media")
        try {
            val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            source.openRange(0, source.size).use { input ->
                FileOutputStreamCompat.writeBounded(input, temporary, source.size, MAX_BACKGROUND_BYTES) {
                    isCurrent(generation)
                }
            }
            BitmapFactory.decodeFile(temporary.path, bounds)
            if (bounds.outWidth <= 0 || bounds.outHeight <= 0) throw MediaFailure("unsupported_type")
            synchronized(lifecycleLock) {
                if (!isCurrent(generation)) throw MediaFailure("cancelled")
                if (!temporary.renameTo(destination)) throw MediaFailure("save_failed")
                if (!backgrounds.edit().putString(BG_PREFIX + id, "${source.mime}\n${source.size}").commit()) {
                    destination.delete()
                    throw MediaFailure("save_failed")
                }
            }
            return backgroundData(id, Background(source.mime, source.size)).put("name", source.name)
        } catch (failure: Exception) {
            temporary.delete()
            if (!backgrounds.contains(BG_PREFIX + id)) destination.delete()
            throw failure
        }
    }

    private fun backgroundData(id: String, meta: Background): JSONObject = JSONObject()
        .put("assetId", id).put("mime", meta.mime).put("size", meta.size)
        .put("url", "$origin/__media/background/$id")

    private fun background(id: String): Background? {
        val raw = backgrounds.getString(BG_PREFIX + id, null) ?: return null
        val parts = raw.split('\n', limit = 2)
        if (parts.size != 2 || parts[0] !in BACKGROUND_MIMES) return null
        val size = parts[1].toLongOrNull()?.takeIf { it in 1..MAX_BACKGROUND_BYTES } ?: return null
        return Background(parts[0], size)
    }

    private fun backgroundFile(id: String) = File(ensureBackgroundRoot(), "$id.media")

    private fun ensureBackgroundRoot(): File {
        if (!backgroundRoot.isDirectory && !backgroundRoot.mkdirs()) throw MediaFailure("storage_unavailable")
        val canonicalRoot = backgroundRoot.canonicalFile
        if (canonicalRoot.parentFile != activity.filesDir.canonicalFile) throw MediaFailure("path_denied")
        return canonicalRoot
    }

    private fun normalizeSource(source: DesktopMediaSource): DesktopMediaSource {
        val mime = audioMime(source) ?: source.mime.lowercase(java.util.Locale.ROOT)
        if (mime == source.mime) return source
        return DesktopMediaSource(source.name, mime, source.size, source.nativeUri, source::openRange)
    }

    private fun requireOpenable(source: DesktopMediaSource) {
        val mime = source.mime.lowercase(java.util.Locale.ROOT)
        if (!(mime.startsWith("video/") || mime.startsWith("audio/") || mime in IMAGE_MIMES) || mime == "image/svg+xml") {
            throw MediaFailure("unsupported_type")
        }
        if (source.size < 0) throw MediaFailure("size_unknown")
        if (source.size == 0L) throw MediaFailure("empty_source")
    }

    private fun requireBackgroundImage(source: DesktopMediaSource) {
        if (source.mime !in BACKGROUND_MIMES) throw MediaFailure("unsupported_type")
    }

    private fun requireText(source: DesktopMediaSource) {
        val mime = source.mime.lowercase()
        if (!mime.startsWith("text/") && mime !in TEXT_MIMES) throw MediaFailure("unsupported_type")
    }

    private fun newLease(source: DesktopMediaSource, generation: Long): String {
        if (destroyed) throw MediaFailure("cancelled")
        reapExpired()
        if (leases.size >= MAX_LEASES) throw MediaFailure("too_many_open_media")
        val id = UUID.randomUUID().toString()
        synchronized(lifecycleLock) {
            if (destroyed || epoch.get() != generation) throw MediaFailure("cancelled")
            leases[id] = Lease(source, System.nanoTime() + TimeUnit.MINUTES.toNanos(LEASE_MINUTES), generation)
        }
        return id
    }

    private fun reapExpired() {
        val now = System.nanoTime()
        leases.entries.toList().forEach { (id, lease) ->
            if (now > lease.expiresAt && leases.remove(id, lease)) scheduleClose(lease)
        }
    }

    private fun scheduleClose(lease: Lease) {
        try { cleanup.execute { closeLease(lease) } } catch (_: RejectedExecutionException) { closeLease(lease) }
    }

    private fun closeLease(lease: Lease) {
        synchronized(lease.activeStreams) {
            lease.activeStreams.toList().forEach { runCatching { it.close() } }
            lease.activeStreams.clear()
        }
    }

    private fun readExactly(input: InputStream, size: Long, maximum: Int, generation: Long): ByteArray {
        if (size > maximum) throw MediaFailure("file_too_large")
        val output = ByteArrayOutputStream(size.toInt())
        val buffer = ByteArray(8192)
        while (true) {
            if (!isCurrent(generation) || Thread.currentThread().isInterrupted) throw MediaFailure("cancelled")
            val count = input.read(buffer)
            if (count < 0) break
            if (output.size() + count > maximum) throw MediaFailure("file_too_large")
            output.write(buffer, 0, count)
        }
        if (output.size().toLong() != size) throw MediaFailure("source_changed")
        return output.toByteArray()
    }

    private fun integer(message: JSONObject, key: String, default: Int, min: Int, max: Int): Int {
        if (!message.has(key)) return default
        val raw = message.opt(key)
        if (raw !is Number || raw.toDouble() != raw.toInt().toDouble() || raw.toInt() !in min..max) {
            throw MediaFailure("invalid_request")
        }
        return raw.toInt()
    }

    private fun validAssetId(value: String): String = validAssetIdOrNull(value) ?: throw MediaFailure("invalid_id")
    private fun validAssetIdOrNull(value: String): String? = try {
        UUID.fromString(value).takeIf { it.toString() == value }?.toString()
    } catch (_: IllegalArgumentException) { null }

    private fun validSessionId(value: String): Boolean = value.length in 1..128 && value.all { it.isLetterOrDigit() || it == '-' || it == '_' }

    private fun errorCode(error: Throwable): String = when (error) {
        is MediaFailure -> error.code
        is SecurityException -> "permission_denied"
        else -> "storage_unavailable"
    }

    private fun isCurrent(generation: Long): Boolean = !destroyed && epoch.get() == generation

    private fun submit(
        requestId: String,
        reply: JavaScriptReplyProxy,
        generation: Long = epoch.get(),
        work: () -> JSONObject
    ) {
        try {
            worker.execute {
                try {
                    if (!isCurrent(generation)) return@execute
                    val result = work()
                    if (isCurrent(generation)) send(reply, requestId, data = result, generation = generation)
                } catch (failure: Exception) {
                    if (isCurrent(generation)) send(reply, requestId, error = errorCode(failure), generation = generation)
                }
            }
        } catch (_: RejectedExecutionException) {
            if (isCurrent(generation)) send(reply, requestId, error = "media_busy", generation = generation)
        }
    }

    private fun send(
        reply: JavaScriptReplyProxy,
        requestId: String,
        data: JSONObject? = null,
        error: String? = null,
        generation: Long = epoch.get()
    ) {
        activity.runOnUiThread {
            if (!isCurrent(generation) || activity.isDestroyed || !WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) return@runOnUiThread
            try {
                reply.postMessage(JSONObject().put("type", "desktopMedia").put("requestId", requestId)
                    .put("ok", error == null).apply { if (data != null) put("data", data); if (error != null) put("error", error) }.toString())
            } catch (_: RuntimeException) { }
        }
    }

    private fun emptyResponse(code: Int, reason: String) = WebResourceResponse(
        "text/plain", "UTF-8", code, reason,
        mapOf("Cache-Control" to "no-store", "X-Content-Type-Options" to "nosniff"),
        ByteArrayInputStream(ByteArray(0))
    )

    /** Called by Main before the old document is discarded; the bridge remains usable after reload. */
    fun resetSession() = onDesktopReload()

    fun onDesktopReload() {
        val stale = synchronized(lifecycleLock) {
            if (destroyed) return
            epoch.incrementAndGet()
            leases.values.toList().also { leases.clear() }
        }
        stale.forEach(::scheduleClose)
    }

    fun destroy() {
        if (destroyed) return
        destroyed = true
        val stale = synchronized(lifecycleLock) {
            epoch.incrementAndGet()
            leases.values.toList().also { leases.clear() }
        }
        stale.forEach(::scheduleClose)
        worker.shutdownNow()
        cleanup.shutdown()
    }

    private class LeaseInputStream(input: InputStream, private val onClose: () -> Unit) : FilterInputStream(input) {
        private val closed = AtomicBoolean(false)
        override fun close() {
            if (closed.compareAndSet(false, true)) {
                try { super.close() } finally { onClose() }
            }
        }
    }

    private class LimitedInputStream(input: InputStream, private var remaining: Long) : FilterInputStream(input) {
        override fun read(): Int {
            if (remaining <= 0) return -1
            val value = super.read()
            if (value >= 0) remaining--
            return value
        }
        override fun read(buffer: ByteArray, offset: Int, length: Int): Int {
            if (remaining <= 0) return -1
            val count = super.read(buffer, offset, minOf(length.toLong(), remaining).toInt())
            if (count > 0) remaining -= count
            return count
        }
    }

    private object FileOutputStreamCompat {
        fun writeBounded(input: InputStream, file: File, expected: Long, maximum: Long, active: () -> Boolean) {
            var written = 0L
            file.outputStream().buffered().use { output ->
                val buffer = ByteArray(64 * 1024)
                while (true) {
                    if (!active() || Thread.currentThread().isInterrupted) throw MediaFailure("cancelled")
                    val count = input.read(buffer)
                    if (count < 0) break
                    written += count
                    if (written > maximum || written > expected) throw MediaFailure("file_too_large")
                    output.write(buffer, 0, count)
                }
            }
            if (written != expected) throw MediaFailure("source_changed")
        }
    }

    companion object {
        private const val ASSET_HOST = "appassets.androidplatform.net"
        private const val PREFS = "desktop-background-media"
        private const val BACKGROUND_DIR = "desktop-backgrounds"
        private const val BG_PREFIX = "background:"
        private const val DEFAULT_TEXT_BYTES = 1024 * 1024
        private const val MAX_TEXT_BYTES = 4 * 1024 * 1024
        private const val MAX_BACKGROUND_BYTES = 50L * 1024 * 1024
        private const val LEASE_MINUTES = 30L
        private const val MAX_LEASES = 64
        private val IMAGE_MIMES = setOf("image/jpeg", "image/png", "image/gif", "image/webp", "image/avif", "image/bmp")
        private val BACKGROUND_MIMES = setOf("image/jpeg", "image/png", "image/gif", "image/webp", "image/avif", "image/bmp")
        private val TEXT_MIMES = setOf("application/json", "application/xml", "application/xhtml+xml", "application/javascript", "application/x-javascript")
    }
}
