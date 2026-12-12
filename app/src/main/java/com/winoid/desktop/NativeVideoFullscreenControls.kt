package com.winoid.desktop

import android.content.res.ColorStateList
import android.graphics.Color
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF
import android.graphics.drawable.ColorDrawable
import android.graphics.drawable.Drawable
import android.graphics.drawable.GradientDrawable
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.text.InputFilter
import android.text.InputType
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.view.inputmethod.EditorInfo
import android.widget.BaseAdapter
import android.widget.Button
import android.widget.CheckBox
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.HorizontalScrollView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.SeekBar
import android.widget.Spinner
import android.widget.TextView
import androidx.activity.ComponentActivity
import org.json.JSONObject
import java.util.Locale
import kotlin.math.roundToInt
import kotlin.math.roundToLong

/** Fullscreen-only controls. Empty parts of [view] deliberately do not consume video touches. */
internal class NativeVideoFullscreenControls(
    private val activity: ComponentActivity,
    private val onAction: (String, JSONObject) -> Unit
) {
    val view = object : FrameLayout(activity) {
        override fun dispatchTouchEvent(event: MotionEvent): Boolean {
            if (event.actionMasked == MotionEvent.ACTION_DOWN) { touchInProgress = true; resetHideTimer() }
            val handled = super.dispatchTouchEvent(event)
            if (event.actionMasked == MotionEvent.ACTION_UP || event.actionMasked == MotionEvent.ACTION_CANCEL) {
                touchInProgress = false; resetHideTimer()
            }
            return handled
        }
    }.apply {
        layoutParams = FrameLayout.LayoutParams(-1, -1)
        setBackgroundColor(Color.TRANSPARENT)
        isClickable = false
        isFocusable = false
        visibility = View.GONE
    }

    private var active = false
    private var disposed = false
    private val ui = Handler(Looper.getMainLooper())
    private var touchInProgress = false
    private val hideControls = Runnable {
        if (active && !disposed && !touchInProgress && !scrubbing && changingSliders.isEmpty() &&
            !snapshot.optBoolean("locked") && panel.visibility != View.VISIBLE) view.visibility = View.GONE
    }
    private var syncing = false
    private var scrubbing = false
    private var snapshot = JSONObject()
    private var draftA = -1L
    private var choosingB = false
    private var currentItem = ""
    private val changingSliders = mutableSetOf<SeekBar>()
    private val enabledViews = mutableListOf<Pair<View, (JSONObject) -> Boolean>>()
    private val optionChecks = mutableListOf<Pair<String, CheckBox>>()
    private val optionSliders = mutableListOf<SliderBinding>()
    private val optionEditors = mutableListOf<Pair<String, EditText>>()
    private val choices = mutableListOf<ChoiceBinding>()
    private val trackChoices = mutableListOf<TrackBinding>()
    private val white = ColorStateList(
        arrayOf(intArrayOf(android.R.attr.state_enabled), intArrayOf()),
        intArrayOf(Color.WHITE, 0x80FFFFFF.toInt())
    )
    private val top = LinearLayout(activity).apply {
        orientation = LinearLayout.HORIZONTAL
        gravity = Gravity.CENTER_VERTICAL
        setPadding(dp(4), dp(2), dp(4), dp(2))
        setBackgroundColor(PANEL_COLOR)
    }
    private val bottom = LinearLayout(activity).apply {
        orientation = LinearLayout.VERTICAL
        setPadding(dp(8), dp(2), dp(8), dp(4))
        setBackgroundColor(PANEL_COLOR)
    }
    private val settingsContent = LinearLayout(activity).apply {
        orientation = LinearLayout.VERTICAL
        setPadding(dp(14), dp(10), dp(14), dp(12))
    }
    private val panel = ScrollView(activity).apply {
        setBackgroundColor(PANEL_COLOR)
        isFillViewport = false
        isClickable = true
        visibility = View.GONE
        addView(settingsContent, FrameLayout.LayoutParams(-1, -2))
    }
    private val time = label("00:00 / 00:00", 12f)
    private val seek = SeekBar(activity).apply {
        max = SEEK_STEPS
        progressTintList = ColorStateList.valueOf(Color.WHITE)
        thumbTintList = ColorStateList.valueOf(Color.WHITE)
        contentDescription = text("播放进度", "Playback position")
    }
    private val info = label("", 12f)
    private lateinit var play: Button
    private lateinit var lock: Button
    private lateinit var loopB: Button
    private val sizeListener = View.OnLayoutChangeListener { _, left, _, right, _, _, _, _, _ ->
        val params = panel.layoutParams as FrameLayout.LayoutParams
        val width = minOf(dp(340), (right - left - dp(24)).coerceAtLeast(1))
        if (params.width != width) { params.width = width; panel.layoutParams = params }
    }

    private data class SliderBinding(
        val seek: SeekBar,
        val value: TextView,
        val read: (JSONObject) -> Int,
        val format: (Int) -> String
    )
    private class ChoiceBinding(
        val spinner: Spinner,
        val values: MutableList<String>,
        val names: MutableList<String>,
        val read: (JSONObject) -> String
    ) {
        var suppressSelection: Int? = null
    }
    private data class TrackBinding(val choice: ChoiceBinding, val array: String, val subtitle: Boolean)

    init {
        view.addView(top, FrameLayout.LayoutParams(-2, -2, Gravity.TOP or Gravity.END).apply {
            topMargin = dp(10); rightMargin = dp(10)
        })
        view.addView(bottom, FrameLayout.LayoutParams(-1, -2, Gravity.BOTTOM))
        view.addView(panel, FrameLayout.LayoutParams(dp(340), -1, Gravity.END).apply {
            topMargin = dp(62); bottomMargin = dp(112); rightMargin = dp(10)
        })
        view.addOnLayoutChangeListener(sizeListener)
        actionButton(top, text("退出全屏", "Exit fullscreen"), "exitFullscreen")
        lock = button(top, text("锁定", "Lock"), "lock") {
            dispatch("lock", JSONObject().put("locked", !snapshot.optBoolean("locked")))
        }
        enabledViews += lock to { true }

        val progressRow = LinearLayout(activity).apply {
            orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL
        }
        progressRow.addView(seek, LinearLayout.LayoutParams(0, dp(44), 1f))
        progressRow.addView(time, LinearLayout.LayoutParams(-2, -2).apply { rightMargin = dp(6) })
        bottom.addView(progressRow, LinearLayout.LayoutParams(-1, -2))
        enabledViews += seek to { it.optBoolean("ready") && it.optLong("durationMs") > 0 }
        seek.setOnSeekBarChangeListener(object : SeekBar.OnSeekBarChangeListener {
            override fun onStartTrackingTouch(seekBar: SeekBar) { scrubbing = true }
            override fun onProgressChanged(seekBar: SeekBar, progress: Int, fromUser: Boolean) {
                if (fromUser) updateClock(seekPosition(progress))
            }
            override fun onStopTrackingTouch(seekBar: SeekBar) {
                scrubbing = false
                dispatch("seek", JSONObject().put("positionMs", seekPosition(seekBar.progress)))
            }
        })
        val transportScroll = HorizontalScrollView(activity).apply { isHorizontalScrollBarEnabled = false }
        val transport = LinearLayout(activity).apply {
            orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL
        }
        transportScroll.addView(transport, FrameLayout.LayoutParams(-2, -2))
        bottom.addView(transportScroll, LinearLayout.LayoutParams(-1, -2))
        actionButton(transport, text("上一项", "Previous"), "previous") { it.optJSONArray("playlist")?.length()?.let { n -> n > 1 } == true }
        play = button(transport, text("播放", "Play"), "play") { dispatch(if (snapshot.optBoolean("playing")) "pause" else "play") }
        enabledViews += play to { it.optBoolean("ready") || hasItem(it) && it.optString("status") in setOf("paused", "ended", "stopped", "error") }
        actionButton(transport, text("停止", "Stop"), "stop", ::hasItem)
        actionButton(transport, text("下一项", "Next"), "next") { it.optJSONArray("playlist")?.length()?.let { n -> n > 1 } == true }
        val settings = button(transport, text("设置", "Settings"), "settings") { panel.visibility = if (panel.visibility == View.VISIBLE) View.GONE else View.VISIBLE }
        enabledViews += settings to { true }

        header(text("播放与画面", "Playback and display"))
        optionSlider(text("速度", "Speed"), "rate", 15,
            { (((it.optDouble("rate", 1.0) - .25) / .25).roundToInt()).coerceIn(0, 15) },
            { .25 + it * .25 }, { String.format(Locale.ROOT, "%.2f×", .25 + it * .25) })
        optionChoice(text("画面比例", "Aspect ratio"), "aspect", listOf("fit", "fill", "16:9", "4:3", "original"),
            listOf(text("适应", "Fit"), text("填满裁剪", "Fill / crop"), "16:9", "4:3", text("原始大小", "Original")), "fit")
        optionSlider(text("亮度", "Brightness"), "brightness", 95,
            { ((it.optDouble("brightness", .7) * 100).roundToInt() - 5).coerceIn(0, 95) },
            { (it + 5) / 100.0 }, { "${it + 5}%" })
        optionChoice(text("循环", "Repeat"), "repeat", listOf("off", "one", "all"),
            listOf(text("关闭", "Off"), text("单项", "One"), text("列表", "All")), "off")
        optionCheck(text("随机播放", "Shuffle"), "shuffle")
        optionCheck(text("记住播放位置", "Remember position"), "resume", true)
        optionCheck(text("后台保留音频", "Keep audio in background"), "backgroundAudio")
        settingsContent.addView(label(text("后台音频仅在应用进程存活时继续。", "Background audio continues while the app process survives."), 12f))

        header(text("音频", "Audio"))
        optionSlider(text("音量", "Volume"), "volume", 100,
            { it.optInt("volume", 100).coerceIn(0, 100) }, { it }, { "$it%" })
        optionCheck(text("静音", "Mute"), "muted")
        trackChoice(text("音轨", "Audio track"), "audioTracks", "audioTrack", "audioTrack", false)
        header(text("字幕", "Subtitles"))
        trackChoice(text("字幕轨", "Subtitle track"), "subtitleTracks", "subtitleTrack", "subtitleTrack", true)
        actionButton(settingsContent, text("载入外挂字幕…", "Load external subtitles…"), "pickSubtitle") { it.optBoolean("ready") }
        optionEditor(text("外挂字幕延迟（毫秒，仅 SRT/VTT）", "External subtitle delay (ms, SRT/VTT only)"), "subtitleDelayMs", "0", true) { raw ->
            raw.toLongOrNull()?.takeIf { it in -600000L..600000L }
        }
        settingsContent.addView(label(text("正值推后、负值提前；仅作用于外挂 SRT/VTT，不调整内嵌字幕。范围 ±600000 毫秒。", "Positive values delay and negative values advance external SRT/VTT only; embedded tracks are unchanged. Range ±600000 ms."), 12f))
        optionSlider(text("字幕字号", "Subtitle size"), "subtitleSize", 48,
            { (it.optInt("subtitleSize", 24) - 12).coerceIn(0, 48) }, { it + 12 }, { (it + 12).toString() })
        optionEditor(text("字幕颜色（#RRGGBB）", "Subtitle color (#RRGGBB)"), "subtitleColor", "#FFFFFF", false) { raw ->
            raw.takeIf { Regex("#[0-9a-fA-F]{6}").matches(it) }?.uppercase(Locale.ROOT)
        }
        optionChoice(text("外挂字幕编码", "External subtitle encoding"), "subtitleEncoding",
            listOf("UTF-8", "GB18030", "Big5", "windows-1252", "UTF-16"),
            listOf("UTF-8", "GB18030", "Big5", "windows-1252", "UTF-16"), "UTF-8")

        header(text("睡眠定时", "Sleep timer"))
        val sleepButtons = horizontalRow()
        for (minutes in listOf(15, 30, 0)) {
            val b = button(sleepButtons, if (minutes == 0) text("关闭", "Off") else "$minutes " + text("分钟", "min"), "timer") {
                dispatch("setSleep", JSONObject().put("minutes", minutes))
            }
            enabledViews += b to { true }
        }
        header(text("A–B 循环", "A–B repeat"))
        val loopButtons = horizontalRow()
        val a = button(loopButtons, text("设 A 点", "Set A"), "markerA") {
            draftA = snapshot.optLong("positionMs", 0).coerceAtLeast(0)
            choosingB = true
            updateLoopInfo(); refreshEnabled()
        }
        enabledViews += a to { it.optBoolean("ready") }
        loopB = button(loopButtons, text("设 B 点", "Set B"), "markerB") {
            val b = snapshot.optLong("positionMs", 0)
            if (draftA >= 0 && b > draftA) {
                choosingB = false
                dispatch("setLoop", JSONObject().put("aMs", draftA).put("bMs", b))
            } else info.text = text("B 点必须晚于 A 点。", "Point B must be after A.")
        }
        enabledViews += loopB to { it.optBoolean("ready") && draftA >= 0 }
        val clear = button(loopButtons, text("清除", "Clear"), "clear") {
            draftA = -1
            choosingB = false
            dispatch("setLoop", JSONObject().put("aMs", -1).put("bMs", -1))
            updateLoopInfo(); refreshEnabled()
        }
        enabledViews += clear to { draftA >= 0 || it.optJSONObject("loop")?.optLong("aMs", -1)?.let { aMs -> aMs >= 0 } == true }
        settingsContent.addView(info, LinearLayout.LayoutParams(-1, -2).apply { topMargin = dp(8) })
        refreshEnabled()
    }

    /** Does not reveal controls during normal playback; locking always keeps an unlock target visible. */
    fun update(state: JSONObject) {
        if (disposed) return
        val wasLocked = snapshot.optBoolean("locked")
        snapshot = JSONObject(state.toString())
        syncing = true
        try {
            val key = "${state.optInt("playlistIndex", -1)}:${state.optString("name")}"
            if (key != currentItem) { currentItem = key; draftA = -1; choosingB = false }
            val a = state.optJSONObject("loop")?.optLong("aMs", -1) ?: -1
            if (a >= 0 && !choosingB) draftA = a
            val options = state.optJSONObject("options") ?: JSONObject()
            for ((keyName, checkbox) in optionChecks) checkbox.isChecked = options.optBoolean(keyName, keyName == "resume")
            for ((keyName, editor) in optionEditors) if (!editor.hasFocus()) {
                val fallback = if (keyName == "subtitleColor") "#FFFFFF" else "0"
                editor.setText(options.opt(keyName)?.toString() ?: fallback)
            }
            for (binding in optionSliders) if (binding.seek !in changingSliders) {
                val value = binding.read(options).coerceIn(0, binding.seek.max)
                binding.seek.progress = value; binding.value.text = binding.format(value)
            }
            for (binding in trackChoices) updateTracks(binding)
            for (choice in choices) {
                val index = choice.values.indexOf(choice.read(snapshot)).coerceAtLeast(0)
                if (choice.spinner.selectedItemPosition != index) {
                    choice.suppressSelection = index; choice.spinner.setSelection(index, false)
                }
            }
            play.text = if (state.optBoolean("playing")) text("暂停", "Pause") else text("播放", "Play")
            setButtonIcon(play, if (state.optBoolean("playing")) "pause" else "play")
            lock.text = if (state.optBoolean("locked")) text("解锁", "Unlock") else text("锁定", "Lock")
            setButtonIcon(lock, if (state.optBoolean("locked")) "unlock" else "lock")
            lock.isSelected = state.optBoolean("locked")
            if (!scrubbing) {
                val duration = duration()
                seek.progress = if (duration > 0) ((state.optLong("positionMs").coerceIn(0, duration).toDouble() / duration) * SEEK_STEPS).roundToInt() else 0
                updateClock(state.optLong("positionMs", 0))
            }
            updateLoopInfo()
            if (state.optBoolean("locked")) {
                panel.visibility = View.GONE
                if (active) view.visibility = View.VISIBLE
            }
            bottom.visibility = if (state.optBoolean("locked")) View.GONE else View.VISIBLE
            refreshEnabled()
            if (snapshot.optBoolean("locked")) ui.removeCallbacks(hideControls)
            else if (wasLocked) resetHideTimer()
        } finally { syncing = false }
    }

    /** Enabling starts hidden; a video tap should call [toggle] to reveal the controls. */
    fun setEnabled(enabled: Boolean) {
        if (disposed) return
        val changed = active != enabled
        active = enabled
        view.isEnabled = enabled
        if (!enabled || changed) { view.visibility = View.GONE; panel.visibility = View.GONE }
        if (enabled && snapshot.optBoolean("locked")) view.visibility = View.VISIBLE
        if (!enabled) { scrubbing = false; touchInProgress = false; changingSliders.clear() }
        refreshEnabled()
        if (!enabled || changed) ui.removeCallbacks(hideControls)
    }

    fun toggle() {
        if (!active || disposed) return
        if (snapshot.optBoolean("locked")) {
            view.visibility = View.VISIBLE
            panel.visibility = View.GONE
        } else {
            view.visibility = if (view.visibility == View.VISIBLE) View.GONE else View.VISIBLE
            if (view.visibility == View.GONE) panel.visibility = View.GONE
        }
        resetHideTimer()
    }

    /** Coordinates are relative to the fullscreen page containing [view]. */
    fun clickAt(x: Float, y: Float): Boolean {
        if (!active || disposed || view.visibility != View.VISIBLE || !x.isFinite() || !y.isFinite()) return false
        val localX = x - view.left
        val localY = y - view.top
        if (!hitsControl(view, localX, localY)) return false
        val downTime = SystemClock.uptimeMillis()
        val down = MotionEvent.obtain(downTime, downTime, MotionEvent.ACTION_DOWN, localX, localY, 0)
        val up = MotionEvent.obtain(downTime, downTime + 1, MotionEvent.ACTION_UP, localX, localY, 0)
        try {
            view.dispatchTouchEvent(down)
            view.dispatchTouchEvent(up)
        } finally { down.recycle(); up.recycle() }
        resetHideTimer()
        return true
    }

    private fun hitsControl(node: View, x: Float, y: Float): Boolean {
        if (node.visibility != View.VISIBLE || !node.isEnabled || x < 0 || y < 0 || x >= node.width || y >= node.height) return false
        if (node is ViewGroup) for (index in node.childCount - 1 downTo 0) {
            val child = node.getChildAt(index)
            if (hitsControl(child, x + node.scrollX - child.left - child.translationX, y + node.scrollY - child.top - child.translationY)) return true
        }
        return node is Button || node is Spinner || node is SeekBar || node is EditText
    }

    private fun resetHideTimer() {
        ui.removeCallbacks(hideControls)
        if (active && !disposed && view.visibility == View.VISIBLE && !snapshot.optBoolean("locked") &&
            panel.visibility != View.VISIBLE && !touchInProgress && !scrubbing && changingSliders.isEmpty()) ui.postDelayed(hideControls, 3000)
    }

    fun dispose() {
        if (disposed) return
        setEnabled(false)
        disposed = true
        view.removeOnLayoutChangeListener(sizeListener)
        seek.setOnSeekBarChangeListener(null)
        optionSliders.forEach { it.seek.setOnSeekBarChangeListener(null) }
        choices.forEach { it.spinner.onItemSelectedListener = null }
        optionChecks.forEach { it.second.setOnCheckedChangeListener(null) }
        optionEditors.forEach { it.second.setOnEditorActionListener(null) }
        enabledViews.forEach { it.first.setOnClickListener(null) }
        (view.parent as? ViewGroup)?.removeView(view)
        view.removeAllViews()
        enabledViews.clear(); optionChecks.clear(); optionSliders.clear(); optionEditors.clear(); choices.clear(); trackChoices.clear()
    }

    private fun setButtonIcon(button: Button, iconKey: String) {
        button.setCompoundDrawablesRelativeWithIntrinsicBounds(VideoOptionIcon(activity, iconKey, dp(18)), null, null, null)
        button.compoundDrawablePadding = dp(6)
        button.contentDescription = button.text
    }
    private fun iconForAction(action: String): String = when (action) {
        "exitFullscreen" -> "fullscreenExit"
        "previous" -> "previous"
        "stop" -> "stop"
        "next" -> "next"
        "pickSubtitle" -> "subtitleFile"
        else -> "settings"
    }
    private fun optionIcon(key: String): String = when (key) {
        "rate" -> "speed"
        "aspect" -> "aspect"
        "brightness" -> "brightness"
        "repeat" -> "repeat"
        "shuffle" -> "shuffle"
        "resume" -> "resume"
        "backgroundAudio" -> "audio"
        "volume" -> "volume"
        "muted" -> "mute"
        "audioTrack" -> "audio"
        "subtitleTrack", "subtitleEncoding", "subtitleDelayMs", "subtitleSize", "subtitleColor" -> "subtitles"
        "subtitle" -> "subtitles"
        else -> "settings"
    }
    private fun dispatch(action: String, fields: JSONObject = JSONObject()) {
        if (!active || disposed || snapshot.optBoolean("locked") && action != "lock") return
        resetHideTimer()
        onAction(action, fields)
    }

    private fun configure(key: String, value: Any) = dispatch("configure", JSONObject().put("options", JSONObject().put(key, value)))
    private fun hasItem(state: JSONObject): Boolean = state.optBoolean("ready") || (state.optJSONArray("playlist")?.length() ?: 0) > 0
    private fun duration(): Long = snapshot.optLong("durationMs", 0).coerceAtLeast(0)
    private fun seekPosition(progress: Int): Long = (progress.coerceIn(0, SEEK_STEPS).toDouble() / SEEK_STEPS * duration()).roundToLong().coerceIn(0, duration())
    private fun updateClock(position: Long) { time.text = "${formatTime(position)} / ${formatTime(duration())}" }
    private fun updateLoopInfo() {
        val loop = snapshot.optJSONObject("loop")
        val a = loop?.optLong("aMs", -1) ?: -1
        val b = loop?.optLong("bMs", -1) ?: -1
        val loopText = if (choosingB && draftA >= 0) "A ${formatTime(draftA)} · " + text("请设置 B 点", "Set point B") else if (a >= 0 && b > a) "A ${formatTime(a)} → B ${formatTime(b)}" else if (draftA >= 0) "A ${formatTime(draftA)} · " + text("请设置 B 点", "Set point B") else text("未启用 A–B 循环", "A–B repeat is off")
        val remaining = snapshot.optLong("sleepRemainingMs", 0)
        info.text = loopText + if (remaining > 0) "\n" + text("睡眠剩余 ", "Sleep remaining ") + formatTime(remaining) else ""
    }
    private fun refreshEnabled() {
        val unlocked = !snapshot.optBoolean("locked")
        for ((node, predicate) in enabledViews) node.isEnabled = active && !disposed && (node === lock || unlocked) && predicate(snapshot)
    }

    private fun actionButton(parent: LinearLayout, title: String, action: String, allowed: (JSONObject) -> Boolean = { true }): Button =
        button(parent, title, iconForAction(action)) { dispatch(action) }.also { enabledViews += it to allowed }

    private fun button(parent: LinearLayout, title: String, iconKey: String? = null, action: () -> Unit): Button = Button(activity).apply {
        text = title; textSize = 14f; isAllCaps = false
        if (iconKey != null) {
            setCompoundDrawablesRelativeWithIntrinsicBounds(VideoOptionIcon(activity, iconKey, dp(18)), null, null, null)
            compoundDrawablePadding = dp(6)
            contentDescription = title
        }
        setTextColor(white); minWidth = 0; minimumWidth = 0; minHeight = dp(44); minimumHeight = dp(44)
        setPadding(dp(10), dp(4), dp(10), dp(4))
        background = GradientDrawable().apply { cornerRadius = dp(4).toFloat(); setColor(0x20FFFFFF); setStroke(dp(1), 0x40FFFFFF) }
        setOnClickListener { action(); resetHideTimer() }
        parent.addView(this, LinearLayout.LayoutParams(-2, -2).apply { marginEnd = dp(4); topMargin = dp(2); bottomMargin = dp(2) })
    }

    private fun label(title: String, size: Float = 14f, iconKey: String? = null): TextView = TextView(activity).apply {
        text = title; textSize = size; setTextColor(Color.WHITE); gravity = Gravity.CENTER_VERTICAL
        if (iconKey != null) {
            setCompoundDrawablesRelativeWithIntrinsicBounds(VideoOptionIcon(activity, iconKey, dp(if (size >= 16f) 18 else 16)), null, null, null)
            compoundDrawablePadding = dp(7)
        }
    }
    private fun header(title: String) {
        val key = when {
            title == text("播放与画面", "Playback and display") -> "video"
            title == text("音频", "Audio") -> "audio"
            title == text("字幕", "Subtitles") -> "subtitles"
            title == text("睡眠定时", "Sleep timer") -> "timer"
            else -> "repeat"
        }
        settingsContent.addView(label(title, 16f, key), LinearLayout.LayoutParams(-1, -2).apply { topMargin = dp(14); bottomMargin = dp(8) })
    }
    private fun horizontalRow(): LinearLayout {
        val scroll = HorizontalScrollView(activity).apply { isHorizontalScrollBarEnabled = false }
        val row = LinearLayout(activity).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL }
        scroll.addView(row, FrameLayout.LayoutParams(-2, -2))
        settingsContent.addView(scroll, LinearLayout.LayoutParams(-1, -2))
        return row
    }
    private fun optionCheck(title: String, key: String, default: Boolean = false) {
        val checkbox = CheckBox(activity).apply {
            text = title; textSize = 14f; setTextColor(white); buttonTintList = white
            setCompoundDrawablesRelativeWithIntrinsicBounds(VideoOptionIcon(activity, optionIcon(key), dp(16)), null, null, null)
            compoundDrawablePadding = dp(7)
            minHeight = dp(44); isChecked = default
            setOnCheckedChangeListener { _, checked -> if (!syncing) configure(key, checked) }
        }
        settingsContent.addView(checkbox, LinearLayout.LayoutParams(-1, -2))
        optionChecks += key to checkbox; enabledViews += checkbox to { true }
    }
    private fun optionSlider(title: String, key: String, max: Int, read: (JSONObject) -> Int, value: (Int) -> Number, format: (Int) -> String) {
        val row = LinearLayout(activity).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL }
        val iconKey = optionIcon(key)
        val valueLabel = label("", iconKey = null)
        row.addView(label(title, iconKey = iconKey), LinearLayout.LayoutParams(0, -2, 1f)); row.addView(valueLabel)
        settingsContent.addView(row, LinearLayout.LayoutParams(-1, -2).apply { topMargin = dp(8) })
        val bar = SeekBar(activity).apply {
            this.max = max; contentDescription = title
            progressTintList = ColorStateList.valueOf(Color.WHITE); thumbTintList = ColorStateList.valueOf(Color.WHITE)
        }
        bar.setOnSeekBarChangeListener(object : SeekBar.OnSeekBarChangeListener {
            override fun onStartTrackingTouch(seekBar: SeekBar) { changingSliders += seekBar }
            override fun onProgressChanged(seekBar: SeekBar, progress: Int, fromUser: Boolean) { if (fromUser) valueLabel.text = format(progress) }
            override fun onStopTrackingTouch(seekBar: SeekBar) { changingSliders -= seekBar; if (!syncing) configure(key, value(seekBar.progress)) }
        })
        settingsContent.addView(bar, LinearLayout.LayoutParams(-1, dp(44)))
        optionSliders += SliderBinding(bar, valueLabel, read, format); enabledViews += bar to { true }
    }
    private fun optionEditor(title: String, key: String, default: String, numeric: Boolean, parse: (String) -> Any?) {
        settingsContent.addView(label(title, iconKey = optionIcon(key)), LinearLayout.LayoutParams(-1, -2).apply { topMargin = dp(10) })
        val row = LinearLayout(activity).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL }
        val editor = EditText(activity).apply {
            setTextColor(white); setHintTextColor(0xA0FFFFFF.toInt()); textSize = 14f
            setSingleLine(true); setSelectAllOnFocus(true)
            inputType = if (numeric) InputType.TYPE_CLASS_NUMBER or InputType.TYPE_NUMBER_FLAG_SIGNED else InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_CAP_CHARACTERS
            imeOptions = EditorInfo.IME_ACTION_DONE
            contentDescription = title; setText(default)
            filters = arrayOf(InputFilter.LengthFilter(if (numeric) 8 else 7))
            backgroundTintList = white
            minHeight = dp(48)
        }
        row.addView(editor, LinearLayout.LayoutParams(0, -2, 1f).apply { marginEnd = dp(8) })
        val commit = {
            val value = parse(editor.text.toString().trim())
            if (value == null) editor.error = if (numeric) text("请输入 -600000 到 600000 的整数", "Enter an integer from -600000 to 600000") else text("请输入 #RRGGBB 格式颜色", "Enter a color as #RRGGBB")
            else { editor.error = null; configure(key, value); editor.clearFocus() }
        }
        val apply = button(row, text("应用", "Apply"), "apply") { commit() }
        editor.setOnEditorActionListener { _, actionId, _ ->
            if (actionId == EditorInfo.IME_ACTION_DONE) { commit(); true } else false
        }
        settingsContent.addView(row, LinearLayout.LayoutParams(-1, -2))
        optionEditors += key to editor
        enabledViews += editor to { true }; enabledViews += apply to { true }
    }
    private fun optionChoice(title: String, key: String, values: List<String>, names: List<String>, default: String) {
        choice(title, values, names, { it.optJSONObject("options")?.optString(key, default) ?: default }, optionIcon(key)) { configure(key, it) }
    }
    private fun choice(title: String, values: List<String>, names: List<String>, read: (JSONObject) -> String, iconKey: String = "settings", selected: (String) -> Unit): ChoiceBinding {
        val row = LinearLayout(activity).apply { orientation = LinearLayout.VERTICAL }
        row.addView(label(title, iconKey = iconKey), LinearLayout.LayoutParams(-1, -2).apply { topMargin = dp(6) })
        val spinner = Spinner(activity).apply { contentDescription = title; setPopupBackgroundDrawable(ColorDrawable(PANEL_COLOR)) }
        val binding = ChoiceBinding(spinner, values.toMutableList(), names.toMutableList(), read)
        spinner.adapter = WhiteAdapter(binding.names)
        spinner.onItemSelectedListener = object : android.widget.AdapterView.OnItemSelectedListener {
            override fun onNothingSelected(parent: android.widget.AdapterView<*>?) = Unit
            override fun onItemSelected(parent: android.widget.AdapterView<*>?, selectedView: View?, position: Int, id: Long) {
                if (binding.suppressSelection == position) { binding.suppressSelection = null; return }
                binding.suppressSelection = null
                if (syncing || !spinner.isEnabled || position != spinner.selectedItemPosition) return
                val value = binding.values.getOrNull(position) ?: return
                if (value != binding.read(snapshot)) selected(value)
            }
        }
        row.addView(spinner, LinearLayout.LayoutParams(-1, dp(48)))
        settingsContent.addView(row, LinearLayout.LayoutParams(-1, -2))
        choices += binding; enabledViews += spinner to { true }; return binding
    }
    private fun trackChoice(title: String, array: String, selection: String, action: String, subtitle: Boolean) {
        val binding = choice(title, emptyList(), emptyList(), { it.optInt(selection, -1).toString() }, optionIcon(selection)) {
            dispatch(action, JSONObject().put("trackId", it.toInt()))
        }
        trackChoices += TrackBinding(binding, array, subtitle)
        enabledViews.removeAll { it.first === binding.spinner }
        enabledViews += binding.spinner to { it.optBoolean("ready") && (it.optJSONArray(array)?.length() ?: 0) > 0 }
    }
    private fun updateTracks(binding: TrackBinding) {
        val tracks = snapshot.optJSONArray(binding.array)
        val values = mutableListOf<String>()
        val names = mutableListOf<String>()
        if (binding.subtitle) { values += "-1"; names += text("关闭字幕", "Subtitles off") }
        if (tracks != null) for (i in 0 until tracks.length()) {
            val track = tracks.optJSONObject(i) ?: continue
            val id = track.optInt("id", -1)
            if (id == -1 && binding.subtitle) continue
            values += id.toString(); names += track.optString("name").ifBlank { text("轨道 ", "Track ") + id }
        }
        if (values.isEmpty()) { values += "-1"; names += text("无可用轨道", "No tracks") }
        val choice = binding.choice
        if (choice.values != values || choice.names != names) {
            choice.values.clear(); choice.values.addAll(values); choice.names.clear(); choice.names.addAll(names)
            choice.suppressSelection = values.indexOf(choice.read(snapshot)).coerceAtLeast(0)
            (choice.spinner.adapter as WhiteAdapter).notifyDataSetChanged()
        }
    }
    private inner class WhiteAdapter(private val names: List<String>) : BaseAdapter() {
        override fun getCount(): Int = names.size
        override fun getItem(position: Int): String = names[position]
        override fun getItemId(position: Int): Long = position.toLong()
        override fun getView(position: Int, convertView: View?, parent: ViewGroup): View = item(position, convertView, false)
        override fun getDropDownView(position: Int, convertView: View?, parent: ViewGroup): View = item(position, convertView, true)
        private fun item(position: Int, reused: View?, dropdown: Boolean): TextView = (reused as? TextView ?: label("")).apply {
            text = names.getOrElse(position) { "" }; textSize = 14f; setTextColor(white)
            setPadding(dp(8), dp(10), dp(8), dp(10)); minHeight = dp(44)
            setBackgroundColor(if (dropdown) PANEL_COLOR else Color.TRANSPARENT)
        }
    }
    private fun text(zh: String, en: String): String = if (activity.resources.configuration.locales[0].language == "zh") zh else en
    private fun dp(value: Int): Int = (value * activity.resources.displayMetrics.density).roundToInt()
    private fun formatTime(milliseconds: Long): String {
        val seconds = milliseconds.coerceAtLeast(0) / 1000
        return if (seconds >= 3600) String.format(Locale.ROOT, "%d:%02d:%02d", seconds / 3600, seconds / 60 % 60, seconds % 60)
        else String.format(Locale.ROOT, "%02d:%02d", seconds / 60, seconds % 60)
    }
    private companion object {
        const val PANEL_COLOR = 0xD1000000.toInt()
        const val SEEK_STEPS = 10000
    }
}

