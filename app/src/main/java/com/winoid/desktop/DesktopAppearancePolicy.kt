package com.winoid.desktop

/** Validated mapping from desktop logical pixels to native physical pixels. */
internal data class DesktopAppearanceMetrics(
    val scale: Float,
    val fontScale: Float,
    val viewportWidth: Double,
    val viewportHeight: Double,
    val density: Float
)

internal object DesktopAppearancePolicy {
    fun resolve(
        scale: Double,
        fontScale: Double,
        viewportWidth: Double,
        viewportHeight: Double,
        desktopWidthPx: Int
    ): DesktopAppearanceMetrics {
        require(scale.isFinite() && scale in 0.1..8.0) { "invalid_appearance" }
        require(fontScale.isFinite() && fontScale in 0.85..1.4) { "invalid_appearance" }
        require(viewportWidth.isFinite() && viewportWidth in 1.0..100000.0) { "invalid_appearance" }
        require(viewportHeight.isFinite() && viewportHeight in 1.0..100000.0) { "invalid_appearance" }
        require(desktopWidthPx in 1..100000) { "invalid_appearance" }
        val density = desktopWidthPx / viewportWidth * scale
        require(density.isFinite() && density in 0.05..32.0) { "invalid_appearance" }
        return DesktopAppearanceMetrics(scale.toFloat(), fontScale.toFloat(), viewportWidth, viewportHeight, density.toFloat())
    }
}
