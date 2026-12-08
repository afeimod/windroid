package com.linbox.apps.browser

import android.net.Uri
import com.winoid.desktop.DesktopFilePickerBus

/** Small launcher-shaped adapter; all selection UI stays in the XP desktop. */
internal class DesktopOpenLauncher(private val title: String, private val callback: (Uri?) -> Unit) {
    fun launch(types: Array<String>) = DesktopFilePickerBus.open(types, title=title) { callback(it?.firstOrNull()) }
}
internal class DesktopDirectoryLauncher(private val callback: (java.io.File?) -> Unit) {
    fun launch(ignored: Uri?) = DesktopFilePickerBus.directory(result=callback)
}
