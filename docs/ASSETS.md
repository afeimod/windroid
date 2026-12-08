# XP 视觉资源来源与使用边界

初次收集日期：2026-12-04。本说明记录 `app/src/main/assets/www/assets/` 的资源来源及后续补充。

## 使用边界

**Windows 图标、Bliss 壁纸、Windows 标志、头像、光标和声音的版权仍归微软及原权利人。公开仓库可下载、仓库有 MIT/GPL/Apache 文件，都不等于这些第三方资源已经开源或获准任意再分发。** 本次下载不附带微软单独授权。商业发布或对外再分发前，使用者应自行取得适当权利；本说明不构成授权。

没有生成式替代图像或复制用户参考截图作壁纸。XP 图标来自公开资源原文件，必要时只解码 ICO、保留像素补透明画布、裁边或作明确列出的字节别名；原项目应用图标的来源与精确字节复制记录见下文。不能将本清单中少数通用别名或 16px 原像素的 32px 画布宣称为所有位置均与 XP 逐像素相同。

## 核心结果

- `assets/icons/`：36 个 XP 来源 PNG，包含要求的 31 个规范文件名，以及 `windows.png`、`windows-flag.png`、`all-programs.png`、`restart.png`、`favorites.png`（2026-12-05 新增原生 32px 收藏星标）；另有逐字节复制的 AnWind Music 与 LinBrowser 原项目启动图标，见下文溯源记录。
- `assets/wallpapers/bliss.jpg`：4510×3627 JPEG，2,458,180 字节；保留下载原字节。其画幅比 XP 系统原图可见范围更大，**不是 800×600 系统壁纸的逐字节同一裁切**。高分辨率并不独立证明扫描来源或再分发许可。
- `assets/wallpapers/bliss-original.bmp`：800×600、1,440,054 字节，公开系统资源档案的 XP 原始裁切，供精确外观比对；没有通过放大低清图冒充高清原图。
- `assets/cursors/`：12 个 CUR（含 `arrow.cur` = `normal.cur` 的兼容别名），原热点及遮罩保留；另有原生 32×32 `arrow.png`（取自黑色像素版本）和本地手绘的 `xp-white-arrow.png`，虚拟鼠标／默认硬件指针使用后者。
- `assets/logo/`：`windows-logo.png` 39×22、`start-button.png` 106×34；`start-button-sprite.png` 99×99，三段各 99×33 的正常／悬浮／按下背景，不含文字或旗帜。
- `assets/sounds/startup.wav`：原版启动音，用于开机视频的音轨，原文件保留；采样／声道／时长见 JSON 清单。
- `../boot/`：开机画面采用固定版本归档的 XP SP2 640×480 位图，保留 Windows 旗帜与字标，使用最近邻放大后添加进度动画和淡出。原图、输出哈希及复现命令见 [XP 开机资源记录](XP_BOOT_ASSETS.md)；该目录使用独立溯源清单，不纳入仅覆盖 `www/assets/` 的 JSON 清单。
- `assets/vendor/xp-controls.css`：仅 `.xp-button`、具名窗口控制按钮背景和 WebKit 滚动条，无全局 `body`／裸 `button`／`@font-face`；40 条规则、25 个内嵌 SVG 均已逐项 XML 解析校验。不要在主界面直接全局引入 `xp.css` 而未评估其全局规则。
- `assets/sources.json`：每个最终资源的精确源 URL、已知实际请求 URL、固定 revision／版本、字节数、SHA-256、尺寸和处理方式。原生候选／ICO 缓存保存在 `assets/originals/`；不作为主界面替代截图。

## 图标逐项记录

`cmd`／`keyboard`／`volume`／`all-programs` 保留源 16px 像素，居中放在透明 32px 画布，未插值放大；扫雷原图 30px 补至 32px；鼠标源图实际 19×22，居中补至 32px。`settings=control`、`display=computer`、`txt=file` 为明确通用别名。`user` 为原仓库棋子头像裁边，未找到可验证的橡皮鸭头像。旗帜从 RetroBar 的真实 25×20 PNG 裁透明边得到 20×19，居中 24×24，无缩放。

