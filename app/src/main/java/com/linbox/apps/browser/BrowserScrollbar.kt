package com.linbox.apps.browser

import android.view.View
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.PointerEventType
import androidx.compose.ui.input.pointer.PointerType
import androidx.compose.ui.input.pointer.isPrimaryPressed
import androidx.compose.ui.input.pointer.isSecondaryPressed
import androidx.compose.ui.input.pointer.isTertiaryPressed
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.delay
import kotlin.math.roundToInt

/** Scroll metrics are in WebView's own (scaled physical-pixel) coordinate space. */
internal data class BrowserScrollMetrics(
    val range: Int = 0,
    val extent: Int = 0,
    val offset: Int = 0
) {
    val maxOffset: Int get() = (range - extent).coerceAtLeast(0)
    val isScrollable: Boolean get() = extent > 0 && range > extent
}

internal data class BrowserScrollPosition(val horizontal: Int, val vertical: Int) {
    fun withHorizontalOffset(offset: Int) = copy(horizontal = offset)
    fun withVerticalOffset(offset: Int) = copy(vertical = offset)
}

/** Pure geometry used by both scrollbar axes and JVM unit tests. */
internal object BrowserScrollbarGeometry {
    data class Thumb(val size: Float, val offset: Float, val travel: Float, val maxScroll: Int)

    fun thumb(metrics: BrowserScrollMetrics, trackSize: Float, minThumbSize: Float): Thumb? {
        if (!metrics.isScrollable || !trackSize.isFinite() || trackSize <= 0f) return null
        val idealSize = trackSize * metrics.extent.toFloat() / metrics.range.toFloat()
        val size = idealSize.coerceAtLeast(minThumbSize.coerceAtLeast(0f).coerceAtMost(trackSize))
            .coerceAtMost(trackSize)
        val travel = (trackSize - size).coerceAtLeast(0f)
        val maxScroll = metrics.maxOffset
        val thumbOffset = if (maxScroll == 0 || travel == 0f) 0f else
            travel * metrics.offset.coerceIn(0, maxScroll).toFloat() / maxScroll.toFloat()
        return Thumb(size = size, offset = thumbOffset, travel = travel, maxScroll = maxScroll)
    }

    fun scrollOffsetForThumb(
        thumbPosition: Float,
        thumb: Thumb
    ): Int {
        if (thumb.travel <= 0f || thumb.maxScroll <= 0 || !thumbPosition.isFinite()) return 0
        return (thumbPosition.coerceIn(0f, thumb.travel) / thumb.travel * thumb.maxScroll)
            .roundToInt().coerceIn(0, thumb.maxScroll)
    }

    fun pageTarget(metrics: BrowserScrollMetrics, pointerInTrack: Float, thumb: Thumb): Int {
        val page = metrics.extent.coerceAtLeast(1)
        return if (pointerInTrack < thumb.offset) {
            (metrics.offset - page).coerceAtLeast(0)
        } else if (pointerInTrack > thumb.offset + thumb.size) {
            (metrics.offset + page).coerceAtMost(metrics.maxOffset)
        } else {
            metrics.offset.coerceIn(0, metrics.maxOffset)
        }
    }
}

private data class BrowserScrollbarColors(
    val track: Color, val button: Color, val edge: Color,
    val thumb: Color, val thumbActive: Color, val foreground: Color
)

@Composable
private fun browserScrollbarColors(): BrowserScrollbarColors {
    val scheme = androidx.compose.material3.MaterialTheme.colorScheme
    return BrowserScrollbarColors(
        track = scheme.surfaceContainerLow, button = scheme.surfaceContainerHigh,
        edge = scheme.outlineVariant, thumb = scheme.primary.copy(alpha = 0.55f),
        thumbActive = scheme.primary, foreground = scheme.onSurfaceVariant
    )
}

