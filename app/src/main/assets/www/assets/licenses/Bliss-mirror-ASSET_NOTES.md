# Windows XP visual assets and provenance

## Preferred assets

- `bliss-original.bmp`: exact 800x600 XP asset from public system-assets archive; 1,440,054 bytes. URL: https://raw.githubusercontent.com/bartekl1/windows-ui-assets/main/Wallpapers/Windows%20XP/Desktop/Bliss.bmp
- `bliss-highres-candidate.png`: 4510x3627 PNG, 15,482,605 bytes, visually verified as Bliss with more of the photograph visible. URL: https://archive.org/download/bliss-600dpi/bliss-600dpi.png . Third-party archive: the claimed original scan provenance is not independently established. Prefer original BMP for exact XP crop/colors, highres candidate for modern large displays.
- `xp-{name}-{size}.png`: original XP shell32 pixel icons extracted from ICO resources without rescaling, in 16/32/48 sizes. Multi-size originals also preserved as `xp-{name}.ico`.
- Icon names/resource IDs: folder=4, folder-open=5, hard-drive=8, network-drive=9, cd-drive=12, my-computer=16, control-panel=20, recycle-bin-empty=32, recycle-bin-full=33, my-documents=235.
- Original icon URL pattern: https://raw.githubusercontent.com/bartekl1/windows-ui-assets/main/Icons/Windows%20XP/ico/shell32.dll/ICON16_1.ico (replace 16 with resource ID).
- App fallback PNGs: `internet-explorer.png`, `notepad.png`, `paint.png`, `calculator.png`, `media-player.png`, `my-network-places.png`. These are 480x480 redraws from https://github.com/holylance98/WinXpIcons . Prefer original `xp-` assets for shell/desktop where available. This repo's LICENSE.md contains an MIT notice credited to Bootstrap Authors; this does not establish licensing of Microsoft icon designs.
- `start-logo.png`: 25x20 Windows flag. `start-button-sprite.png`: 99x99 image comprising three stacked 99x33 green button background states (normal/hover/pressed), without text/flag. URLs: https://raw.githubusercontent.com/dremin/RetroBar/master/RetroBar/Resources/startxpblue.png and https://raw.githubusercontent.com/dremin/RetroBar/master/RetroBar/Resources/startxpbluebutton.png . RetroBar's Apache 2.0 license is preserved as `retrobar-license.txt`; third-party Microsoft artwork is distinct from the code license.

## Fonts

`wine-tahoma.ttf` and `wine-tahomabd.ttf` are Wine's independent Tahoma replacement, distributed by ReactOS. They are directly usable in CSS @font-face as TrueType fonts. No WOFF2 was created because the local encoder dependency is absent.

URLs: https://raw.githubusercontent.com/reactos/reactos/master/media/fonts/tahoma.ttf and https://raw.githubusercontent.com/reactos/reactos/master/media/fonts/tahomabd.ttf

Embedded metadata credits Larry Snyder (2004), based on Bitstream Vera Sans, and specifies LGPL 2.1 or later. Exact notices are in `wine-font-metadata.json`, full LGPL text in `wine-lgpl-2.1.txt`. Current Wine upstream SFD source references are saved as `wine-tahoma-source.sfd` and `wine-tahoma-bold-source.sfd`; these are reference versions, not verified as the exact build input for ReactOS's TTFs. Upstream: https://github.com/wine-mirror/wine/tree/master/fonts . These fonts are independent replacements, not Microsoft's Tahoma binaries.

## Primary appearance references

Microsoft's copyright-2001 Windows XP Visual Guidelines, mirrored by Retrospace:

- Fonts: https://www.retrospace.net/download/WebApplications/WindowsXPDesignGuidelines/fonts.htm
- Controls: https://www.retrospace.net/download/WebApplications/WindowsXPDesignGuidelines/controls.htm
- Start menu/colors: https://www.retrospace.net/download/WebApplications/WindowsXPDesignGuidelines/whatsnew.htm

Reference screenshots saved locally:

- `reference-cto_Taskbar.jpg` (500x30): https://www.retrospace.net/download/WebApplications/WindowsXPDesignGuidelines/Content/Media/content_media/cto_Taskbar.jpg
- `reference-whn_startmenu.jpg` (402x522, includes taskbar and margins): https://www.retrospace.net/download/WebApplications/WindowsXPDesignGuidelines/Content/Media/content_media/whn_startmenu.jpg
- `reference-cs_blue_shot.jpg` (380x243): https://www.retrospace.net/download/WebApplications/WindowsXPDesignGuidelines/Content/Media/content_media/cs_blue_shot.jpg
- `reference-fnt_TrebuchetMS.jpg` (198x286): https://www.retrospace.net/download/WebApplications/WindowsXPDesignGuidelines/Content/Media/content_media/fnt_TrebuchetMS.jpg

## Fidelity values

From Microsoft guide: Tahoma default system UI at 8/9/11pt; Trebuchet MS Bold 10pt window titles. At 96dpi, 8pt=10.667px and 10pt=13.333px. Use about 11px for compact UI and 13px bold title text. Standard command buttons 75x23px; toolbar icons 16x16 and 24x24; navigation/title glyph variants include 21x21px. Menu highlight #316AC5 with white text, edit border #7F9DB9, disabled fill #EBEBE4, disabled text #A1A192. Taskbar is 30px high, directly demonstrated by the guide's source screenshot.

Measured from the Start-menu screenshot: menu approx. 382px wide, top account header approx. 65px, each column approx. 190px, footer approx. 42px. These are screenshot measurements, not universal Windows settings. Menu height varies by content. Left column is white, right pale blue; bright blue account header/footer; user avatar upper left.

MIT practical CSS reference: https://github.com/botoxparty/XP.css . Source saved as `xp-window.scss`; license as `xp-css-license.txt`. The recreation uses 28px rendered titlebar, 21px controls, 7-8px top corner radius and 3px bevel. Titlebar gradient: #0997FF 0%, #0053EE 8%, #0050EE 40%, #0066FF 88%, #0066FF 93%, #005BFF 95%, #003DD7 96%-100%.

RetroBar's recreation gradient (not a Microsoft specification): #3888E9 0%, #4993E6 5%, #2257D5 18%, #2663E0 90%, #1941A5 100%. Source saved as `retrobar-blue.xaml` from https://raw.githubusercontent.com/dremin/RetroBar/master/RetroBar/Themes/Windows%20XP%20Blue.xaml . Microsoft guide describes a green Start button, a lighter blue notification area and plastic-looking taskbar.

## Provenance caveat

The windows-ui-assets repository explicitly says files were extracted from ISO/VM installations, that Microsoft retains ownership/licensing of graphics/audio, and that only repository text/structure is MIT. `archive-readme.md` preserves this. Public availability is not a Microsoft redistribution license; do not label original Windows artwork open source. Wallpaper, screenshots and original icon designs remain Microsoft material.

The application uses the original 800×600 Bliss crop as PNG by default. Original icon frames were extracted at native 16/32/48 sizes using the highest available color depth. The optional large Bliss variant was encoded as JPEG. Development source paths in the manifests have been reduced to basenames.
