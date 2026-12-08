import { test, expect } from '@playwright/test';

const win = (page, id) => page.locator(`.xp-window[data-window-id="${id}"]`);
const thumbnailCalls = page => page.evaluate(() => previewTest.calls.filter(call => call.type === 'desktopMedia' && call.action === 'thumbnail'));
const settleFrames = page => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));

async function boot(page) {
  await page.addInitScript(() => {
    localStorage.setItem('winoid.setting.welcomed', 'true');
    localStorage.setItem('winoid.setting.language', JSON.stringify('en'));
    const canvas = document.createElement('canvas');
    canvas.width = 96; canvas.height = 60;
    const context = canvas.getContext('2d');
    context.fillStyle = '#12c864'; context.fillRect(0, 0, 48, 60);
    context.fillStyle = '#3040e0'; context.fillRect(48, 0, 48, 60);
    const jpeg = canvas.toDataURL('image/jpeg', .9);
    const state = window.previewTest = {
      jpeg, calls: [], pending: [], active: 0, peak: 0, hold: false,
      session: 'preview-session-1', folders: { 'phone-root': [] }, overrides: {}, observers: []
    };
    const Observer = window.IntersectionObserver;
    if (Observer) window.IntersectionObserver = class extends Observer {
      constructor(callback, options) { super(callback, options); state.observers.push(options); }
    };
    state.flush = () => { const pending = state.pending.splice(0); pending.forEach(finish => finish()); };
    window.WinoidNative = {
      postMessage(raw) {
        const request = JSON.parse(raw); state.calls.push(request);
        if (!request.requestId) return;
        let data = {};
        if (request.type === 'getDeviceInfo') data = { model: 'Playwright fixture', sdkInt: 35, installedApps: [] };
        if (request.type === 'storageLocal') data = { session: state.session, root: { id: 'phone-root', name: 'Phone fixtures', kind: 'directory' }, readOnly: false };
        if (request.type === 'storageList') {
          const entries = state.folders[request.id] || [], offset = request.offset || 0, limit = request.limit || 200;
          data = { session: request.session, entries: entries.slice(offset, offset + limit), nextOffset: offset + limit < entries.length ? offset + limit : null };
        }
        if (request.type === 'music' && request.action === 'attach') data = { sessionId: 'preview-music' };
        if (request.type === 'desktopMedia' && request.action === 'open') data = { assetToken: 'preview-' + request.id, url: location.origin + '/__media/' + request.id, mime: 'image/jpeg', name: request.id };
        if (request.type === 'desktopMedia' && request.action === 'thumbnail') {
          const entry = Object.values(state.folders).flat().find(item => item.id === request.id);
          const kind = /\.mp4$/i.test(entry?.name || '') ? 'video' : /\.mp3$/i.test(entry?.name || '') ? 'audio' : /\.pdf$/i.test(entry?.name || '') ? 'document' : 'image';
          data = state.overrides[request.id] || { available: true, encoding: 'base64', mime: 'image/jpeg', base64: jpeg.split(',')[1], width: 96, height: 60, kind };
          state.active++; state.peak = Math.max(state.peak, state.active);
          const finish = () => { state.active--; reply(); };
          if (state.hold) state.pending.push(finish); else setTimeout(finish, 0);
          return;
        }
        setTimeout(reply, 0);
        function reply() { window.WinoidNative.onmessage?.({ data: JSON.stringify({ requestId: request.requestId, type: request.type, ok: true, data }) }); }
      }
    };
  });
  await page.goto('/');
  await page.waitForFunction(() => window.XP?.appsReady && XP.filePreviews && XP.phoneExplorer);
}

