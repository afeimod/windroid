import { test, expect } from '@playwright/test';

const MUSIC = '.xp-window[data-window-id="anwind-music-player"]';
const LYRICS = '#anwind-desktop-lyrics-overlay';

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('winoid.setting.welcomed', 'true');
    window.musicCalls = [];
    window.WinoidNative = { postMessage(raw) {
      const m = JSON.parse(raw); musicCalls.push(m);
      if (!m.requestId) return;
      const data = m.action === 'attach' ? { sessionId: 'lyrics-owner', ready: true, nativeLyrics: window.nativeLyricsCapability === true } : {};
      queueMicrotask(() => WinoidNative.onmessage?.({ data: JSON.stringify({ requestId: m.requestId, type: m.type, ok: true, data }) }));
    } };
  });
  await page.goto('/');
  await page.waitForFunction(() => XP?.appsReady);
  await page.evaluate(async () => { const win = XP.launch('music'); await win.ready; });
});
async function publish(page, values = {}, sessionId = 'lyrics-owner') {
  await page.evaluate(({ values, sessionId }) => window.dispatchEvent(new CustomEvent('xp:music', { detail: {
    event: 'lyrics', sessionId, data: { enabled: true, title: 'Song — Artist', text: 'first', translation: '第一行', next: 'second', status: '播放中', fontSize: 28, color: '#ec4141', contextColor: '#336699', opacity: .8, ...values }
  } })), { values, sessionId });
}

test('frameless lyric overlay does not steal focus, survives minimize and is cleaned on player close', async ({ page }) => {
  const active = await page.evaluate(() => { XP.launch('notepad'); return XP.activeWindow.id; });
  await publish(page);
  await expect(page.locator(LYRICS)).toBeVisible();
  await expect(page.locator(`${LYRICS} .xp-titlebar`)).toHaveCount(0);
  await expect(page.locator(`${LYRICS} .app-music-lyric-status`)).toBeHidden();
  expect(await page.evaluate(() => XP.activeWindow.id)).toBe(active);
  await expect(page.locator(`${LYRICS} .app-music-lyric-line`)).toHaveText('first');
  await page.evaluate(() => XP.getWindow('anwind-music-player').minimize());
  await expect(page.locator(MUSIC)).toBeHidden();
  await publish(page, { text: 'second', next: '', status: '已暂停', translation: '' });
  await expect(page.locator(LYRICS)).toBeVisible();
  await expect(page.locator(`${LYRICS} .app-music-lyric-line`)).toHaveText('second');
  await expect(page.locator(`${LYRICS} .app-music-lyric-translation`)).toBeHidden();
  await expect(page.locator(`${LYRICS} .app-music-lyric-status`)).toBeHidden();
  await page.evaluate(() => XP.music.close());
  await expect(page.locator(LYRICS)).toHaveCount(0);
  await publish(page, { text: 'late stale line' });
  await expect(page.locator(LYRICS)).toHaveCount(0);
});

test('lyric text is inert, presentation and alpha are bounded, stale sessions and disable are handled', async ({ page }) => {
  await publish(page, { text: '<img src=x onerror=alert(1)>', fontSize: 999, opacity: -3, color: 'url(javascript:bad)' });
  const line = page.locator(`${LYRICS} .app-music-lyric-line`);
  await expect(line).toHaveText('<img src=x onerror=alert(1)>');
  await expect(line.locator('img')).toHaveCount(0);
  await expect(line).toHaveCSS('font-size', '64px');
  await expect(page.locator(LYRICS)).toHaveCSS('--music-lyric-opacity', '0');
  await expect(page.locator(`${LYRICS} > .app-music-lyric-line`)).toHaveCSS('background-color', 'rgba(16, 16, 24, 0)');
  await publish(page, { text: 'stale' }, 'wrong-owner');
  await expect(line).not.toHaveText('stale');
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('xp:music', { detail: {
    event: 'lyrics', sessionId: 'lyrics-owner', data: { enabled: false }
  } })));
  await expect(page.locator(LYRICS)).toHaveCount(0);
});

