# winoid 0.6 APK 验证状态

## 2026-12-10 点击手势修复构建

- 在 ARM64 构建机上成功复用缓存 SDK，并通过 QEMU 启动 AGP 所需 x86-64 AAPT2：`ANDROID_HOME=/root/.cache/windroid-build/android-sdk ANDROID_SDK_ROOT=/root/.cache/windroid-build/android-sdk ./gradlew -Pandroid.aapt2FromMavenOverride=/root/.cache/windroid-build/aapt2-qemu/aapt2 :app:testDebugUnitTest :app:assembleDebug`。**BUILD SUCCESSFUL**，全量 JVM 单测通过，新 APK 已生成。
- 修复桥接点击的 DOWN/UP 使用相同毫秒时间戳：增加 16 ms 按压并保持同一 `downTime`；新增 2 个单测，覆盖非零时长和系统时钟未前进的边界。
- [Debug APK](../app/build/outputs/apk/debug/app-debug.apk)：65,471,418 字节；SHA-256 `a7822ba87d93800c8c379d9284f4c2017a8476bf525fc7b507dd26fe8757b0cb`。APK Signature Scheme v2 验证通过；Debug 证书 SHA-256 `8f56c0cde13b671a96d799f209fd0349965bed9269257c3df02de5526c26b378`。应用版本仍为 `com.winoid` / `0.6` / versionCode `36`。
- 本次只验证构建和 JVM 回归；没有可用目标设备，尚不能宣称实际窗口点击/滚动已验收。

当前应用 ID `com.winoid`；versionCode `36`，versionName `0.6`；minSdk `26`、targetSdk `35`、compileSdk `36`。

## 0.6 构建结果

- `:app:testDebugUnitTest :app:lintDebug :app:assembleDebug :app:assembleDebugAndroidTest`：**BUILD SUCCESSFUL**；JVM **230/230 通过**；Lint **0 errors、225 warnings、30 hints**；Debug APK 与 instrumentation APK 均成功打包。
- `npm run check` 与 `git diff --check`：通过。无线调试与原生视频 Playwright 回归：**34/34 通过**。
- 新增的 Android instrumentation 源码已通过 `:app:compileDebugAndroidTestKotlin`，并随完整构建打包；尚未在设备/emulator 执行。
- Debug metadata：`com.winoid` / `0.6` / versionCode `36`（来自构建配置）。
- [Debug APK](../app/build/outputs/apk/debug/app-debug.apk)：64,896,012 字节；SHA-256 `15d60d55dc50cf14e9617b584c630693a2b2582c4db4cae2dd3824499953ab0d`。
- `apksigner verify --verbose --print-certs`：通过，APK Signature Scheme v2；Debug 证书 SHA-256 `8f56c0cde13b671a96d799f209fd0349965bed9269257c3df02de5526c26b378`。

## 仍需目标设备验证

设备端 adb 不可执行/无可用 adb 或 emulator，因此没有在手机运行 instrumentation、安装或验收。代码与 JVM 回归改善了 MotionEvent 历史样本保留、坐标映射、MOVE 合并、触控板下启动视频点击旁路，以及前台启动无线自动恢复；不能据此保证真实设备上视频滑动稳定、自动重连成功或菜单/顶部留白问题已解决。设备验收仍需检查视频滚动、窗口内触摸菜单、启动动画跳过和跨次无线配对恢复。

本次代码没有调整手机全局分辨率、密度、方向或兼容设置。

---

# 0.5 历史验证记录

## 0.3 修复范围

