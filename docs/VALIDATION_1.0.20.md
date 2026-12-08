# winoid 1.0.20 APK 验证记录

日期：2026-12-06。安装包：[winoid 1.0.20 Debug](../releases/winoid-1.0.20-debug.apk)，versionCode 21，Android 8.0 / API 26 起。可覆盖更新同包名、同签名的 1.0.19 / 1.0.18 / 1.0.17。旧版本安装包均保留。

- 大小：50,970,549 字节，约 48.61 MiB。
- SHA-256：`9a624ee6d046884c78ec481582a8ef85fa510d104df7b81970b2b462c162d8c8`。
- 显示名 `winoid`，applicationId `com.winoid`，namespace `com.winoid.desktop`；minSdk 26、targetSdk 35、compileSdk 36。
- APK v2 签名验证通过，证书 SHA-256：`8f56c0cde13b671a96d799f209fd0349965bed9269257c3df02de5526c26b378`，与上一版一致；交付副本与最终构建输出逐字节一致。
- [1.0.19 验证记录](VALIDATION_1.0.19.md)原样归档；1.0.19 / 1.0.18 / 1.0.17 安装包原有 SHA-256 均核对通过。
- 机器可读审核结果：[APK 核验](APK_VERIFICATION_1.0.20.json)、[完整 Web 测试及复验记录](WEB_VERIFICATION_1.0.20.json)。

## 内部改名与图标

- 工作区根目录保持 `/root/windroid`，未改名。main / test / androidTest 内部源码目录、Kotlin package、namespace、Manifest 组件和 instrumentation runner 已统一为 `com.winoid.desktop`；桌面桥与代码调用使用 `WinoidNative`。
- 实际 APK DEX 类定义中确认新的 MainActivity、ReferenceBrowserController、RemoteOverlayHost；没有 `com.windroid` 类定义，也没有把测试用 org.json 实现打包进应用。上游 LinBrowser / AnWind Music 的独立包名保持原项目名称。
- 桌面设置与虚拟 C: 盘使用新前缀。启动兼容脚本只迁移明确列出的旧前缀，不覆盖已有新值（包括空字符串），保留旧备份，失败会重试；仅此兼容代码保留必要的旧前缀字面量。原生偏好和 DataStore 名称保持兼容。
- 使用用户上传图标：保留原始 WebP，其 SHA-256 为 `a7eb3bad3ff3b9d6289311362365c99b1d48644fda753ab7c72ba4f97725060b`。Android bitmap、adaptive foreground 和桌面 favicon 已更新；最终 APK 位图解码像素与源码一致，打包 foreground 指向新图，并保留 10dp 安全内缩。

## 六款经典游戏

入口：开始 → 所有程序 → 游戏。中英文目录均可打开全部六款游戏，窗口图标无缺失，关闭后清理运行状态；运行窗口也支持 winmine.exe、sol.exe、freecell.exe、mshearts.exe、spider.exe、pinball.exe 命令别名。

- 扫雷：原版格子、数字、表情图；首击安全、邻格展开、旗帜/问号、双击展开周围、难度/自定义、计时与最佳纪录；保留窗口缩放和小窗口滚动。截图中初始计数器逐像素确认显示 010 / 000。
- 纸牌：原始牌面、抽一/三张、红黑交替、K 空列、归位、拖放与撤销。
- 空当接龙：四空当、移动容量规则、撤销，兼容原版 1–32000 编号发牌；第 1 局首行验证为 JD、2D、9H、JC、5D、7H、7C、5H。
- 红心大战：三位电脑对手、换牌轮转、跟花色、首轮限制、红心破禁、黑桃皇后、射月和百点结算。
- 蜘蛛纸牌：104 张牌、1/2/4 花色、同花移动、发牌限制和完整 K–A 归位。
- 三维弹球：原始球台/精灵/音效与 DAT 地面几何，新写固定步长物理；三球、蓄力发射、运动挡板、碰撞/目标/通道得分、最高分、暂停、音效和生命周期清理。真实双指可同时控制左右挡板，取消触摸不会意外发射。

用户提供的 74 个原始文件保持原样。分析 7 个 x86 PE，记录 282 项 PE 资源，并完整解析 541 组 PINBALL.DAT 数据。775 个提取输出均按长度和 SHA-256 校验；源 EXE/DLL 未打包进 APK。实际反汇编、资源映射、DAT 格式与实现边界见[游戏分析记录](SYSGAME_ANALYSIS.md)。

## 自动验证

- npm run check 通过：原有 72 项资源、新增 775 项提取输出、图标、脚本语法/加载顺序及本地资源引用检查通过。
- 全量 Playwright 首轮 176 项通过；2 项新增目录测试在标题图标尚未加载时即时断言失败。只将测试改为 expect.poll 等待图片加载，应用代码未修改；随后该文件 3 项全部通过。两轮合计覆盖 **178 个不同用例全部通过**，无未解决失败、跳过或重试；原始两轮结果保留于 Web 验证 JSON。
- Gradle assembleDebug、assembleDebugAndroidTest、lintDebug、testDebugUnitTest 全部成功；JUnit **108 项通过**，0 失败/错误/跳过，包含 9 项滚动条输入状态机测试。
- Lint：0 Error / Fatal，171 Warning、30 Hint。资源分析重跑后内容相同的报告由 Gradle 保留原时间戳；命名空间/Kotlin 输入早于报告，最终打包资源另经 AAPT 与位图审核。
- APK 全部 **983 个 assets** 与最终源码逐字节一致，未删除旧 assets；相对 1.0.19，既有 Web 文件只修改 apps.js、index.html、shell.js、xp-features.js。browser-host.js 保持逐字节一致；1.0.19 的浏览器滚动条、绘制孔/输入孔、viewport 缩放，以及窗口和触控板回归继续通过。新增游戏多指例外仅作用于弹球控制区域。

## 验证边界

- 六款游戏使用新写的 JavaScript 规则/物理和提取的原始资源；没有恢复出原作者完整 C/C++ 源码，也没有运行原始 EXE。
- 弹球当前是可玩的单地面球台重制。原版多层坡道、深度遮挡、完整任务/军衔/灯组、精确原版物理/计分和 MIDI 播放尚未完整复刻。
- 本次已编译 Android 主程序与 instrumentation APK，但未在 Android 设备安装执行。Web 回归验证桌面行为与桥协议，JVM 验证原生状态机；真机 WebView、系统权限、音频及实体外设仍需设备实测。
