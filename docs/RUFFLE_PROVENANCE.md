# Ruffle provenance and XP Flash integration

The packaged Ruffle runtime is the unmodified official `@ruffle-rs/ruffle@0.4.1` self-hosted release. The five JavaScript/WebAssembly runtime files exactly match the official npm package, including both WebAssembly feature variants. They are installed directly under `app/src/main/assets/ruffle/`, as expected by the existing `https://linbox.local/ruffle/` WebView resource handler.

## Verified release

- Package metadata: <https://registry.npmjs.org/@ruffle-rs/ruffle/0.4.1>
- Downloaded package: <https://registry.npmjs.org/@ruffle-rs/ruffle/-/ruffle-0.4.1.tgz>
- Version/channel: `0.4.1`, stable.
- Embedded build date: `2026-07-19T15:08:43.722Z`.
- Package `gitHead` and embedded commit: `a1ac4ce8647352ad03044031cad0454a636427b8`.
- Official release: <https://github.com/ruffle-rs/ruffle/releases/tag/v0.4.1>
- Corresponding reproducible source: <https://github.com/ruffle-rs/ruffle/releases/download/v0.4.1/ruffle-0.4.1-reproducible-source.zip>
- npm tarball SHA-256: `6733708c25110f77a86f849b761721e958b5f0e4101a3ccf52cb2bb3d625465a`.
- npm tarball SHA-1 matches registry `dist.shasum`: `c6ed16cf6f0670686151cb4d2a02e083d88cfd92`.
- Downloaded tarball SHA-512 matches registry SRI: `sha512-XkMR0GAu6cMb3dp4xRwVG08q6UDf3aD7dp7ur3YkH+8m9J2XY2iazDRAh6kBS6MKrXE8tPYI+6GR+8iygZcyFg==`.
- Registry provenance metadata is available at <https://registry.npmjs.org/-/npm/v1/attestations/@ruffle-rs%2fruffle@0.4.1>. Hash equality was verified locally; a separate Sigstore certificate/transparency-log verification was not performed.

| Runtime file | Bytes | SHA-256 |
| --- | ---: | --- |
| `ruffle.js` | 461418 | `8593f2d1f7cc39f2000c02813bed664bfb0594dee15c3e8e18ca9f0c201081f2` |
| `core.ruffle.0875e44536e955474b0c.js` | 104433 | `28fa24cd43c3d91899f92a5beedde63c58753b63850ed4b16484c14791625f7a` |
| `core.ruffle.831c4f4a93befb9e84af.js` | 110362 | `16214a9d1cc55219ee196fcd2bab9d303a6985567cbfe8ffc891eebacfd4cd29` |
| `1ef41ff58c9763bed027.wasm` | 14201591 | `cd0a675924f4f40a8e1e7e16f8e7fe2105d13edfb2fd650dc42aaeac1e92143a` |
| `63468f5322aed2e768a8.wasm` | 14146177 | `381c459563278d830db728beb8e8f1bdeedb390d50b3c6b16bd6e4af6c2ed016` |

All five files were also compared byte-for-byte against the previously staged runtime. No runtime patching, minification, or WebAssembly rebuilding was performed. Development source maps are not required to execute the player and are not packaged.

## Licenses and notices shipped with the runtime

Ruffle is offered under **MIT OR Apache-2.0**, at the recipient's option. The official npm package's original license files and package metadata are included unchanged:

| Packaged file under `assets/ruffle/` | SHA-256 |
| --- | --- |
| `LICENSE_MIT` | `4de9338a7879c68e911742a7d691f0797ff1ef8d8a6fb978b0c711e258fe959c` |
| `LICENSE_APACHE` | `62c7a1e35f56406896d7aa7ca52d0cc0d272ac022b5d2796e7d6905db8a3636a` |
| `package.json` | `097043e1bfb0a094c77411912690245eee966ae1cb672128307f299ad743d90d` |
| `THIRD_PARTY_ACKNOWLEDGEMENTS.md` | `e39a2fa3dfd7238f0924f568fabb659ee1a9d95ea6460dbae4bc9b67017a1c71` |

The MIT file retains `Copyright (c) 2018 Ruffle LLC <ruffle@ruffle.rs> and Ruffle contributors` and the full permission/warranty text. The official npm package contains no separate `NOTICE` file. Apache 2.0 redistribution requires its license copy, preservation of applicable attribution notices, and prominent notices if upstream files are modified. The five runtime files are unchanged here.

`THIRD_PARTY_ACKNOWLEDGEMENTS.md` is the complete upstream aggregate license/attribution document at the exact release commit, obtained from <https://api.github.com/repos/ruffle-rs/ruffle/contents/LICENSE.md?ref=a1ac4ce8647352ad03044031cad0454a636427b8>; human-readable source: <https://github.com/ruffle-rs/ruffle/blob/a1ac4ce8647352ad03044031cad0454a636427b8/LICENSE.md>. Its Git blob SHA-1 is `7551326c617614cc77b6fd4908fad0f8427710b3`, independently checked against the downloaded content. It preserves upstream copyright entries and full MIT, Apache, BSD, ISC, Zlib, MPL and other license texts rather than replacing them with a short project attribution. The corresponding upstream source URL above accompanies these notices. This is upstream's published acknowledgement inventory; no claim is made that a fresh dependency-by-dependency inventory was generated for this integration.

