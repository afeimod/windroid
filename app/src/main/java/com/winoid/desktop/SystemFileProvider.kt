package com.winoid.desktop

import android.Manifest
import android.content.pm.PackageManager
import android.database.Cursor
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.os.ParcelFileDescriptor
import java.io.File

/** Separate component also checks current permission when another app consumes an exact-file grant. */
class SystemFileProvider : androidx.core.content.FileProvider() {
    private fun validate(uri: Uri) {
        val host = context ?: throw SecurityException("provider_unavailable")
        val segments = uri.pathSegments
        if (segments.isEmpty()) throw SecurityException("path_denied")
        val shared = segments.first() == "shared"
        val root = when (segments.first()) {
            "desktop" -> File(host.filesDir, "DesktopFiles")
            "application" -> host.getExternalFilesDir(null) ?: throw SecurityException("storage_unavailable")
            "shared" -> {
                val allowed = if (Build.VERSION.SDK_INT >= 30) Environment.isExternalStorageManager() else
                    host.checkSelfPermission(Manifest.permission.READ_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED
                if (!allowed) throw SecurityException("permission_denied")
                @Suppress("DEPRECATION")
                Environment.getExternalStorageDirectory()
            }
            else -> throw SecurityException("path_denied")
        }
        var selected = root
        for (segment in segments.drop(1)) {
            if (segment.isBlank() || segment == "." || segment == ".." || '/' in segment || '\\' in segment) throw SecurityException("path_denied")
            selected = File(selected, segment)
        }
        try {
            if (!AndroidStoragePaths(root, shared).checked(selected).isFile) throw SecurityException("not_file")
        } catch (_: IllegalArgumentException) { throw SecurityException("path_denied") }
    }

    override fun openFile(uri: Uri, mode: String): ParcelFileDescriptor {
        validate(uri)
        return super.openFile(uri, mode) ?: throw java.io.FileNotFoundException(uri.toString())
    }

    override fun query(uri: Uri, projection: Array<out String>?, selection: String?, selectionArgs: Array<out String>?, sortOrder: String?): Cursor {
        validate(uri)
        return super.query(uri, projection, selection, selectionArgs, sortOrder)
    }

    override fun getType(uri: Uri): String? {
        validate(uri)
        return super.getType(uri)
    }
}
