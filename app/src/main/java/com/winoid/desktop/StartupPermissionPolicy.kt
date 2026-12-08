package com.winoid.desktop

/** Android-version-specific first-run scope; sensitive communication access stays on demand. */
internal object StartupPermissionPolicy {
    fun runtimePermissions(sdk: Int): List<String> = buildList {
        add("android.permission.CAMERA")
        add("android.permission.RECORD_AUDIO")
        add("android.permission.READ_CONTACTS")
        add("android.permission.WRITE_CONTACTS")
        add("android.permission.READ_CALENDAR")
        add("android.permission.WRITE_CALENDAR")
        // Android 12+ requires coarse and fine in the same request to offer approximate access.
        add("android.permission.ACCESS_COARSE_LOCATION")
        add("android.permission.ACCESS_FINE_LOCATION")
        add(if (sdk >= 33) "android.permission.READ_MEDIA_AUDIO" else "android.permission.READ_EXTERNAL_STORAGE")
        if (sdk <= 29) add("android.permission.WRITE_EXTERNAL_STORAGE")
    }

    fun needsAllFilesSettings(sdk: Int): Boolean = sdk >= 30
}
