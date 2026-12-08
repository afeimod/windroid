import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { createHash } from 'node:crypto';
const ROOT = path.resolve(import.meta.dirname, '..');
function model() {
  const window = {}; const context = vm.createContext({ window });
  for (const file of ['assets/sysgame/pinball/game-data.js', 'pinball-game.js']) vm.runInContext(fs.readFileSync(path.join(ROOT, 'app/src/main/assets/www', file), 'utf8'), context);
  const data = window.WinoidPinballData;
  return { data, api: window.XP.pinballGame, engine: window.XP.pinballGame.createEngine(data) };
}
function ticks(engine, count) { for (let i = 0; i < count; i++) engine.step(1 / 240); }
test('runtime flipper endpoints and displayed frames trace to the supplied DAT bytes', () => {
  const { data, api, engine } = model();
  const raw = fs.readFileSync(path.join(ROOT, 'sysGame/Pinball (三维弹球)/Pinball/PINBALL.DAT'));
  expect(createHash('sha256').update(raw).digest('hex')).toBe(data.sourceSha256);
  const groups = []; let cursor = 183;
  for (let group = 0; group < raw.readUInt16LE(175); group++) {
    const fields = [], count = raw[cursor++];
    for (let i = 0; i < count; i++) { const type = raw[cursor++], size = type === 0 ? 2 : raw.readUInt32LE(cursor); if (type !== 0) cursor += 4; fields.push({ type, bytes: raw.subarray(cursor, cursor + size) }); cursor += size; }
    groups.push(fields);
  }
  expect(cursor).toBe(raw.length);
  for (const f of data.flippers) {
    const tag = number => { const b = groups[f.group].find(field => field.type === 11 && field.bytes.readFloatLE(0) === number).bytes; return [b.readFloatLE(4), b.readFloatLE(8)]; };
    expect(f.pivot).toEqual(tag(800)); expect(f.rest).toEqual(tag(801)); expect(f.raised).toEqual(tag(802));
    for (const progress of [0, 1]) {
      const frame = data.sprites[f.group + progress * 7];
      for (const point of engine.flipperPoints(f, progress)) { const p = api.project(...point); expect(p.x).toBeGreaterThanOrEqual(frame.x - 137); expect(p.x).toBeLessThanOrEqual(frame.x - 137 + frame.width); expect(p.y).toBeGreaterThanOrEqual(frame.y - 2); expect(p.y).toBeLessThanOrEqual(frame.y - 2 + frame.height); }
    }
  }
});
test('DAT-derived physics launches through lane, scores and drains all three balls', () => {
  const { engine: e, data } = model();
  expect(data.walls.length).toBe(30); expect(data.bumpers.length).toBe(7); expect(data.flippers.length).toBe(2);
  expect(e.state.phase).toBe('ready'); expect(e.launch(1)).toBe(true);
  ticks(e, 240); expect(e.state.ball.x).toBeGreaterThan(-6); expect(e.state.ball.y).toBeLessThan(-8);
  ticks(e, 1000); expect(e.state.phase).toBe('ready'); expect(e.state.ballNumber).toBe(2); expect(e.state.balls).toBe(2); expect(e.state.score).toBeGreaterThan(0);
  for (let remaining = 1; remaining >= 0; remaining--) { e.launch(1); ticks(e, 1500); expect(e.state.balls).toBe(remaining); }
  expect(e.state.phase).toBe('over'); expect(e.launch()).toBe(false); const high = e.state.highScore;
  e.newGame(); expect(e.state.score).toBe(0); expect(e.state.highScore).toBe(high); expect(e.state.balls).toBe(3);
});
test('moving flipper imparts upward velocity, held flipper stops moving, bumper awards points', () => {
  const { engine: e, data } = model(); e.launch(1);
  const f = e.state.flippers[0]; const segment = e.flipperPoints(f, 0.08);
  e.state.ball = { x: segment[1][0], y: segment[1][1] - 0.12, vx: 0, vy: 3, radius: 0.3 };
  e.control('left', true); ticks(e, 1); expect(e.state.ball.vy).toBeLessThan(-10);
  ticks(e, 30); expect(f.progress).toBe(1); expect(f.previous).toBe(1);
  const bumper = data.bumpers[0]; e.state.ball = { x: bumper.x, y: bumper.y - bumper.radius - 0.28, vx: 0, vy: 5, radius: 0.3 };
  const before = e.state.score; ticks(e, 1); expect(e.state.score).toBeGreaterThan(before); expect(e.state.ball.vy).toBeLessThan(0);
});
test('fixed-step frame partition is deterministic and pause or cancel does not launch', () => {
  const first = model().engine, second = model().engine;
  first.launch(1); second.launch(1);
  for (let i = 0; i < 240; i++) first.advance(1 / 60);
  for (let i = 0; i < 480; i++) second.advance(1 / 120);
  expect(first.state.ball.x).toBeCloseTo(second.state.ball.x, 8); expect(first.state.score).toBe(second.state.score);
  first.newGame(); first.control('plunger', true); ticks(first, 120); expect(first.state.charge).toBeGreaterThan(0.3);
  first.cancelControl('plunger'); expect(first.state.phase).toBe('ready'); expect(first.state.charge).toBe(0);
  first.control('plunger', true); first.pause(true); first.control('plunger', false); expect(first.state.phase).toBe('ready');
  const before = first.state.time; ticks(first, 240); expect(first.state.time).toBe(before);
});
async function openGame(page) {
  await page.addInitScript(() => { localStorage.setItem('winoid.welcomeSeen', 'true'); });
  await page.goto('/'); await page.waitForFunction(() => !!window.XP?.openWindow);
  if (!await page.evaluate(() => !!window.WinoidPinballData)) await page.addScriptTag({ url: '/assets/sysgame/pinball/game-data.js' });
  if (!await page.evaluate(() => !!window.XP.pinballGame)) { await page.addStyleTag({ url: '/pinball-game.css' }); await page.addScriptTag({ url: '/pinball-game.js' }); }
  await page.evaluate(() => { document.getElementById('session-overlay').hidden = true; for (const win of XP.windows.values()) win.close(true); XP.pinballGame.launch(); });
  await expect(page.locator('.pinball-board')).toBeVisible();
}
test('keyboard, pointer cancel, pause, persistence and close clean up the live game', async ({ page }) => {
  const errors = []; page.on('pageerror', e => errors.push(e.message)); await openGame(page);
  await page.keyboard.down('Space'); await expect.poll(() => page.evaluate(() => XP.getWindow('pinball').pinball.state.charge)).toBeGreaterThan(0.1);
  await page.keyboard.up('Space'); await expect(page.locator('.pinball-game')).toHaveAttribute('data-phase', 'playing');
  await page.keyboard.press('p'); await expect(page.locator('.pinball-game')).toHaveAttribute('data-paused', 'true');
  await page.keyboard.press('F2'); await expect(page.locator('.pinball-game')).toHaveAttribute('data-phase', 'ready');
  await page.locator('.pinball-launch').dispatchEvent('pointerdown', { pointerId: 77, pointerType: 'touch', isPrimary: true, button: 0 });
  await expect.poll(() => page.evaluate(() => XP.getWindow('pinball').pinball.state.charge)).toBeGreaterThan(0.1);
  await page.locator('.pinball-launch').dispatchEvent('pointercancel', { pointerId: 77, pointerType: 'touch' });
  expect(await page.evaluate(() => ({ phase: XP.getWindow('pinball').pinball.state.phase, charge: XP.getWindow('pinball').pinball.state.charge }))).toEqual({ phase: 'ready', charge: 0 });
  const launch = page.locator('.pinball-launch'); await launch.dispatchEvent('pointerdown', { pointerId: 78, pointerType: 'touch', isPrimary: true, button: 0 });
  await launch.dispatchEvent('pointerup', { pointerId: 78, pointerType: 'touch', isPrimary: true, button: 0 });
  await expect(page.locator('.pinball-game')).toHaveAttribute('data-phase', 'playing');
  await page.evaluate(() => { const e = XP.getWindow('pinball').pinball, b = WinoidPinballData.bumpers[0]; e.state.ball = { x: b.x, y: b.y - b.radius - 0.28, vx: 0, vy: 5, radius: 0.3 }; e.step(1 / 240); });
  const savedHigh = await page.evaluate(() => XP.getSetting('pinballHighScore', 0)); expect(savedHigh).toBeGreaterThan(0);
  await page.keyboard.down('z'); expect(await page.evaluate(() => XP.getWindow('pinball').pinball.state.controls.left)).toBe(true);
  await page.evaluate(() => window.dispatchEvent(new Event('blur'))); expect(await page.evaluate(() => XP.getWindow('pinball').pinball.state.controls.left)).toBe(false);
  await page.keyboard.up('z'); await page.evaluate(() => XP.getWindow('pinball').minimize());
  await page.evaluate(() => XP.getWindow('pinball').focus());
  await expect(page.locator('.pinball-game')).toHaveAttribute('data-paused', 'true');
  await page.evaluate(() => XP.getWindow('pinball').close()); expect(await page.evaluate(() => XP.pinballGame.activeCount)).toBe(0);
  await page.evaluate(() => XP.pinballGame.launch()); expect(await page.evaluate(() => XP.pinballGame.activeCount)).toBe(1);
  expect(await page.evaluate(() => XP.getWindow('pinball').pinball.state.highScore)).toBe(savedHigh);
  expect(errors).toEqual([]);
});
test('unified desktop input holds, cancels, launches and controls flippers', async ({ page }) => {
  await openGame(page);
  const box = await page.locator('.pinball-launch').boundingBox();
  const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await page.evaluate(point => XP.desktopInput({ action: 'pointer', type: 'down', ...point, button: 0, buttons: 1 }), point);
  await expect.poll(() => page.evaluate(() => XP.getWindow('pinball').pinball.state.charge)).toBeGreaterThan(0.1);
  await page.evaluate(point => XP.desktopInput({ action: 'pointer', type: 'cancel', ...point }), point);
  expect(await page.evaluate(() => XP.getWindow('pinball').pinball.state.phase)).toBe('ready');
  expect(await page.evaluate(() => XP.getWindow('pinball').pinball.state.charge)).toBe(0);
  await page.evaluate(point => XP.desktopInput({ action: 'pointer', type: 'down', ...point, button: 0, buttons: 1 }), point);
  await page.evaluate(point => XP.desktopInput({ action: 'pointer', type: 'up', ...point }), point);
  await expect(page.locator('.pinball-game')).toHaveAttribute('data-phase', 'playing');
  await page.evaluate(() => XP.desktopInput({ action: 'key', type: 'down', key: 'z', code: 'KeyZ' }));
  expect(await page.evaluate(() => XP.getWindow('pinball').pinball.state.controls.left)).toBe(true);
  await page.evaluate(() => XP.desktopInput({ action: 'key', type: 'up', key: 'z', code: 'KeyZ' }));
  expect(await page.evaluate(() => XP.getWindow('pinball').pinball.state.controls.left)).toBe(false);
});
test('two touch contacts hold both flippers without desktop context gesture interference', async ({ page }) => {
  await openGame(page);
  const result = await page.evaluate(() => {
    const left = document.querySelector('.pinball-board'), right = left;
    let contexts = 0; const count = () => contexts++; document.addEventListener('contextmenu', count);
    const touch = (target, id, fraction) => { const r = target.getBoundingClientRect(); return new Touch({ identifier: id, target, clientX: r.x + r.width * fraction, clientY: r.y + r.height * 0.85 }); };
    const l = touch(left, 201, 0.32), r = touch(right, 202, 0.68);
    const pointer = (target, type, contact, primary) => target.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: contact.identifier, pointerType: 'touch', isPrimary: primary, clientX: contact.clientX, clientY: contact.clientY, button: 0, buttons: type === 'pointerdown' ? 1 : 0 }));
    const touches = (target, type, active, changed) => target.dispatchEvent(new TouchEvent(type, { bubbles: true, cancelable: true, touches: active, targetTouches: active.filter(t => t.target === target), changedTouches: changed }));
    const state = () => ({ ...XP.getWindow('pinball').pinball.state.controls });
    pointer(left, 'pointerdown', l, true); touches(left, 'touchstart', [l], [l]);
    pointer(right, 'pointerdown', r, false); touches(right, 'touchstart', [l, r], [r]);
    const both = state(); pointer(left, 'pointerup', l, true); touches(left, 'touchend', [r], [l]);
    const remaining = state(); pointer(right, 'pointerup', r, false); touches(right, 'touchend', [], [r]);
    const released = state(); document.removeEventListener('contextmenu', count);
    return { both, remaining, released, contexts, contextVisible: !document.querySelector('#context-menu').hidden };
  });
  expect(result.both).toEqual({ left: true, right: true, plunger: false });
  expect(result.remaining).toEqual({ left: false, right: true, plunger: false });
  expect(result.released).toEqual({ left: false, right: false, plunger: false });
  expect(result.contexts).toBe(0); expect(result.contextVisible).toBe(false);
});
test('original artwork and physical mouse controls render without missing assets', async ({ page }) => {
  const missing = []; page.on('response', r => { if (r.status() >= 400 && r.url().includes('sysgame')) missing.push(r.url()); });
  await openGame(page); await page.locator('.pinball-panel-art').evaluate(im => im.decode());
  const box = await page.locator('.pinball-launch').boundingBox(); await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await page.mouse.down();
  await expect.poll(() => page.evaluate(() => XP.getWindow('pinball').pinball.state.charge)).toBeGreaterThan(0.1);
  await page.mouse.up(); await expect(page.locator('.pinball-game')).toHaveAttribute('data-phase', 'playing');
  await page.screenshot({ path: '/tmp/winoid-pinball-desktop.png' });
  await page.setViewportSize({ width: 420, height: 800 }); await page.screenshot({ path: '/tmp/winoid-pinball-mobile.png' });
  expect(missing).toEqual([]);
});

