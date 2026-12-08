/* Embedded remote browser: native content follows a DOM-owned XP window. */
(function () {
  'use strict';
  function create({ win, viewport, onState = () => {}, onError = () => {} }) {
    const XP = window.XP;
    let sessionId = '', state = null, destroyed = false, frame = 0, seq = 0;
    let lastLayout = '', pendingLayout = null, layoutBusy = false, layoutVisible = false;
    let pendingMove = null, moveBusy = false, pendingScroll = null, scrollBusy = false;
    const activePointers = new Map();
    const request = (type, fields) => typeof XP.browserRequest === 'function'
      ? Promise.resolve().then(() => XP.browserRequest(type, fields))
      : Promise.reject(new Error('Embedded browser bridge unavailable'));
    const post = (type, fields) => {
      if (typeof XP.browserPost !== 'function') return request(type, fields);
      try { XP.browserPost(type, fields); return Promise.resolve(); }
      catch (error) { return Promise.reject(error); }
    };
    const report = error => { if (!destroyed) onError(error instanceof Error ? error : new Error(String(error || 'Browser unavailable'))); };
    function accept(result) {
      const next = result?.state || result;
      if (destroyed || !next || !Array.isArray(next.tabs) || typeof next.sessionId !== 'string') return;
      if (sessionId && next.sessionId !== sessionId) return;
      sessionId = next.sessionId;
      state = next;
      onState(next);
    }
    const ready = request('browser', { action: 'attach', language: XP.lang || 'zh-CN' }).then(result => {
      const attached = result?.state || result;
      if (destroyed) {
        if (attached?.sessionId) request('browser', { action: 'detach', sessionId: attached.sessionId }).catch(() => {});
        return null;
      }
      accept(result);
      if (!sessionId) throw new Error('Invalid embedded browser session');
      return state;
    });
    // Consumers can await ready; this handler also handles a host created only for its home page.
    ready.catch(report);
    function action(name, fields = {}) {
      return ready.then(() => {
        if (destroyed || !sessionId) return null;
        return request('browser', { ...fields, action: name, sessionId }).then(result => {
          if (name !== 'saved') accept(result);
          return result;
        });
      }).catch(error => { report(error); return null; });
    }
    function isShown(node) {
      if (!node?.isConnected || node.hidden || node.closest('[hidden]')) return false;
      const style = getComputedStyle(node);
      return style.display !== 'none' && style.visibility !== 'hidden' && style.visibility !== 'collapse' && Number(style.opacity) !== 0;
    }
    const rectOf = node => {
      const r = node.getBoundingClientRect();
      return { x: round(r.left), y: round(r.top), width: round(Math.max(0, r.width)), height: round(Math.max(0, r.height)) };
    };
    const round = value => Math.round(value * 100) / 100;
    const overlaps = (a, b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
    function cursorPoint() {
      if(typeof XP.cursorState==='function')return XP.cursorState();
      const node = document.getElementById('virtual-cursor');
      const x = parseFloat(node?.style.left), y = parseFloat(node?.style.top), scale = Number(XP.scale) || 1;
      if (Number.isFinite(x) && Number.isFinite(y)) return { x: round(x * scale), y: round(y * scale) };
      const r = node?.getBoundingClientRect();
      return { x: round(r ? r.left + r.width / 2 : 0), y: round(r ? r.top + r.height / 2 : 0) };
    }
    function trackpadMode() { return XP.getSetting?.('inputMode', 'direct') === 'trackpad'; }
    function currentTab() { return state?.tabs?.find(tab => String(tab.id) === String(state.activeTabId)); }
    function nativeContentActive() { return state?.mode === 'reference' || currentTab()?.home === false; }
    function geometry() {
      const rect = rectOf(viewport), own = win.el || viewport.closest('.xp-window');
      const overlay = document.getElementById('session-overlay');
      const blocked = isShown(overlay) || [...document.querySelectorAll('.xp-window[aria-modal="true"]')].some(isShown);
      const visible = !destroyed && !win.minimized && isShown(own) && isShown(viewport) && !blocked && nativeContentActive() && rect.width > 0 && rect.height > 0 && rect.x < innerWidth && rect.y < innerHeight && rect.x + rect.width > 0 && rect.y + rect.height > 0;
      const occluders = [], inputHoles = [];
      if (visible) {
        const z = Number(getComputedStyle(own).zIndex) || 0;
        const nodes = [...document.querySelectorAll('.xp-window')].filter(node => node !== own && isShown(node) && (Number(getComputedStyle(node).zIndex) || 0) >= z);
        // Transparent edge handles reserve input for resizing, but must not punch
        // white strips through the native tab bar, address bar or page rendering.
        // Only the painted bottom-right grip also needs a visual cutout.
        const resizeNodes = [...own.querySelectorAll('.resize-handle,.resize-grip')];
        nodes.push(...own.querySelectorAll('.resize-grip'));
        nodes.push(...document.querySelectorAll('#start-menu,#programs-menu,#context-menu,#tray-popup,#notification,#taskbar,.xp-popup'));
        function collect(source, target) {
          const seen = new Set();
          for (const node of source) {
            if (seen.has(node) || !isShown(node)) continue;
            seen.add(node);
            const r = rectOf(node);
            if (!r.width || !r.height || !overlaps(rect, r)) continue;
            // Clip both kinds of regions to the content slot and bound the payload.
            const x = Math.max(rect.x, r.x), y = Math.max(rect.y, r.y);
            target.push({ x: round(x), y: round(y), width: round(Math.min(rect.x + rect.width, r.x + r.width) - x), height: round(Math.min(rect.y + rect.height, r.y + r.height) - y) });
            if (target.length >= 48) break;
          }
        }
        collect(nodes, occluders);
        inputHoles.push(...(XP.music?.lyricInputRegions?.(rect) || []));
        collect(resizeNodes, inputHoles);
      }
      return { viewport: { width: innerWidth, height: innerHeight }, rect, occluders, inputHoles, visible, active: XP.activeWindow?.id === win?.id, fullscreen: !!win.desktopFullscreen, trackpad: trackpadMode(), cursor: cursorPoint() };
    }
    function flushLayout() {
      if (layoutBusy || !pendingLayout || !sessionId || destroyed) return;
      const layout = pendingLayout;
      pendingLayout = null;
      layoutBusy = true;
      post('browserLayout', { sessionId, seq: ++seq, ...layout }).catch(() => {}).finally(() => {
        layoutBusy = false;
        flushLayout();
      });
    }
    function hit(point) {
      const target = document.elementFromPoint(point.x, point.y);
      return target === viewport || viewport.contains(target);
    }
    function cancelPointer(pointerId, point = activePointers.get(pointerId)) {
      if (!point || !activePointers.has(pointerId)) return;
      activePointers.delete(pointerId);
      if (pendingMove?.pointerId === pointerId) pendingMove = null;
      post('browserInput', { sessionId, action: 'cancel', x: point.x, y: point.y, pointerId, buttons: 0 }).catch(() => {});
    }
    function cancelActivePointers() {
      pendingMove = null;
      for (const [pointerId, point] of activePointers) cancelPointer(pointerId, point);
    }
    function input(name, point, extra = {}) {
      const pointerId = Number.isFinite(Number(extra.pointerId)) ? Number(extra.pointerId) : 999;
      const tracked = activePointers.has(pointerId), ending = name === 'up' || name === 'cancel';
      if (!sessionId || destroyed || (ending && !tracked)) return;
      if (!ending && (!layoutVisible || !nativeContentActive() || (!tracked && !hit(point)))) return;
      const fields = { sessionId, action: name, x: point.x, y: point.y, ...extra, pointerId };
      if (name === 'down') activePointers.set(pointerId, { x: point.x, y: point.y });
      else if (tracked && name === 'move') activePointers.set(pointerId, { x: point.x, y: point.y });
      if (name === 'move') { pendingMove = fields; return; }
      if (name === 'scroll') {
        pendingScroll = { ...fields, deltaY: fields.deltaY + (pendingScroll?.deltaY || 0) };
        return;
      }
      // Preserve stream order when the release arrives between animation frames.
      if (pendingMove) {
        const move = pendingMove; pendingMove = null;
        if (activePointers.has(move.pointerId) || hit(move)) post('browserInput', move).catch(() => {});
      }
      post('browserInput', fields).catch(() => {});
      if (ending) activePointers.delete(pointerId);
    }
    function flushInput() {
      if (!layoutVisible || !nativeContentActive()) { pendingMove = pendingScroll = null; return; }
      if (!moveBusy && pendingMove) {
        const move = pendingMove; pendingMove = null; moveBusy = true;
        if (activePointers.has(move.pointerId) || hit(move)) post('browserInput', move).catch(() => {}).finally(() => { moveBusy = false; });
        else moveBusy = false;
      }
      if (!scrollBusy && pendingScroll) {
        const scroll = pendingScroll; pendingScroll = null; scrollBusy = true;
        if (hit(scroll)) post('browserInput', scroll).catch(() => {}).finally(() => { scrollBusy = false; });
        else scrollBusy = false;
      }
    }
    function tick() {
      if (destroyed) return;
      if (!viewport.isConnected || !win.el?.isConnected) { destroy(); return; }
      if (sessionId) {
        const layout = geometry(), signature = JSON.stringify(layout);
        if (layoutVisible && !layout.visible) cancelActivePointers();
        else if (layout.visible && (layout.occluders.length || layout.inputHoles.length)) {
          for (const [pointerId, point] of activePointers) {
            if ([...layout.occluders, ...layout.inputHoles].some(rect => point.x >= rect.x && point.x < rect.x + rect.width && point.y >= rect.y && point.y < rect.y + rect.height)) cancelPointer(pointerId, point);
          }
        }
        layoutVisible = layout.visible;
        if (signature !== lastLayout) { lastLayout = signature; pendingLayout = layout; flushLayout(); }
        flushInput();
      }
      frame = requestAnimationFrame(tick);
    }
    function eventInput(event) {
      if (!nativeContentActive() || event.pointerType === 'touch') return;
      const point = { x: event.clientX, y: event.clientY };
      if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) return;
      const pointerId = Number(event.pointerId), tracked = Number.isFinite(pointerId) && activePointers.has(pointerId);
      // A desktop stream can end over this viewport without starting here.
      // Leave its terminal event available to the original drag/capture cleanup.
      if ((event.type === 'pointerup' || event.type === 'pointercancel') && !tracked) return;
      // A stream belongs to its original surface. Coordinates alone must not let
      // the browser steal a resize handle's release after that handle moves.
      const fromViewport = event.target === viewport || viewport.contains(event.target);
      if ((!fromViewport && !tracked) || (!hit(point) && !tracked)) return;
      event.preventDefault(); event.stopImmediatePropagation();
      if (event.type === 'pointerdown') input('down', point, { button: event.button, buttons: event.buttons, pointerId: event.pointerId });
      else if (event.type === 'pointerup') input('up', point, { button: event.button, buttons: event.buttons, pointerId: event.pointerId });
      else if (event.type === 'pointercancel') input('cancel', point, { buttons: 0, pointerId: event.pointerId });
      else if (event.type === 'click' && event.detail === 0) input('click', point);
      else if (event.type === 'contextmenu') input('context', point);
      else if (event.type === 'wheel') input('scroll', point, { deltaY: event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? viewport.clientHeight : 1) });
      else if (event.type === 'pointermove') input('move', point, { button: event.button, buttons: event.buttons, pointerId: event.pointerId });
    }
    function desktopInput(event){
      const d=event.detail;if(!d)return;
      const action={down:'down',move:'move',up:'up',cancel:'cancel',click:'click',context:'context',scroll:'scroll'}[d.type];if(!action)return;
      event.stopPropagation();
      input(action,d,{pointerId:998,button:Number(d.button)||0,buttons:Number(d.buttons)||0,deltaY:Number(d.deltaY)||0});
    }
    viewport.addEventListener('xp:desktop-pointer',desktopInput);
    function nativeEvent(event) {
      const detail = event.detail;
      if (destroyed || !detail || detail.sessionId !== sessionId) return;
      if (detail.event === 'state') accept(detail.state);
      else if (detail.event === 'close') win.close();
      else if (detail.event === 'focus') {
        win.focus(); XP.closeStartMenu?.(); XP.hideContextMenu?.();
        const tray = document.getElementById('tray-popup'); if (tray) tray.hidden = true;
      } else if (detail.event === 'fullscreen') win.setDesktopFullscreen?.(detail.message === 'true', { source: 'native' });
      else if (detail.event === 'error') report(new Error(String(detail.message || 'Browser unavailable')));
    }
    function destroy() {
      if (destroyed) return;
      cancelActivePointers();
      destroyed = true;
      cancelAnimationFrame(frame);
      window.removeEventListener('xp:browser', nativeEvent);
      viewport.removeEventListener('xp:desktop-pointer',desktopInput);
      window.removeEventListener('pagehide', destroy);
      for (const type of ['click', 'contextmenu', 'wheel', 'pointerdown']) viewport.removeEventListener(type, eventInput, true);
      for (const type of ['pointermove','pointerup','pointercancel']) window.removeEventListener(type,eventInput,true);
      pendingLayout = null;
      if (sessionId) request('browser', { action: 'detach', sessionId }).catch(() => {});
    }
    window.addEventListener('xp:browser', nativeEvent);
    window.addEventListener('pagehide', destroy);
    for (const type of ['click', 'contextmenu', 'wheel', 'pointerdown']) viewport.addEventListener(type, eventInput, { capture: true, passive: false });
    for (const type of ['pointermove','pointerup','pointercancel']) window.addEventListener(type,eventInput,{capture:true,passive:false});
    frame = requestAnimationFrame(tick);
    return { ready, action, destroy, get state() { return state; }, get sessionId() { return sessionId; } };
  }
  window.XPBrowserHost = { create };
})();
