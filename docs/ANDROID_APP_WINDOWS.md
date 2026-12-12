# 本机 Android 应用窗口

WinDroid 0.3（versionCode 33）用独立 Android 显示承载每个手机应用。此功能需要 Android 11+，先在同一台手机开启无线调试并配对；Android 8–10 可使用其他桌面功能。覆盖安装同应用 ID、同签名 APK 时，私有目录中的配对身份不被重新生成。

## 实际对照的 OpalDesk 源码

用户提供了 `/root/OpalDesk-main`，本次直接阅读了这些文件，非仅参考 README：

- `helper/src/io/github/lengsukq/opaldesk/compositor/WindowSurfaceHost.kt`：TextureView、SurfaceTexture、buffer size、Surface 串行绑定及延迟释放。
- `bridge/src/io/github/lengsukq/opaldesk/daemon/platform/AndroidServices.java`：app_process 的 shell Context、AttributionSource、系统服务反射。
- `bridge/src/io/github/lengsukq/opaldesk/daemon/platform/VirtualDisplayFactory.java`：Android 11–14+ VirtualDisplayConfig API 差异和 flags 降级。
- `bridge/src/io/github/lengsukq/opaldesk/daemon/platform/AndroidDisplayDriver.java` 与 `TaskApiAdapter.java`：独立显示、全屏应用任务、实际 displayId 核验和输入目标。
- `bridge/src/io/github/lengsukq/opaldesk/daemon/ipc/HelperClientBridge.java`：通过 ContentProvider 传递 Binder 和宿主存活 token。
- `bridge/src/io/github/lengsukq/opaldesk/daemon/platform/AndroidImePolicyHelper.java`：副屏输入法/窗口策略。
- `bridge/src/io/github/lengsukq/opaldesk/daemon/platform/TaskLocalStatusInset.java`：任务局部的一像素状态栏 inset。

上游：https://github.com/lengsukq/OpalDesk 。采用其 MIT 许可架构/反射适配，许可副本随 APK 的 `assets/licenses/OpalDesk-MIT.txt` 提供。这里实现的是适合 XP WebView 桌面的精简本机窗口链路，没有移入 OpalDesk 的完整 Compose 桌面、投屏协议、UHID、虚拟摄像头或 LRU 显示池。

## 数据流

1. 无线调试保留原有私有 RSA 配对身份，进行强制 STLS → TLS 1.3 连接。配对成功和重新打开 `paired && !connected` 的设置窗口后，自动恢复连接；旧端点无效时发现本机/已选手机的 `_adb-tls-connect._tcp` 新连接端口。连接与发现共用有界预算，可随时断开取消；关闭设置窗口不会关闭 Android 的无线调试系统开关。
2. 双击 Android 快捷方式立即建立它自己的 XP 窗口；精确包名、Activity、图标和名称一起传给本机桥。
3. 首次窗口显示时，已配对的 ADB shell 从已安装 APK 执行 `WindowDaemon.main`。该进程只接受 uid 2000，导出 Provider 仅接受 shell UID 和内存中一次性 nonce；后续 Binder 事务只接受当前应用 UID。
4. NativeAppWindowController 把窗口内容区域的 TextureView Surface 交给 shell daemon。daemon 为该应用创建 VirtualDisplay，以 fullscreen 模式在正数 displayId 上启动；核验包名、用户和任务实际 displayId 后才返回成功。
5. 原生画面由 Surface 直接送到 TextureView，无需截图轮询。XP 窗口内容区保持应用显示的宽高比，初始显示、八方向缩放、最大化、还原和桌面视口变化都会等比适配。返回、旋转、重试、键盘和无线调试入口放在最小化按钮旁的菜单中，移除内部工具栏和可见 Display 状态条；辅助技术仍可读取等待/运行/错误状态。窗口缩放不改变应用显示分辨率或 dpi；只有显式“旋转”互换该 VirtualDisplay 的长短边。失败时确认回滚，无法确认回滚则回收该显示并保留可重试错误。
6. 触摸、拖动、滚轮、键盘和手柄输入通过 Binder 定向到窗口显示。队列只合并仍在等待的连续 MOVE，抬手、取消、多指切换和按键形成顺序边界；旋转先使旧坐标样本失效，并等输入屏障后改显示尺寸，继续屏蔽输入直到前端提交的新方向布局应用完成；布局未确认时不使用旧坐标映射。系统键盘由窗口代理 InputConnection 接收；可转换文字发送按键，Unicode/长文本通过 Android 剪贴板粘贴到目标应用，因此这条 Unicode 输入路径会更新系统剪贴板。
7. 页面以“准备窗口 → 验证已有无线连接/重新发现并连接 → 准备/启动本机服务 → 启动应用 → 任务位置已确认/等待画面 → 首帧已到达”分阶段显示状态。验证已有 TLS 连接不再误称恢复连接；已有窗口服务就绪则直接进入准备阶段。验证、重连及启动期间禁用菜单重试，错误留在该窗口并提供重试与诊断信息；重试重新核验并启动目标任务。
8. 关闭只回收当前窗口的任务与显示。先断开生产端，再释放 Surface 和 SurfaceTexture；宿主进程死亡会回收 daemon。ADB 仅用于首次引导；引导成功后服务在 WinDroid 宿主存活期间保留，即使无线调试关闭或暂时断网，仍可创建后续应用窗口。设备重启或宿主/daemon 被系统回收后，冷启动仍需重新开启无线调试并引导服务。

## 连接故障修复依据

旧版使用的 libadb 3.1.1 `AdbStream` 在等待 read 时遇到正常 CLSE 会抛 `IOException("Stream closed.")`；桥层将其误报为 `connection_lost`。还存在 `open()` 先发送再等待的丢唤醒路径，以及 CLSE 提前使最后 read buffer 被视为 EOF 的风险。