test('two-line mode sings upper then lower in stable slots and uses the selected colors', async ({ page }) => {
  await publish(page, { ktv: true, lines: [
    { text: 'one', active: true, progress: .5, slot: 0 }, { text: 'two', active: false, progress: 0, slot: 1 },
  ] });
  await expect(page.locator(LYRICS)).toHaveAttribute('data-lyric-mode', 'pair');
  const rows = page.locator(`${LYRICS} .app-music-lyric-row`);
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toContainText('one');
  await expect(rows.nth(1)).toContainText('two');
  await expect(rows.nth(0)).toHaveClass(/is-active/);
  await expect(rows.nth(0).locator('.app-music-lyric-context')).toHaveClass(/is-karaoke/);
  await expect(rows.nth(0).locator('.app-music-lyric-context')).toHaveCSS('--lyric-progress', '50%');
  await expect(rows.nth(0)).toHaveAttribute('data-pair-slot', '0');
  await expect(rows.nth(0)).toHaveCSS('align-self', 'flex-start');
  await expect(rows.nth(1)).toHaveAttribute('data-pair-slot', '1');
  await expect(rows.nth(1)).toHaveCSS('align-self', 'flex-end');
  await expect(rows.nth(1).locator('.app-music-lyric-context')).toHaveCSS('color', 'rgb(51, 102, 153)');
  const activeText = rows.nth(0).locator('.app-music-lyric-context');
  await expect.poll(() => activeText.evaluate(node => getComputedStyle(node).color)).toBe('rgba(0, 0, 0, 0)');
  await expect.poll(() => activeText.evaluate(node => getComputedStyle(node).backgroundImage)).toContain('rgb(51, 102, 153)');
  await expect(rows.nth(0)).toHaveCSS('background-color', 'rgba(16, 16, 24, 0.8)');
  const firstPairBoxes = await rows.evaluateAll(nodes => nodes.map(node => {
    const r = node.getBoundingClientRect(); return [r.x, r.y];
  }));
  await publish(page, { ktv: true, lines: [
    { text: 'one', active: false, progress: 0, slot: 0 }, { text: 'two', active: true, progress: .25, slot: 1 }
  ] });
  await expect(rows.nth(0)).toContainText('one');
  await expect(rows.nth(0)).not.toHaveClass(/is-active/);
  await expect(rows.nth(1)).toContainText('two');
  await expect(rows.nth(1)).toHaveClass(/is-active/);
  await expect(rows.nth(1).locator('.app-music-lyric-context')).toHaveCSS('--lyric-progress', '25%');
  expect(await rows.evaluateAll(nodes => nodes.map(node => {
    const r = node.getBoundingClientRect(); return [r.x, r.y];
  }))).toEqual(firstPairBoxes);
  await publish(page, { ktv: true, lines: [
    { text: 'three', active: true, progress: .25, slot: 0 }, { text: 'four', active: false, progress: 0, slot: 1 }
  ] });
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toContainText('three');
  await expect(rows.nth(0)).toHaveClass(/is-active/);
  await expect(rows.nth(1)).toContainText('four');
  await expect(rows.nth(1)).not.toHaveClass(/is-active/);
  await expect(rows.nth(1)).toHaveCSS('align-self', 'flex-end');
  await publish(page, { ktv: false, lines: [
    { text: 'old', active: false, slot: 0 }, { text: 'current', active: true, slot: 1 },
    { text: 'preview', active: false, slot: 0 }, { text: 'later', active: false, slot: 1 }
  ] });
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toContainText('old');
  await expect(rows.nth(1)).toContainText('current');
  await expect(rows.nth(1)).toHaveClass(/is-active/);
  await expect(rows.nth(0)).toHaveAttribute('data-pair-slot', '0');
  await expect(rows.nth(1)).toHaveAttribute('data-pair-slot', '1');
});

