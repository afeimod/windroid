# XP 功能与参考浏览器移植记录

参考源码为 [afeimod/AnwindWeb，提交 9a7b299](https://github.com/afeimod/AnwindWeb/tree/9a7b299ca767450f77130d06ea1f92a524cd10ef)，本地参考快照版本为 1.5.18。它使用 Kotlin / Jetpack Compose / Android WebView。本轮将浏览器模块及其输入、存储和设置依赖纳入 Android 工程，嵌入现有 XP IE 窗口。

## 宿主与窗口

- XP 桌面继续由本地 WebView 绘制，网络与远程 frame 仍被阻断。
- 同一 MainActivity 内的 ComposeView 承载参考 BrowserShell，RemoteOverlayHost 只在 XP IE 内容槽内绘制及接收输入；不启动独立浏览器 Activity。
- 参考浏览器自己提供菜单、地址栏和标签，桌面的重复浏览器工具栏在 reference 模式隐藏。XP 标题栏、窗口按钮、任务栏与边框仍归桌面管理。
- 上层 XP 窗口、菜单、任务栏和缩放边框形成覆盖层裁剪孔。最小化、隐藏、关闭、切换输入方式和失焦会取消正在按下的原生指针。
- 浏览器对话框和视频 custom view 在嵌入容器内显示；系统文件选择器及 Android 权限提示使用系统界面。网页 alert、confirm、prompt 和 beforeunload 均显示可操作的窗口内提示，导航、隐藏、关闭及超时会取消待处理结果。
- Android 返回键通过 ComponentActivity 分发，优先关闭原生弹窗、退出视频全屏或返回网页；隐藏的浏览器不截获桌面返回键。

## 纳入的参考模块

| 模块 | 本轮处理 | 验证边界 |
|---|---|---|
| 多标签、导航、主页、UA、书签和历史 | 纳入 BrowserApp / TabManager 及 Room / DataStore 依赖 | 桌面桥接已有自动化测试；网站和数据库行为仍需 Android 实测 |
| 下载队列、下载确认、取消和通知 | 纳入下载模块、FileProvider、取消接收器及通知权限流程 | 实际下载、取消、重名及通知需 Android 实测 |
| 网页上传和主页背景选择 | 接入 Activity Result 和系统文件选择回调 | MIME、多选及取消需 Android 实测 |
| 网页媒体及资源发现 | 纳入资源发现面板和媒体相关代码 | 受网站、WebView 和媒体格式支持限制，未验证所有站点 |
| 虚拟键盘、手柄和 3D 输入 | 纳入参考输入模块并保留 XP 桌面输入桥 | 游戏兼容性和事件可信性需逐项实测 |
| Flash / SWF | 纳入官方 Ruffle 0.4.1 运行资源，保留网页及 token 化本地 SWF 播放入口 | 运行资源与来源、许可证一并记录；各类游戏及 Android WebView 兼容性需逐项实测 |

纳入源码与在设备上验证完整功能是两个验收阶段；本记录不把编译成功或 DOM 桥接测试等同于所有浏览器能力已验收。

## 浏览器自身主题

浏览器内容订阅自己的 ThemeManager、颜色模式、强调色和字体色设置，并将同一主题传给主页面、设置、对话框和窗口内 portal。浏览器设置增加外观入口，可选择经典/XP/Windows 7/10/11、浅色/深色及强调色；这些设置不修改桌面主题。移植时的强制 XPTheme 和 XP 控件替换已移除，外层标题栏、窗口按钮、任务栏与边框继续由桌面管理。

滚动条的绘制颜色跟随浏览器自身主题，滚动位置、命中区域、拖动和 WebView 输入算法保持原有实现。主题订阅和控件范围有源码回归检查；Android 上的实际主题切换、页面文字对比度和触摸交互仍需设备运行确认。

## 鼠标和输入法

桌面标题栏和八方向边框采用 pointer capture；长按右键不会中止正在进行的鼠标窗口拖动。默认直接触摸以双指轻点打开右键菜单，不再由单指长按触发；双指移动、第三指及取消不会打开菜单，第二指接触会取消原来的拖动。扫雷同步取消独立的长按插旗。触控板模式保留双指右键/滚动及原有长按快捷操作。自动化测试使用真实鼠标事件逐一验证 n、s、e、w、nw、ne、sw、se 缩放及松开后停止跟随，并用真实多触点事件验证直接触摸的手势与拖动互斥。触控板的按下、移动、松开和取消会转发至原生浏览器，动画帧的 hover 同步不会覆盖活动拖动的按钮状态。桌面默认箭头使用 XP 白色 PNG。

Activity 与清单均使用 adjustNothing，根布局不按 IME 高度添加 padding 或移动桌面。visual viewport 改变只更新原生浏览器几何，不改变桌面坐标系。仍需在目标 Android / WebView 上分别对桌面输入框、原生地址栏、网页输入框开关系统键盘，确认桌面和窗口矩形保持不变；实体鼠标需验证八方向缩放及跨 DOM / Compose / WebView 的指针样式。

## 浏览器启动异常修复

首次 attach 尚未收到 DOM 几何时，旧流程把 ComposeView 直接放入 1×1 px 的占位槽；手柄浮球以容器尺寸减去 28 dp 得到负的活动范围，随后的 `coerceIn(0f, negative)` 会抛出 `IllegalArgumentException`。现在先保存未挂载的 ComposeView，收到有效、可见的布局并安装实际尺寸后再挂载；恢复流程也遵循该条件。浮球范围及相关菜单高度上限同时钳制为非负，兼容窗口缩小后的边界。

无设备 JVM 检查使用项目实际 Kotlin 2.2.21 标准库重现了旧计算的异常，并检查修正后的 720 组尺寸、密度、位置和拖动组合。该检查证明边界计算的修复，不替代 Android 上实际打开浏览器的验收；当前环境没有设备崩溃日志，尚不能确认用户设备是否还有其他异常。

## 权限与存储

远程网页没有 XP 桌面 JS bridge 或 SAF 文档树接口。HTTPS 网站请求摄像头、麦克风或定位时，先在 XP 浏览器窗口内显示来源与资源授权提示，再申请必要的 Android 权限；拒绝、切换标签、导航、隐藏、关闭或请求超时均撤销待处理请求。只授予当前请求中用户同意且系统允许的资源，不照搬参考实现的自动授权。远程 WebView 禁止通用 file/content URL 导航和任意本地文件读取，混合内容默认禁止，第三方 Cookie 禁用。用户选择的网页上传文件通过系统选择器回调传入，取消与异步复制保留会话校验。

HTTP(S) 下载逐跳按完整目标 URL 获取 Cookie，并阻止 HTTPS 降级重定向。Blob 下载先确认名称，再启用一次性、120 秒有效且最多 64 MiB 的传输令牌；导航、切换标签、隐藏及销毁会清理传输。上述权限、选择器和实际下载行为仍需真机验证。

XP Explorer 的 D: 仍是用户授权的 SAF 目录，只读浏览，不等于整部手机。浏览器下载与网站文件上传使用独立流程，不扩大桌面文档接口权限。

## 来源与未打包资源

参考快照未发现 LICENSE / COPYING / NOTICE，也未找到明确的再发布授权。移植源码的来源按上述提交记录，公开分发前需要核实授权及各项第三方条款。Ruffle 的 5 个运行文件已逐字节匹配官方 npm `@ruffle-rs/ruffle@0.4.1`，并纳入 APK；上游许可证、第三方归属及来源记录见 [Ruffle 来源核验](RUFFLE_PROVENANCE.md)。不必要的参考 artwork 和未核实许可的参考字体未纳入。

XP 壁纸、图标、光标等既有素材的来源与许可边界继续记录在 [ASSETS.md](ASSETS.md)。

## 已执行检查与待验收项

- `npm run check`：桌面 JavaScript 语法、64 项视觉资源的大小与 SHA-256、离线 CSP 及手动 Android 工作流检查通过。
- `npm test`：23 项 Playwright 测试通过，包含标题栏长按拖动、全部八方向缩放、松开停止跟随、默认触摸双指右键及取消、双指接管拖动、触控板跨帧拖动按钮状态、浏览器隐藏取消及原生关闭事件。
- `:app:assembleDebug :app:lintDebug`：原生集成构建通过，Lint 为 0 errors、110 warnings、13 hints；警告包含上游 API 弃用、国际化和可访问性项目，未通过 baseline 隐藏错误。
- APK 编译后的 Activity 清单已检查 `windowSoftInputMode=0x30`（adjustNothing）。
- Flash 运行资源另见来源记录中的隔离加载检查；上述桌面测试不等于 Android 原生浏览器功能测试。
- 仍需设备检查：三类输入框开关 IME 时桌面/窗口矩形不变；实体鼠标跨 DOM、Compose、WebView 的拖动、八方向边缘命中与光标；系统选择器多选/取消；网站权限、下载通知、媒体和游戏兼容性。

## 操作系统边界

winoid 是 Android 上的 XP 风格桌面。它不提供 Windows 内核、驱动、NTFS ACL、Win32 / EXE 运行、Trident 或 ActiveX 兼容。窗口与本地应用是桌面交互实现，网页内核来自设备 Android System WebView。