test('atomic press/release completes a visible stroke and strikes a ball on each DAT flipper', () => {
  for (const [index, name] of ['left', 'right'].entries()) {
    const { engine: e } = model(); e.launch(1);
    const f = e.state.flippers[index], segment = e.flipperPoints(f, 0.08);
    e.state.ball = { x: segment[1][0], y: segment[1][1] - 0.12, vx: 0, vy: 3, radius: 0.3 };
    // This is the Android click bridge's actual same-call DOWN/UP ordering.
    e.control(name, true); e.control(name, false);
    expect(e.state.controls[name]).toBe(false); ticks(e, 1);
    expect(e.state.ball.vy).toBeLessThan(-10);
    expect(f.progress).toBeGreaterThan(0); ticks(e, 12); expect(f.progress).toBe(1);
    ticks(e, 40); expect(f.progress).toBe(0);
    e.newGame(); e.control(name, true); e.cancelControl(name); ticks(e, 30);
    expect(e.state.flippers[index].progress).toBe(0);
  }
});

for (const scale of [75, 150]) test(`bridge coordinate taps at ${scale}% visibly animate both original flipper sprites`, async ({ page }) => {
  await openGame(page);
  await page.evaluate(scale => { XP.saveSetting('uiScale', scale); XP.applySettings(); }, scale);
  // Decode every original frame before taking the resting canvas pixels.
  await page.evaluate(async () => { await Promise.all(Array.from({ length: 16 }, (_, i) => new Promise(resolve => { const im = new Image(); im.onload = im.onerror = resolve; im.src = 'assets/sysgame/pinball/dat-' + (355 + i) + '.png'; }))); });
  for (const [index, fraction] of [[0, 0.32], [1, 0.68]]) {
    const result = await page.evaluate(async ({ index, fraction }) => {
      const canvas = document.querySelector('.pinball-board'), e = XP.getWindow('pinball').pinball;
      const ctx = canvas.getContext('2d'), rx = index === 0 ? 122 : 189;
      const before = ctx.getImageData(rx, 350, 56, 66).data;
      const r = canvas.getBoundingClientRect(), point = { x: r.x + r.width * fraction, y: r.y + r.height * 0.85 };
      XP.desktopInput({ action: 'pointer', type: 'click', ...point, button: 0, buttons: 0 });
      let maximum = 0, changed = 0;
      for (let frame = 0; frame < 15; frame++) {
        await new Promise(requestAnimationFrame);
        maximum = Math.max(maximum, e.state.flippers[index].progress);
        const pixels = ctx.getImageData(rx, 350, 56, 66).data;
        changed = Math.max(changed, pixels.reduce((count, value, i) => count + (value !== before[i]), 0));
      }
      return { maximum, changed, resting: e.state.flippers[index].progress };
    }, { index, fraction });
    // IEEE-754 tick accumulation may report 0.8999999999999999 for 90%.
    expect(result.maximum).toBeGreaterThanOrEqual(0.9 - 1e-9); expect(result.changed).toBeGreaterThan(300); expect(result.resting).toBe(0);
  }
});

