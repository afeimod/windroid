import { test, expect } from '@playwright/test';
const player = page => page.locator('.xp-window[data-window-id="video-player"]');
const calls = page => page.evaluate(() => window.videoCalls);

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('winoid.setting.welcomed', 'true');
    window.videoCalls = [];
    window.videoState = { sessionId: 'native-video-session', status: 'idle', ready: false, playing: false, positionMs: 0, durationMs: 0, options: { rate: 1, volume: 100, muted: false, repeat: 'off', aspect: 'fit', resume: true, brightness: .7 }, audioTracks: [{ id: 1, name: '中文' }, { id: 2, name: 'English' }], audioTrack: 1, subtitleTracks: [{ id: -1, name: '禁用' }, { id: 3, name: '简体中文' }], subtitleTrack: -1, playlist: [{ index: 0, name: 'movie.mp4' }, { index: 1, name: 'second.mkv' }], playlistIndex: 0, loop: { aMs: -1, bMs: -1 }, locked: false, engine: 'Android MediaPlayer' };
    window.WinoidNative = { postMessage(raw) {
      const m = JSON.parse(raw); videoCalls.push(m); if (!m.requestId) return;
      if (m.type === 'video') {
        if (m.action === 'open') Object.assign(videoState, { status: 'playing', ready: true, playing: true, name: 'movie.mp4', durationMs: 120000 });
        if (m.action === 'pause') Object.assign(videoState, { status: 'paused', playing: false });
        if (m.action === 'play') Object.assign(videoState, { status: 'playing', playing: true });
        if (m.action === 'seek') videoState.positionMs = m.positionMs;
        if (m.action === 'configure') Object.assign(videoState.options, m.options);
        if (m.action === 'audioTrack') videoState.audioTrack = m.trackId;
        if (m.action === 'subtitleTrack') videoState.subtitleTrack = m.trackId;
        if (m.action === 'lock') videoState.locked = m.locked;
        if (m.action === 'setLoop') videoState.loop = { aMs: m.aMs, bMs: m.bMs };
        if (m.action === 'setSleep') videoState.sleepRemainingMs = m.minutes * 60000;
        if (m.action === 'stop') Object.assign(videoState, { playing: false, ready: false, status: 'stopped' });
        if (m.action === 'selectItem' || m.action === 'next' || m.action === 'previous') {
          videoState.playlistIndex = m.action === 'selectItem' ? m.index : 1 - videoState.playlistIndex;
          videoState.name = videoState.playlist[videoState.playlistIndex].name;
        }
      }
      const data = m.type === 'video' ? { ...videoState } : {};
      const delay = m.type === 'video' && m.action === 'attach' ? (window.attachDelay || 0) : 0;
      setTimeout(() => WinoidNative.onmessage?.({ data: JSON.stringify({ requestId: m.requestId, type: m.type, ok: true, data }) }), delay);
    } };
  });
  await page.goto('/');
  await page.waitForFunction(() => window.XP?.appsReady && window.XP?.media);
});

test('native video opens opaque large storage entries and controls play, pause and seek', async ({ page }) => {
  await page.evaluate(() => XP.media.open({ source: 'storage', session: 'storage-session', entryId: 'opaque-large-video', name: 'movie.mp4', size: 4e9 }));
  await expect(player(page).getByRole('button', { name: '暂停', exact: true })).toBeEnabled();
  await expect(player(page).locator('video,audio,input[type=file]')).toHaveCount(0);
  const opened = (await calls(page)).find(m => m.type === 'video' && m.action === 'open');
  expect(opened).toMatchObject({ source: 'storage', session: 'storage-session', entryId: 'opaque-large-video' });
  expect(opened).not.toHaveProperty('base64');
  expect((await calls(page)).some(m => m.type === 'desktopMedia')).toBe(false);
  await player(page).getByRole('button', { name: '暂停', exact: true }).click();
  await expect(player(page).getByRole('button', { name: '播放', exact: true })).toBeEnabled();
  await player(page).getByRole('button', { name: '播放', exact: true }).click();
  await player(page).locator('.app-video-seek').evaluate(el => { el.value = '45000'; el.dispatchEvent(new Event('change', { bubbles: true })); });
  await expect.poll(async () => (await calls(page)).some(m => m.action === 'seek' && m.positionMs === 45000)).toBe(true);
  await expect(player(page).locator('.app-video-time')).toHaveText('00:45 / 02:00');
  await expect(player(page).getByRole('button', { name: '系统文件…' })).toHaveCount(0);
  await player(page).locator('.app-toolbar').getByRole('button', { name: '关闭', exact: true }).click();
  await expect.poll(async () => (await calls(page)).some(m => m.action === 'detach' && m.sessionId === 'native-video-session')).toBe(true);
});

