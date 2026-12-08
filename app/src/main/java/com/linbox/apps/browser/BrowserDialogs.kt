package com.linbox.apps.browser

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.focusGroup
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusProperties
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.DialogProperties

private class BrowserOverlayEntry(val dismiss: () -> Unit, val content: @Composable () -> Unit)
private val LocalBrowserOverlays = staticCompositionLocalOf<MutableList<BrowserOverlayEntry>?> { null }
private val LocalBrowserFocusOwner = staticCompositionLocalOf<FocusRequester?> { null }
internal val LocalBrowserModalVisible = compositionLocalOf { false }
internal val LocalBrowserBackEnabled = compositionLocalOf { true }

@Composable
internal fun rememberBrowserOverlayDismiss(): () -> Unit {
    val entries = LocalBrowserOverlays.current
    return remember(entries) { { entries?.toList()?.forEach { it.dismiss() } } }
}

/** All portals remain under the browser's own theme and inside its clipped ComposeView. */
@Composable
internal fun BrowserOverlayHost(content: @Composable () -> Unit) {
    val entries = remember { mutableStateListOf<BrowserOverlayEntry>() }
    val focusOwner = remember { FocusRequester() }
    CompositionLocalProvider(LocalBrowserOverlays provides entries,
        LocalBrowserFocusOwner provides focusOwner,
        LocalBrowserModalVisible provides entries.isNotEmpty()) {
        Box(Modifier.fillMaxSize().focusRequester(focusOwner).focusGroup()) {
            content()
            entries.toList().forEach { entry -> key(entry) { entry.content() } }
        }
    }
}

@OptIn(androidx.compose.ui.ExperimentalComposeUiApi::class)
@Composable
internal fun BrowserDialog(
    onDismissRequest: () -> Unit,
    properties: DialogProperties = DialogProperties(),
    content: @Composable () -> Unit
) {
    val entries = LocalBrowserOverlays.current
    val currentContent by rememberUpdatedState(content)
    val dismiss by rememberUpdatedState(onDismissRequest)
    val modal: @Composable () -> Unit = {
        BackHandler(enabled = LocalBrowserBackEnabled.current && properties.dismissOnBackPress) { dismiss() }
        val modalFocus = remember { FocusRequester() }
        val owner = LocalBrowserFocusOwner.current
        DisposableEffect(owner) {
            owner?.saveFocusedChild()
            onDispose { owner?.restoreFocusedChild() }
        }
        LaunchedEffect(Unit) { modalFocus.requestFocus() }
        // Preserve local focus and pointer capture; no Android Dialog/Popup escapes the host.
        Box(Modifier.fillMaxSize().focusRequester(modalFocus)
            .focusProperties { exit = { FocusRequester.Cancel } }.focusGroup()) {
            Box(
                Modifier.fillMaxSize().background(MaterialTheme.colorScheme.scrim.copy(alpha = 0.32f))
                    .clickable(remember { MutableInteractionSource() }, indication = null) {
                        if (properties.dismissOnClickOutside) dismiss()
                    },
                contentAlignment = Alignment.Center
            ) {
                Box(Modifier.fillMaxSize().padding(8.dp), contentAlignment = Alignment.Center) {
                    currentContent()
                }
            }
        }
    }
    if (entries == null) modal() else {
        val latestModal by rememberUpdatedState(modal)
        val entry = remember { BrowserOverlayEntry({ dismiss() }) { latestModal() } }
        DisposableEffect(entries, entry) {
            entries.add(entry)
            onDispose { entries.remove(entry) }
        }
    }
}

@Composable
internal fun BrowserAlertDialog(
    onDismissRequest: () -> Unit,
    confirmButton: @Composable () -> Unit,
    modifier: Modifier = Modifier,
    dismissButton: (@Composable () -> Unit)? = null,
    title: (@Composable () -> Unit)? = null,
    text: (@Composable () -> Unit)? = null,
    containerColor: Color = MaterialTheme.colorScheme.surfaceContainerHigh,
    titleContentColor: Color = MaterialTheme.colorScheme.onSurface,
    textContentColor: Color = MaterialTheme.colorScheme.onSurfaceVariant
) {
    BrowserDialog(onDismissRequest) {
        BoxWithConstraints(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
            Surface(modifier.widthIn(max = 560.dp).fillMaxWidth().heightIn(max = maxHeight)
                .clickable(remember { MutableInteractionSource() }, indication = null) { },
                shape = MaterialTheme.shapes.extraLarge, color = containerColor,
                contentColor = textContentColor, tonalElevation = 6.dp) {
                Column(Modifier.padding(20.dp)) {
                    if (title != null) {
                        CompositionLocalProvider(LocalContentColor provides titleContentColor) {
                            ProvideTextStyle(MaterialTheme.typography.titleLarge) { title() }
                        }
                        Spacer(Modifier.height(16.dp))
                    }
                    if (text != null) Box(Modifier.weight(1f, fill = false).fillMaxWidth()
                        .verticalScroll(rememberScrollState())) {
                        CompositionLocalProvider(LocalContentColor provides textContentColor) {
                            ProvideTextStyle(MaterialTheme.typography.bodyMedium) { text() }
                        }
                    }
                    Row(Modifier.fillMaxWidth().padding(top = 16.dp),
                        horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.End),
                        verticalAlignment = Alignment.CenterVertically) {
                        dismissButton?.invoke()
                        confirmButton()
                    }
                }
            }
        }
    }
}
