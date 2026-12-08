# Windows XP 功能目录与 winoid 实现矩阵

本文以 Windows XP Professional 常见控制面板、附件和系统工具为核对基线。XP 的 Service Pack、OEM 驱动、可选组件、区域和硬件会改变实际目录；蓝牙、红外、邮件、Java、显卡控制台等并非所有安装均存在。这里的“XP 风格”指窗口、属性页、选项卡、经典/分类控制面板及对应交互，不代表完整 XP 操作系统、NT 内核、注册表、驱动、服务或 EXE 运行环境。

## 网络查证来源

以下页面实际访问成功；旧版原始 UI 截图及文档仅用于核对，不复制网站脚本或宣称其全部组件已移植。

1. [HelpWithWindows：XP 控制面板经典与分类视图](https://www.helpwithwindows.com/WindowsXP/start-02.html)，2002-12-05：提供两种真实 XP 控制面板截图、左侧视图切换以及开始菜单控制面板入口说明。
2. [HelpWithWindows：Customizing Windows XP](https://www.helpwithwindows.com/WindowsXP/customizing.html)：逐项列出开始菜单、任务栏、通知区、显示、用户图像、Internet 时间、电源/休眠、系统还原、索引服务等原版设置主题。
3. [HelpWithWindows：Windows XP How To's](https://www.helpwithwindows.com/WindowsXP/howto.html)：目录包含文件和设置转移、环境变量、设备、兼容性、远程桌面、磁盘清理、ASR、磁盘管理、Internet 共享和系统文件检查。
4. [HelpWithWindows：文件和设置转移向导](https://www.helpwithwindows.com/WindowsXP/howto-01.html)：确认原版入口位于“所有程序 → 附件 → 系统工具”，并区分原版向导与本项目只读 JSON 导出。
5. [HelpWithWindows：清理硬盘](https://www.helpwithwindows.com/WindowsXP/howto-16.html)：确认“添加或删除程序”、可选 Windows 组件、临时文件、回收站、Internet 临时文件等原版职责。本文不会把应用内清理等同于真实系统磁盘清理。
6. [HelpWithWindows：XP 远程桌面](https://www.helpwithwindows.com/WindowsXP/howto-14.html)：确认 XP Professional 远程桌面主机和附件/通讯下的客户端，不把普通网页浏览当成 RDP 实现。
7. [Microsoft：Windows Time Service（XP Professional）](https://learn.microsoft.com/en-us/previous-versions/windows/it-pro/windows-xp/bb490845(v=technet.10))：确认 W32Time、NTP、域同步、服务管理和系统注册表属于真正的操作系统能力；此桌面把真实日期/时间交给 Android。
8. [Microsoft：XP Help Display Technologies](https://learn.microsoft.com/en-us/previous-versions/windows/it-pro/windows-xp/bb490849(v=technet.10))：确认“帮助和支持”与组件 HTML Help 的区别。本地帮助不运行原版 CHM/ActiveX。
9. [Microsoft：XP Security Checklist](https://learn.microsoft.com/en-us/previous-versions/windows/it-pro/windows-xp/bb457135(v=technet.10))：确认 XP SP2 防火墙、更新、防病毒与安全管理职责。此实现不会凭网页状态伪报“防火墙已开启”或“受保护”。
10. [Microsoft：Control Panel canonical names](https://learn.microsoft.com/en-us/windows/win32/shell/controlpanel-canonical-names)：仅用于核对常见 applet 名称及模块的连续性。该文明确 canonical names 自 Vista 起支持，**不是 XP 全目录来源，也不能把其 Windows 8.1 列表误算为 XP 功能**。

部分旧链接返回 404，GCF 旧版 XP 教程重定向到现今 Windows Basics，Computer Hope 返回 403；这些均未作为成功核验原版 XP 功能的依据。下列矩阵是明确列出的工程核对范围，不宣称来自微软的完整机器生成目录。

## 接入方式与实现合同

新增 `app/src/main/assets/www/xp-features.js`、`xp-features.css`。JS 必须在 `shell.js`、`apps.js` 后加载；CSS 在现有桌面与应用样式之后加载。追加 `wordpad.js`、`wordpad.css` 提供独立富文本应用；写字板脚本在 `desktop-services.js` 后加载，追加 `XP.launch('wordpad')` / `XP.launch('write')` 与所有程序入口。`XP.wordpad.open({fileId})` 打开已有本地文件，`XP.wordpad.sanitizeHTML(source)` 返回只含允许节点的 DocumentFragment，供独立验证使用。现有源码没有 `XP.register`：`apps.js` 提供 `XP.launch`、`XP.runCommand`、`XP.fs`，并置 `XP.appsReady=true`。

模块保存并包装现有 `XP.launch` 和 `XP.applySettings`；未知应用仍交回原入口。对外接口为：

```js
XP.features.open('mouse', { tab: 'options' });
XP.features.catalog;       // 28 个控制面板目录项，字段 id/zh/en/icon/category
XP.features.extraPrograms;// { app, label, icon, group }，可合并到所有程序
XP.features.applySettings(); // 重放新增设置的DOM效果
XP.launch('control');      // 新控制面板
XP.launch('printing');     // printers别名，供开始菜单使用
XP.launch('main.cpl');     // mouse别名；仅本地应用路由，不执行CPL
```

新增属性页共用传统灰米色属性页、真实按钮、fieldset、页签和确定/取消/应用布局。设置先进入草稿，“取消”丢弃草稿，“应用”或“确定”通过 `XP.saveSetting` 持久化，再调用既有 `XP.applySettings` 与新增显示效果。页签具备 tablist/tab 语义、选中状态与左右/Home/End键切换。多开同一属性页聚焦已有窗口，关闭清理日历时钟与网络事件监听。

系统级操作统一调用 `XP.systemAction(action)`（由 `desktop-services.js` 发出 Android `systemAction` 协议）。缺少该方法时退回已存在 `XP.openSystemApp` 白名单；没有可用的定向 action 就明确打开 Android 设置总页。浏览器预览使用原桥接提示“无法调用手机系统”。本模块不伪报设备配置已改变。

系统 action 名称：`settings / wifi / bluetooth / display / sound / dateTime / inputMethod / accessibility / power / applications / defaults / printing / security / updates / deviceInfo / storage / accounts / tts / vpn / camera / dialer / calendar`。主代理的 Android 白名单需要与这些名字对应；无法处理的动作应给出明确不可用提示。

## 控制面板逐项矩阵

“本地”只作用于该桌面；“Android”打开真实系统/应用页面由用户配置；“复用”调用已有应用；“未实现”不会显示假开关或假成功状态。

| XP 项目 | 入口ID | 当前可用行为 | 边界 / 未实现部分 |
|---|---|---|---|
| 控制面板经典/分类视图 | control | 10类目录、28图标、名称搜索、视图持久化、左侧任务栏 | 原版系统外壳命名空间未移植 |
| 显示 | display | Bliss、纯色、存储图片/视频壁纸、图标大小、输入与语言属性页 | 自定义背景复制入应用私有存储；不改Android分辨率/显卡驱动 |
| 鼠标 | mouse | 按钮说明、可双击测试文件夹、白色XP指针预览、直接触摸/触控板和速度设置 | 不伪造实体鼠标驱动、主次键/系统加速设置；硬件转Android |
| 键盘 | keyboard | 字符重复测试、桌面拼写检查开关、Android输入法入口 | 不声称改变物理按键重复率/驱动 |
| 文件夹选项 | folders | 单击/双击激活、任务窗格、已知扩展名显示、紧凑布局、查看器对应列表 | 仅本地Explorer；隐藏系统文件、Windows文件关联/离线文件未移植 |
| 任务栏和开始菜单 | taskbar | 快速启动、时钟显隐、用户名称、音乐/图片快捷入口显隐 | 固定底部；XP分组、自动隐藏、锁定拖动等未实现 |
| 系统 | system | 运行环境/线程/视口/文件数、桌面名、任务管理器、存储统计、Android设备入口 | 不伪造XP序列号、CPU型号、注册表、虚拟内存、驱动或加入域 |
| 用户账户 | users | 本地显示名和账户图像持久化并应用到开始菜单 | 单一应用内配置；不创建OS账户、密码、安全权限或真正快速用户切换 |
| 网络连接 | network | 真实navigator在线/离线提示（标明不保证Internet可达）、Wi-Fi/蓝牙/VPN入口、浏览器 | 不伪造IP、DNS、传输速率、SMB、域或连接修复 |
| 网络安装向导 | network | 用Android网络设置配置实际设备 | XP ICS/局域网向导未实现 |
| 无线网络安装向导（SP2） | network | 用Android Wi-Fi设置 | XP无线配置文件/USB转移未实现 |
| Internet选项 | internet-options | 保存并打开本面板主页地址、浏览器入口、网络设置、默认程序入口 | 不伪造IE区域、Trident、ActiveX、证书或WinINet |
| 日期和时间 | datetime | 可切换年月日历、实时钟、12/24小时桌面显示；Android日期时间入口 | 不改Android时钟、不假报NTP同步成功 |
| 声音和音频设备 | sounds | 本地音视频音量/静音、实际WebAudio测试音、播放器、Android声音入口 | 不更改Android全局音量；远程WebView媒体独立 |
| 辅助功能选项 | accessibility | 本地高对比度、100–150%文本缩放、减少动画；输入/Android辅助入口 | 粘滞键/筛选键/读屏/鼠标键交Android，不假实现 |
| 电源选项 | power | 1/5/10分钟本地屏保及预览，输入退出；Android电池/屏幕设置 | 不执行系统关机/待机/休眠/CPU策略；屏保不是系统锁屏 |
| 添加或删除程序 | programs | 列出并打开内置应用；Android应用管理 | 不运行安装包、不虚构卸载XP组件 |
| 设置程序访问和默认值（SP1+） | defaults | 打开内置浏览器/文本/媒体/图像程序；Android默认应用入口 | 应用内对应固定，不改Android默认应用注册 |
| 区域和语言选项 | regional | 复用既有中文/英文语言属性页及确认重载 | 输入法转Android；XP代码页/非Unicode程序区域未移植 |
| 字体 | fonts | 实际文本字体预览，说明Tahoma/Arial后备字形 | 不保证微软字体存在；不安装系统字体 |
| 管理工具 | administrative | 本地窗口任务管理器、系统信息、存储统计、Android设置 | MMC、事件查看器、服务、组件服务、ODBC、性能、本地安全策略未移植 |
| 打印机和传真 | printers / printing | Android打印设置 | 不虚构Windows队列/驱动/传真 |
| 扫描仪和照相机 | scanners / camera | 同 Activity 内 Camera2 取景、拍摄、前后镜与照片回看，显式授权 | 无TWAIN/WIA扫描仪服务 |
| 添加硬件 | hardware | Android蓝牙配对设置 | 不安装Windows硬件或驱动 |
| 游戏控制器 | gamecontrollers | 全局虚拟手柄显示/隐藏、桌面悬浮球的按键/摇杆/触控板设置、Android蓝牙入口 | 不伪造校准数据或DirectInput |
| 电话和调制解调器选项 | modem / dialer | XP 电话窗显式授权和默认拨号器角色申请，Telecom 实际拨出/接听/挂断/静音等 | 无TAPI、调制解调器驱动、拨号上网；设备/默认账户不支持时明确拒绝 |
| 安全中心（SP2） | security | Android安全/更新、浏览器权限入口，明确不可核验状态 | 无XP杀毒检测/防火墙/更新状态模拟 |
| Windows防火墙（SP2） | firewall | Android安全设置 | 不存在Windows防火墙服务 |
| 自动更新 | updates | Android系统更新入口 | 不下载XP补丁或伪造更新列表 |
| 语音 | speech | Android TTS/语音输入相关设置 | 无SAPI安装/识别引擎 |
| 任务计划 | scheduled | XP日历窗口内授权访问手机日历和事件增删改 | 不伪造关闭WebView后可运行的Windows后台任务 |
| 蓝牙设备（硬件相关） | network/hardware | Android蓝牙设置 | 不创建XP蓝牙栈 |
| 红外/无线链接（硬件相关） | 无独立入口 | 未实现 | 不虚构手机红外收发硬件 |
| 便携媒体设备（硬件/版本相关） | 无独立入口 | 通过既有设备文件/媒体入口操作授权文件 | 不提供MTP设备管理栈 |
| Java、Mail、显卡/声卡/OEM面板 | 无 | 不作为XP标准自带功能计入 | 依赖第三方/OEM，未移植 |

## 附件、通讯、娱乐、辅助工具、系统工具

| 目录 / XP 项目 | 当前实现 | 状态与限制 |
|---|---|---|
| 附件 / 记事本 | 复用notepad | 真正编辑/保存/导出本地UTF-8文件 |
| 附件 / 画图 | 复用paint | 真正绘制/撤销/填充/保存PNG |
| 附件 / 计算器 | 复用calculator | 现有计算器；不冒充calc.exe |
| 附件 / Windows资源管理器 | 复用explorer | 现有虚拟C盘、授权D盘、文件操作与预览；上传/导入/导出/SWF和图标选择使用桌面选择窗 |
| 附件 / 命令提示符 | 复用cmd | 限本地内置命令和虚拟FS，不执行cmd.exe/系统shell |
| 附件 / 写字板 | wordpad / write | 新增真实富文本编辑：粗斜体/下划线、字体字号、段落对齐、列表、查找，虚拟FS保存HTML/纯文本、导出、设备文本导入；不是原版RTF WordPad，不支持RTF/DOC。HTML输入/粘贴/保存均按白名单重建 |
| 附件 / 同步 | 未实现 | 无Sync Manager/离线文件服务 |
| 附件 / 程序兼容性向导 | 未实现 | 没有EXE执行环境，无假兼容模式按钮 |
| 附件 / 地址簿 | XP窗口内授权读取、搜索、创建、修改与删除手机联系人 | 不是WAB/Outlook Express地址簿 |
| 通讯 / 网络连接 | network | Android网络配置入口 |
| 通讯 / 网络安装向导/新建连接向导 | network | 不提供XP向导引擎 |
| 通讯 / 远程桌面连接 | 未实现 | 无RDP协议/主机/客户端；不得把HTTP网页视为远程桌面 |
| 通讯 / HyperTerminal | 未实现 | 无串口终端/调制解调器 |
| 通讯 / Internet连接向导 | internet-options/network | 本地主页和Android网络入口，非原版向导 |
| 娱乐 / Windows Media Player | 复用media + 桌面视频文件关联 | 音视频在桌面窗口内打开，实际解码取决设备 |
| 扩展 / AnWind 音乐 | 同 Activity 嵌入 AnWind Music 1.4.3 | 音乐库、搜索、队列、歌词、收藏歌单、设置、下载和媒体服务源码已接入；在线音源/编解码/后台播放待真机验收 |
| 图片 | 浏览授权共享存储并在桌面显示图片 | 共享存储需显式授权；不调用手机图库应用 |
| 娱乐 / 音量控制 | sounds | 本地媒体实际音量和静音 |
| 娱乐 / 录音机 | recorder | XP窗口内MediaRecorder录制、停止保存、列表和MediaPlayer播放，显式麦克风授权 |
| 娱乐 / CD播放、CD刻录、Movie Maker | 未实现 | 无光驱/刻录/原版视频编辑组件 |
| 辅助工具 / 辅助功能向导 | accessibility | 可用的本地显示设置与Android转交 |
| 辅助工具 / 放大镜 | 本地文本缩放 | 不是系统像素放大镜；Android系统放大交辅助功能 |
| 辅助工具 / 讲述人 | Android辅助功能入口 | 未实现XP Narrator/读屏服务 |
| 辅助工具 / 屏幕键盘 | osk | 显式显示/隐藏手机输入法；输入到桌面或当前浏览器，聚焦不自动弹出；不再渲染自制键盘，不声称osk.exe |
| 辅助工具 / 工具管理器 | accessibility | 不运行Windows Utility Manager服务 |
| 系统工具 / 字符映射表 | charmap | 字符网格、追加字符、真实文本选择复制 |
| 系统工具 / 磁盘清理 | storage / cleanmgr | 实际统计虚拟FS、回收站检查与清理入口；不假报手机剩余空间 |
| 系统工具 / 磁盘碎片整理 | 未实现 | Android存储/虚拟FS不适用NTFS磁盘整理，无假进度条 |
| 系统工具 / 备份 | backup / ntbackup | 可读JSON导出虚拟文件与桌面设置；非BKF、ASR或系统镜像 |
| 系统工具 / 文件和设置转移向导 | backup | 同上快照导出；未实现双向/恢复向导 |
| 系统工具 / 系统信息 | system / msinfo32 | 只显示真实可读浏览器运行信息，不虚构SMBIOS/驱动清单 |
| 系统工具 / 系统还原 | 未实现 | 不修改Android系统、注册表或建立假还原点 |
| 系统工具 / 任务计划 | scheduled | XP日历窗口管理真实手机事件；不是后台Task Scheduler |
| 系统工具 / 安全中心（SP2） | security | 透明安全入口，不伪报保护状态 |
| 系统工具 / 激活Windows | 不适用 | 本应用不是Windows安装，无激活/产品密钥 |
| 系统工具 / Internet Explorer（无加载项） | 复用iexplore | Android WebView/参考浏览器，不提供IE加载项系统 |
| 管理 / 任务管理器 | XP.openTaskManager | 真实本地窗口切换/关闭；不是Android进程管理器 |
| 管理 / 注册表编辑器 | 未实现 | 不提供可写Windows注册表，不建立伪装真实注册表树 |
| 管理 / 计算机管理、磁盘管理、设备管理器 | Android设备/存储设置 | 不提供MMC、NTFS分区或Windows驱动管理 |
| 管理 / 服务、事件查看器、性能日志、ODBC、本地安全策略 | 明确未移植 | 不制造服务状态、事件日志或策略成功消息 |
| 搜索 / 帮助和支持 / 运行 | 复用search/help/run | 本地搜索、文档和内置应用路由；命令别名不是执行EXE/CPL |

## 实际设置及验收边界

新增持久化设置：`userName,userIcon,computerName,taskbarQuickLaunch,taskbarShowClock,startShowMusic,startShowPictures,folderActivation,folderShowTasks,folderHideExtensions,folderCompact,desktopSpellcheck,clockFormat,highContrast,desktopTextScale,reduceMotion,screensaverMinutes,browserHome`。复用既有 `inputMode,pointerSpeed,volume,muted`，不创建一套相冲突的同义设置。

`XP.applySettings()` 先执行原设置再重放本模块效果；MutationObserver给后创建的开始菜单/文件项/音视频应用同样设置。单击打开只对Explorer文件项生效；回收站仍遵守原应用的属性/还原流程。属性页“取消”不写入草稿；直接打开Android页面的按钮立刻发出已标明的跳转。音量测试是用户点击后生成的实际短音，不使用XP版权音频。

不在本模块中构建APK。独立 Playwright 回归已通过：28个控制面板入口全部打开、全部页签切换、经典/分类/搜索、用户名称保存、快速启动显隐、Explorer单击激活、字符映射追加、屏保预览与退出，且零 pageerror。执行脚本为 `/tmp/xp-features-check.mjs`（临时验证产物，未修改项目测试），`node --check app/src/main/assets/www/xp-features.js` 通过。鼠标属性截图 `/tmp/xp-properties.png` 已人工查看，确认米灰属性页、页签、fieldset及确定/取消/应用布局可见。此验证是桌面浏览器测试，系统跳转未当作Android真机验收。

写字板独立回归也已通过：实际富文本格式、查找、HTML/纯文本保存、HTML导出、脏文档关闭取消/丢弃；恶意HTML文件及HTML粘贴中的脚本、事件、图片、iframe、SVG、外部URL和危险样式被移除，保留安全粗体/颜色/字号，且零外部网络请求、零pageerror。临时验证脚本 `/tmp/wordpad-check.mjs`；截图 `/tmp/wordpad-check.png` 已查看。白名单解析通过未连接的 template 再逐节点重建，不直接把输入HTML注入编辑器，限制2MB、5万节点和80层深度，剪贴异常显示明确提示。保存的是安全HTML或纯文本，不是RTF。

真机系统设置、输入法、音频、权限弹窗和后台生命周期需要Android设备验收。即使全部上述入口可用，也不应表述为“已完成XP全部操作系统功能”。
