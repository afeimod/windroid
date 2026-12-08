# MX Player Pro 2.12.6 功能参考盘点

> **用途**：为 winoid 独立视频播放器做功能参考。本文只记录从 `MX 播放器专业版_2.12.6.apk` 的 Manifest、资源表、菜单 XML、偏好 XML 和字符串中可以确认的功能线索；不移植 MX 实现，不复制 dex/native 库，也不把资源名称当成已经验证过的运行时行为。
>
> **基线日期：2026-12-07。** 下文第 2 节的“与当前 winoid 对照”与第 3 节原对照表保留为早期单视频版本快照，并非现状或可复现版本标签。2026-12-08 的平台 MediaPlayer 现状在第 3.1 节；中途尝试的 LibVLC 集成已按用户要求移除。所有“建议”“应实现的测试路径”是参考设计，不是已完成或已通过验证的承诺。现状及边界见[视频播放器说明](<VIDEO_PLAYER.md>)。
>
> **静态审计范围**：`aapt dump badging/xmltree/resources --values`；按要求尝试 `apktool d --no-src --no-assets`，但本机 apktool 2.7.0 的框架文件 `/root/.local/share/apktool/framework/1.apk` 是空 ZIP，完整资源解码在框架加载阶段失败。随后用 `aapt` 完成了 Manifest、资源表、菜单和 XML 树读取。没有运行 APK，没有反编译实现代码，没有提取或读取 dex、so、native codec。
>
> **证据标记**：
> - **资源确认**：APK 中存在对应 XML 节点、偏好键、菜单项、数组值或字符串键。
> - **功能线索**：资源命名足以提出产品功能方向，但没有实现代码或运行验证，不能承诺行为细节。
> - **当前缺口**：对照 winoid 当前源码可见接口，尚未由当前 `NativeVideoController`/`media-app` 暴露。

## 1. APK 身份和边界

| 项目 | 证据 | 结论 |
|---|---|---|
| 包名/版本 | `AndroidManifest.xml`；`aapt dump badging`：`com.mxtech.videoplayer.pro`、`versionName=2.12.6` | 本文只针对该 APK |
| 主入口 | Manifest `ActivityMediaList`；`android.intent.action.VIEW` | 有本地媒体库/文件入口线索 |
| 本地与网络权限 | Manifest：读写存储、`INTERNET`、网络状态、Wi-Fi、前台服务、唤醒锁等 | 说明产品覆盖后台/网络/媒体库场景；不能单凭权限确定每个功能已启用 |
| 播放器设置入口 | `res/xml/preferences.xml`、`res/xml/pro_preference_header.xml` | 明确分为列表、播放器、解码器、音频、字幕、通用、开发设置 |

Manifest 还声明了 `FOREGROUND_SERVICE_MEDIA_PLAYBACK`、`WAKE_LOCK`、网络、蓝牙、投屏/MediaBrowser 查询和多个设备权限。这些属于产品范围线索，不纳入核心播放功能的必做对齐；账号、广告、在线内容、设备发现、MX Share 等单独列为非必要能力。

## 2. 主要功能清单

### 2.1 播放控制和播放状态（核心）

**资源确认**

- `res/xml/frag_player.xml`：
  - `resume_last`，`entryValues=@array/resume_last_values`；数组值为 `resume`、`startover`、`ask`。
  - `resume_only_first`：只对第一次播放恢复的选项线索。
  - `default_playback_speed`：`PercentDialogPreference`，默认 `100`，最小 `25`、最大 `400`。
  - `seek_previews`、依赖它的 `seek_previews_net.2`：拖动进度时预览，网络媒体预览策略线索。
  - `fast_seek`：快速定位选项。
  - `audio_focus`、`media_buttons`、`honour_headset_hook_multi_press`、`prevnext_to_rewff`、`toggle_on_media_play_button`、`smart_prev`：系统音频焦点、媒体按键和耳机按键行为线索。
  - `remember_selections`、`back_to_list`：记住播放选择、结束后返回列表。
