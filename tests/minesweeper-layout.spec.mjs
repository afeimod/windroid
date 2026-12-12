import { test, expect } from '@playwright/test';
import fs from 'node:fs/promises';
import path from 'node:path';

async function openMinesweeper(page) {
  await page.addInitScript(() => localStorage.setItem('winoid.setting.welcomed', 'true'));
  await page.goto('/');
  await page.waitForFunction(() => window.XP?.appsReady);
  await page.evaluate(() => XP.launch('minesweeper'));
  const window = page.locator('.xp-window[data-window-id="minesweeper"]');
  await expect(window).toBeVisible();
  await expect(window.locator('.app-mine-cell')).toHaveCount(81);
  return window;
}

async function snapshotLayout(page) {
  return page.evaluate(() => {
    const root = document.querySelector('.xp-window[data-window-id="minesweeper"]');
    const rect = element => {
      const r = element.getBoundingClientRect();
      return { x: r.x, y: r.y, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
    };
    const grid = root.querySelector('.app-mine-grid');
    const cell = grid.querySelector('.app-mine-cell');
    const cells = [...grid.querySelectorAll('.app-mine-cell')];
    const last = cells.at(-1);
    const style = getComputedStyle(cell);
    const cols = getComputedStyle(grid).gridTemplateColumns.split(' ').length;
    const rows = Math.ceil(cells.length / cols);
    const controls = [
      root.querySelector('.app-menubar'), root.querySelector('.app-mine-header'), grid,
    ];
    return {
      window: rect(root), cellWidth: parseFloat(style.width), cellHeight: parseFloat(style.height),
      columns: cols, rows, cellCount: cells.length, firstCell: rect(cells[0]),
      grid: { ...rect(grid), clientWidth: grid.clientWidth, clientHeight: grid.clientHeight,
        scrollWidth: grid.scrollWidth, scrollHeight: grid.scrollHeight,
        scrollLeft: grid.scrollLeft, scrollTop: grid.scrollTop },
      lastCell: rect(last), controls: controls.map(rect),
      controlVisible: controls.every(node => {
        const r = node.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && r.top >= root.getBoundingClientRect().top && r.bottom <= root.getBoundingClientRect().bottom + 1;
      }),
    };
  });
}

async function expectSquareAndControls(page) {
  const layout = await snapshotLayout(page);
  expect(layout.cellWidth, 'square cell width').toBeGreaterThanOrEqual(16);
  expect(Math.abs(layout.cellWidth - layout.cellHeight), 'cells must stay square').toBeLessThanOrEqual(0.5);
  expect(layout.cellCount).toBe(layout.columns * layout.rows);
  if (layout.grid.clientWidth >= 16 * layout.columns) {
    expect(Math.abs(layout.cellWidth * layout.columns - layout.grid.clientWidth), 'columns fill available width without a right gap').toBeLessThanOrEqual(1);
    expect(layout.grid.scrollWidth, 'fitted columns do not overflow horizontally').toBeLessThanOrEqual(layout.grid.clientWidth + 1);
  }
  expect(layout.controlVisible, 'top menu, counters and minefield remain visible').toBe(true);
  for (let i = 1; i < layout.controls.length; i++) {
    expect(layout.controls[i].y, 'controls/board should not overlap vertically').toBeGreaterThanOrEqual(layout.controls[i - 1].bottom - 1);
  }
  return layout;
}

async function saveScreenshot(page, testInfo, name) {
  const file = testInfo.outputPath(name);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await page.screenshot({ path: file, fullPage: false });
  return file;
}

async function resizeWindow(page, window, dx, dy) {
  const box = await window.boundingBox();
  const corner = await window.locator('.resize-se').boundingBox();
  expect(corner, 'southeast resize handle exists').not.toBeNull();
  const x = corner.x + corner.width / 2, y = corner.y + corner.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y + dy, { steps: 8 });
  await page.mouse.up();
  await expect.poll(async () => (await window.boundingBox()).width).toBeGreaterThan(box.width + dx - 5);
}

async function chooseDifficulty(page, window, label) {
  await window.locator('.app-menu-button').first().click();
  await page.locator('#context-menu button').filter({ hasText: label }).click();
}

test('棋盘填满放大后的可用区域，拖动缩放与最大化时正方格重算', async ({ page }, testInfo) => {
  const window = await openMinesweeper(page);
  await expect(window).toHaveClass(/maximized/);
  await expect(window.locator('.app-mine-toggle, .app-mine-hint, .app-minesweeper > .app-status')).toHaveCount(0);
  const full = await expectSquareAndControls(page);
  const taskbar = await page.locator('#taskbar').boundingBox();
  expect(full.window.x).toBeCloseTo(0, 0); expect(full.window.y).toBeCloseTo(0, 0);
  expect(full.window.bottom).toBeCloseTo(taskbar.y, 0);
  await window.locator('.win-max').click();
  await expect(window).not.toHaveClass(/maximized/);
  const initial = await expectSquareAndControls(page);
  await saveScreenshot(page, testInfo, 'minesweeper-initial.png');

  await resizeWindow(page, window, 210, 130);
  await expect.poll(async () => (await snapshotLayout(page)).cellWidth).toBeGreaterThan(initial.cellWidth + 2);
  const enlarged = await expectSquareAndControls(page);
  await saveScreenshot(page, testInfo, 'minesweeper-after-resize.png');
  // Regression guard: the old fixed-24px grid fails this after the same window growth.
  expect(enlarged.cellWidth, 'the board must grow beyond the legacy fixed 24px cells').toBeGreaterThan(24);
  expect(enlarged.cellWidth * enlarged.columns).toBeLessThanOrEqual(enlarged.grid.clientWidth + 1);
  expect(Math.abs(enlarged.cellWidth * enlarged.columns - enlarged.grid.clientWidth)).toBeLessThanOrEqual(1);

  await resizeWindow(page, window, -70, -75);
  await expect.poll(async () => (await snapshotLayout(page)).cellWidth).toBeLessThan(enlarged.cellWidth);
  const shrunk = await expectSquareAndControls(page);
  expect(shrunk.cellWidth).toBeLessThan(enlarged.cellWidth);

  await window.locator('.win-max').click();
  await expect(window).toHaveClass(/maximized/);
  await expect.poll(async () => (await snapshotLayout(page)).cellWidth).toBeGreaterThan(shrunk.cellWidth + 2);
  const maximized = await expectSquareAndControls(page);
  expect(maximized.cellWidth * maximized.columns).toBeLessThanOrEqual(maximized.grid.clientWidth + 1);
  expect(Math.abs(maximized.cellWidth * maximized.columns - maximized.grid.clientWidth)).toBeLessThanOrEqual(1);
  await saveScreenshot(page, testInfo, 'minesweeper-maximized.png');
});

