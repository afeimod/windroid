package com.linbox.apps.browser

import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.*
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.material3.Button
import androidx.compose.material3.TextButton
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.positionInWindow
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import com.linbox.core.input.keyboardAware
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import com.winoid.desktop.R
import com.linbox.LinBoxApp
import com.linbox.core.window.LaunchMode
import com.linbox.core.window.WindowContentScope
import com.linbox.core.window.AppDef
import com.linbox.core.window.WindowManager
import com.linbox.data.db.entity.BookmarkEntity
import com.linbox.data.model.DesktopItemType
import com.linbox.util.ImmersiveMode
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/**
 * 浏览器应用定义。
 *
 * v2.8 功能清单：
 * - 多标签页（TabManager，标签专属 WebView 常驻缓存，切换不重建）
 * - 前进/后退/刷新/主页
 * - 地址栏（自动补全 https://）
 * - 本地 SWF 文件和配套资源目录读取（通过 SAF 选择）
 * - 书签管理（持久化到 Room）
 * - 历史记录（持久化到 Room）
 * - 首页快捷导航（百度/B站/GitHub/必应等）
 * - window.open / target=_blank / 表单弹窗 → 真实新标签
 * - 真全屏（隐藏状态栏/导航键/任务栏/标签栏/工具栏，左上角悬浮按钮或返回键恢复窗口；
 *   v2.16 已移除旧版“双击页面退出全屏”手势，避免与网页游戏双击操作冲突）
 * - HTML5 视频全屏（DecorView 覆盖层，满屏播放）
 * - v2.16.3 浏览器设置：3D 视角旋转（鼠标视角模式，参照 GameBox 重做）——
 *   开启后先点击游戏画面（触发模拟 Pointer Lock 锁定），再按住拖动即可
 *   旋转游戏视角：拖动增量合成 mousemove(movementX/Y) 注入页面，
 *   由游戏自身旋转相机/视角（用于电脑网页游戏），页面不做任何视觉变换
 */
val BrowserApp = AppDef(
    id = "browser",
    displayName = "LinBrowser",
    iconAsset = "app:browser",
    launchMode = LaunchMode.FLOATING,
    defaultWidth = 980.dp,
    defaultHeight = 640.dp,
    pinnedToTaskbar = true,
    pinnedToDesktop = true
) { scope ->
    BrowserContent(scope)
}

/** Visibility bridge for the embedded native host; hidden windows dismiss window-level UI. */
internal object BrowserHostVisibilityBus {
    private val listeners = java.util.concurrent.ConcurrentHashMap<String, (Boolean) -> Unit>()
    private val activeListeners = java.util.concurrent.ConcurrentHashMap<String, (Boolean) -> Unit>()
    private val fullscreenListeners = java.util.concurrent.ConcurrentHashMap<String, (Boolean) -> Unit>()
    private val visibleValues = java.util.concurrent.ConcurrentHashMap<String, Boolean>()
    private val activeValues = java.util.concurrent.ConcurrentHashMap<String, Boolean>()
    private val fullscreenValues = java.util.concurrent.ConcurrentHashMap<String, Boolean>()

    fun observe(sessionId: String, listener: (Boolean) -> Unit) {
        listeners[sessionId] = listener
        listener(visibleValues[sessionId] ?: true)
    }

    fun remove(sessionId: String) {
        listeners.remove(sessionId)
        activeListeners.remove(sessionId)
        fullscreenListeners.remove(sessionId)
        visibleValues.remove(sessionId)
        activeValues.remove(sessionId)
        fullscreenValues.remove(sessionId)
    }

    fun observeActive(sessionId: String, listener: (Boolean) -> Unit) {
        activeListeners[sessionId] = listener
        listener(activeValues[sessionId] ?: false)
    }

    fun observeFullscreen(sessionId: String, listener: (Boolean) -> Unit) {
        fullscreenListeners[sessionId] = listener
        listener(fullscreenValues[sessionId] ?: false)
    }

    fun setActive(sessionId: String, active: Boolean) {
        activeValues[sessionId] = active
        activeListeners[sessionId]?.invoke(active)
    }

    fun setFullscreen(sessionId: String, fullscreen: Boolean) {
        fullscreenValues[sessionId] = fullscreen
        fullscreenListeners[sessionId]?.invoke(fullscreen)
    }

    fun setVisible(sessionId: String, visible: Boolean) {
        visibleValues[sessionId] = visible
        listeners[sessionId]?.invoke(visible)
    }
}

