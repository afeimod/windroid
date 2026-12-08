package com.winoid.desktop

import android.net.Uri

/** Activity-owned chooser API. Only user-selected URIs leave the trusted desktop. */
object DesktopFilePickerBus {
    var directoryHandler: ((String, (java.io.File?) -> Unit) -> Unit)? = null
    fun directory(title: String = "选择文件夹", result: (java.io.File?) -> Unit) { directoryHandler?.invoke(title, result) ?: result(null) }
    var openHandler: ((Array<String>, Boolean, String, (Array<Uri>?) -> Unit) -> Unit)? = null
    var saveHandler: ((String, String, ByteArray, (Uri?) -> Unit) -> Unit)? = null
    fun open(types: Array<String> = arrayOf("*/*"), multiple: Boolean = false, title: String = "打开文件", result: (Array<Uri>?) -> Unit) {
        val handler = openHandler
        if (handler == null) result(null) else handler(types, multiple, title, result)
    }
    fun save(name: String, mime: String, bytes: ByteArray, result: (Uri?) -> Unit) {
        val handler = saveHandler
        if (handler == null) result(null) else handler(name, mime, bytes, result)
    }
}
