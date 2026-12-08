package com.winoid.desktop

import kotlin.math.max

/** Pure orientation math; the TextureView producer has already applied sensor rotation/mirroring. */
internal object CameraOrientation {
    private fun normalized(degrees: Int): Int = ((degrees % 360) + 360) % 360

    /** JPEG_ORIENTATION is clockwise, unlike the already oriented/mirrored preview texture. */
    fun jpegDegrees(sensorDegrees: Int, displayDegrees: Int, front: Boolean): Int =
        normalized(sensorDegrees + if (front) displayDegrees else -displayDegrees)

    fun swapsDimensions(sensorDegrees: Int, displayDegrees: Int): Boolean =
        normalized(sensorDegrees - displayDegrees) % 180 != 0

    /**
     * TextureView handles sensor orientation, but not display rotation or aspect ratio.
     * Its initially stretched image is in the device's natural orientation. Undo that
     * stretch, rotate it against the display, then fill the aperture without distortion.
     * Do not add a front-camera reflection: Camera2 already mirrors TextureView outputs.
     * https://developer.android.com/media/camera/camera2/camera-preview#textureview
     */
    fun previewMatrix(
        viewWidth: Int, viewHeight: Int, bufferWidth: Int, bufferHeight: Int,
        sensorDegrees: Int, displayDegrees: Int
    ): FloatArray {
        require(viewWidth > 0 && viewHeight > 0 && bufferWidth > 0 && bufferHeight > 0)
        val rotation = normalized(displayDegrees)
        require(rotation % 90 == 0 && normalized(sensorDegrees) % 90 == 0)
        val sensorSwapped = normalized(sensorDegrees) % 180 != 0
        val naturalWidth = (if (sensorSwapped) bufferHeight else bufferWidth).toFloat()
        val naturalHeight = (if (sensorSwapped) bufferWidth else bufferHeight).toFloat()
        val rotatedWidth = if (rotation % 180 == 0) naturalWidth else naturalHeight
        val rotatedHeight = if (rotation % 180 == 0) naturalHeight else naturalWidth
        val scale = max(viewWidth / rotatedWidth, viewHeight / rotatedHeight)
        val sx = naturalWidth / viewWidth
        val sy = naturalHeight / viewHeight
        // A screen-positive angle is clockwise; display compensation is counterclockwise.
        val affine = when (rotation) {
            90 -> floatArrayOf(0f, sy, 0f, -sx, 0f, naturalWidth)
            180 -> floatArrayOf(-sx, 0f, naturalWidth, 0f, -sy, naturalHeight)
            270 -> floatArrayOf(0f, -sy, naturalHeight, sx, 0f, 0f)
            else -> floatArrayOf(sx, 0f, 0f, 0f, sy, 0f)
        }
        val dx = (viewWidth - rotatedWidth * scale) / 2f
        val dy = (viewHeight - rotatedHeight * scale) / 2f
        return floatArrayOf(
            affine[0] * scale, affine[1] * scale, affine[2] * scale + dx,
            affine[3] * scale, affine[4] * scale, affine[5] * scale + dy,
            0f, 0f, 1f
        )
    }
}
