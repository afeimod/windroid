# winoid 1.0.21 APK 验证记录

日期：2026-12-06。安装包：[winoid 1.0.21 Debug](../releases/winoid-1.0.21-debug.apk)，versionCode 22，Android 8.0 / API 26 起。同包名、同签名，可覆盖更新 1.0.20 / 1.0.19 / 1.0.18 / 1.0.17；旧版全部保留。

- 大小：51,018,669 字节，48.66 MiB。
- SHA-256：`ad7936e886aa772a234e1c087b10659affba2e9bc01964c90ad8034b8f40bb52`。
- 显示名 `winoid`，applicationId `com.winoid`，namespace `com.winoid.desktop`；minSdk 26、targetSdk 35、compileSdk 36。
- APK v2 验证通过，证书 SHA-256：`8f56c0cde13b671a96d799f209fd0349965bed9269257c3df02de5526c26b378`，与旧版一致；交付副本与最终构建输出一致。
- 机器核验：[APK 核验](APK_VERIFICATION_1.0.21.json)、[全量 Web 回归](WEB_VERIFICATION_1.0.21.json)。[上一版记录](VALIDATION_1.0.20.md)原样归档。

## 内部改名和用户图标

- 工作区根路径保持 `/root/windroid`，没有改名。main / test / androidTest 内部源码目录、package、namespace、Manifest 组件、instrumentation runner 和桌面桥均使用 winoid。
- 最终 DEX 没有旧 com.windroid 类定义，没有打包测试用 org.json。LinBrowser 与 AnWind Music 上游包名保留。
- 旧前缀只在明确的桌面设置/C: 存储兼容迁移里保留；不覆盖已有新值，保留旧备份，失败可重试。原生偏好名称保持兼容。
- 用户图标原始 WebP SHA-256 为 `a7eb3bad3ff3b9d6289311362365c99b1d48644fda753ab7c72ba4f97725060b`；Android 位图解码像素与源码一致，adaptive foreground 确认引用新图并保留 10dp 内缩。

## 游戏修复与原版证据

- 弹球修复原生原子 DOWN/UP 在 RAF 前丢失的问题：短击锁存 65ms，球台触点直接使用 DOM 通路，触控板球台按住立即生效。测试检查左右挡板可见行程和击球速度变化，覆盖真实双指、取消、缩放与关闭。移除下方按钮条，保留球台发射控制和顶部 Game / Options / Help。
- 扫雷默认最大化铺满桌面，保留还原/拖动/手动缩放与小窗滚动；删除下方操作与提示条，命令收纳到原版 Game / Help。
- 扫雷自定义尺寸/雷数夹取、随机预布雷、首雷移位的受限行列扫描、首开计时 001、计时/胜利/失败 WAV 分别 432/433/434，均有原 EXE MENU 或对齐反汇编证据；不是猜测的九格首开保护。测试用受控浏览器时钟验证 001 → 002，避免忙碌环境跳过瞬时读数。
- 四款纸牌移除下方命令工具条，恢复原版顶部菜单分组。补回纸牌选项与背面、空当接龙选局/统计/F10、蜘蛛提示/本地保存打开/难度、红心大战名称/声音/得分/传牌与下一轮。修复非顶牌自动归位和菜单 Enter 穿透。
- 原版 FreeCell 1–32000 发牌保留，第 1 局首行为 JD、2D、9H、JC、5D、7H、7C、5H。
- 74 个原始文件及 775 个提取资源长度/SHA-256 全部核验。未打包 EXE/DLL。[菜单提取](SYSGAME_MENU_RESOURCES.json)、[扫雷反汇编](SYSGAME_MINES_RULES.asm.txt)、[完整分析及边界](SYSGAME_ANALYSIS.md)。

## 浏览器和音乐独立主题、滑动条、桌面歌词

- 浏览器内部使用自身 ThemeManager、颜色模式、强调色及字体色，并将同一主题传给页面和所有本地 portal。常规设置有独立外观入口；移除强制 XP 配色与控件替换。滚动条只改变主题绘制色，不修改命中/位置/拖动/物理输入算法。[浏览器移植记录](XP_FEATURE_AUDIT.md)。
- 音乐内部恢复自身 Material/自适应主题，完整设置分区及真实 48dp Slider；主页、歌词秀、3D 歌词、扫描和歌词词源参数保留持久化。[音乐移植记录](ANWIND_MUSIC_PORT.md)。
- 音乐设置可开启桌面歌词，配置字号/颜色/面板不透明度。原生每 250ms 去重同步当前行、下一行、翻译与播放状态，等待有效 JS 布局后首发，恢复时强制同步。换曲/seek/无词/加载/暂停及长文本边界有 JVM 测试。
- 歌词是应用桌面内可拖动、可缩放的独立窗口，不抢焦点或关闭已有菜单；最小化音乐后保留，关闭播放器/失效会话清理，关闭歌词回写关闭设置。歌词窗口纳入原生覆盖孔。没有新增 Android 系统悬浮窗权限、前台服务或播放通知。

## 自动验证

- npm run check 与 git diff --check 通过：72 项既有资源、775 个游戏提取输出、图标、脚本语法与加载顺序、离线 CSP 检查通过。
- 最终全量 Playwright 213 项通过；1 项弹球视觉测试因浮点数 `0.8999999999999999` 被严格 `>=0.9` 拒绝。仅为测试加入 1e-9 数值容差，生产代码未改；随后弹球完整 16 项全部通过。按同一文件/标题/project 去重，两轮覆盖 **214 个不同用例全部通过**，0 未解决失败/跳过/重试不稳定；原始两轮结果均保留于 Web JSON。包含原有浏览器和输入回归、游戏、独立主题源码检查与歌词桥协议。
- Gradle assembleDebug、assembleDebugAndroidTest、lintDebug、testDebugUnitTest 全部成功。JUnit **114 项通过**，0 失败/错误/跳过；包括 9 项浏览器滚动条和 6 项桌面歌词快照测试。
- Lint：0 Error/Fatal，171 Warning、30 Hint，未用 baseline 隐藏错误。
- APK 全部 **983 个 assets** 与最终源码逐字节一致，未删除旧 assets；browser-host.js 与 1.0.20 逐字节一致。新主题/歌词类确认存在于最终 DEX。

## 明确边界

- 六款游戏是使用提取原始资源的新写 JS 规则/物理，没有恢复完整原作者 C/C++ 源码，没有运行原 EXE；弹球多层坡道、完整任务/军衔、精确原版物理和计分仍未完整复刻。纸牌仍有评分/AI/动画差异，蜘蛛本地 JSON 不兼容 Windows .sav，详见游戏分析。
- 已编译主程序与 instrumentation APK，但没有 Android 真机安装执行。Web 回归测试桌面和模拟原生桥，源码主题测试不渲染 Compose，JVM 歌词测试不播放音频。实际主题切换、Slider 触摸、歌词/音频同步、在线音源、系统权限及实体外设仍需真机验收。
- 桌面歌词只在本应用 XP 桌面显示，不会跨其他 Android 应用悬浮。
