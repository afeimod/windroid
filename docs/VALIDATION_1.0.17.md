# winoid 1.0.17 APK 验证记录

日期：2026-12-06。安装包：[winoid 1.0.17 Debug](../releases/winoid-1.0.17-debug.apk)，versionCode 18，Android 8.0 / API 26 起。

- 大小：47,546,332 字节，约 45.34 MiB。
- SHA-256：`c25b87432010be918b7e55f837c44295858fcc1cfa0d669e6de02ce34079073b`。
- 应用显示名：`winoid`（默认及 English 资源）；实际安装包名：`com.winoid`。
- APK v2 签名验证通过；证书 SHA-256：`8f56c0cde13b671a96d799f209fd0349965bed9269257c3df02de5526c26b378`，与此前交付相同。
- minSdk 26、targetSdk 35、compileSdk 36；交付副本与最终构建输出逐字节一致。
- 1.0.16 至 1.0.10 的旧安装包逐项核对原 SHA-256，均保留不变；[1.0.16 验证记录](VALIDATION_1.0.16.md)原样归档。

## 浏览器名称、图标与主页

- 参考快照 AnwindWeb 的 app_name 和 README 均为 LinBrowser；桌面、开始菜单、程序菜单、快速启动、窗口/任务栏、原生载入界面、主页和相关工具说明统一显示 LinBrowser。
- 使用参考项目原始启动图标：192×192 PNG，54,930 字节，SHA-256 `ad66d0452a77150c0c66e65d3317c5ebf7a09432fc6f50ee95ff375ee790a076`。Web 与原生 drawable 源文件均与参考文件逐字节相同；APK 内 Web 图标也已核对。保留来源记录，未重新绘制或放大低清素材。
- 横屏与竖屏主页共用按实际内容宽度测量的 FlowRow，默认站点、自定义站点和添加按钮都自动换行；父页面保留纵向滚动，替代原横屏固定单行 LazyRow。窗口缩放会重新测量；搜索、站点点击和自定义网站入口保持原有逻辑。
- Web 回退主页卡片使用容器宽度自适应网格，在固定大桌面上缩小单个窗口也会换行。保留既有 XP 控件风格。

## 应用标识

- 系统清单包名已确认为 com.winoid；源码 namespace 与类包名保留 com.windroid.desktop，清单中的 Activity、接收器和服务已使用明确类名。
- FileProvider 和系统文件授权使用 com.winoid.fileprovider / com.winoid.systemfiles。权限设置、默认电话角色和运行时包查询沿用 context.packageName。
- 通话通知、文件夹显示、相机输出以及桌面关于、系统属性等可见应用名称同步为 winoid；桥接协议和既有存储格式保持兼容。
- 测试 APK 的包名 com.winoid.test、目标包 com.winoid 及实际 runner 类也已核对。
- 新包名是独立应用，不是对旧包 com.windroid.desktop 的原位升级；旧版私有文件、C: 设置、WebView 数据、权限、SAF 授权和默认电话角色不会自动迁移。可保留旧版并行使用。

## 自动验证及边界

- 全量 Playwright：128 通过，0 失败/跳过/重试通过；包含中英文品牌和原始图标字节、固定视口中窗口边缘缩放后的卡片换行/恢复、矮窗可达、标题更新和 winoid 显示回归，并重跑既有媒体预览、窗口大小及输入测试。
- Gradle assembleDebug、assembleDebugAndroidTest、lintDebug、testDebugUnitTest 成功；JUnit 77 项全部通过。
- Lint：0 Error / Fatal，173 Warning、30 Hint。
- 全部 194 个 assets 与最终源码一致；原有媒体预览模块、浏览器桥接及扫雷实现逐字节保持不变。编译清单、实际包名/应用标签、版本/SDK、资源完整性及签名均通过核验。
- instrumentation 测试 APK 仅编译，未在设备执行。Chromium 检查验证桌面 Web 和回退主页，不承载 Android Compose；FlowRow 和原生图标已通过 Android 编译，但尚未真机验收原生主页窗口拖动、旋转、字体缩放、背景及站点交互。媒体解码与外设的原有设备验证边界见上一版记录。
