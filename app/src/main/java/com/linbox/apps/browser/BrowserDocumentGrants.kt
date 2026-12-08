package com.linbox.apps.browser

import android.content.Context
import android.net.Uri
import android.provider.DocumentsContract
import java.util.concurrent.ConcurrentHashMap

/** Only SAF results and retained document grants may be loaded as local content. */
internal object BrowserDocumentGrants {
    private val granted = ConcurrentHashMap.newKeySet<String>()

    fun register(uri: Uri) {
        if (uri.scheme == "content") granted.add(uri.toString())
    }

    fun isGranted(context: Context, uri: Uri): Boolean {
        if (uri.scheme != "content" || uri.authority.isNullOrBlank()) return false
        if (uri.toString() in granted) return true
        return context.contentResolver.persistedUriPermissions.any { permission ->
            permission.isReadPermission && (permission.uri == uri || runCatching {
                DocumentsContract.isTreeUri(permission.uri) &&
                    permission.uri.authority == uri.authority &&
                    DocumentsContract.getTreeDocumentId(permission.uri) == DocumentsContract.getTreeDocumentId(uri)
            }.getOrDefault(false))
        }
    }
}