test('locked lyrics pass real clicks through, remove native input holes and can be unlocked', async ({ page }) => {
  await page.evaluate(async () => {
    XP.music.close(); window.nativeLyricsCapability = true;
    const win = XP.launch('music'); await win.ready;
  });
  await publish(page, { locked: false, fullscreen: true, revision: 1 });
  const overlay = page.locator(LYRICS);
  await page.evaluate(() => {
    const lyric = document.querySelector('#anwind-desktop-lyrics-overlay');
    const r = lyric.getBoundingClientRect();
    const button = document.createElement('button'); button.id = 'under-lyrics';
    button.style.cssText = `position:fixed;left:${r.x}px;top:${r.y}px;width:${r.width}px;height:${r.height}px;z-index:10001`;
    window.underLyricClicks = 0; button.onclick = () => window.underLyricClicks++;
    document.querySelector('#screen').append(button);
  });
  const point = await overlay.boundingBox();
  const x = point.x + point.width / 2, y = point.y + point.height / 2;
  await page.mouse.click(x, y);
  expect(await page.evaluate(() => window.underLyricClicks)).toBe(0);
  await publish(page, { locked: true, fullscreen: true, revision: 2 });
  await expect(overlay).toHaveAttribute('data-locked', 'true');
  await page.mouse.click(x, y);
  expect(await page.evaluate(() => window.underLyricClicks)).toBe(1);
  expect(await page.evaluate(({ x, y }) => XP.music.beginTrackpadLyricsDrag(x, y), { x, y })).toBe(false);
  await expect.poll(() => page.evaluate(() => {
    const g = musicCalls.filter(m => m.type === 'musicLayout').at(-1);
    return g.lyrics.revision === 2 && g.lyrics.visible && XP.music.lyricInputRegions({ x: 0, y: 0, width: innerWidth, height: innerHeight }).length === 0 &&
      !g.inputHoles.some(r => r.x <= 400 && r.x + r.width >= 400 && r.y <= 120 && r.y + r.height >= 120);
  })).toBe(true);
  await publish(page, { locked: false, fullscreen: true, revision: 3 });
  expect(await page.evaluate(({ x, y }) => XP.music.beginTrackpadLyricsDrag(x, y), { x, y })).toBe(true);
  await publish(page, { locked: true, fullscreen: true, revision: 4 });
  const stopped = await overlay.boundingBox();
  expect(await page.evaluate(({ x, y }) => XP.music.moveTrackpadLyricsDragTo(x + 100, y + 100), { x, y })).toBe(false);
  expect(await overlay.boundingBox()).toEqual(stopped);
  await publish(page, { locked: false, fullscreen: true, revision: 5 });
  expect(await page.evaluate(({ x, y }) => XP.music.beginTrackpadLyricsDrag(x, y), { x, y })).toBe(true);
  await page.evaluate(() => XP.music.endTrackpadLyricsDrag());
});

for (const scale of [75, 100, 150]) {
  test(`lyrics reach the screen bottom above the taskbar at ${scale}% scale`, async ({ page }) => {
    await page.evaluate(async scale => {
      XP.music.close(); window.nativeLyricsCapability = true;
      const win = XP.launch('music'); await win.ready;
      XP.saveSetting('uiScale', scale); XP.applySettings();
    }, scale);
    await publish(page, { lines: [{ text: 'upper', active: false }, { text: 'lower', active: true }], revision: 1 });
    const overlay = page.locator(LYRICS);
    const before = await overlay.boundingBox();
    const x = before.x + before.width / 2, y = before.y + before.height / 2;
    expect(await page.evaluate(({ x, y }) => XP.music.beginTrackpadLyricsDrag(x, y), { x, y })).toBe(true);
    await page.evaluate(({ x, y }) => {
      XP.music.moveTrackpadLyricsDragTo(x, y + 2000); XP.music.endTrackpadLyricsDrag();
    }, { x, y });
    const after = await overlay.boundingBox();
    expect(after.y + after.height).toBeCloseTo(768, 0);
    const taskbar = await page.locator('#taskbar').boundingBox();
    expect(after.y + after.height).toBeGreaterThan(taskbar.y);
    expect(await overlay.evaluate(node => +getComputedStyle(node).zIndex)).toBeGreaterThan(10000);
    await expect.poll(() => page.evaluate(() => {
      const layout = musicCalls.filter(m => m.type === 'musicLayout').at(-1);
      const taskbar = document.querySelector('#taskbar').getBoundingClientRect();
      return layout.lyrics.pills.some(p => p.clip[1] + p.clip[3] > taskbar.top && p.clip[1] + p.clip[3] <= innerHeight) &&
        !layout.lyrics.holes.some(r => r[1] >= innerHeight - 50 && r[2] >= innerWidth - 5);
    })).toBe(true);
    await publish(page, { fontSize: 48, lines: [{ text: 'upper', translation: '翻译', active: false }, { text: 'lower', translation: '第二句', active: true }], revision: 2 });
    const resized = await overlay.boundingBox();
    expect(resized.y + resized.height).toBeLessThanOrEqual(768.1);
  });
}