test('trusted pointer click stays on the DOM route and key-only keyboard payload keeps the flipper stroke', async ({ page }) => {
  await openGame(page);
  const result = await page.evaluate(async () => {
    let calls = 0;
    XP.deviceInfo = { ...XP.deviceInfo, trustedPointer: true };
    window.WinoidNative = { postMessage(raw) {
      const message = JSON.parse(raw); if (message.action !== 'domPointer' || message.eventType !== 'click') return;
      calls++;
      const target = document.elementFromPoint(message.x, message.y);
      for (const type of ['pointerdown', 'pointerup']) target.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerType: 'mouse', pointerId: 1, button: 0, buttons: type === 'pointerdown' ? 1 : 0, clientX: message.x, clientY: message.y }));
    } };
    const c = document.querySelector('.pinball-board'), r = c.getBoundingClientRect(), e = XP.getWindow('pinball').pinball;
    XP.desktopInput({ action: 'pointer', type: 'click', x: r.x + r.width * 0.3, y: r.y + r.height * 0.85 });
    let domMaximum = 0;
    // Sample every fixed physics tick, not wall-clock RAF snapshots: a loaded
    // renderer can skip the short stroke's peak between two visible frames.
    for (let i = 0; i < 80; i++) { e.step(1 / 240); domMaximum = Math.max(domMaximum, e.state.flippers[0].progress); }
    XP.desktopInput({ action: 'key', type: 'down', key: '/' });
    for (let i = 0; i < 80; i++) e.step(1 / 240);
    const keyMaximum = e.state.flippers[1].progress;
    XP.desktopInput({ action: 'key', type: 'up', key: '/' });
    for (let i = 0; i < 80; i++) e.step(1 / 240);
    return { calls, domMaximum, keyMaximum, released: e.state.flippers[1].progress };
  });
  expect(result.calls).toBe(0); expect(result.domMaximum).toBeGreaterThanOrEqual(0.9); expect(result.keyMaximum).toBe(1); expect(result.released).toBe(0);
});

