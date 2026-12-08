package com.linbox.apps.browser

import androidx.compose.material3.MaterialTheme

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.DialogProperties
import com.linbox.core.input.keyboardAware
import androidx.compose.material3.Button
import androidx.compose.material3.Checkbox
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Slider
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import kotlin.math.roundToInt

/** One immutable snapshot is committed by SettingsStore.setInternetOptions. */
internal data class BrowserOptionsDraft(
    val home: String,
    val uaMode: String,
    val browserMode: String,
    val view3dEnabled: Boolean,
    val view3dSensitivity: Float,
    val preferences: BrowserPreferences
)

/** Kept by BrowserContent while tools temporarily replace the options portal. */
@Stable
internal class BrowserOptionsState(initial: BrowserOptionsDraft) {
    var baseline by mutableStateOf(initial)
        private set
    var draft by mutableStateOf(initial)
    var category by mutableIntStateOf(0)
    var message by mutableStateOf<String?>(null)
    var saving by mutableStateOf(false)
    val dirty: Boolean get() = draft != baseline

    fun synchronize(saved: BrowserOptionsDraft) {
        if (!dirty && !saving) {
            baseline = saved
            draft = saved
        }
    }

    fun saved(value: BrowserOptionsDraft) {
        baseline = value
        draft = value
    }

    fun discard() {
        draft = baseline
        message = null
    }
}

internal data class BrowserToolAction(val label: String, val invoke: () -> Unit)

