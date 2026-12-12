import { test, expect } from '@playwright/test';
const windowFor = page => page.locator('.xp-window[data-window-id="wireless-debug"]');
const phoneWindow = (page, pkg) => page.locator(`.xp-window[data-window-id="android-app-${pkg}"]`);

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('winoid.setting.welcomed', 'true');
    Object.assign(window, { debugCalls: [], debugConnected: false, debugPaired: false, debugCanReconnect: false, debugIdentitySaved: false, debugPairedHost: '', debugLastHost: '', debugLastPort: 0, debugWindows: {}, debugAutoFrame: true, debugHeld: null, debugLate: null });
    window.appState = (id, fields) => {
      const state = Object.assign(debugWindows[id], fields);
      dispatchEvent(new CustomEvent('xp:appwindow', { detail: { event: 'state', sessionId: id, state: { ...state } } }));
    };
    window.WinoidNative = { postMessage(raw) {
      const m = JSON.parse(raw);
      if (['wirelessDebug', 'appWindow', 'appWindowLayout', 'appWindowInput', 'androidApps', 'desktopInput'].includes(m.type)) debugCalls.push(m);
      if (!m.requestId) return;
      const respond = (data, error) => setTimeout(() => WinoidNative.onmessage?.({ data: JSON.stringify({ requestId: m.requestId, type: m.type, ok: !error, error, data }) }), 0);
      if (m.type === 'wirelessDebug') {
        const execute = () => {
          const failed = m.action === window.debugFail;
          if (m.action === 'pair' && !failed) { debugPaired = true; debugPairedHost = m.host; }
          if (['connect', 'reconnect'].includes(m.action) && !failed) { debugConnected = true; debugLastHost = m.host || debugLastHost || debugPairedHost; debugLastPort = m.port || debugLastPort || 38888; }
          if (m.action === 'disconnect') debugConnected = false;
          const error = failed ? m.action === 'pair' ? 'pair_failed' : ['connect', 'reconnect'].includes(m.action) ? 'connect_failed' : 'connection_lost' : null;
          respond({ supported: true, connected: debugConnected, endpoint: debugConnected ? `${debugLastHost}:${debugLastPort}` : '', paired: debugPaired, canReconnect: debugCanReconnect || debugPaired, identitySaved: debugIdentitySaved || debugPaired, identityFilePresent: debugIdentitySaved || debugPaired, pairedHost: debugPairedHost, lastHost: debugLastHost, lastPort: debugLastPort, output: '<script>alert(1)</script>\nPixel test', truncated: false }, error);
        };
        if (m.action === debugHeld) { window.debugLate = execute; return; }
        execute(); return;
      }
      if (m.type === 'androidApps') { respond({ apps: [{ packageName: 'com.example.phone', activityName: 'com.example.phone.Entry', label: '手机示例', icon: 'network' }], nextOffset: null }); return; }
      if (m.type === 'appWindow') {
        if (m.action === 'attach') {
          const id = 'session-' + m.packageName;
          const state = { sessionId: id, packageName: m.packageName, status: 'waiting_layout', error: '', width: 720, height: 1280, displayId: -1, taskId: -1, taskVerified: false, firstFrame: false };
          debugWindows[id] = state; respond(state); return;
        }
        const state = debugWindows[m.sessionId];
        if (m.action === 'detach') { delete debugWindows[m.sessionId]; respond({}); return; }
        if (m.action === 'retry') { Object.assign(state, { status: 'waiting_frame', error: '', taskVerified: true }); respond({ ...state }); return; }
        if (m.action === 'rotate') { Object.assign(state, { width: state.height, height: state.width }); respond({ ...state }); return; }
        respond(state || {}); return;
      }
      if (m.type === 'appWindowLayout') {
        const state = debugWindows[m.sessionId];
        if (state && !state.taskVerified && m.visible) {
          setTimeout(() => {
            if (!debugWindows[m.sessionId]) return;
            appState(m.sessionId, { status: 'waiting_frame', taskVerified: true, firstFrame: false, displayId: 7, taskId: 42 });
            if (debugAutoFrame) setTimeout(() => { if (debugWindows[m.sessionId]) appState(m.sessionId, { status: 'ready', firstFrame: true }); }, 20);
          }, 0);
        }
        return;
      }
      respond({});
    } };
  });
  await page.goto('/');
  await page.waitForFunction(() => window.XP?.appsReady && window.XP?.appWindows);
  await page.evaluate(() => XP.wirelessDebug.open());
  await expect(windowFor(page).getByRole('button', { name: '🔗 配对', exact: true })).toBeEnabled();
});

