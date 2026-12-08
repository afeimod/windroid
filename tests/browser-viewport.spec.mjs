import { test, expect } from '@playwright/test';

// Transport/state only: these assertions concern the real DOM slot that sizes the
// native ComposeView, not a simulation of Android WebView or Compose rendering.
async function openReferenceBrowser(page, scale = 100) {
  await page.addInitScript(({ scale }) => {
    localStorage.setItem('winoid.setting.welcomed', 'true');
    localStorage.setItem('winoid.setting.uiScale', JSON.stringify(scale));
    window.browserViewportLayouts = [];
    window.browserFullscreenRequests = [];
    window.WinoidNative = { postMessage(raw) {
      const request = JSON.parse(raw);
      if (request.type === 'browserLayout') window.browserViewportLayouts.push(request);
      if (request.type === 'browser' && request.action === 'setFullscreen') window.browserFullscreenRequests.push(request);
      if (!request.requestId) return;
      let data = {};
      if (request.type === 'browser' && request.action === 'attach') {
        data = { mode: 'reference', sessionId: 'viewport-session', activeTabId: 'tab-1', tabs: [{ id: 'tab-1', title: 'Viewport fixture', url: 'https://example.org/', home: false, loading: false, progress: 100, canGoBack: false, canGoForward: false }] };
      }
      setTimeout(() => WinoidNative.onmessage?.({ data: JSON.stringify({ requestId: request.requestId, type: request.type, ok: true, data }) }), 0);
    } };
  }, { scale });
  await page.goto('/');
  await page.waitForFunction(() => window.XP?.appsReady && window.XP.nativeAvailable);
  await page.evaluate(() => XP.openBrowser('https://example.org/'));
  await expect(page.locator('.app-ie-reference')).toBeVisible();
  await expect.poll(() => page.evaluate(() => browserViewportLayouts.some(layout => layout.visible))).toBe(true);
}

async function slotGeometry(page) {
  return page.evaluate(() => {
    const slot = document.querySelector('.app-ie-reference > .app-ie-viewport');
    const body = slot.closest('.xp-window-body'), win = body.closest('.xp-window'), title = win.querySelector('.xp-titlebar');
    const rect = node => { const r = node.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height, right: r.right, bottom: r.bottom }; };
    const style = getComputedStyle(body), frameStyle = getComputedStyle(win), factor = win.getBoundingClientRect().width / win.offsetWidth;
    const frame = rect(win), heading = rect(title), viewport = rect(slot);
    return {
      bodyClass: body.className,
      margin: [style.marginTop, style.marginRight, style.marginBottom, style.marginLeft],
      padding: [style.paddingTop, style.paddingRight, style.paddingBottom, style.paddingLeft],
      slot: viewport,
      expected: { x: frame.x + parseFloat(frameStyle.borderLeftWidth) * factor, y: heading.bottom, right: frame.right - parseFloat(frameStyle.borderRightWidth) * factor, bottom: frame.bottom - parseFloat(frameStyle.borderBottomWidth) * factor },
      layout: browserViewportLayouts.filter(item => item.visible).at(-1)
    };
  });
}

async function expectFlushSlot(page) {
  await expect.poll(async () => {
    const geometry = await slotGeometry(page);
    return Math.max(...['x', 'y', 'right', 'bottom'].map(edge => Math.abs(geometry.slot[edge] - geometry.expected[edge])));
  }, { message: 'native browser slot must meet the window inner edges and titlebar, without outer margins' }).toBeLessThan(0.02);
  const geometry = await slotGeometry(page);
  expect(geometry.margin).toEqual(['0px', '0px', '0px', '0px']);
  expect(geometry.padding).toEqual(['0px', '0px', '0px', '0px']);
  await expect.poll(async () => {
    const { slot, layout } = await slotGeometry(page);
    return Math.max(Math.abs(layout.rect.x - slot.x), Math.abs(layout.rect.y - slot.y), Math.abs(layout.rect.width - slot.width), Math.abs(layout.rect.height - slot.height));
  }).toBeLessThan(0.02);
}

