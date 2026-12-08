import { test, expect } from '@playwright/test';

const MUSIC_WINDOW = '.xp-window[data-window-id="anwind-music-player"]';

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('winoid.setting.welcomed', 'true');
    window.nativeCalls = [];
    window.musicAttachCount = 0;
    window.WinoidNative = {
      postMessage(raw) {
        const message = JSON.parse(raw);
        window.nativeCalls.push(message);
        if (!message.requestId) return;
        let data = {};
        let delay = 0;
        if (message.type === 'getDeviceInfo') data = { trustedPointer: true };
        if (message.type === 'music' && message.action === 'attach') {
          const attachNo = ++window.musicAttachCount;
          data = { sessionId: `music-session-${attachNo}`, ready: true };
          // Make the first attach finish after its window is closed, exercising late cleanup.
          if (attachNo === 1) delay = 350;
        }
        if (message.type === 'music' && message.action === 'detach') data = { sessionId: message.sessionId, detached: true };
        if (message.type === 'musicOpen') data = { accepted: true };
        setTimeout(() => window.WinoidNative.onmessage?.({
          data: JSON.stringify({ requestId: message.requestId, type: message.type, ok: true, data })
        }), delay);
      }
    };
  });
  await page.goto('/');
  await page.waitForFunction(() => window.XP?.appsReady);
});

test('late attach is detached, and storage musicOpen carries only opaque session identifiers', async ({ page }) => {
  await page.evaluate(() => XP.launch('music'));
  const first = page.locator(MUSIC_WINDOW);
  await expect(first).toBeVisible();
  await first.locator('.win-close').click();
  await expect(first).toHaveCount(0);

  await expect.poll(() => page.evaluate(() =>
    window.nativeCalls.find(call => call.type === 'music' && call.action === 'detach')?.sessionId
  )).toBe('music-session-1');

  const response = await page.evaluate(async () => XP.music.open({
    source: 'storage',
    session: 'storage-session-opaque',
    entryId: 'storage-entry-opaque',
    name: 'sample.mp3',
    mime: 'audio/mpeg',
    size: 12345,
    // Must never cross the bridge; native code resolves the opaque ids to its own URI.
    uri: 'content://must-not-leak'
  }));
  expect(response).toEqual({ accepted: true });
  const opened = await page.evaluate(() => window.nativeCalls.find(call => call.type === 'musicOpen'));
  expect(opened).toMatchObject({
    source: 'storage',
    sessionId: 'music-session-2',
    session: 'storage-session-opaque',
    entryId: 'storage-entry-opaque',
    name: 'sample.mp3',
    mime: 'audio/mpeg',
    size: 12345
  });
  expect(JSON.stringify(opened)).not.toContain('content://must-not-leak');
  expect(opened).not.toHaveProperty('uri');

  await page.locator(MUSIC_WINDOW).locator('.win-close').click();
  await expect.poll(() => page.evaluate(() =>
    window.nativeCalls.filter(call => call.type === 'music' && call.action === 'detach').map(call => call.sessionId)
  )).toEqual(['music-session-1', 'music-session-2']);
});

test('virtual mp3 uses AnWind, infers MIME and sends validated local bytes through the native bridge', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const node = XP.fs.create('documents', 'fallback.mp3', 'data:application/octet-stream;base64,Q Q==\n', 'application/octet-stream');
    const response = await XP.music.open({ source: 'virtual', fileId: node.id, name: node.name, mime: node.mime });
    let remoteRejected = false;
    try { await XP.music.open({ source: 'url', url: 'https://example.invalid/remote.mp3' }); } catch { remoteRejected = true; }
    return { response, remoteRejected };
  });
  expect(result).toEqual({ response: { accepted: true }, remoteRejected: true });
  await expect(page.locator(MUSIC_WINDOW)).toBeVisible();
  await expect(page.locator('.xp-window[data-window-id="music-virtual-player"]')).toHaveCount(0);
  const opened = await page.evaluate(() => window.nativeCalls.find(call => call.type === 'musicOpen'));
  expect(opened).toMatchObject({ source: 'virtual', sessionId: 'music-session-1', name: 'fallback.mp3', mime: 'audio/mpeg', size: 1, dataBase64: 'QQ==' });
});

test('shared cursor forwards down move up cancel and scroll to the music viewport', async ({ page }) => {
  await page.evaluate(() => XP.launch('music'));
  const viewport = page.locator(`${MUSIC_WINDOW} .xp-native-viewport`);
  await expect(viewport).toBeVisible();
  await expect.poll(() => page.evaluate(() =>
    window.nativeCalls.some(call => call.type === 'musicLayout' && call.sessionId === 'music-session-1')
  )).toBe(true);

  const accepted = await page.evaluate(windowSelector => {
    const rect = document.querySelector(`${windowSelector} .xp-native-viewport`).getBoundingClientRect();
    const scale = XP.scale || 1;
    const x = (rect.left + rect.width / 2) * scale;
    const y = (rect.top + rect.height / 2) * scale;
    const send = (type, dx = 0, deltaY = 0, buttons = 0) => XP.desktopInput({
      action: 'pointer', type, x: x + dx, y, button: 0, buttons, pointerId: 41, deltaY
    });
    return [
      send('down', 0, 0, 1),
      send('move', 18, 0, 1),
      send('up', 18, 0, 0),
      send('down', 18, 0, 1),
      send('cancel', 18, 0, 0),
      send('scroll', 18, 96, 0)
    ];
  }, MUSIC_WINDOW);
  expect(accepted).toEqual([true, true, true, true, true, true]);

  await expect.poll(() => page.evaluate(() => window.nativeCalls
    .filter(call => call.type === 'musicInput')
    .map(call => call.action)
  )).toEqual(['down', 'move', 'up', 'down', 'cancel', 'scroll']);
  const forwarded = await page.evaluate(() => window.nativeCalls.filter(call => call.type === 'musicInput'));
  expect(forwarded.every(call => call.sessionId === 'music-session-1')).toBe(true);
  expect(forwarded.map(call => call.pointerId).slice(0, 5)).toEqual([41, 41, 41, 41, 41]);
  expect(forwarded.at(-1).deltaY).toBe(96);
});