- 应用窗口按各自 VirtualDisplay 的宽高比显示。初始大小、八方向缩放、最大化/还原、最小化期间旋转及桌面视口变化均按比例适配；横竖切换保持内容面积，并在屏幕边界内调整。
- 返回、旋转、重试、键盘和无线调试入口集中在最小化按钮旁的菜单。移除内部工具栏和可见的 Display 状态条，辅助技术仍能读取等待/运行/错误信息。
- 触控队列合并仍在等待的连续 MOVE，按键、抬手、取消和多指切换不会被后续 MOVE 越过；每次执行一个样本，避免持续 MOVE 饿死其他输入。
- 旋转通过输入 epoch 与顺序屏障隔离旧坐标，先释放持键再改虚拟显示和 SurfaceTexture buffer。resize 失败时确认回滚；无法确认回滚则回收该窗口显示，保留可重试错误。
- 系统键盘出现时，宿主窗口避让 IME 与底部/左右导航栏；同一边的 inset 使用最大值，避免重复相加。输入法显示期间保留系统导航栏，收起后恢复沉浸式。
- 配对成功或重新打开 `paired && !connected` 的无线调试设置窗口后自动重连。旧端口失效后发现 `_adb-tls-connect._tcp`，排除本轮已失败的缓存端点；发现与连接有界、可取消，晚到结果不能恢复已取消的连接。

- 重连先启动 mDNS 并增量尝试候选，旧端点每次最多 1.2 秒、新端点最多 3 秒，恢复共享 20 秒预算；连接所有权串行化，断开/代次变化使迟到结果失效。已有连接在 bootstrap 前执行最多 1.8 秒的只读 `shell:true` 往返（含锁等待），检测远端空闲断开；不重放窗口启动命令。
- 成功连接记录端点是否属于本机，Wi-Fi IP 变化后仍可优先尝试已知本机的 loopback 端口；旧数据默认不推断本机，避免把手动选择的远端手机替换成本机。
- 参照 OpalDesk 接入任务局部的一像素状态栏 inset：仅在 Android 11 及以上对精确匹配的独立显示/包名/用户/活动任务 token 提交，旋转更新，丢失/关闭移除；Android 8–10 跳过此适配，ROM 不支持时自动停用，不裁切画面，也不设置包级兼容。
- 直接触摸接管完整手势，避免宿主父容器拦截滑动；daemon 在接触开始/新手指加入时核验任务，不再为每个 MOVE 枚举 Android 任务。滚轮位移与触摸坐标使用同一缩放链路。

默认应用画布保持 **720×1280、240 dpi**，声明横屏的启动 Activity 使用 **1280×720、240 dpi**。窗口缩放只改变画面呈现；显式旋转仅互换该应用 VirtualDisplay 的长短边。代码不设置手机全局分辨率、密度或系统“显示大小”，不执行包级 `am compat` 强制适配，不关闭 Android 的无线调试开关。此结论来自代码路径审查，设备上的实际表现仍需验收。

保留此前的归档管理、PE 内嵌 EXE/DLL 图标、图片编辑器、Android 应用快捷方式、扫雷布局、原生视频和桌面歌词等功能。RAR 仅支持 RAR4 解压，RAR5、分卷和加密归档不支持；Windows 程序不会被执行。

## 自动验证

本轮最终 Debug 构建的结果见文末：Playwright **20/20**、JVM **224/224**、Lint **0 errors**，脚本/资源与 diff 检查通过。以下较早的全量及 Release 记录保留作历史结果，不代表最终源码重新执行过所有检查。

- 较早定向 Playwright：**28/28 通过**，覆盖横屏启动响应（无需手动旋转）、窗口比例、菜单/旧指针流、快捷方式、桌面输入和无线调试。此前更广的定向回归 **47/47 通过**。
- `npm run check`：通过，72 项项目资源和 775 项提取游戏资源的尺寸/SHA-256 校验通过，脚本顺序、离线 CSP 与手动构建工作流检查通过。
- `git diff --check`：通过。
- 最终 JVM 单测：**209/209 通过，0 failures、0 errors、0 skipped**。
- Debug/Release Android Lint：均为 **0 errors、219 warnings、30 hints**；警告仍保留，未通过项目级禁用或基线隐藏。
- `:app:testDebugUnitTest :app:lintDebug :app:lintRelease :app:assembleDebug :app:assembleRelease` 最终执行 **BUILD SUCCESSFUL**。任务局部 inset 的 `WindowInsets.Type` 调用已加 Android 11 API 守卫，保持 minSdk 26。