test('outside synthetic cancel clears flippers and never launches the plunger', async ({ page }) => {
  await openGame(page);
  const result = await page.evaluate(async () => {
    const c = document.querySelector('.pinball-board'), r = c.getBoundingClientRect(), e = XP.getWindow('pinball').pinball;
    c.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, pointerId: 701, pointerType: 'touch', button: 0, clientX: r.x + r.width * 0.3, clientY: r.y + r.height * 0.85 }));
    const left = e.state.controls.left;
    document.dispatchEvent(new PointerEvent('pointercancel', { bubbles: true, pointerId: 701, pointerType: 'touch' }));
    const b = document.querySelector('.pinball-launch');
    b.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, pointerId: 702, pointerType: 'touch', button: 0 }));
    for (let i = 0; i < 10; i++) await new Promise(requestAnimationFrame);
    const charged = e.state.charge;
    document.dispatchEvent(new PointerEvent('pointercancel', { bubbles: true, pointerId: 702, pointerType: 'touch' }));
    for (let i = 0; i < 10; i++) await new Promise(requestAnimationFrame);
    return { left, charged, controls: { ...e.state.controls }, phase: e.state.phase, charge: e.state.charge, progress: e.state.flippers[0].progress };
  });
  expect(result.left).toBe(true); expect(result.charged).toBeGreaterThan(0); expect(result.controls).toEqual({ left: false, right: false, plunger: false }); expect(result.phase).toBe('ready'); expect(result.charge).toBe(0); expect(result.progress).toBe(0);
});