test('paired lyrics occupy left/right screen regions, drag as one block, and reserve the transparent hit area', async ({ page }) => {
  await publish(page, { lines: [
    { text: 'current line', active: true, slot: 0 }, { text: 'next line', active: false, slot: 1 }
  ] });
  const overlay = page.locator(LYRICS), rows = overlay.locator('.app-music-lyric-row');
  await expect(rows).toHaveCount(2);
  const initial = await overlay.boundingBox();
  const leftRow = await rows.nth(0).boundingBox(), rightRow = await rows.nth(1).boundingBox();
  expect(initial.width).toBeGreaterThan(700);
  expect(leftRow.x + leftRow.width).toBeLessThan(rightRow.x);
  expect(rightRow.x - (leftRow.x + leftRow.width)).toBeGreaterThan(350);
  const geometry = await page.evaluate(() => {
    const overlay = document.querySelector('#anwind-desktop-lyrics-overlay'), r = overlay.getBoundingClientRect();
    const layout = musicCalls.filter(m => m.type === 'musicLayout').at(-1);
    const hole = layout?.inputHoles.find(o => o.x <= r.left + r.width / 2 && o.y <= r.top + r.height / 2 && o.x + o.width >= r.left + r.width / 2 && o.y + o.height >= r.top + r.height / 2);
    const pills = layout?.lyrics.pills.filter(p => p.kind === 'row').map(p => p.box) || [];
    return { hit: document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.closest('#anwind-desktop-lyrics-overlay') === overlay, hole: !!hole, pills };
  });
  expect(geometry.hit).toBe(true);
  expect(geometry.hole).toBe(true);
  expect(geometry.pills).toHaveLength(2);
  expect(geometry.pills[0][0] + geometry.pills[0][2]).toBeLessThan(geometry.pills[1][0]);
  await page.mouse.move(initial.x + initial.width / 2, initial.y + initial.height / 2);
  await page.mouse.down();
  await page.mouse.move(initial.x + initial.width / 2 + 60, initial.y + initial.height / 2 + 30);
  await expect.poll(() => overlay.evaluate(node => node.style.transform)).not.toBe('');
  await page.mouse.up();
  const after = await overlay.boundingBox();
  expect(after.x - initial.x).toBeCloseTo(60, 0);
  expect(after.y - initial.y).toBeCloseTo(30, 0);
});