test('video layout follows maximize, occlusion, lyric input holes and minimize', async ({ page }) => {
  await page.evaluate(() => { XP.music.lyricInputRegions = r => [{ x: r.x + 2, y: r.y + 2, width: 80, height: 25 }]; XP.launch('video'); });
  await expect.poll(async () => (await calls(page)).some(m => m.type === 'videoLayout' && m.visible && m.inputHoles.length)).toBe(true);
  const initial = (await calls(page)).filter(m => m.type === 'videoLayout').at(-1);
  await page.evaluate(() => XP.getWindow('video-player').maximize());
  await expect.poll(async () => (await calls(page)).filter(m => m.type === 'videoLayout').at(-1)?.rect.width).toBeGreaterThan(initial.rect.width);
  await page.evaluate(() => XP.openWindow({ id: 'video-cover', title: 'Cover', width: 600, height: 500, content: document.createElement('div') }));
  await expect.poll(async () => (await calls(page)).filter(m => m.type === 'videoLayout').at(-1)?.occluders.length).toBeGreaterThan(0);
  await page.evaluate(() => XP.getWindow('video-player').minimize());
  await expect.poll(async () => (await calls(page)).filter(m => m.type === 'videoLayout').at(-1)?.visible).toBe(false);
  await page.evaluate(() => XP.getWindow('video-player').focus());
  await expect.poll(async () => (await calls(page)).filter(m => m.type === 'videoLayout').at(-1)?.visible).toBe(true);
});

test('legacy entry aliases share Video Player and show native decoding errors', async ({ page }) => {
  await page.evaluate(() => { for (const app of ['media', 'wmplayer', 'mediaplayer', 'media-player', 'video-player']) XP.launch(app); });
  await expect(player(page)).toHaveCount(1);
  await expect(player(page)).toHaveAttribute('aria-label', '视频播放器');
  await expect.poll(async () => (await calls(page)).some(m => m.action === 'attach')).toBe(true);
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('xp:video', { detail: { sessionId: 'native-video-session', event: 'state', state: { status: 'error', error: 'unsupported_video' } } })));
  await expect(player(page).locator('.app-status')).toContainText('无法解码此视频');
});

test('closing during attach detaches late native session', async ({ page }) => {
  await page.evaluate(() => { window.attachDelay = 150; XP.launch('video'); XP.getWindow('video-player').close(); });
  await expect(player(page)).toHaveCount(0);
  await expect.poll(async () => (await calls(page)).some(m => m.action === 'detach')).toBe(true);
});

async function openMovie(page) {
  await page.evaluate(() => XP.media.open({ source: 'storage', session: 'storage-session', entryId: 'movie' }));
  await expect(player(page).getByRole('button', { name: '暂停', exact: true })).toBeEnabled();
}
async function assertAction(page, action, fields = {}) {
  const contains = (actual, expected) => Object.entries(expected).every(([key, value]) => value && typeof value === 'object' && !Array.isArray(value)
    ? actual?.[key] && contains(actual[key], value)
    : actual?.[key] === value);
  await expect.poll(async () => (await calls(page)).some(message => message.action === action && contains(message, fields)), { message: JSON.stringify(await calls(page)) }).toBe(true);
}
async function choose(page, label, option) {
  const combo = player(page).getByRole('combobox', { name: label, exact: true });
  await expect(combo).toBeEnabled();
  await combo.click();
  const optionButton = page.locator('.xp-control-list[role="listbox"] .xp-control-option').filter({ hasText: option });
  if (await optionButton.count()) {
    await optionButton.click();
  } else {
    await combo.press('Enter').catch(() => {});
    const source = player(page).locator('select').filter({ has: page.locator(`option:has-text("${option}")`) }).last();
    await source.evaluate((el, text) => { const option = [...el.options].find(item => item.textContent === text); if (!option) throw new Error('option not found'); el.value = option.value; el.dispatchEvent(new Event('change', { bubbles: true })); }, option);
  }
}

