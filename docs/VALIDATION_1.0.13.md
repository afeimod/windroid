# WinDroid 1.0.13 APK 验证记录

日期：2026-12-05。安装包：[WinDroid 1.0.13 Debug](../releases/WinDroid-1.0.13-debug.apk)，versionCode 14，Android 8.0 / API 26 起。

- 大小：47,231,884 字节，约 45.04 MiB。
- SHA-256：`34ea57b2d566dc35642358aae6e59744bc6ca193202a5e81ceb66f6935bda87d`。
- APK v2 签名验证通过，Debug 证书 SHA-256：`8f56c0cde13b671a96d799f209fd0349965bed9269257c3df02de5526c26b378`，与此前交付版本一致。
- Manifest 核对通过：`com.windroid.desktop`、versionName 1.0.13、versionCode 14、minSdk 26、targetSdk 35、compileSdk 36。
- 本版独立保存，交付副本与最终构建输出一致。[1.0.12 安装包](../releases/WinDroid-1.0.12-debug.apk)保留，SHA-256 仍为 `1ed2823b58bca2dac89b68c86783f724c57ff60e54a3a7a1b21563a81d7075e3`；其验证记录已原样归档为 [1.0.12 验证记录](VALIDATION_1.0.12.md)。更早安装包和记录也继续保留。

## 本次修复

1. 悬浮菜单圆形按钮的普通态、按下态原先分别使用 14% 和 32% 的半透明色，外层去掉灰底后会透出网页或壁纸。本次将这些色调混合到不透明浅色基底上，得到不透明的圆形按钮底色；选中、禁用状态保持独立配色。
2. 每个按钮的短标签增加独立不透明浅色小底，以保证深色文字可读。保留圆形按钮、单行标签、完整无障碍名称及原点击动作；标签不增加垂直 padding，维持原有行高。
3. 删除横屏两栏之间单独绘制的竖向分隔线，以 15dp 空白保留原先两侧各 7dp 加 1dp 线条的总间距。外层和按钮之间仍透明；横向分组线保留。
4. 桌面网页及扫雷没有修改。本次原生源码变动限于悬浮菜单绘制和对应 import，另更新应用版本与交付记录。

## 自动验证

- 统一 Gradle `:app:assembleDebug :app:assembleDebugAndroidTest :app:lintDebug :app:testDebugUnitTest` 成功，耗时 3 分 12 秒。本轮重新执行 Kotlin 编译、应用打包、Lint 与 JVM 单测。
- Android JVM JUnit：46/46 通过，0 失败、错误或跳过。
- Lint：0 Error / Fatal，171 Warning、30 Hint；未宣称清除全部告警。
- 对共享按钮绘制、标签底色与分隔线变更进行了源码回读及独立只读复核。普通态与按下态均合成到 alpha 为 1 的基底，标签也使用 alpha 为 1 的背景色；原竖线及其唯一 fillMaxHeight import 已移除。
- APK 全部 190 个 assets 与源码和 1.0.12 安装包逐字节一致，包含扫雷自适应修复、此前输入收尾及音乐图标等资源。因没有网页生产源码变动，本轮未重复运行浏览器回归；上一版的浏览器验证详情见归档记录，不将其计作本轮执行。
- 核对应用版本、SDK、既有 Debug 证书及 APK v2 签名，交付副本 SHA-256 与构建输出一致。
- instrumentation 测试 APK 编译成功，未在设备上执行。

## 检查限制

本轮完成本地构建、静态检查、单测、源码复核、签名与资源核验，尚未安装到设备进行 Compose 菜单视觉验收。不能以编译或模型单测通过代替真机上不同网页、壁纸与窗口尺寸的显示确认。此前偶发抬手、相机、媒体和外设等真机验收边界继续保留。
