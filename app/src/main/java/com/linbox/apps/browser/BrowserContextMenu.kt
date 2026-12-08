package com.linbox.apps.browser

import androidx.compose.foundation.border

import androidx.compose.material3.MaterialTheme

import android.content.Intent
import android.net.Uri
import android.widget.Toast
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.focusable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsHoveredAsState
import androidx.compose.foundation.hoverable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.key.*
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.material3.Button
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.TextButton
import kotlin.math.roundToInt

/** Rendered as the last child of BrowserContent: clipped to IE, never a Popup/platform menu. */
@Composable
internal fun BrowserContextMenuHost(
    target: BrowserContextTarget?,
    manager: TabManager,
    hostVisible: Boolean,
    rootX: Float,
    rootY: Float,
    onHome: () -> Unit,
    onPreview: (BrowserContextTarget) -> Unit,
    onDismiss: () -> Unit
) {
    val context = LocalContext.current
    var findTab by remember { mutableStateOf<BrowserTab?>(null) }
    var source by remember { mutableStateOf<String?>(null) }
    var sourceTruncated by remember { mutableStateOf(false) }
    val activeId = manager.activeTabId
    val activeUrl = manager.activeTab()?.url
    LaunchedEffect(activeId, activeUrl, hostVisible) {
        findTab?.webView?.clearMatches()
        findTab = null
        source = null
        onDismiss()
    }
    target?.takeIf { hostVisible }?.let { snapshot ->
        val tab = manager.getTab(snapshot.tabId) ?: return@let
        val controller = tab.contextController
        val entries = BrowserContextPolicy.entries(snapshot, tab.canGoBack,
            tab.canGoForward, tab.isLoading, controller?.hasClipboardText() == true)
        BrowserContextMenu(entries, snapshot.anchorX - rootX, snapshot.anchorY - rootY, onDismiss) { action ->
            onDismiss()
            if (controller == null || !controller.isCurrent(snapshot)) return@BrowserContextMenu
            val view = tab.webView ?: return@BrowserContextMenu
            val link = snapshot.linkUrl.ifBlank { snapshot.url }
            fun navigate(url: String, newTab: Boolean = false) {
                if (!BrowserContextPolicy.canNavigate(url)) return
                if (newTab) manager.openTab(url) else tab.loadUrl(url)
                manager.addressInput = url
            }
            fun download(url: String, mime: String? = null) {
                if (BrowserContextPolicy.canSave(url)) BrowserDownloads.handleDownload(
                    view, url, view.settings.userAgentString, null, mime?.takeIf(String::isNotBlank))
            }
            fun share(text: String) {
                runCatching {
                    context.startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).apply {
                        type = "text/plain"; putExtra(Intent.EXTRA_TEXT, text)
                    }, "分享网页地址"))
                }.onFailure { Toast.makeText(context, "没有可用的分享应用", Toast.LENGTH_SHORT).show() }
            }
            when (action) {
                BrowserContextAction.OPEN_LINK -> navigate(link)
                BrowserContextAction.NEW_TAB_LINK -> navigate(link, true)
                BrowserContextAction.COPY_LINK -> controller.copy(link, "链接地址")
                BrowserContextAction.COPY_LINK_TEXT -> controller.copy(snapshot.linkText, "链接文字")
                BrowserContextAction.SAVE_LINK -> download(link)
                BrowserContextAction.SHARE_LINK -> share(link)
                BrowserContextAction.PREVIEW -> onPreview(snapshot)
                BrowserContextAction.OPEN_MEDIA -> navigate(snapshot.url)
                BrowserContextAction.NEW_TAB_MEDIA -> navigate(snapshot.url, true)
                BrowserContextAction.SAVE_MEDIA -> download(snapshot.url, snapshot.mimeType)
                BrowserContextAction.COPY_MEDIA -> controller.copy(snapshot.url, "媒体地址")
                BrowserContextAction.SHARE_MEDIA -> share(snapshot.url)
                BrowserContextAction.PLAY_PAUSE -> controller.command(snapshot, "playPause")
                BrowserContextAction.MUTE -> controller.command(snapshot, "mute")
                BrowserContextAction.LOOP -> controller.command(snapshot, "loop")
                BrowserContextAction.COPY -> if (!snapshot.password) controller.copy(snapshot.selectedText)
                BrowserContextAction.CUT -> controller.command(snapshot, "cut") {
                    if (it?.optBoolean("ok") == true && !snapshot.password) controller.copy(snapshot.selectedText)
                }
                BrowserContextAction.PASTE -> controller.clipboardText()?.let { controller.command(snapshot, "paste", it) }
                BrowserContextAction.SELECT_WORD, BrowserContextAction.SELECT_ALL ->
                    controller.command(snapshot, if (action == BrowserContextAction.SELECT_WORD) "selectWord" else "selectAll") {
                        if (it?.optBoolean("ok") == true) controller.reopen(snapshot)
                    }
                BrowserContextAction.SEARCH -> if (!snapshot.password && snapshot.selectedText.isNotBlank())
                    manager.openTab("https://www.bing.com/search?q=" + Uri.encode(snapshot.selectedText.take(2048)))
                BrowserContextAction.BACK -> tab.goBack()
                BrowserContextAction.FORWARD -> tab.goForward()
                BrowserContextAction.REFRESH -> tab.refresh()
                BrowserContextAction.STOP -> { view.stopLoading(); tab.isLoading = false }
                BrowserContextAction.HOME -> onHome()
                BrowserContextAction.COPY_PAGE -> controller.copy(snapshot.pageUrl, "网页地址")
                BrowserContextAction.FIND -> findTab = tab
                BrowserContextAction.SOURCE -> controller.command(snapshot, "source") {
                    if (it?.optBoolean("ok") == true) {
                        source = it.optString("text"); sourceTruncated = it.optBoolean("truncated")
                    }
                }
                BrowserContextAction.SAVE_PAGE -> controller.command(snapshot, "savePage") {
                    if (it?.optBoolean("ok") == true) {
                        val bytes = ("<!DOCTYPE html>\n" + it.optString("text")).toByteArray(Charsets.UTF_8)
                        val name = tab.title.replace(Regex("[\\\\/:*?\"<>|\\p{Cntrl}]"), "_").take(80).ifBlank { "webpage" } + ".html"
                        DownloadPromptBus.prompt(DownloadRequest.Data(name, "text/html", bytes.size.toLong(), bytes))
                    }
                }
            }
        }
    }
    findTab?.let { tab -> BrowserContextFindDialog(tab, { findTab = null }) }
    source?.let { text ->
        BrowserAlertDialog(
            onDismissRequest = { source = null },
            title = { Text("当前文档源码" + if (sourceTruncated) "（显示前 2 MiB）" else "") },
            text = {
                Column {
                    Text("当前 DOM 的 HTML；保存为 HTML 只包含文档，不打包图片、样式或脚本。", fontSize = 11.sp)
                    Text(text, fontFamily = FontFamily.Monospace, fontSize = 11.sp,
                        modifier = Modifier.heightIn(max = 360.dp).fillMaxWidth().background(MaterialTheme.colorScheme.surfaceContainerLow)
                            .border(1.dp, MaterialTheme.colorScheme.outlineVariant).padding(5.dp).verticalScroll(rememberScrollState()))
                }
            },
            confirmButton = { TextButton({ source = null }) { Text("关闭") } },
            dismissButton = {
                TextButton({
                    val clipboard = context.getSystemService(android.content.Context.CLIPBOARD_SERVICE) as? android.content.ClipboardManager
                    clipboard?.setPrimaryClip(android.content.ClipData.newPlainText("当前文档源码", text))
                }) { Text("复制源码") }
            }
        )
    }
}