@Composable
internal fun BrowserContent(
    scope: WindowContentScope,
    onExit: (() -> Unit)? = null,
    onStateChanged: (() -> Unit)? = null,
    embeddedHost: Boolean = false,
    onDesktopFullscreenChanged: ((Boolean) -> Unit)? = null
) {
    val context = LocalContext.current
    val app = LinBoxApp.get()
    val scope0 = rememberCoroutineScope()
    // Do not create or restore a tab until persisted preferences are available.
    val loadedPreferences: BrowserPreferences? by app.settingsStore.browserPreferences.collectAsState(initial = null)
    val browserPreferences = loadedPreferences
    if (browserPreferences == null) {
        Box(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.surface), contentAlignment = Alignment.Center) {
            Text("LinBrowser：正在载入设置…", color = MaterialTheme.colorScheme.onSurface, fontSize = 12.sp,
                modifier = Modifier.background(MaterialTheme.colorScheme.surfaceContainerLow).border(1.dp, MaterialTheme.colorScheme.outlineVariant).padding(8.dp))
        }
        return
    }
    val wm = remember { WindowManager.get() }
    var hostVisible by remember { mutableStateOf(true) }
    var hostActive by remember { mutableStateOf(!embeddedHost) }
    // 监听 WindowManager 变化（用于 isTrueFullscreen 状态切换时工具栏图标立即更新）
    var wmRevision by remember { mutableStateOf(0) }
    LaunchedEffect(Unit) { wm.observe { wmRevision++ } }
    val isFullscreen = remember(wmRevision) { scope.windowState.isTrueFullscreen }
    // v6.0：全屏切换统一入口 —— 窗口模式走 WindowManager（notify 驱动
    // wmRevision），安卓全屏页模式（窗口不在列表）直接翻转状态 +
    // 手动触发重组。
    fun setFullscreen(enabled: Boolean, notifyDesktop: Boolean = false): Boolean {
        if (enabled && (!hostVisible || (embeddedHost && !hostActive))) return false
        val current = scope.windowState.isTrueFullscreen
        if (current == enabled) return true
        val inWm = wm.windows.any { it.id == scope.windowState.id }
        if (inWm) {
            if (current != enabled) wm.toggleTrueFullscreen(scope.windowState.id)
        } else {
            scope.windowState.isTrueFullscreen = enabled
            wmRevision++
        }
        if (notifyDesktop) onDesktopFullscreenChanged?.invoke(enabled)
        return true
    }
    fun toggleFullscreen() {
        setFullscreen(!scope.windowState.isTrueFullscreen, notifyDesktop = true)
    }

    val launchUrl = scope.windowState.launchArgs["url"]
    val launchType = scope.windowState.launchArgs["type"]

    // ===== 会话（TabManager 挂在 BrowserSessions 注册表，跨最小化存活）=====
    val tabManager = remember(scope.windowState.id) {
        BrowserSessions.getOrCreate(scope.windowState.id)
    }
    tabManager.preferences = browserPreferences
    LaunchedEffect(browserPreferences) {
        BrowserSessions.applyPreferences(browserPreferences)
    }
    SideEffect { onStateChanged?.invoke() }
    var flashInfo by remember { mutableStateOf<String?>(null) }
    fun showFlashInfo() {
        val tab = tabManager.activeTab() ?: return
        val engine = androidx.webkit.WebViewCompat.getCurrentWebViewPackage(context)?.versionName ?: "未知"
        flashInfo = "WebView：$engine\n${tab.flashDiagnostics.snapshot()}"
        val requestId = java.util.UUID.randomUUID().toString()
        tab.webView?.evaluateJavascript("window.__linboxRequestFlashDiagnostics&&window.__linboxRequestFlashDiagnostics('$requestId');", null)
        android.os.Handler(android.os.Looper.getMainLooper()).postDelayed({
            if (flashInfo == null || tab.webView == null) return@postDelayed
            tab.webView?.evaluateJavascript("JSON.stringify(window.__linboxFlashDiagnostics&&window.__linboxFlashDiagnostics['$requestId']||[])") { value ->
                val detailText = runCatching {
                    val parsed = org.json.JSONTokener(value ?: "null").nextValue() as? String ?: "[]"
                    val frames = org.json.JSONArray(parsed)
                    buildList {
                        for (i in 0 until frames.length()) {
                            val frame = frames.optJSONObject(i) ?: continue
                            val host = frame.optString("host", "未知主机").take(253)
                            val players = frame.optJSONArray("players") ?: continue
                            if (players.length() == 0) add("Frame $host：没有检测到 Flash 播放器")
                            for (j in 0 until players.length()) {
                                val player = players.optJSONObject(j) ?: continue
                                val state = player.optInt("state", -1)
                                val status = when (state) {
                                    2 -> "SWF 已读取"
                                    1 -> "播放器初始化中"
                                    else -> "播放器状态 $state"
                                }
                                val width = player.optInt("width", 0)
                                val height = player.optInt("height", 0)
                                if (width > 0 && height > 0) {
                                    val type = if (player.optBoolean("as3")) "AS3" else "AS2"
                                    add("Frame $host：$status；$type SWF ${player.optInt("swfVersion")}；${width}×${height}；${player.optInt("frameRate")}fps；播放 ${player.optBoolean("playing")}")
                                } else add("Frame $host：$status；正在等待 SWF 元数据")
                            }
                        }
                    }.ifEmpty { listOf("未检测到主框架或 iframe 播放器。请结合下面的 CORS 和资源错误记录；资源仍在加载时稍后重试。") }.joinToString("\\n")
                }.getOrElse { "iframe 诊断暂不可用：${it.javaClass.simpleName}" }
                if (flashInfo != null) flashInfo = "浏览模式：${when (tabManager.browserMode) { "compatibility" -> "IE11 兼容仿真"; "speed" -> "极速"; else -> "默认" }}\nWebView：$engine\n${tab.flashDiagnostics.snapshot()}\n\n$detailText"
            }
        }, 1500)
    }
    flashInfo?.let { info ->
        BrowserAlertDialog(
            onDismissRequest = { flashInfo = null },
            title = { Text("Flash 运行与渲染") },
            text = {
                Column {
                    Text(info)
                    Spacer(Modifier.height(12.dp))
                    Text("此面板只报告 Ruffle 实际渲染后端。IE11 兼容模式只模拟 UA 与少量 IE 特征，不是 Trident 内核，也不支持 ActiveX。")
                }
            },
            confirmButton = { TextButton(onClick = { flashInfo = null }) { Text("关闭") } },
            dismissButton = {
                TextButton(onClick = {
                    val clipboard = context.getSystemService(android.content.Context.CLIPBOARD_SERVICE) as android.content.ClipboardManager
                    clipboard.setPrimaryClip(android.content.ClipData.newPlainText("Flash 运行信息", info))
                }) { Text("复制信息") }
            }
        )
    }
    var localGames by remember { mutableStateOf<List<LocalFlashStore.Game>>(emptyList()) }
    var localFlashError by remember { mutableStateOf<String?>(null) }
    val swfPicker = remember { DesktopOpenLauncher("打开本地 SWF") { uri ->
        if (uri != null) scope0.launch {
            try {
                val game = withContext(Dispatchers.IO) { LocalFlashStore.openFile(context, uri) }
                tabManager.openTab(game.url)
            } catch (error: Exception) {
                localFlashError = error.message ?: "无法打开 SWF 文件"
            }
        }
    } }
    val swfDirectoryPicker = remember { DesktopDirectoryLauncher { uri ->
        if (uri != null) scope0.launch {
            try {
                val games = withContext(Dispatchers.IO) { LocalFlashStore.openNativeDirectory(context, uri) }
                when (games.size) {
                    0 -> localFlashError = "所选目录没有 SWF 文件"
                    1 -> tabManager.openTab(games.first().url)
                    else -> localGames = games
                }
            } catch (error: Exception) {
                localFlashError = error.message ?: "无法读取游戏目录"
            }
        }
    } }
    if (localGames.isNotEmpty()) {
        BrowserAlertDialog(
            onDismissRequest = { localGames = emptyList() },
            title = { Text("选择入口 SWF") },
            text = {
                Column {
                    Text("配套文件按原目录结构读取，请选择游戏主文件。")
                    localGames.forEach { game ->
                        TextButton(onClick = { tabManager.openTab(game.url); localGames = emptyList() }) {
                            Text(game.name)
                        }
                    }
                }
            },
            confirmButton = { TextButton(onClick = { localGames = emptyList() }) { Text("取消") } }
        )
    }
    localFlashError?.let { message ->
        BrowserAlertDialog(
            onDismissRequest = { localFlashError = null },
            title = { Text("本地 Flash") },
            text = { Text(message) },
            confirmButton = { TextButton(onClick = { localFlashError = null }) { Text("确定") } }
        )
    }
    // 窗口真正关闭时销毁全部 WebView（修复"关了浏览器还在响"复发）；
    // 注意不能挂在 onDispose 上 —— 最小化也会触发 onDispose
    DisposableEffect(scope.windowState.id) {
        scope.windowState.onClose = { BrowserSessions.destroy(scope.windowState.id) }
        onDispose { }
    }

    // 桌面/手机模式（持久化，切换后立即重载当前页生效）
    val uaMode by app.settingsStore.browserUaMode.collectAsState(initial = "desktop")
    val browserMode by app.settingsStore.browserPerformanceMode.collectAsState(initial = "default")
    SideEffect {
        tabManager.uaMode = uaMode
        tabManager.browserMode = browserMode
    }
    LaunchedEffect(browserMode, uaMode) {
        tabManager.tabs.forEach { BrowserEngine.applyBrowserMode(it, tabManager) }
    }
    fun setBrowserMode(mode: String) {
        scope0.launch { app.settingsStore.setBrowserPerformanceMode(mode) }
    }
    fun toggleUaMode() {
        val next = if (uaMode == "desktop") "mobile" else "desktop"
        scope0.launch { app.settingsStore.setBrowserUaMode(next) }
    }

    // ===== v2.16.3：浏览器设置 —— 3D 视角旋转（鼠标视角模式，参照 GameBox 重做） =====
    // 开启后：先点击游戏画面（模拟 Pointer Lock 锁定），再按住拖动 = 转视角
    //（ZoomPinchLayout 旁路观察拖动 → View3dController 累积增量 → 页面 rAF
    // 取走并派发 mousemove(movementX/Y)），游戏自身完成视角旋转；
    // 灵敏度可调，全部持久化到 DataStore。
    val view3dEnabled by app.settingsStore.browser3dEnabled.collectAsState(initial = false)
    val view3dSensitivity by app.settingsStore.browser3dSensitivity.collectAsState(initial = 1f)

    // 状态同步到控制器（手势层/JS 桥直接读，避免每帧穿过 Compose）；
    // 关闭时同时清空残留增量，避免下次开启时视角跳变
    // v2.19：开关切换时对已加载页面补注入/停止 rAF pull 循环 ——
    // onPageFinished 只覆盖之后的导航，且普通页面不该常驻每帧 JNI
    SideEffect {
        val wasEnabled = View3dController.enabled
        View3dController.enabled = view3dEnabled
        View3dController.sensitivity = view3dSensitivity
        if (!view3dEnabled) {
            View3dController.reset()
            tabManager.tabs.forEach { t ->
                t.webView?.let { wv ->
                    runCatching {
                        wv.evaluateJavascript(
                            "try{window.__linboxLookStop&&window.__linboxLookStop()}catch(e){}", null
                        )
                    }
                }
            }
        } else if (!wasEnabled) {
            tabManager.tabs.forEach { t ->
                t.webView?.let { wv ->
                    runCatching {
                        wv.evaluateJavascript(View3dController.LOOK_SETUP_SCRIPT, null)
                    }
                }
            }
        }
    }

    // 用户设置的主页（默认 LinBox 速度页 linbox://home）
    val defaultHome by app.settingsStore.defaultBrowserHome.collectAsState(initial = "linbox://home")
    fun navigateBack() {
        val tab = tabManager.activeTab() ?: return
        when {
            tab.webView?.canGoBack() == true -> tab.goBack()
            tabManager.tabs.size > 1 -> tabManager.closeTab(tab.id)
            tab.url != defaultHome -> {
                tab.loadUrl(defaultHome)
                tabManager.addressInput = if (defaultHome == "linbox://home") "" else defaultHome
            }
            else -> onExit?.invoke() ?: (context as? android.app.Activity)?.finish()
        }
    }
    val activeUrl = tabManager.activeTab()?.url.orEmpty()
    val currentBookmarkFlow = remember(activeUrl) { app.database.bookmarkDao().observeByUrl(activeUrl) }
    val currentBookmark by currentBookmarkFlow.collectAsState(initial = null)

    var showBookmarks by remember { mutableStateOf(false) }
    var showHistory by remember { mutableStateOf(false) }
    var showTabSwitcher by remember { mutableStateOf(false) }
    var showBrowserMenu by remember { mutableStateOf(false) }
    var showDownloads by remember { mutableStateOf(false) }
    val savedOptions = BrowserOptionsDraft(defaultHome, uaMode, browserMode, view3dEnabled, view3dSensitivity, browserPreferences)
    val optionsState = remember { BrowserOptionsState(savedOptions) }
    LaunchedEffect(savedOptions) { optionsState.synchronize(savedOptions) }
    var contextTarget by remember { mutableStateOf<BrowserContextTarget?>(null) }
    var contextRootX by remember { mutableFloatStateOf(0f) }
    var contextRootY by remember { mutableFloatStateOf(0f) }
    var mediaPreviewTarget by remember { mutableStateOf<BrowserContextTarget?>(null) }
    val dismissHostOverlays = rememberBrowserOverlayDismiss()
    DisposableEffect(scope.windowState.id) {
        val sessionId = scope.windowState.id
        BrowserHostVisibilityBus.observe(sessionId) {
            hostVisible = it
            if (!it) dismissHostOverlays()
        }
        BrowserHostVisibilityBus.observeActive(sessionId) { hostActive = it }
        BrowserHostVisibilityBus.observeFullscreen(sessionId) { setFullscreen(it, notifyDesktop = false) }
        onDispose { BrowserHostVisibilityBus.remove(sessionId) }
    }
    LaunchedEffect(hostVisible) {
        if (!hostVisible) {
            flashInfo = null
            localGames = emptyList()
            localFlashError = null
            optionsState.discard()
            showDownloads = false
            showBookmarks = false
            showHistory = false
            showTabSwitcher = false
            showBrowserMenu = false
            contextTarget = null
            mediaPreviewTarget = null
            tabManager.hideCustomView()
            DownloadPromptBus.cancel()
            ResourceSnifferPanelBus.close()
            com.linbox.core.input.VirtualKeyboardController.hide()
        }
    }
    val toggleCurrentBookmark = {
        val url = tabManager.activeTab()?.url?.takeIf { it.isNotBlank() && it != "linbox://home" }
            ?: tabManager.addressInput
        if (url.isNotBlank() && url != "linbox://home") {
            val activeTab = tabManager.activeTab()
            val title = activeTab?.title?.takeIf { it.isNotBlank() && it != "新标签" } ?: url
            val faviconB64 = activeTab?.faviconPng?.let {
                runCatching { android.util.Base64.encodeToString(it, android.util.Base64.NO_WRAP) }.getOrNull()
            }
            scope0.launch {
                val dao = app.database.bookmarkDao()
                val existing = dao.findByUrl(url)
                if (existing == null) {
                    dao.insert(BookmarkEntity(title = title, url = url, favicon = faviconB64))
                } else {
                    dao.delete(existing)
                }
            }
        }
    }

    // 启动时打开初始标签（会话已存在标签时跳过 —— 最小化恢复不重开）
    LaunchedEffect(Unit) {
        if (tabManager.tabs.isEmpty()) {
            val initialUrl = when {
                launchUrl.isNullOrEmpty() -> defaultHome
                launchType == DesktopItemType.SHORTCUT_FILE.name && launchUrl.startsWith("content://") -> launchUrl
                else -> normalizeUrl(launchUrl)
            }
            tabManager.openTab(initialUrl)
        }
    }

    // 进入真全屏时重新断言隐藏系统状态栏/导航键（部分系统会重新显示系统栏）
    LaunchedEffect(isFullscreen) {
        if (isFullscreen && !tabManager.embeddedCustomViews) {
            ImmersiveMode.applyTo(context)
        }
    }
    // 视频全屏（DecorView 覆盖层）显示期间同样隐藏系统栏
    val inVideoFullscreen = tabManager.customView != null
    LaunchedEffect(inVideoFullscreen) {
        if (inVideoFullscreen && !tabManager.embeddedCustomViews) {
            ImmersiveMode.applyTo(context)
        }
    }

    CompositionLocalProvider(LocalBrowserBackEnabled provides (hostVisible && hostActive)) {
        if (tabManager.embeddedCustomViews) {
            tabManager.customView?.let { fullscreenView ->
                BrowserDialog(onDismissRequest = { tabManager.hideCustomView() }) {
                AndroidView(
                    factory = { android.widget.FrameLayout(it) },
                    modifier = Modifier.fillMaxSize(),
                    update = { container ->
                        if (fullscreenView.parent !== container) {
                            (fullscreenView.parent as? android.view.ViewGroup)?.removeView(fullscreenView)
                            container.removeAllViews()
                            container.addView(fullscreenView, android.widget.FrameLayout.LayoutParams(-1, -1))
                        }
                    },
                    onReset = null,
                    onRelease = { it.removeAllViews() }
                )
            }
        }
    }
    }

    // 真全屏时的返回键 → 退出全屏恢复窗口
    //（v2.16：双击页面退出已移除；v6.10（用户：“浏览器原本有个退出全屏的
    // 按钮可以去掉了，因为悬浮球有了”）：左上角 FullscreenExitButton 已移除，
    // 退出全屏由悬浮球「浏览器快捷 → 全屏/退出全屏」或系统返回键完成）
    BackHandler(enabled = hostVisible && hostActive && isFullscreen && !inVideoFullscreen) {
        toggleFullscreen()
    }
    BackHandler(enabled = hostVisible && hostActive && !isFullscreen && !inVideoFullscreen) {
        navigateBack()
    }

    // v6.5：自定义背景启用时窗口底半透明 —— 背景图透出（内容色/字色不变，
    // 可读性优先）
    val winBg = MaterialTheme.colorScheme.surface
    CompositionLocalProvider(LocalBrowserBackEnabled provides (hostVisible && hostActive)) {
    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(winBg)
            .onGloballyPositioned { coordinates ->
                val position = coordinates.positionInWindow()
                contextRootX = position.x
                contextRootY = position.y
            }
    ) {
        Column(modifier = Modifier.fillMaxSize().background(winBg)) {

            // Desktop tabs remain available in every window size and orientation.
            if (!isFullscreen) {
                TabBar(
                    tabs = tabManager.tabs,
                    activeTabId = tabManager.activeTabId,
                    onTabClick = { id -> tabManager.switchTo(id) },
                    onCloseTab = { id -> tabManager.closeTab(id) },
                    onNewTab = { tabManager.openTab("linbox://home") }
                )
            }

            // ===== 工具栏（真全屏时隐藏；点左上角悬浮按钮或按返回键恢复窗口） =====
            // Back/forward stay beside the address field; tools also remain in Internet options.
            // Window width, rather than device orientation, determines toolbar wrapping.
            if (!isFullscreen) {
                Toolbar(
                    address = tabManager.addressInput,
                    onAddressChange = { tabManager.addressInput = it },
                    canGoBack = tabManager.activeTab()?.let { it.url != "linbox://home" && it.canGoBack } == true,
                    canGoForward = tabManager.activeTab()?.let { it.url != "linbox://home" && it.canGoForward } == true,
                    onBack = { tabManager.activeTab()?.goBack() },
                    onForward = { tabManager.activeTab()?.goForward() },
                    onGo = {
                        val url = normalizeUrl(tabManager.addressInput)
                        val tab = tabManager.getTab(tabManager.activeTabId)
                        if (tab != null && url.isNotEmpty()) {
                            // v2.16.2：tab.loadUrl 立即加载（已有 WebView 时不再
                            // 等 update 块重组触发，修复"点前往无反应"；历史记录
                            // 由引擎在 onPageStarted 统一写入）
                            tab.loadUrl(url)
                            tabManager.addressInput = url
                        }
                    },
                    isBookmarked = currentBookmark != null,
                    onBookmark = toggleCurrentBookmark,
                    onSettings = { showBrowserMenu = true }
                )
            }

            // v6.9（用户："浏览器里的快捷设置也移动到悬浮球里，识别浏览器后就
            // 显示"）：工具条动作注册进 BrowserQuickBus —— 悬浮球「浏览器快捷」
            // 组经此投递；ua/全屏状态变化时重注册（标签实时刷新）。注意放在
            // !isFullscreen 条件块之外：真全屏时工具条隐藏，悬浮球是这些动作的
            // 唯一入口，总线不能随工具条一起注销。
            DisposableEffect(uaMode, browserMode, isFullscreen) {
                BrowserQuickBus.register(
                    uaDesktop = uaMode == "desktop",
                    browserMode = browserMode,
                    fs = isFullscreen,
                    onBack = { navigateBack() },
                    onForward = { tabManager.getTab(tabManager.activeTabId)?.goForward() },
                    onRefresh = { tabManager.getTab(tabManager.activeTabId)?.refresh() },
                    onHome = {
                        tabManager.getTab(tabManager.activeTabId)?.loadUrl(defaultHome)
                        tabManager.addressInput = if (defaultHome == "linbox://home") "" else defaultHome
                    },
                    onToggleUa = { toggleUaMode() },
                    onSetBrowserMode = { setBrowserMode(it) },
                    onToggleFs = { toggleFullscreen() },
                     onSetFs = { setFullscreen(it, notifyDesktop = false) },
                    onShowBookmarks = { showBookmarks = !showBookmarks },
                    onShowHistory = { showHistory = !showHistory },
                    onShowTabs = { showTabSwitcher = true },
                    onFlashInfo = { showFlashInfo() },
                    onOpenSwf = { swfPicker.launch(arrayOf("*/*")) },
                    onOpenSwfDirectory = { swfDirectoryPicker.launch(null) },
                    onPickBackground = { HomeBgManager.pick() },
                    onClearBackground = { HomeBgManager.clear() },
                    onToggleView3d = { optionsState.category = 3; showBrowserMenu = true },
                    onOpenSniffer = { com.linbox.apps.browser.ResourceSnifferPanelBus.open() },
                    onShowSystemKeyboard = {
                        tabManager.activeTab()?.webView?.let { webView ->
                            webView.requestFocus()
                            if (webView is ExposedWebView) {
                                if (webView.hasExplicitIme()) webView.hideSystemKeyboard()
                                else webView.showSystemKeyboard()
                            } else {
                                val inputMethod = context.getSystemService(android.content.Context.INPUT_METHOD_SERVICE) as android.view.inputmethod.InputMethodManager
                                inputMethod.showSoftInput(webView, android.view.inputmethod.InputMethodManager.SHOW_IMPLICIT)
                            }
                        }
                    },
                    onBookmark = toggleCurrentBookmark,
                    // LinBrowser 独立版：悬浮球「关闭浏览器」→ 收起应用回桌面
                    //（标签会话跨进出存活，再进不丢）
                    onExit = {
                        BrowserSessions.destroy(scope.windowState.id)
                        if (onExit != null) onExit()
                        else (context as? android.app.Activity)?.finishAndRemoveTask()
                    }
                )
                onDispose { BrowserQuickBus.unregister() }
            }

            // ===== 内容区 =====
            // v2.16：移除旧版“双击页面退出全屏”手势（与网页游戏的双击操作冲突、
            // 误触率高）；v6.10（用户：“浏览器原本有个退出全屏的按钮可以去掉了，
            // 因为悬浮球有了”）：左上角 FullscreenExitButton 亦已移除 ——
            // 退出全屏由悬浮球「浏览器快捷 → 全屏/退出全屏」或系统返回键完成。
            // v2.16.2：旧版"整页 graphicsLayer 透视旋转"已移除（3D 视角旋转
            // 重做为鼠标视角模式：拖动注入鼠标事件由游戏自身转视角，见
            // View3dController；v2.16.3 参照 GameBox 重做为模拟 Pointer Lock
            // + mousemove(movementX/Y) 派发，触摸旁路不拦截）。
            Box(
                modifier = Modifier
                    .weight(1f)
                    .fillMaxWidth()
            ) {
                val activeTab = tabManager.getTab(tabManager.activeTabId)
                if (activeTab != null) {
                    val url = activeTab.url
                    if (url == "linbox://home" || url.isEmpty()) {
                        // v1.2.0（用户需求 2）：主页按方向分流 ——
                        // 竖屏 = 手机版主页（搜索框 + 宫格，v1.1.0 形态）；
                        // 横屏 = 旧版 LinBox 桌面式主页（大 Logo + 横排快捷，
                        // 用户：“横屏时还用之前的ui，竖屏用手机版ui”）
                        val landscape = LocalConfiguration.current.orientation ==
                            android.content.res.Configuration.ORIENTATION_LANDSCAPE
                        val homeNavigate: (String) -> Unit = { target ->
                            val finalUrl = normalizeUrl(target)
                            val tab = tabManager.getTab(tabManager.activeTabId)
                            if (tab != null) {
                                // home → 真实 URL：tab.webView 为空时 factory 创建并延迟加载；
                                // 已有 WebView 时 update 块负责 loadUrl
                                tab.url = finalUrl
                                tab.title = finalUrl
                                tabManager.addressInput = finalUrl
                            }
                        }
                        if (landscape) {
                            BrowserHomeLandscape(onNavigate = homeNavigate)
                        } else {
                            BrowserHomePage(onNavigate = homeNavigate)
                        }
                    } else {
                        // key(activeTab.id)：每个标签独立的组合位置 → 各自的 AndroidView。
                        // WebView 本身常驻缓存（切换标签不销毁），切回时原样恢复。
                        // v2.14.3：+ renderEpoch —— 渲染进程崩溃重建 WebView 时强制
                        // 重组，factory 走"无缓存"分支创建新实例并自动重载。
                        key(activeTab.id, activeTab.renderEpoch) {
                            WebViewContainer(
                                tab = activeTab,
                                tabManager = tabManager,
                                hostVisible = hostVisible,
                                hostActive = hostActive,
                                uaMode = uaMode,
                                onContextRequested = { contextTarget = it },
                                onContextDismiss = { contextTarget = null },
                                onRetry = { tabManager.getTab(tabManager.activeTabId)?.refresh() },
                                embeddedHost = embeddedHost,
                                scrollbarInputBlocked = contextTarget != null || mediaPreviewTarget != null
                            )
                        }
                    }
                }
            }

            if (showTabSwitcher) {
                TabSwitcherDialog(
                    tabs = tabManager.tabs,
                    activeTabId = tabManager.activeTabId,
                    onSelect = { id -> tabManager.switchTo(id); showTabSwitcher = false },
                    onCloseTab = { id -> tabManager.closeTab(id) },
                    onNewTab = { tabManager.openTab("linbox://home"); showTabSwitcher = false },
                    onDismiss = { showTabSwitcher = false }
                )
            }
            if (showBrowserMenu) {
                val toolActions = listOf(
                    BrowserToolAction("后退") { navigateBack(); showBrowserMenu = false },
                    BrowserToolAction("前进") { tabManager.activeTab()?.goForward(); showBrowserMenu = false },
                    BrowserToolAction("刷新页面") { tabManager.activeTab()?.refresh(); showBrowserMenu = false },
                    BrowserToolAction("主页") {
                        tabManager.activeTab()?.loadUrl(defaultHome)
                        tabManager.addressInput = if (defaultHome == "linbox://home") "" else defaultHome
                        showBrowserMenu = false
                    },
                    BrowserToolAction("标签页") { showBrowserMenu = false; showTabSwitcher = true },
                    BrowserToolAction("书签") { showBrowserMenu = false; showBookmarks = true },
                    BrowserToolAction(if (currentBookmark != null) "取消收藏当前页" else "收藏当前页") { toggleCurrentBookmark(); showBrowserMenu = false },
                    BrowserToolAction("历史记录") { showBrowserMenu = false; showHistory = true },
                    BrowserToolAction("下载管理") { showBrowserMenu = false; showDownloads = true },
                    BrowserToolAction(if (isFullscreen) "退出全屏" else "全屏") { toggleFullscreen(); showBrowserMenu = false },
                    BrowserToolAction("调用手机键盘") { showBrowserMenu = false; BrowserQuickBus.showSystemKeyboard?.invoke() },
                    BrowserToolAction("Flash 运行诊断") { showBrowserMenu = false; showFlashInfo() },
                    BrowserToolAction("打开本地 SWF") { showBrowserMenu = false; swfPicker.launch(arrayOf("*/*")) },
                    BrowserToolAction("打开 SWF 资源目录") { showBrowserMenu = false; swfDirectoryPicker.launch(null) },
                    BrowserToolAction("资源嗅探") { showBrowserMenu = false; ResourceSnifferPanelBus.open() },
                    BrowserToolAction("3D 视角操作说明") { optionsState.category = 3 },
                    BrowserToolAction("主页快捷网站") { tabManager.openTab("linbox://home"); showBrowserMenu = false },
                    BrowserToolAction("设置背景") { showBrowserMenu = false; HomeBgManager.pick() },
                    BrowserToolAction("恢复默认背景") { showBrowserMenu = false; HomeBgManager.clear() },
                    BrowserToolAction("关闭浏览器") { showBrowserMenu = false; BrowserQuickBus.exitBrowser?.invoke() }
                )
                BrowserSettingsPanel(
                    state = optionsState,
                    actions = toolActions,
                    onSave = { value ->
                        app.settingsStore.setInternetOptions(
                            defaultHome = value.home,
                            uaMode = value.uaMode,
                            browserMode = value.browserMode,
                            view3dEnabled = value.view3dEnabled,
                            view3dSensitivity = value.view3dSensitivity,
                            preferences = value.preferences
                        )
                    },
                    onClearData = { history, cache, cookies, siteStorage ->
                        BrowserDataCleaner.clear(context, history, cache, cookies, siteStorage)
                    },
                    onDismiss = { showBrowserMenu = false }
                )
            }
            if (showDownloads) BrowserDownloadsPanel(onClose = { showDownloads = false })
            mediaPreviewTarget?.let { target ->
                BrowserMediaPreviewDialog(
                    url = target.url,
                    pageUrl = tabManager.activeTab()?.url.orEmpty(),
                    title = if (target.kind == "video") "视频预览" else "原图预览",
                    isVideo = target.kind == "video",
                    onDismiss = { mediaPreviewTarget = null }
                )
            }

            // ===== 书签/历史侧边面板 =====
            if (showBookmarks) {
                BookmarksPanel(
                    onSelect = { url ->
                        tabManager.addressInput = url
                        tabManager.getTab(tabManager.activeTabId)?.loadUrl(url)
                        showBookmarks = false
                    },
                    onClose = { showBookmarks = false }
                )
            }
            if (showHistory) {
                HistoryPanel(
                    onSelect = { url ->
                        tabManager.addressInput = url
                        tabManager.getTab(tabManager.activeTabId)?.loadUrl(url)
                        showHistory = false
                    },
                    onClose = { showHistory = false }
                )
            }

        } // end Column
        BrowserContextMenuHost(
            target = contextTarget,
            manager = tabManager,
            hostVisible = hostVisible,
            rootX = contextRootX,
            rootY = contextRootY,
            onHome = {
                tabManager.activeTab()?.loadUrl(defaultHome)
                tabManager.addressInput = if (defaultHome == "linbox://home") "" else defaultHome
            },
            onPreview = { target ->
                        if (target.url.startsWith("blob:")) {
                            val webView = tabManager.activeTab()?.webView
                            val quotedUrl = org.json.JSONObject.quote(target.url)
                            val tag = if (target.kind == "video") "video" else "img"
                            webView?.evaluateJavascript("""
                                (function(){
                                  var overlay=document.createElement('div');
                                  overlay.style.cssText='position:fixed;inset:0;z-index:2147483647;background:#000;display:flex;align-items:center;justify-content:center';
                                  var media=document.createElement('$tag');
                                  media.src=$quotedUrl;
                                  media.style.cssText='max-width:100%;max-height:100%;object-fit:contain';
                                  if('$tag'==='video'){media.controls=true;media.playsInline=true;}
                                  var close=document.createElement('button');
                                  close.textContent='关闭预览';
                                  close.style.cssText='position:absolute;right:16px;top:16px;z-index:1;padding:10px 14px';
                                  close.onclick=function(){try{media.pause&&media.pause();}catch(e){}overlay.remove();};
                                  overlay.appendChild(media);overlay.appendChild(close);document.body.appendChild(overlay);
                                })();
                            """.trimIndent(), null)
                        } else {
                            mediaPreviewTarget = target
                        }
            },
            onDismiss = { contextTarget = null }
        )
    } // end Box (browser root)
    }
}

