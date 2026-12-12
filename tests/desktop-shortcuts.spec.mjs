import { test, expect } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('winoid.setting.welcomed', 'true'));
  await page.goto('/');
  await page.waitForFunction(() => window.XP?.shortcuts && window.XP?.appsReady);
});

test('shortcut creation, launch and edited name survive reload', async ({ page }) => {
  const id = await page.evaluate(() => XP.shortcuts.create({kind:'xp', app:'notepad', label:'测试记事本', icon:'notepad'}).id);
  const icon = page.locator('.desktop-icon').filter({ hasText: '测试记事本' });
  await icon.dblclick();
  await expect(page.getByRole('region', { name: '无标题 - 记事本', exact: true })).toBeVisible();
  await page.evaluate(id => { const entry=XP.getDesktopEntries().find(e=>e.id===id); XP.shortcuts.edit(entry); }, id);
  await page.getByLabel('名称', {exact:true}).fill('重命名快捷方式');
  await page.getByRole('button', {name:'保存',exact:true}).click();
  await page.reload();
  await expect(page.locator('.desktop-icon').filter({hasText:'重命名快捷方式'})).toBeVisible();
  expect(await page.evaluate(id => XP.shortcuts.read(XP.fs.get(id)).app, id)).toBe('notepad');
});

test('start menu long press drops a working shortcut on the desktop', async ({ page }) => {
  await page.locator('#start-button').click();
  const item = page.locator('#start-menu [data-shortcut-app]').first();
  const app = await item.getAttribute('data-shortcut-app');
  const box = await item.boundingBox();
  await page.mouse.move(box.x+box.width/2, box.y+box.height/2);
  await page.mouse.down();
  await expect(page.locator('.shortcut-drag-ghost')).toBeVisible();
  await page.mouse.move(750, 120, {steps:12});
  await page.mouse.up();
  await expect.poll(() => page.evaluate(app => XP.fs.list('desktop').some(n => XP.shortcuts.read(n)?.app===app), app)).toBe(true);
  await expect(page.locator('#start-menu')).toBeHidden();
  await expect(page.locator('.shortcut-drag-ghost')).toHaveCount(0);
});

test('Android shortcut launches the exact selected component', async ({ page }) => {
  await page.evaluate(() => {
    window.shortcutCalls=[];
    XP.browserRequest=async(type,body)=>{shortcutCalls.push({type,...body});return {sessionId:'test-session',status:'waiting_layout'};};
    XP.shortcuts.create({kind:'android',packageName:'example.app',activityName:'example.app.Main',label:'Android 示例'});
  });
  await page.locator('.desktop-icon').filter({hasText:'Android 示例'}).dblclick();
  await expect.poll(() => page.evaluate(() => shortcutCalls.filter(m=>m.type==='appWindow'))).toContainEqual({type:'appWindow',action:'attach',packageName:'example.app',activityName:'example.app.Main'});
  await expect(page.locator('.xp-window[data-window-id="android-app-example.app"]')).toBeVisible();
});