/** Dual-axis browser-themed overlay; input stays confined to the visible edge strips. */
@Composable
fun BrowserScrollbarOverlay(
    tab: BrowserTab,
    modifier: Modifier = Modifier,
    inputBlocked: Boolean = false
) {
    val density = LocalDensity.current
    val colors = browserScrollbarColors()
    val modalVisible = inputBlocked || LocalBrowserModalVisible.current || com.linbox.core.theme.LocalXPModalVisible.current
    // BrowserTab.webView is an ordinary field populated by AndroidView's factory.
    // Read it in the existing metrics loop instead of binding forever to the first
    // composition's null/old reference.
    var observedWebView by remember(tab) { mutableStateOf(tab.webView) }
    val webView = observedWebView
    val exposed = webView as? ExposedWebView

    var horizontal by remember(tab) { mutableStateOf(BrowserScrollMetrics()) }
    var vertical by remember(tab) { mutableStateOf(BrowserScrollMetrics()) }
    var viewportWidthPx by remember(tab) { mutableIntStateOf(0) }
    var viewportHeightPx by remember(tab) { mutableIntStateOf(0) }
    var hoverPoint by remember(webView) { mutableStateOf<BrowserHoverPoint?>(null) }
    var draggingHorizontal by remember(webView) { mutableStateOf(false) }
    var draggingVertical by remember(webView) { mutableStateOf(false) }

    fun observeHover(x: Float, y: Float, inside: Boolean) {
        hoverPoint = BrowserHoverPoint(x, y, inside)
    }

    DisposableEffect(exposed, density) {
        if (exposed == null) return@DisposableEffect onDispose { }
        val previous = exposed.browserHoverObserver
        val observer: (Float, Float, Boolean) -> Unit = { x, y, inside -> observeHover(x, y, inside) }
        exposed.browserHoverObserver = observer
        onDispose {
            if (exposed.browserHoverObserver === observer) exposed.browserHoverObserver = previous
        }
    }

    DisposableEffect(webView) {
        val listener = View.OnScrollChangeListener { _, x, y, _, _ ->
            horizontal = horizontal.copy(offset = x)
            vertical = vertical.copy(offset = y)
        }
        webView?.setOnScrollChangeListener(listener)
        onDispose { webView?.setOnScrollChangeListener(null) }
    }

    // Content size and viewport metrics may change after zoom, layout, or lazy page growth
    // without a scroll event. Poll both axes together and never write one axis into the other.
    LaunchedEffect(tab) {
        while (true) {
            val currentView = tab.webView
            observedWebView = currentView
            val current = currentView as? ExposedWebView
            if (current != null) {
                horizontal = BrowserScrollMetrics(
                    range = runCatching { current.horizontalScrollRange() }.getOrDefault(horizontal.range),
                    extent = runCatching { current.horizontalScrollExtent() }.getOrDefault(horizontal.extent),
                    offset = current.scrollX
                )
                vertical = BrowserScrollMetrics(
                    range = runCatching { current.verticalScrollRange() }.getOrDefault(vertical.range),
                    extent = runCatching { current.verticalScrollExtent() }.getOrDefault(vertical.extent),
                    offset = current.scrollY
                )
            } else {
                horizontal = BrowserScrollMetrics()
                vertical = BrowserScrollMetrics()
            }
            delay(250)
        }
    }

    // Re-evaluate retained coordinates after measurement/resize, even if the
    // pointer has not moved since an early zero-sized layout.
    val edges = BrowserHoverPolicy.edges(hoverPoint, viewportWidthPx, viewportHeightPx,
        with(density) { 28.dp.toPx() })
    val showVertical = vertical.isScrollable && (edges.right || draggingVertical)
    val showHorizontal = horizontal.isScrollable && (edges.bottom || draggingHorizontal)
    val stripDp = 16.dp
    val stripPx = with(density) { stripDp.roundToPx().toFloat() }
    val input = remember(webView) { BrowserScrollbarInput() }
    val inputLayout = rememberUpdatedState(BrowserScrollbarInput.Layout(
        width = viewportWidthPx, height = viewportHeightPx,
        strip = stripPx, minThumb = with(density) { 22.dp.toPx() },
        arrowStep = with(density) { 36.dp.roundToPx() },
        horizontal = horizontal, vertical = vertical,
        showHorizontal = showHorizontal, showVertical = showVertical
    ))
    val onInput: (String, Float, Float, Int) -> Boolean = { action, x, y, buttons ->
        // Consecutive bridge messages can arrive before Compose's next frame.
        // Read the live scroll offsets so rapid arrow/track clicks accumulate.
        val layout = inputLayout.value.let { measured ->
            if (webView == null) measured else measured.copy(
                horizontal = measured.horizontal.copy(offset = webView.scrollX),
                vertical = measured.vertical.copy(offset = webView.scrollY)
            )
        }
        val result = input.handle(if (modalVisible) "cancel" else action, x, y, buttons, layout)
        draggingHorizontal = result.dragging == BrowserScrollbarInput.Axis.Horizontal
        draggingVertical = result.dragging == BrowserScrollbarInput.Axis.Vertical
        result.scroll?.let { scroll ->
            // Read the other axis now, not from a possibly stale polled metrics snapshot.
            webView?.let { view ->
                if (scroll.axis == BrowserScrollbarInput.Axis.Vertical) view.scrollTo(view.scrollX, scroll.offset)
                else view.scrollTo(scroll.offset, view.scrollY)
            }
        }
        result.handled
    }
    // A captured host stream retains this exact handler. Keep its update cell bound
    // to the same WebView so switching tabs cannot redirect an old release/drag.
    val currentOnInput = remember(exposed, input) { mutableStateOf(onInput) }
    currentOnInput.value = onInput
    DisposableEffect(exposed, input) {
        if (exposed == null) return@DisposableEffect onDispose { }
        val previous = exposed.browserScrollbarInputHandler
        var active = true
        val handler: (String, Float, Float, Int) -> Boolean = { action, x, y, buttons ->
            active && currentOnInput.value(action, x, y, buttons)
        }
        exposed.browserScrollbarInputHandler = handler
        onDispose {
            handler("cancel", 0f, 0f, 0)
            active = false
            if (exposed.browserScrollbarInputHandler === handler) exposed.browserScrollbarInputHandler = previous
        }
    }

    // A tab/WebView switch ends physical pointer coroutines as well as native captures.
    key(input) {
    Box(
        modifier = modifier
            .fillMaxSize()
            .onGloballyPositioned {
                viewportWidthPx = it.size.width
                viewportHeightPx = it.size.height
            }
    ) {
        if (showVertical) {
            ScrollbarAxis(
                vertical = true,
                metrics = vertical,
                dragging = draggingVertical,
                onInput = onInput,
                onHover = { x, y, inside -> observeHover(x, y, inside) },
                viewportWidth = viewportWidthPx,
                viewportHeight = viewportHeightPx,
                modifier = Modifier
                    .align(Alignment.TopEnd)
                    .width(stripDp)
                    .fillMaxHeight()
                    .padding(bottom = if (showHorizontal) stripDp else 0.dp)
            )
        }
        if (showHorizontal) {
            ScrollbarAxis(
                vertical = false,
                metrics = horizontal,
                dragging = draggingHorizontal,
                onInput = onInput,
                onHover = { x, y, inside -> observeHover(x, y, inside) },
                viewportWidth = viewportWidthPx,
                viewportHeight = viewportHeightPx,
                modifier = Modifier
                    .align(Alignment.BottomStart)
                    .fillMaxWidth()
                    .height(stripDp)
                    .padding(end = if (showVertical) stripDp else 0.dp)
            )
        }
        if (showVertical && showHorizontal) {
            Box(
                Modifier.align(Alignment.BottomEnd)
                    .size(stripDp)
                    .background(colors.track)
                    .border(1.dp, colors.edge)
            )
        }
    }
    }
}

