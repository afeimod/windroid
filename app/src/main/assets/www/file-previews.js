/* Bounded, lazy file thumbnails. Only trusted storage IDs or local file data are accepted. */
(() => {
  'use strict';
  const XP = window.XP, EDGE = 160, MAX_CACHE_BYTES = 4 * 1024 * 1024, MAX_CACHE_ITEMS = 96;
  const cache = new Map(), queue = [];
  let cacheBytes = 0, running = 0;
  function kindOf(file) {
    if (!file || file.kind === 'directory' || file.type === 'folder' || file.target) return null;
    if (/\.(exe|dll)$/i.test(file.name || '') && file.session && file.entryId) return 'executable';
    if (XP.fileKind) { const kind = XP.fileKind(file); return ['image', 'video', 'audio', 'document'].includes(kind) ? kind : null; }
    const mime = XP.fileMime?.(file.name, file.mime) || file.mime || '';
    if (mime.startsWith('image/')) return 'image';
    if (mime.startsWith('video/')) return 'video';
    if (mime.startsWith('audio/')) return 'audio';
    if (mime === 'application/pdf' || /\.pdf$/i.test(file.name || '')) return 'document';
    return null;
  }
  function remember(key, result, content) {
    if (!result?.url || result.url.length > 160 * 1024) return;
    const bytes = (result.url.length + (typeof content === 'string' ? content.length : 0)) * 2;
    if (bytes > MAX_CACHE_BYTES) return;
    const old = cache.get(key); if (old) { cacheBytes -= old.bytes; cache.delete(key); }
    const record = { result, content, bytes };
    cache.set(key, record); cacheBytes += record.bytes;
    while (cache.size > MAX_CACHE_ITEMS || cacheBytes > MAX_CACHE_BYTES) {
      const oldest = cache.keys().next().value, value = cache.get(oldest);
      cache.delete(oldest); cacheBytes -= value.bytes;
    }
  }
  function cached(key, content) {
    const record = cache.get(key); if (!record || record.content !== content) return null;
    cache.delete(key); cache.set(key, record); return record.result;
  }
  function pump() {
    while (running < 2 && queue.length) {
      const job = queue.shift(); if (!job.valid()) { job.resolve(null); continue; }
      running++;
      Promise.resolve().then(job.run).catch(() => null).then(job.resolve).finally(() => { running--; pump(); });
    }
  }
  function schedule(run, valid) { return new Promise(resolve => { queue.push({ run, valid, resolve }); pump(); }); }
  function abortError() { return new DOMException('Preview cancelled', 'AbortError'); }
  function localRaster(content, kind, signal) {
    return new Promise((resolve, reject) => {
      if (signal.aborted) { reject(abortError()); return; }
      if (typeof content !== 'string' || content.length > 6 * 1024 * 1024 ||
          !(kind === 'image' ? /^data:image\//i : /^data:video\//i).test(content)) { resolve(null); return; }
      let media, objectUrl = null, settled = false, timer;
      const cleanup = () => {
        clearTimeout(timer); signal.removeEventListener('abort', cancel);
        if (media instanceof HTMLVideoElement) { media.pause(); media.removeAttribute('src'); media.load(); }
        else if (media) media.removeAttribute('src');
        if (objectUrl) URL.revokeObjectURL(objectUrl);
      };
      const finish = result => { if (settled) return; settled = true; cleanup(); resolve(result); };
      const cancel = () => { if (settled) return; settled = true; cleanup(); reject(abortError()); };
      const capture = () => {
        if (settled || signal.aborted) return;
        const width = kind === 'image' ? media.naturalWidth : media.videoWidth;
        const height = kind === 'image' ? media.naturalHeight : media.videoHeight;
        if (!(width > 0 && height > 0) || width * height > 100000000) { finish(null); return; }
        try {
          const ratio = Math.min(1, EDGE / Math.max(width, height)), canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(width * ratio)); canvas.height = Math.max(1, Math.round(height * ratio));
          const context = canvas.getContext('2d'); if (!context) { finish(null); return; }
          context.fillStyle = '#fff'; context.fillRect(0, 0, canvas.width, canvas.height); context.drawImage(media, 0, 0, canvas.width, canvas.height);
          finish({ url: canvas.toDataURL('image/jpeg', .82), kind, width: canvas.width, height: canvas.height });
        } catch (_) { finish(null); }
      };
      signal.addEventListener('abort', cancel, { once: true });
      timer = setTimeout(() => finish(null), 6000);
      if (kind === 'image') { media = new Image(); media.onload = capture; media.onerror = () => finish(null); media.src = content; }
      else {
        try {
          const match = /^data:([^;,]+)(;base64)?,([\s\S]*)$/i.exec(content); if (!match) { finish(null); return; }
          const raw = match[2] ? atob(match[3]) : decodeURIComponent(match[3]), bytes = new Uint8Array(raw.length);
          for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
          objectUrl = URL.createObjectURL(new Blob([bytes], { type: match[1] }));
          media = document.createElement('video'); media.muted = true; media.playsInline = true; media.preload = 'auto';
          media.onloadeddata = capture; media.onerror = () => finish(null); media.src = objectUrl; media.load();
        } catch (_) { finish(null); }
      }
    });
  }
  async function nativeRaster(file) {
    const data = await (file.pickerToken
      ? XP.browserRequest('desktopPicker', { action: 'thumbnail', token: file.pickerToken, id: file.entryId, maxEdge: EDGE })
      : XP.browserRequest('desktopMedia', { action: 'thumbnail', session: file.session, id: file.entryId, maxEdge: EDGE }));
    if (!data?.available || data.encoding !== 'base64' || data.mime !== 'image/jpeg' ||
        typeof data.base64 !== 'string' || !data.base64.length || data.base64.length > 132000 ||
        !/^[A-Za-z0-9+/]+={0,2}$/.test(data.base64) || !(data.width > 0 && data.width <= 256 && data.height > 0 && data.height <= 256)) return null;
    return { url: 'data:image/jpeg;base64,' + data.base64, kind: kindOf(file), width: data.width, height: data.height };
  }
  function createScope(root) {
    let generation = 0, disposed = false;
    const pending = new Map(), controllers = new Set();
    const observer = typeof IntersectionObserver === 'function' ? new IntersectionObserver(records => {
      for (const record of records) if (record.isIntersecting) { observer.unobserve(record.target); const start = pending.get(record.target); pending.delete(record.target); start?.(); }
    }, { root, rootMargin: '120px 0px', threshold: .01 }) : null;
    function attach(image, file) {
      const kind = kindOf(file); if (!kind || disposed || !image?.parentNode) return;
      const version = generation, parent = image.parentNode, slot = document.createElement('span');
      slot.className = 'file-preview-slot'; slot.dataset.previewKind = kind; slot.dataset.previewState = 'pending';
      image.replaceWith(slot); slot.append(image); parent.classList.add('has-file-preview');
      const valid = () => !disposed && generation === version && slot.isConnected;
      const start = async () => {
        if (!valid()) return;
        const local = file.fileId ? XP.fs?.get(file.fileId) : null, content = local?.content, native = !!(file.session || file.pickerToken);
        const key = native ? JSON.stringify([file.pickerToken ? 'picker' : 'storage', file.pickerToken || file.session, file.entryId, file.name, file.mime, file.modified ?? null, file.size ?? null]) : JSON.stringify(['local', file.fileId, local?.modified, local?.name, local?.mime, content?.length]);
        const canCache = !native || (file.modified !== null && file.modified !== undefined);
        let result = canCache ? cached(key, content) : null;
        const controller = new AbortController(); controllers.add(controller);
        try {
          if (!result) result = await schedule(() => kind === 'executable' ? XP.loadPeIcon?.(file) : native ? nativeRaster(file) : ['image', 'video'].includes(kind) ? localRaster(content, kind, controller.signal) : null, valid);
          if (!valid() || controller.signal.aborted) return;
          if (!result) { slot.dataset.previewState = 'unavailable'; slot.title = XP.t('暂无缩略图，双击打开文件','No thumbnail available; double-click to open'); return; }
          image.onload = () => { if (valid()) { if (canCache) remember(key, result, content); slot.classList.add('ready'); slot.dataset.previewState = 'ready'; } };
          image.onerror = () => { if (valid()) { slot.classList.remove('ready'); slot.dataset.previewState = 'unavailable'; image.onerror = null; image.onload = null; image.src = fallback; } };
          const fallback = image.src; image.src = result.url;
          if (kind === 'video' || kind === 'audio') { const badge = document.createElement('span'); badge.className = 'file-preview-badge'; badge.setAttribute('aria-hidden', 'true'); badge.textContent = kind === 'video' ? '▶' : '♪'; slot.append(badge); }
        } catch (_) { if (valid()) slot.dataset.previewState = 'unavailable'; }
        finally { controllers.delete(controller); }
      };
      pending.set(slot, start); if (observer) observer.observe(slot); else requestAnimationFrame(checkVisible);
    }
    function checkVisible() {
      if (disposed) return;
      const bounds = root.getBoundingClientRect();
      for (const [slot, start] of pending) { const r = slot.getBoundingClientRect(); if (r.width && r.height && r.bottom >= bounds.top - 120 && r.top <= bounds.bottom + 120 && r.right >= bounds.left && r.left <= bounds.right) { pending.delete(slot); start(); } }
    }
    if (!observer) root.addEventListener('scroll', checkVisible, { passive: true });
    function reset() { generation++; observer?.disconnect(); pending.clear(); for (const controller of controllers) controller.abort(); controllers.clear(); pump(); }
    function dispose() { reset(); disposed = true; root.removeEventListener('scroll', checkVisible); }
    return { attach, reset, dispose };
  }
  XP.filePreviews = { createScope, kindOf };
})();
