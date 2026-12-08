package com.winoid.desktop

/** Bridge pointer ids identify owners; Android receives a separate single-pointer stream. */
internal class MusicPointerStream {
    data class Press(val id: Int, val downTime: Long, val buttons: Int, var x: Float, var y: Float)

    var current: Press? = null
        private set

    fun owns(pointerId: Int): Boolean = current?.id == pointerId

    fun accepts(action: String, pointerId: Int, inside: Boolean): Boolean = when (action) {
        "move", "up", "cancel" -> owns(pointerId)
        else -> inside
    }

    fun begin(pointerId: Int, downTime: Long, buttons: Int, x: Float, y: Float): Press =
        Press(pointerId, downTime, buttons, x, y).also { current = it }

    /** A failed delivery still retires this owner, without clearing a reentrant new stream. */
    fun finish(pointerId: Int, deliver: (Press) -> Unit): Boolean {
        val press = current?.takeIf { it.id == pointerId } ?: return false
        try { deliver(press) }
        finally { if (current === press) current = null }
        return true
    }
}