/**
 * WebView 容器：渲染网页。
 *
 * v2.8 关键设计：
 * - WebView 由 [BrowserEngine.ensureWebView] 按【标签】缓存 —— 切换标签只是
 *   attach/detach；onRelease 仅在标签关闭（destroyPending）时销毁。
 * - 首次加载通过 view.post{} 推迟到 attach/layout 之后执行，修复
 *   "页面加载完成但 WebView 永不绘制（黑屏）"的首帧竞态。
 * - client 由引擎一次性创建，UI 回调经 TabManager.ui 路由到当前组合。
 * - HTML5 视频全屏时，返回键退出全屏。
 */
@Composable
private fun WebViewContainer(
    tab: BrowserTab,
    tabManager: TabManager,
    hostVisible: Boolean,
    hostActive: Boolean,
    uaMode: String,
    onContextRequested: (BrowserContextTarget) -> Unit,
    onContextDismiss: () -> Unit,
    onRetry: () -> Unit = {},
    embeddedHost: Boolean = false,
    scrollbarInputBlocked: Boolean = false
) {
    var loadProgress by remember { mutableStateOf(if (tab.webView == null) 0 else 100) }
    var errorMessage by remember { mutableStateOf<String?>(null) }

    // 注册 UI 回调（带属主令牌：切换标签时只有仍持有路由的一方才清理，
    // 避免新标签的注册被旧标签的 onDispose 误清）
    val uiToken = remember { Any() }
    DisposableEffect(tab.id) {
        tabManager.ui = object : TabUiCallbacks {
            override fun onUrlChanged(url: String) {
                tabManager.addressInput = url
            }

            override fun onUrlSync(url: String) {
                tabManager.addressInput = url
            }

            override fun onTitleChanged(title: String) {
                // 标题经 tab.title 反映到标签栏
            }

            override fun onProgressChanged(progress: Int) {
                loadProgress = progress
            }

            override fun onError(message: String?) {
                errorMessage = message
            }

            override fun onContextMenu(target: BrowserContextTarget) {
                onContextRequested(target)
            }

            override fun onContextMenuDismiss() {
                onContextDismiss()
            }
        }
        tabManager.uiOwner = uiToken
        onDispose {
            if (tabManager.uiOwner === uiToken) {
                tabManager.ui = null
                tabManager.uiOwner = null
            }
        }
    }

    // 视频全屏（DecorView 覆盖层）期间：返回键退出视频全屏
    val inVideoFullscreen = tabManager.customView != null
    BackHandler(enabled = hostVisible && hostActive && inVideoFullscreen) {
        tabManager.hideCustomView()
    }

    Box(modifier = Modifier.fillMaxSize().background(MaterialTheme.colorScheme.surface)) {
        AndroidView(
            factory = { ctx ->
                // v2.14.7：AndroidView 承载 ZoomPinchLayout（手势仲裁容器），
                // WebView 作为其子 View —— 双指缩放 30%~100% 缩小域由容器
                // 拦截手势并动态改写 viewport meta 实现（v2.14.9：
                // width=原宽/z + 钳制 scale=窗口宽/画布宽，整页等比变小且
                // 任何比例下精确铺满窗口宽 —— 桌面 Chrome Ctrl+减号 同源
                // 语义，无 letterbox 灰边；v2.14.7/8 的 body.zoom 方案
                // 因两侧灰边被用户否决）。100% 以上仍由
                // 原生捏合处理，默认排版与 v2.14.4 完全一致（零注入）
                val zoomLayout = ZoomPinchLayout(ctx)
                val wv = BrowserEngine.ensureWebView(ctx, tab, tabManager)
                BrowserEngine.setPageActive(tab, true)
                zoomLayout.setWebView(wv, tab.viewZoom)
                // v2.15：注册为虚拟手柄输入目标（显示中的标签即玩家所在页面）
                com.linbox.core.input.gamepad.GamepadController.attachWebView(wv)
                // 缩放值写回标签（切标签恢复 / 导航重置的同步点）
                zoomLayout.onZoomChanged = { z -> tab.viewZoom = z }
                // v2.14.4：标记已被 AndroidView 认领（弹窗临时挂载场景下，
                // closeTab 据此判断 onRelease 会不会来，防泄漏/遮挡）
                tab.claimedByUi = true
                // 首次加载：推迟到 attach/layout 之后（view.post），
                // 避免 Chromium 以 0x0 surface 开始加载导致首帧黑屏
                if (!tab.hasLoadedOnce) {
                    val target = tab.url
                    if (target.isNotEmpty() && !target.startsWith("linbox://") && !target.startsWith("about:")) {
                        tab.hasLoadedOnce = true
                        tab.lastRequestedUrl = target
                        wv.post {
                            if (tab.webView === wv) {
                                wv.loadUrl(target)
                            }
                        }
                    }
                }
                zoomLayout
            },
            update = { zoomLayout ->
                // 重新绑定（tab.webView 在 onRelease 后可能被置空）。
                // setWebView 内部含换绑逻辑（旧容器剥离/重复绑定安全），
                // 并按 tab.viewZoom 恢复缩放（导航重置后同步回 100%）
                val webview = tab.webView
                if (webview != null) {
                    zoomLayout.setWebView(webview, tab.viewZoom)
                    zoomLayout.onZoomChanged = { z -> tab.viewZoom = z }
                    // v2.15：确保当前显示的 WebView 持有手柄输入目标
                    com.linbox.core.input.gamepad.GamepadController.attachWebView(webview)
                } else {
                    return@AndroidView
                }
                // UA 模式切换（当前激活标签实时生效）：设置后立即重载
                val desiredUa = BrowserEngine.desiredUa(uaMode, tabManager.browserMode)
                if (webview.settings.userAgentString != desiredUa) {
                    try {
                        webview.settings.userAgentString = desiredUa
                        webview.reload()
                    } catch (_: Exception) {
                    }
                }
                // 地址栏/首页/书签导航：目标 URL 变化且与最近请求不同时才加载，
                // 且同样通过 post{} 确保视图已 attach
                val target = tab.url
                if (target.isNotEmpty() && !target.startsWith("linbox://") && target != tab.lastRequestedUrl) {
                    errorMessage = null
                    tab.hasLoadedOnce = true
                    tab.lastRequestedUrl = target
                    webview.post {
                        if (tab.webView === webview) {
                            webview.loadUrl(target)
                        }
                    }
                }
            },
            onRelease = { zoomLayout ->
                BrowserEngine.setPageActive(tab, false)
                // 解除容器对 WebView 的引用（WebView 生命周期由引擎管理）
                zoomLayout.detachWebView()
                // 虚拟手柄：解除输入目标注册（v2.15）
                com.linbox.core.input.gamepad.GamepadController.detachWebView(tab.webView)
                // 仅当标签被关闭时销毁 WebView；
                // 普通切换标签保留（缓存复用，切回即恢复原状态）
                // v2.15.3：closeTab/destroyAll 不再提前置空 tab.webView，
                // 此处真正读取引用执行销毁，销毁后置空防重复
                if (tab.destroyPending) {
                    tab.webView?.let {
                        BrowserEngine.destroyWebView(it)
                        tab.webView = null
                    }
                }
            },
            modifier = Modifier.fillMaxSize()
        )

        // 虚拟手柄：把当前显示的 WebView 注册为输入目标（v2.15）
        // 兜底：factory/attach 时序之外，任重组时重读 tab.webView 作为 key 刷新注册
        LaunchedEffect(tab.id, tab.webView) {
            tab.webView?.let {
                com.linbox.core.input.gamepad.GamepadController.attachWebView(it)
            }
        }

        // Shared desktop pointer drives the right-edge scrollbar in embedded mode.
        BrowserScrollbarOverlay(tab = tab, inputBlocked = scrollbarInputBlocked || inVideoFullscreen)

        // 加载进度条
        if (loadProgress in 1 until 100) {
            Box(Modifier.fillMaxWidth().align(Alignment.TopCenter).height(3.dp)
                .background(MaterialTheme.colorScheme.surfaceContainerLow).border(1.dp, MaterialTheme.colorScheme.outlineVariant)) {
                Box(Modifier.fillMaxWidth(loadProgress / 100f).fillMaxHeight().background(MaterialTheme.colorScheme.primary))
            }
        }

        // 错误提示层
        errorMessage?.let { msg ->
            Column(
                modifier = Modifier
                    .align(Alignment.Center)
                    .padding(24.dp),
                horizontalAlignment = Alignment.CenterHorizontally
            ) {
                Text("LinBrowser", color = MaterialTheme.colorScheme.primary, fontSize = 14.sp, fontWeight = FontWeight.Bold)
                Spacer(Modifier.height(8.dp))
                Text(
                    text = "页面加载失败",
                    color = MaterialTheme.colorScheme.onSurface,
                    fontSize = 16.sp,
                    fontWeight = FontWeight.SemiBold
                )
                Spacer(Modifier.height(4.dp))
                Text(
                    text = msg,
                    color = MaterialTheme.colorScheme.onSurface,
                    fontSize = 12.sp
                )
                Spacer(Modifier.height(16.dp))
                Button(onClick = onRetry) {
                    Text("重试")
                }
            }
        }
    }
}