/** Uses the existing BrowserDialog portal; never creates an Android dialog window. */
@Composable
internal fun BrowserSettingsPanel(
    state: BrowserOptionsState,
    actions: List<BrowserToolAction>,
    onSave: suspend (BrowserOptionsDraft) -> Unit,
    onClearData: suspend (history: Boolean, cache: Boolean, cookies: Boolean, siteStorage: Boolean) -> String,
    onDismiss: () -> Unit
) {
    val coroutineScope = rememberCoroutineScope()
    var pendingTool by remember { mutableStateOf<BrowserToolAction?>(null) }
    var confirmClear by remember { mutableStateOf(false) }
    var clearHistory by remember { mutableStateOf(true) }
    var clearCache by remember { mutableStateOf(true) }
    var clearCookies by remember { mutableStateOf(false) }
    var clearStorage by remember { mutableStateOf(false) }
    var clearing by remember { mutableStateOf(false) }
    var clearReport by remember { mutableStateOf<String?>(null) }
    val categoryScrollStates = List(5) { rememberScrollState() }
    val draft = state.draft
    fun change(value: BrowserOptionsDraft) { state.draft = value; state.message = null }
    fun preferences(value: BrowserPreferences) = change(state.draft.copy(preferences = value))
    fun cancel() { if (!state.saving && !clearing) { state.discard(); onDismiss() } }
    fun runTool(action: BrowserToolAction) {
        if (state.dirty) pendingTool = action else action.invoke()
    }
    fun save(close: Boolean, after: (() -> Unit)? = null) {
        if (state.saving) return
        val home = BrowserSettingsPolicy.homepage(state.draft.home)
        if (home == null) {
            state.category = 0
            state.message = "请输入有效的 HTTP(S) 主页网址，或留空使用内置主页。"
            return
        }
        val value = state.draft.copy(home = home, preferences = state.draft.preferences.normalized())
        coroutineScope.launch {
            state.saving = true
            state.message = null
            try {
                onSave(value)
                state.saved(value)
                state.message = "Internet 选项已应用。"
                if (close) onDismiss()
                after?.invoke()
            } catch (error: Exception) {
                if (error is CancellationException) throw error
                state.message = "保存失败：${error.message ?: "请重试"}"
            } finally {
                state.saving = false
            }
        }
    }

    BrowserDialog(
        onDismissRequest = ::cancel,
        properties = DialogProperties(dismissOnClickOutside = false, usePlatformDefaultWidth = false)
    ) {
        MaterialTheme {
            BoxWithConstraints(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                val compact = maxWidth < 520.dp
                val panelHeight = minOf(maxHeight, 540.dp)
                Column(
                    Modifier.widthIn(max = 740.dp).fillMaxWidth().height(panelHeight)
                        .background(MaterialTheme.colorScheme.surface).border(1.dp, MaterialTheme.colorScheme.outlineVariant).border(1.dp, MaterialTheme.colorScheme.outlineVariant)
                        .clickable(remember { MutableInteractionSource() }, null) { }
                ) {
                    Row(
                        Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.surfaceContainerHigh)
                            .padding(4.dp), verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text("Internet 选项", color = MaterialTheme.colorScheme.onSurface, fontWeight = FontWeight.Bold,
                            fontSize = 12.sp, modifier = Modifier.weight(1f))
                        Button(::cancel, enabled = !state.saving && !clearing, modifier = Modifier.size(20.dp),
                            contentPadding = PaddingValues(0.dp)) { Text("×") }
                    }
                    val categories = listOf("常规", "内容", "隐私与安全", "兼容与 3D", "工具")
                    Row(Modifier.weight(1f).fillMaxWidth().padding(6.dp)) {
                        if (!compact) {
                            Column(Modifier.width(126.dp).fillMaxHeight().background(MaterialTheme.colorScheme.surfaceContainerLow).border(1.dp, MaterialTheme.colorScheme.outlineVariant).padding(4.dp)) {
                                Text("Internet 选项", fontWeight = FontWeight.Bold, modifier = Modifier.padding(4.dp))
                                categories.forEachIndexed { index, label ->
                                    Text("${if (state.category == index) "▾" else "▸"} $label",
                                        color = if (state.category == index) MaterialTheme.colorScheme.onPrimary else MaterialTheme.colorScheme.onSurface,
                                        modifier = Modifier.fillMaxWidth()
                                            .background(if (state.category == index) MaterialTheme.colorScheme.primary else Color.Transparent)
                                            .clickable(enabled = !state.saving) { state.category = index }.padding(6.dp))
                                }
                            }
                            Spacer(Modifier.width(8.dp))
                        }
                        Column(Modifier.weight(1f).fillMaxHeight()) {
                            if (compact) {
                                Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState())) {
                                    categories.forEachIndexed { index, label ->
                                        Box(Modifier.background(if (state.category == index) MaterialTheme.colorScheme.primaryContainer else MaterialTheme.colorScheme.surface)
                                            .border(1.dp, MaterialTheme.colorScheme.outlineVariant)
                                            .clickable(enabled = !state.saving) { state.category = index }
                                            .padding(horizontal = 8.dp, vertical = 6.dp)) {
                                            Text(label, fontWeight = if (state.category == index) FontWeight.Bold else FontWeight.Normal)
                                        }
                                    }
                                }
                            } else {
                                Text(categories[state.category], fontWeight = FontWeight.Bold,
                                    modifier = Modifier.fillMaxWidth().padding(bottom = 6.dp))
                            }
                            // Each category owns one independent, bounded vertical scroll position.
                            key(state.category) {
                                Column(Modifier.weight(1f).fillMaxWidth().background(MaterialTheme.colorScheme.surface).border(1.dp, MaterialTheme.colorScheme.outlineVariant)
                                    .verticalScroll(categoryScrollStates[state.category]).padding(10.dp),
                                    verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                    when (state.category) {
                                        0 -> {
                                            OptionsGroup("浏览器外观") { BrowserAppearanceSettings() }
                                            OptionsGroup("主页") {
                                                Text("选择打开浏览器及点击主页按钮时显示的页面。")
                                                val homeText = if (draft.home == BrowserSettingsPolicy.BUILT_IN_HOME) "" else draft.home
                                                OutlinedTextField(homeText, { change(draft.copy(home = it)) },
                                                    label = { Text("主页网址（留空为内置主页）") }, singleLine = true,
                                                    enabled = !state.saving,
                                                    modifier = Modifier.fillMaxWidth().keyboardAware(
                                                        value = { if (state.draft.home == BrowserSettingsPolicy.BUILT_IN_HOME) "" else state.draft.home },
                                                        onValue = { change(state.draft.copy(home = it)) }, singleLine = true))
                                                Button({ change(draft.copy(home = BrowserSettingsPolicy.BUILT_IN_HOME)) }, enabled = !state.saving) { Text("使用内置主页") }
                                            }
                                            OptionsGroup("搜索") {
                                                Text("地址栏和首页搜索使用同一搜索引擎。")
                                                listOf("bing" to "必应", "baidu" to "百度", "google" to "Google", "duckduckgo" to "DuckDuckGo").forEach { (id, label) ->
                                                    OptionsRadio(label, draft.preferences.searchEngine == id, !state.saving) {
                                                        preferences(draft.preferences.copy(searchEngine = id))
                                                    }
                                                }
                                            }
                                            OptionsGroup("首页背景与快捷网站") {
                                                Text("背景和快捷网站通过现有管理工具修改；操作前可保留或应用当前设置草稿。")
                                                actions.filter { it.label in listOf("主页快捷网站", "设置背景", "恢复默认背景") }.forEach { action ->
                                                    Button({ runTool(action) }, enabled = !state.saving) { Text(action.label) }
                                                }
                                            }
                                        }
                                        1 -> {
                                            OptionsGroup("网页内容") {
                                                OptionsCheck("启用 JavaScript", draft.preferences.javaScriptEnabled, !state.saving) { preferences(draft.preferences.copy(javaScriptEnabled = it)) }
                                                OptionsCheck("显示网页图片", draft.preferences.loadImages, !state.saving) { preferences(draft.preferences.copy(loadImages = it)) }
                                                OptionsCheck("启用 DOM 网站存储", draft.preferences.domStorageEnabled, !state.saving) { preferences(draft.preferences.copy(domStorageEnabled = it)) }
                                                OptionsCheck("允许网页自动弹出新窗口 / 标签", draft.preferences.allowPopups, !state.saving) { preferences(draft.preferences.copy(allowPopups = it)) }
                                                OptionsCheck("播放媒体前需要用户操作", draft.preferences.mediaRequiresGesture, !state.saving) { preferences(draft.preferences.copy(mediaRequiresGesture = it)) }
                                            }
                                            OptionsGroup("文字与编码") {
                                                Text("网页内容与编码修改会重载网页，请先保存页面内的工作。", color = MaterialTheme.colorScheme.onSurfaceVariant)
                                                Text("文字缩放：${draft.preferences.textZoom}%")
                                                Slider(draft.preferences.textZoom.toFloat(), { preferences(draft.preferences.copy(textZoom = it.roundToInt())) },
                                                    valueRange = 50f..200f, steps = 29, enabled = !state.saving)
                                                Button({ preferences(draft.preferences.copy(textZoom = 100)) }, enabled = !state.saving) { Text("恢复 100%") }
                                                listOf("UTF-8", "GBK", "GB18030", "ISO-8859-1").forEach { encoding ->
                                                    OptionsRadio("默认编码：$encoding", draft.preferences.textEncoding == encoding, !state.saving) {
                                                        preferences(draft.preferences.copy(textEncoding = encoding))
                                                    }
                                                }
                                            }
                                        }
                                        2 -> {
                                            OptionsGroup("Cookie 与浏览记录") {
                                                OptionsCheck("接受网站 Cookie", draft.preferences.acceptCookies, !state.saving) { preferences(draft.preferences.copy(acceptCookies = it)) }
                                                OptionsCheck("接受第三方 Cookie", draft.preferences.acceptThirdPartyCookies, !state.saving && draft.preferences.acceptCookies) { preferences(draft.preferences.copy(acceptThirdPartyCookies = it)) }
                                                OptionsCheck("记录浏览历史", draft.preferences.rememberHistory, !state.saving) { preferences(draft.preferences.copy(rememberHistory = it)) }
                                                OptionsCheck("阻止 HTTPS 网页加载不安全内容", draft.preferences.blockMixedContent, !state.saving) { preferences(draft.preferences.copy(blockMixedContent = it)) }
                                            }
                                            OptionsGroup("网站能力请求") {
                                                Text("关闭后拒绝网站对应的请求；开启后仍需系统权限及网站授权。")
                                                OptionsCheck("允许请求摄像头", draft.preferences.allowCamera, !state.saving) { preferences(draft.preferences.copy(allowCamera = it)) }
                                                OptionsCheck("允许请求麦克风", draft.preferences.allowMicrophone, !state.saving) { preferences(draft.preferences.copy(allowMicrophone = it)) }
                                                OptionsCheck("允许请求位置信息", draft.preferences.allowLocation, !state.saving) { preferences(draft.preferences.copy(allowLocation = it)) }
                                            }
                                            OptionsGroup("删除浏览数据") {
                                                OptionsCheck("浏览历史", clearHistory, !clearing) { clearHistory = it }
                                                OptionsCheck("网页缓存", clearCache, !clearing) { clearCache = it }
                                                OptionsCheck("Cookie（将退出网站登录）", clearCookies, !clearing) { clearCookies = it }
                                                OptionsCheck("网站存储（可能清除离线进度）", clearStorage, !clearing) { clearStorage = it }
                                                Text("书签、下载文件与 XP 桌面文件会保留。清理独立执行，不会保存选项草稿。", color = MaterialTheme.colorScheme.onSurfaceVariant)
                                                Button({ confirmClear = true }, enabled = !clearing && !state.saving && (clearHistory || clearCache || clearCookies || clearStorage)) {
                                                    Text(if (clearing) "正在清理…" else "删除所选数据…")
                                                }
                                            }
                                        }
                                        3 -> {
                                            OptionsGroup("网站与浏览模式") {
                                                OptionsCheck("使用桌面网站 User-Agent", draft.uaMode == "desktop", !state.saving) { change(draft.copy(uaMode = if (it) "desktop" else "mobile")) }
                                                Text("应用网页内容、编码或浏览模式修改会重载网页，请先保存页面内的工作。")
                                                listOf("default" to "默认", "compatibility" to "IE11 兼容仿真", "speed" to "极速").forEach { (id, label) ->
                                                    OptionsRadio(label, draft.browserMode == id, !state.saving) { change(draft.copy(browserMode = id)) }
                                                }
                                                Text("IE11 模式只模拟 UA 和部分 IE 特征；不提供 Trident / ActiveX。", color = MaterialTheme.colorScheme.onSurfaceVariant)
                                            }
                                            OptionsGroup("3D 游戏鼠标视角") {
                                                OptionsCheck("启用鼠标视角旋转", draft.view3dEnabled, !state.saving) { change(draft.copy(view3dEnabled = it)) }
                                                Text("灵敏度 ×${String.format("%.1f", draft.view3dSensitivity)}")
                                                Slider(draft.view3dSensitivity, { change(draft.copy(view3dSensitivity = it)) },
                                                    valueRange = 0.2f..3f, enabled = !state.saving && draft.view3dEnabled)
                                                Text("应用设置后，先点击游戏画面锁定视角，再按住拖动；上下为俯仰、左右为转向。页面保持原样，游戏响应模拟鼠标事件。")
                                                Text("若视角不转，请再点击一次画面。双指缩放仍可使用；浏览普通网页时可关闭此项。")
                                            }
                                        }
                                        else -> {
                                            OptionsGroup("浏览器工具") {
                                                Text("从当前 LinBrowser 窗口调用工具。未保存设置可应用或保留草稿。")
                                                actions.forEach { action ->
                                                    Button({ runTool(action) }, enabled = !state.saving && !clearing,
                                                        modifier = Modifier.fillMaxWidth()) {
                                                        Text(action.label, modifier = Modifier.weight(1f))
                                                        Text("›")
                                                    }
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                    state.message?.let { Text(it, color = if (it.startsWith("保存失败") || it.startsWith("请输入")) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurface,
                        fontSize = 11.sp, maxLines = 2, modifier = Modifier.fillMaxWidth().padding(horizontal = 10.dp, vertical = 3.dp)) }
                    Row(Modifier.fillMaxWidth().border(1.dp, MaterialTheme.colorScheme.outlineVariant).padding(7.dp), horizontalArrangement = Arrangement.spacedBy(6.dp, Alignment.End)) {
                        Button({ save(close = true) }, enabled = !state.saving && !clearing) { Text(if (state.saving) "保存中…" else "确定") }
                        Button(::cancel, enabled = !state.saving && !clearing) { Text("取消") }
                        Button({ save(close = false) }, enabled = state.dirty && !state.saving && !clearing) { Text("应用") }
                    }
                }
            }
        }
    }
    pendingTool?.let { tool ->
        BrowserAlertDialog(
            onDismissRequest = { pendingTool = null }, title = { Text("尚未应用的 Internet 选项") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("打开“${tool.label}”前如何处理设置？保留草稿后，可重新打开 Internet 选项继续编辑。")
                    Button({ pendingTool = null; save(close = false, after = tool.invoke) }, enabled = !state.saving,
                        modifier = Modifier.fillMaxWidth()) { Text("应用并继续") }
                    Button({ pendingTool = null; tool.invoke() }, enabled = !state.saving,
                        modifier = Modifier.fillMaxWidth()) { Text("保留草稿并继续") }
                }
            },
            confirmButton = { Button({ pendingTool = null }) { Text("返回") } }
        )
    }
    if (confirmClear) {
        BrowserAlertDialog(
            onDismissRequest = { confirmClear = false }, title = { Text("删除浏览数据") },
            text = { Text("将删除：${listOfNotNull(if (clearHistory) "历史记录" else null, if (clearCache) "网页缓存" else null,
                if (clearCookies) "Cookie / 登录状态" else null, if (clearStorage) "网站存储 / 离线进度" else null).joinToString("、")}。\n书签、下载文件和 XP 桌面文件不会删除。此操作无法撤销。") },
            confirmButton = { Button({
                confirmClear = false
                coroutineScope.launch {
                    clearing = true
                    try {
                        val result = onClearData(clearHistory, clearCache, clearCookies, clearStorage)
                        clearReport = result
                        state.message = if (result.contains("失败")) "部分数据清理失败，请查看结果。" else "浏览数据清理已完成。"
                    } catch (error: Exception) {
                        if (error is CancellationException) throw error
                        state.message = "清理失败：${error.message ?: "请重试"}"
                        clearReport = state.message
                    } finally { clearing = false }
                }
            }) { Text("删除") } },
            dismissButton = { Button({ confirmClear = false }) { Text("取消") } }
        )
    }
    clearReport?.let { report ->
        BrowserAlertDialog(
            onDismissRequest = { clearReport = null },
            title = { Text("浏览数据清理结果") },
            text = { Text(report) },
            confirmButton = { Button({ clearReport = null }) { Text("确定") } }
        )
    }
}

@Composable
private fun OptionsGroup(title: String, content: @Composable ColumnScope.() -> Unit) {
    Column(Modifier.fillMaxWidth().border(1.dp, MaterialTheme.colorScheme.outlineVariant).padding(8.dp),
        verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Text(title, fontWeight = FontWeight.Bold, color = MaterialTheme.colorScheme.primary)
        content()
    }
}

@Composable
private fun OptionsCheck(label: String, checked: Boolean, enabled: Boolean, change: (Boolean) -> Unit) {
    Row(Modifier.fillMaxWidth().clickable(enabled = enabled) { change(!checked) }, verticalAlignment = Alignment.CenterVertically) {
        Checkbox(checked, change, enabled = enabled)
        Text(label, color = if (enabled) MaterialTheme.colorScheme.onSurface else MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.5f), modifier = Modifier.weight(1f))
    }
}

@Composable
private fun OptionsRadio(label: String, selected: Boolean, enabled: Boolean, select: () -> Unit) {
    Row(Modifier.fillMaxWidth().clickable(enabled = enabled, onClick = select), verticalAlignment = Alignment.CenterVertically) {
        RadioButton(selected, select, enabled = enabled)
        Text(label, color = if (enabled) MaterialTheme.colorScheme.onSurface else MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.5f), modifier = Modifier.weight(1f))
    }
}