/** Small self-contained line icons, avoiding external assets and preserving platform tinting. */
private class VideoOptionIcon(
    private val activity: ComponentActivity,
    private val kind: String,
    private val size: Int
) : Drawable() {
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.WHITE
        style = Paint.Style.STROKE
        strokeWidth = 2f
        strokeCap = Paint.Cap.ROUND
        strokeJoin = Paint.Join.ROUND
    }
    override fun getIntrinsicWidth() = size
    override fun getIntrinsicHeight() = size
    override fun setAlpha(alpha: Int) { paint.alpha = alpha; invalidateSelf() }
    override fun setColorFilter(colorFilter: android.graphics.ColorFilter?) { paint.colorFilter = colorFilter; invalidateSelf() }
    @Deprecated("Deprecated in Java")
    override fun getOpacity() = android.graphics.PixelFormat.TRANSLUCENT

    override fun draw(canvas: Canvas) {
        val save = canvas.save()
        val b = bounds
        canvas.translate(b.left.toFloat(), b.top.toFloat())
        canvas.scale(b.width() / 24f, b.height() / 24f)
        fun line(x1: Float, y1: Float, x2: Float, y2: Float) = canvas.drawLine(x1, y1, x2, y2, paint)
        fun circle(x: Float, y: Float, r: Float) = canvas.drawCircle(x, y, r, paint)
        fun rect(l: Float, t: Float, r: Float, bot: Float, radius: Float = 2f) = canvas.drawRoundRect(RectF(l, t, r, bot), radius, radius, paint)
        when (kind) {
            "play" -> { val p = Path().apply { moveTo(7f, 4f); lineTo(20f, 12f); lineTo(7f, 20f); close() }; canvas.drawPath(p, paint.apply { style = Paint.Style.FILL }); paint.style = Paint.Style.STROKE }
            "pause" -> { rect(6f, 4f, 10f, 20f); rect(14f, 4f, 18f, 20f) }
            "stop" -> rect(5f, 5f, 19f, 19f, 1f)
            "previous" -> { line(6f, 4f, 6f, 20f); line(19f, 4f, 19f, 20f); val p = Path().apply { moveTo(18f, 5f); lineTo(7f, 12f); lineTo(18f, 19f) }; canvas.drawPath(p, paint) }
            "next" -> { line(18f, 4f, 18f, 20f); line(5f, 4f, 5f, 20f); val p = Path().apply { moveTo(6f, 5f); lineTo(17f, 12f); lineTo(6f, 19f) }; canvas.drawPath(p, paint) }
            "lock" -> { rect(5f, 10f, 19f, 21f); val p = Path().apply { moveTo(8f, 10f); lineTo(8f, 7f); cubicTo(8f, 1f, 16f, 1f, 16f, 7f); lineTo(16f, 10f) }; canvas.drawPath(p, paint); circle(12f, 15f, 1f) }
            "unlock" -> { rect(5f, 10f, 19f, 21f); val p = Path().apply { moveTo(16f, 10f); lineTo(16f, 7f); cubicTo(16f, 1f, 8f, 1f, 8f, 7f) }; canvas.drawPath(p, paint); circle(12f, 15f, 1f) }
            "fullscreenExit" -> { line(4f, 9f, 4f, 4f); line(4f, 4f, 9f, 4f); line(15f, 4f, 20f, 4f); line(20f, 4f, 20f, 9f); line(4f, 15f, 4f, 20f); line(4f, 20f, 9f, 20f); line(15f, 20f, 20f, 20f); line(20f, 20f, 20f, 15f); line(8f, 8f, 16f, 16f) }
            "settings" -> { circle(12f, 12f, 3f); circle(12f, 12f, 8f); for (i in 0..7) { val a = i * Math.PI / 4; line((12 + 8 * kotlin.math.cos(a)).toFloat(), (12 + 8 * kotlin.math.sin(a)).toFloat(), (12 + 10 * kotlin.math.cos(a)).toFloat(), (12 + 10 * kotlin.math.sin(a)).toFloat()) } }
            "timer" -> { circle(12f, 13f, 8f); line(12f, 13f, 12f, 8f); line(12f, 13f, 16f, 15f); line(9f, 2f, 15f, 2f); line(12f, 2f, 12f, 5f) }
            "video" -> { rect(2f, 5f, 22f, 19f); val p = Path().apply { moveTo(9f, 8f); lineTo(16f, 12f); lineTo(9f, 16f); close() }; canvas.drawPath(p, paint) }
            "audio", "volume" -> { val p = Path().apply { moveTo(3f, 9f); lineTo(7f, 9f); lineTo(12f, 5f); lineTo(12f, 19f); lineTo(7f, 15f); lineTo(3f, 15f); close() }; canvas.drawPath(p, paint); canvas.drawArc(RectF(10f, 6f, 20f, 18f), -55f, 110f, false, paint); canvas.drawArc(RectF(10f, 3f, 24f, 21f), -55f, 110f, false, paint) }
            "mute" -> { rect(2f, 9f, 7f, 15f); line(7f, 9f, 12f, 5f); line(12f, 5f, 12f, 19f); line(12f, 19f, 7f, 15f); line(16f, 9f, 21f, 15f); line(21f, 9f, 16f, 15f) }
            "subtitles", "subtitleFile" -> { rect(2f, 4f, 22f, 20f); line(6f, 10f, 18f, 10f); line(6f, 14f, 14f, 14f); if (kind == "subtitleFile") { line(18f, 14f, 21f, 17f); line(21f, 17f, 18f, 20f) } }
            "speed" -> { circle(12f, 13f, 9f); line(12f, 13f, 17f, 8f); line(6f, 20f, 18f, 20f) }
            "aspect" -> { rect(3f, 5f, 21f, 19f, 1f); line(7f, 9f, 17f, 9f); line(7f, 15f, 17f, 15f) }
            "brightness" -> { circle(12f, 12f, 4f); for (i in 0..7) { val a = i * Math.PI / 4; line((12 + 7 * kotlin.math.cos(a)).toFloat(), (12 + 7 * kotlin.math.sin(a)).toFloat(), (12 + 10 * kotlin.math.cos(a)).toFloat(), (12 + 10 * kotlin.math.sin(a)).toFloat()) } }
            "repeat" -> { line(4f, 8f, 19f, 8f); line(19f, 8f, 16f, 5f); line(19f, 8f, 16f, 11f); line(20f, 16f, 5f, 16f); line(5f, 16f, 8f, 13f); line(5f, 16f, 8f, 19f) }
            "shuffle" -> { line(4f, 7f, 8f, 7f); line(8f, 7f, 16f, 17f); line(16f, 17f, 20f, 17f); line(17f, 14f, 20f, 17f); line(20f, 17f, 17f, 20f); line(4f, 17f, 8f, 17f); line(8f, 17f, 15f, 7f); line(15f, 7f, 20f, 7f); line(17f, 4f, 20f, 7f); line(20f, 7f, 17f, 10f) }
            "resume" -> { circle(12f, 12f, 9f); line(12f, 7f, 12f, 12f); line(12f, 12f, 16f, 14f) }
            "markerA" -> { circle(12f, 12f, 9f); line(7f, 17f, 12f, 6f); line(12f, 6f, 17f, 17f); line(9f, 14f, 15f, 14f) }
            "markerB" -> { circle(12f, 12f, 9f); line(7f, 6f, 7f, 18f); canvas.drawArc(RectF(5f, 6f, 17f, 13f), -90f, 180f, false, paint); canvas.drawArc(RectF(5f, 11f, 17f, 18f), -90f, 180f, false, paint) }
            "clear" -> { circle(12f, 12f, 9f); line(8f, 8f, 16f, 16f); line(16f, 8f, 8f, 16f) }
            "apply" -> { line(4f, 12f, 10f, 18f); line(10f, 18f, 20f, 6f) }
            else -> { circle(12f, 12f, 8f); line(12f, 8f, 12f, 12f); circle(12f, 16f, .6f) }
        }
        canvas.restoreToCount(save)
    }
}
