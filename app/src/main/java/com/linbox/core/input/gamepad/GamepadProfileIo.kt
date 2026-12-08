package com.linbox.core.input.gamepad

import com.linbox.core.input.keyboardAware

import androidx.compose.foundation.border
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.MutableState
import androidx.compose.runtime.State
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * v3.4.7（用户："虚拟手柄保存和读取配置时候别调用安卓文件管理器啊，
 * 直接保存到 download/linbox/gamepad，保存直接调出输入名字然后确认
 * 或者取消，读取直接读取文件夹下的 vgp 文件"）：
 * `.vgp` 配置读写**去 SAF（安卓文件管理器）**，固定应用专属目录
 * `Android/data/<包名>/files/gamepad` 直读直写（LinBrowser 独立版：
 * 免存储权限，任何 Android 版本可用；LinBox 原公共 Download 目录
 * 需「所有文件访问」特殊权限，已弃用）：
 *
 * - **保存**：主菜单「保存配置」→ 输入名字对话框（预填默认名，可清空
 *   重输）→ 确认（写 `download/linbox/gamepad/<名字>.vgp`，重名覆盖）
 *   / 取消。内容 = [GamepadController.toJson()]（版本字段内含）。
 * - **读取**：主菜单「读取配置」→ 列出该目录下全部 `.vgp`（按修改
 *   时间倒序，显示名字+保存时间），点选一条即时装载 + 持久化
 *   DataStore；空目录显示指引文案。
 * - **权限**：应用专属外部目录（getExternalFilesDir）—— 免任何
 *   存储权限，java.io.File 直读直写。
 * - **结果提示**：[message]（"✅ 已保存 xxx.vgp" / "❌ …"）由宿主
 *   （悬浮球）以 [GamepadIoToast] 气泡展示，2.4s 自动消失。
 *
 * v3.4.6 史：保存/读取先从手柄设置面板顶栏迁入悬浮球主菜单（用户：
 * "读取配置后才可以编辑对应配置"）。`.vgp` = Virtual GamePad 三字母
 * 缩写（用户指定）。
 */
class GamepadProfileIo internal constructor(
    private val dialogState: MutableState<GamepadIoDialog?>,
    private val messageState: MutableState<String?>
) {
    /** 最近一次保存/读取的结果提示（null = 无）。 */
    val message: State<String?> get() = messageState

    /** 调出「输入名字」保存对话框（悬浮球主菜单「保存配置」入口）。 */
    fun saveProfile() {
        dialogState.value = GamepadIoDialog.SAVE
    }

    /** 调出「点选 .vgp」读取对话框（悬浮球主菜单「读取配置」入口）。 */
    fun loadProfile() {
        dialogState.value = GamepadIoDialog.LOAD
    }

    /** 清除结果提示（气泡消失）。 */
    fun clearMessage() {
        messageState.value = null
    }

    /** 关闭当前对话框（取消/完成）。 */
    internal fun dismiss() {
        dialogState.value = null
    }

    companion object {
        /** .vgp 后缀（Virtual GamePad 三字母缩写，用户指定）。 */
        const val EXT = "vgp"

        /** 固定配置目录（应用专属外部存储，免权限）。 */
        internal const val DIR_HINT = "Android/data/<包名>/files/gamepad"

        /**
         * 配置目录定位/就绪：应用专属外部目录 getExternalFilesDir
         * （LinBrowser 独立版：免存储权限；外部存储不可用时退内部
         * filesDir）。目录不存在则建立。返回 null = 存储不可用。
         */
        internal fun profileDir(): File? {
            val ctx = com.linbox.LinBoxApp.get()
            val primary = ctx.getExternalFilesDir("gamepad")
            if (primary != null && (primary.isDirectory || primary.mkdirs())) return primary
            val alt = File(ctx.filesDir, "gamepad")
            if (alt.isDirectory || alt.mkdirs()) return alt
            return null
        }

        /** 保存文件名消毒：剥路径分隔/Windows 非法字符，长度截 40。 */
        internal fun sanitizeName(raw: String): String =
            raw.trim()
                .replace(Regex("[\\\\/:*?\"<>|]"), "")
                .replace(Regex("\\s+"), " ")
                .take(40)
                .trim()

        /** 默认保存名（不含后缀；时间戳避免直接覆盖旧配置）。 */
        internal fun defaultBaseName(): String =
            "linbox-gamepad-${
                SimpleDateFormat("MMdd-HHmm", Locale.US).format(Date())
            }"
    }
}

