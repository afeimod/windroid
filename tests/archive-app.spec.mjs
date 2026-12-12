import { test, expect } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('winoid.setting.welcomed', 'true'));
  await page.goto('/');
  await page.waitForFunction(() => window.XP?.archive && window.XP?.appsReady);
  await page.evaluate(() => {
    window.archiveCalls = [];
    XP.browserRequest = async (type, body) => {
      archiveCalls.push({ type, ...body });
      if (type === 'storagePeIcon') return { available: false };
      if (body.action === 'list') return { format: 'zip', items: [{ name: '<img src=x onerror=alert(1)>.txt', size: 12, directory: false }] };
      if (window.archiveError) throw { code: window.archiveError };
      return { session: body.session, entry: { id: 'new-id', name: body.name } };
    };
  });
});

test('archive names are text and extraction submits opaque storage IDs', async ({ page }) => {
  await page.evaluate(() => XP.archive.open({ session: 'session', entryId: 'archive-id', name: 'data.ZIP', parentId: 'parent' }));
  const app = page.locator('.app-archive');
  await expect(app.locator('.archive-entry')).toContainText('<img src=x onerror=alert(1)>.txt');
  await expect(app.locator('.archive-entry img')).toHaveCount(0);
  await app.getByRole('button', { name: '解压到新文件夹' }).click();
  await expect(app.getByRole('status')).toContainText('已保存');
  const calls = await page.evaluate(() => archiveCalls);
  expect(calls.find(c => c.action === 'extract')).toMatchObject({ type: 'storageArchive', session: 'session', id: 'archive-id', parentId: 'parent', name: 'data-extracted' });
});

test('creation offers only ZIP and 7z and reports conflicts visibly', async ({ page }) => {
  await page.evaluate(() => { window.archiveError = 'already_exists'; XP.archive.create({ session: 'session', ids: ['one', 'two'], parentId: 'parent' }); });
  const app = page.locator('.app-archive');
  expect(await app.getByLabel('压缩格式').locator('option').allTextContents()).toEqual(['ZIP', '7Z']);
  await app.getByRole('combobox', { name: '压缩格式' }).click();
  await page.getByRole('option', { name: '7Z', exact: true }).click();
  await expect(app.getByLabel('目标名称')).toHaveValue('Archive.7z');
  await app.getByRole('button', { name: '创建压缩包' }).click();
  await expect(app.getByRole('status')).toContainText('不会覆盖原文件');
  expect(await page.evaluate(() => archiveCalls.find(c => c.action === 'create'))).toMatchObject({ ids: ['one', 'two'], format: '7z', name: 'Archive.7z' });
});

test('BAT and scripts use type icons without claiming embedded resources', async ({ page }) => {
  const result = await page.evaluate(async () => ({
    batch: XP.archive.fileType({ name: 'INSTALL.BAT' }), cmd: XP.archive.fileType({ name: 'run.cmd' }), script: XP.archive.fileType({ name: 'run.ps1' }),
    exe: XP.archive.fileType({ name: 'APP.EXE' }), zip: XP.archive.fileType({ name: 'a.ZIP' }),
    batchIcon: XP.fileTypeIcon({ name: 'run.bat' }), extracted: await XP.loadPeIcon({ name: 'run.bat', session: 'session', entryId: 'batch' }), calls: archiveCalls
  }));
  expect(result).toMatchObject({ batch: 'batch', cmd: 'batch', script: 'script', exe: 'executable', zip: 'archive', extracted: null });
  expect(result.batchIcon).toMatch(/^data:image\/svg\+xml,/);
  expect(result.calls.some(c => c.type === 'storagePeIcon')).toBe(false);
});

test('read-only archive views never enable extraction', async ({ page }) => {
  await page.evaluate(() => XP.archive.open({ session: 'saf', entryId: 'id', parentId: 'root', readOnly: true, name: 'readonly.rar' }));
  await expect(page.locator('.app-archive').getByRole('button', { name: '解压到新文件夹' })).toBeDisabled();
});