/**
 * 浏览器首页：当前浏览器主题的搜索栏与站点快捷方式。
 * - 搜索引擎跟随 Internet 选项，输入网址可直达。
 * - 全部快捷方式按窗口内容宽度自动换行，不依赖设备方向。
 * - 整页可滚动（横屏矮屏下也完整可操作）
 * - v1.2.0（用户需求 5）：自定义背景（图/视频）+ 顶部半透明蒙层保可读
 */
@Composable
private fun BrowserHomePage(onNavigate: (String) -> Unit) {
    var searchText by remember { mutableStateOf("") }
    val scrollState = rememberScrollState()

    // v1.2.0（用户需求 5）：自定义主页背景（"image:/路径" / "video:/路径"）
    val app = LinBoxApp.get()
    val bgSpec by app.settingsStore.homepageBg.collectAsState(initial = "")
    val onBg = bgSpec.isNotEmpty()

    // 背景模式下文字统一白字（叠深色蒙层，图/视频上均可读）
    val fg = if (onBg) Color.White else MaterialTheme.colorScheme.onSurface
    val fgSecondary = if (onBg) Color.White.copy(alpha = 0.72f) else MaterialTheme.colorScheme.onSurfaceVariant
    val searchBarBg = MaterialTheme.colorScheme.surfaceContainerHigh

    fun submitSearch() {
        val q = searchText.trim()
        // 交给 onNavigate → normalizeUrl 判断：含 . 视为网址，否则 Bing 搜索
        if (q.isNotEmpty()) onNavigate(q)
    }

    Box(modifier = Modifier.fillMaxSize().background(MaterialTheme.colorScheme.surface)) {
        // ===== 背景层（图 / 视频，铺满裁剪） =====
        if (onBg) HomePageBgLayer(bgSpec)

        Column(
            modifier = Modifier
                .fillMaxSize()
                // 背景激活时叠深色蒙层保文字可读；否则主题底色
                .background(if (onBg) Color(0x4D000000) else MaterialTheme.colorScheme.surface)
                .verticalScroll(scrollState)
                .padding(horizontal = 16.dp),
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
        Spacer(Modifier.height(20.dp))

        // ===== 桌面浏览器标识 =====
        Box(
            modifier = Modifier
                .size(40.dp)
                .background(MaterialTheme.colorScheme.surface).border(1.dp, MaterialTheme.colorScheme.outlineVariant),
            contentAlignment = Alignment.Center
        ) {
            Image(
                painter = painterResource(R.drawable.linbrowser),
                contentDescription = "LinBrowser",
                modifier = Modifier.size(32.dp)
            )
        }
        Spacer(Modifier.height(10.dp))
        Text(
            text = "LinBrowser",
            color = fg,
            fontSize = 18.sp,
            fontWeight = FontWeight.Bold
        )

        Spacer(Modifier.height(16.dp))

        // ===== 浏览器主题搜索框 =====
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .height(32.dp)
                .background(searchBarBg).border(1.dp, MaterialTheme.colorScheme.outlineVariant)
                .padding(horizontal = 14.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Icon(
                Icons.Default.Search,
                contentDescription = "搜索",
                tint = MaterialTheme.colorScheme.primary,
                modifier = Modifier.size(19.dp)
            )
            Spacer(Modifier.width(10.dp))
            BasicTextField(
                value = searchText,
                onValueChange = { searchText = it },
                singleLine = true,
                textStyle = TextStyle(color = MaterialTheme.colorScheme.onSurface, fontSize = 12.sp),
                    cursorBrush = androidx.compose.ui.graphics.SolidColor(MaterialTheme.colorScheme.primary),
                keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
                keyboardActions = KeyboardActions(onSearch = { submitSearch() }),
                modifier = Modifier
                    .weight(1f)
                    .keyboardAware(
                        value = { searchText },
                        onValue = { searchText = it },
                        singleLine = true,
                        onEnter = { submitSearch() }
                    )
            )
            // 搜索引擎标签（点击同样触发搜索）
            Box(
                modifier = Modifier
                    .background(MaterialTheme.colorScheme.surface).border(1.dp, MaterialTheme.colorScheme.outlineVariant)
                    .clickable { submitSearch() }
                    .padding(horizontal = 10.dp, vertical = 4.dp)
            ) {
                Text(
                    "搜索",
                    color = MaterialTheme.colorScheme.onSurface,
                    fontSize = 11.sp,
                    fontWeight = FontWeight.Medium
                )
            }
        }
        Text(
            "输入关键词搜索 · 输入网址直达",
            color = fgSecondary,
            fontSize = 11.sp,
            modifier = Modifier.padding(top = 8.dp)
        )

        Spacer(Modifier.height(16.dp))

        BrowserHomeQuickLinks(onNavigate = onNavigate, dark = com.linbox.core.theme.LocalWinTheme.current.isDark || onBg)
        Spacer(Modifier.height(12.dp))
        } // end Column（内容）

    } // end Box（主页根）
}