- `res/menu/screen.xml`：播放菜单含 `speed`、`loop`、`mute`、`shuffle`、`repeat_ab`、`sleep_timer`、`screenshot` 等条目线索。
- 资源数组 `res/values` 中的 `speed` 值为 `0.25`、`0.5`、`1.0`、`2.0`、`3.0`；`fast_speed` 还列出 `1.5X`、`2.5X`、`3.0X`、`4.0X`。
- `res/values` 的 `list_shortcuts_eng` 明确列出 `playback_speed`、`loop`、`shuffle`、`sleep_timer`、`repeat_ab`、`screenshot`。

**与当前 winoid 对照**

- `app/src/main/java/com/winoid/desktop/NativeVideoController.kt`：当前桥接动作是 `attach/open/pick/play/pause/seek/detach`，状态有 `positionMs`、`durationMs`、`playing` 和视频尺寸；没有看到播放列表、续播持久化、循环/AB、睡眠定时、截图、系统媒体按键等接口。
- `app/src/main/assets/www/media-app.js`：当前窗口提供“打开视频”“系统文件”“播放/暂停”和一个进度滑块；键盘 `Space` 切换播放；没有看到 MX 菜单中列出的其他播放选项。

**建议优先实现**

1. 统一的播放状态模型：当前项、列表索引、位置、结束行为、续播询问。
2. 速度、循环/单曲/列表、A-B、睡眠定时、静音和随机播放的可测试控制面板。
3. 截图、夜间模式、返回列表、系统媒体按键和音频焦点行为。
4. 将播放选项与窗口可见性、后台音频和锁屏状态分开测试。

### 2.2 解码和兼容性（核心，但实现可独立设计）

**资源确认**（`res/xml/frag_decoder.xml`）

- 硬件解码类别：`omxdecoder_local`、`omxdecoder_net`，以及 `try_hw_if_omx_fails`、`try_omx_if_hw_fails` 两个回退选项。
- 软件解码类别：`swdecoder_local`、`swdecoder_net`、`default_swaudio`、`swaudio_local`、`swaudio_net`。
- 编解码选择：`omx_video_codecs.3`、`omx_audio_codecs`。
- 其他解码调节：`calibrate_hw_play_position`、`correct_hw_aspect_ratio`、`hw_audio_track_selectable`、`core_limit`、`color_format`、`use_speedup_tricks`。
- 反交错：`default_deinterlacer`；资源数组明确出现 `Yadif`、`W3fdif`。
- 自定义 codec：`custom_codec`、`download_custom_codec`。这是可选扩展/下载线索，不应作为基础播放器的必需依赖。
- 资源数组 `omx_video_codecs` 列出 H.263、H.264、H.264 10bits、H.265、H.265 10bits、MPEG-1/2/4、MJPEG、VP8/VP9、WMV3、VC-1；`omx_audio_codecs` 列出 AAC、ALAC、AMR、FLAC、G.711、GSM、MP1/2/3、Opus、PCM、QCELP、Vorbis、AC3、EAC3、DTS。

**边界**

这些数组证明 MX 提供编解码配置入口，不证明当前设备均可解码。winoid 仅使用 Android 平台结果，保留不支持/无法解码的错误；不打包软件 codec 或实现 MX 的回退链。

### 2.3 字幕（核心）

**资源确认**（`res/xml/frag_subtitle.xml`）

- 文件与文本：`subtitle_folder`、`subtitle_charset`、`subtitle_language`。
- 同步与硬解显示：`subtitle_default_sync`、`subtitle_show_hw`、`subtitle_hw_accel`、`calibrate_hw_play_position`。
- 外观调节：`tuner_subtitle_text`、`tuner_subtitle_layout`、`typeface_dir`、`italic_tag`、`force_ltr`。
- 字幕资源字符串还包括 `subtitle_download_success`、`subtitle_downloading`、`subtitle_search_confirm`、`online_subtitles`，这些只证明存在在线字幕 UI/文案线索；在线搜索不列为核心对齐。