test('multiline overlay renders bounded timed rows, keeps active highlighting and KTV as inert text', async ({ page }) => {
  await publish(page, {
    text: 'middle', next: 'next', fullscreen: true,
    lines: [
      { text: 'before', translation: '前句', active: false, progress: 0 },
      { text: '<b>middle</b>', translation: '中句', active: true, progress: .42 },
      { text: 'after', translation: '', active: false, progress: 0 }
    ], ktv: true
  });
  const rows = page.locator(`${LYRICS} .app-music-lyric-row`);
  await expect(page.locator(LYRICS)).toHaveAttribute('data-lyric-mode', 'fullscreen');
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(0).locator('.app-music-lyric-context')).toHaveText('before');
  await expect(rows.nth(1).locator('.app-music-lyric-context')).toHaveText('<b>middle</b>');
  await expect(rows.nth(1)).toHaveClass(/is-active/);
  await expect(rows.nth(1).locator('.app-music-lyric-context')).toHaveClass(/is-karaoke/);
  await expect(rows.nth(1).locator('.app-music-lyric-row-translation')).toHaveText('中句');
  await expect(rows.nth(2).locator('.app-music-lyric-context')).toHaveText('after');
  await expect(rows.nth(2).locator('.app-music-lyric-context')).toHaveCSS('color', 'rgb(51, 102, 153)');
  await expect(rows.nth(0).locator('.app-music-lyric-row-translation')).toHaveText('前句');
  await publish(page, { lines: Array.from({ length: 40 }, (_, i) => ({ text: `row-${i}`, active: i === 20, progress: 0 })), ktv: false, fullscreen: true });
  await expect(page.locator(`${LYRICS} .app-music-lyric-row`)).toHaveCount(15);
  await expect(page.locator(`${LYRICS} .app-music-lyric-list .is-active`)).toHaveCount(1);
  await expect(page.locator(`${LYRICS} .app-music-lyric-list .is-active`)).toContainText('row-20');
  await expect(page.locator(`${LYRICS} .app-music-lyric-list .is-karaoke`)).toHaveCount(0);
  await publish(page, { lines: Array.from({ length: 15 }, (_, i) => ({ text: `native-row-${i}`, active: i === 14, progress: 0 })), ktv: false, fullscreen: true });
  await expect(page.locator(`${LYRICS} .app-music-lyric-row`)).toHaveCount(15);
  await expect(page.locator(`${LYRICS} .app-music-lyric-row`).first()).toContainText('native-row-0');
  await expect(page.locator(`${LYRICS} .app-music-lyric-list .is-active`)).toContainText('native-row-14');
});

test('frameless lyric overlay is draggable with coalesced transforms and reserves input without cutting native paint', async ({ page }) => {
  await publish(page, { fullscreen: true });
  const before = await page.locator(LYRICS).boundingBox();
  const line = await page.locator(`${LYRICS} > .app-music-lyric-line`).boundingBox();
  await expect.poll(() => page.evaluate(() => {
    const r = document.querySelector('#anwind-desktop-lyrics-overlay > .app-music-lyric-line').getBoundingClientRect();
    const layout = musicCalls.filter(m => m.type === 'musicLayout').at(-1);
    const contains = o => o.x <= r.left + 5 && o.y <= r.top + 5 && o.x + o.width > r.left + 5 && o.y + o.height > r.top + 5;
    return layout?.inputHoles.some(contains) && !layout.occluders.some(contains);
  })).toBe(true);
  await page.mouse.move(line.x + line.width / 2, line.y + line.height / 2);
  await page.mouse.down();
  await page.mouse.move(line.x + line.width / 2 + 40, line.y + line.height / 2 + 26);
  await expect.poll(() => page.locator(LYRICS).evaluate(node => node.style.transform)).not.toBe('');
  await publish(page, { text: 'lyric update during drag', fullscreen: true, status: '播放中' });
  await page.mouse.move(line.x + line.width / 2 + 70, line.y + line.height / 2 + 46);
  await expect.poll(() => page.locator(LYRICS).evaluate(node => node.style.transform)).not.toBe('');
  await page.mouse.up();
  await expect.poll(() => page.locator(LYRICS).evaluate(node => node.style.transform)).toBe('');
  const after = await page.locator(LYRICS).boundingBox();
  expect(after.x).toBeGreaterThan(before.x + 20);
  expect(after.y).toBeGreaterThan(before.y + 10);
  await publish(page, { text: 'new line', fullscreen: true });
  const unchanged = await page.locator(LYRICS).boundingBox();
  expect(unchanged.x).toBeCloseTo(after.x, 0);
  expect(unchanged.y).toBeCloseTo(after.y, 0);
  await expect(page.locator(`${LYRICS} .xp-titlebar`)).toHaveCount(0);
  await expect(page.locator(`${LYRICS} .app-music-lyric-status`)).toBeHidden();
});