/**
 * 横屏主页保留紧凑的大 Logo 和 70% 宽搜索栏；快捷方式按窗口宽度换行。
 * 横屏矮屏仍可纵向滚动，同享自定义背景。
 */
@Composable
private fun BrowserHomeLandscape(onNavigate: (String) -> Unit) {
    var searchText by remember { mutableStateOf("") }

    val app = LinBoxApp.get()
    val bgSpec by app.settingsStore.homepageBg.collectAsState(initial = "")
    val onBg = bgSpec.isNotEmpty()
    val fg = if (onBg) Color.White else MaterialTheme.colorScheme.onSurface
    val searchBarBg = MaterialTheme.colorScheme.surfaceContainerHigh

    fun submitSearch() {
        val q = searchText.trim()
        if (q.isNotEmpty()) onNavigate(q)
    }

    Box(modifier = Modifier.fillMaxSize().background(MaterialTheme.colorScheme.surface)) {
        if (onBg) HomePageBgLayer(bgSpec)

        Column(
            modifier = Modifier
                .fillMaxSize()
                .background(if (onBg) Color(0x4D000000) else MaterialTheme.colorScheme.surface)
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 24.dp),
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            Spacer(Modifier.height(16.dp))

            // ===== 大 Logo（旧版形态） =====
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Image(
                    painter = painterResource(R.drawable.linbrowser),
                    contentDescription = "LinBrowser",
                    modifier = Modifier.size(32.dp)
                )
                Text(
                    text = "LinBrowser",
                    color = fg,
                    fontSize = 20.sp,
                    fontWeight = FontWeight.Bold
                )
            }

            Spacer(Modifier.height(14.dp))

            // ===== 搜索栏（70% 宽，旧版形态） =====
            Row(
                modifier = Modifier
                    .fillMaxWidth(0.7f)
                    .height(32.dp)
                    .background(searchBarBg).border(1.dp, MaterialTheme.colorScheme.outlineVariant)
                    .padding(horizontal = 16.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                BasicTextField(
                    value = searchText,
                    onValueChange = { searchText = it },
                    singleLine = true,
                    textStyle = TextStyle(color = MaterialTheme.colorScheme.onSurface, fontSize = 12.sp),
                    cursorBrush = androidx.compose.ui.graphics.SolidColor(MaterialTheme.colorScheme.primary),
                    keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
                    keyboardActions = KeyboardActions(onSearch = { submitSearch() }),
                    modifier = Modifier
                        .weight(1f)
                        .keyboardAware(
                            value = { searchText },
                            onValue = { searchText = it },
                            singleLine = true,
                            onEnter = { submitSearch() }
                        )
                )
                IconButton(onClick = { submitSearch() }) {
                    Icon(
                        Icons.Default.Search,
                        contentDescription = "搜索",
                        tint = MaterialTheme.colorScheme.primary
                    )
                }
            }

            Spacer(Modifier.height(18.dp))

            BrowserHomeQuickLinks(onNavigate = onNavigate, dark = com.linbox.core.theme.LocalWinTheme.current.isDark || onBg)
            Spacer(Modifier.height(12.dp))
        } // end Column

    } // end Box
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun BrowserHomeQuickLinks(
    onNavigate: (String) -> Unit,
    dark: Boolean
) {
    val app = LinBoxApp.get()
    val context = LocalContext.current
    val coroutineScope = rememberCoroutineScope()
    val sitesJson by app.settingsStore.browserHomeSites.collectAsState(initial = "[]")
    val customLinks = remember(sitesJson) {
        runCatching {
            val array = org.json.JSONArray(sitesJson)
            List(array.length()) { index ->
                val site = array.getJSONObject(index)
                val icon = site.optString("icon", "🌐")
                QuickLink(
                    name = site.optString("name"),
                    url = site.optString("url"),
                    emoji = if (icon.startsWith("image:")) "" else icon,
                    tint = Color(0xFF64748B),
                    iconPath = icon.takeIf { it.startsWith("image:") }?.removePrefix("image:")
                )
            }
        }.getOrDefault(emptyList())
    }
    var showAddDialog by remember { mutableStateOf(false) }
    var newName by remember { mutableStateOf("") }
    var newUrl by remember { mutableStateOf("") }
    var newIcon by remember { mutableStateOf("🌐") }
    var newIconPath by remember { mutableStateOf("") }
    val iconPicker = remember { DesktopOpenLauncher("选择网站图标") { uri ->
        if (uri != null) {
            coroutineScope.launch {
                val path = withContext(Dispatchers.IO) {
                    runCatching {
                        val mime = context.contentResolver.getType(uri).orEmpty()
                        if (!mime.startsWith("image/")) return@runCatching null
                        val ext = mime.substringAfter('/', "png").substringBefore('+').take(8)
                        val dir = java.io.File(context.filesDir, "browser_home_icons").apply { mkdirs() }
                        val file = java.io.File(dir, "site_${System.currentTimeMillis()}.$ext")
                        context.contentResolver.openInputStream(uri)?.use { input ->
                            file.outputStream().use { output -> input.copyTo(output) }
                        } ?: return@runCatching null
                        file.absolutePath
                    }.getOrNull()
                }
                if (path != null) newIconPath = path
            }
        }
    } }
    val quickLinks = remember(customLinks) {
        listOf(
            QuickLink("必应", "https://www.bing.com", "🔍", Color(0xFF1498B4)),
            QuickLink("百度", "https://www.baidu.com", "🐾", Color(0xFF3B6EE8)),
            QuickLink("B站", "https://www.bilibili.com", "📺", Color(0xFFFB7299)),
            QuickLink("GitHub", "https://github.com", "🐙", Color(0xFF5B6B7C)),
            QuickLink("知乎", "https://www.zhihu.com", "📘", Color(0xFF2E7CD6)),
            QuickLink("微博", "https://weibo.com", "🐦", Color(0xFFE8762C)),
            QuickLink("淘宝", "https://www.taobao.com", "🛍️", Color(0xFFFF7A2E)),
            QuickLink("京东", "https://www.jd.com", "🐶", Color(0xFFD8332F)),
            QuickLink("抖音", "https://www.douyin.com", "🎵", Color(0xFF231F20)),
            QuickLink("豆瓣", "https://www.douban.com", "📚", Color(0xFF3BA272)),
            QuickLink("Wikipedia", "https://www.wikipedia.org", "🌍", Color(0xFF6B7B8C)),
            QuickLink("YouTube", "https://www.youtube.com", "▶️", Color(0xFFFF4433))
        ) + customLinks
    }

    // The parent page owns vertical scrolling. A non-lazy flow measures every tile
    // against this XP window's content width, including custom links and Add.
    FlowRow(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.spacedBy(12.dp, Alignment.CenterHorizontally),
        verticalArrangement = Arrangement.spacedBy(18.dp)
    ) {
        quickLinks.forEach { link ->
            QuickLinkItem(link, dark, { onNavigate(link.url) }, Modifier.width(64.dp))
        }
        QuickLinkAddItem(dark, Modifier.width(64.dp)) { showAddDialog = true }
    }

    if (showAddDialog) {
        val fieldTextColor = MaterialTheme.colorScheme.onSurface
        val fieldHintColor = MaterialTheme.colorScheme.onSurfaceVariant
        val fieldContainerColor = MaterialTheme.colorScheme.surfaceContainerHigh
        val fieldColors = OutlinedTextFieldDefaults.colors(
            focusedTextColor = fieldTextColor,
            unfocusedTextColor = fieldTextColor,
            disabledTextColor = fieldHintColor,
            focusedContainerColor = fieldContainerColor,
            unfocusedContainerColor = fieldContainerColor,
            disabledContainerColor = fieldContainerColor,
            cursorColor = MaterialTheme.colorScheme.primary,
            focusedBorderColor = MaterialTheme.colorScheme.primary,
            unfocusedBorderColor = fieldHintColor,
            focusedLabelColor = MaterialTheme.colorScheme.primary,
            unfocusedLabelColor = fieldHintColor,
            disabledLabelColor = fieldHintColor
        )
        BrowserAlertDialog(
            onDismissRequest = { showAddDialog = false },
            containerColor = MaterialTheme.colorScheme.surface,
            titleContentColor = MaterialTheme.colorScheme.onSurface,
            textContentColor = MaterialTheme.colorScheme.onSurface,
            title = { Text("添加自定义网站") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(
                        keyboardOptions = KeyboardOptions(),
                        modifier = Modifier.keyboardAware(value = { newName }, onValue = { newName = it }),
                        value = newName,
                        onValueChange = { newName = it },
                        label = { Text("名称") },
                        singleLine = true,
                        colors = fieldColors
                    )
                    OutlinedTextField(
                        keyboardOptions = KeyboardOptions(),
                        modifier = Modifier.keyboardAware(value = { newUrl }, onValue = { newUrl = it }),
                        value = newUrl,
                        onValueChange = { newUrl = it },
                        label = { Text("网址") },
                        singleLine = true,
                        colors = fieldColors
                    )
                    OutlinedTextField(
                        keyboardOptions = KeyboardOptions(),
                        modifier = Modifier.keyboardAware(value = { newIcon }, onValue = { newIcon = it }),
                        value = newIcon,
                        onValueChange = { newIcon = it.take(8) },
                        label = { Text("图标（emoji 或符号）") },
                        singleLine = true,
                        colors = fieldColors
                    )
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        if (newIconPath.isNotBlank()) {
                            val bitmap = remember(newIconPath) { decodeSiteIcon(newIconPath) }
                            if (bitmap != null) Image(bitmap.asImageBitmap(), null, Modifier.size(28.dp))
                        } else {
                            Text(newIcon.ifBlank { "🌐" }, fontSize = 28.sp)
                        }
                        TextButton(onClick = { iconPicker.launch(arrayOf("image/*")) }) {
                            Text("从相册选择图标")
                        }
                    }
                }
            },
            confirmButton = {
                TextButton(onClick = {
                    val name = newName.trim()
                    val rawUrl = newUrl.trim()
                    if (name.isNotEmpty() && rawUrl.isNotEmpty()) {
                        val url = normalizeUrl(rawUrl)
                        val icon = if (newIconPath.isNotBlank()) "image:$newIconPath" else newIcon.trim().ifBlank { "🌐" }
                        val array = runCatching { org.json.JSONArray(sitesJson) }.getOrDefault(org.json.JSONArray())
                        array.put(org.json.JSONObject().put("name", name).put("url", url).put("icon", icon))
                        coroutineScope.launch { app.settingsStore.setBrowserHomeSites(array.toString()) }
                        newName = ""
                        newUrl = ""
                        newIcon = "🌐"
                        newIconPath = ""
                        showAddDialog = false
                    }
                }) { Text("添加", color = MaterialTheme.colorScheme.primary) }
            },
            dismissButton = { TextButton(onClick = { showAddDialog = false }) { Text("取消") } }
        )
    }
}

