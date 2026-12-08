package com.anwindmusic.music

import android.app.Activity
import android.content.pm.ActivityInfo
import android.content.res.Configuration
import android.media.MediaScannerConnection
import android.widget.Toast
import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.SliderDefaults
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.consumeWindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.ime
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.VolumeUp
import androidx.compose.material.icons.filled.Download
import androidx.compose.material.icons.filled.DownloadDone
import androidx.compose.material.icons.filled.Favorite
import androidx.compose.material.icons.filled.FavoriteBorder
import androidx.compose.material.icons.filled.History
import androidx.compose.material.icons.filled.LibraryMusic
import androidx.compose.material.icons.filled.MusicNote
import androidx.compose.material.icons.filled.Pause
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.Repeat
import androidx.compose.material.icons.filled.RepeatOne
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material.icons.filled.Shuffle
import androidx.compose.material.icons.filled.SkipNext
import androidx.compose.material.icons.filled.SkipPrevious
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.Slider
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.graphics.RectangleShape
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.view.WindowCompat
import java.io.File
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/**
 * 云音乐独立版（v1.1.0，移植自 AnWind 桌面云音乐 v2.21.5）：
 * - 纯手机布局：顶部标题栏 + 内容页 + 紧凑播放条 + 底部导航栏（对照网易云音乐手机版）
 * - 功能与桌面版一致：搜索播放、我喜欢、最近播放、本地音乐、歌曲/歌词下载、
 *   3D 歌词秀（Lyrics3DPage）、设置中心、内置图片/视频选择器（v1.4）
 * - v2.25 修复：搜索里下载的音乐自动加入本地音乐库（记录下载文件 + 扫描合并 + 自动重扫）
 * - 在线音乐与歌词数据源：酷我搜索/播放链接 + 酷我/网易云/QQ/LRCLIB 四级词源回退
 * - 背景图片/扫描目录选择改走 XP 桌面文件选择器（MainDesktopFilePickerBus 经 [PickBus] 回传）；
 *   电视/无文件管理器设备自动回落应用内置选择器（v1.4）
 * - 播放生命周期由 XP 音乐窗口管理：最小化保留播放，关闭窗口释放引擎，不创建手机媒体通知
 * - v1.4：移除桌面歌词悬浮窗（过安全检测）；下载改 MediaStore 入库（免「所有文件访问」）
 */

// ==================== 文件选择事件总线 ====================

/**
 * 图片/文件夹选择结果总线（独立版新增，替代桌面版 FilePickBus）：
 * MainActivity 的系统 SAF 选择器返回结果后 publish，
 * 播放器组合内 listen 接收并按 pendingPick 用途分发。
 */
object PickBus {

    @Volatile
    private var listener: ((String) -> Unit)? = null

    /** 注册监听（同一时刻仅一个播放器组合监听），返回注销函数 */
    fun listen(l: (String) -> Unit): () -> Unit {
        listener = l
        return { if (listener === l) listener = null }
    }

    /** MainActivity 在选择器回调中发布结果（主线程） */
    fun publish(path: String) {
        listener?.invoke(path)
    }
}

internal val LocalMusicHostBackEnabled = androidx.compose.runtime.compositionLocalOf { true }

/** 页面枚举 */
private enum class Page(val label: String) {
    SEARCH("搜索"),
    FAVORITES("我喜欢"),
    RECENT("最近"),
    LOCAL("本地"),
    DOWNLOADS("下载"),
    SETTINGS("设置")
}

/** 下载任务（字段为 Compose State，进度条自动刷新） */
class DownloadItem(val song: SongInfo) {
    var progress by mutableStateOf(0f)
    var done by mutableStateOf(false)
    var failed by mutableStateOf(false)
    var error by mutableStateOf<String?>(null)
    var file by mutableStateOf<File?>(null)
}

