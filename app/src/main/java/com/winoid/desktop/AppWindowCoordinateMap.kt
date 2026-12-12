package com.winoid.desktop

/** Maps WebView CSS viewport coordinates into a native overlay's local pixel space. */
internal data class AppWindowCoordinateMap(
    val scaleX: Float,
    val scaleY: Float,
    val offsetX: Float,
    val offsetY: Float
) {
    fun point(x: Float, y: Float): Pair<Float, Float> =
        Pair(x * scaleX + offsetX, y * scaleY + offsetY)

    companion object {
        fun between(
            desktopWidth: Int,
            desktopHeight: Int,
            viewportWidth: Float,
            viewportHeight: Float,
            desktopLeft: Int,
            desktopTop: Int,
            hostLeft: Int,
            hostTop: Int
        ): AppWindowCoordinateMap {
            require(desktopWidth > 0 && desktopHeight > 0 && viewportWidth > 0f && viewportHeight > 0f)
            return AppWindowCoordinateMap(
                desktopWidth / viewportWidth,
                desktopHeight / viewportHeight,
                (desktopLeft - hostLeft).toFloat(),
                (desktopTop - hostTop).toFloat()
            )
        }
    }
}