async function scopeFixture(page, files, { height = 170, rowHeight = 72 } = {}) {
  await page.evaluate(({ files, height, rowHeight }) => {
    const root = document.createElement('div'); root.id = 'preview-scope';
    root.style.cssText = `position:fixed;left:10px;top:10px;width:310px;height:${height}px;overflow:auto;z-index:999999;background:white`;
    document.body.append(root);
    const scope = XP.filePreviews.createScope(root);
    Object.assign(previewTest, { scope, root, slots: [] });
    previewTest.attach = file => {
      const row = document.createElement('button'); row.style.cssText = `display:block;width:260px;height:${rowHeight}px`;
      row.dataset.testEntry = file.entryId; const image = XP.image('pictures'); row.append(image); root.append(row);
      scope.attach(image, file); previewTest.slots.push(row.querySelector('.file-preview-slot'));
    };
    files.forEach(previewTest.attach);
  }, { files, height, rowHeight });
}

async function decodedPixels(image) {
  return image.evaluate(img => {
    const canvas = document.createElement('canvas'); canvas.width = img.naturalWidth; canvas.height = img.naturalHeight;
    const context = canvas.getContext('2d'); context.drawImage(img, 0, 0);
    return { width: img.naturalWidth, height: img.naturalHeight, left: [...context.getImageData(canvas.width / 4, canvas.height / 2, 1, 1).data], right: [...context.getImageData(canvas.width * .75, canvas.height / 2, 1, 1).data], complete: img.complete, source: img.src };
  });
}

const phoneFile = (entryId, extra = {}) => ({ name: entryId + '.jpg', mime: 'application/octet-stream', kind: 'file', session: 'preview-session-1', entryId, modified: 100, size: 1024, ...extra });

test.beforeEach(async ({ page }) => boot(page));

