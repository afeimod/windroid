import { test, expect } from '@playwright/test';

async function boot(page, native = false) {
  await page.addInitScript(native => {
    localStorage.setItem('winoid.setting.welcomed', 'true');
    localStorage.setItem('winoid.setting.inputMode', JSON.stringify('trackpad'));
    window.launchEvents = [];
    addEventListener('xp:launchfeedback', event => launchEvents.push({ ...event.detail, at: performance.now() }));
    if (native) {
      window.nativeCalls = [];
      window.WinoidNative = { postMessage(raw) {
        const request = JSON.parse(raw); nativeCalls.push(request);
        if (request.type === 'browser' && request.action === 'attach') return;
        if (request.requestId) queueMicrotask(() => WinoidNative.onmessage?.({ data: JSON.stringify({ type: request.type, requestId: request.requestId, ok: true, data: request.type === 'getDeviceInfo' ? { trustedPointer: true } : {} }) }));
      } };
      window.completeAttach = (ok = true) => {
        const request = nativeCalls.find(r => r.type === 'browser' && r.action === 'attach');
        WinoidNative.onmessage({ data: JSON.stringify({ type: 'browser', requestId: request.requestId, ok, ...(ok ? { data: { sessionId: 'launch-test', tabs: [], activeTabId: '' } } : { error: 'attach_failed' }) }) });
      };
    }
  }, native);
  await page.goto('/');
  await page.waitForFunction(() => !!XP.launchFeedback);
}

test('desktop double click paints a shortcut flash and rotating busy cursor for a fast local launch', async ({ page }) => {
  await boot(page);
  await page.clock.install();
  await page.clock.pauseAt(new Date(Date.now() + 100));
  await page.addStyleTag({ content: '.xp-launch-flash { animation-play-state: paused !important; }' });
  const icon = page.locator('.desktop-icon[data-id="computer"]');
  await icon.dblclick();
  await page.clock.runFor(60);
  await expect(page.locator('.xp-launch-flash')).toBeVisible();
  await expect(page.locator('.xp-launch-cursor')).toBeVisible();
  await page.screenshot({ path: '/tmp/winoid-launch-feedback-1.0.11.png' });
  await expect(page.locator('[data-window-id="explorer"]')).toBeVisible();
  expect(await page.locator('.xp-launch-flash').evaluate(n => ({ animation: getComputedStyle(n).animationName, width: n.offsetWidth, image: n.querySelector('img').complete }))).toEqual({ animation: 'xp-shortcut-launch', width: 32, image: true });
  expect(await page.locator('.xp-launch-cursor').evaluate(n => getComputedStyle(n).animationName)).toBe('xp-launch-spin');
  expect(await page.evaluate(() => XP.cursorState().kind)).toBe('progress');
  await page.clock.runFor(650);
  await expect.poll(() => page.evaluate(() => XP.launchFeedback.busy)).toBe(false);
  expect(await page.evaluate(() => launchEvents[1].at - launchEvents[0].at)).toBeGreaterThanOrEqual(460);
  await expect(page.locator('.xp-launch-cursor')).toBeHidden();
  await expect(page.locator('.xp-launch-flash')).toHaveCount(0);
  expect(await page.evaluate(() => XP.cursorState().kind)).toBe('default');
});

test('real asynchronous browser attach stays busy past minimum then clears on completion', async ({ page }) => {
  await boot(page, true);
  await page.clock.install();
  const result = await page.evaluate(() => { const win = XP.launch('iexplore'); return !!win?.el; });
  expect(result).toBe(true);
  await page.clock.runFor(650);
  expect(await page.evaluate(() => XP.launchFeedback.busy)).toBe(true);
  expect(await page.evaluate(() => XP.cursorState().kind)).toBe('progress');
  expect(await page.evaluate(() => nativeCalls.some(r => r.type === 'browserLayout' && r.cursor?.kind === 'progress') || nativeCalls.some(r => r.type === 'desktopInput' && r.action === 'state' && r.cursor?.kind === 'progress'))).toBe(true);
  await page.evaluate(() => completeAttach());
  await page.clock.runFor(32);
  expect(await page.evaluate(() => ({ busy: XP.launchFeedback.busy, outcome: launchEvents.at(-1).outcome }))).toEqual({ busy: false, outcome: 'complete' });
});

test('failed attach clears every busy presentation and leaves its error visible', async ({ page }) => {
  await boot(page, true);
  await page.clock.install();
  await page.evaluate(() => XP.launch('iexplore'));
  await page.evaluate(() => completeAttach(false));
  await page.clock.runFor(520);
  expect(await page.evaluate(() => ({ busy: XP.launchFeedback.busy, outcome: launchEvents.at(-1).outcome, kind: XP.cursorState().kind }))).toEqual({ busy: false, outcome: 'failed', kind: 'default' });
  await expect(page.locator('.xp-launch-cursor')).toBeHidden();
  await expect(page.locator('.app-status').filter({ hasText: 'attach_failed' })).toBeVisible();
});

test('overlapping launches keep the cursor busy until the final launch settles', async ({ page }) => {
  await boot(page, true);
  await page.clock.install();
  await page.evaluate(() => XP.launch('iexplore'));
  await page.clock.runFor(100);
  await page.evaluate(() => { const win = XP.launch('calculator'); window.returnedCalculatorId = win.id; });
  expect(await page.evaluate(() => returnedCalculatorId)).toBe('calculator');
  await page.clock.runFor(520);
  expect(await page.evaluate(() => ({ busy: XP.launchFeedback.busy, pending: XP.launchFeedback.pending }))).toEqual({ busy: true, pending: 1 });
  await page.evaluate(() => completeAttach());
  await page.clock.runFor(32);
  expect(await page.evaluate(() => XP.launchFeedback.busy)).toBe(false);
});

test('an unresponsive launch has a bounded busy deadline', async ({ page }) => {
  await boot(page, true);
  await page.clock.install();
  await page.evaluate(() => XP.launch('iexplore'));
  await page.clock.runFor(8050);
  expect(await page.evaluate(() => ({ busy: XP.launchFeedback.busy, outcome: launchEvents.at(-1).outcome }))).toEqual({ busy: false, outcome: 'timeout' });
  await page.evaluate(() => completeAttach());
  await page.clock.runFor(32);
  expect(await page.evaluate(() => launchEvents.filter(e => e.phase === 'end').length)).toBe(1);
});

test('cursor-disabled preference hides the busy ring while shortcut feedback remains visible', async ({ page }) => {
  await boot(page);
  await page.clock.install();
  await page.clock.pauseAt(new Date(Date.now() + 100));
  await page.addStyleTag({ content: '.xp-launch-flash { animation-play-state: paused !important; }' });
  await page.evaluate(() => { XP.saveSetting('mouseCursorEnabled', false); XP.applySettings(); });
  await page.locator('.desktop-icon[data-id="computer"]').dblclick();
  await expect(page.locator('.xp-launch-flash')).toBeVisible();
  await expect(page.locator('.xp-launch-cursor')).toBeHidden();
  expect(await page.evaluate(() => XP.cursorState().visible)).toBe(false);
});
