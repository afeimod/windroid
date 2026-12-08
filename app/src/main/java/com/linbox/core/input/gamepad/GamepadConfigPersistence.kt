package com.linbox.core.input.gamepad

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Job
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/** Persist an already captured layout even if its editor/overlay closes.
 * Start immediately so DataStore receives rapid edits in the caller's order;
 * shield only the committed write, not the owning UI scope or other work. */
internal fun CoroutineScope.persistGamepadConfig(
    configuration: String,
    write: suspend (String) -> Unit
): Job = launch(start = CoroutineStart.UNDISPATCHED) {
    withContext(NonCancellable) {
        write(configuration)
    }
}