**建议**

- 本地字幕选择、字符集、语言偏好、字体目录、字体大小/布局、字幕延迟、硬件字幕兼容性作为核心路径。
- 单独测试字幕缺失、字符集错误、长文本、RTL/LTR、外挂字幕删除策略。
- 在线字幕下载/搜索作为可选网络模块，不能阻塞本地播放。

### 2.4 音频（核心）

**资源确认**（`res/xml/frag_audio.xml`）

- 输出与音量：`audio_device`、`volume_boost`、`sync_system_volume`、`headset_show_system_volume_ui`。
- 播放中断：`pause_on_headset_disconnected`、`audio_focus`。
- 淡入：`audio_fade_in_on_start`、`audio_fade_in_on_seek`。
- 轨道和同步：`audio_language`、`audio_delay`、`bluetooth_audio_delay`。
- 输出模式和效果：`prefer_audio_passthrough_mode`、`audio_effects_enabled`。

**建议**

重点验证音轨切换、音频延迟、蓝牙延迟、系统音量联动、音频焦点丢失/恢复、耳机断开和后台播放。`volume_boost`/passthrough/effects 应显示设备能力和失败状态，不能假设所有设备支持。

### 2.5 手势、显示和播放界面（核心/增强）

**资源确认**

- `res/xml/frag_player.xml`：`TunerStyle`、`TunerScreen`、`TunerControl`、`TunerNavigation`；`double_tap_back_key`、`quick_zoom`、`video_zoom_delay`、`video_zoom_limited`、`screen_lock_mode`、`button_backlight_off`、`loading_circle_animation`、`soft_main_keys`。
- `res/menu/screen.xml`：`screen_rotation`、`screen_ratio`、`screen_size`、截图和菜单定制线索；`res/values/list_shortcuts_eng` 还有 `night_mode`。
- 字符串键 `gesture_tutorial_brightness`、`gesture_tutorial_volume`、`gesture_tutorial_forward`、`gesture_tutorial_rewind`、`gesture_tutorial_play_pause`、`gesture_tutorial_speed`、`gesture_tutorial_zoom`、`gesture_seek_speed` 表明手势教程覆盖亮度、音量、快进/快退、播放暂停、倍速和缩放。
- `sticky_video` 的模式值为 `stop`、`background`、`pip`，默认值为 `pip`；`sticky_audio` 表明视频退出/切换后的后台音频线索。

**建议**

在桌面窗口里把手势映射成可配置动作，同时提供鼠标/键盘等价操作：点击播放暂停、水平拖动定位、垂直区域调节、双击缩放或播放暂停、锁定控件、旋转/比例/裁剪、画面截图和夜间模式。手势锁要有明确解锁入口，避免遮挡窗口管理操作。

### 2.6 媒体库、文件和播放列表（核心）

**资源确认**（`res/xml/frag_list.xml` 及同结构的 `frag_list_online.xml`）

- 列表显示：`list.theme`、`mark_last_played_media_for_each_folders`、`scroll_down_to_last_media`、`selection_mode`、`list.floating_action_button`。
- 媒体范围：`MediaDirectorySelector`、`FileExtensionSelector`，允许选择媒体目录和文件扩展名。
- 扫描规则：`respect_nomedia`、`show_hidden`、`list.refresh_methods`；资源数组明确有 `button`、`swipe` 两种刷新方式。
- 字符串键：`file_manager_sort`、`file_manager_sort_size`、`file_manager_sort_time`、`file_manager_sort_title`、`folder_tab_media`、`history_tab_video`、`history_click_open`、`history_file_not_found`。
- `res/menu/list.xml`、`list_action_mode.xml`、`list_search_mode.xml`、`menu_playlist_detail.xml` 存在列表搜索、选择、播放列表详情菜单资源；资源表中的 `list_edit_menu_eng` 列出 `decoder`、`playlist`、`audio`、`subtitle`、`pip`、`zoom`。

