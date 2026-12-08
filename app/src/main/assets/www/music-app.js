/* XP AnWind Music native Compose window and virtual-filesystem audio fallback. */
(() => {
  'use strict';
  const XP = window.XP, E = XP.element, t = XP.t;
  const tr = (zh, en) => t(zh, en);
  const NATIVE = 'music';
  const request = (type, fields = {}) => XP.browserRequest(type, fields);
  const post = (type, fields = {}) => XP.browserPost ? Promise.resolve(XP.browserPost(type, fields)) : request(type, fields);
  const OPEN_ID = 'anwind-music-player';
  let nativeWindow = null;
  let nativeSession = '';
  let virtualWindow = null;
  let virtualObjectUrl = null;
  let virtualAudio = null;
  const LYRICS_ID = 'anwind-desktop-lyrics-overlay';
  const LYRICS_LAYOUT_INTERVAL_MS = 250;
  let lyricsOverlay = null;
  let lyricsDrag = null;
  let nativeLyricsRenderer = false;
  let lyricsRevision = 0;

  function desktopScale() { return Math.max(0.1, Number(XP.scale) || 1); }
  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
  function lyricsBounds(node, layer, scaleX) {
    const width = node.offsetWidth;
    const maxLeft = Math.max(0, layer.clientWidth - width);
    const layerRect = layer.getBoundingClientRect();
    const scaleY = layerRect.height / layer.clientHeight || desktopScale();
    const maxTop = Math.max(0, (innerHeight - layerRect.top - node.getBoundingClientRect().height) / scaleY);
    // Paired lyrics are wide. Allow some overhang while keeping a lyric pill reachable.
    const overhang = node.dataset.lyricMode === 'pair' ? width / 4 : 0;
    const origin = node.getBoundingClientRect().left;
    let min = 0, max = maxLeft;
    for (const { clip } of lyricPills()) {
      const left = (clip.x - origin) / scaleX;
      const right = left + clip.width / scaleX;
      const grip = Math.min(48, right - left);
      min = Math.min(min, grip - right);
      max = Math.max(max, layer.clientWidth - left - grip);
    }
    return { minLeft: Math.max(-overhang, min), maxLeft: Math.min(maxLeft + overhang, max), maxTop };
  }
  function clampLyricsPosition(node, left, top, layer = document.getElementById('windows')) {
    if (!layer || !node?.isConnected) return;
    const bounds = lyricsBounds(node, layer, layer.getBoundingClientRect().width / layer.clientWidth || desktopScale());
    node.style.left = `${clamp(left, bounds.minLeft, bounds.maxLeft)}px`;
    node.style.top = `${clamp(top, 0, bounds.maxTop)}px`;
  }
  function createDesktopLyrics() {
    const layer = document.getElementById('windows');
    if (!layer) return null;
    const content = E('div', 'app-music-desktop-lyrics');
    content.id = LYRICS_ID;
    content.dataset.musicLyricsOverlay = 'true';
    content.dataset.nativeLyrics = String(nativeLyricsRenderer);
    content.setAttribute('role', 'group');
    content.setAttribute('aria-label', tr('桌面歌词', 'Desktop lyrics'));
    const status = E('div', 'app-music-lyric-status');
    status.hidden = true;
    status.setAttribute('aria-hidden', 'true');
    const list = E('div', 'app-music-lyric-list');
    const line = E('div', 'app-music-lyric-line');
    const translation = E('div', 'app-music-lyric-translation');
    const next = E('div', 'app-music-lyric-next');
    content.append(status, list, line, translation, next);
    const width = Math.max(180, Math.min(660, layer.clientWidth - 32));
    content.style.width = `${width}px`;
    content.style.left = `${Math.max(0, (layer.clientWidth - width) / 2)}px`;
    content.style.top = '96px';
    layer.append(content);
    content.addEventListener('pointerdown', event => {
      if (event.button !== 0) return;
      if (lyricsDrag?.pointerId === event.pointerId) finishLyricsDrag();
      if (!beginLyricsDrag(event.pointerId, event.clientX, event.clientY)) return;
      event.preventDefault();
      event.stopPropagation();
      try { content.setPointerCapture(event.pointerId); } catch (_) {}
    });
    content.addEventListener('lostpointercapture', onLyricsPointerEnd);
    return content;
  }
  function beginLyricsDrag(pointerId, clientX, clientY) {
    const layer = document.getElementById('windows');
    if (!layer || !lyricsOverlay?.isConnected || lyricsOverlay.dataset.locked === 'true' || lyricsDrag || !Number.isFinite(clientX) || !Number.isFinite(clientY)) return false;
    const layerRect = layer.getBoundingClientRect();
    const scaleX = layerRect.width / layer.clientWidth || desktopScale();
    const scaleY = layerRect.height / layer.clientHeight || desktopScale();
    const left = Number.parseFloat(lyricsOverlay.style.left) || 0;
    const top = Number.parseFloat(lyricsOverlay.style.top) || 0;
    const origin = lyricsOverlay.getBoundingClientRect();
    lyricsDrag = { pointerId, x: clientX, y: clientY, left, top, currentLeft: left, currentTop: top,
      originX: origin.left, originY: origin.top,
      ...lyricsBounds(lyricsOverlay, layer, scaleX), scaleX, scaleY,
      pendingX: clientX, pendingY: clientY, raf: 0, pending: false };
    lyricsOverlay.classList.add('is-dragging');
    return true;
  }
  function applyLyricsMode(node, fullscreen) {
    const layer = document.getElementById('windows');
    if (!layer) return;
    const mode = fullscreen ? 'fullscreen' : 'pair';
    const changed = node.dataset.lyricMode !== mode;
    const bounds = `${layer.clientWidth}:${layer.clientHeight}`;
    const resized = node.dataset.lyricBounds !== bounds;
    if (!changed && !resized) return;
    finishLyricsDrag();
    node.dataset.lyricMode = mode;
    const pairWidth = Math.max(1, Math.round(layer.clientWidth * 0.82));
    const width = fullscreen ? Math.max(1, Math.min(660, Math.round(layer.clientWidth * 0.82))) : pairWidth;
    node.style.width = `${width}px`;
    const fallbackLeft = Math.max(0, (layer.clientWidth - width) / 2);
    if (changed) {
      let left = fallbackLeft, top = 96;
      try {
        const saved = JSON.parse(localStorage.getItem(`winoid.musicLyrics.position.${mode === 'pair' ? 'pair.v2' : mode}`) || 'null');
        if (Number.isFinite(saved?.left) && Number.isFinite(saved?.top)) { left = saved.left; top = saved.top; }
      } catch (_) {}
      node.style.left = `${left}px`;
      node.style.top = `${top}px`;
    }
    node.dataset.lyricBounds = bounds;
    clampLyricsPosition(node, Number.parseFloat(node.style.left) || 0, Number.parseFloat(node.style.top) || 0, layer);
  }
  function applyLyricsDrag(drag) {
    if (drag !== lyricsDrag || !drag.pending || !lyricsOverlay?.isConnected) return;
    const left = clamp(drag.left + (drag.pendingX - drag.x) / drag.scaleX, drag.minLeft, drag.maxLeft);
    const top = clamp(drag.top + (drag.pendingY - drag.y) / drag.scaleY, 0, drag.maxTop);
    drag.pending = false;
    if (left === drag.currentLeft && top === drag.currentTop && drag.pointerId !== null) return;
    drag.currentLeft = left;
    drag.currentTop = top;
    const dx = left - drag.left, dy = top - drag.top;
    lyricsOverlay.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
    if (nativeLyricsRenderer && nativeSession) {
      const cursor = drag.pointerId === null ? cursorPoint() : null;
      post('musicLyricsDrag', { sessionId: nativeSession,
        anchorX: drag.originX + dx * drag.scaleX, anchorY: drag.originY + dy * drag.scaleY,
        ...(cursor && { cursor: { x: cursor.x, y: cursor.y } })
      }).catch(() => {});
    }
  }
  function queueLyricsDrag(drag, clientX, clientY) {
    drag.pendingX = clientX;
    drag.pendingY = clientY;
    drag.pending = true;
    if (!drag.raf) drag.raf = requestAnimationFrame(() => {
      drag.raf = 0;
      applyLyricsDrag(drag);
    });
  }
  function onLyricsPointerMove(event) {
    const drag = lyricsDrag;
    if (!drag || event.pointerId !== drag.pointerId) return;
    if (event.isTrusted && event.buttons === 0) { finishLyricsDrag(drag); return; }
    event.preventDefault();
    queueLyricsDrag(drag, event.clientX, event.clientY);
  }
  function finishLyricsDrag(drag = lyricsDrag) {
    if (!drag || drag !== lyricsDrag) return false;
    applyLyricsDrag(drag);
    if (drag.raf) window.cancelAnimationFrame(drag.raf);
    drag.raf = 0;
    lyricsDrag = null;
    if (!lyricsOverlay) return false;
    lyricsOverlay.classList.remove('is-dragging');
    lyricsOverlay.style.left = `${drag.currentLeft}px`;
    lyricsOverlay.style.top = `${drag.currentTop}px`;
    lyricsOverlay.style.removeProperty('transform');
    if (drag.pointerId !== null && lyricsOverlay.hasPointerCapture(drag.pointerId)) {
      lyricsOverlay.releasePointerCapture(drag.pointerId);
    }
    try { localStorage.setItem(`winoid.musicLyrics.position.${lyricsOverlay.dataset.lyricMode === 'pair' ? 'pair.v2' : lyricsOverlay.dataset.lyricMode}`,
      JSON.stringify({ left: drag.currentLeft, top: drag.currentTop })); } catch (_) {}
    return true;
  }
  function onLyricsPointerEnd(event) {
    const drag = lyricsDrag;
    if (!drag || event.pointerId !== drag.pointerId) return;
    if (event.type === 'pointerup') queueLyricsDrag(drag, event.clientX, event.clientY);
    finishLyricsDrag(drag);
  }
  function moveTrackpadLyricsDragTo(clientX, clientY) {
    const drag = lyricsDrag;
    if (!drag || drag.pointerId !== null || !Number.isFinite(clientX) || !Number.isFinite(clientY)) return false;
    queueLyricsDrag(drag, clientX, clientY);
    return true;
  }
  function endTrackpadLyricsDrag() {
    return lyricsDrag?.pointerId === null ? finishLyricsDrag() : false;
  }
  document.addEventListener('pointermove', onLyricsPointerMove, true);
  document.addEventListener('pointerup', onLyricsPointerEnd, true);
  document.addEventListener('pointercancel', onLyricsPointerEnd, true);
  window.addEventListener('blur', () => finishLyricsDrag());
  window.addEventListener('pagehide', () => finishLyricsDrag());
  document.addEventListener('visibilitychange', () => { if (document.hidden) finishLyricsDrag(); });

  function closeDesktopLyrics() {
    finishLyricsDrag();
    lyricsOverlay?.remove();
    lyricsOverlay = null;
  }
  function updateDesktopLyrics(data, session) {
    if (!nativeWindow || nativeSession !== session) return;
    if (!data || data.enabled !== true) { closeDesktopLyrics(); return; }
    if (!lyricsOverlay?.isConnected) lyricsOverlay = createDesktopLyrics();
    const content = lyricsOverlay;
    if (!content) return;
    if (data.locked === true) finishLyricsDrag();
    content.dataset.locked = String(data.locked === true);
    content.setAttribute('aria-label', data.locked === true ? tr('桌面歌词（已锁定）', 'Desktop lyrics (locked)') : tr('桌面歌词', 'Desktop lyrics'));
    applyLyricsMode(content, data.fullscreen === true);
    lyricsRevision = Number.isSafeInteger(data.revision) ? data.revision : 0;
    const text = value => String(value || '').slice(0, 2048);
    const size = Number(data.fontSize), opacity = Number(data.opacity);
    const alpha = Number.isFinite(opacity) ? Math.min(1, Math.max(0, opacity)) : 0;
    content.style.setProperty('--music-lyric-size', `${Number.isFinite(size) ? Math.min(64, Math.max(16, size)) : 28}px`);
    content.style.setProperty('--music-lyric-color', /^#[0-9a-f]{6}$/i.test(data.color) ? data.color : '#ffffff');
    content.style.setProperty('--music-lyric-context-color', /^#[0-9a-f]{6}$/i.test(data.contextColor) ? data.contextColor : '#ffffff');
    content.style.setProperty('--music-lyric-opacity', String(alpha));
    content.dataset.ktv = data.ktv === true ? 'true' : 'false';
    content.querySelector('.app-music-lyric-status').textContent = '';
    const rowLimit = data.fullscreen === true ? 15 : 2;
    const allRows = Array.isArray(data.lines) ? data.lines.filter(row => row && typeof row === 'object') : [];
    const activeIndex = allRows.findIndex(row => row.active === true);
    const requestedStart = activeIndex < 0 ? 0 : data.fullscreen === true
      ? activeIndex - Math.floor(rowLimit / 2) : Math.floor(activeIndex / 2) * 2;
    const alreadyBounded = allRows.length <= rowLimit;
    const start = alreadyBounded ? 0 : Math.min(Math.max(0, allRows.length - (data.fullscreen === true ? rowLimit : 1)), Math.max(0, requestedStart));
    const rows = alreadyBounded ? allRows : allRows.slice(start, start + rowLimit);
    const list = content.querySelector('.app-music-lyric-list');
    for (let index = 0; index < rows.length; index++) {
      const row = rows[index];
      const item = list.children[index] || E('div', 'app-music-lyric-row');
      if (!item.isConnected) {
        item.append(E('div', 'app-music-lyric-context'));
        list.append(item);
      }
      item.hidden = false;
      item.dataset.lyricIndex = String(start + index);
      item.dataset.pairSlot = String(data.fullscreen === true && Number.isInteger(row.slot) ? row.slot : index % 2);
      const active = row.active === true;
      item.classList.toggle('is-active', active);
      const value = item.firstElementChild;
      value.className = 'app-music-lyric-context';
      const lineText = text(row.text);
      if (value.textContent !== lineText) value.textContent = lineText;
      const karaoke = active && data.ktv === true;
      value.classList.toggle('is-karaoke', karaoke);
      const progress = Number(row.progress);
      if (karaoke && Number.isFinite(progress)) value.style.setProperty('--lyric-progress', `${Math.min(1, Math.max(0, progress)) * 100}%`);
      else value.style.removeProperty('--lyric-progress');
      const translated = text(row.translation);
      let translation = value.nextElementSibling;
      if (translated) {
        if (!translation) { translation = E('div', 'app-music-lyric-row-translation'); item.append(translation); }
        if (translation.textContent !== translated) translation.textContent = translated;
      } else if (translation) translation.remove();
    }
    for (let index = rows.length; index < list.children.length; index++) list.children[index].hidden = true;
    const fallbackLine = content.querySelector(':scope > .app-music-lyric-line');
    const fallbackTranslation = content.querySelector(':scope > .app-music-lyric-translation');
    const fallbackNext = content.querySelector(':scope > .app-music-lyric-next');
    const showFallback = rows.length === 0 && data.hasTimedLyrics !== true;
    fallbackLine.hidden = !showFallback; fallbackTranslation.hidden = !showFallback; fallbackNext.hidden = !showFallback;
    fallbackLine.textContent = text(data.text);
    fallbackTranslation.textContent = text(data.translation);
    fallbackNext.textContent = text(data.next);
    fallbackTranslation.hidden = !showFallback || !fallbackTranslation.textContent;
    fallbackNext.hidden = !showFallback || !fallbackNext.textContent;
    // Font, translations and row count can change height without changing mode.
    if (!lyricsDrag) clampLyricsPosition(content, Number.parseFloat(content.style.left) || 0, Number.parseFloat(content.style.top) || 0);
  }

  function isShown(node) {
    if (!node?.isConnected || node.hidden || node.closest('[hidden]')) return false;
    const style = getComputedStyle(node);
    return style.display !== 'none' && style.visibility !== 'hidden' && style.visibility !== 'collapse' && Number(style.opacity) !== 0;
  }
  const round = value => Math.round(value * 100) / 100;
  const rectOf = node => { const r = node.getBoundingClientRect(); return { x: round(r.left), y: round(r.top), width: round(Math.max(0, r.width)), height: round(Math.max(0, r.height)) }; };
  const overlaps = (a, b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
  function intersection(a, b) {
    const x = Math.max(a.x, b.x), y = Math.max(a.y, b.y);
    const width = Math.min(a.x + a.width, b.x + b.width) - x;
    const height = Math.min(a.y + a.height, b.y + b.height) - y;
    return width > 0 && height > 0 ? { x: round(x), y: round(y), width: round(width), height: round(height) } : null;
  }
  function lyricsBlocked() {
    return isShown(document.getElementById('session-overlay')) || [...document.querySelectorAll('.xp-window[aria-modal="true"]')].some(isShown);
  }
  function lyricPills() {
    if (!isShown(lyricsOverlay) || lyricsBlocked()) return [];
    const overlayClip = intersection(rectOf(lyricsOverlay), { x: 0, y: 0, width: innerWidth, height: innerHeight });
    if (!overlayClip) return [];
    const selectors = '.app-music-lyric-status,.app-music-lyric-row,:scope > .app-music-lyric-line,:scope > .app-music-lyric-translation,:scope > .app-music-lyric-next';
    return [...lyricsOverlay.querySelectorAll(selectors)].flatMap(node => {
      if (!isShown(node)) return [];
      const box = rectOf(node);
      let clip = intersection(box, overlayClip);
      if (node.classList.contains('app-music-lyric-row')) clip = clip && intersection(clip, rectOf(node.parentElement));
      return clip ? [{ node, box, clip }] : [];
    }).slice(0, 18);
  }
  // Unlocked lyrics reserve drag input on every native surface; locked lyrics only paint.
  function lyricInputRegions(viewport) {
    if (!isShown(lyricsOverlay) || lyricsOverlay.dataset.locked === 'true' || lyricsBlocked()) return [];
     const overlayClip = intersection(rectOf(lyricsOverlay), viewport);
     return overlayClip ? [overlayClip, ...lyricPills().map(({ clip }) => intersection(clip, viewport)).filter(Boolean)] : [];
  }
  function lyricTextGeometry(node) {
    if (!node || !isShown(node)) return null;
    const style = getComputedStyle(node), rect = rectOf(node), scale = desktopScale();
    const left = parseFloat(style.paddingLeft) * scale || 0, right = parseFloat(style.paddingRight) * scale || 0;
    const top = parseFloat(style.paddingTop) * scale || 0, bottom = parseFloat(style.paddingBottom) * scale || 0;
    const size = parseFloat(style.fontSize) * scale;
    const lineHeight = parseFloat(style.lineHeight) * scale || size * 1.2;
    return [round(rect.x + left), round(rect.y + top), round(Math.max(0, rect.width - left - right)), round(Math.max(0, rect.height - top - bottom)),
      round(size), round(lineHeight), style.textAlign, Number.parseInt(style.fontWeight, 10) || 400];
  }
  function lyricGeometry() {
    const packedRect = r => [r.x, r.y, r.width, r.height];
    const pills = lyricPills().map(({ node, box, clip }) => {
      const row = node.classList.contains('app-music-lyric-row');
      const kind = row ? 'row' : node.classList.contains('app-music-lyric-status') ? 'status' : node.classList.contains('app-music-lyric-translation') ? 'translation' : node.classList.contains('app-music-lyric-next') ? 'next' : 'line';
      return { box: packedRect(box), clip: packedRect(clip), kind, index: row ? Number(node.dataset.lyricIndex) || 0 : 0,
        radius: round((parseFloat(getComputedStyle(node).borderTopLeftRadius) || 0) * desktopScale()),
        primary: lyricTextGeometry(row ? node.firstElementChild : node),
        secondary: row ? lyricTextGeometry(node.querySelector('.app-music-lyric-row-translation')) : null };
    });
    const holes = [...document.querySelectorAll('#start-menu,#programs-menu,#context-menu,#tray-popup,#notification,.xp-popup')].filter(isShown).map(rectOf).filter(r => r.width && r.height).slice(0, 48);
    const anchor = lyricsOverlay?.isConnected ? lyricsOverlay.getBoundingClientRect() : null;
    const z = lyricsOverlay ? Number(getComputedStyle(lyricsOverlay).zIndex) || 0 : 0;
    for (const win of document.querySelectorAll('.xp-window')) {
      if (holes.length >= 48) break;
      if (isShown(win) && (Number(getComputedStyle(win).zIndex) || 0) >= z) holes.push(rectOf(win));
    }
    return { visible: nativeLyricsRenderer && pills.length > 0, revision: lyricsRevision, pills, holes: holes.map(packedRect),
      anchor: anchor ? [round(anchor.left), round(anchor.top)] : [0, 0] };
  }
  function cursorPoint() {
    if (typeof XP.cursorState === 'function') return XP.cursorState();
    const node = document.getElementById('virtual-cursor'), scale = Number(XP.scale) || 1;
    const x = parseFloat(node?.style.left), y = parseFloat(node?.style.top);
    return { x: round(Number.isFinite(x) ? x * scale : innerWidth / 2), y: round(Number.isFinite(y) ? y * scale : innerHeight / 2) };
  }
  function trackpadMode() { return XP.getSetting?.('inputMode', 'direct') === 'trackpad'; }
  function geometry(win, viewport) {
    const rect = rectOf(viewport), own = win.el || viewport.closest('.xp-window');
    const overlay = document.getElementById('session-overlay');
    const blocked = isShown(overlay) || [...document.querySelectorAll('.xp-window[aria-modal="true"]')].some(isShown);
    const visible = !!win && !win.minimized && isShown(own) && isShown(viewport) && !blocked && rect.width > 0 && rect.height > 0 && rect.x < innerWidth && rect.y < innerHeight && rect.x + rect.width > 0 && rect.y + rect.height > 0;
    const occluders = [], inputHoles = [];
    if (visible) {
      const z = Number(getComputedStyle(own).zIndex) || 0;
      const nodes = [...document.querySelectorAll('.xp-window')].filter(node => node !== own && isShown(node) && (Number(getComputedStyle(node).zIndex) || 0) >= z);
      nodes.push(...own.querySelectorAll('.resize-grip'));
      nodes.push(...document.querySelectorAll('#start-menu,#programs-menu,#context-menu,#tray-popup,#notification,#taskbar,.xp-popup'));
      const seen = new Set();
      for (const node of nodes) {
        if (seen.has(node) || !isShown(node)) continue;
        seen.add(node);
        const r = rectOf(node);
        if (!r.width || !r.height || !overlaps(rect, r)) continue;
        const x = Math.max(rect.x, r.x), y = Math.max(rect.y, r.y);
        occluders.push({ x: round(x), y: round(y), width: round(Math.min(rect.x + rect.width, r.x + r.width) - x), height: round(Math.min(rect.y + rect.height, r.y + r.height) - y) });
        if (occluders.length >= 48) break;
      }
      inputHoles.push(...lyricInputRegions(rect));
      for (const node of own.querySelectorAll('.resize-handle,.resize-grip')) {
        if (inputHoles.length >= 64) break;
        const clipped = isShown(node) && intersection(rect, rectOf(node));
        if (clipped) inputHoles.push(clipped);
      }
    }
    return { viewport: { width: innerWidth, height: innerHeight }, rect, occluders, inputHoles, lyrics: lyricGeometry(), visible, active: XP.activeWindow?.id === win?.id, trackpad: trackpadMode(), cursor: cursorPoint() };
  }

  function createNativeWindow() {
    const existing = XP.getWindow(OPEN_ID);
    if (existing) { existing.focus(); nativeWindow = existing; return existing; }
    const content = E('div', 'app-music-shell');
    const viewport = E('div', 'xp-native-viewport app-music-viewport');
    viewport.setAttribute('aria-label', tr('AnWind 音乐播放器', 'AnWind Music Player'));
    content.append(viewport);
    let destroyed = false, seq = 0, frame = 0, session = '', lastLayoutAt = 0, wasDragging = false;
    let win;
    const detach = () => {
      if (destroyed) return;
      destroyed = true;
      if (nativeWindow === win) closeDesktopLyrics();
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', scheduleLayout);
      window.removeEventListener('scroll', scheduleLayout, true);
      document.removeEventListener('xp:windowclosed', onWindowClosed);
      viewport.removeEventListener('xp:desktop-pointer', desktopPointer);
      window.removeEventListener('xp:music', nativeEvent);
      if (session) request(NATIVE, { action: 'detach', sessionId: session }).catch(() => {});
      if (nativeWindow === win) { nativeWindow = null; nativeSession = ''; nativeLyricsRenderer = false; lyricsRevision = 0; }
    };
    const layout = () => {
      if (destroyed || !session) return;
      const dragging = nativeLyricsRenderer && !!lyricsDrag;
      const now = performance.now();
      // Keep the native lease and changing lyric revisions alive during long holds.
      // A full layout carries the transformed DOM geometry, so it can reset the
      // native drag offset without moving the painted lyric.
      if (!dragging || !wasDragging || now - lastLayoutAt >= LYRICS_LAYOUT_INTERVAL_MS) {
        const geo = geometry(win, viewport);
        post('musicLayout', { sessionId: session, seq: ++seq, ...geo }).catch(() => {});
        lastLayoutAt = now;
      }
      wasDragging = dragging;
      frame = requestAnimationFrame(layout);
    };
    function scheduleLayout() {
      if (lyricsOverlay?.isConnected) applyLyricsMode(lyricsOverlay, lyricsOverlay.dataset.lyricMode === 'fullscreen');
      if (destroyed || frame) return;
      frame = requestAnimationFrame(() => { frame = 0; layout(); });
    }
    function desktopPointer(event) {
      const d = event.detail;
      if (destroyed || !session || !d || !['down','move','up','cancel','click','context','scroll'].includes(d.type)) return;
      event.stopPropagation();
      const action = d.type === 'context' ? 'click' : d.type;
      post('musicInput', { sessionId: session, action, x: Number(d.x) || 0, y: Number(d.y) || 0, pointerId: Number(d.pointerId) || 998, button: Number(d.button) || 0, buttons: Number(d.buttons) || 0, deltaY: Number(d.deltaY) || 0 }).catch(() => {});
    }
    function nativeEvent(event) {
      const d = event.detail;
      if (destroyed || !d || !session || d.sessionId !== session) return;
      if (d.event === 'focus') { win.focus(); XP.closeStartMenu?.(); XP.hideContextMenu?.(); }
      else if (d.event === 'open') openNativeMusic();
      else if (d.event === 'close') win.close();
      else if (d.event === 'fullscreen') win.setDesktopFullscreen(d.data?.fullscreen === true, { source: 'native' });
      else if (d.event === 'detached') closeDesktopLyrics();
      else if (d.event === 'lyrics' && d.sessionId === session) updateDesktopLyrics(d.data, session);
    }
    function onWindowClosed(event) { if (event.detail?.id === OPEN_ID) detach(); }
    viewport.addEventListener('xp:desktop-pointer', desktopPointer);
    window.addEventListener('xp:music', nativeEvent);
    window.addEventListener('resize', scheduleLayout);
    window.addEventListener('scroll', scheduleLayout, true);
    document.addEventListener('xp:windowclosed', onWindowClosed);
    win = XP.openWindow({ id: OPEN_ID, title: tr('AnWind 音乐', 'AnWind Music'), icon: 'anwindmusic', width: 880, height: 620, minWidth: 520, minHeight: 360,
      onDesktopFullscreenChanged: enabled => {
        if (!destroyed && session) post(NATIVE, { action: 'setFullscreen', sessionId: session, fullscreen: !!enabled }).catch(() => {});
      },
      content, onClose: () => { detach(); return true; } });
    nativeWindow = win;
    win.ready = request(NATIVE, { action: 'attach' }).then(result => {
      const attached = result.sessionId || result.state?.sessionId || '';
      if (destroyed) { if (attached) request(NATIVE, { action: 'detach', sessionId: attached }).catch(() => {}); return null; }
      if (!attached) throw new Error(tr('播放器连接失败。', 'Could not attach the music player.'));
      session = attached; nativeSession = session;
      nativeLyricsRenderer = result.nativeLyrics === true;
      frame = requestAnimationFrame(layout);
      return win;
    }).catch(error => {
      if (nativeWindow === win) { nativeWindow = null; nativeSession = ''; nativeLyricsRenderer = false; lyricsRevision = 0; }
      if (!destroyed) content.append(E('div', 'app-music-error', String(error.message || error)));
      return null;
    });
    return win;
  }

  function openNativeMusic() {
    const win = createNativeWindow();
    win.focus();
    return win;
  }

  const AUDIO_MIME_BY_EXTENSION = { mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', flac: 'audio/flac', wav: 'audio/wav', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', wma: 'audio/x-ms-wma' };
  function virtualAudioMime(name, ...candidates) {
    const declared = candidates.map(value => String(value || '').toLowerCase().split(';')[0]).find(value => value.startsWith('audio/'));
    if (declared) return declared;
    const extension = String(name || '').split('.').pop().toLowerCase();
    return AUDIO_MIME_BY_EXTENSION[extension] || '';
  }
  function dataUrlBlob(value, mime) {
    const raw = String(value || ''), match = /^data:([^;,]*)(;base64)?,(.*)$/is.exec(raw);
    if (!match) throw new Error(tr('本地音频数据无效。', 'Invalid local audio data.'));
    if (raw.length > 24 * 1024 * 1024) throw new Error(tr('虚拟音频文件太大，无法在桌面窗口播放。', 'This virtual audio file is too large for desktop playback.'));
    const headerType = String(match[1] || '').toLowerCase();
    const fallback = String(mime || '').toLowerCase();
    const type = (!headerType || headerType === 'application/octet-stream' || headerType === 'binary/octet-stream') && fallback.startsWith('audio/') ? fallback : (headerType || fallback || 'application/octet-stream');
    if (!type.startsWith('audio/')) throw new Error(tr('所选文件不是音频。', 'The selected file is not audio.'));
    if (match[2]) { const bin = atob(match[3]), bytes = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i); return new Blob([bytes], { type }); }
    return new Blob([decodeURIComponent(match[3])], { type });
  }
  function openVirtualAudioPreview(args) {
    const fileId = String(args.fileId || '');
    const node = XP.fs?.get(fileId);
    const name = node?.name || args.name || '';
    const mime = virtualAudioMime(name, node?.mime, args.mime);
    if (!node || node.type !== 'file' || !mime) throw new Error(tr('找不到可播放的虚拟音频文件。', 'No playable virtual audio file was found.'));
    const old = XP.getWindow('music-virtual-player'); if (old) { old.focus(); old.close(); }
    if (virtualObjectUrl) URL.revokeObjectURL(virtualObjectUrl);
    const box = E('div', 'app-music-virtual'), title = E('h3', '', name);
    const audio = E('audio', 'app-music-virtual-audio'); audio.controls = true; audio.preload = 'metadata';
    const status = E('p', 'app-music-virtual-status', tr('使用浏览器媒体控件播放虚拟桌面文件。', 'Play the virtual desktop file with browser media controls.'));
    box.append(title, audio, status);
    virtualObjectUrl = URL.createObjectURL(dataUrlBlob(XP.fs.read(fileId), mime)); virtualAudio = audio; audio.src = virtualObjectUrl;
    audio.addEventListener('error', () => { status.textContent = tr('WebView 无法解码此音频格式。', 'This audio format could not be decoded by WebView.'); });
    audio.addEventListener('play', () => { status.textContent = tr('正在播放：', 'Playing: ') + (node.name || ''); });
    virtualWindow = XP.openWindow({ id: 'music-virtual-player', title: tr('媒体播放器', 'Media Player'), icon: 'media', width: 580, height: 260, minWidth: 320, minHeight: 190, content: box, onClose: () => { audio.pause(); audio.removeAttribute('src'); audio.load(); if (virtualObjectUrl) URL.revokeObjectURL(virtualObjectUrl); virtualObjectUrl = null; virtualAudio = null; virtualWindow = null; return true; } });
    return virtualWindow;
  }

  async function openVirtualAudio(args) {
    if (!XP.nativeAvailable) return openVirtualAudioPreview(args);
    const fileId = String(args.fileId || ''), node = XP.fs?.get(fileId);
    const name = node?.name || args.name || '';
    const mime = virtualAudioMime(name, node?.mime, args.mime);
    if (!node || node.type !== 'file' || !mime.startsWith('audio/')) throw new Error(tr('找不到可播放的虚拟音频文件。', 'No playable virtual audio file was found.'));
    const raw = String(XP.fs.read(fileId) || ''), match = /^data:([^,]*);base64,([\s\S]*)$/i.exec(raw);
    if (!match) throw new Error(tr('虚拟音频数据格式无效。', 'Invalid virtual audio data.'));
    const dataBase64 = match[2].replace(/\s/g, '');
    if (!dataBase64 || dataBase64.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(dataBase64)) throw new Error(tr('虚拟音频数据格式无效。', 'Invalid virtual audio data.'));
    const padding = dataBase64.endsWith('==') ? 2 : dataBase64.endsWith('=') ? 1 : 0;
    const size = Math.floor(dataBase64.length * 3 / 4) - padding;
    if (size <= 0 || size > 16 * 1024 * 1024) throw new Error(tr('虚拟音频文件超过 16 MiB 播放上限。', 'Virtual audio exceeds the 16 MiB playback limit.'));
    const win = openNativeMusic(); win.focus(); await win.ready;
    if (!nativeSession) throw new Error(tr('播放器已关闭。', 'The music player was closed.'));
    return request('musicOpen', { sessionId: nativeSession, source: 'virtual', name, mime, size, dataBase64 });
  }

  XP.music = XP.music || {};
  XP.music.lyricInputRegions = lyricInputRegions;
  XP.music.beginTrackpadLyricsDrag = (clientX, clientY) => beginLyricsDrag(null, Number(clientX), Number(clientY));
  XP.music.moveTrackpadLyricsDragTo = moveTrackpadLyricsDragTo;
  XP.music.endTrackpadLyricsDrag = endTrackpadLyricsDrag;
  XP.music.open = async function (descriptor = {}) {
    if (descriptor.source === 'virtual') return openVirtualAudio(descriptor);
    if (descriptor.source !== 'storage') throw new Error(tr('不支持的音频来源。', 'Unsupported audio source.'));
    const win = openNativeMusic();
    await win.ready;
    if (!nativeSession) throw new Error(tr('播放器已关闭。', 'The music player was closed.'));
    return request('musicOpen', { sessionId: nativeSession, source: 'storage', session: String(descriptor.session || ''), entryId: String(descriptor.entryId || ''), name: String(descriptor.name || ''), mime: String(descriptor.mime || ''), size: Number(descriptor.size) || 0 });
  };
  XP.music.showKeyboard = () => request(NATIVE, { action: 'showKeyboard' });
  XP.music.focusInput = () => request(NATIVE, { action: 'focusInput' });
  XP.music.close = () => XP.getWindow(OPEN_ID)?.close();
  XP.music.setDesktopLyrics = enabled => {
    if (!nativeSession) return Promise.reject(new Error(tr('播放器已关闭。', 'The music player was closed.')));
    return request(NATIVE, { action: 'desktopLyrics', sessionId: nativeSession, enabled: !!enabled });
  };

  const previousLaunch = XP.launch;
  XP.launch = function (name, args) {
    const id = String(name || '').toLowerCase();
    if (['music', 'anwindmusic'].includes(id)) return openNativeMusic();
    return previousLaunch?.(name, args);
  };
  XP.extraPrograms = XP.extraPrograms || [];
  if (!XP.extraPrograms.some(item => item.app === 'music')) XP.extraPrograms.push({ app: 'music', icon: 'anwindmusic', label: () => tr('AnWind 音乐', 'AnWind Music'), group: '多媒体' });

  window.addEventListener('xp:music', event => {
    if (event.detail?.event === 'open') openNativeMusic();
  });
  window.addEventListener('pagehide', () => { if (virtualAudio) virtualAudio.pause(); });
})();