键盘入口保留 Activity 的公开 `dispatchKeyEvent` 回调，确保应用窗口加载/失败时，按键不会落入此前的桌面编辑器。AndroidX core 1.13.1 的内部基类带类级 `RestrictTo`，导致 Lint 同时标记该平台回调及必要的 `super` 委托；已核对依赖字节码，仅对这个方法使用有说明的 `@SuppressLint("RestrictedApi")`。未增加项目级 Lint 禁用或基线。

全量 Playwright 已执行：**270/274 通过，4 项失败**，与 0.2 验证记录中的四项一致：

1. 文件关联测试仍断言 Python/JSON 使用 `notepad.png`，当前代码使用内联 SVG 类型图标。
2. 记事本选择器的 Python 图标断言仍期待 `notepad.png`。
3. 原生文件选择器的 Python/JSON 图标断言仍期待 `notepad.png`。
4. 弹球原始字节追溯测试缺少外部原始 `sysGame/Pinball (三维弹球)/Pinball/PINBALL.DAT`；已提取运行资源的其他弹球测试通过。

这些失败未通过跳过或放宽断言隐藏。本次窗口和无线调试相关用例在该全量运行中全部通过，最终改动另执行定向回归。

## 当前 APK

最终验证于 2026-12-09 完成。应用 ID、版本与 Debug 输出 metadata 一致：`com.winoid` / `0.3` / versionCode `33`。

- 可安装的 [Debug APK](../app/build/outputs/apk/debug/app-debug.apk)：**65,430,945 字节**；`apksigner verify --verbose --print-certs` 通过，APK Signature Scheme v2 验证成功，包内已核验包含最新连接验证状态与菜单禁用处理。
  - SHA-256：`24cb02b1a30c35039d68d1fb95e9aba3cbb2f4dab9dd57397e76083dd7460db0`
  - Android Debug 签名证书 SHA-256：`8f56c0cde13b671a96d799f209fd0349965bed9269257c3df02de5526c26b378`
- [Release 未签名构建](../app/build/outputs/apk/release/app-release-unsigned.apk)：**56,224,744 字节**，仅用于构建验证，不作为直接安装包交付。
  - SHA-256：`a27f842920bf1b4036d01979a4b44db8f0ba2d8338a120bc4a1ef1f13f048274`

未核实设备上旧版签名是否相同；覆盖安装需要同签名。若系统提示签名不兼容，不应为安装而直接卸载旧版，应先备份数据并确认签名。

## 设备验收边界

本轮重新检查了手机通道：Shizuku 未运行，`app.install`、界面节点与输入自动化不可用，`sys.shell` / `sys.shell.full` 被禁用；构建环境也没有可用 ADB/emulator 入口。因此没有安装运行 0.3、同签名升级或真实 OEM 行为验收。

自动测试涵盖浏览器模拟桥、纯 JVM 输入队列/端点策略、ADB 包协议和真实 loopback TLS 1.3 双向证书验证；TLS 使用 JVM JSSE，不代表设备上的 Android Conscrypt/adbd。缩小浏览器视口用于验证键盘可用空间变化后的几何，不能模拟系统输入法窗口本身。

仍需实机确认：每应用 VirtualDisplay 创建、任务位置、首帧、第三方应用兼容性；三键/手势导航与各输入法的最后一排及输入区是否完整；连续点击/拖动/多指/旋转时的触控；mDNS 端口变化、配对保留和覆盖升级。尚无触控延时或旋转耗时测量值，不能宣称在真实设备上已解决全部裁切或达到某个毫秒指标。

顶部大块留白尚未实机证实消除；任务局部 inset 是兼容尝试，不能保证所有应用有效。自动横屏覆盖启动 Activity 声明的方向，不覆盖运行时方向请求或启动页跳转，后者仍可手动旋转。

