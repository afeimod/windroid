package com.winoid.desktop

import android.content.Context
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.RectF
import android.view.MotionEvent
import android.view.View
import android.widget.FrameLayout
import kotlin.math.ceil

/** A transparent sibling above the trusted desktop; input-only holes do not clip rendering. */
internal class RemoteOverlayHost(context: Context, private val onFocus: () -> Unit) : FrameLayout(context) {
    private val CURSOR_KINDS = setOf("default", "move", "ns-resize", "ew-resize", "nwse-resize", "nesw-resize", "text", "pointer", "progress")
    private var slot = RectF()
    private var visibleRect = RectF()
    private var holes: List<RectF> = emptyList()
    private var inputOnlyHoles: List<RectF> = emptyList()
    private var ready = false
    private var requestedVisible = false
    private var trackpad = false
    private var cursorX = Float.NaN
    private var cursorY = Float.NaN
    private var cursorKind = "default"
    private var cursorVisible = true
    private var cursorEnabled = true
    private var cursorHotspotX = 3f
    private var cursorHotspotY = 5f
    private var cursorScale = 1f
    private var cursorWidth = 24f
    private var cursorHeight = 24f
    private var ownedTouch = false
    private var gestureStarted = 0L
    private var active: View? = null
    private var paused = false
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val cursorBitmaps = mutableMapOf<String, android.graphics.Bitmap?>()
    private val arrowBitmap by lazy {
        runCatching {
            context.assets.open("www/assets/cursors/xp-white-arrow.png").use { stream ->
                android.graphics.BitmapFactory.decodeStream(stream)
            }
        }.getOrNull()
    }
    private val xpArrow by lazy {
        arrowBitmap?.let { android.view.PointerIcon.create(it, 3f, 5f) }
    }

    override fun onResolvePointerIcon(event: MotionEvent, pointerIndex: Int): android.view.PointerIcon? {
        if (!accepts(event.getX(pointerIndex), event.getY(pointerIndex))) return null
        val resolved = super.onResolvePointerIcon(event, pointerIndex)
        val defaultArrow = android.view.PointerIcon.getSystemIcon(context, android.view.PointerIcon.TYPE_ARROW)
        return if (resolved == null || resolved == defaultArrow) xpArrow ?: resolved else resolved
    }

    init {
        setWillNotDraw(false)
        clipChildren = true
        clipToPadding = true
        isFocusable = false
        importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
    }

    fun setPage(view: View?) {
        if (active === view) { invalidate(); return }
        cancelGesture()
        removeAllViews()
        active = view
        if (view != null) {
            (view.parent as? android.view.ViewGroup)?.removeView(view)
            addView(view, pageParameters())
        }
        updateVisibility()
    }

    fun applyLayout(rect: RectF, clip: RectF, occluders: List<RectF>, visible: Boolean,
                    isTrackpad: Boolean, x: Float, y: Float,
                    kind: String = "default", showCursor: Boolean = true,
                    hotspotX: Float = 3f, hotspotY: Float = 5f,
                    scale: Float = 1f, width: Float = 24f, height: Float = 24f,
                    enabled: Boolean = true, inputHoles: List<RectF> = emptyList()) {
        // A gesture already accepted by the remote view keeps its route across ordinary movement.
        if (!visible || trackpad != isTrackpad || slot != rect || holes != occluders || inputOnlyHoles != inputHoles) cancelGesture()
        slot = RectF(rect)
        visibleRect = RectF(clip)
        holes = occluders.map(::RectF)
        inputOnlyHoles = inputHoles.map(::RectF)
        requestedVisible = visible
        trackpad = isTrackpad
        cursorX = x
        cursorY = y
        cursorKind = kind.takeIf { it in CURSOR_KINDS } ?: "default"
        cursorVisible = showCursor
        cursorEnabled = enabled
        cursorHotspotX = hotspotX.takeIf(Float::isFinite)?.coerceIn(0f, 256f) ?: 0f
        cursorHotspotY = hotspotY.takeIf(Float::isFinite)?.coerceIn(0f, 256f) ?: 0f
        cursorScale = scale.takeIf(Float::isFinite)?.coerceIn(0.25f, 4f) ?: 1f
        cursorWidth = width.takeIf(Float::isFinite)?.coerceIn(1f, 256f) ?: 24f
        cursorHeight = height.takeIf(Float::isFinite)?.coerceIn(1f, 256f) ?: 24f
        ready = true
        updatePageParameters()
        updateVisibility()
    }

    fun invalidateLayout() {
        cancelGesture()
        ready = false
        updateVisibility()
    }

    fun setPaused(value: Boolean) {
        if (value) cancelGesture()
        paused = value
        updateVisibility()
    }

    fun updateCursor(x: Float, y: Float) {
        cursorX = x
        cursorY = y
        invalidate()
    }

    private fun visibleAt(x: Float, y: Float): Boolean = ready && requestedVisible && !paused && active != null &&
        visibleRect.contains(x, y) && holes.none { it.contains(x, y) }

    fun accepts(x: Float, y: Float): Boolean = visibleAt(x, y) && inputOnlyHoles.none { it.contains(x, y) }

    fun pagePoint(x: Float, y: Float): Pair<Float, Float> = Pair(x - slot.left.toInt(), y - slot.top.toInt())

    private fun pageParameters() = LayoutParams(ceil(slot.width().toDouble()).toInt().coerceAtLeast(1),
        ceil(slot.height().toDouble()).toInt().coerceAtLeast(1)).apply {
        leftMargin = slot.left.toInt()
        topMargin = slot.top.toInt()
    }

