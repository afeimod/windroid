package com.linbox.core.input.gamepad

import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.cancel
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class GamepadConfigPersistenceTest {
    @Test
    fun closingEditorCannotCancelAnAlreadyStartedDeletionSave() = runBlocking {
        val ownerJob = Job()
        val editor = CoroutineScope(coroutineContext + ownerJob)
        val writerEntered = CompletableDeferred<Unit>()
        val allowCommit = CompletableDeferred<Unit>()
        var saved: String? = null
        val deletedLayout = """{"v":3,"elements":[]}"""

        val writeJob = editor.persistGamepadConfig(deletedLayout) { snapshot ->
            writerEntered.complete(Unit)
            allowCommit.await() // DataStore write is suspended when the editor closes.
            saved = snapshot
        }
        assertTrue(writerEntered.isCompleted) // UNDISPATCHED: started before return.
        editor.cancel()
        assertFalse(writeJob.isCompleted)
        allowCommit.complete(Unit)
        writeJob.join()
        ownerJob.join()
        assertTrue(ownerJob.isCancelled)
        assertEquals(deletedLayout, saved)
    }

    @Test
    fun rapidSnapshotsReachSerializedWriterInOrderAndFinishAfterUiCloses() = runBlocking {
        val ownerJob = Job()
        val editor = CoroutineScope(coroutineContext + ownerJob)
        val allowFirstCommit = CompletableDeferred<Unit>()
        val serializedWriter = Mutex() // DataStore serializes edit transactions.
        val entered = mutableListOf<String>()
        val committed = mutableListOf<String>()
        val firstSnapshot = """{"v":3,"elements":[{"id":"touchpad"}]}"""
        val deletedSnapshot = """{"v":3,"elements":[]}"""
        val write: suspend (String) -> Unit = { snapshot ->
            entered += snapshot
            serializedWriter.withLock {
                if (snapshot == firstSnapshot) allowFirstCommit.await()
                committed += snapshot
            }
        }

        val first = editor.persistGamepadConfig(firstSnapshot, write)
        val deleted = editor.persistGamepadConfig(deletedSnapshot, write)
        assertEquals(listOf(firstSnapshot, deletedSnapshot), entered)
        assertTrue(committed.isEmpty())
        editor.cancel()
        allowFirstCommit.complete(Unit)
        first.join()
        deleted.join()
        ownerJob.join()
        assertEquals(listOf(firstSnapshot, deletedSnapshot), committed)
        assertEquals(deletedSnapshot, committed.last())
    }
}