test('Chromium touch input visibly holds both paddles, strikes a ball and cancels outside', async ({ page }) => {
  await openGame(page);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  const canvas = page.locator('.pinball-board'), r = await canvas.boundingBox();
  const before = await canvas.evaluate(c => Array.from(c.getContext('2d').getImageData(122, 350, 124, 66).data));
  const touchPoints = [0.32, 0.68].map((fraction, id) => ({ id: id + 1, x: r.x + r.width * fraction, y: r.y + r.height * 0.85 }));
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints });
  await expect.poll(() => page.evaluate(() => XP.getWindow('pinball').pinball.state.flippers.map(f => f.progress))).toEqual([1, 1]);
  const motion = await canvas.evaluate((c, before) => { const pixels = c.getContext('2d').getImageData(122, 350, 124, 66).data; return pixels.reduce((count, value, i) => count + (value !== before[i]), 0); }, before);
  expect(motion).toBeGreaterThan(600);
  const ball = await page.evaluate(() => { const e = XP.getWindow('pinball').pinball, f = e.state.flippers[0]; e.launch(1); const s = e.flipperPoints(f, 1); e.state.ball = { x: s[1][0], y: s[1][1] - 0.12, vx: 0, vy: 8, radius: 0.3 }; e.step(1 / 240); return e.state.ball.vy; });
  expect(ball).toBeLessThan(0);
  // CDP releases the listed contact on touchEnd; leave the left finger down.
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [touchPoints[1]] });
  expect(await page.evaluate(() => ({ ...XP.getWindow('pinball').pinball.state.controls }))).toEqual({ left: true, right: false, plunger: false });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
  await expect.poll(() => page.evaluate(() => XP.getWindow('pinball').pinball.state.flippers.map(f => f.progress))).toEqual([0, 0]);
  expect(await page.locator('#context-menu').isVisible()).toBe(false);
  await cdp.detach();
});