没有周期性心跳；bootstrap 前的只读存活探测会识别远端空闲关闭，设置窗口的连接状态在下一次 I/O 前仍可能显示旧状态。API <34 无法公开取消系统中未完成的 NSD 解析，迟到回调会被忽略，整轮发现仍有时限。发现失败保留配对身份，允许手动输入新连接端口。


## 2026-12-09 中间修复记录（已由下节构建结果更新）

- 增加无线检查/重连、本机服务准备/启动、应用启动的分阶段状态；窗口服务已就绪时不再先显示无线恢复文案。无线调试设置窗口每 5 秒刷新只读连接状态，关闭窗口时停止轮询。
- 重连错误按最后一个候选端点的结果分类，避免旧端点的一次 `pairing_required` 覆盖当前端口的超时/拒绝错误。已配对身份仍由 app-private PKCS12 保存，重连路径只读取原身份，不创建替代密钥。
- 无线调试与应用窗口 Playwright 回归 **19/19 通过**；`npm run check` 通过，项目资源与脚本校验通过；`git diff --check` 和两个改动脚本的 `node --check` 通过。
- 新增启动绝对超时和重连错误分类的 JVM 测试，但本轮无法运行 JVM 单测、Lint 或完成 APK 构建。此构建容器是 ARM64，Android SDK 中 AGP 所需的 AAPT2 是 x86_64 且无法启动；系统 ARM AAPT2 2.19 又无法解析该 Android 36 `android.jar` 的资源表。使用前一条构建失败信息定位为工具链限制，尚未验证 Kotlin 编译。
- **该中间阶段没有生成新 APK。** 当时 Debug APK 的 SHA-256 为 `62ff33c502f7822fdf378e49321f423e04540dad6e2958acc5c644500ae228a6`，时间戳为 2026-12-09 03:38 UTC；它不包含本节记录的后续改动，不能作为本轮修复版交付。
- 无连接到目标手机或可用 ADB/emulator；顶部留白、无线配对持久化、直接触控/滚动和横屏启动仍需目标设备验收。代码路径没有修改手机全局分辨率、密度或显示大小设置。

## 2026-12-09 最终 Debug 构建验证

- 新 Debug APK：**65,430,945 字节**，应用标识 `com.winoid`、versionCode `33`、versionName `0.3`。APK Signature Scheme v2 验证通过；Debug 证书 SHA-256：`8f56c0cde13b671a96d799f209fd0349965bed9269257c3df02de5526c26b378`。
  - SHA-256：`24cb02b1a30c35039d68d1fb95e9aba3cbb2f4dab9dd57397e76083dd7460db0`
- 本轮针对连接状态显示的回归：无线调试/应用窗口 Playwright **20/20 通过**，包含“已连接时显示验证而非误称恢复连接”及“验证期间禁用重试”；`:app:testDebugUnitTest :app:lintDebug :app:assembleDebug` **BUILD SUCCESSFUL**，JVM **224/224 通过**，Lint **0 errors、223 warnings、30 hints**；`npm run check`、`git diff --check` 通过。APK 内资源已核验包含区分验证/重连的文案和验证期 busy 状态。
- 修复依据：已有连接路径只执行只读存活验证时，桥层阶段原为 `checking_connection`，但 Native 控制器把它折叠成 `reconnecting`，初始状态也可能先显示恢复连接；现由共享状态映射区分初始连接验证、真实失效重连与后续服务/启动阶段。菜单同样将连接验证视为忙碌，防止在核验中重复重试。相关 UI 与 JVM 状态映射有回归覆盖。
- 仍没有连接目标手机或可用 ADB/emulator；未安装运行该包。此改动修正的是连接状态语义，不代表已在目标手机验证配对身份跨次保存、无线端口变化重连、顶部大块留白/菜单搜索位置或触摸滑动体验。顶部 DOM slot 对齐测试只检查宿主布局，不检查 Surface 内应用像素；这些仍需目标设备实测。代码没有改手机全局分辨率、密度、方向或兼容设置。