## Chinese fallback font

The Flash bootstrap uses the official, static **Noto Sans CJK SC Regular** OpenType font, rather than the original project's SimHei reference.

- Upstream repository: <https://github.com/notofonts/noto-cjk>
- Pinned commit: `f8d157532fbfaeda587e826d4cd5b21a49186f7c`.
- Font source: <https://github.com/notofonts/noto-cjk/blob/f8d157532fbfaeda587e826d4cd5b21a49186f7c/Sans/OTF/SimplifiedChinese/NotoSansCJKsc-Regular.otf>.
- Git blob: `dc15562470b4f842321894787a0d066879ccff8b`.
- Exact-byte download API: <https://api.github.com/repos/notofonts/noto-cjk/git/blobs/dc15562470b4f842321894787a0d066879ccff8b>.
- License: **SIL Open Font License 1.1**; original license source: <https://github.com/notofonts/noto-cjk/blob/f8d157532fbfaeda587e826d4cd5b21a49186f7c/Sans/LICENSE>.
- License Git blob: `d952d62c065f3f35fb83a173496e90b21525aef3`.

The font is redistributed unchanged under its original filename, without subsetting or conversion. Its original embedded copyright/family/version/license metadata are preserved and copied into `NotoSansCJK-NOTICE.txt`; the complete OFL is shipped as `NotoSansCJK-OFL.txt`. OFL allows bundling and embedding with software, requires preservation of the copyright/license notices, and prohibits selling the font by itself. This integration does not modify or rename the font. No SimHei or Microsoft YaHei font is included.

The exact font is 16,437,364 bytes, version `2.004;hotconv 1.0.118;makeotfexe 2.5.65603`, family `Noto Sans CJK SC`. Font SHA-256: `2c76254f6fc379fddfce0a7e84fb5385bb135d3e399294f6eeb6680d0365b74b`. The preserved copyright is `© 2014-2021 Adobe (http://www.adobe.com/).`. The OFL text SHA-256 is `6a73f9541c2de74158c0e7cf6b0a58ef774f5a780bf191f2d7ec9cc53efe2bf2`.

The raw GitHub host reset the TLS connection and the large GitHub JSON blob transfer stalled in this environment. The completed transfer used the same fixed-commit mirror URL, <https://cdn.jsdelivr.net/gh/notofonts/noto-cjk@f8d157532fbfaeda587e826d4cd5b21a49186f7c/Sans/OTF/SimplifiedChinese/NotoSansCJKsc-Regular.otf>. Before writing the packaged font, its Git blob SHA-1 was recomputed as `SHA1("blob " + decimal_byte_length + NUL + original_bytes)` and checked against the official API's `dc15562470b4f842321894787a0d066879ccff8b`; the complete font SHA-256 above was then recorded. This is a download mirror only; no font network request is required at runtime.

## Bootstrap integration

`app/src/main/assets/flash-bootstrap.js` is derived from the reference application's staged bootstrap, with a short integration comment and these configuration changes:

- `fontSources` now requests `https://linbox.local/ruffle/NotoSansCJKsc-Regular.otf`.
- Generic sans/serif/typewriter and existing Japanese/Chinese fallback mappings now use the font's `Noto Sans CJK SC` family.
- The public engine path remains `https://linbox.local/ruffle/`; runtime assets stay directly in `assets/ruffle/`, without a `bundle/` nesting level.

The existing Android handler serves JavaScript as `text/javascript`, WebAssembly as `application/wasm`, and OpenType as `font/otf`, with the required CORS response headers. Both feature variants are retained so Ruffle can select one supported by the current WebView. No external CDN is needed at runtime.

## Validation and practical limits

The isolated Playwright smoke passed with Chromium headless and an explicit `en-US` browser locale. Its temporary script (`/tmp/windroid-ruffle-smoke.mjs`) routes the virtual asset origin to the exact packaged files and creates a 122-byte local SWF containing a device-font text field, so no third-party game or movie is required. The completed result is `/tmp/windroid-ruffle-smoke-result.json`.

Verified observations:

- Ruffle logged `Ruffle WASM module has been initialized` and `Version: 0.4.1 | WebAssembly extensions: ON | Used renderer: wgpu-webgl`.
- Bootstrap, entry script, selected core script, actual 14,146,177-byte WASM module, 16,437,364-byte Noto OTF, and generated SWF all loaded with HTTP 200 from the simulated local asset routes; no asset 404s occurred.
- After asynchronous movie metadata became available, the player reported SWF version 9, dimensions 400 × 200, frame rate 24, one frame, `readyState = 2`, and `isPlaying = true`.
- The loaded configuration selected the packaged Noto OTF and the `Noto Sans CJK SC` fallback family, with `deviceFontRenderer = embedded`.
- No browser page errors occurred. The font was successfully fetched during player initialization and no font parse errors were logged.

The metadata/playback assertions passed; the screenshot was not used to establish successful Chinese glyph painting. Device-specific CJK rendering, arbitrary Flash API/game compatibility, and Android WebView/GPU behavior remain runtime validation items. This test demonstrates that the actual packaged JavaScript/WebAssembly/font assets initialize and parse/play a local movie; it is not a substitute for Android device testing. The initial headless environment's default locale caused an Intl locale error, which was resolved in the temporary test harness by explicitly selecting a valid locale; no runtime bundle modification was needed.
