package com.anwindmusic.music

/** One bounded, text-only row projected into the application desktop. */
data class DesktopLyricLine(
    val text: String,
    val translation: String,
    val active: Boolean,
    val progress: Float,
    val slot: Int
)

/** Text-only desktop projection. Never publishes a song URI, path, HTML, or full lyric document. */
data class DesktopLyricsSnapshot(
    val enabled: Boolean,
    val fullscreen: Boolean,
    val title: String,
    val text: String,
    val translation: String,
    val next: String,
    val status: String,
    val fontSize: Int,
    val color: String,
    val contextColor: String,
    val hasTimedLyrics: Boolean,
    val opacity: Float,
    val locked: Boolean,
    val lines: List<DesktopLyricLine>
) {
    companion object {
        fun create(
            name: String?, artist: String?, doc: LyricsDoc?, positionMs: Long,
            playing: Boolean, preparing: Boolean, loading: Boolean, settings: MusicSettings,
            durationMs: Long = 0L
        ): DesktopLyricsSnapshot {
            val safePosition = positionMs.coerceAtLeast(0L)
            val index = doc?.indexAt(safePosition) ?: -1
            val line = doc?.lines?.getOrNull(index)
            val hasTimedLyrics = name != null && doc?.lines?.any { it.text.isNotBlank() } == true
            val text = ""
            val timedDoc = doc?.takeIf { hasTimedLyrics }
            val visibleLines = if (timedDoc == null) {
                emptyList()
            } else {
                // Blank timestamp rows are timing gaps, not visible lyric lines.
                val lyricIndices = timedDoc.lines.indices.filter { timedDoc.lines[it].text.isNotBlank() }
                val activePosition = if (index < 0) -1 else {
                    val found = lyricIndices.binarySearch(index)
                    if (found >= 0) found else -found - 2
                }
                val fullscreen = settings.desktopLyricsFullscreen
                val count = if (fullscreen) settings.desktopLyricsLineCount.coerceIn(1, 15).coerceAtMost(lyricIndices.size)
                    else 2
                // Keep a pair stable until both rows have played; the second row
                // must become active in place instead of jumping to the upper slot.
                val start = if (activePosition < 0) 0 else if (fullscreen) {
                    (activePosition - count / 2).coerceIn(0, lyricIndices.size - count)
                } else (activePosition / 2) * 2
                val rowCount = if (fullscreen) count else minOf(count, lyricIndices.size - start)
                (start until start + rowCount).mapIndexed { slot, logicalPosition ->
                    val rowIndex = lyricIndices[logicalPosition]
                    val lyric = timedDoc.lines[rowIndex]
                    val active = logicalPosition == activePosition
                    val nextIndex = lyricIndices.getOrNull(logicalPosition + 1)
                    val nextTime = nextIndex?.let { timedDoc.lines[it].timeMs }
                    val endTime = nextTime?.takeIf { it > lyric.timeMs }
                        ?: durationMs.takeIf { it > lyric.timeMs }
                    val progress = if (active && endTime != null) {
                        ((safePosition - lyric.timeMs).toFloat() / (endTime - lyric.timeMs).toFloat()).coerceIn(0f, 1f)
                    } else 0f
                    DesktopLyricLine(
                        text = lyric.text.take(2048),
                        translation = if (settings.showTranslation) lyric.translation.orEmpty().take(2048) else "",
                        active = active,
                        progress = progress,
                        slot = if (fullscreen) rowIndex % 2 else slot
                    )
                }
            }
            return DesktopLyricsSnapshot(
                enabled = settings.desktopLyricsEnabled,
                fullscreen = settings.desktopLyricsFullscreen,
                title = "",
                text = text,
                translation = if (name != null && !hasTimedLyrics && settings.showTranslation && !preparing && !loading) line?.translation.orEmpty().take(2048) else "",
                next = if (!hasTimedLyrics && !preparing && !loading && name != null) doc?.lines?.getOrNull(index + 1)?.text.orEmpty().take(2048) else "",
                status = "",
                fontSize = settings.desktopLyricsFontSize.coerceIn(16, 64),
                color = "#%06x".format(settings.desktopLyricsColor and 0xffffff),
                contextColor = "#%06x".format(settings.desktopLyricsContextColor and 0xffffff),
                hasTimedLyrics = hasTimedLyrics,
                opacity = settings.desktopLyricsOpacity.takeIf { it.isFinite() }?.coerceIn(0f, 1f) ?: 0f,
                locked = settings.desktopLyricsLocked,
                lines = visibleLines
            )
        }
    }
}
