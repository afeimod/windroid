import { test, expect } from '@playwright/test';

const windowById = (page, id) => page.locator(`.xp-window[data-window-id="${id}"]`);

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('winoid.setting.welcomed', 'true');
    localStorage.setItem('winoid.setting.language', JSON.stringify('en'));
    const canvas = document.createElement('canvas'); canvas.width = 96; canvas.height = 60;
    const context = canvas.getContext('2d'); context.fillStyle = '#18ba60'; context.fillRect(0, 0, 96, 60);
    const fixture = window.filePickerFixture = {
      jpeg: canvas.toDataURL('image/jpeg'), calls: [],
      entries: [
        { id: 'photo', name: 'preview-photo.jpg', mime: 'application/octet-stream' },
        { id: 'video', name: 'preview-video.mp4', mime: 'application/octet-stream', size: 90 * 1024 * 1024 },
        ...['txt', 'lrc', 'py', 'json'].map(ext => ({ id: ext, name: 'notes.' + ext, mime: 'application/octet-stream' }))
      ].map(entry => ({ kind: 'file', size: 1024, modified: 100, ...entry }))
    };
    window.WinoidNative = { postMessage(raw) {
      const request = JSON.parse(raw); fixture.calls.push(request); if (!request.requestId) return;
      let data = {};
      if (request.type === 'getDeviceInfo') data = { sdkInt: 35, model: 'Picker fixture', installedApps: [] };
      if (request.type === 'storageLocal') data = { session: 'storage-fixture', root: { id: 'root', name: 'Fixtures', kind: 'directory' }, readOnly: false };
      if (request.type === 'storageList' || request.type === 'desktopPicker' && request.action === 'list') data = { session: request.session, entries: fixture.entries, nextOffset: null };
      if (request.action === 'thumbnail') data = { available: true, encoding: 'base64', mime: 'image/jpeg', base64: fixture.jpeg.split(',')[1], width: 96, height: 60 };
      if (request.type === 'desktopMedia' && request.action === 'readText') data = { base64: btoa('storage text ' + request.id) };
      setTimeout(() => WinoidNative.onmessage?.({ data: JSON.stringify({ requestId: request.requestId, type: request.type, ok: true, data }) }), 0);
    } };
  });
  await page.goto('/');
  await page.waitForFunction(() => XP?.appsReady && XP.fileKind && XP.filePreviews);
});

test('TXT, LRC, Python and JSON keep Notepad icons and default text viewers on C: and D:', async ({ page }) => {
  const files = await page.evaluate(() => {
    const files = ['txt', 'lrc', 'py', 'json'].map(ext => XP.fs.create('documents', 'source.' + ext, 'local text ' + ext, 'application/octet-stream'));
    XP.launch('explorer', { path: 'documents' }); XP.launch('phone');
    return files.map(file => ({ id: file.id, name: file.name }));
  });
  const explorer = windowById(page, 'explorer'), phone = windowById(page, 'phone-storage');
  for (const file of files) await expect(explorer.locator(`[data-file-id="${file.id}"] img`)).toHaveAttribute('src', /\/notepad\.png$/);
  for (const ext of ['txt', 'lrc', 'py', 'json']) {
    await expect(phone.locator(`[data-phone-id="${ext}"] img`)).toHaveAttribute('src', /\/notepad\.png$/);
    await page.evaluate(({ id, ext }) => { XP.openFile(id); XP.openPhoneStorageEntry('storage-fixture', { id: ext, name: 'notes.' + ext, mime: 'application/octet-stream', kind: 'file' }); }, { id: files.find(file => file.name.endsWith('.' + ext)).id, ext });
    const id = files.find(file => file.name.endsWith('.' + ext)).id;
    await expect(windowById(page, 'notepad-' + id).locator('textarea')).toHaveValue('local text ' + ext);
    await expect(windowById(page, 'phone-text-storage-fixture-' + ext).locator('textarea')).toHaveValue('storage text ' + ext);
  }
  expect(await page.evaluate(() => ['TXT', 'lrc', 'PY', 'json'].map(ext => XP.fileKind({ name: 'a.' + ext, mime: 'application/unknown' })))).toEqual(['text', 'text', 'text', 'text']);
});

