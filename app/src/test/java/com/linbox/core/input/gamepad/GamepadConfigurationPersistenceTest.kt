package com.linbox.core.input.gamepad

import com.linbox.core.input.gamepad.GamepadController.DirMode
import com.linbox.core.input.gamepad.GamepadController.ElementType
import com.linbox.core.input.gamepad.GamepadController.PadElement
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

/** Exercises the production JSON codec with a JVM org.json implementation. */
class GamepadConfigurationPersistenceTest {
    private val pad = GamepadController

    @Before
    fun setUp() = simulateProcessRestart()

    @After
    fun tearDown() = simulateProcessRestart()

    @Test
    fun defaultsAndExplicitPresetsDoNotIncludeTouchpad() {
        assertEquals(9, pad.classicLayout().size)
        assertEquals(3, pad.simpleLayout().size)
        for (preset in listOf(pad.classicLayout(), pad.simpleLayout())) {
            assertFalse(preset.any { it.type == ElementType.TOUCHPAD })
            pad.updateElements(emptyList())
            pad.updateElements(preset) // Same explicit preset path as the editor.
            reopen(pad.toJson())
            assertEquals(preset, pad.elements)
        }
    }

    @Test
    fun absentConfigurationUsesHiddenClassicWithoutTouchpad() {
        for (json in listOf(null, "", "  ")) {
            simulateProcessRestart()
            pad.ensureLoaded(json)
            assertSameLayout(pad.classicLayout(), pad.elements)
            assertFalse(pad.visible)
            assertFalse(pad.elements.any { it.type == ElementType.TOUCHPAD })
            assertEquals(0.965f, pad.ballPosX, 0f)
            assertEquals(0.06f, pad.ballPosY, 0f)
        }
    }

    @Test
    fun malformedOrMissingElementsUseStartupFallbackButNotPartialMetadata() {
        for (json in listOf(
            "not JSON", "null", "[1]", "{\"v\":3}",
            "{\"v\":3,\"padVisible\":true,\"ballX\":0.2,\"elements\":{}}",
            "{\"v\":3,\"padVisible\":true,\"elements\":[{\"type\":\"UNKNOWN\"}]}"
        )) {
            simulateProcessRestart()
            pad.ensureLoaded(json)
            assertSameLayout(pad.classicLayout(), pad.elements)
            assertFalse(pad.visible)
            assertEquals(0.965f, pad.ballPosX, 0f)
        }
    }

    @Test
    fun versionTwoAndThreeIntentionalEmptyListsSurviveSaveAndRestart() {
        for (version in listOf(2, 3)) {
            reopen("""{"v":$version,"padVisible":true,"ballX":0.25,"ballY":0.4,"elements":[]}""")
            assertTrue(pad.elements.isEmpty())
            assertTrue(pad.visible)
            val saved = pad.toJson()
            assertEquals(0, JSONObject(saved).getJSONArray("elements").length())
            reopen(saved)
            assertTrue(pad.elements.isEmpty())
            assertTrue(pad.visible)
            assertEquals(0.25f, pad.ballPosX, 0f)
            assertEquals(0.4f, pad.ballPosY, 0f)
        }
    }

    @Test
    fun rawArrayAndVersionOneEmptyLayoutsAreNotReplacedByDefaults() {
        for (json in listOf("[]", """{"v":1,"elements":[]}""")) {
            reopen(json)
            assertTrue(pad.elements.isEmpty())
            reopen(pad.toJson())
            assertTrue(pad.elements.isEmpty())
        }
    }

    @Test
    fun explicitlySavedTouchpadIsRetainedAcrossAllSupportedFormats() {
        val explicit = listOf(touchpad())
        pad.updateElements(explicit)
        val saved = pad.toJson()
        val root = JSONObject(saved)
        val formats = listOf(
            saved,
            JSONObject(saved).put("v", 2).toString(),
            JSONObject(saved).put("v", 1).toString(),
            root.getJSONArray("elements").toString()
        )
        for (json in formats) {
            reopen(json)
            assertEquals(explicit, pad.elements)
            reopen(pad.toJson())
            assertEquals(explicit, pad.elements)
        }
    }

    @Test
    fun addingThenDeletingTouchpadPersistsWithoutReinsertion() {
        val preset = pad.classicLayout()
        pad.updateElements(preset + touchpad())
        val beforeDeletion = pad.toJson()
        reopen(beforeDeletion)
        assertTrue(pad.elements.any { it.type == ElementType.TOUCHPAD })

        pad.updateElements(pad.elements.filterNot { it.type == ElementType.TOUCHPAD })
        val afterDeletion = pad.toJson()
        pad.visible = false
        pad.visible = true
        // Hiding/showing or a later composition cannot reload an older layout.
        pad.ensureLoaded(beforeDeletion)
        assertEquals(preset, pad.elements)
        reopen(afterDeletion)
        assertEquals(preset, pad.elements)
        assertFalse(pad.elements.any { it.type == ElementType.TOUCHPAD })
    }

