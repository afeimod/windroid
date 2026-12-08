package com.linbox.apps.browser

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import com.linbox.LinBoxApp
import com.linbox.core.theme.LocalWinTheme
import com.linbox.core.theme.ThemeOverlay
import com.linbox.core.theme.Themes
import com.linbox.core.theme.WindowsVariant
import kotlinx.coroutines.launch

/** Browser-local theme. The surrounding desktop supplies geometry/density, never its XP palette. */
@Composable
internal fun BrowserTheme(content: @Composable () -> Unit) {
    val app = LinBoxApp.get()
    val base by app.themeManager.activeTheme.collectAsState(initial = Themes.Win11)
    val mode by app.settingsStore.appColorMode.collectAsState(initial = "auto")
    val accent by app.settingsStore.appAccent.collectAsState(initial = "default")
    val fontColor by app.settingsStore.fontColor.collectAsState(initial = "auto")
    val theme = remember(base, mode, accent, fontColor) {
        base.let { ThemeOverlay.apply(it, mode) }
            .let { ThemeOverlay.applyAccent(it, accent) }
            .let { ThemeOverlay.applyFontColor(it, fontColor) }
    }
    val background = theme.windowBackgroundColor
    val surface = theme.cardBackgroundColor
    val text = theme.buttonTextColor
    val scheme = (if (theme.isDark) darkColorScheme() else lightColorScheme()).copy(
        primary = theme.accentColor,
        onPrimary = Color.White,
        primaryContainer = theme.accentColor.copy(alpha = if (theme.isDark) 0.28f else 0.12f),
        onPrimaryContainer = text,
        secondary = theme.linkColor,
        background = background,
        onBackground = text,
        surface = background,
        onSurface = text,
        surfaceVariant = surface,
        onSurfaceVariant = theme.secondaryTextColor,
        outline = theme.windowBorderColor,
        outlineVariant = theme.dividerColor,
        surfaceDim = background,
        surfaceBright = surface,
        surfaceContainerLowest = background,
        surfaceContainerLow = background,
        surfaceContainer = surface,
        surfaceContainerHigh = surface,
        surfaceContainerHighest = surface
    )
    CompositionLocalProvider(LocalWinTheme provides theme) {
        MaterialTheme(colorScheme = scheme) {
            CompositionLocalProvider(LocalContentColor provides scheme.onSurface) { content() }
        }
    }
}

/** Persist to the browser's original settings stores; no XP desktop setting is changed. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun BrowserAppearanceSettings() {
    val app = LinBoxApp.get()
    val scope = rememberCoroutineScope()
    val selected by app.themeManager.activeTheme.collectAsState(initial = Themes.Win11)
    val mode by app.settingsStore.appColorMode.collectAsState(initial = "auto")
    val accent by app.settingsStore.appAccent.collectAsState(initial = "default")
    Text("浏览器主题", style = MaterialTheme.typography.titleSmall, color = MaterialTheme.colorScheme.primary)
    Text("只更改 LinBrowser 内部界面；外层 XP 窗口和桌面保持原主题。外观选择立即保存。",
        style = MaterialTheme.typography.bodySmall)
    FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        WindowsVariant.entries.forEach { variant ->
            FilterChip(selected = selected.variant == variant,
                onClick = { scope.launch { app.themeManager.setTheme(variant) } },
                label = { Text(when (variant) {
                    WindowsVariant.WIN95 -> "经典"
                    WindowsVariant.WIN_XP -> "XP"
                    WindowsVariant.WIN7 -> "Windows 7"
                    WindowsVariant.WIN10 -> "Windows 10"
                    WindowsVariant.WIN11 -> "Windows 11"
                }) })
        }
    }
    FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        listOf("auto" to "跟随所选主题", "light" to "浅色", "dark" to "深色").forEach { (value, label) ->
            FilterChip(selected = mode == value,
                onClick = { scope.launch { app.settingsStore.setAppColorMode(value) } }, label = { Text(label) })
        }
    }
    Text("强调色", style = MaterialTheme.typography.labelLarge)
    FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        listOf("default" to "主题默认", "#4E7CFF" to "蓝色", "#8A5CFF" to "紫色", "#16825D" to "绿色").forEach { (value, label) ->
            FilterChip(selected = accent == value,
                onClick = { scope.launch { app.settingsStore.setAppAccent(value) } }, label = { Text(label) })
        }
    }
}