test('pairing clears the secret, uses separate connection port and restores saved address', async ({ page }) => {
  const win = windowFor(page);
  await expect(win.getByRole('button', { name: '⌨ 执行命令', exact: true })).toBeDisabled();
  await win.getByLabel('手机 IP 地址', { exact: true }).fill('192.168.1.8');
  await win.getByLabel('配对端口', { exact: true }).fill('36666');
  await win.getByLabel('六位配对码', { exact: true }).fill('012345');
  await win.getByRole('button', { name: '🔗 配对', exact: true }).click();
  await expect(win.getByLabel('六位配对码', { exact: true })).toHaveValue('');
  await expect(win.getByRole('status')).toContainText('配对成功 · 已连接');
  expect(await page.evaluate(() => debugCalls.filter(m => m.action === 'reconnect').length)).toBe(1);
  await expect(win.getByLabel('连接端口（非配对端口）', { exact: true })).toHaveValue('38888');
  expect(await page.evaluate(() => debugCalls.find(m => m.action === 'pair'))).toMatchObject({ host: '192.168.1.8', port: 36666, code: '012345' });
  expect(await page.evaluate(() => Object.values(localStorage).some(v => v.includes('012345')))).toBe(false);
  await win.getByLabel('连接端口（非配对端口）', { exact: true }).fill('37777');
  await win.getByRole('button', { name: '▶ 连接', exact: true }).click();
  await expect(win.getByRole('status')).toContainText('已连接');
  await page.evaluate(() => { XP.getWindow('wireless-debug').close(); XP.wirelessDebug.open(); });
  await expect(windowFor(page).getByLabel('手机 IP 地址', { exact: true })).toHaveValue('192.168.1.8');
  await expect(windowFor(page).getByLabel('连接端口（非配对端口）', { exact: true })).toHaveValue('37777');
  expect(await page.evaluate(() => debugCalls.some(m => m.action === 'disconnect'))).toBe(false);
});

test('saved identity reconnects even when the paired metadata flag is missing', async ({ page }) => {
  await page.evaluate(() => {
    debugCanReconnect = true; debugIdentitySaved = true; debugPaired = false;
    XP.getWindow('wireless-debug').close(); XP.wirelessDebug.open();
  });
  const win = windowFor(page);
  await expect(win.getByRole('status')).toContainText('配对身份已保存在本机');
  await expect(win.getByRole('status')).toContainText('已连接');
  expect(await page.evaluate(() => debugCalls.filter(m => m.action === 'reconnect').length)).toBe(1);
  expect(await page.evaluate(() => debugCalls.filter(m => m.action === 'pair').length)).toBe(0);
});

test('paired settings reopen reconnects once and already connected settings do not reconnect', async ({ page }) => {
  await page.evaluate(() => {
    debugPaired = true; debugPairedHost = '192.168.1.8';
    XP.getWindow('wireless-debug').close(); XP.wirelessDebug.open();
  });
  await expect(windowFor(page).getByRole('status')).toContainText('已连接');
  expect(await page.evaluate(() => debugCalls.filter(m => m.action === 'reconnect').length)).toBe(1);
  await page.evaluate(() => XP.wirelessDebug.open());
  await expect.poll(() => page.evaluate(() => debugCalls.filter(m => m.action === 'status').length)).toBeGreaterThanOrEqual(3);
  expect(await page.evaluate(() => debugCalls.filter(m => m.action === 'reconnect').length)).toBe(1);
  await windowFor(page).getByRole('button', { name: '■ 断开', exact: true }).click();
  await expect(windowFor(page).getByRole('status')).toContainText('未连接');
  await page.evaluate(() => XP.wirelessDebug.open());
  await expect(windowFor(page).getByRole('status')).toContainText('已连接');
  expect(await page.evaluate(() => debugCalls.filter(m => m.action === 'reconnect').length)).toBe(2);
});