@Composable
private fun BrowserContextMenu(entries: List<BrowserContextEntry>, x: Float, y: Float,
                               onDismiss: () -> Unit, onAction: (BrowserContextAction) -> Unit) {
    val density = LocalDensity.current
    var size by remember { mutableStateOf(IntSize.Zero) }
    var active by remember(entries) { mutableIntStateOf(entries.indexOfFirst { it.enabled }.coerceAtLeast(0)) }
    val focus = remember { FocusRequester() }
    val scroll = rememberScrollState()
    BackHandler(enabled = LocalBrowserBackEnabled.current) { onDismiss() }
    BoxWithConstraints(Modifier.fillMaxSize().clickable(remember { MutableInteractionSource() }, indication = null, onClick = onDismiss)) {
        val availableWidth = constraints.maxWidth
        val availableHeight = constraints.maxHeight
        val left = x.roundToInt().coerceIn(0, (availableWidth - size.width).coerceAtLeast(0))
        val top = y.roundToInt().coerceIn(0, (availableHeight - size.height).coerceAtLeast(0))
        Column(Modifier.offset { IntOffset(left, top) }
            .widthIn(max = with(density) { availableWidth.toDp() }).width(228.dp)
            .heightIn(max = with(density) { availableHeight.toDp() })
            .onSizeChanged { size = it }
            .background(MaterialTheme.colorScheme.surface).border(1.dp, MaterialTheme.colorScheme.outlineVariant).padding(3.dp)
            .focusRequester(focus)
            .onPreviewKeyEvent { event ->
                if (event.type != KeyEventType.KeyDown) return@onPreviewKeyEvent false
                when (event.key) {
                    Key.Escape -> { onDismiss(); true }
                    Key.Enter, Key.NumPadEnter -> { entries.getOrNull(active)?.takeIf { it.enabled }?.let { onAction(it.action) }; true }
                    Key.DirectionDown, Key.DirectionUp -> {
                        val direction = if (event.key == Key.DirectionDown) 1 else -1
                        var next = active
                        repeat(entries.size) {
                            next = (next + direction + entries.size) % entries.size
                            if (entries[next].enabled) { active = next; return@onPreviewKeyEvent true }
                        }
                        true
                    }
                    else -> false
                }
            }.focusable().verticalScroll(scroll)
        ) {
            entries.forEachIndexed { index, entry ->
                if (index > 0 && entries[index - 1].group != entry.group) {
                    Box(Modifier.fillMaxWidth().padding(vertical = 3.dp).height(2.dp).border(1.dp, MaterialTheme.colorScheme.outlineVariant))
                }
                val interaction = remember { MutableInteractionSource() }
                val hovered by interaction.collectIsHoveredAsState()
                LaunchedEffect(hovered) { if (hovered) active = index }
                val selected = entry.enabled && (hovered || active == index)
                Row(Modifier.fillMaxWidth().background(if (selected) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.surface)
                    .hoverable(interaction)
                    .clickable(enabled = entry.enabled, interactionSource = interaction, indication = null) { onAction(entry.action) }
                    .padding(horizontal = 5.dp, vertical = 4.dp)) {
                    val color = if (!entry.enabled) MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.5f) else if (selected) MaterialTheme.colorScheme.onPrimary else MaterialTheme.colorScheme.onSurface
                    Text(if (entry.checked) "✓" else "", fontSize = 12.sp, color = color, modifier = Modifier.width(19.dp))
                    Text(entry.label, fontSize = 12.sp, color = color)
                }
            }
        }
        LaunchedEffect(Unit) { focus.requestFocus() }
        // A long menu stays within a small IE viewport; keyboard movement reveals the selected row.
        LaunchedEffect(active) {
            val row = with(density) { 25.dp.roundToPx() }
            val wanted = active * row
            if (wanted < scroll.value) scroll.scrollTo(wanted)
            else if (wanted + row > scroll.value + size.height) scroll.scrollTo(wanted + row - size.height)
        }
    }
}

@Composable
private fun BrowserContextFindDialog(tab: BrowserTab, onDismiss: () -> Unit) {
    var query by remember { mutableStateOf("") }
    var matches by remember { mutableStateOf("") }
    val view = tab.webView
    DisposableEffect(view) {
        view?.setFindListener { active, count, done -> if (done) matches = if (count == 0) "没有匹配项" else "${active + 1} / $count" }
        onDispose { view?.setFindListener(null); view?.clearMatches() }
    }
    LaunchedEffect(query) { if (query.isEmpty()) { view?.clearMatches(); matches = "" } else view?.findAllAsync(query) }
    BrowserAlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("在此页中查找") },
        text = {
            Column {
                OutlinedTextField(query, { query = it }, modifier = Modifier.fillMaxWidth(), singleLine = true, label = { Text("查找内容") })
                Text(matches, fontSize = 11.sp, modifier = Modifier.padding(vertical = 4.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                    Button({ view?.findNext(false) }, enabled = query.isNotEmpty()) { Text("上一个") }
                    Button({ view?.findNext(true) }, enabled = query.isNotEmpty()) { Text("下一个") }
                }
            }
        },
        confirmButton = { TextButton(onDismiss) { Text("关闭") } }
    )
}