现在命令传输由一个同步 ADB packet reader 负责，正常 CLSE 是命令结束，数据先完整排出；OPEN 不依赖通知等待。每次握手/命令都有硬时限，状态与断开立即处理，不排在截图或命令后面；前端也有等待上限。配对继续使用上游 SPAKE2 实现，独立通道不会误关闭已有连接。

应用窗口启动前，连接所有权由同一个 gate 串行管理；对已有连接执行只读 `shell:true` 往返，总预算最多 1.8 秒（包括等待已有 shell 释放 I/O 锁），不会重放 bootstrap 命令。恢复先启动 mDNS 并增量获取候选，旧地址尝试最多 1.2 秒、新发现地址最多 3 秒，共享 20 秒上限。成功连接保存 `lastIsLocal`，本机 Wi-Fi IP 改变后也能尝试已保存本机端口的 loopback；未明确属于本机的远端地址不添加该回退。

## 任务局部布局兼容

对精确匹配的包名、用户、独立显示及活动任务 token，提交任务局部一像素状态栏 inset，适配部分把零状态栏 inset 误判为特殊布局的应用。旋转后更新宽度，任务丢失、替换、关闭和启动失败时移除；不支持隐藏 API 的 ROM 自动停用此兼容路径，不因此阻止应用打开。没有裁切应用画面，没有创建物理屏状态栏，没有修改包级兼容设置。截图中的大块顶部留白可能是应用内容，不能由代码检查证明这一适配已消除。

宿主侧几何复核：`.android-window-app` 填满 XP 窗口内容区，状态说明元素绝对定位且裁剪为 1px 无障碍节点，`.android-window-slot` 用无 padding 的 flex 填满其余高度；原生 `RemoteOverlayHost` 使用同一 slot 矩形，显示纹理时按显示比例居中适配。Playwright 回归检查 slot 与宿主根节点的顶部、底部差值为 0。这排除了宿主 DOM 固定顶部留白，但无法检查 Surface 中应用实际绘制的像素。任务局部 inset 在应用任务启动后提交，运行时方向请求则在虚拟显示上被忽略；二者仍需结合目标应用与设备实际画面区分。

只对启动 Activity 明确声明的横屏模式自动选择横屏画布；启动后运行时请求横屏、启动页跳转及部分游戏仍可能需要菜单中的“旋转”。尚未实现运行时方向监听。

## 验证范围和限制

自动测试可验证传输协议、真实 loopback TLS 1.3 客户端证书认证、断开与超时，以及浏览器模拟桥下的窗口状态、快捷方式、布局与取消。它们不能证明某台 Android ROM 接受 shell 创建的显示、支持输入注入或正确显示所有第三方应用。

当前手机通道禁用了 `app.install`、`sys.shell` 和 `sys.shell.full`，也无 ADB/emulator 测试入口，因此本次没有安装运行或同签名升级验收。实际 Android adbd/Conscrypt、系统 mDNS、OEM 副屏、触控、系统键盘与第三方应用仍需在设备上核验。某些银行/视频/安全应用会拒绝副屏或保护画面。失败时不会用启动主屏应用来冒充独立窗口成功。

前端窗口上限为 4 个（daemon 防御性上限为 6 个），同一包名复用一个 XP 窗口。默认应用画布 720×1280、240 dpi，启动 Activity 明确声明横屏时以 1280×720、240 dpi 创建。XP 窗口缩放按比例适配，旋转切换长短边。代码不设置手机默认显示的分辨率、密度或系统“显示大小”，不会为窗口缩放执行全局 `wm size` / `wm density`，也不采用包级 `am compat` 强制 UI/方向适配。这不是远程另一台手机的 H.264 投屏实现。

宿主保持 `SOFT_INPUT_ADJUST_NOTHING`，由本 Activity 的 insets listener 统一处理键盘避让，底部使用 `max(IME, navigation)` 避免重复累加，横屏时同时避让左右侧导航栏。IME 可见时保留系统导航栏，收起后恢复沉浸式。这些改动仅作用于宿主窗口布局，不能代替对设备输入法自身窗口、三键/手势导航与厂商 ROM 的实际验收；尚无触控延时或旋转耗时的实机测量值。

## 安装后的验收路径

- 覆盖安装新 APK，保留原配对身份；无线调试保持开启。首次配对后应自动连接；再次打开已配对但未连接的设置窗口时也应自动发现新端口，发现失败时仍可手动连接。
- 读取手机应用列表，选择应用，点“在独立窗口启动”或创建快捷方式双击。成功应显示应用专属标题、实时内容及独立任务栏项，XP 桌面仍可操作；画面内不应有工具栏或 Display 状态条。
- 从最小化按钮旁的菜单执行返回、旋转、键盘和重试。拖动、八方向缩放、最大化/还原、最小化/恢复，确认横竖画面等比适配，不拉伸；回到手机桌面打开同一应用，确认手机全局显示大小/密度未变。
- 打开另一个 XP 窗口遮挡应用；连续点击后拖动、多指触控、拖动中旋转、取消和重新点击应只影响该应用，不应卡住按下状态。
- 点应用输入框并从菜单点“键盘”，验证文字、中文提交、退格、回车；分别检查横竖屏、三键导航/手势导航、导航栏位于底部/侧边时，键盘最后一排与输入区完整可见。收起后恢复原桌面布局；切回 XP 记事本后输入应回到记事本。硬件键或手柄按住时切换应用，再松开，检查旧应用已释放且新应用没有误动作。
- 关闭窗口后再次双击应能重新启动。关闭无线调试再恢复、端口变更、覆盖更新后分别检查重连；断开可以取消发现，晚到结果不能恢复已取消连接。出错时读取窗口内诊断信息。