test('pair survives failed automatic discovery and offers manual connection', async ({ page }) => {
  const win = windowFor(page);
  await page.evaluate(() => { debugFail = 'reconnect'; });
  await win.getByLabel('手机 IP 地址', { exact: true }).fill('192.168.1.8');
  await win.getByLabel('配对端口', { exact: true }).fill('36666');
  await win.getByLabel('六位配对码', { exact: true }).fill('123456');
  await win.getByRole('button', { name: '🔗 配对', exact: true }).click();
  await expect(win.getByRole('status')).toContainText('配对成功，身份已保留');
  await expect(win.getByRole('status')).toContainText('连接失败');
  expect(await page.evaluate(() => debugPaired)).toBe(true);
  await expect(win.getByLabel('六位配对码', { exact: true })).toHaveValue('');
  await expect(win.getByRole('button', { name: '▶ 连接', exact: true })).toBeEnabled();
  await win.getByLabel('连接端口（非配对端口）', { exact: true }).fill('37777');
  await win.getByRole('button', { name: '▶ 连接', exact: true }).click();
  await expect(win.getByRole('status')).toContainText('已连接');
  expect(await page.evaluate(() => debugCalls.filter(m => m.action === 'pair').length)).toBe(1);
});

test('disconnect cancels automatic reconnect and ignores its late result', async ({ page }) => {
  const win = windowFor(page);
  await page.evaluate(() => { debugHeld = 'reconnect'; });
  await win.getByLabel('手机 IP 地址', { exact: true }).fill('192.168.1.8');
  await win.getByLabel('配对端口', { exact: true }).fill('36666');
  await win.getByLabel('六位配对码', { exact: true }).fill('123456');
  await win.getByRole('button', { name: '🔗 配对', exact: true }).click();
  await expect.poll(() => page.evaluate(() => !!debugLate)).toBe(true);
  await win.getByRole('button', { name: '■ 断开', exact: true }).click();
  await expect(win.getByRole('status')).toContainText('未连接');
  await page.evaluate(() => debugLate());
  await expect(win.getByRole('status')).toContainText('未连接');
  await expect(win.getByRole('button', { name: '🔗 配对', exact: true })).toBeEnabled();
  expect(await page.evaluate(() => debugCalls.filter(m => m.action === 'reconnect').length)).toBe(1);
});

test('late paired status cannot reconnect after disconnect or window close', async ({ page }) => {
  await page.evaluate(() => {
    debugPaired = true; debugHeld = 'status';
    XP.getWindow('wireless-debug').close(); XP.wirelessDebug.open();
  });
  await expect.poll(() => page.evaluate(() => !!debugLate)).toBe(true);
  await windowFor(page).getByRole('button', { name: '■ 断开', exact: true }).click();
  await page.evaluate(() => debugLate());
  await expect(windowFor(page).getByRole('status')).toContainText('未连接');
  expect(await page.evaluate(() => debugCalls.some(m => m.action === 'reconnect'))).toBe(false);
  await page.evaluate(() => { XP.wirelessDebug.open(); XP.getWindow('wireless-debug').close(); debugLate(); });
  await expect(windowFor(page)).toHaveCount(0);
  expect(await page.evaluate(() => debugCalls.some(m => m.action === 'reconnect'))).toBe(false);
});