test('trackpad lyrics drag moves directly with the virtual cursor and persists on release', async ({ page }) => {
  await publish(page, { fullscreen: true });
  const overlay = page.locator(LYRICS);
  const before = await overlay.boundingBox();
  const started = await page.evaluate(() => {
    const node = document.querySelector('#anwind-desktop-lyrics-overlay');
    const rect = node.getBoundingClientRect();
    return XP.music.beginTrackpadLyricsDrag(rect.left + rect.width / 2, rect.top + rect.height / 2);
  });
  expect(started).toBe(true);
  await page.evaluate(() => {
    const node = document.querySelector('#anwind-desktop-lyrics-overlay');
    const rect = node.getBoundingClientRect();
    XP.music.moveTrackpadLyricsDragTo(rect.left + rect.width / 2 + 48, rect.top + rect.height / 2 + 28);
  });
  await expect.poll(() => overlay.evaluate(node => node.style.transform)).not.toBe('');
  expect(await page.evaluate(() => XP.music.endTrackpadLyricsDrag())).toBe(true);
  const after = await overlay.boundingBox();
  expect(after.x).toBeGreaterThan(before.x + 20);
  expect(after.y).toBeGreaterThan(before.y + 10);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('winoid.musicLyrics.position.fullscreen')))).toMatchObject({ left: expect.any(Number), top: expect.any(Number) });
});



test('native lyrics keep geometry, cursor and drag position through long holds and lyric updates', async ({ page }) => {
  await page.evaluate(async () => {
    XP.music.close();
    window.nativeLyricsCapability = true;
    const win = XP.launch('music');
    await win.ready;
  });
  await publish(page, { fullscreen: true, revision: 1 });
  const overlay = page.locator(LYRICS);
  await expect(overlay).toHaveAttribute('data-native-lyrics', 'true');
  await expect.poll(() => page.evaluate(() => musicCalls.some(m => m.type === 'musicLayout' && m.lyrics.revision === 1))).toBe(true);
  const before = await overlay.boundingBox();
  await page.evaluate(() => { window.lyricDragMark = musicCalls.length; });
  const start = { x: before.x + before.width / 2, y: before.y + before.height / 2 };
  expect(await page.evaluate(start => XP.music.beginTrackpadLyricsDrag(start.x, start.y), start)).toBe(true);
  await page.evaluate(start => {
    XP.music.moveTrackpadLyricsDragTo(start.x + 45, start.y + 32);
    XP.music.moveTrackpadLyricsDragTo(start.x + 55, start.y + 36);
  }, start);
  await expect.poll(() => page.evaluate(() => musicCalls.slice(window.lyricDragMark).filter(m => m.type === 'musicLyricsDrag').length)).toBe(1);
  const first = await page.evaluate(() => musicCalls.slice(window.lyricDragMark).find(m => m.type === 'musicLyricsDrag'));
  expect(first.anchorX).toBeCloseTo(before.x + 55, 0);
  expect(first.anchorY).toBeCloseTo(before.y + 36, 0);
  expect(first.cursor.x).toBeGreaterThan(0);
  await expect.poll(() => page.evaluate(() => musicCalls.slice(window.lyricDragMark).filter(m => m.type === 'musicLayout').length)).toBeGreaterThan(0);
  await publish(page, { fullscreen: true, revision: 2, text: 'updated mid-drag', ktv: true });
  await expect.poll(() => page.evaluate(() => musicCalls.slice(window.lyricDragMark).some(m => m.type === 'musicLayout' && m.lyrics.revision === 2))).toBe(true);
  const aligned = await page.evaluate(() => {
    const r = document.querySelector('#anwind-desktop-lyrics-overlay').getBoundingClientRect();
    const g = musicCalls.filter(m => m.type === 'musicLayout').at(-1).lyrics;
    return { actual: [r.left, r.top], anchor: g.anchor };
  });
  expect(aligned.anchor[0]).toBeCloseTo(aligned.actual[0], 0);
  expect(aligned.anchor[1]).toBeCloseTo(aligned.actual[1], 0);
  await page.waitForTimeout(5100);
  const count = await page.evaluate(() => musicCalls.slice(window.lyricDragMark).filter(m => m.type === 'musicLayout').length);
  expect(count).toBeGreaterThan(10);
  expect(count).toBeLessThan(30);
  await page.evaluate(start => XP.music.moveTrackpadLyricsDragTo(start.x + 17, start.y + 24), start);
  await expect.poll(() => page.evaluate(() => musicCalls.slice(window.lyricDragMark).filter(m => m.type === 'musicLyricsDrag').length)).toBe(2);
  expect(await page.evaluate(() => XP.music.endTrackpadLyricsDrag())).toBe(true);
  await expect.poll(() => overlay.evaluate(node => node.style.transform)).toBe('');
  const after = await overlay.boundingBox();
  expect(after.x - before.x).toBeCloseTo(17, 0);
  expect(after.y - before.y).toBeCloseTo(24, 0);
  await expect.poll(() => page.evaluate(() => {
    const r = document.querySelector('#anwind-desktop-lyrics-overlay').getBoundingClientRect();
    const g = musicCalls.filter(m => m.type === 'musicLayout').at(-1).lyrics;
    return Math.abs(g.anchor[0] - r.left) < 1 && Math.abs(g.anchor[1] - r.top) < 1;
  })).toBe(true);
});


