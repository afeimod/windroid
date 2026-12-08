import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';

const browserWindow = page => page.locator('.xp-window[data-window-id="iexplore"]');
const iconHash = 'ad66d0452a77150c0c66e65d3317c5ebf7a09432fc6f50ee95ff375ee790a076';
const iconPath = new URL('../app/src/main/assets/www/assets/icons/linbrowser.png', import.meta.url);

async function boot(page, { language = 'zh-CN', scale = 100, native = false } = {}) {
  await page.addInitScript(({ language, scale, native }) => {
    localStorage.setItem('winoid.setting.welcomed', 'true');
    localStorage.setItem('winoid.setting.language', JSON.stringify(language));
    localStorage.setItem('winoid.setting.uiScale', JSON.stringify(scale));
    if (native) {
      // This mocks transport/state only. No native or Compose UI is reproduced.
      window.brandingBridgeCalls = [];
      window.WinoidNative = { postMessage(raw) {
        const request = JSON.parse(raw);
        brandingBridgeCalls.push(request);
        if (!request.requestId) return;
        let data = {};
        if (request.type === 'browser' && request.action === 'attach') {
          data = { mode: 'reference', sessionId: 'branding-session', activeTabId: 'tab-1', tabs: [{ id: 'tab-1', title: 'Home', url: '', home: true, loading: false, progress: 0, canGoBack: false, canGoForward: false }] };
        }
        setTimeout(() => WinoidNative.onmessage?.({ data: JSON.stringify({ requestId: request.requestId, type: request.type, ok: true, data }) }), 0);
      } };
    }
  }, { language, scale, native });
  await page.goto('/');
  await page.waitForFunction(() => window.XP?.appsReady);
  expect(await page.evaluate(() => XP.lang)).toBe(language);
}

async function linbrowserIcon(image) {
  await expect(image).toHaveAttribute('src', /(?:^|\/)assets\/icons\/linbrowser\.png$/);
  await expect(image).toHaveJSProperty('naturalWidth', 192);
  await expect(image).toHaveJSProperty('naturalHeight', 192);
  await expect(image).not.toHaveAttribute('data-fallback', '1');
}

async function browserChrome(page) {
  const win = browserWindow(page);
  await expect(win).toBeVisible();
  await expect(win.locator('.xp-title')).toHaveText(/ - LinBrowser$/);
  await linbrowserIcon(win.locator('.xp-titlebar > img'));
  const task = page.locator('#task-buttons .task-button').filter({ hasText: / - LinBrowser$/ });
  await expect(task).toHaveCount(1);
  await linbrowserIcon(task.locator('img'));
  await expect(task).toHaveAttribute('title', await win.locator('.xp-title').innerText());
  return win;
}