test('settings configure native playback, timing, appearance and real track selection', async ({ page }) => {
  await openMovie(page);
  await player(page).getByRole('button', { name: '设置', exact: true }).click();
  const p = player(page);
  await expect(p.getByLabel('解码模式')).toHaveCount(0);
  await expect(p.getByLabel('音频延迟（毫秒）')).toHaveCount(0);
  await expect(p.getByLabel('播放速度（倍）')).toBeEnabled();
  await p.getByLabel('播放速度（倍）').fill('1.75');
  await p.getByLabel('播放速度（倍）').dispatchEvent('change');
  await assertAction(page, 'configure', { options: { rate: 1.75 } });
  await p.getByLabel('音量（0–100%）').fill('65');
  await p.getByLabel('音量（0–100%）').dispatchEvent('change');
  await assertAction(page, 'configure', { options: { volume: 65 } });
  await p.getByLabel('外挂字幕延迟（毫秒）').fill('-300');
  await p.getByLabel('外挂字幕延迟（毫秒）').dispatchEvent('change');
  await assertAction(page, 'configure', { options: { subtitleDelayMs: -300 } });
  await choose(page, '字幕编码', 'GB18030');
  await assertAction(page, 'configure', { options: { subtitleEncoding: 'GB18030' } });
  await choose(page, '音轨', 'English');
  await assertAction(page, 'audioTrack', { trackId: 2 });
  await choose(page, '字幕轨', '简体中文');
  await assertAction(page, 'subtitleTrack', { trackId: 3 });
  await p.getByRole('button', { name: '载入外挂字幕…' }).click();
  await assertAction(page, 'pickSubtitle');
  await choose(page, '睡眠定时', '30 分钟');
  await assertAction(page, 'setSleep', { minutes: 30 });
  await expect(p.locator('.app-video-settings')).toContainText('剩余 30:00');
  await expect(p.locator('.app-video-settings')).toContainText('Android MediaPlayer');
});

test('AB repeat and lock preserve an accessible unlock action and block input', async ({ page }) => {
  await openMovie(page);
  const p = player(page), range = p.locator('.app-video-seek');
  await range.evaluate(el => { el.value = '10000'; el.dispatchEvent(new Event('change', { bubbles: true })); });
  await expect(p.getByRole('button', { name: '设 A 点' })).toBeEnabled();
  await p.getByRole('button', { name: '设 A 点' }).click();
  await range.evaluate(el => { el.value = '25000'; el.dispatchEvent(new Event('change', { bubbles: true })); });
  await expect(p.getByRole('button', { name: '设 B 点' })).toBeEnabled();
  await p.getByRole('button', { name: '设 B 点' }).click();
  await assertAction(page, 'setLoop', { aMs: 10000, bMs: 25000 });
  await expect(p.locator('.app-video-loop')).toHaveText('A 00:10 → B 00:25');
  await p.getByRole('button', { name: '锁定', exact: true }).click();
  await assertAction(page, 'lock', { locked: true });
  await expect(p.getByRole('button', { name: '暂停', exact: true })).toBeDisabled();
  await expect(range).toBeDisabled();
  await expect(p.getByRole('button', { name: '打开视频…' })).toBeDisabled();
  const before = (await calls(page)).filter(m => m.type === 'video').length;
  await p.locator('.app-video-stage').focus(); await page.keyboard.press('Space');
  await p.locator('.app-video-stage').dispatchEvent('xp:desktop-pointer', { detail: { type: 'click', x: 200, y: 200 } });
  expect((await calls(page)).filter(m => m.type === 'video').length).toBe(before);
  await p.getByRole('button', { name: '解锁', exact: true }).click();
  await assertAction(page, 'lock', { locked: false });
  await expect(p.getByRole('button', { name: '暂停', exact: true })).toBeEnabled();
  await p.getByRole('button', { name: '清除 A-B' }).click();
  await assertAction(page, 'setLoop', { aMs: -1, bMs: -1 });
});

