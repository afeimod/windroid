import { test, expect } from '@playwright/test';
const viewer = page => page.locator('.app-image-viewer');
const button = (page, name) => viewer(page).getByRole('button', { name, exact: true });
const pixel = (page, x = 20, y = 20) => viewer(page).locator('canvas').evaluate((c, [x, y]) => [...c.getContext('2d').getImageData(x, y, 1, 1).data], [x, y]);
async function openImage(page) {
  await page.evaluate(() => {
    const c = document.createElement('canvas'); c.width = 120; c.height = 80; const ctx = c.getContext('2d'); ctx.fillStyle = 'rgb(80,120,160)'; ctx.fillRect(0, 0, 120, 80); ctx.fillStyle = 'rgb(200,60,30)'; ctx.fillRect(60, 0, 60, 80);
    const node = XP.fs.create('pictures', 'sample.png', c.toDataURL(), 'image/png'); window.imageTestId = node.id; XP.image.open({ fileId: node.id, name: node.name });
  });
  await expect(button(page, '编辑图片')).toBeEnabled(); await button(page, '编辑图片').click();
}
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('winoid.setting.welcomed', 'true'));
  await page.goto('/'); await page.waitForFunction(() => window.XP?.appsReady && window.XP.image);
  // The editor can be exercised independently before the owner integrates asset tags.
  if (!await page.evaluate(() => !!XP.imageEditor)) await page.addScriptTag({ url: '/image-editor.js' });
  if (!await page.locator('link[href*="image-editor.css"]').count()) await page.addStyleTag({ url: '/image-editor.css' });
});
test('filters, enhancement and adjustments change pixels and undo/redo restores them', async ({ page }) => {
  await openImage(page); const original = await pixel(page);
  await button(page, '黑白').click(); const gray = await pixel(page); expect(gray[0]).toBe(gray[1]); expect(gray[1]).toBe(gray[2]); expect(gray).not.toEqual(original);
  await button(page, '撤销').click(); expect(await pixel(page)).toEqual(original);
  await button(page, '重做').click(); expect(await pixel(page)).toEqual(gray);
  await button(page, '撤销').click(); await viewer(page).getByRole('slider', { name: '亮度', exact: true }).fill('20'); await button(page, '应用调节').click(); expect((await pixel(page))[0]).toBeGreaterThan(original[0]); await expect(button(page, '重做')).toBeDisabled();
  await button(page, '撤销').click(); const edge = await pixel(page, 59, 20); await button(page, '柔化').click(); expect(await pixel(page, 59, 20)).not.toEqual(edge); await button(page, '撤销').click();
  await button(page, '一键美化').click(); expect(await pixel(page)).not.toEqual(original);
  await button(page, '撤销').click(); for (const name of ['复古', '反色', '暖色', '冷色']) { await button(page, name).click(); expect(await pixel(page)).not.toEqual(original); await button(page, '撤销').click(); expect(await pixel(page)).toEqual(original); }
});
test('crop changes real dimensions, validates bounds, and undo restores full image', async ({ page }) => {
  await openImage(page); await viewer(page).getByRole('spinbutton', { name: '宽度', exact: true }).fill('999'); await button(page, '应用裁剪').click(); await expect(viewer(page).locator('.app-status')).toContainText('裁剪范围');
  await viewer(page).getByRole('spinbutton', { name: 'X', exact: true }).fill('60'); await viewer(page).getByRole('spinbutton', { name: '宽度', exact: true }).fill('60'); await viewer(page).getByRole('spinbutton', { name: '高度', exact: true }).fill('40'); await button(page, '应用裁剪').click();
  await expect(viewer(page).locator('canvas')).toHaveAttribute('width', '60'); await expect(viewer(page).locator('canvas')).toHaveAttribute('height', '40'); expect(await pixel(page)).toEqual([200, 60, 30, 255]);
  await button(page, '撤销').click(); await expect(viewer(page).locator('canvas')).toHaveAttribute('width', '120'); await expect(viewer(page).locator('canvas')).toHaveAttribute('height', '80');
});
async function draw(page, tool) { await button(page, tool).click(); const r = await viewer(page).locator('canvas').boundingBox(); await page.mouse.move(r.x + r.width * .1, r.y + r.height * .15); await page.mouse.down(); await page.mouse.move(r.x + r.width * .4, r.y + r.height * .6, { steps: 5 }); await page.mouse.up(); }
test('pen, rectangle, arrow, crop selection and watermark are committed to canvas', async ({ page }) => {
  await openImage(page); const original = await viewer(page).locator('canvas').evaluate(c => c.toDataURL());
  for (const tool of ['画笔', '矩形', '箭头']) { await draw(page, tool); expect(await viewer(page).locator('canvas').evaluate(c => c.toDataURL())).not.toBe(original); await button(page, '撤销').click(); expect(await viewer(page).locator('canvas').evaluate(c => c.toDataURL())).toBe(original); }
  await viewer(page).getByRole('textbox', { name: '水印文字', exact: true }).fill('TEST'); await button(page, '添加水印').click(); expect(await viewer(page).locator('canvas').evaluate(c => c.toDataURL())).not.toBe(original); await button(page, '撤销').click();
  await draw(page, '拖选裁剪区域'); expect(Number(await viewer(page).getByRole('spinbutton', { name: '宽度', exact: true }).inputValue())).toBeLessThan(120); expect(await viewer(page).locator('canvas').evaluate(c => c.toDataURL())).toBe(original); await button(page, '应用裁剪').click(); expect(Number(await viewer(page).locator('canvas').getAttribute('width'))).toBeLessThan(120);
});
test('save overwrites local file, save-as creates encoded copy and failed save stays dirty', async ({ page }) => {
  await openImage(page); const original = await page.evaluate(() => XP.fs.read(imageTestId)); await button(page, '反色').click(); await button(page, '保存').click(); expect(await page.evaluate(() => XP.fs.read(imageTestId))).not.toBe(original); await expect(viewer(page).locator('.app-status')).toContainText('图片已保存');
  await button(page, '另存为…').click(); const dialog = page.getByRole('dialog', { name: '图片另存为', exact: true }); await dialog.getByRole('textbox').fill('saved-copy.jpg'); await dialog.getByRole('button', { name: '保存副本', exact: true }).click();
  const copy = await page.evaluate(() => XP.fs.list('pictures').find(n => n.name === 'saved-copy.jpg')); expect(copy.mime).toBe('image/jpeg'); expect(copy.content).toMatch(/^data:image\/jpeg;base64,/); expect(await page.evaluate(() => XP.fs.read(imageTestId))).not.toBe(original);
  await page.evaluate(() => { XP.fs.write = () => { throw new Error('test quota full'); }; }); await button(page, '黑白').click(); await button(page, '保存').click(); await expect(viewer(page).locator('.app-status')).toHaveText('test quota full'); await expect(page.locator('.xp-window').filter({ has: viewer(page) })).toContainText('* saved-copy.jpg');
});
test('unsaved-close confirmation preserves edits on cancel and disposes on discard', async ({ page }) => {
  await openImage(page); await button(page, '暖色').click(); await button(page, '关闭').click(); const confirm = page.getByRole('dialog', { name: '未保存的图片', exact: true }); await expect(confirm).toBeVisible(); await confirm.getByRole('button', { name: '继续编辑', exact: true }).click(); await expect(viewer(page)).toBeVisible(); await button(page, '关闭').click(); await page.getByRole('button', { name: '放弃修改', exact: true }).click(); await expect(viewer(page)).toHaveCount(0);
});
test('phone source stays read-only and saves a virtual copy; export reports cancellation', async ({ page }) => {
  await page.evaluate(() => {
    const c = document.createElement('canvas'); c.width = 40; c.height = 30; c.getContext('2d').fillRect(0, 0, 40, 30); window.phoneImage = c.toDataURL(); window.imageMediaCalls = [];
    const original = XP.browserRequest; XP.browserRequest = (type, fields) => { if (type !== 'desktopMedia') return original(type, fields); imageMediaCalls.push(fields); return Promise.resolve(fields.action === 'open' ? { url: location.origin + '/__media/test-picture', assetToken: 'picture-token', name: 'phone.png', mime: 'image/png' } : {}); };
  });
  const data = await page.evaluate(() => phoneImage.split(',')[1]); await page.route('**/__media/test-picture', route => route.fulfill({ contentType: 'image/png', body: Buffer.from(data, 'base64') }));
  await page.evaluate(() => XP.image.open({ source: 'storage', session: 'phone-session', entryId: 'phone-photo', name: 'phone.png' })); await expect(button(page, '编辑图片')).toBeEnabled(); await button(page, '编辑图片').click(); await button(page, '反色').click(); await button(page, '保存').click(); const dialog = page.getByRole('dialog', { name: '图片另存为', exact: true }); await dialog.getByRole('textbox').fill('phone-copy.png'); await dialog.getByRole('button', { name: '保存副本', exact: true }).click(); expect(await page.evaluate(() => XP.fs.list('pictures').some(n => n.name === 'phone-copy.png'))).toBe(true);
  await page.evaluate(() => { XP.exportFile = async blob => { window.exportedImage = { size: blob.size, type: blob.type }; return false; }; }); await button(page, '导出到设备…').click(); await expect(viewer(page).locator('.app-status')).toContainText('导出已取消'); expect(await page.evaluate(() => exportedImage)).toMatchObject({ type: 'image/png' });
  await button(page, '关闭').click(); await expect.poll(() => page.evaluate(() => imageMediaCalls.some(c => c.action === 'release' && c.assetToken === 'picture-token'))).toBe(true);
});