for (const language of ['zh-CN', 'en']) {
  test(`LinBrowser name and actual upstream icon work in every desktop launcher (${language})`, async ({ page }) => {
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await boot(page, { language });
    // Hash original binary bytes, not a decoded/normalized screenshot attachment.
    const original = await readFile(iconPath);
    expect(original.length).toBe(54930);
    expect(original.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
    expect([original.readUInt32BE(16), original.readUInt32BE(20)]).toEqual([192, 192]);
    expect(createHash('sha256').update(original).digest('hex')).toBe(iconHash);
    const served = await page.request.get('/assets/icons/linbrowser.png');
    expect(served.ok()).toBe(true);
    expect(createHash('sha256').update(await served.body()).digest('hex')).toBe(iconHash);
    expect(await page.evaluate(() => XP.icon('ie'))).toBe('assets/icons/linbrowser.png');

    const desktop = page.locator('.desktop-icon[data-id="ie"]');
    await expect(desktop).toHaveAccessibleName('LinBrowser');
    await expect(desktop.locator('.icon-label')).toHaveText('LinBrowser');
    await linbrowserIcon(desktop.locator('img'));
    const quick = page.locator('#quick-launch').getByRole('button', { name: 'LinBrowser', exact: true });
    await linbrowserIcon(quick.locator('img'));

    await page.locator('#start-button').click();
    const start = page.locator('#start-menu .start-left .start-item').filter({ hasText: 'LinBrowser' });
    await expect(start.locator('strong')).toHaveText('LinBrowser');
    await expect(start.locator('small')).toHaveText(language === 'en' ? 'Internet Browser' : 'Internet 浏览器');
    await linbrowserIcon(start.locator('img'));
    await page.locator('#all-programs-button').click();
    const program = page.locator('#programs-menu .program-entry').filter({ hasText: /^LinBrowser$/ });
    await expect(program).toBeVisible();
    await linbrowserIcon(program.locator('img'));
    await page.keyboard.press('Escape');
    await expect(page.locator('#start-menu')).toBeHidden();
    await expect(page.locator('#programs-menu')).toBeHidden();

    await desktop.dblclick();
    let win = await browserChrome(page);
    await linbrowserIcon(win.locator('.app-ie-hero-icon'));
    await win.locator('.win-close').click();
    await expect(win).toHaveCount(0);
    await quick.click();
    win = await browserChrome(page);
    await win.locator('.win-close').click();
    await page.locator('#start-button').click();
    await start.click();
    win = await browserChrome(page);
    await expect(page.locator('#start-menu')).toBeHidden();
    await win.locator('.win-close').click();
    await page.locator('#start-button').click();
    await page.locator('#all-programs-button').click();
    await program.click();
    await browserChrome(page);
    await expect(page.locator('#programs-menu')).toBeHidden();
    await expect(page.locator('img[src$="/ie.png"]')).toHaveCount(0);
    expect(errors).toEqual([]);
  });
}

async function resizeByEdge(page, side, dimension, logicalValue) {
  const handle = browserWindow(page).locator(`.resize-${side}`);
  const point = await handle.boundingBox();
  expect(point).not.toBeNull();
  const before = await page.evaluate(() => ({ ...XP.getWindow('iexplore').box, scale: XP.scale }));
  const delta = (logicalValue - before[dimension]) * before.scale;
  const x = point.x + point.width / 2, y = point.y + point.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + (dimension === 'width' ? delta : 0), y + (dimension === 'height' ? delta : 0), { steps: 8 });
  await page.mouse.up();
  await expect.poll(() => page.evaluate(dimension => XP.getWindow('iexplore').box[dimension], dimension)).toBeCloseTo(logicalValue, 0);
}

async function tileLayout(page) {
  return browserWindow(page).locator('.app-ie-tiles').evaluate(grid => {
    const portal = grid.closest('.app-ie-portal'), view = portal.parentElement;
    const rects = [...grid.children].map(node => node.getBoundingClientRect());
    const r = grid.getBoundingClientRect();
    return {
      rows: new Set(rects.map(rect => Math.round(rect.top * 10))).size,
      inside: rects.every(rect => rect.left >= r.left - 1 && rect.right <= r.right + 1),
      portalWidth: portal.clientWidth, portalScrollWidth: portal.scrollWidth,
      viewWidth: view.clientWidth, viewScrollWidth: view.scrollWidth,
    };
  });
}

function noHorizontalClipping(layout) {
  expect(layout.inside).toBe(true);
  expect(layout.portalScrollWidth).toBeLessThanOrEqual(layout.portalWidth + 1);
  expect(layout.viewScrollWidth).toBeLessThanOrEqual(layout.viewWidth + 1);
}

