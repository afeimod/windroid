package com.anwindmusic.music

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.composed
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/** Internal music surfaces follow music settings, never the outer desktop's XP theme. */
internal val MusicBlue = Color(0xFFEC4141)
internal val MusicInk: Color @Composable get() = LocalAdaptiveScheme.current.textPrimary
internal fun Modifier.musicSurface(): Modifier = composed {
    background(LocalAdaptiveScheme.current.glass)
}
internal fun Modifier.musicListFrame(): Modifier = this

@Composable
internal fun MusicTheme(scheme: AdaptiveScheme, content: @Composable () -> Unit) {
    val colors = if (scheme.isLight) lightColorScheme(
        primary = Mc.red, secondary = Mc.redDeep, background = Mc.bg,
        surface = if (scheme.isCustom) scheme.glass else Color.White,
        onSurface = scheme.textPrimary, onBackground = scheme.textPrimary
    ) else darkColorScheme(
        primary = Mc.red, secondary = Color(0xFFFF9393), background = Color(0xFF191922),
        surface = Color(0xFF252530), onSurface = scheme.textPrimary, onBackground = scheme.textPrimary
    )
    MaterialTheme(colorScheme = colors, content = content)
}

@Composable
internal fun MusicToolButton(icon: ImageVector, description: String, onClick: () -> Unit,
    modifier: Modifier = Modifier, enabled: Boolean = true) {
    IconButton(onClick = onClick, enabled = enabled, modifier = modifier) {
        Icon(icon, contentDescription = description, tint = LocalAdaptiveScheme.current.textPrimary,
            modifier = Modifier.size(20.dp))
    }
}

@Composable
internal fun MusicStatusBar(text: String, modifier: Modifier = Modifier) {
    Row(modifier.fillMaxWidth().musicSurface().padding(horizontal = 10.dp, vertical = 5.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.Start) {
        Text(text, color = LocalAdaptiveScheme.current.textSecondary, fontSize = 11.sp, maxLines = 1)
    }
}