/** 保存/读取对话框的形态。 */
internal enum class GamepadIoDialog { SAVE, LOAD }

/**
 * 悬浮球主菜单用的 .vgp 读写句柄（remember 化：对话框状态与结果提示
 * 一起记忆；文件 IO 经协程作用域在 Dispatchers.IO 落盘/装载，结果写
 * [GamepadProfileIo.message]，对话框 BrowserAlertDialog 渲染于本组合点）。
 */
@Composable
fun rememberGamepadProfileIo(onPersistConfig: () -> Unit): GamepadProfileIo {
    val scope = rememberCoroutineScope()
    val message = remember { mutableStateOf<String?>(null) }
    val dialog = remember { mutableStateOf<GamepadIoDialog?>(null) }
    val io = remember { GamepadProfileIo(dialog, message) }

    // v3.4.7：对话框在宿主组合点渲染（内嵌 XP 窗口，悬浮球收起后仍可见）
    dialog.value?.let { kind ->
        key(kind) {
            GamepadIoDialogPanel(kind = kind, io = io, scope = scope, message = message) {
                onPersistConfig()
            }
        }
    }
    // 结果提示 2.4s 自动消失
    LaunchedEffect(io.message.value) {
        if (io.message.value != null) {
            delay(2400)
            io.clearMessage()
        }
    }
    return io
}

/**
 * v3.4.7：保存（输入名字）/读取（点选 .vgp）对话框 —— XP 面板，
 * 与悬浮球菜单同视觉语系；不调起任何安卓系统文件管理器。
 */
@Composable
private fun GamepadIoDialogPanel(
    kind: GamepadIoDialog,
    io: GamepadProfileIo,
    scope: kotlinx.coroutines.CoroutineScope,
    message: MutableState<String?>,
    onPersistConfig: () -> Unit
) {
    when (kind) {
        GamepadIoDialog.SAVE -> SaveNameDialog(io, scope, message)
        GamepadIoDialog.LOAD -> LoadPickDialog(io, scope, message, onPersistConfig)
    }
}

/** Save and load use the same in-application XP window as the browser. */
@Composable
private fun SaveNameDialog(
    io: GamepadProfileIo,
    scope: kotlinx.coroutines.CoroutineScope,
    message: MutableState<String?>
) {
    var name by remember { mutableStateOf(GamepadProfileIo.defaultBaseName()) }
    com.linbox.core.theme.XPAlertDialog(
        onDismissRequest = { io.dismiss() },
        title = { Text("保存手柄配置") },
        text = {
            Column {
                Text("保存到应用目录 files/gamepad（.vgp，重名覆盖）", fontSize = 11.sp)
                Spacer(Modifier.size(8.dp))
                com.linbox.core.theme.XPOutlinedTextField(
                    value = name,
                    onValueChange = { name = it.take(60) },
                    singleLine = true,
                    placeholder = { Text("输入配置名字") },
                    modifier = Modifier.fillMaxWidth().keyboardAware(value = { name }, onValue = { name = it.take(60) })
                )
            }
        },
        dismissButton = { com.linbox.core.theme.XPTextButton(onClick = { io.dismiss() }) { Text("取消") } },
        confirmButton = {
            com.linbox.core.theme.XPButton(onClick = {
                val base = GamepadProfileIo.sanitizeName(name).ifEmpty { GamepadProfileIo.defaultBaseName() }
                val fileName = if (base.endsWith(".${GamepadProfileIo.EXT}")) base else "$base.${GamepadProfileIo.EXT}"
                scope.launch {
                    val ok = withContext(Dispatchers.IO) {
                        runCatching {
                            val dir = GamepadProfileIo.profileDir() ?: error("应用存储目录不可用")
                            File(dir, fileName).writeText(GamepadController.toJson(), Charsets.UTF_8)
                        }.isSuccess
                    }
                    message.value = if (ok) "✅ 已保存 $fileName" else "❌ 保存失败（应用存储目录不可写）"
                    io.dismiss()
                }
            }) { Text("确认") }
        }
    )
}