for (const scale of [100, 125]) {
  test(`fallback home tiles reflow on real window resize, not desktop resize, at UI ${scale}%`, async ({ page }) => {
    await page.setViewportSize({ width: 1920, height: 1080 });
    await boot(page, { scale });
    await page.locator('.desktop-icon[data-id="ie"]').dblclick();
    const win = await browserChrome(page), tiles = win.locator('.app-ie-tile');
    await expect(tiles).toHaveCount(3);
    expect(await page.evaluate(() => XP.nativeAvailable)).toBe(false);
    const screenBefore = await page.locator('#screen').boundingBox();
    const scaleBefore = await page.evaluate(() => XP.scale);
    const wide = await tileLayout(page);
    expect(wide.rows).toBe(1);
    noHorizontalClipping(wide);

    await resizeByEdge(page, 'e', 'width', 410);
    const narrow = await tileLayout(page);
    expect(narrow.rows).toBeGreaterThan(wide.rows);
    noHorizontalClipping(narrow);
    expect(page.viewportSize()).toEqual({ width: 1920, height: 1080 });
    expect(await page.locator('#screen').boundingBox()).toEqual(screenBefore);
    expect(await page.evaluate(() => XP.scale)).toBe(scaleBefore);

    await resizeByEdge(page, 's', 'height', 350);
    const portal = win.locator('.app-ie-portal');
    expect(await portal.evaluate(node => node.scrollHeight > node.clientHeight)).toBe(true);
    await tiles.last().scrollIntoViewIfNeeded();
    await expect(tiles.last()).toBeInViewport({ ratio: 0.98 });
    expect(await portal.evaluate(node => node.scrollTop)).toBeGreaterThan(0);
    noHorizontalClipping(await tileLayout(page));
    await page.screenshot({ path: `/tmp/winoid-branding-home-${scale}-narrow.png` });
    // The last wrapped tile must remain actionable, not merely present in the DOM.
    await tiles.last().click();
    await expect(page.locator('.xpf-control')).toBeVisible();
    await page.locator('.xp-window:has(.xpf-control) .win-close').click();

    await resizeByEdge(page, 'e', 'width', 800);
    await expect.poll(async () => (await tileLayout(page)).rows).toBe(wide.rows);
    noHorizontalClipping(await tileLayout(page));
    await tiles.first().scrollIntoViewIfNeeded();
    for (const tile of await tiles.all()) await expect(tile).toBeInViewport({ ratio: 0.98 });
    expect(page.viewportSize()).toEqual({ width: 1920, height: 1080 });
    expect(await page.locator('#screen').boundingBox()).toEqual(screenBefore);
    await page.screenshot({ path: `/tmp/winoid-branding-home-${scale}-wide.png` });
  });
}

test('mocked native browser state updates preserve the DOM title and task LinBrowser suffix (not native UI)', async ({ page }) => {
  await boot(page, { language: 'en', native: true });
  await page.locator('#quick-launch').getByRole('button', { name: 'LinBrowser', exact: true }).click();
  const win = await browserChrome(page);
  await expect(win.locator('.app-ie-reference')).toBeVisible();
  await expect(win.locator('.app-ie-portal')).toBeHidden();
  const publish = (title, home = false, session = 'branding-session') => page.evaluate(({ title, home, session }) => {
    window.dispatchEvent(new CustomEvent('xp:browser', { detail: { event: 'state', sessionId: session, state: {
      mode: 'reference', sessionId: session, activeTabId: 'tab-1', tabs: [{ id: 'tab-1', title, url: home ? '' : 'https://example.invalid/title-fixture', home, loading: false, progress: 100, canGoBack: !home, canGoForward: false }],
    } } }));
  }, { title, home, session });
  await publish('Fixture page');
  await expect(win.locator('.xp-title')).toHaveText('Fixture page - LinBrowser');
  await browserChrome(page);
  await publish('Wrong session', false, 'unrelated-session');
  await expect(win.locator('.xp-title')).toHaveText('Fixture page - LinBrowser');
  await publish('你好 · Example');
  await expect(win.locator('.xp-title')).toHaveText('你好 · Example - LinBrowser');
  await browserChrome(page);
  await publish('Home', true);
  await expect(win.locator('.xp-title')).toHaveText('Welcome to LinBrowser - LinBrowser');
  await win.locator('.win-close').click();
  await publish('Late event');
  await expect(win).toHaveCount(0);
});

test('visible application brand is winoid in the document, About and System panel', async ({ page }) => {
  await boot(page, { language: 'en' });
  await expect(page).toHaveTitle(/winoid/);
  await page.evaluate(() => XP.launch('winver'));
  await expect(page.locator('.app-about-brand')).toHaveText('winoid');
  await page.locator('.xp-window:has(.app-about) .win-close').click();
  await page.evaluate(() => XP.launch('system'));
  await expect(page.locator('.xpf-system-banner strong')).toHaveText('winoid');
});
