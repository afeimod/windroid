package com.winoid.desktop

import org.json.JSONObject

/** Validated Android MediaPlayer preferences. Legacy LibVLC-only keys are intentionally not persisted. */
internal data class VideoPlaybackOptions(
    val rate: Float = 1f,
    val volume: Int = 100,
    val muted: Boolean = false,
    val aspect: String = "fit",
    val subtitleDelayMs: Long = 0,
    val subtitleSize: Int = 24,
    val subtitleColor: String = "#FFFFFF",
    val subtitleEncoding: String = "UTF-8",
    val repeat: String = "off",
    val resume: Boolean = true,
    val backgroundAudio: Boolean = false,
    val brightness: Float = 0.7f,
    val shuffle: Boolean = false
) {
    fun json(): JSONObject = JSONObject()
        .put("rate", rate.toDouble()).put("volume", volume).put("muted", muted)
        .put("aspect", aspect).put("subtitleDelayMs", subtitleDelayMs)
        .put("subtitleSize", subtitleSize).put("subtitleColor", subtitleColor)
        .put("subtitleEncoding", subtitleEncoding).put("repeat", repeat)
        .put("resume", resume).put("shuffle", shuffle)
        .put("backgroundAudio", backgroundAudio).put("brightness", brightness.toDouble())

    fun update(input: JSONObject): VideoPlaybackOptions {
        val known = json()
        input.keys().forEach { require(known.has(it)) { "unsupported_option" } }
        fun num(key: String, old: Number, min: Double, max: Double, integral: Boolean = false): Double {
            if (!input.has(key)) return old.toDouble()
            require(input.opt(key) is Number) { "invalid_option" }
            val n = input.getDouble(key)
            require(n.isFinite() && n in min..max && (!integral || n % 1.0 == 0.0)) { "invalid_option" }
            return n
        }
        fun flag(key: String, old: Boolean): Boolean {
            if (!input.has(key)) return old
            require(input.opt(key) is Boolean) { "invalid_option" }
            return input.getBoolean(key)
        }
        fun choice(key: String, old: String, choices: Set<String>): String {
            if (!input.has(key)) return old
            val value = input.opt(key)
            require(value is String && value in choices) { "invalid_option" }
            return value
        }
        val color = if (input.has("subtitleColor")) {
            require(input.opt("subtitleColor") is String) { "invalid_option" }
            input.getString("subtitleColor")
        } else subtitleColor
        require(Regex("#[0-9a-fA-F]{6}").matches(color)) { "invalid_option" }
        return copy(
            rate = num("rate", rate, .25, 4.0).toFloat(),
            volume = num("volume", volume, 0.0, 100.0, true).toInt(),
            muted = flag("muted", muted),
            aspect = choice("aspect", aspect, setOf("fit", "fill", "16:9", "4:3", "original")),
            subtitleDelayMs = num("subtitleDelayMs", subtitleDelayMs, -600000.0, 600000.0, true).toLong(),
            subtitleSize = num("subtitleSize", subtitleSize, 12.0, 60.0, true).toInt(),
            subtitleColor = color.uppercase(java.util.Locale.ROOT),
            subtitleEncoding = choice("subtitleEncoding", subtitleEncoding, setOf("UTF-8", "GB18030", "Big5", "windows-1252", "UTF-16")),
            repeat = choice("repeat", repeat, setOf("off", "one", "all")),
            resume = flag("resume", resume),
            shuffle = flag("shuffle", shuffle),
            backgroundAudio = flag("backgroundAudio", backgroundAudio),
            brightness = num("brightness", brightness, .05, 1.0).toFloat()
        )
    }
}