    @Test
    fun deletingEveryElementIncludingLastOnePersistsAnEmptyLayout() {
        pad.updateElements(pad.classicLayout() + touchpad())
        while (pad.elements.isNotEmpty()) {
            pad.updateElements(pad.elements.dropLast(1))
            val saved = pad.toJson()
            val expected = pad.elements
            reopen(saved)
            assertEquals(expected, pad.elements)
        }
        assertEquals(0, JSONObject(pad.toJson()).getJSONArray("elements").length())
        reopen(pad.toJson())
        assertTrue(pad.elements.isEmpty())
    }

    @Test
    fun deletingTheOnlyExplicitTouchpadDoesNotRestoreAnyOtherControls() {
        pad.updateElements(listOf(touchpad()))
        reopen(pad.toJson())
        pad.updateElements(emptyList())
        reopen(pad.toJson())
        assertTrue(pad.elements.isEmpty())
    }

    @Test
    fun exactHistoricalPresetsMigrateOnlyTheirSizesWithoutAddingElements() {
        val cases = listOf(
            pad.classicLayout() to listOf(150f, 120f, 62f, 62f, 62f, 62f, 56f, 56f, 48f),
            pad.classicLayout() to listOf(76f, 60f, 32f, 32f, 32f, 32f, 28f, 28f, 26f),
            pad.simpleLayout() to listOf(140f, 72f, 72f),
            pad.simpleLayout() to listOf(70f, 36f, 36f)
        )
        for ((current, oldSizes) in cases) {
            pad.updateElements(current.mapIndexed { i, e -> e.copy(sizeDp = oldSizes[i]) })
            reopen(pad.toJson())
            assertSameLayout(current, pad.elements)
            assertFalse(pad.elements.any { it.type == ElementType.TOUCHPAD })
        }
    }

    @Test
    fun incompleteLegacyPresetDoesNotResurrectDeletedElements() {
        val classic = pad.classicLayout().mapIndexed { i, e ->
            e.copy(sizeDp = listOf(150f, 120f, 62f, 62f, 62f, 62f, 56f, 56f, 48f)[i])
        }.dropLast(1)
        val simple = pad.simpleLayout().mapIndexed { i, e ->
            e.copy(sizeDp = listOf(140f, 72f, 72f)[i])
        }.dropLast(1)
        for (partial in listOf(classic, simple)) {
            pad.updateElements(partial)
            reopen(pad.toJson())
            assertEquals(partial, pad.elements)
        }
    }

    @Test
    fun customizedLegacyDirectionOrActionLabelDoesNotTriggerPresetReplacement() {
        val original = pad.simpleLayout().mapIndexed { i, e ->
            e.copy(sizeDp = listOf(140f, 72f, 72f)[i])
        }
        val changedDirection = original.mapIndexed { i, e ->
            if (i == 0) e.copy(dirMode = DirMode.WASD) else e
        }
        val changedAction = original.mapIndexed { i, e ->
            if (i == 1) e.copy(action = e.action.copy(label = "Custom action")) else e
        }
        for (custom in listOf(changedDirection, changedAction)) {
            pad.updateElements(custom)
            reopen(pad.toJson())
            assertEquals(custom, pad.elements)
        }
    }

    @Test
    fun invalidImportLeavesElementsVisibilityAndPositionUnchanged() {
        pad.updateElements(listOf(touchpad()))
        pad.visible = true
        pad.ballPosX = 0.3f
        pad.ballPosY = 0.7f
        val before = pad.toJson()
        for (invalid in listOf(
            null, "", "not JSON", "{\"v\":3}",
            """{"v":3,"padVisible":false,"ballX":0.8,"elements":[{"type":"BUTTON"},{"type":"UNKNOWN"}]}"""
        )) {
            assertFalse(pad.loadFromJson(invalid))
            assertEquals(before, pad.toJson())
        }
    }

    @Test
    fun deletionAlsoRemovesStaleHitTargetsAndSelection() {
        val element = touchpad()
        pad.updateElements(listOf(element))
        pad.selectElement(element.id)
        pad.registerElementHit(element.id, 100f, 100f, 200f, 200f)
        assertTrue(pad.hasElementHits())
        assertTrue(pad.isOverPadElement(150f, 150f))
        pad.updateElements(emptyList())
        assertNull(pad.selectedElementId)
        assertFalse(pad.hasElementHits())
        assertFalse(pad.isOverPadElement(150f, 150f))
    }

    private fun touchpad() = PadElement(
        id = "explicit-touchpad", type = ElementType.TOUCHPAD,
        label = "My mouse touchpad", posX = 0.41f, posY = 0.52f, sizeDp = 150f
    )

    private fun reopen(json: String) {
        simulateProcessRestart()
        pad.ensureLoaded(json)
    }

    private fun assertSameLayout(expected: List<PadElement>, actual: List<PadElement>) {
        assertEquals(expected.map { it.copy(id = "") }, actual.map { it.copy(id = "") })
    }

    /** The production singleton is fresh after a real process restart. Reset only
     * its startup guard here, avoiding any testing-only API in production code. */
    private fun simulateProcessRestart() {
        pad.updateElements(pad.classicLayout())
        pad.clearElementHits()
        pad.visible = false
        pad.ballPosX = 0.965f
        pad.ballPosY = 0.06f
        GamepadController::class.java.getDeclaredField("loaded").apply {
            isAccessible = true
            setBoolean(pad, false)
        }
    }
}