@Composable
private fun QuickLinkAddItem(dark: Boolean, modifier: Modifier, onClick: () -> Unit) {
    Column(
        horizontalAlignment = Alignment.CenterHorizontally,
        modifier = modifier.clickable(onClick = onClick).padding(vertical = 4.dp)
    ) {
        Box(
            modifier = Modifier.size(30.dp).background(MaterialTheme.colorScheme.surface).border(1.dp, MaterialTheme.colorScheme.outlineVariant),
            contentAlignment = Alignment.Center
        ) { Icon(Icons.Default.Add, contentDescription = "添加网站", tint = MaterialTheme.colorScheme.primary, modifier = Modifier.size(20.dp)) }
        Spacer(Modifier.height(6.dp))
        Text("添加", color = if (dark) Color.White else MaterialTheme.colorScheme.onSurface, fontSize = 12.sp, maxLines = 1)
    }
}

private fun decodeSiteIcon(path: String): android.graphics.Bitmap? = runCatching {
    val bounds = android.graphics.BitmapFactory.Options().apply { inJustDecodeBounds = true }
    android.graphics.BitmapFactory.decodeFile(path, bounds)
    val sample = maxOf(1, maxOf(bounds.outWidth, bounds.outHeight) / 128)
    android.graphics.BitmapFactory.decodeFile(path, android.graphics.BitmapFactory.Options().apply { inSampleSize = sample })
}.getOrNull()

private data class QuickLink(
    val name: String,
    val url: String,
    val emoji: String,
    val tint: Color,
    val iconPath: String? = null
)

/**
 * v1.2.0（用户需求 5）：主页背景层 —— "image:/路径" 静态图 /
 * "video:/路径" 循环静音视频，铺满裁剪（ContentScale.Crop /
 * SCALE_TO_FIT_WITH_CROPPING）。不拦截触摸：仅绘制层，点击穿透到
 * 内容 Column（背景层不挂任何 pointerInput）。
 */
@Composable
private fun HomePageBgLayer(spec: String) {
    when {
        spec.startsWith("image:") -> {
            val path = spec.removePrefix("image:")
            val bmp = remember(path) { decodeSampledBitmap(path) }
            if (bmp != null) {
                Image(
                    bitmap = bmp.asImageBitmap(),
                    contentDescription = null,
                    contentScale = ContentScale.Crop,
                    modifier = Modifier.fillMaxSize()
                )
            }
        }
        spec.startsWith("video:") -> {
            val path = spec.removePrefix("video:")
            AndroidView(
                factory = { ctx -> VideoBgView(ctx).apply { setSource(path) } },
                update = { it.setSource(path) },
                onRelease = { it.releasePlayer() },
                modifier = Modifier.fillMaxSize()
            )
        }
    }
}

/** 采样解码背景图（目标长边 ≤ 1600px，大图不撑爆内存）。 */
private fun decodeSampledBitmap(path: String): android.graphics.Bitmap? = runCatching {
    val bounds = android.graphics.BitmapFactory.Options().apply { inJustDecodeBounds = true }
    android.graphics.BitmapFactory.decodeFile(path, bounds)
    val target = 1600
    var sample = 1
    while ((bounds.outWidth / (sample * 2) >= target) || (bounds.outHeight / (sample * 2) >= target)) {
        sample *= 2
    }
    android.graphics.BitmapFactory.decodeFile(
        path,
        android.graphics.BitmapFactory.Options().apply { inSampleSize = sample }
    )
}.getOrNull()

@Composable
private fun QuickLinkItem(
    link: QuickLink,
    dark: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier
) {
    Column(
        horizontalAlignment = Alignment.CenterHorizontally,
        modifier = modifier
            .clickable(onClick = onClick)
            .padding(vertical = 4.dp)
    ) {
        // Compact desktop shortcut; custom images remain unchanged.
        Box(
            modifier = Modifier
                .size(30.dp)
                .background(MaterialTheme.colorScheme.surface).border(1.dp, MaterialTheme.colorScheme.outlineVariant),
            contentAlignment = Alignment.Center
        ) {
            val iconBitmap = remember(link.iconPath) { link.iconPath?.let(::decodeSiteIcon) }
            if (iconBitmap != null) {
                Image(
                    bitmap = iconBitmap.asImageBitmap(),
                    contentDescription = link.name,
                    contentScale = ContentScale.Crop,
                    modifier = Modifier.size(24.dp)
                )
            } else {
                Text(link.emoji.ifBlank { "🌐" }, fontSize = 18.sp)
            }
        }
        Spacer(Modifier.height(6.dp))
        Text(
            text = link.name,
            color = if (dark) Color.White else MaterialTheme.colorScheme.onSurface,
            fontSize = 12.sp,
            maxLines = 1
        )
    }
}