test('resized narrow and wide windows keep the launcher over the undistorted table', async ({ page }) => {
  await openGame(page);
  for (const [width, height] of [[380, 640], [850, 390]]) {
    await page.evaluate(({ width, height }) => { const w = XP.getWindow('pinball'); w.el.style.width = width + 'px'; w.el.style.height = height + 'px'; }, { width, height });
    await expect.poll(async () => { const r = await page.locator('.pinball-board').boundingBox(); return r.width / r.height; }).toBeCloseTo(365 / 430, 3);
    const board = await page.locator('.pinball-board').boundingBox(), launcher = await page.locator('.pinball-launch').boundingBox();
    expect(launcher.x).toBeGreaterThan(board.x + board.width * 0.85); expect(launcher.y).toBeGreaterThan(board.y + board.height * 0.65); expect(launcher.y + launcher.height).toBeLessThanOrEqual(board.y + board.height + 0.1);
    await expect(page.locator('.pinball-launch')).toBeVisible();
  }
});

test('original Game Options Help menu grouping replaces duplicate toolbar and keeps a visible launcher', async ({ page }) => {
  await openGame(page);
  await expect(page.locator('.pinball-menu > button')).toHaveCount(3);
  await expect(page.locator('.pinball-left,.pinball-right')).toHaveCount(0);
  await expect(page.locator('.pinball-launch')).toBeVisible();
  const board = await page.locator('.pinball-board').boundingBox(), launcher = await page.locator('.pinball-launch').boundingBox();
  expect(launcher.x).toBeGreaterThan(board.x + board.width * 0.85); expect(launcher.y + launcher.height).toBeLessThanOrEqual(board.y + board.height);
  await page.locator('.pinball-menu > button').nth(0).click();
  await expect(page.locator('#context-menu')).toContainText('F2'); await expect(page.locator('#context-menu')).toContainText('F3');
  await page.locator('#context-menu button').filter({ hasText: '发射球' }).click(); await expect(page.locator('.pinball-game')).toHaveAttribute('data-phase', 'playing');
  await page.keyboard.press('F3'); await expect(page.locator('.pinball-game')).toHaveAttribute('data-paused', 'true');
});