test('wireless settings remain scrollable with distinct nonoverlapping sections', async ({ page }) => {
  const root = windowFor(page).locator('.wireless-debug-app');
  expect(await root.evaluate(el => el.scrollHeight > el.clientHeight)).toBe(true);
  const boxes = await root.locator('fieldset').evaluateAll(nodes => nodes.map(n => ({ top: n.offsetTop, bottom: n.offsetTop + n.offsetHeight })));
  for (let i = 1; i < boxes.length; i++) expect(boxes[i].top).toBeGreaterThanOrEqual(boxes[i - 1].bottom);
  await root.evaluate(el => { el.scrollTop = el.scrollHeight; });
  expect(await root.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
});

test('connected app-window startup distinguishes verification from an actual reconnect', async ({ page }) => {
  await page.evaluate(() => { debugAutoFrame = false; XP.appWindows.open('com.example.phone'); });
  const win = phoneWindow(page, 'com.example.phone');
  await expect(win.getByRole('status')).toContainText('等待应用画面');
  await page.evaluate(() => appState('session-com.example.phone', { status: 'checking_connection' }));
  await expect(win.getByRole('status')).toContainText('正在验证无线调试连接');
  await expect(win.getByRole('status')).not.toContainText('正在重新发现并连接');
  await page.evaluate(() => appState('session-com.example.phone', { status: 'reconnecting' }));
  await expect(win.getByRole('status')).toContainText('正在重新发现并连接无线调试');
});

test('phone app has its own XP window and waits for both task verification and first frame', async ({ page }) => {
  await page.evaluate(() => { debugAutoFrame = false; XP.appWindows.open({ packageName: 'com.example.phone', label: '手机示例' }); });
  const win = phoneWindow(page, 'com.example.phone');
  await expect(win).toBeVisible();
  await expect(win.locator('.android-window-toolbar,.android-window-status')).toHaveCount(0);
  await expect(win.locator('.win-menu')).toBeVisible();
  const aspect = await page.evaluate(() => { const el = XP.getWindow('android-app-com.example.phone').body.querySelector('.android-window-app'); return el.clientWidth / el.clientHeight; });
  expect(aspect).toBeCloseTo(720 / 1280, 2);
  await page.evaluate(() => appState('session-com.example.phone', { width: 1280, height: 720 }));
  await expect.poll(() => page.evaluate(() => { const el = XP.getWindow('android-app-com.example.phone').body.querySelector('.android-window-app'); return el.clientWidth / el.clientHeight; })).toBeCloseTo(1280 / 720, 2);
  await page.evaluate(() => appState('session-com.example.phone', { width: 720, height: 1280 }));
  await expect.poll(() => page.evaluate(() => { const el = XP.getWindow('android-app-com.example.phone').body.querySelector('.android-window-app'); return el.clientWidth / el.clientHeight; })).toBeCloseTo(720 / 1280, 2);
  await win.locator('.win-menu').click();
  await expect(page.getByRole('menuitem', { name: '旋转显示' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(win.getByRole('status')).toContainText('等待应用画面');
  await expect(win.locator('.android-window-hint')).toBeVisible();
  await page.evaluate(() => appState('session-com.example.phone', { status: 'ready', firstFrame: true }));
  await expect(win.getByRole('status')).toContainText('应用已在此窗口运行');
  await expect(win.locator('.android-window-app')).not.toContainText('Display 7');
  await expect(win.locator('.android-window-hint')).toBeHidden();
  const hostInsets = await win.evaluate(el => {
    const root = el.querySelector('.android-window-app').getBoundingClientRect();
    const slot = el.querySelector('.android-window-slot').getBoundingClientRect();
    return { top: slot.top - root.top, bottom: root.bottom - slot.bottom };
  });
  expect(hostInsets.top).toBeCloseTo(0, 1);
  expect(hostInsets.bottom).toBeCloseTo(0, 1);
  expect(await page.evaluate(() => debugCalls.some(m => m.action === 'screen' || m.action === 'launchApp'))).toBe(false);
});

test('landscape launch result fits the window without requesting a rotate or main-screen launch', async ({ page }) => {
  await page.evaluate(() => { debugAutoFrame = false; XP.appWindows.open('com.example.landscape'); });
  const win = phoneWindow(page, 'com.example.landscape');
  await expect(win.getByRole('status')).toContainText('等待应用画面');
  await page.evaluate(() => appState('session-com.example.landscape', { width: 1280, height: 720, status: 'ready', firstFrame: true }));
  await expect(win.getByRole('status')).toContainText('应用已在此窗口运行');
  await expect.poll(() => win.locator('.android-window-slot').evaluate(el => {
    const r = el.getBoundingClientRect(); return r.width / r.height;
  })).toBeCloseTo(1280 / 720, 2);
  const actions = await page.evaluate(() => debugCalls.map(m => m.action));
  expect(actions).not.toContain('rotate');
  expect(actions).not.toContain('launchApp');
  expect(actions).not.toContain('screen');
});

test('app ratio survives resize, maximize, hidden rotation and keyboard-sized viewport', async ({ page }) => {
  await page.evaluate(() => XP.appWindows.open('com.example.phone'));
  const win = phoneWindow(page, 'com.example.phone');
  await expect(win.getByRole('status')).toContainText('应用已在此窗口运行');
  const geometry = () => win.evaluate(el => {
    const slot = el.querySelector('.android-window-slot').getBoundingClientRect(), box = el.getBoundingClientRect();
    const desktop = document.getElementById('screen').getBoundingClientRect(), taskbar = document.getElementById('taskbar').getBoundingClientRect();
    return { ratio: slot.width / slot.height, x: box.x, y: box.y, right: box.right, bottom: box.bottom, desktopRight: desktop.right, desktopBottom: taskbar.top };
  });
  const menuBox = await win.locator('.win-menu').boundingBox(), minBox = await win.locator('.win-min').boundingBox();
  expect(menuBox.x + menuBox.width).toBeLessThanOrEqual(minBox.x);
  const handle = await win.locator('.resize-se').boundingBox();
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
  await page.mouse.down(); await page.mouse.move(handle.x - 90, handle.y - 45, { steps: 4 }); await page.mouse.up();
  expect((await geometry()).ratio).toBeCloseTo(720 / 1280, 2);
  await win.locator('.win-menu').click();
  await page.getByRole('menuitem', { name: '旋转显示', exact: true }).click();
  await expect.poll(async () => (await geometry()).ratio).toBeCloseTo(1280 / 720, 2);
  expect(await page.evaluate(() => debugCalls.filter(m => m.action === 'rotate').length)).toBe(1);
  await win.locator('.win-max').click();
  expect((await geometry()).ratio).toBeCloseTo(1280 / 720, 2);
  await page.setViewportSize({ width: 1024, height: 360 });
  await expect.poll(async () => (await geometry()).ratio).toBeCloseTo(1280 / 720, 2);
  const fitted = await geometry();
  expect(fitted.x).toBeGreaterThanOrEqual(-1); expect(fitted.y).toBeGreaterThanOrEqual(-1);
  expect(fitted.right).toBeLessThanOrEqual(fitted.desktopRight + 1); expect(fitted.bottom).toBeLessThanOrEqual(fitted.desktopBottom + 1);
  await win.locator('.win-max').click();
  expect((await geometry()).ratio).toBeCloseTo(1280 / 720, 2);
  await page.evaluate(() => {
    const w = XP.getWindow('android-app-com.example.phone'); w.minimize();
    appState('session-com.example.phone', { width: 720, height: 1280 });
    for (let i = 0; i < 3; i++) appState('session-com.example.phone', {});
    w.focus();
  });
  await expect.poll(async () => (await geometry()).ratio).toBeCloseTo(720 / 1280, 2);
  await page.setViewportSize({ width: 1024, height: 768 });
  await expect.poll(async () => (await geometry()).ratio).toBeCloseTo(720 / 1280, 2);
});

test('rotating state disables duplicate rotation and retires the old pointer stream', async ({ page }) => {
  await page.evaluate(() => XP.appWindows.open('com.example.phone'));
  const win = phoneWindow(page, 'com.example.phone'), slot = win.locator('.android-window-slot');
  await expect(win.getByRole('status')).toContainText('应用已在此窗口运行');
  const pointer = type => slot.evaluate((el, name) => {
    const r = el.getBoundingClientRect();
    el.dispatchEvent(new CustomEvent('xp:desktop-pointer', { detail: { type: name, x: r.x + 20, y: r.y + 20 } }));
  }, type);
  await pointer('down');
  await page.evaluate(() => appState('session-com.example.phone', { rotating: true }));
  await pointer('move'); await pointer('up');
  await win.locator('.win-menu').click();
  await expect(page.getByRole('menuitem', { name: '旋转显示', exact: true })).toBeDisabled();
  await expect(page.getByRole('menuitem', { name: '重试', exact: true })).toBeDisabled();
  await page.keyboard.press('Escape');
  expect(await page.evaluate(() => debugCalls.filter(m => m.type === 'appWindowInput').map(m => m.action))).toEqual(['down']);
  await page.evaluate(() => appState('session-com.example.phone', { rotating: false }));
  await pointer('down'); await pointer('up');
  await expect.poll(() => page.evaluate(() => debugCalls.filter(m => m.type === 'appWindowInput').map(m => m.action))).toEqual(['down', 'down', 'up']);
});

test('double-click launches exact app component directly and focuses its existing window', async ({ page }) => {
  await page.evaluate(() => {
    XP.getWindow('wireless-debug').close();
    XP.shortcuts.create({ kind: 'wireless', packageName: 'com.example.shortcut', activityName: 'com.example.shortcut.Entry', label: '无线手机应用', icon: 'network' });
  });
  const icon = page.locator('.desktop-icon').filter({ hasText: '无线手机应用' });
  await icon.dblclick();
  const win = phoneWindow(page, 'com.example.shortcut');
  await expect(win).toBeVisible();
  await expect(win.getByRole('status')).toContainText('应用已在此窗口运行');
  expect(await page.evaluate(() => debugCalls.find(m => m.type === 'appWindow' && m.action === 'attach'))).toMatchObject({ packageName: 'com.example.shortcut', activityName: 'com.example.shortcut.Entry' });
  await page.evaluate(() => XP.appWindows.open('com.example.shortcut'));
  expect(await page.evaluate(() => debugCalls.filter(m => m.type === 'appWindow' && m.action === 'attach').length)).toBe(1);
  await expect(windowFor(page)).toHaveCount(0);
});

test('native layout follows minimize, occlusion and close releases only its app session', async ({ page }) => {
  await page.evaluate(() => XP.appWindows.open('com.example.phone'));
  const win = phoneWindow(page, 'com.example.phone');
  await expect(win.getByRole('status')).toContainText('应用已在此窗口运行');
  await page.evaluate(() => XP.getWindow('android-app-com.example.phone').minimize());
  await expect.poll(() => page.evaluate(() => debugCalls.filter(m => m.type === 'appWindowLayout').at(-1)?.visible)).toBe(false);
  await page.evaluate(() => { XP.getWindow('android-app-com.example.phone').focus(); XP.launch('notepad'); });
  await expect.poll(() => page.evaluate(() => debugCalls.filter(m => m.type === 'appWindowLayout').at(-1)?.occluders.length || 0)).toBeGreaterThan(0);
  await page.evaluate(() => XP.getWindow('android-app-com.example.phone').close());
  await expect.poll(() => page.evaluate(() => debugCalls.some(m => m.type === 'appWindow' && m.action === 'detach'))).toBe(true);
  expect(await page.evaluate(() => debugCalls.some(m => m.action === 'disconnect'))).toBe(false);
});

test('trackpad click and drag target the app session', async ({ page }) => {
  await page.evaluate(() => XP.appWindows.open('com.example.phone'));
  const win = phoneWindow(page, 'com.example.phone');
  await expect(win.getByRole('status')).toContainText('应用已在此窗口运行');
  await win.locator('.android-window-slot').evaluate(el => {
    const r = el.getBoundingClientRect();
    for (const type of ['down', 'move', 'up']) el.dispatchEvent(new CustomEvent('xp:desktop-pointer', { detail: { type, x: r.x + 50, y: r.y + 100, pointerId: 999 } }));
  });
  await expect.poll(() => page.evaluate(() => debugCalls.filter(m => m.type === 'appWindowInput').map(m => m.action))).toEqual(['down', 'move', 'up']);
});

test('disconnect remains enabled during a pending operation and ignores its late reply', async ({ page }) => {
  const win = windowFor(page);
  await page.evaluate(() => { debugHeld = 'connect'; });
  await win.getByLabel('手机 IP 地址', { exact: true }).fill('192.168.1.8');
  await win.getByLabel('连接端口（非配对端口）', { exact: true }).fill('37777');
  await win.getByRole('button', { name: '▶ 连接', exact: true }).click();
  await expect(win.getByRole('button', { name: '🔗 配对', exact: true })).toBeDisabled();
  await expect(win.getByRole('button', { name: '↻ 状态', exact: true })).toBeEnabled();
  await win.getByRole('button', { name: '■ 断开', exact: true }).click();
  await expect(win.getByRole('status')).toContainText('未连接');
  await page.evaluate(() => debugLate());
  await expect(win.getByRole('button', { name: '🔗 配对', exact: true })).toBeEnabled();
  await expect(win.getByRole('status')).toContainText('未连接');
});

test('app window reports recovery and daemon startup as separate stages', async ({ page }) => {
  await page.evaluate(() => { debugAutoFrame = false; XP.appWindows.open('com.example.phone'); });
  const win = phoneWindow(page, 'com.example.phone');
  await expect.poll(() => page.evaluate(() => debugWindows['session-com.example.phone']?.taskVerified)).toBe(true);
  for (const [status, message] of [
    ['checking_connection', '正在验证无线调试连接'],
    ['reconnecting', '正在重新发现并连接无线调试'],
    ['preparing', '正在准备本机窗口服务'],
    ['daemon_starting', '正在启动本机窗口服务'],
    ['launching', '正在将应用启动到独立显示']
  ]) {
    await page.evaluate(value => appState('session-com.example.phone', { status: value }), status);
    await expect(win.getByRole('status')).toContainText(message);
    await win.locator('.win-menu').click();
    await expect(page.getByRole('menuitem', { name: '重试', exact: true })).toBeDisabled();
    await page.keyboard.press('Escape');
  }
});

 test('service failure stays inside its window and retry can recover without duplicate launch', async ({ page }) => {
  await page.evaluate(() => XP.appWindows.open('com.example.phone'));
  const win = phoneWindow(page, 'com.example.phone');
  await expect(win.getByRole('status')).toContainText('应用已在此窗口运行');
  await page.evaluate(() => appState('session-com.example.phone', { status: 'error', error: 'window_service_lost', firstFrame: false }));
  await expect(win.getByRole('status')).toContainText('窗口服务已停止');
  await win.locator('.win-menu').click();
  await page.getByRole('menuitem', { name: '重试', exact: true }).click();
  await expect(win.getByRole('status')).toContainText('等待应用画面');
  await page.evaluate(() => appState('session-com.example.phone', { status: 'ready', error: '', firstFrame: true }));
  await expect(win.getByRole('status')).toContainText('应用已在此窗口运行');
  expect(await page.evaluate(() => debugCalls.filter(m => m.action === 'attach').length)).toBe(1);
});

test('shell output is text and closing settings keeps the ADB connection', async ({ page }) => {
  const win = windowFor(page);
  await win.getByRole('button', { name: '自动发现 / 重连', exact: true }).click();
  await expect(win.getByRole('status')).toContainText('已连接');
  await win.getByRole('button', { name: '⌨ 执行命令', exact: true }).click();
  await expect(win.getByLabel('命令输出', { exact: true })).toContainText('<script>alert(1)</script>');
  await expect(win.locator('.wireless-debug-output script')).toHaveCount(0);
  await page.evaluate(() => XP.getWindow('wireless-debug').close());
  expect(await page.evaluate(() => debugConnected)).toBe(true);
});

test('invalid packages and pairing codes never dispatch, pairing errors restore controls', async ({ page }) => {
  const win = windowFor(page);
  await win.getByLabel('应用包名', { exact: true }).fill('com..example');
  await win.getByRole('button', { name: '创建此应用的桌面快捷方式', exact: true }).click();
  await expect(win.getByRole('status')).toContainText('有效应用包名');
  await win.getByLabel('六位配对码', { exact: true }).fill('12');
  await win.getByRole('button', { name: '🔗 配对', exact: true }).click();
  expect(await page.evaluate(() => debugCalls.some(m => m.action === 'pair'))).toBe(false);
  await page.evaluate(() => { window.debugFail = 'pair'; });
  await win.getByLabel('六位配对码', { exact: true }).fill('654321');
  await win.getByRole('button', { name: '🔗 配对', exact: true }).click();
  await expect(win.getByRole('status')).toContainText('保持手机配对码弹窗打开');
  await expect(win.getByLabel('六位配对码', { exact: true })).toHaveValue('');
  await expect(win.getByRole('button', { name: '🔗 配对', exact: true })).toBeEnabled();
});


test('active app session owns global keyboard target and minimize releases it', async ({ page }) => {
  await page.evaluate(() => XP.appWindows.open('com.example.phone'));
  await expect(phoneWindow(page, 'com.example.phone').getByRole('status')).toContainText('应用已在此窗口运行');
  await expect.poll(() => page.evaluate(() => debugCalls.filter(m => m.type === 'desktopInput' && m.action === 'state').at(-1))).toMatchObject({ target: 'appWindow', appSessionId: 'session-com.example.phone' });
  await page.evaluate(() => XP.getWindow('android-app-com.example.phone').minimize());
  await expect.poll(() => page.evaluate(() => debugCalls.filter(m => m.type === 'desktopInput' && m.action === 'state').at(-1)?.target)).toBe('desktop');
});
