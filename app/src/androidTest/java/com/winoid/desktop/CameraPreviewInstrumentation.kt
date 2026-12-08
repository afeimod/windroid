package com.winoid.desktop

import android.app.Activity
import android.app.Instrumentation
import android.os.Bundle
import android.view.View
import android.widget.FrameLayout

/**
 * Framework smoke check, without mock Android views or new test-library dependencies.
 * Run: adb shell am instrument -w com.winoid.test/com.winoid.desktop.CameraPreviewInstrumentation
 * This checks construction/layout only; it does not claim a working camera sensor or preview stream.
 */
class CameraPreviewInstrumentation : Instrumentation() {
    override fun onCreate(arguments: Bundle?) {
        super.onCreate(arguments)
        start()
    }

    override fun onStart() {
        val results = Bundle()
        try {
            runOnMainSync {
                verifyBrowserOverlayRendering(targetContext)
                repeat(2) {
                    // Execute the exact production factory on the real Android UI thread.
                    // The former setBackgroundColor call throws here, before any camera permission.
                    val preview = createEmbeddedCameraPreview(targetContext)
                    check(preview.background == null) { "TextureView must not have a background drawable" }
                    val parent = FrameLayout(targetContext)
                    parent.addView(preview, FrameLayout.LayoutParams(-1, -1))
                    parent.measure(
                        View.MeasureSpec.makeMeasureSpec(1280, View.MeasureSpec.EXACTLY),
                        View.MeasureSpec.makeMeasureSpec(720, View.MeasureSpec.EXACTLY)
                    )
                    parent.layout(0, 0, 1280, 720)
                    check(preview.width == 1280 && preview.height == 720) { "Preview has no layout area" }
                    parent.removeView(preview)
                }
            }
            results.putString("stream", "Browser overlay paint/input separation and camera preview constructor/reopen: PASS\n")
            finish(Activity.RESULT_OK, results)
        } catch (failure: Throwable) {
            results.putString("stream", "Camera preview construction: FAIL\n${failure.stackTraceToString()}")
            finish(Activity.RESULT_CANCELED, results)
        }
    }
}
