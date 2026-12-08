import { test, expect } from '@playwright/test';

const nativeCalls = page => page.evaluate(() => window.mediaCalls || []);
const windowById = (page, id) => page.locator(`.xp-window[data-window-id="${id}"]`);

async function installNativeStub(page) {
  await page.addInitScript(() => {
    localStorage.setItem('winoid.setting.welcomed', 'true');
    window.mediaCalls = [];
    window.failSharedStorage = false;
    window.storageEntries = [
      { id: 'photo-entry', kind: 'file', name: 'photo.jpg', mime: 'application/octet-stream', size: 10 },
      { id: 'video-entry', kind: 'file', name: 'movie.mp4', mime: 'application/octet-stream', size: 20 }
    ];
    window.WinoidNative = {
      postMessage(raw) {
        const request = JSON.parse(raw);
        mediaCalls.push(request);
        if (!request.requestId) return;
        let ok = true, data = {}, error;
        if (request.type === 'storageLocal') {
          if (request.scope === 'shared' && window.failSharedStorage) {
            ok = false; error = 'permission_denied';
          } else {
            data = { session: `${request.scope || 'shared'}-session`, root: { id: `${request.scope || 'shared'}-root`, name: 'Pictures', kind: 'directory' } };
          }
        } else if (request.type === 'storageAllFiles') {
          data = { granted: false };
        } else if (request.type === 'storageList') {
          data = { session: request.session, entries: window.storageEntries, nextOffset: null, parent: { id: request.id, name: 'Pictures', kind: 'directory' } };
        } else if (request.type === 'desktopMedia') {
          if (request.action === 'open') data = { assetToken: `token-${request.id}`, url: `${location.origin}/__media/token-${request.id}`, name: request.id, mime: 'image/jpeg', size: 10 };
          if (request.action === 'readText') data = { base64: 'SGVsbG8=' };
          if (request.action === 'importBackground') {
            const video = request.id === 'video-entry';
            data = { assetId: 'private-background-asset', url: `${location.origin}/__media/background`, mime: video ? 'video/mp4' : 'image/jpeg', name: video ? 'movie.mp4' : 'photo.jpg', size: 20 };
          }
          if (request.action === 'openBackground') data = { url: `${location.origin}/__media/background` };
        } else if (request.type === 'video') {
          data = { sessionId: 'video-session', status: 'idle' };
        } else if (request.type === 'music' && request.action === 'attach') {
          data = { sessionId: 'music-session' };
        }
        setTimeout(() => WinoidNative.onmessage?.({ data: JSON.stringify({ requestId: request.requestId, type: request.type, ok, data, error }) }), 0);
      }
    };
  });
  await page.goto('/');
  await page.waitForFunction(() => window.XP?.appsReady);
}

test.beforeEach(async ({ page }) => installNativeStub(page));

test('phone file associations route image, MP3, MP4 and TXT to desktop viewers', async ({ page }) => {
  expect(await page.evaluate(() => typeof XP.image)).toBe('function');
  expect(await page.evaluate(() => XP.image('computer') instanceof HTMLImageElement)).toBe(true);

  await page.evaluate(() => {
    const session = 'authorized-session';
    XP.openPhoneStorageEntry(session, { id: 'photo-id', kind: 'file', name: 'photo.jpg', mime: 'application/octet-stream' });
    XP.openPhoneStorageEntry(session, { id: 'audio-id', kind: 'file', name: 'track.mp3', mime: 'application/octet-stream' });
    XP.openPhoneStorageEntry(session, { id: 'video-id', kind: 'file', name: 'clip.mp4', mime: 'application/octet-stream' });
    XP.openPhoneStorageEntry(session, { id: 'text-id', kind: 'file', name: 'notes.txt', mime: 'application/octet-stream' });
  });

  await expect.poll(async () => (await nativeCalls(page)).some(call => call.type === 'musicOpen' && call.entryId === 'audio-id')).toBe(true);
  const calls = await nativeCalls(page);
  const mediaOpens = calls.filter(call => call.type === 'desktopMedia' && call.action === 'open').map(call => call.id);
  expect(mediaOpens).toContain('photo-id');
   expect(mediaOpens).not.toContain('video-id');
   expect(calls.find(call => call.type === 'video' && call.action === 'open')).toMatchObject({ source: 'storage', session: 'authorized-session', entryId: 'video-id' });
  expect(calls.some(call => call.type === 'desktopMedia' && call.action === 'readText' && call.id === 'text-id')).toBe(true);
  expect(calls.find(call => call.type === 'musicOpen' && call.entryId === 'audio-id')).toMatchObject({ session: 'authorized-session', entryId: 'audio-id' });
  expect(calls.some(call => call.type === 'storageOpen' || call.action === 'storageOpen' || call.type === 'openSystemApp' || call.type === 'openExternal')).toBe(false);
});

