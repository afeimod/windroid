package com.winoid.desktop

/** A physical contact group owns one token, independent of delayed JavaScript work. */
internal class TrackpadGestureSession {
    private var sequence = 0L
    var activeId: Long? = null
        private set

    /** Returns the terminating token even though it has already become invalid. */
    fun observe(type: String, hasContacts: Boolean): Long {
        if (type == "start" && activeId == null && hasContacts) activeId = ++sequence
        val id = activeId ?: sequence
        if (type == "cancel" || type == "end" && !hasContacts) invalidate()
        return id
    }

    fun accepts(id: Long): Boolean = id > 0 && activeId == id

    fun invalidate() { activeId = null }
}
