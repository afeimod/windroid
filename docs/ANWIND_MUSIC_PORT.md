# AnWind Music Port Audit

This document records the AnWind Music 1.4.3 desktop-window port from `/root/AnWindMusic-main` into winoid. The implementation embeds the Compose player in the existing Activity; it does not start a second Activity for the music window. The upstream MIT notice is bundled at [`app/src/main/assets/licenses/anwindmusic-LICENSE.txt`](../app/src/main/assets/licenses/anwindmusic-LICENSE.txt).

## Upstream source files

The upstream files listed below are carried under `com.anwindmusic.music` (with winoid package/resource references adjusted where required); the port also contains the local `MusicDesktopStyle.kt` and `DesktopLyricsSnapshot.kt` adapters:

- `InAppMediaPicker.kt`
- `KuwoMusicApi.kt`
- `LyricEngines.kt`
- `Lyrics3DPage.kt`
- `MediaSaver.kt`
- `MetingMusicApi.kt`
- `MusicComponents.kt`
- `MusicData.kt`
- `MusicEngine.kt`
- `MusicPages.kt`
- `MusicPlayerApp.kt`
- `MusicSettingsPage.kt`
- `PlaybackService.kt`
- `TvCompat.kt`

Port resources are `app/src/main/res/drawable-nodpi/music_default_cover.png` and `app/src/main/res/drawable/music_ic_stat_music.xml`. The XP window front end is `app/src/main/assets/www/music-app.js` and `app/src/main/assets/www/music-app.css`.

## winoid adapters and behavior changes

- `app/src/main/java/com/winoid/desktop/MusicController.kt` hosts the Compose content through `RemoteOverlayHost` in the same Activity, maps the XP viewport and desktop pointer events to native layout and input, and exposes attach/detach/lifecycle handling. Closing the window invalidates the session, disposes its Compose UI, stops and releases `MusicEngineHolder`, hides the keyboard, and cancels any legacy playback notification/service. Minimizing the window preserves playback; reopening creates a fresh engine. Async picker/import/focus results must still belong to the current session before they can affect the player.
- `MainActivity` wires the controller, routes its `music`, `musicLayout`, `musicInput`, and `musicOpen` messages, forwards native focus events, and checks `nativeUiBusy` before music-owned native UI is launched. Reload/render-gone tears down the session. This file was integrated by the lead; it is listed for integration visibility, not as an upstream player source.
- `DesktopMediaBridge.resolveAudio(session, id, callback)` resolves opaque storage descriptors entirely on the native side. JavaScript receives no content URI. The controller requires the current session id for layout, input, storage-open, and detach messages. The shell's `.xp-native-viewport` handling forwards one `xp:desktop-pointer` event per desktop gesture; the controller turns these into native Compose input events.
- Music image/video/folder selection is routed through the desktop picker bus rather than the original in-app picker UI. Audio library access retains its Android permission flow. A directly granted audio content URI is accepted only by native code after audio MIME and size checks; arbitrary JavaScript URI values are not accepted.
- Search and manual-directory fields use `keyboardAware`; the phone IME is shown only after the explicit focus/keyboard action. Fullscreen is window-local and does not rotate the Activity or alter system bars.
- `XP.launch('music')` and `XP.launch('anwindmusic')` open the music window. `XP.launch('media')` remains the video player route; `wmplayer` is not registered as a music alias. XP virtual audio files are played by a separate WebView audio window via `XP.fs.read`, not passed to native code.

## Integration checklist

- Load `music-app.css` and load `music-app.js` after `apps.js`, so `XP` and `XP.openWindow` are initialized. The feature does not require changing `index.html` as part of this port task; use the repository's established asset-loading integration point.
- Preserve the shell native-viewport event contract for pointer down/move/up/cancel, click, and two-finger scroll. Verify shared-cursor hold/drag/release/wheel behavior in a live desktop window.
- Desktop playback does not start a foreground service, post an Android playback notification, or request notification permission. `PlaybackService` remains only as a non-sticky compatibility endpoint that stops old intents and removes notification 10086. The music foreground-service permissions and mediaPlayback service type were removed. Native resolver injection must match `DesktopMediaBridge.resolveAudio(session, id, callback(uri, name, mime, error))`.

## Application theme, complete settings, and desktop lyrics

The player content uses its own adaptive Material colors and Material controls. The desktop manages only the outer XP window and density/font scaling; it no longer wraps the player, settings or nested pages in XPTheme or replaces Slider with the XP implementation. The settings page presents the original sections in a scrollable layout, including the 3D lyrics controls; sliders retain real Material interaction and change persisted player parameters.

Desktop lyrics are implemented inside this application's desktop. The music settings contain an enable switch, font size, current/context colors, background opacity, paired/fullscreen modes, line count, and KTV toggle. The native controller publishes a deduplicated, bounded text-only snapshot of lyric rows, active-row identity, per-line progress, and appearance; playback-status/title fallback text is omitted. Paired mode always shows the current line on the upper left and previews the following line on the lower right before its timestamp; a valid same-song lyric document remains visible during refresh/preparation. Fullscreen mode keeps the active line within the configured row window. Non-highlight text and the unfilled KTV segment use the selected context color. The desktop hosts lyrics in a draggable overlay without taking keyboard focus; pointer movement is coalesced to animation frames, scaled using the actual desktop layer bounds, and uses transforms until release. Native text layouts are cached to avoid remeasuring each frame. Minimizing the music window preserves playback and lyrics. Closing the player or invalidating its session removes the lyric overlay; snapshots from older sessions are ignored. This feature does not request SYSTEM_ALERT_WINDOW, create an Android overlay, or start a playback notification/service.

The desktop protocol, snapshot projection, active-row highlighting, KTV progress, playback-text suppression, and drag behavior have automated regression coverage. These tests do not run Android Compose, MediaPlayer or real audio providers; native pixel appearance and actual audio playback still require device execution.

## Manual verification still required

Build and desktop regression results are recorded in [APK validation](LATEST_APK_VALIDATION.md). No Android device playback test has been performed. The following still require a device:

1. Open, resize, move, minimize, restore, and close the XP music window; verify no stale overlay or session remains after close or page reload.
2. Test pointer down/hold/move/up, drag, click, wheel, and two-finger scroll, including cursor release after focus changes.
3. Confirm explicit keyboard focus displays the phone IME and that ordinary opening does not unexpectedly show it.
4. Grant/deny audio permission; scan the local library; play local songs; exercise queue, lyrics, favorites/playlists, settings, downloads, verify that Android shows no music notification, minimizing preserves playback, X stops sound and releases resources, and reopening starts paused.
5. Open audio through the opaque storage picker and verify a URI never appears in JS messages; separately test virtual XP audio and image/video background selection through the desktop picker bus.
6. Exercise online search and playback against the configured source endpoints. Network availability, provider responses, codecs, and online playback have not been verified.
7. Check supported codecs, Activity pause/resume, the absence of music notifications, and resource cleanup on representative Android devices. These are not established by a static source review.

## Verification status

The final 1.0.5 integrated source passed `:app:assembleDebug :app:lintDebug :app:testDebugUnitTest` and the complete desktop regression. See [APK validation](LATEST_APK_VALIDATION.md) for exact counts, hashes, packaging checks, and test boundaries. Playwright exercises the desktop bridge with a native contract model; it does not execute Compose or Android audio. No online endpoint or device playback claim is made here.