**建议优先实现**

1. 目录选择和扫描索引，扩展名过滤，隐藏文件和 `.nomedia` 策略。
2. 文件名/时间/大小排序、搜索、多选、批量加入播放列表。
3. 当前项标记、历史、丢失文件提示、继续播放和文件变更后的恢复。
4. 列表刷新按钮/下拉手势，避免扫描阻塞播放窗口。

### 2.7 网络、投屏和在线内容（非核心，可选）

**资源/Manifest 证据**

- `frag_general.xml`：`play_video_links`、`http_user_agent.2`。
- 资源路径：`frag_list_online.xml`、`frag_player_online.xml`、`video_search.xml`、`menu_torrent_download_start_page.xml`、`menu_remote_list_menu.xml`。
- Manifest：`INTERNET`、网络状态/Wi-Fi/蓝牙权限；`android.media.browse.MediaBrowserService`、Media2 session/library 查询；`res/menu/expanded_controller.xml` 与 `screen.xml` 有 MediaRouter/LocalPlayUI action provider。
- 字符串键包括 `network_stream`、`online_subtitles`、`cast_*`、`notonline_cannot_play_msg`、`remote_list_menu` 相关资源。

这些证据足以确认产品包含网络流、在线列表、投屏/远程控制和在线字幕方向，但不确认协议、服务端、账号流程或可用性。winoid 当前阶段不需要对齐这些服务；如果以后实现，应作为隔离的 URI/网络适配层，并提供离线失败路径。

### 2.8 隐私、缓存和设置维护（实用增强）

**资源确认**（`res/xml/frag_general.xml`）

- `clear_history`、`clear_thumbnail`、`cache_thumbnail`、`clear_font_cache`。
- `reset_settings`、`export`、`import_from_file`。
- `allow_edits`、`delete_subtitle_files_together`。
- 字符串键 `privacy_policy`、`privacy_terms`、`privacy_*` 存在隐私文案和选择流程。

**建议**

优先提供清除播放历史、缩略图和字体缓存、重置设置、导入/导出设置、删除字幕联动确认。隐私政策/同意页、广告个性化、账号和推荐不属于本地播放器核心；只保留最小化、可解释的本地数据管理。

## 3. 实现前 NativeVideoController / media-app 基线对照

| 方向 | 当前源码可见能力 | MX 资源确认 | 建议 |
|---|---|---|---|
| 打开来源 | `NativeVideoController.kt` 支持存储解析、系统文件选择、受限 virtual base64 | 本地目录/扩展名/历史/播放列表入口 | 先补媒体库索引与 URI 生命周期，保留系统选择器兜底 |
| 播放 | `play/pause/seek`，500ms 状态心跳，完成/错误状态 | 续播、速度、循环、AB、睡眠、随机、截图等 | 扩展统一播放会话和控制模型 |
| 解码 | 早期使用 Android `MediaPlayer`，无用户选择的硬/软解码或 codec 列表 | HW/OMX/SW、回退、codec/反交错、颜色格式 | 当前仍由 Android 平台解码，强制模式和自定义 codec 不纳入实现 |
| 音频 | 设置 `USAGE_MEDIA`，申请/释放 audio focus | 音轨、音频延迟、蓝牙延迟、passthrough、音量增强、耳机行为 | 音频控制归播放器会话，分离系统音量与媒体音量 |
| 字幕 | 当前控制器和 `media-app.js` 没有字幕接口 | 字幕目录、字符集、语言、字体/布局、同步、硬件字幕 | 先做本地外挂字幕和同步；在线字幕另行隔离 |
| 画面/交互 | TextureView 按视频尺寸等比变换；桌面指针 click 切换播放；Space 切换 | 比例/尺寸/旋转、缩放、手势、锁定、夜间模式、PIP/后台 | 增加可配置交互层和画面变换状态 |
| 媒体库 | `media-app.js` 当前是单视频窗口和进度条 | 目录、扩展名、排序、隐藏/nomedia、刷新、历史、播放列表 | 媒体库是独立模块，不把扫描塞入解码控制器 |
| 隐私维护 | 当前对照文件未见历史/缓存维护接口 | 清历史、缩略图/字体缓存、设置导入导出/重置 | 在通用设置中提供可见、可确认的本地清理 |