    private fun updatePageParameters() {
        val page = active ?: return
        val expected = pageParameters()
        val current = page.layoutParams as? LayoutParams
        if (current == null || current.width != expected.width || current.height != expected.height ||
            current.leftMargin != expected.leftMargin || current.topMargin != expected.topMargin) {
            page.layoutParams = expected
        }
    }

    private fun updateVisibility() {
        visibility = if (ready && requestedVisible && active != null && !paused && !visibleRect.isEmpty) View.VISIBLE else View.INVISIBLE
        invalidate()
    }

    override fun dispatchDraw(canvas: Canvas) {
        if (!ready || !requestedVisible || paused) return
        val save = canvas.save()
        canvas.clipRect(visibleRect)
        holes.forEach { canvas.clipOutRect(it) }
        super.dispatchDraw(canvas)
        if (cursorEnabled && cursorVisible && visibleAt(cursorX, cursorY)) drawDesktopCursor(canvas)
        canvas.restoreToCount(save)
    }

    fun setCursorEnabled(enabled: Boolean) {
        if (cursorEnabled == enabled) return
        cursorEnabled = enabled
        invalidate()
    }

    private fun drawDesktopCursor(canvas: Canvas) {
        val bitmap = cursorBitmap(cursorKind)
        if (bitmap == null && cursorKind != "text") return
        val scale = cursorScale
        val width = cursorWidth * scale
        val height = cursorHeight * scale
        val save = canvas.save()
        canvas.translate(cursorX - cursorHotspotX * scale, cursorY - cursorHotspotY * scale)
        if (bitmap != null) {
            paint.style = Paint.Style.FILL
            paint.isFilterBitmap = true
            val arrowWidth = if (cursorKind == "progress") width * .75f else width
            val arrowHeight = if (cursorKind == "progress") height * .75f else height
            canvas.drawBitmap(bitmap, null, RectF(0f, 0f, arrowWidth, arrowHeight), paint)
            if (cursorKind == "progress") {
                val ring = RectF(width * .47f, height * .47f, width * .88f, height * .88f)
                paint.style = Paint.Style.STROKE
                paint.strokeCap = Paint.Cap.ROUND
                paint.strokeWidth = 3.5f * scale
                paint.color = android.graphics.Color.WHITE
                canvas.drawOval(ring, paint)
                paint.strokeWidth = 2f * scale
                paint.color = android.graphics.Color.rgb(196, 216, 244)
                canvas.drawOval(ring, paint)
                paint.color = android.graphics.Color.rgb(21, 86, 172)
                val rotation = (android.os.SystemClock.uptimeMillis() % 720L) * .5f
                canvas.drawArc(ring, rotation, 110f, false, paint)
                // This overlay is above the WebView: its busy animation needs
                // native frame invalidation even while the pointer is still.
                postInvalidateOnAnimation()
            }
        } else {
            val cx = width / 2f
            val stroke = (width * .08f).coerceAtLeast(1.5f)
            paint.style = Paint.Style.STROKE
            paint.strokeCap = Paint.Cap.SQUARE
            paint.strokeWidth = stroke * 2f
            paint.color = android.graphics.Color.BLACK
            canvas.drawLine(cx, 1f, cx, height - 1f, paint)
            canvas.drawLine(width * .25f, 1f, width * .75f, 1f, paint)
            canvas.drawLine(width * .25f, height - 1f, width * .75f, height - 1f, paint)
            paint.strokeWidth = stroke
            paint.color = android.graphics.Color.WHITE
            canvas.drawLine(cx, 1f, cx, height - 1f, paint)
            canvas.drawLine(width * .25f, 1f, width * .75f, 1f, paint)
            canvas.drawLine(width * .25f, height - 1f, width * .75f, height - 1f, paint)
        }
        canvas.restoreToCount(save)
    }

    private fun cursorBitmap(kind: String): android.graphics.Bitmap? {
        val asset = when (kind) {
            "default", "pointer" -> "xp-white-arrow.png"
            "move" -> "xp-move.png"
            "ns-resize" -> "xp-size-ns.png"
            "ew-resize" -> "xp-size-ew.png"
            "nwse-resize" -> "xp-size-nwse.png"
            "nesw-resize" -> "xp-size-nesw.png"
            "text" -> null
            else -> "xp-white-arrow.png"
        } ?: return null
        return cursorBitmaps.getOrPut(asset) {
            runCatching {
                context.assets.open("www/assets/cursors/$asset").use { stream ->
                    android.graphics.BitmapFactory.decodeStream(stream)
                }
            }.getOrNull()
        }
    }

    override fun dispatchTouchEvent(event: MotionEvent): Boolean {
        if (event.actionMasked == MotionEvent.ACTION_DOWN) {
            ownedTouch = false
            if ((trackpad && event.isFromSource(android.view.InputDevice.SOURCE_TOUCHSCREEN)) || !accepts(event.x, event.y)) return false
            gestureStarted = event.downTime
            active?.requestFocus()
            onFocus()
            ownedTouch = super.dispatchTouchEvent(event)
            return ownedTouch
        }
        if (!ownedTouch) return false
        super.dispatchTouchEvent(event)
        if (event.actionMasked == MotionEvent.ACTION_UP || event.actionMasked == MotionEvent.ACTION_CANCEL) ownedTouch = false
        return true
    }

    override fun dispatchGenericMotionEvent(event: MotionEvent): Boolean {
        if (!accepts(event.x, event.y)) return false
        return super.dispatchGenericMotionEvent(event)
    }

    private fun cancelGesture() {
        if (!ownedTouch) return
        val event = MotionEvent.obtain(gestureStarted, android.os.SystemClock.uptimeMillis(), MotionEvent.ACTION_CANCEL, 0f, 0f, 0)
        super.dispatchTouchEvent(event)
        event.recycle()
        ownedTouch = false
    }
}
