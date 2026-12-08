package com.winoid.desktop

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.Typeface
import android.graphics.text.LineBreaker
import android.text.Layout
import android.text.StaticLayout
import android.text.TextPaint
import android.text.TextUtils
import android.view.MotionEvent
import android.view.View
import com.anwindmusic.music.DesktopLyricsSnapshot
import org.json.JSONArray
import org.json.JSONObject
import java.util.LinkedHashMap
import kotlin.math.ceil
import kotlin.math.max
import kotlin.math.roundToInt

/** A transparent, input-free sibling. Only the backdrop paint uses the user's opacity. */
internal class NativeDesktopLyricsView(context: Context) : View(context) {
    internal data class TextBox(val rect: RectF, val size: Float, val lineHeight: Float, val align: String, val fontWeight: Int)
    internal data class Pill(val box: RectF, val clip: RectF, val kind: String, val index: Int,
                             val radius: Float, val primary: TextBox, val secondary: TextBox?)
    internal data class Geometry(val revision: Long, val visible: Boolean, val pills: List<Pill>,
                                 val holes: List<RectF>, val anchorX: Float, val anchorY: Float)
    private data class TextLayoutKey(val text: String, val width: Int, val size: Float, val lineHeight: Float,
                                    val align: String, val fontWeight: Int, val singleLine: Boolean)
    private data class CachedTextLayout(val paint: TextPaint, val layout: StaticLayout, val extra: Float)

    private var snapshot: DesktopLyricsSnapshot? = null
    private var revision = -1L
    private var displayedSnapshot: DesktopLyricsSnapshot? = null
    private var displayedRevision = -1L
    private var karaoke = false
    private var displayedKaraoke = false
    private var geometry: Geometry? = null
    private var paused = false
    private var focused = true
    private val dragPosition = NativeLyricsDragPosition()
    private val backdrop = Paint(Paint.ANTI_ALIAS_FLAG)
    private val textLayouts = object : LinkedHashMap<TextLayoutKey, CachedTextLayout>(32, 0.75f, true) {
        override fun removeEldestEntry(eldest: MutableMap.MutableEntry<TextLayoutKey, CachedTextLayout>?): Boolean = size > 64
    }

    init {
        setWillNotDraw(false)
        isClickable = false
        isFocusable = false
        importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO
        // The trusted desktop retains the accessible text and drag targets.
        visibility = INVISIBLE
    }

    fun setSnapshot(value: DesktopLyricsSnapshot, revision: Long, ktv: Boolean) {
        snapshot = value
        this.revision = revision
        karaoke = ktv
        if (!value.enabled) {
            displayedSnapshot = null
            displayedRevision = -1L
            displayedKaraoke = false
            geometry = null
        } else if (geometry?.revision == revision) {
            displayedSnapshot = value
            displayedRevision = revision
            displayedKaraoke = ktv
        }
        updateVisibility()
    }

    fun moveTo(x: Float, y: Float) {
        if (geometry == null) return
        dragPosition.moveTo(x, y)
        postInvalidateOnAnimation()
    }

    fun applyGeometry(value: Geometry?) {
        if (value == null || !value.visible) {
            geometry = value
            dragPosition.clear()
            updateVisibility()
            return
        }
        if (value.revision == revision) {
            displayedSnapshot = snapshot
            displayedRevision = revision
            displayedKaraoke = karaoke
            geometry = value
            dragPosition.applyLayout(value.anchorX, value.anchorY)
        } else if (value.revision == displayedRevision) {
            geometry = value
            dragPosition.applyLayout(value.anchorX, value.anchorY)
        }
        updateVisibility()
    }

    fun invalidateLayout() { geometry = null; dragPosition.clear(); updateVisibility() }
    fun setPaused(value: Boolean) {
        paused = value
        if (value) { geometry = null; dragPosition.clear() }
        updateVisibility()
    }
    fun setWindowFocused(value: Boolean) {
        focused = value
        if (!value) { geometry = null; dragPosition.clear() }
        updateVisibility()
    }
    fun clear() {
        snapshot = null
        revision = -1L
        displayedSnapshot = null
        displayedRevision = -1L
        geometry = null
        karaoke = false
        displayedKaraoke = false
        dragPosition.clear()
        updateVisibility()
    }