test('lost pointer capture and blur end a drag, then the next drag recovers', async ({ page }) => {
  await publish(page, { fullscreen: true });
  const overlay = page.locator(LYRICS);
  const first = await overlay.boundingBox();
  const x = first.x + first.width / 2, y = first.y + first.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 40, y + 30);
  await expect.poll(() => overlay.evaluate(node => node.style.transform)).not.toBe('');
  await overlay.evaluate(node => node.releasePointerCapture(1));
  await expect.poll(() => overlay.evaluate(node => node.style.transform)).toBe('');
  await page.mouse.up();
  const second = await overlay.boundingBox();
  await page.mouse.move(second.x + second.width / 2, second.y + second.height / 2);
  await page.mouse.down();
  await page.mouse.move(second.x + second.width / 2 + 25, second.y + second.height / 2 + 18);
  await expect.poll(() => overlay.evaluate(node => node.style.transform)).not.toBe('');
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await expect.poll(() => overlay.evaluate(node => node.style.transform)).toBe('');
  await page.mouse.up();
  const third = await overlay.boundingBox();
  await page.mouse.move(third.x + third.width / 2, third.y + third.height / 2);
  await page.mouse.down();
  await page.mouse.move(third.x + third.width / 2 + 20, third.y + third.height / 2 + 15);
  await page.mouse.up();
  const last = await overlay.boundingBox();
  expect(last.x).toBeGreaterThan(third.x + 10);
  expect(last.y).toBeGreaterThan(third.y + 5);
});

test('a playing video beneath the native music slot does not take lyric drag events', async ({ page }) => {
  await page.evaluate(async () => {
    XP.music.close();
    window.nativeLyricsCapability = true;
    const win = XP.launch('music');
    await win.ready;
  });
  await publish(page, { fullscreen: true, revision: 7 });
  await page.evaluate(() => {
    const viewport = document.querySelector('.app-music-viewport');
    const video = document.createElement('video');
    video.src = '/assets/boot/xp-startup-remake.mp4';
    video.muted = true;
    video.loop = true;
    video.autoplay = true;
    video.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:auto';
    window.videoPointerDowns = 0;
    video.addEventListener('pointerdown', () => window.videoPointerDowns++);
    viewport.append(video);
    video.play().catch(() => {});
  });
  const overlay = page.locator(LYRICS);
  const before = await overlay.boundingBox();
  const x = before.x + before.width / 2, y = before.y + before.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 45, y + 30, { steps: 5 });
  await expect.poll(() => page.evaluate(() => musicCalls.some(m => m.type === 'musicLyricsDrag'))).toBe(true);
  await page.mouse.up();
  const after = await overlay.boundingBox();
  expect(after.x - before.x).toBeCloseTo(45, 0);
  expect(after.y - before.y).toBeCloseTo(30, 0);
  expect(await page.evaluate(() => window.videoPointerDowns)).toBe(0);
  const layout = await page.evaluate(() => musicCalls.filter(m => m.type === 'musicLayout').at(-1));
  expect(layout.lyrics.visible).toBe(true);
  expect(layout.inputHoles.length).toBeGreaterThan(0);
});