| 输出（相对 assets） | 尺寸 | 处理／别名 | 精确原资源 URL |
|---|---:|---|---|
| `icons/all-programs.png` | 32×32 | Native 16x16 ICO frame centered on transparent 32x32 canvas; no resampling | [原资源](https://raw.githubusercontent.com/ShizukuIchi/winXP/856bb554b3667f62078010b4cee10cc2645761e1/src/assets/windowsIcons/all-programs.ico) |
| `icons/calculator.png` | 32×32 | Unchanged source bytes | [原资源](https://raw.githubusercontent.com/ShizukuIchi/winXP/856bb554b3667f62078010b4cee10cc2645761e1/src/assets/windowsIcons/74%2832x32%29.png) |
| `icons/cmd.png` | 32×32 | Original 16x16 pixels centered on a transparent 32x32 canvas; no scaling or interpolation | [原资源](https://raw.githubusercontent.com/ShizukuIchi/winXP/856bb554b3667f62078010b4cee10cc2645761e1/src/assets/windowsIcons/56%2816x16%29.png) |
| `icons/computer.png` | 48×48 | Native 48x48 32-bpp ICO frame decoded to RGBA PNG with original AND/alpha mask; no resampling | [原资源](https://raw.githubusercontent.com/bartekl1/windows-ui-assets/21970f48b8f66b4d44742cb30388c1454512d681/Icons/Windows%20XP/ico/shell32.dll/ICON16_1.ico) |
| `icons/control.png` | 32×32 | Unchanged source bytes | [原资源](https://raw.githubusercontent.com/ShizukuIchi/winXP/856bb554b3667f62078010b4cee10cc2645761e1/src/assets/windowsIcons/300%2832x32%29.png) |
| `icons/display.png` | 48×48 | Exact byte-copy alias of computer.png | [原资源](https://raw.githubusercontent.com/bartekl1/windows-ui-assets/21970f48b8f66b4d44742cb30388c1454512d681/Icons/Windows%20XP/ico/shell32.dll/ICON16_1.ico) |
| `icons/documents.png` | 48×48 | Native 48x48 32-bpp ICO frame decoded to RGBA PNG with original AND/alpha mask; no resampling | [原资源](https://raw.githubusercontent.com/bartekl1/windows-ui-assets/21970f48b8f66b4d44742cb30388c1454512d681/Icons/Windows%20XP/ico/shell32.dll/ICON235_1.ico) |
| `icons/error.png` | 48×48 | Unchanged source bytes | [原资源](https://raw.githubusercontent.com/B00merang-Artwork/Windows-XP/24e95ad2b12c55dd11883ee7066525527d944039/48x48/status/dialog-error.png) |
| `icons/file.png` | 48×48 | Native 48x48 8-bpp ICO frame decoded to RGBA PNG with original AND/alpha mask; no resampling | [原资源](https://raw.githubusercontent.com/bartekl1/windows-ui-assets/21970f48b8f66b4d44742cb30388c1454512d681/Icons/Windows%20XP/ico/shell32.dll/ICON1_1.ico) |
| `icons/favorites.png` | 32×32 | Unchanged source bytes; 收藏星标，不作头像或普通文件夹别名 | [原资源](https://raw.githubusercontent.com/ShizukuIchi/winXP/856bb554b3667f62078010b4cee10cc2645761e1/src/assets/windowsIcons/744%2832x32%29.png) |
| `icons/folder.png` | 48×48 | Unchanged source bytes | [原资源](https://raw.githubusercontent.com/ShizukuIchi/winXP/856bb554b3667f62078010b4cee10cc2645761e1/src/assets/windowsIcons/318%2848x48%29.png) |
| `icons/help.png` | 32×32 | Unchanged source bytes | [原资源](https://raw.githubusercontent.com/ShizukuIchi/winXP/856bb554b3667f62078010b4cee10cc2645761e1/src/assets/windowsIcons/747%2832x32%29.png) |
| `icons/ie.png` | 32×32 | Unchanged source bytes | [原资源](https://raw.githubusercontent.com/ShizukuIchi/winXP/856bb554b3667f62078010b4cee10cc2645761e1/src/assets/windowsIcons/ie.png) |
| `icons/info.png` | 48×48 | Unchanged source bytes | [原资源](https://raw.githubusercontent.com/B00merang-Artwork/Windows-XP/24e95ad2b12c55dd11883ee7066525527d944039/48x48/status/dialog-information.png) |
| `icons/keyboard.png` | 32×32 | Original 16x16 pixels centered on a transparent 32x32 canvas; no scaling or interpolation | [原资源](https://raw.githubusercontent.com/ShizukuIchi/winXP/856bb554b3667f62078010b4cee10cc2645761e1/src/assets/windowsIcons/58%2816x16%29.png) |
| `icons/logoff.png` | 32×32 | Unchanged source bytes | [原资源](https://raw.githubusercontent.com/ShizukuIchi/winXP/856bb554b3667f62078010b4cee10cc2645761e1/src/assets/windowsIcons/546%2832x32%29.png) |
| `icons/media.png` | 32×32 | Unchanged source bytes | [原资源](https://raw.githubusercontent.com/ShizukuIchi/winXP/856bb554b3667f62078010b4cee10cc2645761e1/src/assets/windowsIcons/846%2832x32%29.png) |
| `icons/minesweeper.png` | 32×32 | Original 30x30 pixels padded by 1 transparent pixel to a 32x32 canvas; no scaling | [原资源](https://raw.githubusercontent.com/ShizukuIchi/winXP/856bb554b3667f62078010b4cee10cc2645761e1/src/assets/minesweeper/mine-icon.png) |
| `icons/mouse.png` | 32×32 | Source PNG is actually 19x22; original pixels centered on transparent 32x32 canvas; no scaling | [原资源](https://raw.githubusercontent.com/B00merang-Artwork/Windows-XP/24e95ad2b12c55dd11883ee7066525527d944039/22x22/devices/gnome-mouse.png) |
| `icons/music.png` | 32×32 | Unchanged source bytes | [原资源](https://raw.githubusercontent.com/ShizukuIchi/winXP/856bb554b3667f62078010b4cee10cc2645761e1/src/assets/windowsIcons/550%2832x32%29.png) |
| `icons/network.png` | 32×32 | Unchanged source bytes | [原资源](https://raw.githubusercontent.com/ShizukuIchi/winXP/856bb554b3667f62078010b4cee10cc2645761e1/src/assets/windowsIcons/309%2832x32%29.png) |
| `icons/notepad.png` | 32×32 | Unchanged source bytes | [原资源](https://raw.githubusercontent.com/ShizukuIchi/winXP/856bb554b3667f62078010b4cee10cc2645761e1/src/assets/windowsIcons/327%2832x32%29.png) |
| `icons/paint.png` | 32×32 | Unchanged source bytes | [原资源](https://raw.githubusercontent.com/ShizukuIchi/winXP/856bb554b3667f62078010b4cee10cc2645761e1/src/assets/windowsIcons/680%2832x32%29.png) |
| `icons/pictures.png` | 32×32 | Unchanged source bytes | [原资源](https://raw.githubusercontent.com/ShizukuIchi/winXP/856bb554b3667f62078010b4cee10cc2645761e1/src/assets/windowsIcons/307%2832x32%29.png) |
| `icons/recycle.png` | 48×48 | Native 48x48 32-bpp ICO frame decoded to RGBA PNG with original AND/alpha mask; no resampling | [原资源](https://raw.githubusercontent.com/bartekl1/windows-ui-assets/21970f48b8f66b4d44742cb30388c1454512d681/Icons/Windows%20XP/ico/shell32.dll/ICON32_1.ico) |
| `icons/restart.png` | 48×48 | Native 48x48 8-bpp ICO frame decoded with original AND transparency mask; no resampling | [原资源](https://raw.githubusercontent.com/ShizukuIchi/winXP/856bb554b3667f62078010b4cee10cc2645761e1/src/assets/windowsIcons/restart.ico) |
| `icons/run.png` | 32×32 | Unchanged source bytes | [原资源](https://raw.githubusercontent.com/ShizukuIchi/winXP/856bb554b3667f62078010b4cee10cc2645761e1/src/assets/windowsIcons/743%2832x32%29.png) |
| `icons/search.png` | 32×32 | Unchanged source bytes | [原资源](https://raw.githubusercontent.com/ShizukuIchi/winXP/856bb554b3667f62078010b4cee10cc2645761e1/src/assets/windowsIcons/299%2832x32%29.png) |
| `icons/settings.png` | 32×32 | Exact byte-copy alias of control.png | [原资源](https://raw.githubusercontent.com/ShizukuIchi/winXP/856bb554b3667f62078010b4cee10cc2645761e1/src/assets/windowsIcons/300%2832x32%29.png) |
| `icons/shutdown.png` | 32×32 | Unchanged source bytes | [原资源](https://raw.githubusercontent.com/ShizukuIchi/winXP/856bb554b3667f62078010b4cee10cc2645761e1/src/assets/windowsIcons/310%2832x32%29.png) |
| `icons/txt.png` | 48×48 | Exact byte-copy alias of file.png | [原资源](https://raw.githubusercontent.com/bartekl1/windows-ui-assets/21970f48b8f66b4d44742cb30388c1454512d681/Icons/Windows%20XP/ico/shell32.dll/ICON1_1.ico) |
| `icons/user.png` | 48×48 | Original 53x53 chess avatar cropped at (2,2) to 48x48; no scaling. Not the rubber duck avatar. | [原资源](https://raw.githubusercontent.com/ShizukuIchi/winXP/856bb554b3667f62078010b4cee10cc2645761e1/src/assets/windowsIcons/user.png) |
| `icons/volume.png` | 32×32 | Original 16x16 pixels centered on a transparent 32x32 canvas; no scaling or interpolation | [原资源](https://raw.githubusercontent.com/ShizukuIchi/winXP/856bb554b3667f62078010b4cee10cc2645761e1/src/assets/windowsIcons/120%2816x16%29.png) |
| `icons/warning.png` | 48×48 | Unchanged source bytes | [原资源](https://raw.githubusercontent.com/B00merang-Artwork/Windows-XP/24e95ad2b12c55dd11883ee7066525527d944039/48x48/status/important.png) |
| `icons/windows-flag.png` | 24×24 | Original 25x20 RGBA flag cropped to alpha bounds (0,1,20,19) and centered on transparent 24x24; original pixels unchanged | [原资源](https://raw.githubusercontent.com/dremin/RetroBar/master/RetroBar/Resources/startxpblue.png) |
| `icons/windows.png` | 39×22 | Unchanged source bytes | [原资源](https://raw.githubusercontent.com/ShizukuIchi/winXP/856bb554b3667f62078010b4cee10cc2645761e1/src/assets/windowsIcons/windows.png) |

## 原项目应用图标

- **LinBrowser**：[桌面图标](../app/src/main/assets/www/assets/icons/linbrowser.png)直接复制用户提供的 `/root/AnwindWeb-main/app/src/main/res/mipmap-xxxhdpi/ic_launcher.png`，192×192 PNG、54,930 字节，SHA-256 `ad66d0452a77150c0c66e65d3317c5ebf7a09432fc6f50ee95ff375ee790a076`。未缩放、裁剪、重编码或重组 Android 自适应图层；[相邻溯源记录](../app/src/main/assets/www/assets/icons/linbrowser.provenance.txt)与机器清单记录相同源路径和校验值。原项目的应用名由 `app/src/main/res/values/strings.xml` 声明为 LinBrowser；该本地快照未发现独立根 LICENSE／COPYING 文件，不据此推断图标许可。
- **AnWind Music**：沿用先前直接复制的 `assets/icons/anwindmusic.png` 及其相邻 `anwindmusic.provenance.txt`，本次字节保持不变。
- 桌面内部 `ie` 图标标识统一映射到 `linbrowser.png`，所以桌面、开始菜单、快速启动、任务栏和浏览器窗口均使用原 LinBrowser 图标。旧 `icons/ie.png` 及其来源条目仍作为历史资源保留，不作为当前浏览器标识。兼容性说明中的 Internet Explorer／IE、Trident、ActiveX 仍指原来的历史技术。

## 许可证及第三方版权区分

- **ShizukuIchi/winXP**：仓库根 LICENSE 为 MIT，Copyright (c) 2019 Shizuku Yang；本地完整副本 `assets/licenses/ShizukuIchi-winXP-LICENSE.txt`。原许可证 URL：https://raw.githubusercontent.com/ShizukuIchi/winXP/856bb554b3667f62078010b4cee10cc2645761e1/LICENSE 。该仓库许可证不自动覆盖其中微软图标、Logo、头像。
- **bartekl1/windows-ui-assets**：项目 README 明确声明，MIT 仅用于仓库结构、Markdown；Windows 图像、图标、光标、声音仍适用微软原许可，仓库定位为归档、教育和个人使用，并提醒商业使用可能违反 EULA。本地原文 `assets/licenses/windows-ui-assets-README.md`。原文 URL：https://raw.githubusercontent.com/bartekl1/windows-ui-assets/21970f48b8f66b4d44742cb30388c1454512d681/README.md 。未发现独立根 LICENSE 文件；没有据此臆造图像 MIT 授权。
- **B00merang-Artwork/Windows-XP**：仓库 LICENSE 为 GNU GPL version 2 文本，完整副本 `assets/licenses/B00merang-Windows-XP-LICENSE.txt`。原文 URL：https://raw.githubusercontent.com/B00merang-Artwork/Windows-XP/24e95ad2b12c55dd11883ee7066525527d944039/LICENSE 。仅使用其现有 PNG 作为状态／鼠标图标；其 GPL 文件也不能替微软第三方艺术品作授权保证。
- **botoxparty/XP.css v0.2.6**：MIT，Copyright 2020 Adam Hammad, Jordan Scales。完整文本 `assets/licenses/XP.css-LICENSE.txt`；仓库原文 https://raw.githubusercontent.com/botoxparty/XP.css/376f42eb274361939eaad3b0943204c053ad26c4/LICENSE 。npm 包下载 https://registry.npmjs.org/xp.css/-/xp.css-0.2.6.tgz ，已核验 npm shasum `ec78a023897a0da594e0d0100a931e7310a4f5cd`。`vendor/xp.css` 保留包原文；`vendor/xp-controls.css` 是有归属注记的限定选择器派生版。此为开源 CSS 的重现素材，不是宣称该 CSS 内图形均为微软原始位图。
- **XP.css 配套字体**：`MS Sans Serif` 和 `MS Sans Serif Bold` 的原始 FontStruction 通知为 lou 的 CC BY-SA 3.0，分别保存在 `assets/licenses/XP.css-ms-sans-serif-license.txt` 与 `assets/licenses/XP.css-ms-sans-serif-bold-license.txt`，不按 XP.css MIT 泛化授权。Perfect DOS VGA 字体随 npm 包保存，其独立许可未在所核查仓库文件中确认；不要据此认定其为 MIT。限定控件 CSS 不加载任何字体文件。
- **dremin/RetroBar**：项目 Apache 2.0 许可文本保存为 `assets/licenses/RetroBar-APACHE-2.0.txt`（从已核查镜像的 `dist/third-party/retrobar-license.txt` 精确复制）。旗帜／开始按钮取自项目 Resources；微软图形权利仍单独保留。源 URL 使用 `master`，本地 SHA-256 已固定在清单，后续下载不能只凭该可变分支名认为字节相同。
- **wieslawsoltes/WinXp 高清 Bliss 镜像**：只下载图片与其来源说明，未从仓库代码许可证推断壁纸授权。原始说明完整保存在 `assets/licenses/Bliss-mirror-ASSET_NOTES.md`。说明将 4510×3627 图像关联到第三方 `https://archive.org/download/bliss-600dpi/bliss-600dpi.png`，并明确扫描来源未独立认证。本任务从固定 commit 下载 JPEG，而未对原始扫描或作者权利作额外保证。

## 下载与校验说明

仓库内容一律仅作为数据读取。GitHub API 用于核查仓库树、文件 SHA 和原文件；raw 下载超时时使用同一固定 revision 的 GitHub blob API 或 jsDelivr GitHub 镜像。镜像不产生新的版权授权。

曾检索 `holylance98/WinXpIcons`，其 `images.sh` 明确把 PNG 放大到 480×480。最终图标没有采用这些被放大文件；未把它们冒称为原生 32／48px。原生 ICO 帧优先保留最高可用色深，并使用原 AND／alpha 遮罩转换为 RGBA PNG。没有使用未经验证的 DLL 或可执行文件。

`assets/sources.json` 是可复查的逐项机器清单；使用其 SHA-256 可核对本地字节。保留原文件／许可证副本是溯源措施，不代表微软等权利人已同意分发。
