package com.winoid.desktop

import org.junit.Assert.*
import org.junit.Test

class StartupPermissionPolicyTest {
    @Test fun basicDesktopCapabilitiesAreRequestedAcrossSupportedAndroidVersions() {
        val required = setOf("CAMERA", "RECORD_AUDIO", "READ_CONTACTS", "WRITE_CONTACTS", "READ_CALENDAR", "WRITE_CALENDAR", "ACCESS_COARSE_LOCATION", "ACCESS_FINE_LOCATION")
        for (sdk in 26..36) {
            val actual = StartupPermissionPolicy.runtimePermissions(sdk).map { it.substringAfterLast('.') }
            assertTrue("API $sdk missing basic capability", actual.containsAll(required))
            assertEquals("API $sdk repeats a permission", actual.distinct().size, actual.size)
        }
    }

    @Test fun phoneSmsAndNotificationsNeverAppearInFirstRunBatch() {
        val deferred = setOf("CALL_PHONE", "READ_PHONE_STATE", "READ_SMS", "SEND_SMS", "RECEIVE_SMS", "POST_NOTIFICATIONS", "READ_CALL_LOG", "WRITE_CALL_LOG", "ANSWER_PHONE_CALLS")
        for (sdk in 26..36) {
            val requested = StartupPermissionPolicy.runtimePermissions(sdk).map { it.substringAfterLast('.') }.toSet()
            assertTrue("API $sdk requested deferred communication access", requested.intersect(deferred).isEmpty())
        }
    }

    @Test fun storageRequestsFollowAndroidStoragePermissionTransitions() {
        for (sdk in 26..36) {
            val names = StartupPermissionPolicy.runtimePermissions(sdk).map { it.substringAfterLast('.') }.toSet()
            assertEquals("API $sdk legacy write", sdk <= 29, "WRITE_EXTERNAL_STORAGE" in names)
            assertEquals("API $sdk legacy read", sdk < 33, "READ_EXTERNAL_STORAGE" in names)
            assertEquals("API $sdk media audio", sdk >= 33, "READ_MEDIA_AUDIO" in names)
            assertFalse("All-files access must use a settings intent", "MANAGE_EXTERNAL_STORAGE" in names)
            assertEquals("API $sdk special storage page", sdk >= 30, StartupPermissionPolicy.needsAllFilesSettings(sdk))
        }
    }
}
