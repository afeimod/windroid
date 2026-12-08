package com.linbox.apps.browser

import androidx.compose.foundation.border

import androidx.compose.material3.MaterialTheme

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.material3.TextButton

/** Real engine state. Clearing history never removes a downloaded file. */
@Composable
internal fun BrowserDownloadsPanel(onClose: () -> Unit) {
    val tasks by AppDownloader.tasks.collectAsState()
    val active = tasks.count { !it.terminal }
    BrowserAlertDialog(
        onDismissRequest = onClose,
        title = { Text("下载任务（$active 项进行中）") },
        text = {
            Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text("本次运行的网页和资源嗅探下载；完成记录最多保留 100 项。", fontSize = 11.sp)
                if (tasks.isEmpty()) Text("暂无下载任务。确认网页下载或在资源嗅探中下载所选文件后，任务会显示在这里。", fontSize = 12.sp)
                tasks.sortedBy { it.terminal }.forEach { task ->
                    key(task.id) {
                        Column(Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.surfaceContainerLow).border(1.dp, MaterialTheme.colorScheme.outlineVariant).padding(7.dp),
                            verticalArrangement = Arrangement.spacedBy(3.dp)) {
                            Text(task.filename, color = MaterialTheme.colorScheme.onSurface, fontSize = 12.sp,
                                fontWeight = FontWeight.Bold, maxLines = 2, overflow = TextOverflow.Ellipsis)
                            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                Text(statusLabel(task.status), fontSize = 12.sp, color = when (task.status) {
                                    AppDownloader.Status.FAILED -> MaterialTheme.colorScheme.error
                                    AppDownloader.Status.CANCELLED -> MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.5f)
                                    else -> MaterialTheme.colorScheme.primary
                                }, modifier = Modifier.weight(1f))
                                if (task.canCancel) TextButton(onClick = { AppDownloader.cancelById(task.id) }) { Text("取消") }
                            }
                            val amount = BrowserDownloads.fmtBytes(task.downloadedBytes)
                            Text(if (task.totalBytes > 0) "$amount / ${BrowserDownloads.fmtBytes(task.totalBytes)}" else "$amount / 大小未知",
                                fontSize = 11.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            if (task.totalBytes > 0) {
                                val fraction = (task.downloadedBytes.toDouble() / task.totalBytes).toFloat().coerceIn(0f, 1f)
                                Box(Modifier.fillMaxWidth().height(9.dp).background(MaterialTheme.colorScheme.surface).border(1.dp, MaterialTheme.colorScheme.outlineVariant).padding(2.dp)) {
                                    Box(Modifier.fillMaxWidth(fraction).fillMaxHeight().background(MaterialTheme.colorScheme.primary))
                                }
                            }
                            if (task.detail.isNotBlank()) Text(task.detail, fontSize = 11.sp)
                            task.destination?.let { Text("保存到：$it", fontSize = 11.sp) }
                        }
                    }
                }
            }
        },
        dismissButton = {
            TextButton(onClick = { AppDownloader.clearFinished() }, enabled = tasks.any { it.terminal }) { Text("清除已结束记录") }
        },
        confirmButton = { TextButton(onClick = onClose) { Text("关闭") } }
    )
}

private fun statusLabel(status: AppDownloader.Status): String = when (status) {
    AppDownloader.Status.QUEUED -> "排队中"
    AppDownloader.Status.CONNECTING -> "连接中"
    AppDownloader.Status.DOWNLOADING -> "下载中"
    AppDownloader.Status.SAVING -> "正在保存文件"
    AppDownloader.Status.CANCELLING -> "正在取消"
    AppDownloader.Status.COMPLETED -> "已完成"
    AppDownloader.Status.FAILED -> "失败"
    AppDownloader.Status.CANCELLED -> "已取消"
}