@Composable
private fun LoadPickDialog(
    io: GamepadProfileIo,
    scope: kotlinx.coroutines.CoroutineScope,
    message: MutableState<String?>,
    onPersistConfig: () -> Unit
) {
    val files = remember { mutableStateOf<List<File>>(emptyList()) }
    LaunchedEffect(Unit) {
        files.value = withContext(Dispatchers.IO) {
            GamepadProfileIo.profileDir()
                ?.listFiles { f -> f.isFile && f.name.endsWith(".${GamepadProfileIo.EXT}") }
                ?.sortedByDescending { it.lastModified() } ?: emptyList()
        }
    }
    com.linbox.core.theme.XPAlertDialog(
        onDismissRequest = { io.dismiss() },
        title = { Text("读取手柄配置") },
        text = {
            Column(Modifier.fillMaxWidth()) {
                Text("来自应用目录 files/gamepad（按保存时间倒序）", fontSize = 11.sp)
                Spacer(Modifier.size(8.dp))
                if (files.value.isEmpty()) Text("该文件夹还没有 .vgp 配置。\n先用主菜单「保存配置」存一份。", fontSize = 12.sp)
                files.value.forEach { f ->
                    val shown = f.name.removeSuffix(".${GamepadProfileIo.EXT}")
                    val date = SimpleDateFormat("MM-dd HH:mm", Locale.US).format(Date(f.lastModified()))
                    com.linbox.core.theme.XPOutlinedButton(
                        modifier = Modifier.fillMaxWidth().padding(vertical = 2.dp),
                        onClick = {
                            scope.launch {
                                val json = withContext(Dispatchers.IO) { runCatching { f.readText(Charsets.UTF_8) }.getOrDefault("") }
                                val loaded = json.isNotBlank() && runCatching { GamepadController.loadFromJson(json) }.getOrDefault(false)
                                message.value = if (loaded) {
                                    onPersistConfig()
                                    "✅ 已读取 ${f.name}"
                                } else "❌ 无效 .vgp 文件（${f.name}）"
                                io.dismiss()
                            }
                        }
                    ) {
                        Text("VGP", color = com.linbox.core.theme.XPColors.Navy, fontSize = 10.sp)
                        Spacer(Modifier.width(8.dp))
                        Column(Modifier.weight(1f)) {
                            Text(shown, fontSize = 12.sp, maxLines = 1)
                            Text(date, fontSize = 10.sp)
                        }
                    }
                }
            }
        },
        confirmButton = { com.linbox.core.theme.XPTextButton(onClick = { io.dismiss() }) { Text("取消") } }
    )
}

/** Result tooltip stays next to the gamepad trigger. */
@Composable
fun GamepadIoToast(message: String?, modifier: Modifier = Modifier) {
    if (message == null) return
    Column(modifier = modifier.fillMaxWidth()) {
        Box(Modifier.background(com.linbox.core.theme.XPColors.Face)
            .border(1.dp, com.linbox.core.theme.XPColors.Shadow).padding(horizontal = 8.dp, vertical = 5.dp)) {
            Text(message, color = if (message.startsWith("✅")) com.linbox.core.theme.XPColors.Navy else Color(0xFF990000),
                fontSize = 12.sp, modifier = Modifier.align(Alignment.Center))
        }
    }
}