@Composable
fun MusicContent(
    /** 桌面图片选择器（kind：homeImage / lyricImage / coverImage / discImage）：
     *  v1.4 返回是否拉起成功（电视/无 DocumentsUI 设备返回 false → 内置选择器兑底） */
    onPickImage: (String) -> Boolean,
    /** v1.2 桌面视频选择器（kind：homeVideo / lyricVideo），返回值同上 */
    onPickVideo: (String) -> Boolean,
    /** 桌面文件夹选择器（本地扫描目录），返回值同上（false → 提示手动输入） */
    onPickFolder: () -> Boolean,
    onPickAudio: () -> Unit = {},
    hasAudioPermission: Boolean = true,
    onRequestAudioPermission: () -> Unit = {},
    /** XP-window-local lyrics fullscreen; never changes Activity system bars. */
    isFullscreen: Boolean,
    /** Whether this music surface is currently visible and may consume Back. */
    hostVisible: Boolean = true,
    /** 切换沉浸式全屏 */
    onToggleFullscreen: () -> Unit
) {
    val context = LocalContext.current
    // 桌面窗口持有单例引擎；最小化保留，关闭和 Activity 销毁时由宿主释放。
    val engine = remember(context) { MusicEngineHolder.obtain(context) }

    fun toast(msg: String) = Toast.makeText(context, msg, Toast.LENGTH_SHORT).show()

    val uiScope = rememberCoroutineScope()

    // ===== 播放器设置中心（v2.24 前置声明：搜索音源等状态初始化需读取设置） =====
    val musicSettings = engine.musicSettings
    fun updateSettings(s: MusicSettings) {
        engine.updateMusicSettings(s)
    }

    // ===== 页面状态 =====
    var page by remember { mutableStateOf(Page.SEARCH) }
    var showLyrics by remember { mutableStateOf(false) }
    // 返回键链：进入设置页前的页面（BACK 从设置页原路返回，TV 遥控无手势返回必需）
    var preSettingsPage by remember { mutableStateOf(Page.SEARCH) }
    // TV：根节点焦点跟踪 —— 页面切换销毁了焦点元素导致全应用失焦时，
    // 底部导航栏把焦点还给当前选中项，遥控器任何时刻都有可用焦点目标
    var anyFocus by remember { mutableStateOf(false) }

    // ===== 搜索状态（页面间切换保留） =====
    var query by remember { mutableStateOf("") }
    var searchResults by remember { mutableStateOf<List<SongInfo>>(emptyList()) }
    var searching by remember { mutableStateOf(false) }
    // v2.24：搜索音源（0=酷我 / 1=简音），选择持久化到设置
    var searchSource by remember { mutableStateOf(musicSettings.searchSource) }
    var searchError by remember { mutableStateOf<String?>(null) }
    var searchPage by remember { mutableStateOf(0) }

    // ===== 歌单状态 =====
    var favorites by remember { mutableStateOf(engine.store.loadFavorites()) }
    var recent by remember { mutableStateOf(engine.store.loadRecent()) }
    val favKeys = remember(favorites) { favorites.map { it.key }.toSet() }

    fun refreshLibrary() {
        favorites = engine.store.loadFavorites()
        recent = engine.store.loadRecent()
    }

    // ===== 本地音乐 =====
    var localSongs by remember { mutableStateOf<List<SongInfo>>(emptyList()) }
    var scanning by remember { mutableStateOf(false) }
    fun scanLocal() {
        scanning = true
        uiScope.launch(kotlinx.coroutines.Dispatchers.IO) {
            // v2.25：合并 App 记录的已下载音频 —— 下载完成的歌无需手动扫描即入本地曲库
            val found = queryLocalSongs(
                context, musicSettings.scanMode, musicSettings.scanDirs,
                engine.store.loadDownloadedPaths()
            )
            localSongs = found
            scanning = false
        }
    }

    // 设置变更后自动重扫本地曲库（仅指定目录模式）
    LaunchedEffect(musicSettings.scanMode, musicSettings.scanDirs.size) {
        if (musicSettings.scanMode == MusicSettings.SCAN_DIRS) scanLocal()
    }

    // ===== 文件选择（v1.4：SAF 优先 + 内置选择器兑底） =====
    // pendingPick 记录本次选择用途（图片归属/目录），PickBus 回传时按用途分发
    var pendingPick by remember { mutableStateOf<String?>(null) }

    fun openPicker(kind: String, mode: String) {
        pendingPick = kind
        val isMedia = mode == "image" || mode == "video"
        val launched = when (mode) {
            "image" -> onPickImage(kind)
            "video" -> onPickVideo(kind)
            else -> onPickFolder()
        }
        if (!launched) { pendingPick = null; toast(if (isMedia) "桌面文件选择器当前不可用" else "文件夹选择器当前不可用") }
    }

    // ===== 动态清晰度（v1.2）：按自定义背景等效亮度切换全局明暗配色 =====
    // 图片背景：降采样取样平均亮度并折算「图片压暗」滑条；纯色/渐变：直接取色亮度。
    // 亮背景 → 深色文字+白玻璃+白柔光；暗背景 → 白色文字+黑玻璃+黑投影。
    val homeCustomBg = musicSettings.homeBgMode != MusicSettings.HOME_BG_DEFAULT
    var bgLuminance by remember { mutableStateOf<Float?>(null) }
    LaunchedEffect(
        musicSettings.homeBgMode,
        musicSettings.homeBgImage,
        musicSettings.homeBgVideo,
        musicSettings.homeBgColor,
        musicSettings.homeBgGradient,
        musicSettings.homeImageDim
    ) {
        bgLuminance = when (musicSettings.homeBgMode) {
            MusicSettings.BG_IMAGE -> {
                val path = musicSettings.homeBgImage
                if (path.isNullOrEmpty()) null
                else loadBackgroundBitmap(context, path, 64)?.averageLuminance()
                    ?.let { (it * (1f - musicSettings.homeImageDim)).coerceIn(0f, 1f) }
            }
            // v1.2 视频背景：逐帧亮度无法廉价获取，按多数背景视频偏暗取中间偏暗基准，
            // 走暗背景方案（白字 + 黑玻璃 + 黑投影），任意画面下文字均可读
            MusicSettings.BG_VIDEO -> 0.30f * (1f - musicSettings.homeImageDim)
            MusicSettings.BG_SOLID -> Color(musicSettings.homeBgColor).luminance()
            MusicSettings.BG_GRADIENT -> {
                val pair = HomeBgGradients.getOrElse(musicSettings.homeBgGradient) { HomeBgGradients[0] }
                (pair[0].luminance() + pair[1].luminance()) / 2f
            }
            else -> null
        }
    }
    val scheme = remember(homeCustomBg, bgLuminance) { adaptiveScheme(homeCustomBg, bgLuminance) }
    // 系统栏图标：自定义深色背景或歌词页 → 浅色图标；默认/浅色背景 → 深色图标
    val lightSystemBars = !(scheme.isCustom && !scheme.isLight)

    // Hosted in an XP window: do not change Activity orientation or global system bars.

    DisposableEffect(Unit) {
        val unlisten = PickBus.listen { path ->
            when (pendingPick) {
                "homeImage" -> updateSettings(
                    musicSettings.copy(homeBgImage = path, homeBgMode = MusicSettings.BG_IMAGE)
                )
                // v1.2：背景视频选择回传（主页/歌词页），切到对应视频模式
                "homeVideo" -> updateSettings(
                    musicSettings.copy(homeBgVideo = path, homeBgMode = MusicSettings.BG_VIDEO)
                )
                "lyricVideo" -> updateSettings(
                    musicSettings.copy(lyricBgVideo = path, lyricBgMode = MusicSettings.BG_VIDEO)
                )
                "lyricImage" -> updateSettings(
                    musicSettings.copy(lyricBgImage = path, lyricBgMode = MusicSettings.BG_IMAGE)
                )
                "coverImage" -> updateSettings(
                    musicSettings.copy(coverImage = path)
                )
                "discImage" -> updateSettings(
                    musicSettings.copy(discImage = path)
                )
                "folder" -> {
                    if (!musicSettings.scanDirs.contains(path)) {
                        updateSettings(musicSettings.copy(scanDirs = musicSettings.scanDirs + path))
                    }
                }
            }
            pendingPick = null
        }
        onDispose { unlisten() }
    }

    // ===== 下载 =====
    val downloads = remember { mutableStateListOf<DownloadItem>() }

    fun startDownload(song: SongInfo) {
        if (song.isLocal) {
            toast("本地歌曲无需下载")
            return
        }
        if (downloads.any { it.song.key == song.key && !it.failed }) {
            toast("该歌曲已在下载列表")
            return
        }
        // 清理同曲的失败任务（重试场景）
        downloads.removeAll { it.song.key == song.key && it.failed }
        val item = DownloadItem(song)
        downloads.add(0, item)
        uiScope.launch {
            // 1) 解析直链（v1.4 统一策略：聚合歌 Meting 优先、失败按歌名搜酷我兜底）
            val urlRes = KuwoMusicApi.resolvePlayUrlSmart(
                song.metingServer, song.id, song.artist, song.name
            )
            if (urlRes.isFailure) {
                item.failed = true
                item.error = urlRes.exceptionOrNull()?.message ?: "获取链接失败"
                return@launch
            }
            // 2) 下载音频（v1.4：先落临时文件，成功后经 MediaStore 入公共音乐库，
            //    不再需要「所有文件访问」权限）
            val tmp = File(context.cacheDir, "dl_${System.currentTimeMillis()}_${song.key.hashCode()}.mp3")
            val dl = KuwoMusicApi.downloadFile(urlRes.getOrThrow(), tmp) { done, total ->
                if (total > 0) item.progress = (done.toFloat() / total).coerceIn(0f, 1f)
            }
            if (dl.isFailure) {
                item.failed = true
                item.error = dl.exceptionOrNull()?.message ?: "下载失败"
                runCatching { tmp.delete() }
                return@launch
            }
            val file = MediaSaver.saveAudioFile(
                context,
                sanitizeFileName("${song.artist} - ${song.name}") + ".mp3",
                "audio/mpeg",
                tmp
            )
            runCatching { tmp.delete() }
            if (file == null) {
                item.failed = true
                item.error = "保存到音乐库失败"
                return@launch
            }
            item.done = true
            item.progress = 1f
            item.file = file
            // 3) 同步下载歌词（v1.4：30+ 存 Download/AnWindMusic，旧系统与音乐同目录）
            val lyric = fetchLyrics(engine.store, song, engine = musicSettings.lyricEngine)
            if (lyric != null) {
                MediaSaver.saveLyricFile(
                    context,
                    file.nameWithoutExtension + ".lrc",
                    LrcParser.toLrcText(lyric)
                )
            }
            // 4) v2.25 修复：下载完成自动加入本地音乐库
            //    a) 持久化已下载文件路径（本地曲库扫描时合并，不依赖 MediaStore 异步索引）
            engine.store.addDownloadedPath(file.absolutePath)
            //    b) 回填 downloadedPath：我喜欢/最近播放中同曲下次播放优先用本地文件
            engine.store.backfillDownloadedPath(song.key, file.absolutePath)
            //    c) 通知系统媒体库立即索引（Android 9 及以下；10+ MediaStore 写入已即时索引）
            runCatching {
                MediaScannerConnection.scanFile(
                    context, arrayOf(file.absolutePath), arrayOf("audio/mpeg"), null
                )
            }
            toast("下载完成：${file.name}（已存入音乐库 Music/AnWindMusic）")
            refreshLibrary()
            //    d) 自动重扫本地曲库，新下载的歌曲立即出现在「本地音乐」页
            scanLocal()
        }
    }

    // 歌词手动下载/自动下载后刷新当前曲歌词显示（tick 作为 LaunchedEffect key）
    var lyricRefreshTick by remember { mutableStateOf(0) }

    fun downloadLyricFile(song: SongInfo?) {
        if (song == null) {
            toast("当前没有播放中的歌曲")
            return
        }
        uiScope.launch {
            val lyric = fetchLyrics(engine.store, song, force = true, engine = musicSettings.lyricEngine)
            if (lyric == null) {
                toast("未找到该歌曲的歌词")
                return@launch
            }
            // v1.4：Android 10+ 存 Download/AnWindMusic（MediaStore 免权限），
            // Android 9- 存公共音乐目录；不再依赖「所有文件访问」
            val saved = MediaSaver.saveLyricFile(
                context,
                sanitizeFileName("${song.artist} - ${song.name}") + ".lrc",
                LrcParser.toLrcText(lyric)
            )
            // 若下载的是正在播放的歌曲，刷新其歌词显示
            if (song.key == engine.currentSong?.key) lyricRefreshTick++
            toast(
                if (saved != null) "歌词已保存：${saved.absolutePath}"
                else "歌词保存失败"
            )
        }
    }

    // ===== 歌词获取（收编到引擎） =====
    // 切歌/装回会话时引擎自动后台拉取（缓存优先 + 深度下载兜底），
    // UI 直读 engine.lyricDoc / engine.lyricLoading；后台播放时歌词照常推进
    LaunchedEffect(lyricRefreshTick) {
        if (lyricRefreshTick > 0) engine.refreshLyrics(force = true)
    }

    // 同一桌面 Activity 内由 MusicController 管理引擎；X 关闭停止，最小化保留播放。

    // ===== 播放错误提示 =====
    LaunchedEffect(engine.playError) {
        engine.playError?.let {
            toast(it)
            engine.clearError()
        }
    }

    // ===== 返回键链（遥控 BACK / 系统返回手势共用；后注册者优先）=====
    // ① 歌词页沉浸式全屏 → 先退出全屏；② 歌词页 → 关闭歌词；
    // ③ 设置页 → 回到进入前的页面（原实现无此项，TV 遥控只能杀应用退出）
    BackHandler(enabled = hostVisible && showLyrics) { showLyrics = false }
    BackHandler(enabled = hostVisible && showLyrics && isFullscreen) { onToggleFullscreen() }
    BackHandler(enabled = hostVisible && !showLyrics && page == Page.SETTINGS) { page = preSettingsPage }

    // ===== Window-local independent music UI: title, tabs, content (or lyric canvas), transport toolbar =====
    val homeBgModifier = when (musicSettings.homeBgMode) {
        MusicSettings.BG_SOLID -> Modifier.background(Color(musicSettings.homeBgColor))
        MusicSettings.BG_GRADIENT -> {
            val pair = HomeBgGradients.getOrElse(musicSettings.homeBgGradient) { HomeBgGradients[0] }
            Modifier.background(Brush.verticalGradient(pair))
        }
        MusicSettings.BG_IMAGE, MusicSettings.BG_VIDEO -> Modifier.background(Color.Transparent)
        else -> Modifier.background(Mc.bg)
    }
    // 向全内容区提供自定义背景激活标记与动态清晰度配色方案
    // （表面控件自动半透明融入背景；文字按背景明暗自适应颜色+光晕）
    // The clipped portal is the boundary for every music-owned modal panel.
    CompositionLocalProvider(LocalMusicHostBackEnabled provides hostVisible) {
    MusicTheme(scheme) {
        Box(Modifier.fillMaxSize().clipToBounds().onFocusChanged { anyFocus = it.hasFocus }) {
            Box(Modifier.fillMaxSize()) {
                CompositionLocalProvider(
                    LocalHomeCustomBg provides homeCustomBg,
                    LocalAdaptiveScheme provides scheme
                ) {
                    // 音乐页嵌在桌面固定尺寸窗口中：消费 IME inset，但不把键盘高度加成内容 padding，避免压缩播放器布局。
                    // 系统 IME 显隐仍由宿主 Activity 监听；此处只阻止音乐子树的 Scaffold 等组件按键盘重排。
                    // onFocusChanged（TV）：根节点 hasFocus = 任一子孙持有焦点，供底部导航焦点归还机制使用
                    Box(Modifier.fillMaxSize().clipToBounds().consumeWindowInsets(WindowInsets.ime)) {
                        // 自定义图片/视频背景 + 压暗层（仅对应模式）
                        // v1.2 视频：active 随 showLyrics 暂停/续播 —— 歌词页覆盖时保留最后一帧不空耗，
                        // 退出歌词页淡入淡出过渡期间视频已在原位，无闪白
                        if (musicSettings.homeBgMode == MusicSettings.BG_IMAGE) {
                            BgImage(musicSettings.homeBgImage, Modifier.matchParentSize())
                            Box(
                                Modifier
                                    .matchParentSize()
                                    .background(Color.Black.copy(alpha = musicSettings.homeImageDim))
                            )
                        } else if (musicSettings.homeBgMode == MusicSettings.BG_VIDEO) {
                            BgVideo(
                                musicSettings.homeBgVideo,
                                Modifier.matchParentSize(),
                                active = !showLyrics
                            )
                            Box(
                                Modifier
                                    .matchParentSize()
                                    .background(Color.Black.copy(alpha = musicSettings.homeImageDim))
                            )
                        }
                        Column(
                            Modifier
                                .fillMaxSize()
                                .then(homeBgModifier)
                        ) {
                            BoxWithConstraints(Modifier.weight(1f)) {
                                val desktopLayout = maxWidth >= 600.dp
                                Row(Modifier.fillMaxSize()) {
                                    if (!showLyrics && desktopLayout) {
                                        MusicSidebar(page, anyFocus) {
                                            if (it == Page.SETTINGS && page != Page.SETTINGS) preSettingsPage = page
                                            page = it
                                        }
                                    }
                                    Column(Modifier.weight(1f)) {
                            if (!showLyrics && !desktopLayout) {
                                MusicTopBar(
                                    onSettings = {
                                        // 记住来源页，BACK 原路返回
                                        if (page != Page.SETTINGS) preSettingsPage = page
                                        page = Page.SETTINGS
                                    }
                                )
                                MusicDesktopTabs(page = page, anyFocus = anyFocus, onPageChange = {
                                    if (it == Page.SETTINGS && page != Page.SETTINGS) preSettingsPage = page
                                    page = it
                                })
                            }
                            Box(Modifier.weight(1f)) {
                                if (!showLyrics) {
                                    when (page) {
                                        Page.SEARCH -> SearchPage(
                                            query = query,
                                            onQueryChange = { query = it },
                                            searchSource = searchSource,
                                            onSourceChange = { src ->
                                                searchSource = src
                                                updateSettings(musicSettings.copy(searchSource = src))
                                            },
                                            onSearch = { kw ->
                                                searching = true
                                                searchError = null
                                                uiScope.launch {
                                                    if (searchSource == MusicSettings.SEARCH_SOURCE_METING) {
                                                        // v2.24：简音音源（Meting 聚合，netease 空结果自动回落 kugou）
                                                        val r = MetingMusicApi.search(kw)
                                                        if (r.isSuccess) {
                                                            searchResults = r.getOrThrow().map { SongInfo.fromMetingSong(it) }
                                                            searchPage = 0
                                                            if (searchResults.isEmpty()) searchError = "未找到相关歌曲"
                                                        } else {
                                                            searchResults = emptyList()
                                                            searchError = r.exceptionOrNull()?.message ?: "搜索失败"
                                                        }
                                                    } else {
                                                        val r = KuwoMusicApi.search(kw, 0, 20)
                                                        if (r.isSuccess) {
                                                            searchResults = r.getOrThrow().map { SongInfo.fromKuwoSong(it) }
                                                            searchPage = 0
                                                            if (searchResults.isEmpty()) searchError = "未找到相关歌曲"
                                                        } else {
                                                            searchResults = emptyList()
                                                            searchError = r.exceptionOrNull()?.message ?: "搜索失败"
                                                        }
                                                    }
                                                    searching = false
                                                }
                                            },
                                            results = searchResults,
                                            searching = searching,
                                            error = searchError,
                                            canLoadMore = searchSource == MusicSettings.SEARCH_SOURCE_KUWO,
                                            onLoadMore = {
                                                // v2.24：仅酷我源支持分页；简音源一次返回全部结果
                                                if (searchSource == MusicSettings.SEARCH_SOURCE_KUWO &&
                                                    !searching && searchResults.isNotEmpty()
                                                ) {
                                                    val nextPage = searchPage + 1
                                                    searching = true
                                                    uiScope.launch {
                                                        val r = KuwoMusicApi.search(query, nextPage, 20)
                                                        if (r.isSuccess) {
                                                            searchResults = searchResults + r.getOrThrow().map { SongInfo.fromKuwoSong(it) }
                                                            searchPage = nextPage
                                                        }
                                                        searching = false
                                                    }
                                                }
                                            },
                                            favKeys = favKeys,
                                            currentKey = engine.currentSong?.key,
                                            isPlaying = engine.isPlaying,
                                            onPlay = { song -> engine.play(song, searchResults) },
                                            onToggleFav = { song ->
                                                engine.store.toggleFavorite(song)
                                                refreshLibrary()
                                            },
                                            onDownload = { song -> startDownload(song) },
                                            onDownloadLyric = { song -> downloadLyricFile(song) },
                                            downloadOf = { key -> downloads.firstOrNull { it.song.key == key } }
                                        )
                                        Page.FAVORITES -> LibraryPage(
                                            title = "我喜欢",
                                            songs = favorites,
                                            favKeys = favKeys,
                                            currentKey = engine.currentSong?.key,
                                            isPlaying = engine.isPlaying,
                                            onPlay = { song -> engine.play(song, favorites) },
                                            onPlayAll = { engine.playAll(favorites) },
                                            onToggleFav = { song ->
                                                engine.store.toggleFavorite(song)
                                                refreshLibrary()
                                            },
                                            onDownload = { song -> startDownload(song) },
                                            downloadOf = { key -> downloads.firstOrNull { it.song.key == key } }
                                        )
                                        Page.RECENT -> LibraryPage(
                                            title = "最近播放",
                                            songs = recent,
                                            favKeys = favKeys,
                                            currentKey = engine.currentSong?.key,
                                            isPlaying = engine.isPlaying,
                                            onPlay = { song -> engine.play(song, recent) },
                                            onPlayAll = { engine.playAll(recent) },
                                            onToggleFav = { song ->
                                                engine.store.toggleFavorite(song)
                                                refreshLibrary()
                                            },
                                            onDownload = { song -> startDownload(song) },
                                            downloadOf = { key -> downloads.firstOrNull { it.song.key == key } }
                                        )
                                        Page.LOCAL -> LocalPage(
                                            songs = localSongs,
                                            scanning = scanning,
                                            onScan = if (hasAudioPermission) ({ scanLocal() }) else onRequestAudioPermission,
                                            permissionGranted = hasAudioPermission,
                                            onPickAudio = onPickAudio,
                                            favKeys = favKeys,
                                            currentKey = engine.currentSong?.key,
                                            isPlaying = engine.isPlaying,
                                            onPlay = { song -> engine.play(song, localSongs) },
                                            onPlayAll = { engine.playAll(localSongs) },
                                            onToggleFav = { song ->
                                                engine.store.toggleFavorite(song)
                                                refreshLibrary()
                                            }
                                        )
                                        Page.DOWNLOADS -> DownloadsPage(
                                            items = downloads,
                                            saveDir = musicDownloadDir(context).absolutePath,
                                            onRetry = { item -> startDownload(item.song) }
                                        )
                                        Page.SETTINGS -> SettingsPage(
                                            settings = musicSettings,
                                            onChange = { updateSettings(it) },
                                            onPickLyricImage = { openPicker("lyricImage", "image") },
                                            onPickHomeImage = { openPicker("homeImage", "image") },
                                            onPickHomeVideo = { openPicker("homeVideo", "video") },
                                            onPickLyricVideo = { openPicker("lyricVideo", "video") },
                                            onPickCoverImage = { openPicker("coverImage", "image") },
                                            onPickDiscImage = { openPicker("discImage", "image") },
                                            onPickFolder = { openPicker("folder", "dir") },
                                            onRescan = { scanLocal() }
                                        )
                                    }
                                }

                                // ===== 3D 歌词秀覆盖层（铺满内容区；播放条/顶栏/底栏此时移除） =====
                                // 注意：AnimatedVisibility 的 ColumnScope 扩展不能透过外层 Column
                                // 的隐式接收器调用（与原版相同），必须用显式 Column 提供最近接收者
                                Column(Modifier.fillMaxSize()) {
                                    AnimatedVisibility(
                                        visible = showLyrics,
                                        enter = fadeIn(),
                                        exit = fadeOut(),
                                        modifier = Modifier.fillMaxSize()
                                    ) {
                                    Lyrics3DPage(
                                        song = engine.currentSong,
                                        positionMs = engine.positionMs,
                                        durationMs = engine.durationMs,
                                        isPlaying = engine.isPlaying,
                                        isPreparing = engine.isPreparing,
                                        lyric = engine.lyricDoc,
                                        lyricLoading = engine.lyricLoading,
                                        playMode = engine.playMode,
                                        settingsProvider = { musicSettings },
                                        positionProvider = { engine.rawPositionMs() },
                                        onSeek = { engine.seekTo(it) },
                                        onToggle = { engine.toggle() },
                                        onNext = { engine.next() },
                                        onPrev = { engine.prev() },
                                        onCycleMode = { engine.cycleMode() },
                                        onDownloadLyric = { downloadLyricFile(engine.currentSong) },
                                        onClose = {
                                            if (isFullscreen) onToggleFullscreen()
                                            showLyrics = false
                                        },
                                        // v2.22：歌词秀双界面（3D 墙 / 黑胶唱片机）点击封面切换，经设置持久化
                                        onUpdateSettings = { updateSettings(it) },
                                        isTrueFullscreen = isFullscreen,
                                        onToggleFullscreen = onToggleFullscreen
                                    )
                                    }
                                }
                            }
                                    }
                                }
                            }

                            if (!showLyrics) {
                                MusicDesktopPlayerBar(
                                    engine = engine,
                                    isFav = engine.currentSong?.let { favKeys.contains(it.key) } ?: false,
                                    coverOverride = musicSettings.coverImage,
                                    onToggleFav = {
                                        engine.currentSong?.let { song ->
                                            engine.store.toggleFavorite(song)
                                            refreshLibrary()
                                        }
                                    },
                                    lyricsOpen = showLyrics,
                                    onToggleLyrics = { showLyrics = !showLyrics }
                                )
                            }
                        }
                    }
                }
            }
        }
    }
    }
}