## 3.1 当前源码静态对照（2026-12-08，Android 平台解码）

本次独立实现使用 Android `MediaPlayer`、TextureView 和原生控制层。LibVLC/AAR 依赖与旧许可展示已移除，不打包 MX 或其他第三方 decoder；功能接入不等于真机验证。

| 方向 | 最新已接入范围 | 仍未实现或未保证 |
|---|---|---|
| 播放 | 播放/暂停/停止/定位、0.25–4 倍速、续播、A-B、睡眠、静音、循环/随机 | 续播询问、缩略 seek 预览、截图、系统媒体按键 |
| 解码 | Android MediaPlayer 自动选择平台解码器；失败显示错误 | 强制硬/软解选择、自定义 codec/反交错、所有文件/DRM 可播保证 |
| 音频 | 0–100% 音量、平台音轨选择、焦点丢失暂停、可选后台音频 | 音频延迟/增益、蓝牙延迟、passthrough/音效、前台服务/保活 |
| 字幕 | 平台 timed-text、最多 8 个外部 SRT/VTT 独立轨、有界纯文本解析、字号/颜色/编码、外部字幕 ±600 秒延迟 | ASS/SSA/IDX/SUB 明确拒绝；内嵌字幕延迟、复杂样式/布局、在线字幕 |
| 画面/交互 | 比例、亮度、单击显示原生半透明全屏菜单、双击/滑动、键盘、锁定 | 旋转/缩放/滤镜、系统 PIP/投屏、Android 系统栏沉浸保证 |
| 列表 | 最多 200 项多选替换、上下项、文件名过滤、当前项标记 | 目录扫描、持久媒体库/历史、完整排序/批量管理 |
| 维护 | 持久支持的选项、旧偏好迁移、恢复默认 | 设置导入导出、完整缓存/历史管理 |

字幕样式即时应用原生 TextView，编码改变异步重新解析外部字幕，不重建视频。后台音频仅在应用进程存活时可能继续。详尽限制见[视频播放器说明](<VIDEO_PLAYER.md>)；下节测试设计包含未来参考能力，不表示当前全部实现。


## 4. MX 仅参考边界

1. 只参考上文有 APK 资源证据的用户功能方向和设置键；不复制类名、包名、资源文件、菜单实现或内部协议。
2. 不移植 MX 的 dex、so、FFmpeg/codec 包、在线服务、账号、广告 SDK、投屏/远程服务实现。
3. 资源中出现 `custom_codec`、`cast_*`、`online_*`、`torrent`、`MX Share`、隐私同意和广告文案，只说明产品包含这些方向；它们不进入当前核心播放器验收。
4. Manifest 权限不等于功能承诺。网络、蓝牙、相机、定位、系统悬浮窗等权限只作为范围线索，不能推导 winoid 必须申请同样权限。
5. 资源声明没有证明每个编解码格式、硬件解码路径或设备行为都可用；实现必须报告能力探测和失败原因。

## 5. 应实现的测试路径

以下是 winoid 后续实现的测试路径设计；本次只做静态盘点，未运行 APK，也未修改播放器源码。

### A. 本地文件和媒体库

