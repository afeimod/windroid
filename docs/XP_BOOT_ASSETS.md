# XP 开机旗帜资产与验证记录

本次开机画面使用公开存档中的 XP SP2 启动画面位图。旗帜、Windows XP 字样、进度条边框及底部版权字样均来自该位图；生成器不再用四边形或字体重画这些内容。视频的时间安排、蓝色进度块、启动音效编排和结尾淡出是本项目合成，不是原版 Windows 开机录像。

## 固定来源

- 上游仓库：[MarkusMaal/WindowsBootscreenSimulatorPlus](https://github.com/MarkusMaal/WindowsBootscreenSimulatorPlus)。
- 固定提交：`77000c977afd603356f85e13adde2c2bd326d6e9`。
- 上游资源：[Windows-XP-SP2-Boot.png](https://raw.githubusercontent.com/MarkusMaal/WindowsBootscreenSimulatorPlus/77000c977afd603356f85e13adde2c2bd326d6e9/Resources/Windows-XP-SP2-Boot.png)。
- 实际下载渠道：[同一提交的 jsDelivr 镜像](https://cdn.jsdelivr.net/gh/MarkusMaal/WindowsBootscreenSimulatorPlus@77000c977afd603356f85e13adde2c2bd326d6e9/Resources/Windows-XP-SP2-Boot.png)。
- 上游 Git blob：`fdd3ff2471f909e93f15a9b4524a9c23be0e4c03`；Git tree API 中记录的原文件大小为 4,762 bytes。
- 原始尺寸：640×480；本地原样留存于 [windows-xp-sp2-boot.png](../app/src/main/assets/boot/originals/windows-xp-sp2-boot.png)。
- 原始 SHA-256：`e1cf6cf8cd13af593bd2e292bb40d1ca0a6656e8cbbaaf2699417e32bbe2af9c`。

下载后的 PNG 未改写。生成前同时校验 SHA-256 及 Git blob SHA-1，避免同名图片被替换。这个证据能确认本地文件和固定公开存档 Git 对象一致；上游将其标识为 XP SP2 boot artwork。本次没有从 Microsoft 签名的 XP 内核独立提取资源，因此不把存档比对描述为第一方来源认证。

启动音效继续使用已有的 [startup.wav](../app/src/main/assets/www/assets/sounds/startup.wav)，未修改输入文件。它的固定来源为 [windows-ui-assets 中的 XP Startup.wav](https://raw.githubusercontent.com/bartekl1/windows-ui-assets/21970f48b8f66b4d44742cb30388c1454512d681/Sounds/Windows%20XP/Windows%20XP%20Startup.wav)，SHA-256 为 `8f859ebb90247036ced11db854848abe1434dc3ffdfa5795f7c5f06db9a423d5`。

## 处理方式

[生成器](../tools/generate-startup-video.py)将完整原图按 nearest-neighbor 精确放大 2 倍，得到 1280×960；这会保留原图的像素和抖色，不用平滑算法改变旗帜形状。只在原进度条内部的 `236×18` 区域（输出坐标 `x=518, y=708`）叠加移动的三个蓝色块。片尾从 5.25 秒起淡出 0.25 秒。音效延迟 0.5 秒并在片尾淡出。

生成结果为 5.5 秒、24 fps、132 帧、H.264 Constrained Baseline、yuv420p、AAC 44.1 kHz；MP4 使用 faststart。海报从视频 0.4 秒处解码，确保原生播放器准备期间已经显示相同旗帜。

| 结果 | 大小 | SHA-256 |
| --- | ---: | --- |
| [开机视频](../app/src/main/assets/boot/xp-startup-remake.mp4) | 183,784 bytes | `99896e047d42fd7614f195e7c21aa7bfa16319b56633547dc2e72b4548055c41` |
| [开机海报](../app/src/main/assets/boot/xp-startup-remake-poster.png) | 55,831 bytes | `4835d80128f9dd2fad88f8fb815d76a6df7504fcc948877ce025e3883eb744b7` |

完整输入输出摘要由生成器写入 [provenance JSON](../app/src/main/assets/boot/xp-startup-remake.provenance.json)。不同 ffmpeg/libx264 版本重新编码时输出哈希可能不同；保留原始 PNG 的两种哈希校验不受此影响。

## 复现与检查

仅需 Python 3、ffmpeg（含 libx264/AAC）和 ffprobe；无需 Pillow、网络、Android 设备或字体文件。

```sh
python3 tools/generate-startup-video.py
python3 tools/verify-startup-video.py
```

[验证脚本](../tools/verify-startup-video.py)本次执行退出码为 0，完成以下检查：

- 原始位图 SHA-256/Git blob 与固定值一致；输入、视频和海报的大小及摘要与 provenance 一致。
- ffprobe 确认上述视频/音频参数，全部 132 帧及音频流通过 `ffmpeg -xerror` 整段解码。
- 按 MP4 顶层 atom 解析确认 `moov` 在 `mdat` 之前。
- 海报解码后的 RGB 像素与视频 0.4 秒帧完全相同。
- 在 0、0.4、1.5、3、5 秒，将旗帜及字样区域与原图 2× nearest 放大结果比较。平均绝对 RGB 误差分别为 0.4506、0.4507、0.4507、0.4507、0.4507（每通道满值 255），符合有损视频编码和色度采样的微小差异。
- 0.4、1、1.5 秒的进度区域像素互不相同，确认有动画；末帧亮度下降确认结尾淡出。
- 已目视查看原始 PNG 与新海报，波浪旗帜和原 XP 字样清晰可识别。

[原生 StartupVideoController](../app/src/main/java/com/winoid/desktop/StartupVideoController.kt)继续引用相同视频与海报路径，默认 1280×960、等比居中、8 秒超时；本次不需要修改控制器。上述验证针对离线媒体，不代表已完成 Android MediaPlayer 真机播放、APK 打包、点击跳过、完成回调或生命周期验证；Android 构建和设备验收由主任务统一执行。

## 权利范围

Windows 图像、标识与启动声音仍属于 Microsoft 及各自权利人。上游仓库的 MIT 许可不等同于 Microsoft 图像或声音的再分发授权；固定来源和哈希也不是授权证明。本次工作仅替换项目本地开机资产并记录来源，没有发布产物或改变既有授权条件。

## 本次文件范围

- 修改：[生成器](../tools/generate-startup-video.py)、[视频](../app/src/main/assets/boot/xp-startup-remake.mp4)、[海报](../app/src/main/assets/boot/xp-startup-remake-poster.png)、[provenance](../app/src/main/assets/boot/xp-startup-remake.provenance.json)。
- 新增：[原始位图](../app/src/main/assets/boot/originals/windows-xp-sp2-boot.png)、[验证脚本](../tools/verify-startup-video.py)及本说明。