test('Pictures requests shared access and offers app-folder browsing only after an explicit choice', async ({ page }) => {
  await page.evaluate(() => { window.failSharedStorage = true; XP.image.browseStorage(); });
  const browser = windowById(page, 'image-browser');
  await expect(browser.getByRole('button', { name: '共享存储访问…' })).toBeVisible();
  await expect.poll(async () => (await nativeCalls(page)).filter(call => call.type === 'storageLocal').map(call => call.scope)).toEqual(['shared']);

  await browser.getByRole('button', { name: '共享存储访问…' }).click();
  await expect.poll(async () => (await nativeCalls(page)).some(call => call.type === 'storageAllFiles')).toBe(true);
  await expect(browser.getByRole('button', { name: '只浏览应用文件夹' })).toBeVisible();
  expect((await nativeCalls(page)).filter(call => call.type === 'storageLocal').map(call => call.scope)).toEqual(['shared']);

  await browser.getByRole('button', { name: '只浏览应用文件夹' }).click();
  await expect(browser.getByRole('button', { name: /photo\.jpg/ })).toBeVisible();
  expect((await nativeCalls(page)).filter(call => call.type === 'storageLocal').map(call => call.scope)).toEqual(['shared', 'app']);
});

test('Display Properties cancel discards a staged background; Apply imports and persists a video', async ({ page }) => {
  const openProperties = async () => {
    await page.evaluate(() => XP.background.open());
    return windowById(page, 'display-properties');
  };
  const chooseEntry = async (properties, name) => {
    await properties.locator('.app-custom-wallpaper').getByRole('button', { name: '浏览图片和视频…' }).click();
    const picker = windowById(page, 'image-picker');
    await expect(picker.getByRole('button', { name: new RegExp(name.replace('.', '\\.')) })).toBeVisible();
    await picker.getByRole('button', { name: new RegExp(name.replace('.', '\\.')) }).click();
    await picker.getByRole('button', { name: '使用所选项目' }).click();
  };

  let properties = await openProperties();
  await chooseEntry(properties, 'photo.jpg');
  await properties.getByRole('button', { name: '取消', exact: true }).click();
  await expect(properties).toHaveCount(0);
  expect(await page.evaluate(() => XP.getSetting('wallpaper', 'bliss'))).toBe('bliss');
  expect(await page.evaluate(() => XP.getSetting('customWallpaper', null))).toBeNull();
  expect((await nativeCalls(page)).some(call => call.type === 'desktopMedia' && call.action === 'importBackground')).toBe(false);

  properties = await openProperties();
  await chooseEntry(properties, 'movie.mp4');
  await properties.getByRole('button', { name: '应用(A)', exact: true }).click();
  await expect.poll(async () => (await nativeCalls(page)).some(call => call.type === 'desktopMedia' && call.action === 'importBackground' && call.id === 'video-entry')).toBe(true);
  await expect.poll(() => page.evaluate(() => XP.getSetting('wallpaper', 'bliss'))).toBe('custom');
  await expect.poll(() => page.evaluate(() => XP.getSetting('customWallpaper', null)?.mime)).toBe('video/mp4');
  await expect(page.locator('#screen video.xp-custom-wallpaper-video')).toHaveCount(1);
  const backgroundCalls = (await nativeCalls(page)).filter(call => call.type === 'desktopMedia').map(call => call.action);
  expect(backgroundCalls).toContain('openBackground');
});