/** AnWind's desktop navigation, kept scrollable when the music window is short. */
@Composable
private fun MusicSidebar(page: Page, anyFocus: Boolean, onPageChange: (Page) -> Unit) {
    val sch = LocalAdaptiveScheme.current
    val items = listOf(Page.SEARCH to Icons.Filled.Search, Page.FAVORITES to Icons.Filled.Favorite,
        Page.RECENT to Icons.Filled.History, Page.LOCAL to Icons.Filled.LibraryMusic,
        Page.DOWNLOADS to Icons.Filled.Download, Page.SETTINGS to Icons.Filled.Settings)
    val focuses = remember { items.associate { (p, _) -> p to FocusRequester() } }
    if (TvCompat.isTv) LaunchedEffect(page, anyFocus) {
        if (!anyFocus) {
            kotlinx.coroutines.delay(150)
            if (!anyFocus) runCatching { focuses[page]?.requestFocus() }
        }
    }
    Column(Modifier.width(170.dp).fillMaxHeight()
        .background(if (sch.isCustom) sch.glass else Mc.sidebarBg)
        .verticalScroll(rememberScrollState()).padding(horizontal = 10.dp, vertical = 14.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.size(26.dp).clip(RoundedCornerShape(7.dp)).background(Mc.red), contentAlignment = Alignment.Center) {
                Icon(Icons.Filled.MusicNote, null, tint = Color.White, modifier = Modifier.size(16.dp))
            }
            Spacer(Modifier.width(8.dp))
            Text("AnWind 云音乐", fontSize = 14.sp, fontWeight = FontWeight.Bold, color = sch.textPrimary,
                maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        Spacer(Modifier.height(18.dp))
        items.forEach { (p, icon) ->
            if (p == Page.SEARCH || p == Page.FAVORITES) {
                Text(if (p == Page.SEARCH) "在线音乐" else "我的音乐", color = sch.textTertiary, fontSize = 10.sp,
                    modifier = Modifier.padding(start = 10.dp, top = if (p == Page.SEARCH) 0.dp else 14.dp, bottom = 6.dp))
            }
            Row(Modifier.fillMaxWidth().padding(vertical = 2.dp)
                .focusRequester(focuses[p]!!).clip(RoundedCornerShape(6.dp))
                .background(if (p == page) Mc.red.copy(alpha = .10f) else Color.Transparent)
                .tvFocus(RoundedCornerShape(6.dp))
                .selectable(p == page, role = Role.Tab, onClick = { onPageChange(p) })
                .padding(horizontal = 10.dp, vertical = 10.dp), verticalAlignment = Alignment.CenterVertically) {
                Icon(icon, null, tint = if (p == page) Mc.red else sch.textSecondary, modifier = Modifier.size(16.dp))
                Spacer(Modifier.width(10.dp))
                val label = when (p) { Page.SEARCH -> "搜索音乐"; Page.RECENT -> "最近播放"; Page.LOCAL -> "本地音乐"; Page.DOWNLOADS -> "下载管理"; else -> p.label }
                Text(label, fontSize = 13.sp, color = if (p == page) Mc.red else sch.textPrimary,
                    fontWeight = if (p == page) FontWeight.Bold else FontWeight.Normal)
            }
        }
    }
}

// ==================== 窄窗口导航 ====================

@Composable
private fun MusicTopBar(onSettings: () -> Unit) {
    Row(Modifier.fillMaxWidth().musicSurface()
        .padding(horizontal = 7.dp, vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
        Icon(Icons.Filled.MusicNote, contentDescription = null, tint = Mc.red, modifier = Modifier.size(22.dp))
        Spacer(Modifier.width(6.dp))
        Text("AnWind 云音乐", fontSize = 16.sp, fontWeight = FontWeight.Bold, color = MusicInk)
        Spacer(Modifier.weight(1f))
        MusicToolButton(Icons.Filled.Settings, "音乐属性", onSettings, Modifier.size(40.dp))
    }
}

/** Desktop tabs share the player's clipped Compose surface and keep keyboard focus recovery. */
@Composable
private fun MusicDesktopTabs(page: Page, onPageChange: (Page) -> Unit, anyFocus: Boolean) {
    val items = listOf(Page.SEARCH to Icons.Filled.Search, Page.FAVORITES to Icons.Filled.Favorite,
        Page.RECENT to Icons.Filled.History, Page.LOCAL to Icons.Filled.LibraryMusic,
        Page.DOWNLOADS to Icons.Filled.Download, Page.SETTINGS to Icons.Filled.Settings)
    val itemFocuses = remember { items.associate { (p, _) -> p to FocusRequester() } }
    if (TvCompat.isTv) {
        LaunchedEffect(page, anyFocus) {
            if (!anyFocus) {
                kotlinx.coroutines.delay(150)
                if (!anyFocus) runCatching { itemFocuses[page]?.requestFocus() }
            }
        }
    }
    Row(Modifier.fillMaxWidth().musicSurface().horizontalScroll(rememberScrollState()).padding(4.dp),
        horizontalArrangement = Arrangement.spacedBy(3.dp), verticalAlignment = Alignment.CenterVertically) {
        items.forEach { (p, icon) ->
            Row(Modifier.focusRequester(itemFocuses[p]!!).background(if (page == p) Mc.red.copy(alpha = 0.14f) else Color.Transparent)
                .tvFocus(RectangleShape)
                .selectable(page == p, role = Role.Tab, onClick = { onPageChange(p) })
                .padding(horizontal = 9.dp, vertical = 5.dp), verticalAlignment = Alignment.CenterVertically) {
                Icon(icon, contentDescription = null, tint = MusicInk, modifier = Modifier.size(14.dp))
                Spacer(Modifier.width(4.dp))
                Text(p.label, color = MusicInk, fontSize = 11.sp)
            }
        }
    }
}

@Composable
private fun MusicDesktopPlayerBar(engine: MusicEngine, isFav: Boolean, coverOverride: String?, onToggleFav: () -> Unit,
    lyricsOpen: Boolean, onToggleLyrics: () -> Unit) {
    val song = engine.currentSong
    val sch = LocalAdaptiveScheme.current
    var userSeeking by remember { mutableStateOf(false) }
    var seekPos by remember { mutableStateOf(0f) }
    Column(Modifier.fillMaxWidth().background(if (sch.isCustom) sch.glass else Color.White).padding(horizontal = 12.dp, vertical = 4.dp)) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Text(fmtTime(if (userSeeking) seekPos.toLong() else engine.positionMs), color = sch.textTertiary, fontSize = 10.sp)
            Slider(value = if (userSeeking) seekPos else engine.positionMs.coerceAtMost(engine.durationMs).toFloat(),
                valueRange = 0f..engine.durationMs.coerceAtLeast(1L).toFloat(),
                onValueChange = { userSeeking = true; seekPos = it },
                onValueChangeFinished = { engine.seekTo(seekPos.toLong()); userSeeking = false },
                colors = SliderDefaults.colors(thumbColor = Mc.red, activeTrackColor = Mc.red, inactiveTrackColor = sch.track),
                modifier = Modifier.weight(1f).height(40.dp).padding(horizontal = 6.dp).tvFocus(RectangleShape)
                    .tvSliderSteps(value = if (userSeeking) seekPos else engine.positionMs.coerceAtMost(engine.durationMs).toFloat(),
                        range = 0f..engine.durationMs.coerceAtLeast(1L).toFloat(), steps = 0,
                        onValue = { seekPos = it; userSeeking = false; engine.seekTo(it.toLong()) }))
            Text(fmtTime(engine.durationMs), color = sch.textTertiary, fontSize = 10.sp)
        }
        BoxWithConstraints(Modifier.fillMaxWidth()) {
            val wide = maxWidth >= 560.dp
            Column {
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    Box(Modifier.size(40.dp).clip(RoundedCornerShape(5.dp)).tvFocus(RectangleShape).clickable(onClick = onToggleLyrics)) {
                        if (!coverOverride.isNullOrEmpty()) BgImage(coverOverride, Modifier.fillMaxSize())
                        else AsyncCover(song = song, modifier = Modifier.fillMaxSize())
                    }
                    Spacer(Modifier.width(10.dp))
                    Column(Modifier.weight(1f)) {
                        Text(song?.name ?: "未在播放", fontSize = 13.sp, fontWeight = FontWeight.Medium,
                            color = sch.textPrimary, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        Text(song?.let { it.artist + " · " + it.album.ifBlank { "未知专辑" } } ?: "云音乐，发现好音乐",
                            fontSize = 10.sp, color = sch.textTertiary, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                    androidx.compose.material3.IconButton(onClick = onToggleFav, modifier = Modifier.size(40.dp)) {
                        Icon(if (isFav) Icons.Filled.Favorite else Icons.Filled.FavoriteBorder, "喜欢",
                            tint = if (isFav) Mc.red else sch.textSecondary, modifier = Modifier.size(18.dp))
                    }
                    if (wide) MusicPlaybackControls(engine, lyricsOpen, onToggleLyrics)
                }
                if (!wide) Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End,
                    verticalAlignment = Alignment.CenterVertically) {
                    MusicPlaybackControls(engine, lyricsOpen, onToggleLyrics)
                }
            }
        }
    }
}

@Composable
private fun MusicPlaybackControls(engine: MusicEngine, lyricsOpen: Boolean, onToggleLyrics: () -> Unit) {
    val sch = LocalAdaptiveScheme.current
    MusicToolButton(Icons.Filled.SkipPrevious, "上一首", { engine.prev() }, Modifier.size(40.dp))
    androidx.compose.material3.IconButton(onClick = { engine.toggle() },
        modifier = Modifier.size(40.dp).clip(CircleShape).background(Mc.red)) {
        if (engine.isPreparing) CircularProgressIndicator(color = Color.White, strokeWidth = 2.dp, modifier = Modifier.size(16.dp))
        else Icon(if (engine.isPlaying) Icons.Filled.Pause else Icons.Filled.PlayArrow,
            contentDescription = if (engine.isPlaying) "暂停" else "播放", tint = Color.White, modifier = Modifier.size(20.dp))
    }
    MusicToolButton(Icons.Filled.SkipNext, "下一首", { engine.next() }, Modifier.size(40.dp))
    androidx.compose.material3.TextButton(onClick = onToggleLyrics, modifier = Modifier.width(40.dp)) {
        Text("词", fontSize = 13.sp, fontWeight = FontWeight.Bold, color = if (lyricsOpen) Mc.red else sch.textSecondary)
    }
    MusicToolButton(when (engine.playMode) {
        MusicStore.MODE_LOOP_ONE -> Icons.Filled.RepeatOne
        MusicStore.MODE_SHUFFLE -> Icons.Filled.Shuffle
        else -> Icons.Filled.Repeat
    }, "播放模式", { engine.cycleMode() }, Modifier.size(40.dp))
    Icon(Icons.AutoMirrored.Filled.VolumeUp, "音量", tint = sch.textSecondary, modifier = Modifier.size(16.dp))
    Slider(value = engine.volume, valueRange = 0f..1f, onValueChange = { engine.volume = it },
        colors = SliderDefaults.colors(thumbColor = sch.textSecondary, activeTrackColor = sch.textSecondary, inactiveTrackColor = sch.track),
        modifier = Modifier.width(76.dp).height(40.dp).tvFocus(RectangleShape)
            .tvSliderSteps(engine.volume, 0f..1f, 0, { engine.volume = it }))
}