test('playlist search, transport and keyboard forward session-scoped actions', async ({ page }) => {
  await openMovie(page); const p = player(page);
  await p.getByRole('button', { name: '播放列表', exact: true }).click();
  await p.getByLabel('搜索文件名').fill('second');
  await expect(p.locator('.app-video-items button')).toHaveCount(1);
  await p.locator('.app-video-items button').click();
  await assertAction(page, 'selectItem', { index: 1, sessionId: 'native-video-session' });
  await expect(p.locator('.app-video-items button')).toHaveAttribute('aria-current', 'true');
  await p.getByRole('button', { name: '上一项', exact: true }).click();
  await assertAction(page, 'previous');
  await p.locator('.app-video-stage').focus(); await page.keyboard.press('ArrowRight');
  await assertAction(page, 'seek', { positionMs: 10000 });
  await expect(p.getByRole('button', { name: '暂停', exact: true })).toBeEnabled();
  await page.keyboard.press('m');
  await assertAction(page, 'configure', { options: { muted: true } });
  await page.keyboard.press('f');
  await expect.poll(() => page.evaluate(() => XP.getWindow('video-player').desktopFullscreen)).toBe(true);
  await page.keyboard.press('Escape');
  await expect.poll(() => page.evaluate(() => XP.getWindow('video-player').desktopFullscreen)).toBe(false);
});

test('panels stay outside native viewport and narrow windows keep controls within bounds', async ({ page }) => {
  await openMovie(page); const p = player(page);
  const initial = await p.locator('.app-video-stage').boundingBox();
  await p.getByRole('button', { name: '设置', exact: true }).click();
  const stage = await p.locator('.app-video-stage').boundingBox(), panel = await p.locator('.app-video-panel').boundingBox();
  expect(stage.width).toBeLessThan(initial.width); expect(stage.x + stage.width).toBeLessThanOrEqual(panel.x + 1);
  await expect.poll(async () => (await calls(page)).filter(m => m.type === 'videoLayout').at(-1)?.rect.width).toBeLessThan(initial.width);
  await page.evaluate(() => { const w = XP.getWindow('video-player'); w.el.style.width = '390px'; w.el.style.height = '420px'; });
  await expect.poll(() => p.locator('.app-video-viewer').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await expect(p.getByRole('button', { name: '锁定', exact: true })).toBeInViewport();
  await p.locator('.app-video-panel').evaluate(el => el.scrollTop = el.scrollHeight);
  await expect(p.getByRole('button', { name: '恢复播放器默认设置' })).toBeInViewport();
});
test('events from stale sessions cannot change controls or source identity', async ({ page }) => {
  await openMovie(page);
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('xp:video', { detail: { sessionId: 'stale-session', event: 'state', state: { name: 'wrong.mkv', locked: true, error: 'unsupported_video' } } })));
  await expect(player(page).getByRole('button', { name: '锁定', exact: true })).toBeEnabled();
  await expect(player(page).locator('.app-status')).toContainText('movie.mp4');
  await expect(player(page).locator('.app-status')).not.toContainText('wrong.mkv');
});

test('fullscreen closes panels, hides DOM controls, fills the stage and marks layout fullscreen', async ({ page }) => {
  await openMovie(page);
  const p = player(page);
  await p.getByRole('button', { name: '设置', exact: true }).click();
  await expect(p.locator('.app-video-panel')).toBeVisible();
  await p.getByRole('button', { name: '全屏', exact: true }).click();
  await expect.poll(() => page.evaluate(() => XP.getWindow('video-player').desktopFullscreen)).toBe(true);
  await expect(p.locator('.app-video-panel')).toBeHidden();
  await expect(p.locator('.app-toolbar')).toBeHidden();
  await expect(p.locator('.app-video-controls')).toBeHidden();
  await expect(p.locator('.app-status')).toBeHidden();
  await expect(p.locator('.app-video-viewer')).toHaveAttribute('data-fullscreen', 'true');
  const viewport = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
  const stage = await p.locator('.app-video-stage').boundingBox();
  expect(stage).not.toBeNull();
  expect(stage.width).toBeGreaterThanOrEqual(viewport.width - 2);
  expect(stage.height).toBeGreaterThanOrEqual(viewport.height - 2);
  await expect.poll(async () => (await calls(page)).filter(m => m.type === 'videoLayout').at(-1)?.fullscreen).toBe(true);
});