@Composable
private fun ScrollbarAxis(
    vertical: Boolean,
    metrics: BrowserScrollMetrics,
    dragging: Boolean,
    onInput: (String, Float, Float, Int) -> Boolean,
    onHover: (Float, Float, Boolean) -> Unit,
    viewportWidth: Int,
    viewportHeight: Int,
    modifier: Modifier
) {
    val density = LocalDensity.current
    val colors = browserScrollbarColors()
    var axisLengthPx by remember(vertical) { mutableFloatStateOf(0f) }
    val buttonPx = with(density) { 16.dp.roundToPx().toFloat() }
    val trackLengthPx = (axisLengthPx - buttonPx * 2f).coerceAtLeast(0f)
    val minThumbPx = with(density) { 22.dp.toPx() }
    val thumb = BrowserScrollbarGeometry.thumb(metrics, trackLengthPx, minThumbPx)
    val currentOnInput = rememberUpdatedState(onInput)
    val currentOnHover = rememberUpdatedState(onHover)
    val stripPx = with(density) { 16.dp.roundToPx().toFloat() }
    val inputOrigin = rememberUpdatedState(Offset(
        if (vertical) viewportWidth - stripPx else 0f,
        if (vertical) 0f else viewportHeight - stripPx
    ))

    Box(
        modifier = modifier
            // Hover observation is confined to the visible 16dp strip and never consumes.
            .pointerInput(vertical, viewportWidth, viewportHeight, stripPx) {
                awaitPointerEventScope {
                    while (true) {
                        val event = awaitPointerEvent()
                        when (event.type) {
                            PointerEventType.Enter, PointerEventType.Move, PointerEventType.Exit -> {
                                val pos = event.changes.firstOrNull()?.position
                                if (pos != null) {
                                    val x = if (vertical) viewportWidth - stripPx + pos.x else pos.x
                                    val y = if (vertical) pos.y else viewportHeight - stripPx + pos.y
                                    currentOnHover.value(x, y, true)
                                }
                            }
                        }
                    }
                }
            }
            .pointerInput(vertical) {
                // The native host bridge and real Compose pointers share the reducer.
                // Claim on Initial before AndroidView's interop filter; keep this coroutine
                // alive across metric/hover recompositions so page growth cannot cancel a drag.
                awaitEachGesture {
                    val down = awaitFirstDown(requireUnconsumed = false, pass = PointerEventPass.Initial)
                    fun input(action: String, x: Float, y: Float, buttons: Int): Boolean {
                        val origin = inputOrigin.value
                        return currentOnInput.value(action, origin.x + x, origin.y + y, buttons)
                    }
                    val buttons = if (down.type == PointerType.Mouse) {
                        if (currentEvent.buttons.isPrimaryPressed &&
                            !currentEvent.buttons.isSecondaryPressed && !currentEvent.buttons.isTertiaryPressed) 1 else 0
                    } else 1
                    val handled = input("down", down.position.x, down.position.y, buttons)
                    if (handled) down.consume()
                    if (handled) {
                        try {
                            while (true) {
                                val event = awaitPointerEvent(PointerEventPass.Initial)
                                val change = event.changes.firstOrNull { it.id == down.id } ?: break
                                val primaryStillDown = change.type != PointerType.Mouse || event.buttons.isPrimaryPressed
                                val held = change.pressed && primaryStillDown
                                input(if (held) "move" else "up", change.position.x, change.position.y, if (held) 1 else 0)
                                change.consume()
                                if (!held) break
                            }
                        } finally {
                            // Also release when Android sends CANCEL or this axis leaves composition.
                            input("cancel", 0f, 0f, 0)
                        }
                    }
                }
            }
            .onGloballyPositioned {
                axisLengthPx = if (vertical) it.size.height.toFloat() else it.size.width.toFloat()
            }
            .background(colors.track)
            .border(1.dp, colors.edge)
    ) {
        if (vertical) {
            ArrowButton(vertical = true, leading = true, modifier = Modifier.align(Alignment.TopCenter).size(16.dp))
            ArrowButton(vertical = true, leading = false, modifier = Modifier.align(Alignment.BottomCenter).size(16.dp))
            Box(
                Modifier.align(Alignment.TopCenter)
                    .padding(top = 16.dp, bottom = 16.dp)
                    .fillMaxHeight()
                    .width(14.dp)
                    .background(colors.button)
            )
            if (thumb != null) {
                Box(
                    Modifier.align(Alignment.TopCenter)
                        .offset { IntOffset(0, (buttonPx + thumb.offset).roundToInt()) }
                        .size(width = 14.dp, height = with(density) { thumb.size.toDp() })
                        .background(if (dragging) colors.thumbActive else colors.thumb)
                        .border(1.dp, colors.foreground)
                )
            }
        } else {
            ArrowButton(vertical = false, leading = true, modifier = Modifier.align(Alignment.CenterStart).size(16.dp))
            ArrowButton(vertical = false, leading = false, modifier = Modifier.align(Alignment.CenterEnd).size(16.dp))
            Box(
                Modifier.align(Alignment.CenterStart)
                    .padding(start = 16.dp, end = 16.dp)
                    .fillMaxWidth()
                    .height(14.dp)
                    .background(colors.button)
            )
            if (thumb != null) {
                Box(
                    Modifier.align(Alignment.CenterStart)
                        .offset { IntOffset((buttonPx + thumb.offset).roundToInt(), 0) }
                        .size(width = with(density) { thumb.size.toDp() }, height = 14.dp)
                        .background(if (dragging) colors.thumbActive else colors.thumb)
                        .border(1.dp, colors.foreground)
                )
            }
        }
    }
}