test('C: image thumbnails contain real resized pixels and retain selection, details, and full viewer', async ({ page }) => {
  const fileId = await page.evaluate(() => {
    const canvas = document.createElement('canvas'); canvas.width = 320; canvas.height = 160;
    const context = canvas.getContext('2d'); context.fillStyle = '#ed2020'; context.fillRect(0, 0, 160, 160); context.fillStyle = '#2040ed'; context.fillRect(160, 0, 160, 160);
    const file = XP.fs.create('pictures', 'Pixel proof.png', canvas.toDataURL('image/png'), 'image/png');
    XP.launch('explorer', { path: 'pictures' }); return file.id;
  });
  const explorer = win(page, 'explorer'), row = explorer.locator(`[data-file-id="${fileId}"]`), slot = row.locator('.file-preview-slot');
  await expect(slot).toHaveAttribute('data-preview-kind', 'image');
  await expect(slot).toHaveAttribute('data-preview-state', 'ready');
  await expect(slot).toHaveClass(/\bready\b/);
  const pixels = await decodedPixels(slot.locator('img'));
  expect(pixels).toMatchObject({ width: 160, height: 80, complete: true });
  expect(pixels.source).toMatch(/^data:image\/jpeg;base64,/);
  expect(pixels.left[0]).toBeGreaterThan(200); expect(pixels.left[2]).toBeLessThan(70);
  expect(pixels.right[2]).toBeGreaterThan(200); expect(pixels.right[0]).toBeLessThan(70);
  await row.click({ position: { x: 40, y: 30 } });
  await expect(row).toHaveClass(/\bselected\b/);
  await explorer.getByRole('button', { name: 'Views', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Details', exact: true }).click();
  await expect(explorer.locator('.app-file-view')).toHaveClass(/app-view-details/);
  await expect(row).toHaveClass(/\bselected\b/);
  await expect(slot).toHaveAttribute('data-preview-state', 'ready');
  expect(await slot.evaluate(element => ({ width: element.getBoundingClientRect().width, height: element.getBoundingClientRect().height }))).toEqual({ width: 16, height: 16 });
  await row.dblclick();
  await expect(win(page, 'image-' + fileId).locator('.app-image-content')).toBeVisible();
  await expect.poll(() => win(page, 'image-' + fileId).locator('.app-image-content').evaluate(img => img.naturalWidth)).toBe(320);
  expect(await thumbnailCalls(page)).toHaveLength(0);
});

test('D: photo, video, audio and PDF rows use native JPEGs, preserve opening, and fail quietly', async ({ page }) => {
  const pageErrors = []; page.on('pageerror', error => pageErrors.push(error.message));
  const localOrigin = new URL(page.url()).origin;
  const external = []; page.on('request', request => { if (/^https?:/.test(request.url()) && new URL(request.url()).origin !== localOrigin) external.push(request.url()); });
  await page.evaluate(() => {
    previewTest.hold = true;
    previewTest.folders['phone-root'] = [
      { id: 'photo', name: '01 Photo.jpg' }, { id: 'video', name: '02 Video.mp4' }, { id: 'audio', name: '03 Audio.mp3' }, { id: 'pdf', name: '04 Document.pdf' },
      { id: 'missing', name: '05 Missing.jpg' }, { id: 'corrupt', name: '06 Corrupt.jpg' }
    ].map(entry => ({ kind: 'file', mime: 'application/octet-stream', modified: 100, size: 512, ...entry }));
    previewTest.overrides.missing = { available: false };
    previewTest.overrides.corrupt = { available: true, encoding: 'base64', mime: 'image/jpeg', base64: 'bm90IGEganBlZw==', width: 32, height: 32 };
    XP.launch('phone');
  });
  const storage = win(page, 'phone-storage');
  await expect(storage.locator('.ds-file')).toHaveCount(6);
  await expect.poll(() => page.evaluate(() => previewTest.pending.length)).toBe(2);
  await expect(storage.locator('.file-preview-slot.ready')).toHaveCount(0);
  await page.evaluate(() => { previewTest.hold = false; previewTest.flush(); });
  for (const [id, kind] of [['photo', 'image'], ['video', 'video'], ['audio', 'audio'], ['pdf', 'document']]) {
    const row = storage.locator(`[data-phone-id="${id}"]`), slot = row.locator('.file-preview-slot');
    await row.scrollIntoViewIfNeeded();
    await expect(slot).toHaveAttribute('data-preview-kind', kind);
    await expect(slot).toHaveAttribute('data-preview-state', 'ready');
    const pixels = await decodedPixels(slot.locator('img'));
    expect(pixels).toMatchObject({ width: 96, height: 60, complete: true });
    expect(pixels.source).toMatch(/^data:image\/jpeg;base64,/);
    expect(pixels.left[1]).toBeGreaterThan(160); expect(pixels.right[2]).toBeGreaterThan(160);
    await row.click({ position: { x: 40, y: 30 } }); await expect(row).toHaveClass(/\bselected\b/);
  }
  for (const id of ['missing', 'corrupt']) {
    const slot = storage.locator(`[data-phone-id="${id}"] .file-preview-slot`); await slot.scrollIntoViewIfNeeded();
    await expect(slot).toHaveAttribute('data-preview-state', 'unavailable'); await expect(slot).not.toHaveClass(/\bready\b/);
    await expect(slot.locator('img')).not.toHaveAttribute('src', /^data:image\/jpeg/);
  }
  const calls = await page.evaluate(() => previewTest.calls);
  expect(calls.filter(call => call.type === 'desktopMedia').every(call => call.action === 'thumbnail' && call.maxEdge === 160 && call.session === 'preview-session-1')).toBe(true);
  expect(calls.some(call => ['storageRead', 'storageOpen', 'openExternal', 'openSystemApp'].includes(call.type))).toBe(false);
  await storage.locator('.ds-file-area').evaluate(area => { area.scrollTop = 0; });
  await settleFrames(page);
  await page.screenshot({ path: '/tmp/winoid-file-previews.png' });
  const jpeg = await page.evaluate(() => previewTest.jpeg.split(',')[1]);
  await page.route('**/__media/**', route => route.fulfill({ contentType: 'image/jpeg', body: Buffer.from(jpeg, 'base64') }));
  await storage.locator('[data-phone-id="photo"]').dblclick();
  await expect(win(page, 'image-photo').locator('.app-image-content')).toBeVisible();
  await expect.poll(() => win(page, 'image-photo').locator('.app-image-content').evaluate(img => img.naturalWidth)).toBe(96);
  expect((await page.evaluate(() => previewTest.calls)).filter(call => call.type === 'desktopMedia' && call.action === 'open')).toEqual([expect.objectContaining({ session: 'preview-session-1', id: 'photo' })]);
  expect(pageErrors).toEqual([]); expect(external).toEqual([]);
});

test('large D: directory only starts nearby work and never exceeds two native requests', async ({ page }) => {
  await page.evaluate(() => {
    previewTest.hold = true;
    previewTest.folders['phone-root'] = Array.from({ length: 1000 }, (_, index) => ({ id: 'large-' + index, name: `Photo ${String(index).padStart(4, '0')}.jpg`, kind: 'file', mime: 'image/jpeg', modified: 100, size: 1024 }));
    XP.launch('phone');
  });
  const storage = win(page, 'phone-storage'), area = storage.locator('.ds-file-area');
  await expect(storage.locator('.ds-file')).toHaveCount(1000);
  await expect.poll(() => page.evaluate(() => previewTest.active)).toBe(2);
  await page.evaluate(() => { previewTest.hold = false; previewTest.flush(); });
  await expect.poll(() => page.evaluate(() => previewTest.active)).toBe(0);
  await settleFrames(page);
  const first = await thumbnailCalls(page);
  expect(first.length).toBeGreaterThan(0); expect(first.length).toBeLessThan(60);
  expect(first.some(call => call.id === 'large-999')).toBe(false);
  expect(await page.evaluate(() => previewTest.observers.some(options => options.root === document.querySelector('.ds-file-area') && options.rootMargin.includes('120px')))).toBe(true);
  await page.evaluate(() => { previewTest.hold = true; });
  await area.evaluate(element => { element.scrollTop = element.scrollHeight; });
  await expect.poll(() => page.evaluate(() => previewTest.active)).toBe(2);
  await page.evaluate(() => { previewTest.hold = false; previewTest.flush(); });
  await expect(storage.locator('[data-phone-id="large-999"] .file-preview-slot')).toHaveAttribute('data-preview-state', 'ready');
  expect((await thumbnailCalls(page)).length).toBeLessThan(100);
  expect(await page.evaluate(() => previewTest.peak)).toBe(2);
});

test('scope reset/dispose skip queued stale jobs and never paint late results', async ({ page }) => {
  await page.evaluate(() => { previewTest.hold = true; });
  await scopeFixture(page, Array.from({ length: 8 }, (_, index) => phoneFile('stale-' + index)), { height: 650, rowHeight: 70 });
  await expect.poll(() => page.evaluate(() => previewTest.active)).toBe(2);
  await settleFrames(page);
  await page.evaluate(file => {
    previewTest.obsolete = [...previewTest.slots]; previewTest.scope.reset(); previewTest.root.replaceChildren(); previewTest.attach(file);
    previewTest.hold = false; previewTest.flush();
  }, phoneFile('fresh'));
  await expect(page.locator('[data-test-entry="fresh"] .file-preview-slot')).toHaveAttribute('data-preview-state', 'ready');
  expect((await thumbnailCalls(page)).map(call => call.id)).toEqual(['stale-0', 'stale-1', 'fresh']);
  expect(await page.evaluate(() => previewTest.obsolete.every(slot => slot.dataset.previewState === 'pending' && !slot.classList.contains('ready') && !slot.querySelector('img').src.startsWith('data:image/jpeg')))).toBe(true);
  await page.evaluate(file => { previewTest.hold = true; previewTest.attach(file); }, phoneFile('closing'));
  await expect.poll(() => page.evaluate(() => previewTest.pending.length)).toBe(1);
  await page.evaluate(() => {
    previewTest.closedSlot = previewTest.slots.at(-1); previewTest.scope.dispose(); previewTest.root.remove(); previewTest.flush();
  });
  await expect.poll(() => page.evaluate(() => previewTest.active)).toBe(0); await settleFrames(page);
  expect(await page.evaluate(() => ({ state: previewTest.closedSlot.dataset.previewState, ready: previewTest.closedSlot.classList.contains('ready') }))).toEqual({ state: 'pending', ready: false });
});

test('D: navigation, refresh cache, renamed/modified/session isolation, and close stay fresh', async ({ page }) => {
  await page.evaluate(() => {
    previewTest.hold = true;
    previewTest.folders['phone-root'] = [{ id: 'child', name: 'Child', kind: 'directory' }, ...Array.from({ length: 5 }, (_, i) => ({ id: 'old-' + i, name: 'Old ' + i + '.jpg', kind: 'file', mime: 'image/jpeg', modified: 100, size: 1024 }))];
    previewTest.folders.child = [{ id: 'cached', name: 'Cached.jpg', kind: 'file', mime: 'image/jpeg', modified: 100, size: 1024 }];
    XP.launch('phone');
  });
  const storage = win(page, 'phone-storage'), cached = storage.locator('[data-phone-id="cached"] .file-preview-slot');
  await expect.poll(() => page.evaluate(() => previewTest.pending.length)).toBe(2);
  await page.evaluate(() => { previewTest.oldRows = [...document.querySelectorAll('.ds-file .file-preview-slot')]; });
  await storage.locator('[data-phone-id="child"]').dblclick();
  await expect(cached).toBeAttached();
  await page.evaluate(() => { previewTest.hold = false; previewTest.flush(); });
  await expect(cached).toHaveAttribute('data-preview-state', 'ready');
  expect((await thumbnailCalls(page)).filter(call => call.id.startsWith('old-'))).toHaveLength(2);
  expect(await page.evaluate(() => previewTest.oldRows.every(slot => !slot.classList.contains('ready')))).toBe(true);
  const countCached = async () => (await thumbnailCalls(page)).filter(call => call.id === 'cached').length;
  expect(await countCached()).toBe(1);
  await storage.getByRole('button', { name: 'Refresh', exact: true }).click();
  await expect(cached).toHaveAttribute('data-preview-state', 'ready'); expect(await countCached()).toBe(1);
  for (const change of [{ name: 'Renamed.jpg' }, { modified: 200 }, { size: 2048 }]) {
    const previous = await countCached();
    await page.evaluate(change => Object.assign(previewTest.folders.child[0], change), change);
    await storage.getByRole('button', { name: 'Refresh', exact: true }).click();
    await expect(cached).toHaveAttribute('data-preview-state', 'ready'); expect(await countCached()).toBe(previous + 1);
  }
  await page.evaluate(() => { previewTest.session = 'preview-session-2'; XP.getWindow('phone-storage').phoneConnect('shared'); });
  await expect(storage.locator('[data-phone-id="child"]')).toBeVisible();
  await storage.locator('[data-phone-id="child"]').dblclick();
  await expect(cached).toHaveAttribute('data-preview-state', 'ready');
  expect((await thumbnailCalls(page)).filter(call => call.id === 'cached').at(-1).session).toBe('preview-session-2');
  await page.evaluate(() => { delete previewTest.folders.child[0].modified; });
  for (let retry = 0; retry < 2; retry++) {
    const previous = await countCached(); await storage.getByRole('button', { name: 'Refresh', exact: true }).click();
    await expect(cached).toHaveAttribute('data-preview-state', 'ready'); expect(await countCached()).toBe(previous + 1);
  }
  await page.evaluate(() => { previewTest.hold = true; previewTest.folders.child[0].modified = 300; });
  await storage.getByRole('button', { name: 'Refresh', exact: true }).click();
  await expect.poll(() => page.evaluate(() => previewTest.pending.length)).toBe(1);
  await page.evaluate(() => { previewTest.closeSlot = document.querySelector('[data-phone-id="cached"] .file-preview-slot'); });
  await storage.locator('.win-close').click(); await page.evaluate(() => previewTest.flush());
  await expect(storage).toHaveCount(0); await expect.poll(() => page.evaluate(() => previewTest.active)).toBe(0); await settleFrames(page);
  expect(await page.evaluate(() => previewTest.closeSlot.classList.contains('ready'))).toBe(false);
});

test('remote local sources and native URL payloads remain icons without network loads', async ({ page }) => {
  const remote = []; await page.route('https://preview.invalid/**', route => { remote.push(route.request().url()); return route.abort(); });
  await page.evaluate(() => {
    previewTest.remoteImage = XP.fs.create('pictures', 'Remote.jpg', 'https://preview.invalid/photo.jpg', 'image/jpeg');
    previewTest.remoteVideo = XP.fs.create('pictures', 'Remote.mp4', 'https://preview.invalid/movie.mp4', 'video/mp4');
    XP.launch('explorer', { path: 'pictures' });
  });
  const explorer = win(page, 'explorer');
  await expect(explorer.locator('.file-preview-slot[data-preview-state="unavailable"]')).toHaveCount(2);
  await page.evaluate(() => { previewTest.overrides['remote-native'] = { available: true, encoding: 'url', mime: 'image/jpeg', url: 'https://preview.invalid/native.jpg', width: 96, height: 60 }; });
  await scopeFixture(page, [phoneFile('remote-native')]);
  await expect(page.locator('#preview-scope .file-preview-slot')).toHaveAttribute('data-preview-state', 'unavailable');
  expect(remote).toEqual([]);
  expect(await page.evaluate(() => [...document.querySelectorAll('.file-preview-slot img')].every(img => !/^https:\/\/preview\.invalid/.test(img.src)))).toBe(true);
});

test('local WebM thumbnails decode a first frame without playing user video', async ({ page }) => {
  const supported = await page.evaluate(() => typeof MediaRecorder === 'function' && typeof HTMLCanvasElement.prototype.captureStream === 'function' && MediaRecorder.isTypeSupported('video/webm;codecs=vp8'));
  test.skip(!supported, 'Chromium build does not support canvas capture plus VP8 MediaRecorder');
  const fileId = await page.evaluate(async () => {
    const canvas = document.createElement('canvas'); canvas.width = 320; canvas.height = 180;
    const context = canvas.getContext('2d'); context.fillStyle = '#e03020'; context.fillRect(0, 0, 320, 180);
    const stream = canvas.captureStream(10), recorder = new MediaRecorder(stream, { mimeType: 'video/webm;codecs=vp8' }), chunks = [];
    recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
    const stopped = new Promise((resolve, reject) => { recorder.onstop = resolve; recorder.onerror = reject; });
    recorder.start();
    // Generate two frames and a bounded, in-memory WebM; no user media or fixture file is loaded.
    await new Promise(resolve => { let frames = 0; const draw = () => { context.fillRect(0, 0, 320, 180); if (++frames < 12) requestAnimationFrame(draw); else resolve(); }; requestAnimationFrame(draw); });
    recorder.stop(); await stopped; stream.getTracks().forEach(track => track.stop());
    const content = await new Promise(resolve => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.readAsDataURL(new Blob(chunks, { type: 'video/webm' })); });
    previewTest.playCalls = 0; previewTest.createdVideos = [];
    const play = HTMLMediaElement.prototype.play; HTMLMediaElement.prototype.play = function (...args) { previewTest.playCalls++; return play.apply(this, args); };
    const create = document.createElement.bind(document); document.createElement = function (tag, ...args) { const element = create(tag, ...args); if (String(tag).toLowerCase() === 'video') previewTest.createdVideos.push(element); return element; };
    const file = XP.fs.create('pictures', 'Generated.webm', content, 'video/webm'); XP.launch('explorer', { path: 'pictures' }); return file.id;
  });
  const slot = win(page, 'explorer').locator(`[data-file-id="${fileId}"] .file-preview-slot`);
  await expect(slot).toHaveAttribute('data-preview-kind', 'video');
  await expect(slot).toHaveAttribute('data-preview-state', 'ready', { timeout: 9000 });
  const pixels = await decodedPixels(slot.locator('img'));
  expect(pixels).toMatchObject({ width: 160, height: 90, complete: true }); expect(pixels.left[0]).toBeGreaterThan(180);
  expect(await page.evaluate(() => ({ plays: previewTest.playCalls, videos: previewTest.createdVideos.length, cleaned: previewTest.createdVideos.every(video => video.paused && !video.autoplay && !video.hasAttribute('src')) }))).toEqual({ plays: 0, videos: 1, cleaned: true });
  expect(await thumbnailCalls(page)).toHaveLength(0);
});
