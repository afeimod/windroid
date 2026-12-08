import { test, expect } from '@playwright/test';
import fs from 'node:fs/promises';

async function gameMenu(page, label) {
  await page.locator('.sysgame-minesweeper .app-menu-button').first().click();
  return page.locator('#context-menu .context-item').filter({ hasText: label });
}

async function open(page) {
  await page.addInitScript(() => localStorage.setItem('winoid.setting.welcomed', 'true'));
  await page.goto('/');
  await page.evaluate(() => XP.launch('minesweeper'));
  await expect(page.locator('.sysgame-minesweeper')).toBeVisible();
}

test('model plants the exact mine count with a safe opening and correct neighbor clues', async ({ page }) => {
  await open(page);
  const result = await page.evaluate(() => {
    let state = 123456;
    const random = () => ((state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296);
    const m = new XP.MinesweeperModel(16, 30, 99, random);
    m.reveal(125);
    return { count: m.cells.filter(c => c.mine).length, safe: !m.cells[125].mine, valid: m.cells.every((c, i) => c.count === m.neighbors(i).filter(j => m.cells[j].mine).length), started: m.started, revealed: m.revealed };
  });
  expect(result).toEqual({ count: 99, safe: true, valid: true, started: true, revealed: expect.any(Number) });
  expect(result.revealed).toBeGreaterThanOrEqual(1);
});

test('EXE first-click relocation preserves neighboring mines and its restricted scan edge case', async ({ page }) => {
  await open(page);
  const result = await page.evaluate(() => {
    const m = new XP.MinesweeperModel();
    m.cells.forEach((c, i) => { c.mine = i === 40 || i === 41 || i >= 70 && i < 78; }); m.recount();
    const plantedBefore = m.cells.filter(c => c.mine).length; m.reveal(40);
    const edge = new XP.MinesweeperModel(9, 9, 64);
    edge.cells.forEach((c, i) => { c.mine = Math.floor(i / 9) < 8 && i % 9 < 8; }); edge.recount();
    const untouched = JSON.stringify(edge.cells), changed = edge.reveal(0);
    return { plantedBefore, firstSafe: !m.cells[40].mine, number: m.cells[40].count, movedToFirstVacancy: m.cells[0].mine, neighborMine: m.cells[41].mine, mineCount: m.cells.filter(c => c.mine).length,
      edgeChanged: changed, edgeUnchanged: untouched === JSON.stringify(edge.cells), edgeEnded: edge.ended, edgeStarted: edge.started };
  });
  expect(result).toEqual({ plantedBefore: 10, firstSafe: true, number: 1, movedToFirstVacancy: true, neighborMine: true, mineCount: 10, edgeChanged: false, edgeUnchanged: true, edgeEnded: false, edgeStarted: false });
});

test('marks cycle and flags prevent reveal without starting a game', async ({ page }) => {
  await open(page);
  expect(await page.evaluate(() => {
    const m = new XP.MinesweeperModel(); const states = [];
    m.mark(1); states.push([m.cells[1].mark, m.flags, m.reveal(1), m.started]);
    m.mark(1); states.push([m.cells[1].mark, m.flags]); m.mark(1); states.push([m.cells[1].mark, m.flags]);
    m.mark(1, false); m.mark(1, false); states.push([m.cells[1].mark, m.flags]); return states;
  })).toEqual([['flag', 1, false, false], ['question', 0], ['', 0], ['', 0]]);
});

test('safe-square completion wins and incorrect chord loses without further mutation', async ({ page }) => {
  await open(page);
  const result = await page.evaluate(() => {
    const won = new XP.MinesweeperModel(9, 9, 10, () => .5); won.reveal(40);
    for (let i = 0; i < won.cells.length; i++) if (!won.cells[i].mine) won.reveal(i);
    const m = new XP.MinesweeperModel(); m.started = true;
    m.cells.forEach(c => { c.mine = false; }); m.cells[0].mine = true; m.cells.forEach((c, i) => { c.count = m.neighbors(i).filter(j => m.cells[j].mine).length; });
    m.cells[10].open = true; m.revealed = 1; m.mark(1); m.chord(10);
    const before = JSON.stringify(m.cells); m.mark(2); m.reveal(20); m.chord(10);
    return { won: won.won, ended: won.ended, flags: won.flags, loss: m.ended && !m.won, exploded: m.cells[0].exploded, wrong: m.cells[1].wrong, immutable: before === JSON.stringify(m.cells) };
  });
  expect(result).toEqual({ won: true, ended: true, flags: 10, loss: true, exploded: true, wrong: true, immutable: true });
});

test('original extracted bitmap strips render and UI supports flag cycle, keyboard and F2 reset', async ({ page }) => {
  await open(page);
  const game = page.locator('.sysgame-minesweeper'), cell = game.locator('.app-mine-cell').first();
  await cell.click({ button: 'right' }); await expect(cell).toHaveText('⚑');
  await expect(game.locator('.app-mine-counter').first()).toHaveAttribute('data-value', '009');
  await cell.click({ button: 'right' }); await expect(cell).toHaveText('?');
  await cell.click({ button: 'right' }); await expect(cell).toHaveText('');
  await cell.focus(); await page.keyboard.press('ArrowRight'); await page.keyboard.press('f');
  await expect(game.locator('[data-index="1"]')).toHaveText('⚑');
  await page.keyboard.press('F2'); await expect(game.locator('.app-mine-cell.open')).toHaveCount(0);
  await expect(game.locator('.app-mine-counter').first()).toHaveAttribute('data-value', '010');
  expect(await cell.evaluate(n => getComputedStyle(n).backgroundImage)).toContain('2-410-2052.png');
  const loaded = await page.evaluate(async () => Promise.all(['410', '420', '430'].map(id => new Promise(resolve => { const i = new Image(); i.onload = () => resolve(i.naturalWidth > 0); i.onerror = () => resolve(false); i.src = 'assets/sysgame/minesweeper/2-' + id + '-2052.png'; }))));
  expect(loaded).toEqual([true, true, true]);
});

test('game menu follows extracted EXE MENU resource order, options work without a bottom toolbar', async ({ page }) => {
  await open(page);
  const manifest = JSON.parse(await fs.readFile(new URL('../app/src/main/assets/www/assets/sysgame/manifest.json', import.meta.url), 'utf8'));
  const source = manifest.resources.find(r => r.source === 'minesweeper' && r.type === '4' && r.name === '500').readableText;
  const normalize = text => text.replace(/\(&[A-Z]\)|\([A-Z]\)|\s+F[12]|…|\.{3}/g, '').trim();
  await gameMenu(page, '');
  const actual = await page.locator('#context-menu .context-item > span:last-child').allTextContents();
  expect(actual.slice(0, -1).map(normalize)).toEqual(source.slice(1, source.indexOf('帮助(&H)')).map(normalize));
  await expect(page.locator('.sysgame-minesweeper .app-mine-toggle, .sysgame-minesweeper .app-mine-hint, .sysgame-minesweeper > .app-status')).toHaveCount(0);
  await page.locator('#context-menu .context-item').filter({ hasText: '颜色' }).click();
  const cell = page.locator('.sysgame-minesweeper .app-mine-cell').first();
  expect(await cell.evaluate(n => getComputedStyle(n).backgroundImage)).toContain('2-411-2052.png');
  expect(await page.locator('.mine-digit').first().evaluate(n => getComputedStyle(n).backgroundImage)).toContain('2-421-2052.png');
  expect(await page.locator('.sysgame-face').evaluate(n => getComputedStyle(n).backgroundImage)).toContain('2-431-2052.png');
  await (await gameMenu(page, '标记(?)')).click();
  await cell.click({ button: 'right' }); await expect(cell).toHaveText('⚑');
  await cell.click({ button: 'right' }); await expect(cell).toHaveText('');
  await (await gameMenu(page, '触控插旗模式')).click();
  await cell.click(); await expect(cell).toHaveText('⚑');
  await (await gameMenu(page, '触控插旗模式')).click();
  await cell.click({ button: 'right' }); await cell.click(); await expect(cell).toHaveClass(/open/);
  await page.reload(); await page.evaluate(() => XP.launch('minesweeper'));
  await expect(page.locator('.sysgame-minesweeper')).toHaveClass(/mine-monochrome/);
});

test('EXE help commands open real local topics and search', async ({ page }) => {
  await open(page);
  await page.locator('.sysgame-minesweeper .app-menu-button').nth(1).click();
  const labels = await page.locator('#context-menu .context-item > span:last-child').allTextContents();
  expect(labels).toEqual(['目录(C)  F1', '查找帮助主题(S)…', '使用帮助(H)', '关于扫雷(A)…']);
  await page.locator('#context-menu .context-item').filter({ hasText: '查找帮助主题' }).click();
  const help = page.locator('.mine-help'); await help.getByRole('searchbox').fill('第一格');
  await expect(help.locator('h3')).toHaveText(['游戏规则']); await expect(help).toContainText('周围八格并非必定安全');
  await help.getByRole('searchbox').fill('找不到这个主题'); await expect(help).toContainText('没有找到匹配主题');
  await page.locator('.sysgame-minesweeper .app-menu-button').nth(1).click();
  await page.locator('#context-menu .context-item').filter({ hasText: '使用帮助' }).click();
  await expect(help.locator('h3')).toHaveText(['使用帮助']);
  await page.locator('.sysgame-minesweeper .app-menu-button').nth(1).click();
  await page.locator('#context-menu .context-item').filter({ hasText: '关于扫雷' }).click();
  await expect(page.locator('.xp-dialog-text')).toContainText('Robert Donner 与 Curt Johnson');
});

test('best times preserve legacy values and offer real score reset', async ({ page }) => {
  await open(page);
  await page.evaluate(() => XP.saveSetting('minesweeperBest', { '9-9-10': 12, '16-16-40': { seconds: 24, name: '测试者' } }));
  await (await gameMenu(page, '扫雷英雄榜')).click();
  const board = page.locator('.mine-best-times'); await expect(board.locator('.mine-best-row').nth(0)).toContainText('12 秒');
  await expect(board.locator('.mine-best-row').nth(1)).toContainText('测试者');
  await board.getByRole('button', { name: '重新计分(R)', exact: true }).click();
  await expect(board.locator('.mine-best-row').nth(0)).toContainText('999 秒');
  expect(await page.evaluate(() => XP.getSetting('minesweeperBest', null))).toEqual({});
});

test('number cells require double click or both buttons to chord', async ({ page }) => {
  await open(page);
  await page.evaluate(() => {
    XP.getWindow('minesweeper').close(); const Base = XP.MinesweeperModel;
    XP.MinesweeperModel = class extends Base { constructor(...args) { super(...args); window.mineTestModel = this; } };
    XP.launch('minesweeper'); const m = window.mineTestModel;
    m.cells.forEach((c, i) => { c.mine = [0, 1, 2, 9, 20, 21, 22, 27, 28, 29].includes(i); c.mark = [0, 1, 2, 9, 20].includes(i) ? 'flag' : ''; }); m.recount();
    m.started = true; m.revealed = 1; m.cells[10].open = true;
  });
  const cells = page.locator('.sysgame-minesweeper .app-mine-cell');
  await cells.nth(70).click({ button: 'right' }); await expect(cells.nth(10)).toHaveClass(/open/);
  await cells.nth(10).click(); expect(await page.evaluate(() => window.mineTestModel.revealed)).toBe(1);
  await cells.nth(10).dblclick(); expect(await page.evaluate(() => window.mineTestModel.revealed)).toBe(4);
  await page.evaluate(() => { const m = window.mineTestModel; [11, 18, 19].forEach(i => { m.cells[i].open = false; }); m.revealed = 1; });
  await cells.nth(70).click({ button: 'right' });
  await cells.nth(10).dispatchEvent('pointerdown', { button: 0, buttons: 3 });
  await cells.nth(10).dispatchEvent('pointerup', { button: 0, buttons: 2 });
  expect(await page.evaluate(() => window.mineTestModel.revealed)).toBe(4);
});

test('sound uses EXE timer, win and loss resources; record name persists and audio stops on close', async ({ page }) => {
  await page.addInitScript(() => { window.mineAudioCalls = []; window.Audio = class { constructor(src) { this.src = src; window.mineAudioCalls.push(['create', src]); } addEventListener() {} play() { window.mineAudioCalls.push(['play', this.src]); return Promise.resolve(); } pause() { window.mineAudioCalls.push(['pause', this.src]); } }; });
  // Control browser time so a busy full-suite runner cannot skip the 002 tick.
  await page.clock.install();
  await open(page); await (await gameMenu(page, '声音')).click();
  await page.locator('.sysgame-minesweeper .app-mine-cell').first().click();
  await expect.poll(() => page.evaluate(() => window.mineAudioCalls.filter(c => c[0] === 'play').length)).toBeGreaterThan(0);
  expect(await page.evaluate(() => window.mineAudioCalls.find(c => c[0] === 'play')[1])).toContain('WAVE-432-2052.wav');
  await expect(page.locator('.sysgame-minesweeper .app-mine-counter').nth(1)).toHaveAttribute('data-value', '001');
  await page.clock.runFor(1000);
  await expect(page.locator('.sysgame-minesweeper .app-mine-counter').nth(1)).toHaveAttribute('data-value', '002');
  await page.evaluate(() => {
    XP.getWindow('minesweeper').close(); const Base = XP.MinesweeperModel;
    XP.MinesweeperModel = class extends Base { constructor(...args) { super(...args); window.mineTestModel = this; } };
    XP.launch('minesweeper'); const m = window.mineTestModel;
    m.cells.forEach((c, i) => { c.mine = i >= 71; c.open = i > 0 && i < 71; }); m.recount(); m.started = true; m.revealed = 70;
  });
  await page.locator('.sysgame-minesweeper .app-mine-cell').first().click();
  const record = page.locator('.mine-record'); await expect(record).toBeVisible();
  expect(await page.evaluate(() => window.mineAudioCalls.filter(c => c[0] === 'play').at(-1)[1])).toContain('WAVE-433-2052.wav');
  await record.getByRole('textbox', { name: '姓名' }).fill('扫雷测试者'); await record.getByRole('button', { name: '确定', exact: true }).click();
  await expect(page.locator('.mine-best-row').first()).toContainText('扫雷测试者');
  expect(await page.evaluate(() => XP.getSetting('minesweeperBest')['9-9-10'])).toEqual({ seconds: 1, name: '扫雷测试者' });
  await page.evaluate(() => XP.getWindow('minesweeper-best').close());
  await page.locator('.sysgame-minesweeper .app-mine-face').click();
  await page.evaluate(() => { const m = window.mineTestModel; m.cells.forEach((c, i) => { c.mine = i < 10; }); m.recount(); m.started = true; });
  await page.locator('.sysgame-minesweeper .app-mine-cell').first().click();
  await expect(page.locator('.sysgame-minesweeper')).toHaveAttribute('data-game-state', 'lost');
  expect(await page.evaluate(() => window.mineAudioCalls.filter(c => c[0] === 'play').at(-1)[1])).toContain('WAVE-434-2052.wav');
  await page.evaluate(() => XP.getWindow('minesweeper').close());
  expect(await page.evaluate(() => window.mineAudioCalls.some(c => c[0] === 'pause'))).toBe(true);
});

test('custom field clamps to EXE limits and persists dimensions', async ({ page }) => {
  test.setTimeout(60000);
  await open(page);
  const game = page.locator('.sysgame-minesweeper');
  await game.locator('.app-menu-button').first().click(); await page.locator('#context-menu button').filter({ hasText: '自定义' }).click();
  const custom = page.locator('.mine-custom'), fields = custom.locator('input');
  await fields.nth(0).fill('12'); await fields.nth(1).fill('20'); await fields.nth(2).fill('235');
  await expect(custom.locator('.mine-custom-range')).toHaveText('雷数范围：10–209');
  await custom.getByRole('button', { name: '确定', exact: true }).click();
  await expect(game.locator('.app-mine-cell')).toHaveCount(240);
  await expect(game.locator('.app-mine-counter').first()).toHaveAttribute('data-value', '209');
  await page.reload(); await page.evaluate(() => XP.launch('minesweeper')); await expect(page.locator('.sysgame-minesweeper .app-mine-cell')).toHaveCount(240);
  expect(await page.evaluate(() => { const low = new XP.MinesweeperModel(1, 1, 0), high = new XP.MinesweeperModel(100, 100, 9999); return [[low.rows, low.cols, low.mines], [high.rows, high.cols, high.mines]]; })).toEqual([[9, 9, 10], [24, 30, 667]]);
  await (await gameMenu(page, '自定义')).click();
  await fields.nth(0).fill('1'); await fields.nth(1).fill('2'); await fields.nth(2).fill('3');
  await fields.nth(2).press('Enter');
  await expect(game.locator('.app-mine-cell')).toHaveCount(81);
  await expect(game.locator('.app-mine-counter').first()).toHaveAttribute('data-value', '010');
});