@Composable
private fun ArrowButton(vertical: Boolean, leading: Boolean, modifier: Modifier) {
    val colors = browserScrollbarColors()
    Box(
        modifier
            .background(colors.button)
            .border(1.dp, colors.edge),
        contentAlignment = Alignment.Center
    ) {
        androidx.compose.foundation.Canvas(Modifier.size(8.dp)) {
            val center = Offset(size.width / 2f, size.height / 2f)
            val path = Path()
            if (vertical) {
                val up = leading
                if (up) {
                    path.moveTo(center.x, size.height * 0.2f)
                    path.lineTo(size.width * 0.8f, size.height * 0.72f)
                    path.lineTo(size.width * 0.2f, size.height * 0.72f)
                } else {
                    path.moveTo(center.x, size.height * 0.8f)
                    path.lineTo(size.width * 0.2f, size.height * 0.28f)
                    path.lineTo(size.width * 0.8f, size.height * 0.28f)
                }
            } else {
                val left = leading
                if (left) {
                    path.moveTo(size.width * 0.2f, center.y)
                    path.lineTo(size.width * 0.72f, size.height * 0.2f)
                    path.lineTo(size.width * 0.72f, size.height * 0.8f)
                } else {
                    path.moveTo(size.width * 0.8f, center.y)
                    path.lineTo(size.width * 0.28f, size.height * 0.8f)
                    path.lineTo(size.width * 0.28f, size.height * 0.2f)
                }
            }
            path.close()
            drawPath(path, colors.foreground)
        }
    }
}