@Composable
private fun BrowserBottomBar(
    canGoBack: Boolean,
    canGoForward: Boolean,
    tabCount: Int,
    onBack: () -> Unit,
    onForward: () -> Unit,
    onTabs: () -> Unit,
    onMenu: () -> Unit,
    onHome: () -> Unit
) {
    Surface(color = MaterialTheme.colorScheme.surface, tonalElevation = 0.dp) {
        Row(
            modifier = Modifier.fillMaxWidth().height(36.dp).border(1.dp, MaterialTheme.colorScheme.outlineVariant),
            horizontalArrangement = Arrangement.SpaceEvenly,
            verticalAlignment = Alignment.CenterVertically
        ) {
            BrowserBottomAction(Icons.AutoMirrored.Filled.ArrowBack, "后退", canGoBack, onBack)
            BrowserBottomAction(Icons.AutoMirrored.Filled.ArrowForward, "前进", canGoForward, onForward)
            Box(contentAlignment = Alignment.Center) {
                BrowserBottomAction(Icons.Default.Tab, "标签", true, onTabs)
                Text(
                    text = tabCount.toString(),
                    color = MaterialTheme.colorScheme.onSurface,
                    fontSize = 9.sp,
                    modifier = Modifier.align(Alignment.Center).offset(y = 1.dp).clickable(onClick = onTabs)
                )
            }
            BrowserBottomAction(Icons.Default.Menu, "菜单", true, onMenu)
            BrowserBottomAction(Icons.Default.Home, "主页", true, onHome)
        }
    }
}

@Composable
private fun BrowserBottomAction(
    icon: androidx.compose.ui.graphics.vector.ImageVector,
    label: String,
    enabled: Boolean,
    onClick: () -> Unit
) {
    Column(
        modifier = Modifier.widthIn(min = 42.dp).fillMaxHeight().padding(2.dp).background(MaterialTheme.colorScheme.surface).border(1.dp, MaterialTheme.colorScheme.outlineVariant).clickable(enabled = enabled, onClick = onClick),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center
    ) {
        Icon(icon, contentDescription = label, tint = if (enabled) MaterialTheme.colorScheme.onSurface else MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.4f), modifier = Modifier.size(17.dp))
        Text(label, color = if (enabled) MaterialTheme.colorScheme.onSurface else MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.4f), fontSize = 10.sp)
    }
}

@Composable
private fun TabSwitcherDialog(
    tabs: List<BrowserTab>,
    activeTabId: String?,
    onSelect: (String) -> Unit,
    onCloseTab: (String) -> Unit,
    onNewTab: () -> Unit,
    onDismiss: () -> Unit
) {
    BrowserAlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("标签页 (${tabs.size})") },
        text = {
            Column(Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.surfaceContainerLow).border(1.dp, MaterialTheme.colorScheme.outlineVariant)) {
                tabs.forEach { tab ->
                    val selected = tab.id == activeTabId
                    Row(Modifier.fillMaxWidth().background(if (selected) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.surface)
                        .clickable { onSelect(tab.id) }.padding(horizontal = 5.dp, vertical = 3.dp),
                        verticalAlignment = Alignment.CenterVertically) {
                        Text(tab.title, maxLines = 1, fontSize = 12.sp,
                            color = if (selected) MaterialTheme.colorScheme.onPrimary else MaterialTheme.colorScheme.onSurface, modifier = Modifier.weight(1f))
                        IconButton({ onCloseTab(tab.id) }, Modifier.size(22.dp)) {
                            Icon(Icons.Default.Close, "关闭标签", tint = MaterialTheme.colorScheme.onSurface, modifier = Modifier.size(14.dp))
                        }
                    }
                }
            }
        },
        confirmButton = { TextButton(onClick = onNewTab) { Text("新建标签") } },
        dismissButton = { TextButton(onClick = onDismiss) { Text("关闭") } }
    )
}

@Composable
private fun BrowserMediaPreviewDialog(
    url: String,
    pageUrl: String,
    title: String,
    isVideo: Boolean,
    onDismiss: () -> Unit
) {
    val escapedUrl = url.replace("&", "&amp;").replace("\"", "&quot;").replace("<", "&lt;")
    val mediaHtml = if (isVideo) {
        """<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1,user-scalable=yes"><style>html,body{margin:0;width:100%;height:100%;background:#000}video{width:100%;height:100%;object-fit:contain}</style><video src="$escapedUrl" controls autoplay playsinline></video>"""
    } else {
        """<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1,user-scalable=yes"><style>html,body{margin:0;min-width:100%;min-height:100%;background:#111}img{display:block;width:auto;height:auto;max-width:none}</style><img src="$escapedUrl">"""
    }
    BrowserDialog(
        onDismissRequest = onDismiss,
        properties = androidx.compose.ui.window.DialogProperties(usePlatformDefaultWidth = false)
    ) {
        Surface(
            modifier = Modifier.fillMaxWidth(0.96f).fillMaxHeight(0.92f),
            shape = RoundedCornerShape(0.dp),
            color = MaterialTheme.colorScheme.surface,
            tonalElevation = 0.dp
        ) {
            Column(Modifier.fillMaxSize()) {
                Row(
                    modifier = Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.surfaceContainerHigh).padding(4.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(title, color = MaterialTheme.colorScheme.onSurface, fontSize = 12.sp, modifier = Modifier.weight(1f))
                    IconButton(onClick = onDismiss) {
                        Icon(Icons.Default.Close, contentDescription = "关闭预览", tint = MaterialTheme.colorScheme.onSurface)
                    }
                }
                AndroidView(
                    factory = { context ->
                        android.webkit.WebView(context).apply {
                            settings.javaScriptEnabled = false
                            settings.allowFileAccess = false
                            settings.allowContentAccess = false
                            settings.domStorageEnabled = false
                            settings.mediaPlaybackRequiresUserGesture = false
                            settings.builtInZoomControls = true
                            settings.displayZoomControls = false
                            settings.useWideViewPort = false
                            settings.loadWithOverviewMode = false
                            setBackgroundColor(android.graphics.Color.BLACK)
                            tag = url
                            loadDataWithBaseURL(
                                pageUrl.takeIf { it.startsWith("http") } ?: url,
                                mediaHtml,
                                "text/html",
                                "UTF-8",
                                null
                            )
                        }
                    },
                    update = { webView ->
                        if (webView.tag != url) {
                            webView.tag = url
                            webView.loadDataWithBaseURL(
                                pageUrl.takeIf { it.startsWith("http") } ?: url,
                                mediaHtml,
                                "text/html",
                                "UTF-8",
                                null
                            )
                        }
                    },
                    onRelease = { webView ->
                        webView.stopLoading()
                        webView.destroy()
                    },
                    modifier = Modifier.weight(1f).fillMaxWidth()
                )
            }
        }
    }
}

/**
 * 标签栏
 */
