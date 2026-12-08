package com.winoid.desktop

import java.nio.charset.Charset
import java.util.Locale

/** Bounded plain-text SRT/WebVTT parser. Subtitle markup is never executed. */
internal object NativeSubtitleParser {
    data class Cue(val startMs: Long, val endMs: Long, val text: String)

    private const val MAX_CUES = 10_000
    private const val MAX_TEXT_CHARS = 8_192
    private val timestamp = Regex("(?:(\\d+):)?(\\d{2}):(\\d{2})[.,](\\d{3})")

    fun parse(bytes: ByteArray, extension: String, charsetName: String): List<Cue> {
        require(bytes.isNotEmpty() && bytes.size <= 32 * 1024 * 1024) { "subtitle_too_large" }
        val ext = extension.lowercase(Locale.ROOT)
        require(ext == "srt" || ext == "vtt") { "unsupported_subtitle" }
        val charset = runCatching { Charset.forName(charsetName) }.getOrElse { throw IllegalArgumentException("invalid_option") }
        val source = bytes.toString(charset).removePrefix("\uFEFF")
        val lines = source.lineSequence().iterator()
        val result = ArrayList<Cue>()
        if (ext == "vtt") {
            val header = if (lines.hasNext()) lines.next().trim() else ""
            require(header == "WEBVTT" || header.startsWith("WEBVTT ") || header.startsWith("WEBVTT\t")) { "unsupported_subtitle" }
            // WebVTT metadata ends at the required blank separator.
            while (lines.hasNext() && lines.next().isNotBlank()) Unit
        }
        var block = ArrayList<String>()
        var blockChars = 0
        fun finishBlock() {
            if (block.isEmpty()) return
            val first = block[0].trim()
            if (ext == "vtt" && (first == "STYLE" || first == "REGION" || first == "NOTE" || first.startsWith("NOTE ") || first.startsWith("NOTE\t"))) {
                block.clear(); blockChars = 0; return
            }
            val timingIndex = if (first.contains("-->")) 0 else 1
            if (timingIndex < block.size) {
                val timing = block[timingIndex].trim()
                val arrow = timing.indexOf("-->")
                if (arrow >= 0) {
                    val start = parseTime(timing.substring(0, arrow).trim())
                    val end = parseTime(timing.substring(arrow + 3).trim().takeWhile { !it.isWhitespace() })
                    val text = block.drop(timingIndex + 1).joinToString("\n").trim()
                    require(text.length <= MAX_TEXT_CHARS) { "subtitle_too_large" }
                    if (start != null && end != null && end > start && text.isNotBlank()) {
                        require(result.size < MAX_CUES) { "subtitle_too_large" }
                        result.add(Cue(start, end, text))
                    }
                }
            }
            block.clear(); blockChars = 0
        }
        while (lines.hasNext()) {
            val line = lines.next()
            if (line.isBlank()) finishBlock()
            else {
                // Bound malformed blocks as well as valid cues, without materializing every line in the file.
                blockChars += line.length + 1
                require(blockChars <= MAX_TEXT_CHARS + 1_024) { "subtitle_too_large" }
                block.add(line)
            }
        }
        finishBlock()
        return result
    }

    private fun parseTime(value: String): Long? {
        val match = timestamp.matchEntire(value) ?: return null
        val hours = match.groupValues[1].ifEmpty { "0" }.toLongOrNull() ?: return null
        val minutes = match.groupValues[2].toInt()
        val seconds = match.groupValues[3].toInt()
        val millis = match.groupValues[4].toInt()
        if (minutes > 59 || seconds > 59 || hours > (Long.MAX_VALUE - 3_600_000L) / 3_600_000L) return null
        return hours * 3_600_000L + minutes * 60_000L + seconds * 1_000L + millis
    }
}