    private fun updateVisibility() {
        val layout = geometry
        val data = displayedSnapshot
        visibility = if (!paused && focused && data?.enabled == true && layout?.visible == true &&
            layout.revision == displayedRevision && layout.pills.isNotEmpty()) VISIBLE else INVISIBLE
        invalidate()
    }

    override fun onTouchEvent(event: MotionEvent): Boolean = false

    override fun onDraw(canvas: Canvas) {
        val data = displayedSnapshot ?: return
        val layout = geometry ?: return
        if (visibility != VISIBLE || paused || !focused || !data.enabled || !layout.visible ||
            layout.revision != displayedRevision) return
        val rootSave = canvas.save()
        canvas.clipRect(0f, 0f, width.toFloat(), height.toFloat())
        layout.holes.forEach { canvas.clipOutRect(it) }
        canvas.translate(dragPosition.offsetX, dragPosition.offsetY)
        val mainColor = runCatching { Color.parseColor(data.color) }.getOrDefault(Color.WHITE)
        val contextColor = runCatching { Color.parseColor(data.contextColor) }.getOrDefault(Color.rgb(213, 213, 222))
        for (pill in layout.pills) {
            val save = canvas.save()
            canvas.clipRect(pill.clip)
            backdrop.color = Color.argb((data.opacity.coerceIn(0f, 1f) * 255).roundToInt(), 16, 16, 24)
            if (Color.alpha(backdrop.color) > 0) canvas.drawRoundRect(pill.box, pill.radius, pill.radius, backdrop)
            val row = data.lines.getOrNull(pill.index)
            val text = when (pill.kind) {
                "row" -> row?.text.orEmpty()
                "status" -> listOf(data.status, data.title).filter(String::isNotBlank).joinToString(" · ")
                "translation" -> data.translation
                "next" -> data.next
                else -> data.text
            }
            val context = pill.kind == "row" && row?.active != true
            val secondary = pill.kind in setOf("status", "translation", "next")
            val color = when {
                secondary -> contextColor
                context -> contextColor
                else -> mainColor
            }
            val progress = if (pill.kind == "row" && row?.active == true && displayedKaraoke) row.progress else null
            drawText(canvas, text, pill.primary, color, pill.kind == "status", progress, contextColor)
            pill.secondary?.let { drawText(canvas, row?.translation.orEmpty(), it, contextColor, false, null) }
            canvas.restoreToCount(save)
        }
        canvas.restoreToCount(rootSave)
    }

