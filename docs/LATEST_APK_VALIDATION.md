# winoid 0.1.4 APK 验证状态

核对日期：2026-12-08。应用 ID `com.winoid`；versionCode `30`，versionName `0.1.4`；minSdk `26`、targetSdk `35`、compileSdk `36`。

## 实现范围

- 视频播放器使用 Android `MediaPlayer` 与设备平台解码器；未打包 LibVLC、FFmpeg、MX Player 代码或第三方 codec。
- XP 桌面全屏时收起 XP 菜单、工具栏、网页设置面板及状态栏；点击画面后显示覆盖视频的半透明原生控制层。播放选项和格式支持范围详见[视频播放器说明](VIDEO_PLAYER.md)。
- 外挂字幕支持有界 SRT/WebVTT 解析；Android 平台没有公开强制硬/软解选择和独立音频延迟接口，因此不显示这些无效设置。
- XP 启动视频验收记录：132 帧、5.5 秒、1280×960，H.264 constrained baseline/AAC；素材来源及检查限制见项目 provenance 记录。

## 自动验证

- 视频专项 Playwright：12/12 通过，覆盖原生桥接控制、布局与遮挡、设置和轨道选择、锁定、播放列表、旧会话隔离、全屏菜单隐藏及锁定全屏触控。
- `npm run check`：通过；72 项项目资源和 775 项提取游戏资源校验通过。
- JVM parser/options 单元测试：10 项通过。
- Gradle Debug/Release Lint、单元测试及 Debug/Release APK 构建：通过。
- 完整 Playwright 回归：243/244 通过。唯一失败为 `tests/pinball-game.spec.mjs:23`，工作区缺少 `sysGame/Pinball (三维弹球)/Pinball/PINBALL.DAT`，测试在读取文件时收到 `ENOENT`；其余弹球用例通过。

## APK 核验

`aapt2 dump badging` 确认 Debug APK 为 `com.winoid`、versionCode `30`、versionName `0.1.4`、minSdk `26`、targetSdk `35`。`apksigner verify --verbose --print-certs` 确认 Debug APK 的 v2 签名有效，证书 SHA-256 为 `8f56c0cde13b671a96d799f209fd0349965bed9269257c3df02de5526c26b378`。

| 产物 | 大小 | SHA-256 | 用途 |
| --- | ---: | --- | --- |
| `app/build/outputs/apk/debug/app-debug.apk` | 51,447,520 bytes（约 49.1 MiB） | `ae2aaad796f6d5a3f32bc7e7d49bc4be7cf2662dffd95e8ade660f9ca36b66d5` | 已签名 Debug APK，可安装测试 |
| `app/build/outputs/apk/release/app-release-unsigned.apk` | 43,402,845 bytes（约 41.4 MiB） | `11ee488e99ab0b37220149457fcd7646e8877260c8d385b63eaaed54c0acdaf1` | 未签名 Release APK，不能直接安装 |

本环境没有 Android 实体设备或模拟器/ADB，因此自动测试和构建不能证明真实设备上的视频/音频 codec 兼容性、字幕像素、Surface 恢复、实体手势、后台存活、系统音频焦点或授权撤回行为。文件扩展名支持不等于所有内部编码都能播放；兼容性仍由 Android 版本、厂商 codec/驱动、容器及文件编码、DRM 和输出路径决定。