async function expectResizeInputOnly(page) {
  await expect.poll(async () => {
    const { slot, layout } = await slotGeometry(page);
    const contains = (rect, point) => point.x >= rect.x && point.x < rect.x + rect.width && point.y >= rect.y && point.y < rect.y + rect.height;
    const points = [
      { x: slot.x + 0.5, y: slot.y + slot.height / 2 },
      { x: slot.right - 0.5, y: slot.y + slot.height / 2 },
      { x: slot.x + slot.width / 2, y: slot.bottom - 0.5 }
    ];
    return points.every(point => layout.inputHoles?.some(rect => contains(rect, point)) && !layout.occluders.some(rect => contains(rect, point)));
  }, { message: 'left/right/bottom resize hit regions must not become native paint cutouts' }).toBe(true);
}

test('browser fullscreen state syncs without native echo and rejects background ownership', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openReferenceBrowser(page);
  await expect.poll(() => page.evaluate(() => browserViewportLayouts.at(-1)?.active)).toBe(true);
  await expect.poll(() => page.evaluate(() => browserViewportLayouts.at(-1)?.fullscreen)).toBe(false);

  await page.evaluate(() => XP.getWindow('iexplore').setDesktopFullscreen(true));
  await expect.poll(() => page.evaluate(() => browserViewportLayouts.at(-1)?.fullscreen)).toBe(true);
  await expect.poll(() => page.evaluate(() => browserFullscreenRequests.at(-1)?.fullscreen)).toBe(true);
  const shellRequestCount = await page.evaluate(() => browserFullscreenRequests.length);

  await page.evaluate(() => window.dispatchEvent(new CustomEvent('xp:browser', {
    detail: { sessionId: 'viewport-session', event: 'fullscreen', message: 'false' }
  })));
  await expect.poll(() => page.evaluate(() => browserViewportLayouts.at(-1)?.fullscreen)).toBe(false);
  expect(await page.evaluate(() => browserFullscreenRequests.length)).toBe(shellRequestCount);

  await page.evaluate(() => {
    XP.openWindow({ id: 'fullscreen-owner-control', title: 'Other window', content: document.createElement('div') }).focus();
    window.dispatchEvent(new CustomEvent('xp:browser', {
      detail: { sessionId: 'viewport-session', event: 'fullscreen', message: 'true' }
    }));
  });
  await expect.poll(() => page.evaluate(() => browserViewportLayouts.at(-1)?.active)).toBe(false);
  await expect.poll(() => page.evaluate(() => browserViewportLayouts.at(-1)?.fullscreen)).toBe(false);
  expect(await page.evaluate(() => XP.getWindow('iexplore').desktopFullscreen)).toBe(false);
});

for (const scale of [75, 100, 175]) {
  test(`native browser slot has no outer gutters at ${scale}% desktop scale`, async ({ page }) => {
    await page.setViewportSize({ width: 2400, height: 1080 });
    await openReferenceBrowser(page, scale);
    await expectFlushSlot(page);
    await expectResizeInputOnly(page);
    // Resize and maximize must keep the same slot-to-inner-frame contract.
    await page.evaluate(() => {
      const win = document.querySelector('.xp-window[data-window-id="iexplore"]');
      win.style.width = '620px'; win.style.height = '430px';
      window.dispatchEvent(new Event('resize'));
    });
    await expectFlushSlot(page);
    await expectResizeInputOnly(page);
    await page.locator('.xp-window[data-window-id="iexplore"] .win-max').click();
    await expectFlushSlot(page);
  });
}

test('removing native browser gutters does not change ordinary window-body spacing', async ({ page }) => {
  await openReferenceBrowser(page);
  const spacing = await page.evaluate(() => {
    const content = document.createElement('div'); content.textContent = 'Ordinary content';
    XP.openWindow({ id: 'viewport-spacing-control', title: 'Control', width: 400, height: 300, content });
    const body = document.querySelector('[data-window-id="viewport-spacing-control"] .xp-window-body');
    const style = getComputedStyle(body);
    return { margin: style.margin, padding: style.padding };
  });
  expect(spacing).toEqual({ margin: '0px', padding: '0px' });
  await expectFlushSlot(page);
});
