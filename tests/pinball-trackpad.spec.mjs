import { test, expect } from '@playwright/test';

test('trackpad holds pinball immediately without movement or native roundtrip, then releases and cancels', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('winoid.setting.welcomed', 'true'));
  await page.goto('/');
  await page.evaluate(() => {
    XP.pinballGame.launch();
    XP.desktopInput({ action: 'setting', name: 'mouseControlMode', value: 'trackpad' });
    XP.deviceInfo = { ...XP.deviceInfo, trustedPointer: true };
    window.__nativeMessages = [];
    window.WinoidNative = { postMessage: value => window.__nativeMessages.push(JSON.parse(value)) };
  });
  const board = page.locator('.pinball-board');
  const rect = await board.boundingBox();
  const position = (fraction) => ({ x: rect.x + rect.width * fraction, y: rect.y + rect.height * 0.8 });
  const point = { id: 51, x: 30, y: 30 };
  const touch = (type, points, changed) => page.evaluate(({ type, points, changed }) => XP.desktopInput({ action: 'touch', type, points, changed }), { type, points, changed });
  const move = point => page.evaluate(point => XP.desktopInput({ action: 'pointer', type: 'move', ...point, buttons: 0 }), point);
  await move(position(0.25));
  await touch('start', [point], [point]);
  expect(await page.evaluate(() => XP.getWindow('pinball').pinball.state.controls.left)).toBe(true);
  await expect.poll(() => page.evaluate(() => XP.getWindow('pinball').pinball.state.flippers[0].progress)).toBeGreaterThan(0.9);
  await touch('end', [], [point]);
  await expect.poll(() => page.evaluate(() => XP.getWindow('pinball').pinball.state.controls.left)).toBe(false);
  await expect.poll(() => page.evaluate(() => XP.getWindow('pinball').pinball.state.flippers[0].progress)).toBeLessThan(0.1);

  await move(position(0.65));
  await touch('start', [point], [point]);
  expect(await page.evaluate(() => XP.getWindow('pinball').pinball.state.controls.right)).toBe(true);
  await touch('cancel', [], [point]);
  await expect.poll(() => page.evaluate(() => XP.getWindow('pinball').pinball.state.controls.right)).toBe(false);

  await move(position(0.94));
  await touch('start', [point], [point]);
  await expect.poll(() => page.evaluate(() => XP.getWindow('pinball').pinball.state.charge)).toBeGreaterThan(0);
  await touch('cancel', [], [point]);
  expect(await page.evaluate(() => {
    const s = XP.getWindow('pinball').pinball.state;
    return { phase: s.phase, charge: s.charge, controls: s.controls };
  })).toEqual({ phase: 'ready', charge: 0, controls: { left: false, right: false, plunger: false } });
  expect(await page.evaluate(() => window.__nativeMessages.filter(m => m.type === 'desktopInput' && m.action === 'domPointer'))).toEqual([]);
});
