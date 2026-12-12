package com.winoid.desktop

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class AndroidAppsBridgePolicyTest {
    @Test fun paginationDefaultsAndBounds() {
        assertEquals(0 to 40, AndroidAppsPolicy.page(JSONObject()))
        assertEquals(12 to 100, AndroidAppsPolicy.page(JSONObject().put("offset", 12).put("limit", 900)))
        assertEquals(Int.MAX_VALUE to 1, AndroidAppsPolicy.page(JSONObject().put("offset", Int.MAX_VALUE).put("limit", 1)))
    }

    @Test fun paginationRejectsMalformedOrOverflowingNumbers() {
        listOf(-1, 0.5, "4", JSONObject.NULL, Long.MAX_VALUE).forEach {
            assertNull("offset=$it", AndroidAppsPolicy.page(JSONObject().put("offset", it)))
        }
        listOf(-1, 0, 1.5, "5", JSONObject.NULL).forEach {
            assertNull("limit=$it", AndroidAppsPolicy.page(JSONObject().put("limit", it)))
        }
    }

    @Test fun exactAndRelativeLauncherComponentsAreAccepted() {
        assertEquals("com.example" to "com.example.MainActivity", AndroidAppsPolicy.component(
            JSONObject().put("packageName", "com.example").put("activityName", ".MainActivity")))
        assertEquals("com.example" to "com.example.Main\$Alias", AndroidAppsPolicy.component(
            JSONObject().put("packageName", "com.example").put("activityName", "com.example.Main\$Alias")))
    }

    @Test fun arbitraryIntentAndMalformedComponentsAreRejected() {
        listOf("", "intent://app", "com.example/MainActivity", "a b", ".", "a;evil").forEach { name ->
            assertNull(AndroidAppsPolicy.component(JSONObject().put("packageName", "com.example").put("activityName", name)))
        }
        listOf("", "../example", "com.example/evil", "a b", "intent:").forEach { name ->
            assertNull(AndroidAppsPolicy.component(JSONObject().put("packageName", name).put("activityName", "com.example.Main")))
        }
        assertNull(AndroidAppsPolicy.component(JSONObject().put("packageName", "com.example")))
        assertNull(AndroidAppsPolicy.component(JSONObject().put("packageName", 1).put("activityName", "Main")))
    }
}
