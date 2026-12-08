import { test, expect } from '@playwright/test';

test('passive desktop windows preserve keyboard and menu ownership until explicitly focused', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('winoid.setting.welcomed', 'true'));
  await page.goto('/');
  await page.evaluate(() => {
    const input = XP.element('input'); input.id = 'passive-owner-input';
    XP.openWindow({ id: 'passive-owner', title: 'Owner', x: 15, y: 30, width: 300, height: 230, content: input });
    input.focus();
    XP.openWindow({ id: 'passive-lyrics', title: 'Lyrics', x: 500, y: 500, width: 400, height: 150, activate: false, content: XP.element('div', '', 'A lyric line') });
  });
  expect(await page.evaluate(() => XP.activeWindow.id)).toBe('passive-owner');
  await expect(page.locator('#passive-owner-input')).toBeFocused();
  await expect(page.locator('[data-window-id="passive-lyrics"]')).toHaveClass(/inactive/);
  await page.evaluate(() => XP.openWindow({ id: 'passive-lyrics', activate: false }));
  expect(await page.evaluate(() => XP.activeWindow.id)).toBe('passive-owner');
  await page.keyboard.type('still owned');
  await expect(page.locator('#passive-owner-input')).toHaveValue('still owned');
  // A menu deliberately takes keyboard focus. Passive creation preserves that
  // focus as well as its visibility instead of closing or activating behind it.
  const preserved = await page.evaluate(() => {
    XP.showContextMenu(15, 290, [{ label: 'Keep this menu', action: () => {} }]);
    const menuFocus = document.activeElement;
    XP.openWindow({ id: 'another-passive', title: 'Passive', width: 200, height: 130, activate: false });
    return document.activeElement === menuFocus && XP.activeWindow.id === 'passive-owner';
  });
  expect(preserved).toBe(true);
  await expect(page.locator('#context-menu')).toBeVisible();
  await page.evaluate(() => { XP.hideContextMenu(); XP.getWindow('another-passive').close(); });
  await page.locator('[data-window-id="passive-lyrics"] .xp-title').click();
  expect(await page.evaluate(() => XP.activeWindow.id)).toBe('passive-lyrics');
  await page.evaluate(() => XP.openWindow({ id: 'passive-modal', title: 'Modal', modal: true, activate: false, content: XP.element('div', '', 'Modal content') }));
  expect(await page.evaluate(() => XP.activeWindow.id)).toBe('passive-modal');
  await expect(page.locator('[data-window-id="passive-modal"]')).not.toHaveClass(/inactive/);
});