test('trackpad touch routes lyrics through the shell at real desktop scale without native pointer drag', async ({ page }) => {
  await page.evaluate(async () => {
    XP.music.close();
    window.nativeLyricsCapability = true;
    const win = XP.launch('music');
    await win.ready;
    XP.saveSetting('uiScale', 150);
    XP.saveSetting('pointerSpeed', 1);
    XP.deviceInfo = { ...XP.deviceInfo, trustedPointer: true };
    XP.desktopInput({ action: 'setting', name: 'mouseControlMode', value: 'trackpad' });
    XP.applySettings();
  });
  await publish(page, { fullscreen: true });
  const overlay = page.locator(LYRICS);
  const scale = await page.evaluate(() => XP.scale);
  expect(scale).toBeGreaterThan(1);
  const fullscreenWidth = await overlay.evaluate(node => ({ width: node.offsetWidth, desktop: node.parentElement.clientWidth }));
  expect(fullscreenWidth.width).toBeLessThan(fullscreenWidth.desktop * 0.9);

  const send = (type, points = [], changed = []) => page.evaluate(({ type, points, changed }) =>
    XP.desktopInput({ action: 'touch', type, points, changed }), { type, points, changed });
  const positionCursor = async () => {
    const box = await overlay.boundingBox();
    const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    await page.evaluate(point => XP.desktopInput({ action: 'pointer', type: 'move', ...point, buttons: 0 }), point);
  };
  const nativeDragRequests = () => page.evaluate(() => musicCalls.slice(window.lyricDragMark)
    .filter(message => message.action === 'domPointer'));

  let before = await overlay.boundingBox();
  await positionCursor();
  await page.evaluate(() => { window.lyricDragMark = musicCalls.length; });
  const start = { id: 41, x: 500, y: 400 };
  const moved = { ...start, x: start.x + 80, y: start.y + 48 };
  await send('start', [start], [start]);
  await send('move', [moved], [moved]);
  await expect.poll(() => overlay.evaluate(node => node.style.transform)).not.toBe('');
  await send('end', [], [moved]);
  await expect.poll(() => overlay.evaluate(node => node.style.transform)).toBe('');
  let after = await overlay.boundingBox();
  expect(after.x - before.x).toBeCloseTo(80, 0);
  expect(after.y - before.y).toBeCloseTo(48, 0);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('winoid.musicLyrics.position.fullscreen'))))
    .toMatchObject({ left: expect.any(Number), top: expect.any(Number) });

  before = after;
  await positionCursor();
  await page.evaluate(() => { window.lyricDragMark = musicCalls.length; });
  const cancelStart = { id: 42, x: 520, y: 420 };
  const cancelMove = { ...cancelStart, x: cancelStart.x - 45, y: cancelStart.y + 32 };
  await send('start', [cancelStart], [cancelStart]);
  await send('move', [cancelMove], [cancelMove]);
  await expect.poll(() => overlay.evaluate(node => node.style.transform)).not.toBe('');
  await send('cancel', [], [cancelMove]);
  await expect.poll(() => overlay.evaluate(node => node.style.transform)).toBe('');
  after = await overlay.boundingBox();
  expect(after.x).toBeLessThan(before.x - 20);
  expect(after.y).toBeGreaterThan(before.y + 10);
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('winoid.musicLyrics.position.fullscreen')));
  expect(saved.left).toBeCloseTo(await overlay.evaluate(node => parseFloat(node.style.left)), 1);
  expect(saved.top).toBeCloseTo(await overlay.evaluate(node => parseFloat(node.style.top)), 1);
  await send('move', [{ ...cancelMove, x: cancelMove.x + 100, y: cancelMove.y + 100 }]);
  expect(await overlay.boundingBox()).toEqual(after);
  expect(await nativeDragRequests()).toEqual([]);
});
