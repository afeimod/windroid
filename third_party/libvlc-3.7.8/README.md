# 已废弃的 LibVLC 集成记录

2026-12-08：按用户“只参考 MX 操作设置、使用 Android 自身解码、不要移植且不要大解码包”的要求，**LibVLC 集成已移除**。当前实现及兼容边界见[视频播放器说明](<../../docs/VIDEO_PLAYER.md>)。

- 已移除构建依赖、vendor AAR、APK 中的 LibVLC 原生库和旧许可展示资源。
- 当前视频播放使用 Android `MediaPlayer`，不加载本目录的任何材料。
- 本目录保留的 Maven 元数据、Java API sources 和 ZIP/hash 证据仅作被放弃方案的历史审计，不参与构建、不随 APK 打包，也不是对当前 APK 第三方解码依赖的声明。
- 历史 AAR 为 `org.videolan.android:libvlc-all:3.7.8`，大小 92,582,960 bytes，SHA-256 `ee3392ee90b8dc36bee683191aed1c77a250e8329b8688630d05f8f9486ed726`，本地 AAR 已删除。
- 当时 Java sources JAR 并不含完整 JNI/VLC/contrib 对应源码；POM 总许可与部分 API 文件 GPL 文件头存在需要核实的差异。因此历史审计不曾证明完整许可合规或二进制可复现，不应被作为重新分发该库的许可保证。

当前 APK 的无 LibVLC 内容、体积及签名核验见[最新验证记录](<../../docs/LATEST_APK_VALIDATION.md>)。MX APK 仍仅用于静态功能参考，没有移植其 dex、so 或资源。
