package com.winoid.desktop

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.RectF
import android.view.View

/** Real View/Canvas check for the browser's resize input holes; run on the Android UI thread. */
internal fun verifyBrowserOverlayRendering(context: Context) {
    val host = RemoteOverlayHost(context) { }
    val content = View(context).apply { setBackgroundColor(Color.RED) }
    host.setPage(content)
    val slot = RectF(0f, 0f, 200f, 120f)
    val occluder = RectF(80f, 30f, 120f, 70f)
    val resizeHoles = listOf(RectF(0f, 0f, 8f, 120f), RectF(192f, 0f, 200f, 120f), RectF(0f, 112f, 200f, 120f))
    host.applyLayout(slot, slot, listOf(occluder), visible = true, isTrackpad = true,
        x = 30f, y = 30f, showCursor = false, inputHoles = resizeHoles)
    host.measure(View.MeasureSpec.makeMeasureSpec(200, View.MeasureSpec.EXACTLY),
        View.MeasureSpec.makeMeasureSpec(120, View.MeasureSpec.EXACTLY))
    host.layout(0, 0, 200, 120)
    val bitmap = Bitmap.createBitmap(200, 120, Bitmap.Config.ARGB_8888)
    try {
        host.draw(Canvas(bitmap))
        for ((x, y) in listOf(3 to 60, 196 to 60, 40 to 116, 40 to 60)) {
            check(bitmap.getPixel(x, y) == Color.RED) { "Browser paint was cut out at $x,$y" }
        }
        check(bitmap.getPixel(100, 50) == Color.TRANSPARENT) { "Overlapping window must clip browser paint" }
        check(!host.accepts(3f, 60f) && !host.accepts(196f, 60f) && !host.accepts(40f, 116f)) {
            "Resize handles must retain input ownership"
        }
        check(!host.accepts(100f, 50f)) { "Overlapping window must block browser input" }
        check(host.accepts(40f, 60f)) { "Uncovered browser content must accept input" }
        // Hiding still revokes input even though the retained page has a measured size.
        host.setPaused(true)
        check(!host.accepts(40f, 60f)) { "Paused browser must not accept input" }
    } finally {
        host.setPage(null)
        bitmap.recycle()
    }
}
