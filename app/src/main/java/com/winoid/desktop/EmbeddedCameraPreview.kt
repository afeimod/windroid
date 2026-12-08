package com.winoid.desktop

import android.content.Context
import android.view.TextureView

/** Shared by the controller and the on-device constructor regression check. */
internal fun createEmbeddedCameraPreview(context: Context): TextureView = TextureView(context).apply {
    // TextureView rejects background drawables, including those created by setBackgroundColor.
    // The desktop's preview slot already supplies the black backdrop.
    isOpaque = true
    contentDescription = "XP 相机取景器 / Camera preview"
}