test('import accepts LRC, Python and JSON bytes as text rather than data URLs', async ({ page }) => {
  const chooserPromise = page.waitForEvent('filechooser');
  await page.evaluate(() => { XP.importFiles('documents'); });
  const chooser = await chooserPromise;
  await chooser.setFiles(['lrc', 'py', 'json'].map(ext => ({ name: 'imported.' + ext, mimeType: 'application/octet-stream', buffer: Buffer.from('plain ' + ext) })));
  await expect.poll(() => page.evaluate(() => XP.fs.list('documents').filter(file => file.name.startsWith('imported.')).map(file => [file.name, file.content]).sort())).toEqual([['imported.json', 'plain json'], ['imported.lrc', 'plain lrc'], ['imported.py', 'plain py']]);
});

test('Notepad open dialog and search results show actual virtual image thumbnails', async ({ page }) => {
  await page.evaluate(() => { XP.fs.create('documents', 'preview-local.jpg', filePickerFixture.jpeg, 'image/jpeg'); XP.fs.create('documents', 'preview-code.py', 'print(1)', 'application/octet-stream'); XP.launch('notepad'); });
  await windowById(page, 'notepad').locator('textarea').press('Control+o');
  const picker = page.locator('.xp-window:has(.app-file-picker)');
  const image = picker.locator('.app-picker-file').filter({ hasText: 'preview-local.jpg' }).locator('.file-preview-slot');
  await expect(image).toHaveAttribute('data-preview-state', 'ready');
  await expect(image.locator('img')).toHaveJSProperty('naturalWidth', 96);
  await expect(picker.locator('.app-picker-file').filter({ hasText: 'preview-code.py' }).locator('img')).toHaveAttribute('src', /\/notepad\.png$/);
  await picker.getByRole('button', { name: 'Cancel', exact: true }).click();
  await page.evaluate(() => XP.launch('search'));
  const search = windowById(page, 'search');
  await search.getByRole('textbox').fill('preview-local'); await search.getByRole('button', { name: 'Search', exact: true }).click();
  const result = search.locator('.app-search-result .file-preview-slot');
  await expect(result).toHaveAttribute('data-preview-state', 'ready');
  await expect(result.locator('img')).toHaveJSProperty('naturalWidth', 96);
});

test('picture and background chooser displays native picture and video previews without changing selection', async ({ page }) => {
  await page.evaluate(() => { void XP.image.chooseStorage({ allowVideo: true }); });
  const picker = windowById(page, 'image-picker');
  for (const id of ['photo', 'video']) await expect(picker.locator(`[data-phone-id="${id}"] .file-preview-slot`)).toHaveAttribute('data-preview-state', 'ready');
  const video = picker.locator('[data-phone-id="video"]');
  await video.click(); await expect(video).toHaveClass(/selected/);
  await picker.getByRole('button', { name: 'Use Selected', exact: true }).click();
  await expect(picker).toHaveCount(0);
  expect(await page.evaluate(() => filePickerFixture.calls.filter(call => call.action === 'thumbnail').every(call => call.type === 'desktopMedia' && call.session === 'storage-fixture'))).toBe(true);
});

test('native-owned chooser uses token-bound preview requests and selects a large video by opaque ID', async ({ page }) => {
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('xp:file-picker', { detail: { event: 'open', token: 'picker-session', mode: 'open', title: 'Media picker', types: ['*/*'], roots: [{ id: 'root', name: 'Fixtures', scope: 'app' }] } })));
  const picker = windowById(page, 'desktop-file-picker-picker-session');
  for (const id of ['photo', 'video']) await expect(picker.locator(`[data-picker-id="${id}"] .file-preview-slot`)).toHaveAttribute('data-preview-state', 'ready');
  for (const ext of ['txt', 'lrc', 'py', 'json']) await expect(picker.locator(`[data-picker-id="${ext}"] img`)).toHaveAttribute('src', /\/notepad\.png$/);
  expect(await page.evaluate(() => filePickerFixture.calls.filter(call => call.action === 'thumbnail').map(({ type, token, id, maxEdge, session }) => ({ type, token, id, maxEdge, session })))).toEqual([
    { type: 'desktopPicker', token: 'picker-session', id: 'photo', maxEdge: 160, session: undefined },
    { type: 'desktopPicker', token: 'picker-session', id: 'video', maxEdge: 160, session: undefined }
  ]);
  await picker.locator('[data-picker-id="video"]').click(); await picker.getByRole('button', { name: 'Open', exact: true }).click();
  await expect(picker).toHaveCount(0);
  expect(await page.evaluate(() => filePickerFixture.calls.find(call => call.action === 'select')?.ids)).toEqual(['video']);
});
