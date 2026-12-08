package com.linbox.apps.browser

/** A user-requested snapshot. DOM tokens are valid only for this tab/document generation. */
internal data class BrowserContextTarget(
    val kind: String = "page",
    val url: String = "",
    val linkUrl: String = "",
    val linkText: String = "",
    val mimeType: String = "",
    val selectedText: String = "",
    val editable: Boolean = false,
    val writable: Boolean = false,
    val password: Boolean = false,
    val selectable: Boolean = false,
    val canSelectAll: Boolean = true,
    val domAvailable: Boolean = false,
    val paused: Boolean = true,
    val muted: Boolean = false,
    val loop: Boolean = false,
    val token: String = "",
    val tabId: String = "",
    val epoch: Long = 0,
    val pageUrl: String = "",
    val anchorX: Float = 0f,
    val anchorY: Float = 0f
)

internal enum class BrowserContextAction {
    OPEN_LINK, NEW_TAB_LINK, COPY_LINK, COPY_LINK_TEXT, SAVE_LINK, SHARE_LINK,
    PREVIEW, OPEN_MEDIA, NEW_TAB_MEDIA, SAVE_MEDIA, COPY_MEDIA, SHARE_MEDIA,
    PLAY_PAUSE, MUTE, LOOP,
    COPY, CUT, PASTE, SELECT_WORD, SELECT_ALL, SEARCH,
    BACK, FORWARD, REFRESH, STOP, HOME, COPY_PAGE, FIND, SAVE_PAGE, SOURCE
}

internal data class BrowserContextEntry(
    val action: BrowserContextAction,
    val label: String,
    val group: Int,
    val enabled: Boolean = true,
    val checked: Boolean = false
)

/** Pure capability policy: do not offer privileged schemes, password copying or imaginary APIs. */
internal object BrowserContextPolicy {
    fun canNavigate(url: String): Boolean = runCatching {
        val uri = java.net.URI(url)
        uri.scheme?.lowercase(java.util.Locale.ROOT) in setOf("http", "https") && !uri.host.isNullOrBlank()
    }.getOrDefault(false)

    fun canSave(url: String): Boolean = canNavigate(url) ||
        url.startsWith("blob:", true) || url.startsWith("data:", true)

    fun entries(target: BrowserContextTarget, canGoBack: Boolean, canGoForward: Boolean,
                loading: Boolean, hasClipboard: Boolean): List<BrowserContextEntry> = buildList {
        fun item(action: BrowserContextAction, label: String, group: Int,
                 enabled: Boolean = true, checked: Boolean = false) {
            add(BrowserContextEntry(action, label, group, enabled, checked))
        }
        val link = target.linkUrl.ifBlank { if (target.kind == "link") target.url else "" }
        if (link.isNotBlank()) {
            if (canNavigate(link)) {
                item(BrowserContextAction.OPEN_LINK, "打开链接", 0)
                item(BrowserContextAction.NEW_TAB_LINK, "在新标签页打开链接", 0)
            }
            item(BrowserContextAction.COPY_LINK, "复制链接地址", 0)
            if (target.linkText.isNotBlank()) item(BrowserContextAction.COPY_LINK_TEXT, "复制链接文字", 0)
            if (canSave(link)) item(BrowserContextAction.SAVE_LINK, "目标另存为…", 0)
            item(BrowserContextAction.SHARE_LINK, "分享链接…", 0)
        }
        if (target.kind in setOf("image", "video", "audio", "flash")) {
            val name = when (target.kind) { "image" -> "图片"; "audio" -> "音频"; "flash" -> "Flash"; else -> "视频" }
            if (target.kind in setOf("video", "audio") && target.domAvailable) {
                item(BrowserContextAction.PLAY_PAUSE, if (target.paused) "播放" else "暂停", 1)
                item(BrowserContextAction.MUTE, "静音", 1, checked = target.muted)
                item(BrowserContextAction.LOOP, "循环播放", 1, checked = target.loop)
            }
            if (target.url.isNotBlank()) {
                if (target.kind in setOf("image", "video") && canSave(target.url))
                    item(BrowserContextAction.PREVIEW, "查看$name", 1)
                if (canNavigate(target.url)) {
                    item(BrowserContextAction.OPEN_MEDIA, "在当前标签打开$name", 1)
                    item(BrowserContextAction.NEW_TAB_MEDIA, "在新标签页打开$name", 1)
                }
                if (canSave(target.url)) item(BrowserContextAction.SAVE_MEDIA, "${name}另存为…", 1)
                item(BrowserContextAction.COPY_MEDIA, "复制${name}地址", 1)
                item(BrowserContextAction.SHARE_MEDIA, "分享${name}地址…", 1)
            }
        }
        if (target.selectedText.isNotEmpty() && !target.password) {
            item(BrowserContextAction.COPY, "复制", 2)
            if (target.writable) item(BrowserContextAction.CUT, "剪切", 2)
            item(BrowserContextAction.SEARCH, "搜索选中文字", 2)
        }
        if (target.writable) item(BrowserContextAction.PASTE, "粘贴", 2, enabled = hasClipboard)
        if (target.selectable && target.selectedText.isEmpty() && !target.editable)
            item(BrowserContextAction.SELECT_WORD, "选择此处文字", 2)
        if (target.domAvailable && target.canSelectAll) item(BrowserContextAction.SELECT_ALL, "全选", 2)
        item(BrowserContextAction.BACK, "后退", 3, canGoBack)
        item(BrowserContextAction.FORWARD, "前进", 3, canGoForward)
        item(if (loading) BrowserContextAction.STOP else BrowserContextAction.REFRESH,
            if (loading) "停止" else "刷新", 3)
        item(BrowserContextAction.HOME, "主页", 3)
        if (target.pageUrl.isNotBlank()) item(BrowserContextAction.COPY_PAGE, "复制网页地址", 4)
        item(BrowserContextAction.FIND, "在此页中查找…", 4)
        if (target.domAvailable) {
            item(BrowserContextAction.SAVE_PAGE, "网页另存为（HTML）…", 4)
            item(BrowserContextAction.SOURCE, "查看当前文档源码", 4)
        }
    }
}
