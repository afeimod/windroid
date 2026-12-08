package com.linbox.shellui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import com.linbox.apps.browser.BrowserContent
import com.linbox.apps.browser.BrowserOverlayHost
import com.linbox.apps.browser.BrowserPermissionPrompt
import com.linbox.apps.browser.BrowserJavaScriptDialog
import com.linbox.apps.browser.DownloadPromptDialog
import com.linbox.apps.browser.ResourceSnifferPanel
import com.linbox.core.window.LaunchMode
import com.linbox.core.window.WindowContentScope
import com.linbox.core.window.WindowState

/**
 * LinBrowser 独立浏览器壳（从 LinBox LinBoxShell / ShellPages 精简）。
 *
 * 层级（与 LinBox 壳层一致，容器相关层移除）：
 * 1. 浏览器全屏页（BrowserContent 100% 复用，伪窗口壳提供
 *    launchArgs / onClose 契约 —— 与 LinBox v6.0+ 安卓全屏页同一模式）
 * 2. VirtualKeyboardOverlay（虚拟键盘，可拖动）
 * 3. GamepadOverlay + GamepadSettingsWindow + GamepadFloatingBall
 *    （虚拟游戏手柄 + 常驻悬浮球）
 * 4. XP host owns the single hardware/trackpad cursor
 * 5. DownloadPromptDialog（下载重命名确认弹窗，最顶层）
 */
@Composable
fun BrowserShell(
    sharedText: String? = null,
    sessionId: String? = null,
    onExit: (() -> Unit)? = null,
    onStateChanged: (() -> Unit)? = null,
    onDesktopFullscreenChanged: ((Boolean) -> Unit)? = null
) {
    com.linbox.apps.browser.BrowserTheme {
    BrowserOverlayHost {
        Box(
            modifier = Modifier
                .fillMaxSize()
                .background(androidx.compose.material3.MaterialTheme.colorScheme.background)
        ) {
            // ===== 1. 浏览器全屏页 =====
            BrowserPage(sharedText, sessionId, onExit, onStateChanged, onDesktopFullscreenChanged)

            // Input overlays are owned by DesktopInputController for the whole XP
            // desktop. Browser minimization/session disposal must not remove them.

            // The XP host owns both the hardware pointer and trackpad cursor.
            // Keep the imported input overlays without drawing a second cursor.

            // ===== 5. 下载重命名确认弹窗（最顶层） =====
            DownloadPromptDialog()

            // ===== 6. 资源嗅探面板（悬浮球菜单「资源嗅探」打开；v1.3.0） =====
            ResourceSnifferPanel()
            BrowserPermissionPrompt()
            BrowserJavaScriptDialog()
        }
    }
    }
}

/**
 * 浏览器全屏页：伪窗口壳（launchArgs / onClose 契约）+ BrowserContent。
 * 系统返回 = 收起应用回桌面（标签会话跨进出存活，再进不丢）。
 */
@Composable
private fun BrowserPage(
    sharedText: String?,
    sessionId: String?,
    onExit: (() -> Unit)?,
    onStateChanged: (() -> Unit)?,
    onDesktopFullscreenChanged: ((Boolean) -> Unit)?
) {
    val args = remember(sharedText) {
        buildMap {
            if (!sharedText.isNullOrBlank()) put("url", sharedText)
        }
    }
    val windowId = remember(sessionId) { sessionId ?: java.util.UUID.randomUUID().toString() }
    val host = remember(windowId, args) {
        PageHost(args, "browser", "LinBrowser", windowId)
    }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(androidx.compose.material3.MaterialTheme.colorScheme.background)
    ) {
        BrowserContent(host.scope, onExit, onStateChanged, embeddedHost = true,
            onDesktopFullscreenChanged = onDesktopFullscreenChanged)
    }
}

/** 深链参数快照 + 伪窗口契约壳（内容组件只依赖 launchArgs 与 onClose）。 */
private class PageHost(
    val args: Map<String, String>,
    val appId: String,
    val title: String,
    id: String
) {
    val state = WindowState(
        id = id,
        appId = appId,
        title = title,
        launchMode = LaunchMode.FLOATING,
        launchArgs = args
    )

    val scope = WindowContentScope(
        windowState = state,
        onClose = { },
        onTitleChange = { }
    )
}