@Composable
private fun TabBar(
    tabs: List<BrowserTab>,
    activeTabId: String?,
    onTabClick: (String) -> Unit,
    onCloseTab: (String) -> Unit,
    onNewTab: () -> Unit
) {
    Row(Modifier.fillMaxWidth().height(29.dp).background(MaterialTheme.colorScheme.surface).border(1.dp, MaterialTheme.colorScheme.outlineVariant)
        .padding(horizontal = 3.dp), verticalAlignment = Alignment.CenterVertically) {
        LazyRow(horizontalArrangement = Arrangement.spacedBy(2.dp), modifier = Modifier.weight(1f)) {
            items(tabs, key = { it.id }) { tab ->
                Row(Modifier.height(25.dp).widthIn(max = 180.dp)
                    .background(if (tab.id == activeTabId) MaterialTheme.colorScheme.primaryContainer else MaterialTheme.colorScheme.surface)
                    .border(1.dp, MaterialTheme.colorScheme.outlineVariant).clickable { onTabClick(tab.id) }
                    .padding(start = 6.dp, end = 2.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text(tab.title.take(22), color = MaterialTheme.colorScheme.onSurface, fontSize = 11.sp, maxLines = 1,
                        modifier = Modifier.widthIn(max = 130.dp).padding(end = 5.dp))
                    IconButton({ onCloseTab(tab.id) }, Modifier.size(19.dp)) {
                        Icon(Icons.Default.Close, "关闭标签", tint = MaterialTheme.colorScheme.onSurface, modifier = Modifier.size(12.dp))
                    }
                }
            }
        }
        IconButton(onNewTab, Modifier.size(23.dp)) {
            Icon(Icons.Default.Add, "新建标签", tint = MaterialTheme.colorScheme.onSurface, modifier = Modifier.size(16.dp))
        }
    }
}

/**
 * v6.9：浏览器快捷总线（TerminalQuickBus 同款模式）—— 浏览器内容在场时
 * 把工具条动作注册进来，虚拟手柄悬浮球的「浏览器快捷」组经此投递
 *（用户："浏览器里的快捷设置也移动到悬浮球里，识别浏览器后就显示，
 * 浏览器上的按钮去掉只保留收藏按钮"）。
 */
object BrowserQuickBus {
    /** 浏览器内容是否在场（BrowserContent 组合中 = true；浮窗形态也覆盖）。 */
    var available by mutableStateOf(false)
        private set

    var uaIsDesktop by mutableStateOf(true)
    var browserMode by mutableStateOf("default")
    var fullscreenActive by mutableStateOf(false)

    var goBack: (() -> Unit)? = null
    var goForward: (() -> Unit)? = null
    var refresh: (() -> Unit)? = null
    var goHome: (() -> Unit)? = null
    var toggleUaMode: (() -> Unit)? = null
    var setBrowserMode: ((String) -> Unit)? = null
    var toggleFullscreen: (() -> Unit)? = null
    var setFullscreen: ((Boolean) -> Boolean)? = null
    var showBookmarks: (() -> Unit)? = null
    var showHistory: (() -> Unit)? = null
    var toggleView3d: (() -> Unit)? = null
    /** v1.3.0：打开资源嗅探面板（嗅探 swf/图片/媒体/脚本，勾选批量下载）。 */
    var openSniffer: (() -> Unit)? = null
    var showSystemKeyboard: (() -> Unit)? = null
    var showTabs: (() -> Unit)? = null
    var showFlashInfo: (() -> Unit)? = null
    var openSwf: (() -> Unit)? = null
    var openSwfDirectory: (() -> Unit)? = null
    var pickBackground: (() -> Unit)? = null
    var clearBackground: (() -> Unit)? = null
    var bookmarkCurrent: (() -> Unit)? = null
    /** LinBrowser 独立版：关闭浏览器（收起应用回桌面，会话存活）。 */
    var exitBrowser: (() -> Unit)? = null

    fun register(
        uaDesktop: Boolean,
        browserMode: String,
        fs: Boolean,
        onBack: () -> Unit,
        onForward: () -> Unit,
        onRefresh: () -> Unit,
        onHome: () -> Unit,
        onToggleUa: () -> Unit,
        onSetBrowserMode: (String) -> Unit,
        onToggleFs: () -> Unit,
        onSetFs: (Boolean) -> Boolean,
        onShowBookmarks: () -> Unit,
        onShowHistory: () -> Unit,
        onShowTabs: () -> Unit = {},
        onFlashInfo: () -> Unit = {},
        onOpenSwf: () -> Unit = {},
        onOpenSwfDirectory: () -> Unit = {},
        onPickBackground: () -> Unit = {},
        onClearBackground: () -> Unit = {},
        onToggleView3d: () -> Unit,
        onOpenSniffer: () -> Unit = {},
        onShowSystemKeyboard: () -> Unit = {},
        onBookmark: () -> Unit,
        onExit: () -> Unit = {}
    ) {
        uaIsDesktop = uaDesktop
        this.browserMode = browserMode
        fullscreenActive = fs
        goBack = onBack
        goForward = onForward
        refresh = onRefresh
        goHome = onHome
        toggleUaMode = onToggleUa
        setBrowserMode = onSetBrowserMode
        toggleFullscreen = onToggleFs
        setFullscreen = onSetFs
        showBookmarks = onShowBookmarks
        showHistory = onShowHistory
        toggleView3d = onToggleView3d
        openSniffer = onOpenSniffer
        showSystemKeyboard = onShowSystemKeyboard
        showTabs = onShowTabs
        showFlashInfo = onFlashInfo
        openSwf = onOpenSwf
        openSwfDirectory = onOpenSwfDirectory
        pickBackground = onPickBackground
        clearBackground = onClearBackground
        bookmarkCurrent = onBookmark
        exitBrowser = onExit
        available = true
    }

    fun unregister() {
        available = false
        goBack = null
        goForward = null
        refresh = null
        goHome = null
        toggleUaMode = null
        setBrowserMode = null
        toggleFullscreen = null
        setFullscreen = null
        showBookmarks = null
        showHistory = null
        toggleView3d = null
        openSniffer = null
        showSystemKeyboard = null
        showTabs = null
        showFlashInfo = null
        openSwf = null
        openSwfDirectory = null
        pickBackground = null
        clearBackground = null
        bookmarkCurrent = null
        exitBrowser = null
    }
}

/** Browser navigation stays on the left; narrow windows move the address editor to its own row. */
@Composable
private fun Toolbar(
    address: String,
    onAddressChange: (String) -> Unit,
    onGo: () -> Unit,
    canGoBack: Boolean,
    canGoForward: Boolean,
    onBack: () -> Unit,
    onForward: () -> Unit,
    isBookmarked: Boolean,
    onBookmark: () -> Unit,
    onSettings: () -> Unit
) {
    BoxWithConstraints(Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.surface).border(1.dp, MaterialTheme.colorScheme.outlineVariant)) {
        val stacked = maxWidth < 360.dp
        val showNavigationLabels = maxWidth >= 560.dp
        val navigation: @Composable RowScope.() -> Unit = {
            TextButton(onBack, Modifier.height(25.dp).width(if (showNavigationLabels) 58.dp else 26.dp),
                enabled = canGoBack, contentPadding = PaddingValues(horizontal = 3.dp, vertical = 0.dp)) {
                Icon(Icons.AutoMirrored.Filled.ArrowBack, "后退",
                    tint = if (canGoBack) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.5f), modifier = Modifier.size(17.dp))
                if (showNavigationLabels) { Spacer(Modifier.width(3.dp)); Text("后退", fontSize = 11.sp) }
            }
            TextButton(onForward, Modifier.height(25.dp).width(if (showNavigationLabels) 58.dp else 26.dp),
                enabled = canGoForward, contentPadding = PaddingValues(horizontal = 3.dp, vertical = 0.dp)) {
                Icon(Icons.AutoMirrored.Filled.ArrowForward, "前进",
                    tint = if (canGoForward) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.5f), modifier = Modifier.size(17.dp))
                if (showNavigationLabels) { Spacer(Modifier.width(3.dp)); Text("前进", fontSize = 11.sp) }
            }
        }
        val addressEditor: @Composable RowScope.() -> Unit = {
            Text("地址", color = MaterialTheme.colorScheme.onSurface, fontSize = 11.sp)
            Box(Modifier.weight(1f).height(25.dp).background(MaterialTheme.colorScheme.surfaceContainerLow).border(1.dp, MaterialTheme.colorScheme.outlineVariant).padding(horizontal = 5.dp),
                contentAlignment = Alignment.CenterStart) {
                if (address.isEmpty()) Text("搜索或输入网址", color = MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.5f), fontSize = 12.sp, maxLines = 1)
                BasicTextField(address, onAddressChange, singleLine = true,
                    textStyle = TextStyle(color = MaterialTheme.colorScheme.onSurface, fontSize = 12.sp),
                    cursorBrush = androidx.compose.ui.graphics.SolidColor(MaterialTheme.colorScheme.primary),
                    keyboardOptions = KeyboardOptions(imeAction = ImeAction.Go),
                    keyboardActions = KeyboardActions(onGo = { onGo() }),
                    modifier = Modifier.fillMaxWidth().keyboardAware(
                        value = { address }, onValue = onAddressChange, singleLine = true, onEnter = onGo))
            }
            IconButton(onGo, Modifier.size(25.dp)) {
                Icon(Icons.AutoMirrored.Filled.ArrowForward, "转到", tint = MaterialTheme.colorScheme.primary, modifier = Modifier.size(16.dp))
            }
        }
        Column {
            Row(Modifier.fillMaxWidth().height(33.dp).padding(horizontal = 4.dp),
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(3.dp)) {
                navigation()
                if (stacked) Spacer(Modifier.weight(1f)) else addressEditor()
                IconButton(onBookmark, Modifier.size(25.dp)) {
                    Icon(if (isBookmarked) Icons.Default.Star else Icons.Default.StarBorder,
                        if (isBookmarked) "取消收藏" else "收藏",
                        tint = if (isBookmarked) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurface, modifier = Modifier.size(16.dp))
                }
                IconButton(onSettings, Modifier.size(25.dp)) {
                    Icon(Icons.Default.Settings, "Internet 选项", tint = MaterialTheme.colorScheme.onSurface, modifier = Modifier.size(16.dp))
                }
            }
            if (stacked) Row(Modifier.fillMaxWidth().height(31.dp).padding(horizontal = 4.dp),
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(3.dp)) {
                addressEditor()
            }
        }
    }
}

/**
 * 书签面板
 */
@Composable
private fun BookmarksPanel(onSelect: (String) -> Unit, onClose: () -> Unit) {
    val app = LinBoxApp.get()
    val bookmarks by app.database.bookmarkDao().observeAll().collectAsState(initial = emptyList())
    PopupPanel(title = "收藏夹", onClose = onClose) {
        if (bookmarks.isEmpty()) Text("暂无书签", color = MaterialTheme.colorScheme.onSurface, fontSize = 12.sp)
        bookmarks.forEach { bookmark ->
            Row(Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.surfaceContainerLow).clickable { onSelect(bookmark.url) }
                .padding(horizontal = 5.dp, vertical = 5.dp), verticalAlignment = Alignment.CenterVertically) {
                FaviconImage(bookmark.favicon, size = 16)
                Spacer(Modifier.width(6.dp))
                Column(Modifier.weight(1f)) {
                    Text(bookmark.title, color = MaterialTheme.colorScheme.onSurface, fontSize = 12.sp, maxLines = 1)
                    Text(bookmark.url, color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 10.sp, maxLines = 1)
                }
            }
        }
    }
}

/**
 * v3.0（LinBox 补强）：favicon 图标（Base64 PNG → Bitmap），
 * 解码失败/为空时回退 ⭐ 占位。
 */
@Composable
private fun FaviconImage(faviconB64: String?, size: Int) {
    val bmp = remember(faviconB64) {
        faviconB64?.let { b64 ->
            runCatching {
                val bytes = android.util.Base64.decode(b64, android.util.Base64.NO_WRAP)
                android.graphics.BitmapFactory.decodeByteArray(bytes, 0, bytes.size)
            }.getOrNull()
        }
    }
    if (bmp != null) {
        androidx.compose.foundation.Image(
            bitmap = bmp.asImageBitmap(),
            contentDescription = null,
            modifier = Modifier.size(size.dp)
        )
    } else {
        Text("⭐", fontSize = 16.sp)
    }
}

@Composable
private fun HistoryPanel(onSelect: (String) -> Unit, onClose: () -> Unit) {
    val app = LinBoxApp.get()
    val history by app.database.historyDao().observeRecent(50).collectAsState(initial = emptyList())

    PopupPanel(title = "历史记录", onClose = onClose) {
        if (history.isEmpty()) {
            Text("暂无历史", color = MaterialTheme.colorScheme.onSurface)
        } else {
            history.forEach { h ->
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clickable { onSelect(h.url) }
                        .padding(8.dp)
                ) {
                    Text("🕘", fontSize = 16.sp)
                    Spacer(Modifier.width(8.dp))
                    Column {
                        Text(h.title, color = MaterialTheme.colorScheme.onSurface, fontSize = 13.sp, maxLines = 1)
                        Text(h.url, color = MaterialTheme.colorScheme.onSurface.copy(alpha = 0.6f), fontSize = 11.sp, maxLines = 1)
                    }
                }
            }
        }
    }
}

@Composable
private fun PopupPanel(title: String, onClose: () -> Unit, content: @Composable ColumnScope.() -> Unit) {
    BrowserDialog(onDismissRequest = onClose) {
        MaterialTheme {
            BoxWithConstraints(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                Column(Modifier.widthIn(max = 480.dp).fillMaxWidth().height(minOf(maxHeight, 420.dp))
                    .background(MaterialTheme.colorScheme.surface).border(1.dp, MaterialTheme.colorScheme.outlineVariant).border(1.dp, MaterialTheme.colorScheme.outlineVariant)
                    .clickable(remember { androidx.compose.foundation.interaction.MutableInteractionSource() }, null) { }) {
                    Row(Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.surfaceContainerHigh).padding(4.dp), verticalAlignment = Alignment.CenterVertically) {
                        Text(title, color = MaterialTheme.colorScheme.onSurface, fontSize = 12.sp, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
                        IconButton(onClose, Modifier.size(20.dp)) {
                            Icon(Icons.Default.Close, "关闭", tint = MaterialTheme.colorScheme.onSurface, modifier = Modifier.size(13.dp))
                        }
                    }
                    Column(Modifier.weight(1f).fillMaxWidth().padding(6.dp).background(MaterialTheme.colorScheme.surfaceContainerLow).border(1.dp, MaterialTheme.colorScheme.outlineVariant)
                        .verticalScroll(rememberScrollState()).padding(4.dp), content = content)
                    Row(Modifier.fillMaxWidth().padding(6.dp), horizontalArrangement = Arrangement.End) {
                        Button(onClose) { Text("关闭") }
                    }
                }
            }
        }
    }
}

private fun normalizeUrl(input: String): String {
    if (input.isEmpty()) return ""
    if (input.startsWith("http://") || input.startsWith("https://") || input.startsWith("content://")) return input
    if (input.startsWith("linbox://")) return input
    if (input.contains(".") && !input.contains(" ")) {
        // v2.14.1：一律默认 https，保证加密浏览；
        // 内网地址（IP / localhost / .local / 带端口）若不支持 https，
        // 由 BrowserEngine 在 SSL 握手 / 连接失败时自动回退 http 重试一次
        // （兼容路由器、NAS 等纯 http 本地服务），不再默认 http。
        // 显式输入 http:// 前缀则原样尊重用户选择。
        return "https://$input"
    }
    return BrowserEngine.currentPreferences.searchUrl(input)
}
