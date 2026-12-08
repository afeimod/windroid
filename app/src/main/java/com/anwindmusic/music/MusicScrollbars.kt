package com.anwindmusic.music

import androidx.compose.foundation.MutatePriority
import androidx.compose.foundation.ScrollState
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.Orientation
import androidx.compose.foundation.gestures.ScrollableState
import androidx.compose.foundation.gestures.draggable
import androidx.compose.foundation.gestures.rememberDraggableState
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch

/** Shared desktop input mode: Compose has no native scrollbar for its lazy lists. */
val LocalMusicTrackpad = compositionLocalOf { false }

internal data class MusicScrollbarMetrics(
    val thumbFraction: Float,
    val progress: Float,
    val maxScrollPx: Float
)

internal fun musicScrollbarMetrics(
    viewportPx: Float,
    contentPx: Float,
    scrollPx: Float
): MusicScrollbarMetrics? {
    if (!viewportPx.isFinite() || !contentPx.isFinite() || !scrollPx.isFinite() ||
        viewportPx <= 0f || contentPx <= viewportPx
    ) return null
    val maxScroll = contentPx - viewportPx
    return MusicScrollbarMetrics(
        thumbFraction = (viewportPx / contentPx).coerceIn(0.08f, 1f),
        progress = (scrollPx / maxScroll).coerceIn(0f, 1f),
        maxScrollPx = maxScroll
    )
}

// LazyListState index/offset measure displacement from the initial padded layout.
// Leading padding extends the content range, but is not extra scroll displacement.
internal fun musicLazyListScrollPx(
    averageItemPx: Float,
    firstVisibleItemIndex: Int,
    firstVisibleItemScrollOffset: Int,
    maxScrollPx: Float,
    canScrollBackward: Boolean,
    canScrollForward: Boolean
): Float = when {
    !canScrollBackward -> 0f
    !canScrollForward -> maxScrollPx
    else -> averageItemPx * firstVisibleItemIndex + firstVisibleItemScrollOffset
}

@Composable
internal fun MusicScrollStateScrollbar(state: ScrollState, modifier: Modifier = Modifier) {
    val viewport = state.viewportSize.toFloat()
    MusicScrollbarThumb(
        state = state,
        viewportPx = viewport,
        contentPx = viewport + state.maxValue,
        scrollPx = state.value.toFloat(),
        modifier = modifier
    )
}

@Composable
internal fun MusicLazyColumnWithScrollbar(
    state: LazyListState,
    listModifier: Modifier,
    content: LazyListScope.() -> Unit
) {
    val trackpad = LocalMusicTrackpad.current
    Box(Modifier.fillMaxSize()) {
        LazyColumn(
            state = state,
            modifier = listModifier.then(if (trackpad) Modifier.padding(end = 14.dp) else Modifier),
            content = content
        )
        MusicLazyListScrollbar(state, Modifier.align(Alignment.CenterEnd).padding(vertical = 4.dp))
    }
}

@Composable
internal fun MusicLazyListScrollbar(
    state: LazyListState,
    modifier: Modifier = Modifier,
    onDraggingChange: ((Boolean) -> Unit)? = null
) {
    val layout = state.layoutInfo
    val visible = layout.visibleItemsInfo
    val averageItemPx = visible.map { it.size.toFloat() }.average().toFloat()
    val viewport = layout.viewportSize.height.toFloat()
    val beforePadding = layout.beforeContentPadding.toFloat()
    val afterPadding = layout.afterContentPadding.toFloat()
    val content = averageItemPx * layout.totalItemsCount + beforePadding + afterPadding
    val scroll = musicLazyListScrollPx(
        averageItemPx = averageItemPx,
        firstVisibleItemIndex = state.firstVisibleItemIndex,
        firstVisibleItemScrollOffset = state.firstVisibleItemScrollOffset,
        maxScrollPx = content - viewport,
        canScrollBackward = state.canScrollBackward,
        canScrollForward = state.canScrollForward
    )
    MusicScrollbarThumb(state, viewport, content, scroll, modifier, onDraggingChange)
}

@Composable
private fun MusicScrollbarThumb(
    state: ScrollableState,
    viewportPx: Float,
    contentPx: Float,
    scrollPx: Float,
    modifier: Modifier = Modifier,
    onDraggingChange: ((Boolean) -> Unit)? = null
) {
    if (!LocalMusicTrackpad.current) return
    val metrics = musicScrollbarMetrics(viewportPx, contentPx, scrollPx) ?: return
    val scope = rememberCoroutineScope()
    val track = LocalAdaptiveScheme.current.textTertiary.copy(alpha = 0.28f)
    val thumb = Mc.red.copy(alpha = 0.82f)
    BoxWithConstraints(
        modifier.width(14.dp).fillMaxHeight()
            .semantics { contentDescription = "音乐列表滚动条" }
    ) {
        if (maxHeight <= 0.dp) return@BoxWithConstraints
        val density = LocalDensity.current
        val thumbHeight = (maxHeight * metrics.thumbFraction).coerceAtLeast(26.dp).coerceAtMost(maxHeight)
        val maxOffset = maxHeight - thumbHeight
        val thumbOffset = maxOffset * metrics.progress
        val maxOffsetPx = with(density) { maxOffset.toPx() }
        val dragState = rememberDraggableState { delta ->
            if (maxOffsetPx > 0f) state.dispatchRawDelta(delta * metrics.maxScrollPx / maxOffsetPx)
        }
        Box(
            Modifier.fillMaxSize()
                .pointerInput(metrics, maxOffsetPx) {
                    detectTapGestures { tap ->
                        if (maxOffsetPx > 0f) {
                            val target = ((tap.y - thumbHeight.toPx() / 2f) / maxOffsetPx).coerceIn(0f, 1f) * metrics.maxScrollPx
                            val current = if (metrics.progress <= 0f) 0f else if (metrics.progress >= 1f) metrics.maxScrollPx else metrics.progress * metrics.maxScrollPx
                            scope.launch {
                                // Cancel an in-flight follow animation before applying the rail jump.
                                state.scroll(MutatePriority.UserInput) {
                                    scrollBy(target - current)
                                }
                            }
                        }
                    }
                }
                .draggable(
                    state = dragState,
                    orientation = Orientation.Vertical,
                    onDragStarted = { onDraggingChange?.invoke(true) },
                    onDragStopped = { onDraggingChange?.invoke(false) }
                )
        ) {
            Box(
                Modifier.fillMaxSize().padding(horizontal = 5.dp)
                    .clip(androidx.compose.foundation.shape.RoundedCornerShape(4.dp))
                    .background(track)
            )
            Box(
                Modifier.align(Alignment.TopCenter).offset(y = thumbOffset)
                    .width(6.dp).height(thumbHeight)
                    .clip(androidx.compose.foundation.shape.RoundedCornerShape(5.dp))
                    .background(thumb)
            )
        }
    }
}