test('matching native fullscreen exit changes only the active session', async ({ page }) => {
  await openMovie(page);
  const p = player(page);
  await p.getByRole('button', { name: '全屏', exact: true }).click();
  await expect.poll(() => page.evaluate(() => XP.getWindow('video-player').desktopFullscreen)).toBe(true);
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('xp:video', { detail: { sessionId: 'stale-session', event: 'exitFullscreen' } })));
  await expect.poll(() => page.evaluate(() => XP.getWindow('video-player').desktopFullscreen)).toBe(true);
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('xp:video', { detail: { sessionId: 'native-video-session', event: 'exitFullscreen' } })));
  await expect.poll(() => page.evaluate(() => XP.getWindow('video-player').desktopFullscreen)).toBe(false);
});

test('locked fullscreen still forwards native clicks while locked window blocks them', async ({ page }) => {
  await openMovie(page);
  const p = player(page);
  await p.getByRole('button', { name: '全屏', exact: true }).click();
  await expect.poll(() => page.evaluate(() => XP.getWindow('video-player').desktopFullscreen)).toBe(true);
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('xp:video', { detail: { sessionId: 'native-video-session', event: 'state', state: { locked: true } } })));
  await p.locator('.app-video-stage').evaluate(el => { const r = el.getBoundingClientRect(); el.dispatchEvent(new CustomEvent('xp:desktop-pointer', { bubbles: true, detail: { type: 'click', x: r.left + r.width / 2, y: r.top + r.height / 2 } })); });
  await expect.poll(async () => (await calls(page)).filter(m => m.type === 'videoInput').length).toBe(1);
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('xp:video', { detail: { sessionId: 'native-video-session', event: 'exitFullscreen' } })));
  await expect.poll(() => page.evaluate(() => XP.getWindow('video-player').desktopFullscreen)).toBe(false);
  const normalBox = await p.locator('.app-video-stage').boundingBox();
  await p.locator('.app-video-stage').dispatchEvent('xp:desktop-pointer', { detail: { type: 'click', x: normalBox.x + normalBox.width / 2, y: normalBox.y + normalBox.height / 2 } });
  await expect.poll(async () => (await calls(page)).filter(m => m.type === 'videoInput').length).toBe(1);
});


test('action icons remain visible and change with playback and lock state', async ({ page }) => {
  await openMovie(page);
  const p = player(page);
  const pause = p.getByRole('button', { name: '暂停', exact: true });
  const pausePath = await pause.locator('path').getAttribute('d');
  await expect(pause.locator('svg')).toBeVisible();
  await pause.click();
  const play = p.getByRole('button', { name: '播放', exact: true });
  await expect(play).toBeEnabled();
  await expect(play.locator('svg')).toBeVisible();
  expect(await play.locator('path').getAttribute('d')).not.toBe(pausePath);
  const lock = p.getByRole('button', { name: '锁定', exact: true });
  const lockPath = await lock.locator('path').getAttribute('d');
  await lock.click();
  const unlock = p.getByRole('button', { name: '解锁', exact: true });
  await expect(unlock).toBeEnabled();
  await expect(unlock.locator('svg')).toBeVisible();
  expect(await unlock.locator('path').getAttribute('d')).not.toBe(lockPath);
  await unlock.click();
  await p.getByRole('button', { name: '设置', exact: true }).click();
  for (const action of await p.locator('.app-video-action:visible').all()) {
    await expect(action.locator('svg')).toBeVisible();
    expect(await action.getAttribute('aria-label')).toBeTruthy();
  }
});