test('窄屏高级棋盘保持至少16px并可滚到末格，难度切换更新行列', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 360, height: 600 });
  const window = await openMinesweeper(page);
  await expect(window).toHaveClass(/maximized/);
  await window.locator('.win-max').click();
  await expect(window).not.toHaveClass(/maximized/);
  await chooseDifficulty(page, window, '高级');
  await expect(window.locator('.app-mine-cell')).toHaveCount(480);
  const expert = await expectSquareAndControls(page);
  expect(expert.columns).toBe(30);
  expect(expert.rows).toBe(16);
  expect(expert.cellWidth).toBeGreaterThanOrEqual(16);
  expect(expert.grid.scrollWidth).toBeGreaterThan(expert.grid.clientWidth);
  expect(expert.firstCell.x).toBeGreaterThanOrEqual(expert.grid.x - 1);
  expect(expert.firstCell.right).toBeLessThanOrEqual(expert.grid.right + 1);
  await saveScreenshot(page, testInfo, 'minesweeper-expert-narrow-start.png');

  await window.locator('.app-mine-grid').evaluate(grid => { grid.scrollLeft = grid.scrollWidth; grid.scrollTop = grid.scrollHeight; });
  await expect.poll(async () => (await snapshotLayout(page)).grid.scrollLeft).toBeGreaterThan(0);
  const atEnd = await snapshotLayout(page);
  expect(atEnd.lastCell.x).toBeGreaterThanOrEqual(atEnd.grid.x - 1);
  expect(atEnd.lastCell.right).toBeLessThanOrEqual(atEnd.grid.right + 1);
  expect(atEnd.lastCell.y).toBeGreaterThanOrEqual(atEnd.grid.y - 1);
  expect(atEnd.lastCell.bottom).toBeLessThanOrEqual(atEnd.grid.bottom + 1);
  await saveScreenshot(page, testInfo, 'minesweeper-expert-narrow-last-cell.png');
  await window.locator('.app-mine-grid').evaluate(grid => { grid.scrollLeft = 0; grid.scrollTop = 0; });
  await expect.poll(async () => (await snapshotLayout(page)).grid.scrollLeft).toBe(0);
  const backAtStart = await snapshotLayout(page);
  expect(backAtStart.firstCell.x).toBeGreaterThanOrEqual(backAtStart.grid.x - 1);
  expect(backAtStart.firstCell.right).toBeLessThanOrEqual(backAtStart.grid.right + 1);
  expect(backAtStart.grid.scrollTop).toBe(0);

  await chooseDifficulty(page, window, '中级');
  await expect(window.locator('.app-mine-cell')).toHaveCount(256);
  expect((await expectSquareAndControls(page)).columns).toBe(16);
  await chooseDifficulty(page, window, '初级');
  await expect(window.locator('.app-mine-cell')).toHaveCount(81);
  expect((await expectSquareAndControls(page)).columns).toBe(9);
});

test('宽视口与显示缩放下最大化棋盘仍按可用宽高拟合', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  const window = await openMinesweeper(page);
  await expect(window).toHaveClass(/maximized/);
  const wide = await expectSquareAndControls(page);
  expect(wide.cellWidth).toBeGreaterThan(24);
  expect(wide.cellWidth * wide.columns).toBeLessThanOrEqual(wide.grid.clientWidth + 1);
  expect(Math.abs(wide.cellWidth * wide.columns - wide.grid.clientWidth)).toBeLessThanOrEqual(1);
  await saveScreenshot(page, testInfo, 'minesweeper-wide-maximized.png');

  for (const scale of [75, 150]) {
    await page.evaluate(scale => { XP.saveSetting('uiScale', scale); XP.applySettings(); }, scale);
    await expect.poll(async () => (await snapshotLayout(page)).cellWidth).toBeGreaterThan(16);
    const scaled = await expectSquareAndControls(page);
    expect(scaled.cellWidth * scaled.columns).toBeLessThanOrEqual(scaled.grid.clientWidth + 1);
    expect(Math.abs(scaled.cellWidth * scaled.columns - scaled.grid.clientWidth)).toBeLessThanOrEqual(1);
    await saveScreenshot(page, testInfo, `minesweeper-wide-scale-${scale}.png`);
  }
});