1. 选择目录 → 扫描 MP4/MKV/WebM 与非视频文件 → 验证扩展名过滤。
2. 含隐藏文件、`.nomedia`、损坏文件、移动/删除文件的目录 → 验证扫描策略、错误提示和刷新按钮/手势。
3. 按名称/时间/大小排序，多选加入播放列表，关闭再打开 → 验证索引和列表持久化。
4. 从列表打开视频 → 播放结束/返回 → 验证历史、最后播放标记和返回列表。

### B. 播放控制

1. 首次播放、播放中退出、重新打开 → 验证“续播/从头/询问”和只对首个文件恢复的策略。
2. 0.25x、0.5x、1x、2x、3x、4x → 验证速度显示、音画同步和边界重置。
3. 快速拖动、精确拖动、seek preview 开关 → 验证位置更新、网络/本地差异和无预览时的降级。
4. 单曲循环、列表循环、随机、A-B、睡眠定时、静音 → 验证状态可见、结束行为和重启后的策略。
5. 截图、夜间模式、比例/旋转/缩放、锁定/解锁 → 验证输出文件、画面变换和窗口输入不冲突。

### C. 解码和容错

1. 设备支持/不支持硬解的样本，硬解失败后软件回退 → 验证能力探测、回退顺序和错误文案。
2. H.264/H.265/VP9、含多音轨/字幕、损坏或超大文件 → 验证打开超时、不可解码、音轨/字幕选择。
3. 反交错样本和不同画面比例 → 验证 Yadif/W3fdif 类功能对应的结果或明确不支持。
4. 存储权限撤回、文件提供方断开、后台切换 → 验证会话取消、资源释放和可恢复状态。

### D. 字幕和音频

1. SRT/ASS/不同字符集/RTL 字幕 → 验证目录、字符集、语言、字体、布局和延迟。
2. 多音轨、音轨切换、音频延迟、蓝牙输出 → 验证切换不中断画面且状态正确。
3. 音频焦点丢失、耳机拔出、系统音量变化 → 验证暂停/恢复、音量联动和后台播放策略。
4. 不支持 passthrough/音效/音量增强的设备 → 验证能力提示，不静默失败。

### E. 设置和隐私

1. 修改设置 → 导出 → 清空/重置 → 导入 → 验证键值、默认值和版本兼容处理。
2. 清除历史、缩略图、字体缓存 → 验证播放列表和媒体文件本身不被误删。
3. 开启“删除字幕文件联动”并删除视频 → 验证二次确认、取消和文件范围。

## 6. 证据索引

- APK：`/root/windroid/MX 播放器专业版_2.12.6.apk`
- Manifest：APK 内 `AndroidManifest.xml`；重点入口 `ActivityMediaList`、`VIEW` intent、媒体/网络/前台播放权限。
- 设置入口：APK 内 `res/xml/preferences.xml`、`res/xml/pro_preference_header.xml`。
- 播放器：APK 内 `res/xml/frag_player.xml`、`res/xml/frag_player_online.xml`。
- 解码：APK 内 `res/xml/frag_decoder.xml`；资源数组 `array/decoder_choice*`、`array/omx_video_codecs`、`array/omx_audio_codecs`、`array/deinterlacer_names`。
- 音频：APK 内 `res/xml/frag_audio.xml`。
- 字幕：APK 内 `res/xml/frag_subtitle.xml`。
- 媒体库：APK 内 `res/xml/frag_list*.xml`、`res/menu/list*.xml`、`res/menu/menu_playlist_detail.xml`。
- 播放菜单：APK 内 `res/menu/screen.xml`、`res/menu/screen_new.xml`；快捷项数组 `array/list_shortcuts_eng`。
- 通用/隐私：APK 内 `res/xml/frag_general.xml`；字符串键 `clear_history`、`clear_thumbnail`、`clear_font_cache`、`reset_settings`、`export`、`import_from_file`、`privacy_*`。
- 当前对照：`app/src/main/java/com/winoid/desktop/NativeVideoController.kt`、`app/src/main/assets/www/media-app.js`。
