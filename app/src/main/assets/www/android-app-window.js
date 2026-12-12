/* Dedicated Android app windows: native TextureView surfaces, DOM-owned XP chrome. */
(() => {
  'use strict';
  const XP = window.XP, E = XP.element, t = XP.t;
  const controllers = new Map();
  const request = (action, fields = {}) => XP.browserRequest('appWindow', { action, ...fields });
  const errorText = code => ({
    not_connected: t('尚未连接本机无线调试。先配对并连接，再点“重试”。', 'Connect this device with Wireless debugging, then Retry.'),
    connect_failed: t('无法恢复无线调试连接。打开无线调试检查新端口后重试。', 'Could not reconnect. Check the new Wireless debugging port and retry.'),
    no_saved_endpoint: t('首次使用需要配对并连接本机无线调试。', 'Pair and connect this device with Wireless debugging first.'),
    window_service_start_failed: t('未收到本机窗口服务。请确认连接的是运行 WinDroid 的这台手机，并重新连接。', 'The local window service did not respond. Connect the phone running WinDroid and retry.'),
    window_service_unavailable: t('窗口服务尚未启动，请重新连接后重试。', 'The window service is unavailable. Reconnect and retry.'),
    window_service_lost: t('本机窗口服务已停止。点“重试”重新启动。', 'The local window service stopped. Retry to restart it.'),
    window_no_frame: t('应用任务已启动，但尚未收到画面。点“重试”；部分应用或系统限制副屏显示。', 'The app task started, but no frame arrived. Retry; some apps or systems restrict secondary displays.'),
    display_create_failed: t('系统拒绝创建应用显示。请确认 Android 11+ 无线调试已连接。', 'The system refused the app display. Check Android 11+ Wireless debugging.'),
    task_not_on_display: t('系统未将应用任务放入此窗口。请关闭手机上的该应用后重试。', 'The system did not place the app task in this window. Close that app on the phone, then retry.'),
    app_not_launchable: t('找不到可启动的应用，请重新选择手机应用。', 'No launchable app was found. Select the app again.'),
    app_not_found: t('找不到可启动的应用，请重新选择手机应用。', 'No launchable app was found. Select the app again.'),
    pairing_required: t('配对身份未获系统认可，请在无线调试中重新配对。', 'The device rejected the saved pairing identity. Pair again in Wireless debugging.'),
    cancelled: t('操作已取消，可点“重试”重新连接。', 'Operation cancelled. Retry to reconnect.'),
    input_denied: t('系统拒绝此应用窗口的触控或按键输入。', 'The system denied touch or keyboard input for this app window.'),
    window_limit: t('最多同时打开 4 个手机应用窗口，请先关闭一个。', 'Close a phone window first; up to four can be open.'),
    input_injection_failed: t('系统拒绝此窗口的输入，请重新连接后重试。', 'The system rejected input to this window. Reconnect and retry.'),
    timeout: t('操作超时。请检查无线调试连接后点“重试”。', 'Operation timed out. Check Wireless debugging and Retry.'),
    unsupported: t('手机应用窗口需要 Android 安装版本。', 'Phone app windows require the installed Android app.')
  })[code] || t('应用窗口操作失败：', 'App window failed: ') + String(code || 'unknown');
  function open(target) {
    if (typeof target === 'string') target = { packageName: target };
    const packageName = String(target?.packageName || '');
    if (!/^[A-Za-z_][A-Za-z0-9_]*(\.[A-Za-z_][A-Za-z0-9_]*)*$/.test(packageName)) throw new Error(t('请输入有效应用包名。', 'Enter a valid app package name.'));
    const key = 'android-app-' + packageName, prior = controllers.get(key);
    if (prior) { prior.win.focus(); return prior.win; }
    const root = E('div', 'android-window-app');
    const status = E('div', 'android-window-accessible-status'); status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite'); status.setAttribute('aria-atomic', 'true');
    status.textContent = t('正在准备手机应用窗口…', 'Preparing the phone app window…');
    const slot = E('div', 'android-window-slot xp-native-viewport'), hint = E('div', 'android-window-hint');
    const diagnostic = E('details', 'android-window-diagnostic'), detail = E('pre'); diagnostic.append(E('summary', '', t('诊断信息', 'Diagnostic details')), detail); diagnostic.hidden = true; root.append(status, diagnostic);
    slot.tabIndex = 0; slot.setAttribute('aria-label', t('手机应用画面', 'Phone app display')); slot.append(hint); hint.setAttribute('aria-hidden', 'true');
    root.append(slot);
    let win, sessionId = '', closed = false, state = null, frame = 0, heartbeat = 0, seq = 0, lastLayout = '', lastSent = 0, starting = null, lastMove = null, pointer = false;
    function report(error) {
      if (closed) return;
      const text = errorText(error?.code || error?.message || error);
      status.textContent = text; hint.textContent = text; hint.hidden = false;
      root.dataset.state = 'error';
    }
    function accept(next) {
      if (closed || !next || next.sessionId !== sessionId) return;
      const previousAspect = state?.width / state?.height;
      state = next;
      if (next.rotating) { pointer = false; lastMove = null; }
      const aspect = Number(next.width) / Number(next.height);
      if (Number.isFinite(aspect) && aspect > 0 && aspect !== previousAspect) win?.setContentAspect(aspect);
      const messages = {
        waiting_layout: t('正在准备窗口显示区域…', 'Preparing the app display…'),
        checking_connection: t('正在验证无线调试连接…', 'Verifying the Wireless debugging connection…'),
        reconnecting: t('正在重新发现并连接无线调试…', 'Discovering and reconnecting to Wireless debugging…'),
        preparing: t('正在准备本机窗口服务…', 'Preparing the local window service…'),
        daemon_starting: t('正在启动本机窗口服务…', 'Starting the local window service…'),
        connecting: t('正在准备本机窗口服务…', 'Preparing the local window service…'),
        launching: t('正在将应用启动到独立显示…', 'Launching the app on its own display…'),
        waiting_frame: t('任务位置已确认，正在等待应用画面…', 'App task verified; waiting for its first frame…'),
        ready: t('应用已在此窗口运行', 'App running in this window')
      };
      if (next.error) { detail.textContent = String(next.detail || next.error); diagnostic.hidden = false; report({ code: next.error }); return; }
      diagnostic.hidden = true;
      const ready = next.status === 'ready' && next.taskVerified && next.firstFrame;
      root.dataset.state = ready ? 'ready' : next.status;
      status.textContent = messages[next.status] || messages.waiting_layout;
      hint.hidden = ready; hint.textContent = status.textContent;
      layout(true);
    }
    async function start() {
      if (closed || starting) return starting;
      starting = (async () => {
        if (sessionId) { accept(await request('retry', { sessionId })); layout(true); return; }
        status.textContent = t('正在准备手机应用窗口…', 'Preparing the phone app window…'); hint.textContent = status.textContent; hint.hidden = false;
        const next = await request('attach', { packageName, activityName: String(target.activityName || '') });
        if (closed) { if (next?.sessionId) request('detach', { sessionId: next.sessionId }).catch(() => {}); return; }
        if (!next?.sessionId) throw new Error('window_service_unavailable');
        sessionId = next.sessionId; root.dataset.appSessionId = sessionId; XP.syncDesktopInput?.(); accept(next); layout(true);
      })().catch(report).finally(() => { starting = null; });
      return starting;
    }
    async function action(name) {
      if (!sessionId || closed) return;
      accept(await request(name, { sessionId }));
    }
    function menuItems() {
      const busy = !!starting || state?.rotating || ['connecting', 'checking_connection', 'reconnecting', 'preparing', 'daemon_starting', 'launching', 'waiting_layout', 'waiting_frame'].includes(state?.status);
      return [
        { label: t('返回', 'Back'), disabled: !state?.taskVerified, action: () => action('back').catch(report) },
        { label: t('旋转显示', 'Rotate display'), disabled: !state?.taskVerified || busy, action: () => action('rotate').catch(report) },
        { separator: true },
        { label: t('重试', 'Retry'), disabled: busy, action: () => start().catch(report) },
        { label: t('键盘', 'Keyboard'), action: () => XP.browserRequest('desktopInput', { action: 'showKeyboard' }).catch(report) },
        { label: t('无线调试…', 'Wireless debugging…'), action: () => XP.wirelessDebug?.open() }
      ];
    }
    function shown(node) {
      if (!node?.isConnected || node.hidden || node.closest('[hidden]')) return false;
      const s = getComputedStyle(node); return s.display !== 'none' && s.visibility !== 'hidden' && s.visibility !== 'collapse' && Number(s.opacity) !== 0;
    }
    function rect(node) { const r = node.getBoundingClientRect(); return { x: r.left, y: r.top, width: r.width, height: r.height }; }
    function post(type, fields) { try { if (XP.browserPost) XP.browserPost(type, fields); else XP.browserRequest(type, fields).catch(() => {}); } catch {} }
    function layout(force = false) {
      if (!sessionId || closed || !win?.el?.isConnected) return;
      const r = rect(slot), own = win.el;
      const blocked = shown(document.getElementById('session-overlay')) || [...document.querySelectorAll('.xp-window[aria-modal="true"]')].some(shown);
      const visible = !win.minimized && !blocked && shown(own) && shown(slot) && r.width > 1 && r.height > 1 && r.x < innerWidth && r.y < innerHeight && r.x + r.width > 0 && r.y + r.height > 0;
      const occluders = [], inputHoles = [];
      if (visible) {
        const z = Number(getComputedStyle(own).zIndex) || 0;
        const windows = [...document.querySelectorAll('.xp-window')].filter(n => n !== own && shown(n) && (Number(getComputedStyle(n).zIndex) || 0) >= z);
        windows.push(...own.querySelectorAll('.resize-grip'), ...document.querySelectorAll('#start-menu,#programs-menu,#context-menu,#tray-popup,#notification,#taskbar,.xp-popup'));
        const collect = (nodes, into) => { for (const node of new Set(nodes)) { if (!shown(node)) continue; const q = rect(node), x = Math.max(q.x, r.x), y = Math.max(q.y, r.y), right = Math.min(q.x + q.width, r.x + r.width), bottom = Math.min(q.y + q.height, r.y + r.height); if (right > x && bottom > y) into.push({ x, y, width: right - x, height: bottom - y }); if (into.length >= 48) break; } };
        collect(windows, occluders); collect(own.querySelectorAll('.resize-handle,.resize-grip'), inputHoles);
        inputHoles.push(...(XP.music?.lyricInputRegions?.(r) || []).slice(0, 12));
      }
      const cursor = XP.cursorState?.() || { x: 0, y: 0, visible: false };
      const payload = { sessionId, viewport: { width: innerWidth, height: innerHeight }, rect: r, occluders, inputHoles, visible, trackpad: XP.getSetting?.('inputMode', 'direct') === 'trackpad', cursor };
      const signature = JSON.stringify(payload), now = performance.now();
      if (force || signature !== lastLayout || now - lastSent > 1500) {
        lastLayout = signature; lastSent = now;
        post('appWindowLayout', { ...payload, seq: ++seq });
      }
    }
    function sendInput(name, point, fields = {}) {
      if (!sessionId || closed || state?.rotating || !state?.taskVerified || !Number.isFinite(point?.x) || !Number.isFinite(point?.y)) return;
      post('appWindowInput', { sessionId, action: name, x: point.x, y: point.y, ...fields });
    }
    function flushMove() { if (lastMove) { sendInput('move', lastMove); lastMove = null; } }
    function pointerInput(name, point, extra = {}) {
      if (name === 'down') pointer = true;
      if (name === 'move') { if (pointer) lastMove = point; return; }
      if (name === 'up' || name === 'cancel') { if (!pointer) return; flushMove(); pointer = false; }
      sendInput(name, point, extra);
    }
    function desktopPointer(event) {
      const d = event.detail; if (!d) return;
      event.stopPropagation(); pointerInput(d.type, d, { deltaY: Number(d.deltaY) || 0 });
    }
    function mouse(event) {
      if (event.pointerType === 'touch') return; // Native host receives direct touch; DOM handles trackpad mode.
      const point = { x: event.clientX, y: event.clientY };
      const name = { pointerdown: 'down', pointerup: 'up', pointercancel: 'cancel', pointermove: 'move', contextmenu: 'context', wheel: 'scroll' }[event.type];
      if (!name) return;
      if (name === 'down') { win.focus(); try { slot.setPointerCapture(event.pointerId); } catch {} }
      event.preventDefault(); pointerInput(name, point, { deltaY: event.deltaY || 0 });
    }
    const nativeEvent = event => {
      const d = event.detail; if (closed || d?.sessionId !== sessionId) return;
      if (d.event === 'focus') { win.focus(); XP.closeStartMenu?.(); XP.hideContextMenu?.(); }
      else if (d.event === 'state') accept(d.state);
    };
    slot.addEventListener('xp:desktop-pointer', desktopPointer);
    for (const type of ['pointerdown', 'pointerup', 'pointermove', 'pointercancel', 'wheel', 'contextmenu']) slot.addEventListener(type, mouse, { passive: false });
    window.addEventListener('xp:appwindow', nativeEvent);
    win = XP.openWindow({ id: key, title: String(target.label || packageName), icon: target.icon || 'network', width: 430, height: 750, minWidth: 260, minHeight: 300, contentAspect: 720 / 1280, windowMenuItems: menuItems, content: root,
      onBack() { if (state?.taskVerified) { action('back').catch(report); return true; } return false; },
      onClose() { closed = true; cancelAnimationFrame(frame); clearTimeout(heartbeat); controllers.delete(key); window.removeEventListener('xp:appwindow', nativeEvent); if (sessionId) request('detach', { sessionId }).catch(() => {}); }
    });
    controllers.set(key, { win });
    function tick() { if (closed) return; layout(); flushMove(); frame = requestAnimationFrame(tick); }
    frame = requestAnimationFrame(tick);
    // A finite UI deadline exposes recovery controls even if the native process stops responding.
    heartbeat = setTimeout(() => { if (!closed && root.dataset.state !== 'ready') report({ code: 'timeout' }); }, 70000);
    start();
    return win;
  }
  XP.appWindows = { open, errorText };
})();
