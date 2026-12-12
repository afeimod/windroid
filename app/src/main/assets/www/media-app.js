/* XP controls for the Activity-owned, independently integrated Android MediaPlayer. */
(() => {
  'use strict';
  const XP = window.XP, E = XP.element, t = XP.t;
  const request = (action, fields = {}) => XP.browserRequest('video', { action, ...fields });
  const defaults = { rate: 1, volume: 100, muted: false, aspect: 'fit', subtitleDelayMs: 0, subtitleSize: 24, subtitleColor: '#FFFFFF', subtitleEncoding: 'UTF-8', repeat: 'off', resume: true, backgroundAudio: false, brightness: .7, shuffle: false };
  let current = null;
  const text = code => ({
    idle: t('打开一个视频开始播放。', 'Open a video to begin.'), opening: t('正在打开视频…', 'Opening video…'), preparing: t('正在准备视频…', 'Preparing video…'),
    playing: t('正在播放', 'Playing'), paused: t('已暂停', 'Paused'), stopped: t('已停止', 'Stopped'), ended: t('播放结束', 'Playback ended'), cancelled: t('已取消选择', 'Selection cancelled'),
    unsupported_video: t('无法解码此视频。请确认设备支持该格式，损坏、加密或未支持的媒体仍可能无法播放。', 'Cannot decode this video. Check that the device supports this format; damaged, encrypted or unsupported media may still fail.'),
    decoder_unavailable: t('设备原生视频解码器不可用，请重新打开视频或检查设备支持的格式。', 'The device native video decoder is unavailable. Reopen the video or check supported formats.'),
    permission_denied: t('无法读取此视频，请重新选择视频文件。', 'Cannot read this video. Select the video file again.'),
    source_unavailable: t('无法读取视频，文件可能已移动或存储设备已断开。', 'Cannot read the video. It may have moved or its storage is disconnected.'),
    file_too_large: t('此桌面文件太大。请从 Android 存储中打开原始视频。', 'This desktop file is too large. Open the original video from Android storage.'),
    video_timeout: t('视频打开超时，请重新选择文件。', 'Video timed out. Select the file again.'), picker_busy: t('请先完成当前文件或权限操作。', 'Finish the current file or permission operation first.'),
    unsupported_type: t('请选择视频文件。', 'Choose a video file.'), empty_source: t('视频文件为空。', 'The video file is empty.'), video_not_ready: t('请先打开视频。', 'Open a video first.'),
    video_locked: t('播放控制已锁定，请先解锁。', 'Playback controls are locked. Unlock first.'), track_unavailable: t('此轨道暂不可用。', 'This track is unavailable.'),
    invalid_loop: t('B 点必须晚于 A 点且位于视频时长内。', 'Point B must be after A and within the video duration.'), invalid_option: t('设置值超出有效范围。', 'The setting is outside its valid range.'),
    subtitle_unavailable: t('无法读取字幕，请重新选择字幕文件。', 'Cannot read subtitles. Select the subtitle file again.'),
    unsupported_subtitle: t('仅支持 SRT 或 VTT 格式的外挂字幕。', 'External subtitles must use SRT or VTT format.'),
    subtitle_too_large: t('外挂字幕超过 32 MB 限制，请选择较小的 SRT 或 VTT 文件。', 'External subtitles exceed the 32 MB limit. Choose a smaller SRT or VTT file.'),
    subtitle_timeout: t('外挂字幕读取超时，请重新选择文件。', 'External subtitles timed out. Select the file again.'),
    rate_unavailable: t('设备不支持此播放速度，请尝试其他速度。', 'This playback speed is unavailable on this device. Try another speed.'),
    video_unavailable: t('原生视频播放器不可用。请在 Android 应用内使用。', 'Native video playback is unavailable. Use the Android app.'),
    bridge_unavailable: t('原生视频播放器不可用。请在 Android 应用内使用。', 'Native video playback is unavailable. Use the Android app.')
  })[code] || String(code || '');
  const time = value => { const s = Math.floor(Math.max(0, Number(value) || 0) / 1000); return (s >= 3600 ? Math.floor(s / 3600) + ':' : '') + String(Math.floor(s / 60) % 60).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0'); };

  function open(args = {}) {
    if (current) { current.win.focus(); if (args.source) current.load(args); return current.win; }
    const root = E('div', 'app-video-viewer xp-app'), toolbar = E('div', 'app-toolbar');
    const center = E('div', 'app-video-center'), slot = E('div', 'app-video-stage xp-native-viewport'), hint = E('div', 'app-video-hint', t('打开视频', 'Open a video'));
    const panel = E('aside', 'app-video-panel'), settings = E('div', 'app-video-settings'), library = E('div', 'app-video-library');
    const controls = E('div', 'app-video-controls'), transport = E('div', 'app-video-transport'), seekRow = E('div', 'app-video-seek-row');
    const seek = E('input', 'app-video-seek'), clock = E('span', 'app-video-time', '00:00 / 00:00'), bar = E('div', 'app-status');
    slot.tabIndex = 0; slot.setAttribute('aria-label', t('视频画面', 'Video display')); slot.append(hint);
    panel.hidden = true; panel.append(settings, library); center.append(slot, panel); controls.append(transport, seekRow); root.append(toolbar, center, controls, bar);
    let win, sessionId = '', connecting = null, closed = false, seq = 0, frame = 0, forced = false, signature = '', timer = 0, heartbeat = 0;
    let lastState = null, loadTurn = 0, scrubbing = false, pending = false, panelMode = '', loopA = -1, itemKey = '', listSignature = '', trackSignature = '';
    const nativeControls = [], optionInputs = new Map();
    const iconPaths = {
      open: 'M3 5h7l2 2h9v12H3z M3 9h18', files: 'M4 4h10l2 2h4v14H4z M7 10h10 M7 14h7', settings: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z M12 2v3 M12 19v3 M4.9 4.9 7 7 M17 17l2.1 2.1 M2 12h3 M19 12h3 M4.9 19.1 7 17 M17 7l2.1-2.1', playlist: 'M4 6h12 M4 12h12 M4 18h12 M19 5v13 M19 18a2 2 0 1 1-2-2', fullscreen: 'M4 9V4h5 M15 4h5v5 M20 15v5h-5 M9 20H4v-5', exit: 'M9 4v5H4 M20 9h-5V4 M15 20v-5h5 M4 15h5v5', lock: 'M5 10h14v11H5z M8 10V7a4 4 0 0 1 8 0v3', unlock: 'M5 10h14v11H5z M8 10V7a4 4 0 0 1 7-3', close: 'M5 5l14 14 M19 5 5 19', previous: 'M6 5v14 M19 6 9 12l10 6z', play: 'M7 4v16l13-8z', pause: 'M7 5h4v14H7z M15 5h4v14h-4z', stop: 'M5 5h14v14H5z', next: 'M18 5v14 M5 6l10 6-10 6z', pointA: 'M4 19 12 4l8 15z M9 14h6', pointB: 'M6 4h8a4 4 0 0 1 0 8H6z M6 12h9a4 4 0 0 1 0 8H6z', clear: 'M5 5l14 14 M19 5 5 19', subtitles: 'M3 5h18v14H3z M6 10h5 M13 10h5 M6 14h3 M12 14h6', reset: 'M4 11a8 8 0 1 1 2 6 M4 5v6h6'
    };
    const button = (parent, label, fn, needsReady = false, native = true, icon = '') => {
      const b = E('button', 'xp-button app-video-action', ''); b.type = 'button';
      if (icon && iconPaths[icon]) { const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true'); svg.classList.add('app-video-icon'); const path = document.createElementNS('http://www.w3.org/2000/svg', 'path'); path.setAttribute('d', iconPaths[icon]); svg.append(path); b.append(svg); }
      const caption = E('span', 'app-video-action-label', label); b.append(caption); b.setAttribute('aria-label', label); b.title = label; b.onclick = fn; parent.append(b);
      if (native) nativeControls.push({ node: b, needsReady }); return b;
    };
    const updateButton = (b, label, icon) => {
      b.querySelector('.app-video-action-label').textContent = label;
      b.querySelector('path')?.setAttribute('d', iconPaths[icon]);
      b.setAttribute('aria-label', label); b.title = label;
    };
    const openButton = button(toolbar, t('打开视频…', 'Open video…'), () => perform('pick'), false, true, 'open');
    const settingsButton = button(toolbar, t('设置', 'Settings'), () => togglePanel('settings'), false, false, 'settings');
    const listButton = button(toolbar, t('播放列表', 'Playlist'), () => togglePanel('playlist'), false, false, 'playlist');
    const fullscreen = button(toolbar, t('全屏', 'Fullscreen'), () => { togglePanel(''); win.setDesktopFullscreen(!win.desktopFullscreen); schedule(true); }, false, false, 'fullscreen');
    const lockButton = button(toolbar, t('锁定', 'Lock'), () => perform('lock', { locked: !lastState?.locked }), false, false, 'lock');
    button(toolbar, t('关闭', 'Close'), () => win.close(), false, false, 'close');
    const previous = button(transport, t('上一项', 'Previous'), () => perform('previous'), true, true, 'previous');
    const play = button(transport, t('播放', 'Play'), () => perform(lastState?.playing ? 'pause' : 'play'), true, true, 'play');
    button(transport, t('停止', 'Stop'), () => perform('stop'), true, true, 'stop');
    const next = button(transport, t('下一项', 'Next'), () => perform('next'), true, true, 'next');
    const aButton = button(transport, t('设 A 点', 'Set A'), () => { loopA = Number(lastState?.positionMs) || 0; render(); }, true, false, 'pointA');
    const bButton = button(transport, t('设 B 点', 'Set B'), () => perform('setLoop', { aMs: loopA, bMs: Number(lastState?.positionMs) || 0 }), true, true, 'pointB');
    const clearLoop = button(transport, t('清除 A-B', 'Clear A-B'), () => { loopA = -1; perform('setLoop', { aMs: -1, bMs: -1 }); }, true, true, 'clear');
    const loopLabel = E('span', 'app-video-loop'); transport.append(loopLabel);
    seek.type = 'range'; seek.min = '0'; seek.max = '0'; seek.step = '1000'; seek.value = '0'; seek.setAttribute('aria-label', t('播放进度', 'Playback position')); seekRow.append(seek, clock);

    function togglePanel(mode) {
      panelMode = panelMode === mode ? '' : mode; panel.hidden = !panelMode;
      settings.hidden = panelMode !== 'settings'; library.hidden = panelMode !== 'playlist';
      settingsButton.setAttribute('aria-expanded', String(panelMode === 'settings')); listButton.setAttribute('aria-expanded', String(panelMode === 'playlist'));
      schedule(true);
    }
    function heading(parent, label) { parent.append(E('h3', 'app-video-section', label)); }
    function field(parent, key, label, type, choices, min, max, step) {
      const row = E('label', 'app-video-field'), title = E('span', '', label), input = E(type === 'select' ? 'select' : 'input', '');
      input.setAttribute('aria-label', label); input.dataset.option = key;
      if (type === 'select') for (const [value, name] of choices) { const o = E('option', '', name); o.value = value; input.append(o); }
      else { input.type = type; if (min != null) input.min = min; if (max != null) input.max = max; if (step != null) input.step = step; }
      input.addEventListener('change', () => {
        if (!input.checkValidity()) { input.reportValidity(); return; }
        const value = type === 'checkbox' ? input.checked : ['number', 'range'].includes(type) ? Number(input.value) : input.value;
        perform('configure', { options: { [key]: value } });
      });
      row.append(title, input); parent.append(row); optionInputs.set(key, input); nativeControls.push({ node: input, needsReady: false }); return input;
    }
    heading(settings, t('播放与画面', 'Playback and display'));
    field(settings, 'rate', t('播放速度（倍）', 'Playback speed'), 'number', null, .25, 4, .25);
    field(settings, 'aspect', t('画面比例', 'Aspect ratio'), 'select', [['fit', t('适应窗口', 'Fit')], ['fill', t('填满裁剪', 'Fill / crop')], ['16:9', '16:9'], ['4:3', '4:3'], ['original', t('原始大小', 'Original size')]]);
    field(settings, 'brightness', t('屏幕亮度', 'Screen brightness'), 'range', null, .05, 1, .05);
    field(settings, 'repeat', t('循环播放', 'Repeat'), 'select', [['off', t('不循环', 'Off')], ['one', t('单项循环', 'One')], ['all', t('列表循环', 'All')]]);
    field(settings, 'shuffle', t('随机播放', 'Shuffle'), 'checkbox');
    field(settings, 'resume', t('记住播放位置', 'Remember position'), 'checkbox');
    field(settings, 'backgroundAudio', t('切到后台保留音频', 'Keep audio in background'), 'checkbox');
    settings.append(E('p', 'app-video-note', t('后台音频仅在应用进程存活时继续；系统可能停止它。', 'Background audio continues while the app process survives; Android may stop it.')));
    const sleepRow = E('label', 'app-video-field'), sleep = E('select', ''); sleep.setAttribute('aria-label', t('睡眠定时', 'Sleep timer'));
    for (const minutes of [0, 5, 10, 15, 30, 45, 60, 90, 120, 180]) { const o = E('option', '', minutes ? minutes + t(' 分钟', ' minutes') : t('关闭', 'Off')); o.value = String(minutes); sleep.append(o); }
    sleep.onchange = () => perform('setSleep', { minutes: Number(sleep.value) }); sleepRow.append(E('span', '', t('睡眠定时', 'Sleep timer')), sleep); settings.append(sleepRow); nativeControls.push({ node: sleep, needsReady: false });
    const sleepLabel = E('p', 'app-video-note'); settings.append(sleepLabel);
    heading(settings, t('音频', 'Audio'));
    field(settings, 'volume', t('音量（0–100%）', 'Volume (0–100%)'), 'number', null, 0, 100, 5);
    field(settings, 'muted', t('静音', 'Mute'), 'checkbox');
    const audioTrack = E('select', ''), subtitleTrack = E('select', '');
    function trackField(label, input, action) { const row = E('label', 'app-video-field'); input.setAttribute('aria-label', label); input.onchange = () => perform(action, { trackId: Number(input.value) }); row.append(E('span', '', label), input); settings.append(row); }
    trackField(t('音轨', 'Audio track'), audioTrack, 'audioTrack');
    heading(settings, t('字幕', 'Subtitles'));
    const subtitleButton = button(settings, t('载入外挂字幕…', 'Load external subtitles…'), () => perform('pickSubtitle'), true, true, 'subtitles');
    trackField(t('字幕轨', 'Subtitle track'), subtitleTrack, 'subtitleTrack');
    field(settings, 'subtitleDelayMs', t('外挂字幕延迟（毫秒）', 'External subtitle delay (ms)'), 'number', null, -600000, 600000, 100);
    field(settings, 'subtitleSize', t('字幕字号', 'Subtitle size'), 'number', null, 12, 60, 1);
    field(settings, 'subtitleColor', t('字幕颜色', 'Subtitle color'), 'color');
    field(settings, 'subtitleEncoding', t('字幕编码', 'Subtitle encoding'), 'select', ['UTF-8', 'GB18030', 'Big5', 'windows-1252', 'UTF-16'].map(v => [v, v]));
    settings.append(E('p', 'app-video-note', t('外挂字幕延迟仅适用于载入的 SRT/VTT 字幕；字号和颜色立即生效；编码会在当前播放位置重新解析外挂字幕。', 'External subtitle delay applies only to loaded SRT/VTT subtitles. Size and color apply immediately; changing encoding reparses external subtitles at the current playback position.')));
    heading(settings, t('操作帮助', 'Controls'));
    settings.append(E('p', 'app-video-note', t('画面双击：播放/暂停；横滑：定位；左侧上下滑：亮度；右侧上下滑：音量。键盘：空格播放，←/→ 10 秒，↑/↓ 音量，M 静音，F 全屏，Esc 退出全屏，N/P 上下项。锁定后用顶部“解锁”恢复控制。', 'Double-tap: play/pause. Swipe horizontally: seek. Swipe left side vertically: brightness; right side: volume. Keys: Space play, ←/→ 10 seconds, ↑/↓ volume, M mute, F fullscreen, Esc exit fullscreen, N/P next/previous. Use Unlock above to restore locked controls.')));
    const engineLabel = E('p', 'app-video-note'); settings.append(engineLabel);
    button(settings, t('恢复播放器默认设置', 'Reset player settings'), () => perform('configure', { options: { ...defaults } }), false, true, 'reset');
    heading(library, t('当前播放列表', 'Current playlist'));
    library.append(E('p', 'app-video-note', t('“打开视频”支持多选，并替换当前列表。桌面单文件打开会创建单项列表。', 'Open video supports multiple selection and replaces the current playlist. Opening one desktop file creates a single-item list.')));
    const filter = E('input', 'app-video-filter'); filter.type = 'search'; filter.placeholder = t('搜索文件名', 'Search filenames'); filter.setAttribute('aria-label', filter.placeholder);
    const list = E('div', 'app-video-items'); list.setAttribute('role', 'list'); library.append(filter, list); filter.oninput = () => renderPlaylist(true);

    const showError = e => { if (!closed) { bar.textContent = text(e?.code || e?.message || e); bar.dataset.state = 'error'; } };
    function renderTracks(s) {
      const key = JSON.stringify([s.audioTracks, s.subtitleTracks]);
      if (key !== trackSignature) {
        trackSignature = key;
        for (const [input, tracks, subtitle] of [[audioTrack, s.audioTracks || [], false], [subtitleTrack, s.subtitleTracks || [], true]]) {
          input.replaceChildren();
          if (subtitle || !tracks.length) { const o = E('option', '', subtitle ? t('关闭字幕', 'Subtitles off') : t('无可用音轨', 'No audio tracks')); o.value = '-1'; input.append(o); }
          for (const track of tracks) { if (subtitle && track.id === -1) continue; const o = E('option', '', track.name || String(track.id)); o.value = String(track.id); input.append(o); }
        }
      }
      audioTrack.value = String(s.audioTrack ?? -1); subtitleTrack.value = String(s.subtitleTrack ?? -1);
      audioTrack.disabled = pending || !!s.locked || !s.ready || !s.audioTracks?.length;
      subtitleTrack.disabled = pending || !!s.locked || !s.ready;
    }
    function renderPlaylist(force = false) {
      const s = lastState || {}, items = s.playlist || [], query = filter.value.trim().toLocaleLowerCase();
      const key = JSON.stringify([items, s.playlistIndex, s.locked, pending, query]); if (!force && key === listSignature) return; listSignature = key; list.replaceChildren();
      const visible = items.filter(item => String(item.name).toLocaleLowerCase().includes(query));
      if (!visible.length) list.append(E('p', 'app-video-note', items.length ? t('没有匹配的视频。', 'No matching videos.') : t('尚未选择视频。', 'No videos selected.')));
      for (const item of visible) {
        const row = E('div', 'app-video-item'); row.setAttribute('role', 'listitem');
        const b = E('button', 'xp-button', item.name || t('未命名视频', 'Untitled video')); b.type = 'button'; b.title = item.name || ''; b.disabled = pending || !!s.locked;
        b.setAttribute('aria-current', String(item.index === s.playlistIndex)); b.onclick = () => perform('selectItem', { index: item.index }); row.append(b); list.append(row);
      }
    }
    function render() {
      const s = lastState || {}, duration = Math.max(0, Number(s.durationMs) || 0), position = Math.max(0, Number(s.positionMs) || 0), locked = !!s.locked;
      root.dataset.locked = String(locked);
      root.dataset.fullscreen = String(!!win?.desktopFullscreen);
      for (const { node, needsReady } of nativeControls) node.disabled = pending || locked || (needsReady && !s.ready);
      play.disabled = pending || locked || (!s.ready && !(s.playlist?.length && ['ended', 'stopped', 'paused', 'error'].includes(s.status)));
      previous.disabled = next.disabled = pending || locked || !(s.playlist?.length > 1);
      aButton.disabled = pending || locked || !s.ready; bButton.disabled = pending || locked || !s.ready || loopA < 0;
      clearLoop.disabled = pending || locked || !(loopA >= 0 || s.loop?.aMs >= 0);
      seek.disabled = pending || locked || !s.ready || duration <= 0;
      updateButton(play, s.playing ? t('暂停', 'Pause') : t('播放', 'Play'), s.playing ? 'pause' : 'play'); seek.max = String(duration);
      if (!scrubbing) seek.value = String(Math.min(duration, position)); clock.textContent = time(scrubbing ? seek.value : position) + ' / ' + time(duration);
      lockButton.disabled = pending || !sessionId; updateButton(lockButton, locked ? t('解锁', 'Unlock') : t('锁定', 'Lock'), locked ? 'unlock' : 'lock'); lockButton.setAttribute('aria-pressed', String(locked));
      updateButton(fullscreen, win?.desktopFullscreen ? t('退出全屏', 'Exit fullscreen') : t('全屏', 'Fullscreen'), win?.desktopFullscreen ? 'exit' : 'fullscreen'); fullscreen.disabled = locked;
      const opts = { ...defaults, ...s.options };
      for (const [key, input] of optionInputs) {
        if (document.activeElement === input) continue;
        if (input.type === 'checkbox') input.checked = !!opts[key]; else input.value = String(opts[key]);
      }
      const remaining = Number(s.sleepRemainingMs) || 0;
      sleepLabel.textContent = remaining > 0 ? t('剩余 ', 'Remaining ') + time(remaining) : t('未启用睡眠定时。', 'Sleep timer is off.');
      if (!remaining && document.activeElement !== sleep) sleep.value = '0';
      loopLabel.textContent = s.loop?.aMs >= 0 ? 'A ' + time(s.loop.aMs) + ' → B ' + time(s.loop.bMs) : loopA >= 0 ? 'A ' + time(loopA) + t(' · 请设置 B 点', ' · Set point B') : '';
      engineLabel.textContent = s.engine ? t('播放引擎：', 'Playback engine: ') + s.engine : t('原生播放引擎连接中…', 'Connecting native playback engine…');
      renderTracks(s); renderPlaylist();
    }
    function state(s) {
      if (closed || !s) return;
      lastState = { ...lastState, ...s }; const key = String(lastState.playlistIndex) + ':' + String(lastState.name);
      if (key !== itemKey) { itemKey = key; loopA = -1; } if (s.loop?.aMs >= 0) loopA = s.loop.aMs;
      render(); bar.textContent = text(s.error || s.status) + (s.name ? ' · ' + s.name : '') + (lastState.locked ? t(' · 控制已锁定', ' · Controls locked') : ''); bar.dataset.state = s.error ? 'error' : s.status || '';
      hint.hidden = !!lastState.ready; hint.textContent = text(s.error || s.status); win?.setTitle((lastState.name ? lastState.name + ' - ' : '') + t('视频播放器', 'Video Player'));
    }
    function connect() {
      if (closed) return Promise.resolve(null); if (sessionId) return Promise.resolve(lastState); if (connecting) return connecting;
      connecting = request('attach').then(s => { if (!s?.sessionId) throw new Error('video_unavailable'); if (closed) { request('detach', { sessionId: s.sessionId }).catch(() => {}); return null; } sessionId = s.sessionId; state(s); schedule(true); return s; }).finally(() => { connecting = null; }); return connecting;
    }
    async function perform(action, fields = {}) {
      if (closed || pending || lastState?.locked && !['lock', 'state', 'detach'].includes(action)) return;
      pending = true; render(); let failure;
      try { await connect(); if (!closed && sessionId) state(await request(action, { sessionId, ...fields })); } catch (e) { failure = e; }
      finally { pending = false; if (!closed) render(); } if (failure) showError(failure);
    }
    async function load(source) {
      if (lastState?.locked) { showError('video_locked'); return; }
      const turn = ++loadTurn;
      try {
        await connect(); if (closed || turn !== loadTurn) return;
        const fields = { sessionId, source: source.source };
        if (source.source === 'storage') { fields.session = source.session; fields.entryId = source.entryId; }
        else { const node = XP.fs?.get(source.fileId); if (!node) throw new Error('source_unavailable'); const raw = String(XP.fs.read(node.id) || ''), match = /^data:video\/[^;,]+;base64,([\s\S]*)$/i.exec(raw); if (!match) throw new Error('unsupported_type'); if (match[1].length > 4 * 1024 * 1024) throw new Error('file_too_large'); fields.base64 = match[1]; fields.name = node.name; }
        const s = await request('open', fields); if (!closed && turn === loadTurn) state(s);
      } catch (e) { if (turn === loadTurn) showError(e); }
    }
    seek.addEventListener('input', () => { scrubbing = true; clock.textContent = time(seek.value) + ' / ' + time(lastState?.durationMs); });
    seek.addEventListener('change', () => { scrubbing = false; perform('seek', { positionMs: Number(seek.value) }); });
    const rect = node => { const r = node.getBoundingClientRect(); return { x: Math.round(r.left * 100) / 100, y: Math.round(r.top * 100) / 100, width: Math.round(r.width * 100) / 100, height: Math.round(r.height * 100) / 100 }; };
    const shown = node => { if (!node?.isConnected || node.hidden || node.closest('[hidden]')) return false; const s = getComputedStyle(node); return s.display !== 'none' && s.visibility !== 'hidden' && s.visibility !== 'collapse' && Number(s.opacity) !== 0; };
    function post(type, fields) { try { return Promise.resolve(XP.browserPost ? XP.browserPost(type, fields) : XP.browserRequest(type, fields)); } catch (e) { return Promise.reject(e); } }
    function syncFullscreen() {
      const active = !!win?.desktopFullscreen;
      root.dataset.fullscreen = String(active);
      if (active && panelMode) {
        panelMode = ''; panel.hidden = true; settings.hidden = true; library.hidden = true;
        settingsButton.setAttribute('aria-expanded', 'false'); listButton.setAttribute('aria-expanded', 'false');
      }
      renderFullscreen();
    }
    function layout(force = false) {
      if (closed || !sessionId || !win?.el?.isConnected) return;
      syncFullscreen();
      const own = win.el, r = rect(slot), blocked = shown(document.getElementById('session-overlay')) || [...document.querySelectorAll('.xp-window[aria-modal="true"]')].some(shown);
      const visible = !win.minimized && !blocked && shown(own) && shown(slot) && r.width > 1 && r.height > 1 && r.x < innerWidth && r.y < innerHeight && r.x + r.width > 0 && r.y + r.height > 0;
      const occluders = [], inputHoles = [];
      if (visible) {
        const z = Number(getComputedStyle(own).zIndex) || 0, nodes = [...document.querySelectorAll('.xp-window')].filter(n => n !== own && shown(n) && (Number(getComputedStyle(n).zIndex) || 0) >= z);
        nodes.push(...own.querySelectorAll('.resize-grip'), ...document.querySelectorAll('#start-menu,#programs-menu,#context-menu,#tray-popup,#notification,#taskbar,.xp-popup'));
        const collect = (source, target) => { for (const node of new Set(source)) { if (!shown(node)) continue; const q = rect(node); if (q.x >= r.x + r.width || q.y >= r.y + r.height || q.x + q.width <= r.x || q.y + q.height <= r.y) continue; const x = Math.max(r.x, q.x), y = Math.max(r.y, q.y); target.push({ x, y, width: Math.max(0, Math.min(r.x + r.width, q.x + q.width) - x), height: Math.max(0, Math.min(r.y + r.height, q.y + q.height) - y) }); if (target.length >= 48) break; } };
        collect(nodes, occluders); inputHoles.push(...(XP.music?.lyricInputRegions?.(r) || [])); collect(own.querySelectorAll('.resize-handle,.resize-grip'), inputHoles);
      }
      const payload = { sessionId, seq: ++seq, viewport: { width: innerWidth, height: innerHeight }, rect: r, occluders, inputHoles, visible, fullscreen: !!win.desktopFullscreen, trackpad: XP.getSetting?.('inputMode', 'direct') === 'trackpad', cursor: XP.cursorState?.() || { x: 0, y: 0, visible: false, kind: 'default' } };
      const key = JSON.stringify({ ...payload, seq: 0 }); if (force || key !== signature) { signature = key; post('videoLayout', payload).catch(showError); }
      renderFullscreen();
    }
    function renderFullscreen() { root.dataset.fullscreen = String(!!win?.desktopFullscreen); updateButton(fullscreen, win?.desktopFullscreen ? t('退出全屏', 'Exit fullscreen') : t('全屏', 'Fullscreen'), win?.desktopFullscreen ? 'exit' : 'fullscreen'); }
    function schedule(force = false) { forced = forced || force === true; if (!frame) frame = requestAnimationFrame(() => { frame = 0; const force = forced; forced = false; layout(force); }); }
    const onVideo = event => { const d = event.detail; if (closed || !d || d.sessionId !== sessionId) return; if (d.event === 'focus') win.focus(); else if (d.event === 'cancelled') bar.textContent = text('cancelled'); else if (d.event === 'exitFullscreen') { if (win.desktopFullscreen) { win.setDesktopFullscreen(false); schedule(true); } } else if (d.state) state(d.state); };
    const pointer = event => { const d = event.detail; if (closed || !sessionId || !d || d.type !== 'click' || lastState?.locked && !win.desktopFullscreen) return; const r = slot.getBoundingClientRect(); if (d.x >= r.left && d.x <= r.right && d.y >= r.top && d.y <= r.bottom) post('videoInput', { sessionId, action: 'click', x: d.x, y: d.y }).catch(showError); };
    const keyboard = e => {
      if (e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey || e.target.closest('input,select,textarea,button,[contenteditable="true"]')) return;
      if (e.code === 'Escape' && win.desktopFullscreen && !lastState?.locked) { e.preventDefault(); win.setDesktopFullscreen(false); schedule(true); return; }
      if (lastState?.locked) return;
      const opts = { ...defaults, ...lastState?.options }, position = Number(lastState?.positionMs) || 0, duration = Number(lastState?.durationMs) || 0;
      const actions = { Space: () => perform(lastState?.playing ? 'pause' : 'play'), ArrowLeft: () => perform('seek', { positionMs: Math.max(0, position - 10000) }), ArrowRight: () => perform('seek', { positionMs: Math.min(duration, position + 10000) }), ArrowUp: () => perform('configure', { options: { volume: Math.min(100, opts.volume + 5) } }), ArrowDown: () => perform('configure', { options: { volume: Math.max(0, opts.volume - 5) } }), KeyM: () => perform('configure', { options: { muted: !opts.muted } }), KeyF: () => { togglePanel(''); win.setDesktopFullscreen(!win.desktopFullscreen); schedule(true); }, KeyN: () => perform('next'), KeyP: () => perform('previous') };
      if (actions[e.code]) { e.preventDefault(); actions[e.code](); }
    };
    slot.addEventListener('xp:desktop-pointer', pointer); root.addEventListener('keydown', keyboard);
    window.addEventListener('xp:video', onVideo); window.addEventListener('resize', schedule); window.addEventListener('scroll', schedule, true); document.addEventListener('xp:windowchange', schedule);
    win = XP.openWindow({ id: 'video-player', title: t('视频播放器', 'Video Player'), icon: 'media', width: 820, height: 560, minWidth: 390, minHeight: 300, content: root, onClose: () => {
      closed = true; ++loadTurn; clearInterval(timer); clearInterval(heartbeat); cancelAnimationFrame(frame);
      window.removeEventListener('xp:video', onVideo); window.removeEventListener('resize', schedule); window.removeEventListener('scroll', schedule, true); document.removeEventListener('xp:windowchange', schedule);
      slot.removeEventListener('xp:desktop-pointer', pointer); root.removeEventListener('keydown', keyboard);
      if (sessionId) request('detach', { sessionId }).catch(() => {}); if (current?.win === win) current = null;
    } });
    current = { win, load }; render(); bar.textContent = text('idle'); timer = setInterval(schedule, 160); heartbeat = setInterval(() => schedule(true), 1500);
    if (args.source) load(args); else connect().catch(showError); return win;
  }
  XP.media = { ...(XP.media || {}), open, releaseAll: () => current?.win.close() }; XP.video = XP.media;
})();