    private fun drawText(canvas: Canvas, text: String, box: TextBox, color: Int,
                         singleLine: Boolean, progress: Float?, unfilledColor: Int? = null) {
        if (text.isEmpty() || box.rect.isEmpty) return
        val width = ceil(box.rect.width().toDouble()).toInt().coerceAtLeast(1)
        val key = TextLayoutKey(text, width, box.size, box.lineHeight, box.align, box.fontWeight, singleLine)
        val cached = textLayouts[key] ?: run {
            val typeface = if (android.os.Build.VERSION.SDK_INT >= 28) {
                Typeface.create(Typeface.create("sans-serif", Typeface.NORMAL), box.fontWeight.coerceIn(100, 900), false)
            } else when {
                box.fontWeight >= 600 -> Typeface.create("sans-serif", Typeface.BOLD)
                box.fontWeight >= 500 -> Typeface.create("sans-serif-medium", Typeface.NORMAL)
                else -> Typeface.create("sans-serif", Typeface.NORMAL)
            }
            val paint = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
                textSize = box.size
                this.typeface = typeface
            }
            val alignment = when (box.align) { "left", "start" -> Layout.Alignment.ALIGN_NORMAL
                "right", "end" -> Layout.Alignment.ALIGN_OPPOSITE; else -> Layout.Alignment.ALIGN_CENTER }
            val metrics = paint.fontMetrics
            val extra = box.lineHeight - (metrics.descent - metrics.ascent)
            val builder = StaticLayout.Builder.obtain(text, 0, text.length, paint, width)
                .setAlignment(alignment).setIncludePad(false).setLineSpacing(extra, 1f)
                .setBreakStrategy(LineBreaker.BREAK_STRATEGY_SIMPLE)
            if (singleLine) builder.setMaxLines(1).setEllipsize(TextUtils.TruncateAt.END)
            CachedTextLayout(paint, builder.build(), extra).also { textLayouts[key] = it }
        }
        val paint = cached.paint
        val paragraph = cached.layout
        val extra = cached.extra
        val save = canvas.save()
        canvas.clipRect(box.rect)
        canvas.translate(box.rect.left, box.rect.top + max(0f, extra / 2f))
        paint.style = Paint.Style.STROKE
        paint.strokeJoin = Paint.Join.ROUND
        paint.strokeWidth = max(1.5f, box.size / 14f)
        paint.color = Color.BLACK
        paragraph.draw(canvas)
        paint.style = Paint.Style.FILL
        paint.color = if (progress == null) color else (unfilledColor ?: color)
        paragraph.draw(canvas)
        if (progress != null && progress > 0f) {
            val fillSave = canvas.save()
            canvas.clipRect(0f, 0f, box.rect.width() * progress.coerceIn(0f, 1f), paragraph.height.toFloat())
            paint.color = color
            paragraph.draw(canvas)
            canvas.restoreToCount(fillSave)
        }
        canvas.restoreToCount(save)
    }

    companion object {
        /** Numeric arrays keep the bounded 15-row handoff inside the musicLayout 16 KiB budget. */
        fun parseGeometry(json: JSONObject?, width: Double, height: Double, factor: Float,
                          offsetX: Float, offsetY: Float): Geometry? {
            if (json == null) return null
            fun number(a: JSONArray, index: Int): Double = a.optDouble(index, Double.NaN).also { require(it.isFinite()) { "invalid_layout" } }
            fun rect(a: JSONArray?): RectF {
                require(a != null && a.length() == 4) { "invalid_layout" }
                val x = number(a, 0); val y = number(a, 1); val w = number(a, 2); val h = number(a, 3)
                require(x in -width..width * 2 && y in -height..height * 2 && w in 0.0..width * 2 && h in 0.0..height * 2) { "invalid_layout" }
                return RectF((x * factor + offsetX).toFloat(), (y * factor + offsetY).toFloat(),
                    ((x + w) * factor + offsetX).toFloat(), ((y + h) * factor + offsetY).toFloat())
            }
            fun text(a: JSONArray?): TextBox? {
                if (a == null) return null
                require(a.length() == 8) { "invalid_layout" }
                val size = number(a, 4); val lineHeight = number(a, 5); val fontWeight = number(a, 7)
                require(size in 1.0..1024.0 && lineHeight in 1.0..2048.0 && fontWeight in 100.0..900.0 && fontWeight % 1.0 == 0.0) { "invalid_layout" }
                val align = a.optString(6)
                require(align in setOf("left", "right", "center", "start", "end")) { "invalid_layout" }
                return TextBox(rect(JSONArray().put(number(a, 0)).put(number(a, 1)).put(number(a, 2)).put(number(a, 3))),
                    size.toFloat() * factor, lineHeight.toFloat() * factor, align, fontWeight.toInt())
            }
            val revision = json.optDouble("revision", Double.NaN)
            require(revision.isFinite() && revision in 0.0..9007199254740991.0 && revision % 1.0 == 0.0 && json.opt("visible") is Boolean) { "invalid_layout" }
            val pills = json.optJSONArray("pills") ?: throw IllegalArgumentException("invalid_layout")
            val holes = json.optJSONArray("holes") ?: throw IllegalArgumentException("invalid_layout")
            require(pills.length() <= 18 && holes.length() <= 48) { "invalid_layout" }
            return Geometry(revision.toLong(), json.optBoolean("visible"), (0 until pills.length()).map { i ->
                val p = pills.optJSONObject(i) ?: throw IllegalArgumentException("invalid_layout")
                val kind = p.optString("kind"); val index = p.optInt("index", -1)
                val radius = p.optDouble("radius", Double.NaN)
                require(kind in setOf("row", "status", "translation", "next", "line") && index in 0..14 && radius.isFinite() && radius in 0.0..1024.0) { "invalid_layout" }
                Pill(rect(p.optJSONArray("box")), rect(p.optJSONArray("clip")), kind, index, radius.toFloat() * factor,
                    text(p.optJSONArray("primary")) ?: throw IllegalArgumentException("invalid_layout"), text(p.optJSONArray("secondary")))
            }, (0 until holes.length()).map { rect(holes.optJSONArray(it)) },
                (number(json.optJSONArray("anchor") ?: throw IllegalArgumentException("invalid_layout"), 0) * factor + offsetX).toFloat(),
                (number(json.optJSONArray("anchor") ?: throw IllegalArgumentException("invalid_layout"), 1) * factor + offsetY).toFloat())
        }
    }
}
