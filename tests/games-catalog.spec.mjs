import { test, expect } from '@playwright/test';

const ids = ['minesweeper', 'solitaire', 'freecell', 'hearts', 'spider', 'pinball'];
for (const language of ['zh-CN', 'en']) {
  test(`Games folder opens all six extracted-resource remakes cleanly (${language})`, async ({ page }, testInfo) => {
    test.setTimeout(60000);
    const errors = [], missing = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('response', response => { if (response.status() >= 400) missing.push(response.url()); });
    await page.addInitScript(language => { localStorage.setItem('winoid.setting.welcomed', 'true'); localStorage.setItem('winoid.setting.language', JSON.stringify(language)); }, language);
    await page.goto('/');
    await page.locator('#start-button').click();
    await page.locator('#all-programs-button').click();
    const folder = page.locator('#programs-menu button').filter({ hasText: language === 'en' ? /^Games$/ : /^游戏$/ });
    await folder.click();
    const catalog = page.locator('.games-catalog');
    await expect(catalog.locator('.games-entry')).toHaveCount(6);
    await expect.poll(() => catalog.locator('img').evaluateAll(images => images.every(image => image.complete && image.naturalWidth > 0))).toBe(true);
    if (language === 'zh-CN') await catalog.screenshot({ path: testInfo.outputPath('games-catalog.png') });
    for (const id of ids) {
      await page.evaluate(() => XP.getWindow('games').focus());
      await catalog.locator(`[data-game="${id}"]`).click();
      const game = page.locator(`[data-window-id="${id}"]`);
      await expect(game).toBeVisible();
      await expect.poll(() => game.locator('.xp-titlebar img').evaluate(image => image.complete && image.naturalWidth > 0)).toBe(true);
      if (language === 'zh-CN' && id === 'minesweeper') await game.screenshot({ path: testInfo.outputPath('minesweeper.png') });
      await game.locator('.win-close').click();
      await expect(game).toHaveCount(0);
    }
    expect(await page.evaluate(() => XP.pinballGame.activeCount)).toBe(0);
    expect(errors).toEqual([]); expect(missing).toEqual([]);
  });
}

test('Run accepts the original game executable command names', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('winoid.setting.welcomed', 'true'));
  await page.goto('/');
  const commands = [['winmine.exe', 'minesweeper'], ['sol.exe', 'solitaire'], ['freecell.exe', 'freecell'], ['mshearts.exe', 'hearts'], ['spider.exe', 'spider'], ['pinball.exe', 'pinball']];
  for (const [command, id] of commands) {
    expect(await page.evaluate(command => XP.runCommand(command), command)).toBe(true);
    await expect(page.locator(`[data-window-id="${id}"]`)).toBeVisible();
    await page.evaluate(id => XP.getWindow(id).close(), id);
  }
  expect(await page.evaluate(() => XP.pinballGame.activeCount)).toBe(0);
});
