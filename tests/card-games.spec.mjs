import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import vm from 'node:vm';
const modelCode = fs.readFileSync(new URL('../app/src/main/assets/www/card-game-models.js', import.meta.url), 'utf8');
function models() { const context = { console }; vm.createContext(context); vm.runInContext(modelCode, context); return context.XP.cardGameModels; }
const card = (suit, rank, up = true, n = 0) => ({ suit, rank, up, id: suit + rank + '-' + n });
const c = (zone, pile, index) => ({ zone, pile, ...(index === undefined ? {} : { index }) });
const total = state => ['stock', 'waste', 'tableau', 'cells', 'foundations', 'completed'].reduce((n, key) => n + (state[key] ? state[key].flat().length : 0), 0);

test('seeded deals are replayable and conserve all original cards', () => {
  const M = models();
  for (const id of ['solitaire', 'freecell', 'hearts', 'spider']) { const a = M.create(id, 42), b = M.create(id, 42); expect(JSON.stringify(a.state)).toBe(JSON.stringify(b.state)); const before = JSON.stringify(a.state); a.restart(); expect(JSON.stringify(a.state)).toBe(before); if (id !== 'hearts') expect(total(a.state)).toBe(id === 'spider' ? 104 : 52); }
  const s = new M.Klondike(1); expect(s.state.tableau.map(p => p.length)).toEqual([1, 2, 3, 4, 5, 6, 7]); expect(s.state.tableau.every(p => p.filter(c => c.up).length === 1)).toBe(true);
  const f = new M.FreeCell(1); expect(f.state.tableau.map(p => p.length)).toEqual([7, 7, 7, 7, 6, 6, 6, 6]); expect(f.state.tableau.map(p => p[0].rank + p[0].suit)).toEqual(['11d', '2d', '9h', '11c', '5d', '7h', '7c', '5h']);
});

test('Klondike enforces alternating runs, kings in empty columns, and suited foundations; undo restores exact state', () => {
  const m = new (models().Klondike)(9); m.state.tableau = [[card('c', 10, false), card('h', 9), card('c', 8)], [card('s', 10)], [], [], [], [], []]; m.state.stock = []; m.state.waste = [card('h', 1)]; m.state.foundations = [[], [], [], []];
  expect(m.move(c('tableau', 0, 0), c('tableau', 1))).toBe(false); expect(m.move(c('tableau', 0, 1), c('tableau', 2))).toBe(false); const old = JSON.stringify(m.state);
  expect(m.move(c('tableau', 0, 1), c('tableau', 1))).toBe(true); expect(m.state.tableau[0][0].up).toBe(true); expect(m.state.tableau[1].length).toBe(3); expect(m.undo()).toBe(true); expect(JSON.stringify(m.state)).toBe(old);
  expect(m.auto(c('waste', 0))).toBe(true); expect(m.state.foundations[0][0].rank).toBe(1); m.state.waste = [card('d', 2)]; expect(m.move(c('waste', 0), c('foundation', 0))).toBe(false);
});

test('Klondike draw three, recycle order, and win detection', () => {
  const M = models(), m = new M.Klondike(1, { drawCount: 3 }); m.state.stock = [card('c', 2), card('c', 3), card('c', 4), card('c', 5)]; m.state.waste = [];
  m.draw(); expect(m.state.waste.map(c => c.rank)).toEqual([5, 4, 3]); m.draw(); expect(m.state.waste.at(-1).rank).toBe(2); m.draw(); expect(m.state.stock.map(c => c.rank)).toEqual([2, 3, 4, 5]);
  m.state.foundations = ['c', 'd', 's', 'h'].map(s => Array.from({ length: s === 'h' ? 12 : 13 }, (_, i) => card(s, i + 1))); m.state.waste = [card('h', 13)]; expect(m.move(c('waste', 0), c('foundation', 3))).toBe(true); expect(m.state.won).toBe(true);
});

test('FreeCell run capacity excludes destination, supports cells, and detects victory', () => {
  const m = new (models().FreeCell)(2); m.state.cells = [[card('c', 1)], [card('s', 1)], [card('h', 1)], [card('d', 1)]]; m.state.tableau = [[card('c', 9), card('h', 8)], [card('d', 10)], [card('s', 3)], [card('c', 3)], [card('s', 4)], [card('c', 4)], [card('s', 5)], [card('c', 5)]];
  expect(m.move(c('tableau', 0, 0), c('tableau', 1))).toBe(false); m.state.cells[0] = []; expect(m.move(c('tableau', 0, 0), c('tableau', 1))).toBe(true); expect(m.undo()).toBe(true);
  expect(m.move(c('tableau', 0, 1), c('cell', 0))).toBe(true); expect(m.state.cells[0][0].rank).toBe(8);
  m.state.foundations = ['c', 'd', 's', 'h'].map(s => Array.from({ length: s === 'h' ? 12 : 13 }, (_, i) => card(s, i + 1))); m.state.cells[0] = [card('h', 13)]; expect(m.move(c('cell', 0), c('foundation', 3))).toBe(true); expect(m.state.won).toBe(true); m.state.won = false; m.state.cells[0] = []; expect(m.move(c('foundation', 3), c('cell', 0))).toBe(false);
});

test('Spider modes each contain 104 unique cards; stock requires filled columns and undo restores deal', () => {
  const M = models(); for (const suits of [1, 2, 4]) { const m = new M.Spider(8, { suits }); expect(total(m.state)).toBe(104); expect(new Set([...m.state.stock, ...m.state.tableau.flat()].map(c => c.id)).size).toBe(104); expect(new Set(m.state.stock.concat(m.state.tableau.flat()).map(c => c.suit)).size).toBe(suits); const old = JSON.stringify(m.state); expect(m.deal()).toBe(true); expect(m.state.stock.length).toBe(40); expect(m.undo()).toBe(true); expect(JSON.stringify(m.state)).toBe(old); m.state.tableau[0] = []; expect(m.deal()).toBe(false); expect(m.error).toBe('empty'); }
});

test('Spider allows mixed-suit placement but only suited run moves; removes K-to-A and detects eighth completion', () => {
  const m = new (models().Spider)(3, { suits: 4 }); m.state.tableau = [[card('s', 7), card('h', 6)], [card('c', 8)], [], [], [], [], [], [], [], []];
  expect(m.move(c('tableau', 0, 0), c('tableau', 1))).toBe(false); expect(m.move(c('tableau', 0, 1), c('tableau', 2))).toBe(true);
  m.state.tableau = [Array.from({ length: 12 }, (_, i) => card('s', 13 - i)), [card('s', 1)], [], [], [], [], [], [], [], []]; m.state.completed = Array.from({ length: 7 }, () => []); expect(m.move(c('tableau', 1, 0), c('tableau', 0))).toBe(true); expect(m.state.completed.length).toBe(8); expect(m.state.won).toBe(true); expect(m.state.tableau[0]).toHaveLength(0);
});

test('Hearts passing preserves deck, rotates directions, and requires exactly three distinct cards', () => {
  const m = new (models().Hearts)(27); const original = m.state.hands[0].slice(0, 3).map(c => c.id); expect(m.pass([0, 0, 1])).toBe(false); expect(m.pass([0, 1])).toBe(false); expect(m.pass([0, 1, 2])).toBe(true); expect(m.state.hands.every(h => h.length === 13)).toBe(true); expect(original.every(id => m.state.hands[1].some(c => c.id === id))).toBe(true); expect(new Set(m.state.hands.flat().map(c => c.id)).size).toBe(52); expect(m.state.hands[m.state.turn].some(c => c.suit === 'c' && c.rank === 2)).toBe(true);
  for (const direction of ['right', 'across', 'none', 'left']) { m.state.phase = 'roundEnd'; m.nextRound(); expect(m.state.passDirection).toBe(direction); }
});

test('Hearts follows suit, blocks first-trick penalties and unbroken heart leads, and scores Ace high', () => {
  const m = new (models().Hearts)(4); m.state.phase = 'play'; m.state.turn = 0; m.state.tricks = 1; m.state.trick = [{ player: 3, card: card('c', 10) }]; m.state.hands[0] = [card('h', 2), card('c', 3), card('s', 12)]; expect(m.legal(0)).toEqual([1]); expect(m.play(0)).toBe(false);
  m.state.tricks = 0; m.state.trick = [{ player: 3, card: card('c', 2) }]; m.state.hands[0] = [card('h', 2), card('d', 3), card('s', 12)]; expect(m.legal(0)).toEqual([1]);
  m.state.tricks = 1; m.state.trick = []; expect(m.legal(0)).toEqual([1, 2]); m.state.hands[0] = [card('h', 2)]; expect(m.legal(0)).toEqual([0]);
  m.state.tricks = 1; m.state.turn = 3; m.state.trick = [{ player: 0, card: card('s', 1) }, { player: 1, card: card('s', 13) }, { player: 2, card: card('s', 12) }]; m.state.hands[3] = [card('s', 2)]; expect(m.play(0, 3)).toBe(true); expect(m.state.turn).toBe(0); expect(m.state.points[0]).toBe(13);
});

test('Hearts plays complete legal rounds with three AIs, scores 26 points, and handles moon/game end', () => {
  const M = models(); for (const seed of [2, 17, 85]) { const m = new M.Hearts(seed); m.pass([0, 1, 2]); let steps = 0; while (m.state.phase === 'play' && steps++ < 60) { if (m.state.turn === 0) expect(m.play(m.legal(0)[0], 0)).toBe(true); else expect(m.aiStep()).toBe(true); } expect(steps).toBe(52); expect(m.state.tricks).toBe(13); expect(m.state.hands.flat()).toHaveLength(0); expect(m.state.points.reduce((a, b) => a + b, 0)).toBe(26); expect(m.state.taken.flat()).toHaveLength(52); expect(m.state.phase).toBe('roundEnd'); }
  const m = new M.Hearts(1); m.state.points = [0, 26, 0, 0]; m.scoreRound(); expect(m.state.total).toEqual([26, 0, 26, 26]); expect(m.state.shootMoon).toBe(1); m.total = [95, 50, 30, 40]; m.state.points = [8, 5, 7, 6]; m.scoreRound(); expect(m.state.phase).toBe('gameEnd'); expect(m.state.winner).toBe(2);
});

test('auto-foundation only moves the card actually activated, not a different top card', () => {
  const M = models(); for (const Type of [M.Klondike, M.FreeCell]) { const m = new Type(1); m.state.tableau[0] = [card('h', 2), card('c', 1)]; const before = JSON.stringify(m.state); expect(m.auto(c('tableau', 0, 0))).toBe(false); expect(JSON.stringify(m.state)).toBe(before); expect(m.auto(c('tableau', 0, 1))).toBe(true); expect(m.state.foundations[0][0].rank).toBe(1); }
});

test('Spider hints name a legal useful move without mutating cards or history', () => {
  const m = new (models().Spider)(1); m.state.tableau = [[card('h', 8, false), card('s', 7), card('s', 6)], [card('h', 8)], [card('c', 3)], [], [], [], [], [], [], []]; const before = JSON.stringify(m.state); const hint = m.hint(); expect(hint).toEqual({ from: c('tableau', 0, 1), to: c('tableau', 1) }); expect(JSON.stringify(m.state)).toBe(before); expect(m.history).toHaveLength(0); expect(m.move(hint.from, hint.to)).toBe(true);
});

test('Spider save roundtrips complete deck and rejects malformed or duplicate cards without mutation', () => {
  const M = models(); for (const suits of [1, 2, 4]) { const m = new M.Spider(87, { suits }); m.deal(); const saved = m.serialize(123), restored = new M.Spider(4); expect(restored.load(saved)).toBe(true); expect(JSON.stringify(restored.state)).toBe(JSON.stringify(m.state)); expect(restored.seed).toBe(87); expect(restored.suits).toBe(suits); expect(saved.elapsed).toBe(123); const before = JSON.stringify(restored.state); const broken = JSON.parse(JSON.stringify(saved)); broken.state.tableau[0][0] = broken.state.tableau[0][1]; expect(restored.load(broken)).toBe(false); expect(JSON.stringify(restored.state)).toBe(before); expect(restored.load({ ...saved, suits: 3 })).toBe(false); expect(restored.load({ ...saved, state: { ...saved.state, stock: null } })).toBe(false); }
});

test('Hearts score history retains round increments including a moon and persists across rounds', () => {
  const m = new (models().Hearts)(1); m.state.points = [0, 26, 0, 0]; m.scoreRound(); expect(m.roundScores[0].added).toEqual([26, 0, 26, 26]); m.nextRound(); m.state.points = [2, 4, 7, 13]; m.scoreRound(); expect(m.roundScores[1].total).toEqual([28, 4, 33, 39]); m.restart(); expect(m.roundScores).toEqual([]);
});

async function open(page, id) {
  await page.addInitScript(() => { localStorage.setItem('winoid.setting.welcomed', 'true'); localStorage.setItem('winoid.setting.language', JSON.stringify('en')); });
  await page.goto('/'); await page.waitForFunction(() => XP?.appsReady);
  if (!await page.evaluate(() => !!XP.cardGameModels)) await page.addScriptTag({ url: '/card-game-models.js' });
  if (!await page.evaluate(() => !!XP.cardGames)) { await page.addStyleTag({ url: '/card-games.css' }); await page.addScriptTag({ url: '/card-games.js' }); }
  await page.evaluate(id => XP.cardGames.launch(id, { seed: 42 }), id);
  return page.locator('.xp-window[data-window-id="' + id + '"]');
}

async function command(page, win, text) { await win.locator('.card-game-menu .app-menu-button').first().click(); const entry = page.locator('#context-menu button').filter({ hasText: text }); await expect(entry).toBeEnabled(); await entry.click(); }

test('four windows use only original top menus, render extracted cards, open help and close cleanly', async ({ page }, testInfo) => {
  const errors = []; page.on('pageerror', e => errors.push(e.message)); await open(page, 'solitaire');
  for (const id of ['solitaire', 'freecell', 'hearts', 'spider']) {
    await page.evaluate(id => XP.cardGames.launch(id, { seed: 42 }), id); const win = page.locator('[data-window-id="' + id + '"]'); await expect(win.locator('.card-game-card').first()).toBeVisible(); await expect(win.locator('.card-game-toolbar')).toHaveCount(0);
    await expect(win.locator('.card-game-menu .app-menu-button')).toHaveText(id === 'spider' ? ['Game', 'Deal', 'Help'] : ['Game', 'Help']);
    await expect(win.locator('.card-game-card .card-game-art').first()).toHaveJSProperty('naturalWidth', 71);
    await win.locator('.card-game-menu .app-menu-button').last().click(); await page.locator('#context-menu button').filter({ hasText: /Contents|Help Topics/ }).first().click(); await expect(page.locator('.xp-dialog-content').last()).toBeVisible(); await page.locator('.xp-dialog-buttons button').last().click();
    await page.screenshot({ path: testInfo.outputPath(id + '-classic-menu.png') }); await win.locator('.win-close').click(); expect(await page.evaluate(id => !!XP.cardGames.get(id), id)).toBe(false);
  }
  expect(errors).toEqual([]);
});

test('select-and-place and physical dragging both make legal moves; undo and cancellation remain sound', async ({ page }) => {
  const win = await open(page, 'solitaire');
  async function fixture() { await page.evaluate(() => { const g = XP.cardGames.get('solitaire'), card = (suit, rank) => ({ suit, rank, up: true, id: suit + rank }); g.model.state.tableau = [[card('h', 9), card('c', 8)], [card('s', 10)], [], [], [], [], []]; g.model.state.waste = []; g.model.history = []; g.render(); }); }
  await fixture(); await win.locator('[data-zone="tableau"][data-pile="0"] [data-card-index="0"]').click({ position: { x: 15, y: 10 } }); await win.locator('[data-zone="tableau"][data-pile="1"]').click({ position: { x: 35, y: 100 } }); expect(await page.evaluate(() => XP.cardGames.get('solitaire').model.state.tableau[1].length)).toBe(3);
  await command(page, win, /^Undo$/); expect(await page.evaluate(() => XP.cardGames.get('solitaire').model.state.tableau[0].length)).toBe(2);
  await fixture(); const from = await win.locator('[data-zone="tableau"][data-pile="0"] [data-card-index="0"]').boundingBox(), to = await win.locator('[data-zone="tableau"][data-pile="1"]').boundingBox(); await page.mouse.move(from.x + 15, from.y + 10); await page.mouse.down(); await page.mouse.move(to.x + 30, to.y + 70, { steps: 12 }); await page.mouse.up(); expect(await page.evaluate(() => XP.cardGames.get('solitaire').model.state.tableau[1].length)).toBe(3); await expect(page.locator('.card-game-ghost')).toHaveCount(0);
});

test('synthetic unified-desktop pointer stream drags cards without depending on native HTML drag', async ({ page }) => {
  await open(page, 'freecell'); const result = await page.evaluate(() => { const g = XP.cardGames.get('freecell'), a = { suit: 'h', rank: 8, up: true, id: 'test-h8' }, b = { suit: 'c', rank: 9, up: true, id: 'test-c9' }; g.model.state.tableau = [[a], [b], [], [], [], [], [], []]; g.render(); const from = document.querySelector('[data-window-id="freecell"] [data-pile="0"][data-zone="tableau"] .card-game-card'), target = document.querySelector('[data-window-id="freecell"] [data-pile="1"][data-zone="tableau"]'), f = from.getBoundingClientRect(), t = target.getBoundingClientRect(); from.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 999, pointerType: 'mouse', button: 0, buttons: 1, clientX: f.x + 20, clientY: f.y + 20 })); from.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerId: 999, pointerType: 'mouse', buttons: 1, clientX: t.x + 25, clientY: t.y + 50 })); from.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 999, pointerType: 'mouse', button: 0, buttons: 0, clientX: t.x + 25, clientY: t.y + 50 })); return { lengths: g.model.state.tableau.slice(0, 2).map(p => p.length), ghosts: document.querySelectorAll('.card-game-ghost').length }; }); expect(result).toEqual({ lengths: [0, 2], ghosts: 0 });
});

test('Hearts passes three and continues rounds entirely through the Game menu', async ({ page }) => {
  const win = await open(page, 'hearts'), hand = win.locator('.card-hearts-hand');
  await win.locator('.card-game-menu .app-menu-button').first().click(); await expect(page.locator('#context-menu button').filter({ hasText: 'Pass Three' })).toBeDisabled(); await page.keyboard.press('Escape');
  await hand.locator('.card-game-card').nth(0).click(); await hand.locator('.card-game-card').nth(1).click(); await hand.locator('.card-game-card').nth(2).click(); await command(page, win, 'Pass Three');
  await expect.poll(() => page.evaluate(() => XP.cardGames.get('hearts').model.state.turn)).toBe(0); const legal = await page.evaluate(() => XP.cardGames.get('hearts').model.legal(0)[0]); await hand.locator('[data-card-index="' + legal + '"]').click(); await expect.poll(() => page.evaluate(() => XP.cardGames.get('hearts').model.state.hands[0].length)).toBe(12);
  await page.evaluate(() => { const g = XP.cardGames.get('hearts'); let steps = 0; while (g.model.state.phase === 'play' && steps++ < 52) { if (g.model.state.turn === 0) g.model.play(g.model.legal(0)[0], 0); else g.model.aiStep(); } g.render(); });
  await command(page, win, /Scores/); await expect(page.locator('.card-scores-table tr')).toHaveCount(3); await expect(page.locator('.card-scores-total')).toContainText('Total'); await page.locator('.card-scores-dialog .xp-button').click();
  await command(page, win, 'Next Round'); expect(await page.evaluate(() => XP.cardGames.get('hearts').model.state.round)).toBe(1); await expect(hand.locator('.card-game-card')).toHaveCount(13); await expect(hand.locator('.card-hearts-hand-title')).toContainText('Pass Three');
});

test('pointer cancellation and closing a held drag release ghosts without moving cards or leaving listeners active', async ({ page }) => {
  await open(page, 'freecell'); const result = await page.evaluate(() => {
    const game = XP.cardGames.get('freecell');
    const begin = () => { const node = document.querySelector('[data-window-id="freecell"] [data-zone="tableau"][data-pile="0"] .card-game-card'), r = node.getBoundingClientRect(); for (const [type, x] of [['pointerdown', r.x + 10], ['pointermove', r.x + 50]]) node.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 999, pointerType: 'mouse', button: 0, buttons: 1, clientX: x, clientY: r.y + 10 })); return node; };
    const before = JSON.stringify(game.model.state), node = begin(), during = document.querySelectorAll('.card-game-ghost').length; node.dispatchEvent(new PointerEvent('pointercancel', { bubbles: true, pointerId: 999, pointerType: 'mouse', buttons: 0 })); const afterCancel = document.querySelectorAll('.card-game-ghost').length; const same = before === JSON.stringify(game.model.state); begin(); game.win.close(); document.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerId: 999, pointerType: 'mouse', buttons: 1, clientX: 30, clientY: 30 })); document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 999, pointerType: 'mouse', buttons: 0 })); return { during, afterCancel, same, afterClose: document.querySelectorAll('.card-game-ghost').length, closed: !XP.cardGames.get('freecell') };
  }); expect(result).toEqual({ during: 1, afterCancel: 0, same: true, afterClose: 0, closed: true });
});

test('FreeCell Select Game reproduces original Microsoft deal number one', async ({ page }) => {
  const win = await open(page, 'freecell'); await win.locator('.app-menu-button').first().click(); await page.locator('#context-menu button').filter({ hasText: 'Select Game' }).click(); await page.locator('.xp-dialog-input').fill('1'); await page.locator('.xp-dialog-buttons button').first().click(); expect(await page.evaluate(() => XP.cardGames.get('freecell').model.state.tableau.map(p => p[0].rank + p[0].suit))).toEqual(['11d', '2d', '9h', '11c', '5d', '7h', '7c', '5h']); await expect(win.locator('.card-game-score')).toContainText('Game #1'); await page.keyboard.press('F3'); await expect(page.locator('.xp-dialog-input')).toHaveValue('1'); await page.locator('.xp-dialog-buttons button').last().click(); await win.locator('.card-game-menu .app-menu-button').first().click(); await expect(page.locator('#context-menu button').filter({ hasText: /^Restart$/ })).toBeDisabled(); await page.keyboard.press('Escape'); expect(await page.evaluate(() => XP.cardGames.get('freecell').model.seed)).toBe(1);
});

test('narrow Spider table scrolls to the tenth column without hiding controls', async ({ page }) => {
  await page.setViewportSize({ width: 420, height: 620 }); const win = await open(page, 'spider'); await win.evaluate(e => { e.style.width = '400px'; }); const scroll = win.locator('.card-game-scroll'); expect(await scroll.evaluate(e => e.scrollWidth > e.clientWidth)).toBe(true); await scroll.evaluate(e => { e.scrollLeft = e.scrollWidth; }); await expect.poll(() => scroll.evaluate(e => e.scrollLeft)).toBeGreaterThan(0); const last = await win.locator('[data-zone="tableau"][data-pile="9"]').boundingBox(), area = await scroll.boundingBox(); expect(last.x + last.width).toBeLessThanOrEqual(area.x + area.width + 1); await expect(win.locator('.card-game-deal-command')).toBeVisible();
});

test('Solitaire Options changes actual draw count, hides the status bar, and Card Back persists', async ({ page }) => {
  const win = await open(page, 'solitaire'); await command(page, win, /Options/); const modal = page.locator('[data-window-id^="card-options-solitaire-"]');
  await modal.locator('select[name="drawCount"]').evaluate(e => { e.value = '3'; e.dispatchEvent(new Event('change', { bubbles: true })); }); await modal.locator('input[name="showStatus"]').uncheck(); await modal.locator('.card-options-actions button').first().click();
  await expect(win.locator('.card-game-status')).toBeHidden(); await win.locator('[data-zone="stock"]').click(); expect(await page.evaluate(() => XP.cardGames.get('solitaire').model.state.waste.length)).toBe(3);
  await command(page, win, /Card Back/); await page.locator('.card-back-choice[data-back="54"]').click(); await page.locator('.card-back-dialog .card-options-actions button').first().click(); await expect(win.locator('[data-zone="stock"] .card-game-art')).toHaveAttribute('src', /2-54-1033/);
  await win.locator('.win-close').click(); await page.evaluate(() => XP.cardGames.launch('solitaire', { seed: 42 })); expect(await page.evaluate(() => XP.cardGames.get('solitaire').model.drawCount)).toBe(3); await expect(win.locator('[data-zone="stock"] .card-game-art')).toHaveAttribute('src', /2-54-1033/);
});

test('FreeCell F10 undoes the actual move, Restart reproduces deal and Statistics tracks an abandoned game', async ({ page }) => {
  const win = await open(page, 'freecell'); const before = await page.evaluate(() => JSON.stringify(XP.cardGames.get('freecell').model.state));
  await win.locator('[data-zone="tableau"][data-pile="0"] .card-game-card').last().click(); await win.locator('[data-zone="cell"][data-pile="0"]').click(); expect(await page.evaluate(() => XP.cardGames.get('freecell').model.state.moves)).toBe(1);
  await page.keyboard.press('F10'); expect(await page.evaluate(() => JSON.stringify(XP.cardGames.get('freecell').model.state))).toBe(before);
  await win.locator('[data-zone="tableau"][data-pile="0"] .card-game-card').last().click(); await win.locator('[data-zone="cell"][data-pile="0"]').click(); await command(page, win, /^Restart$/); expect(await page.evaluate(() => JSON.stringify(XP.cardGames.get('freecell').model.state))).toBe(before);
  await page.keyboard.press('F4'); await expect(page.locator('.xp-dialog-text').last()).toContainText('Lost: 1'); await page.locator('.xp-dialog-buttons button').first().click();
});

test('Spider top Deal, hint, save/open, restart, and difficulty menus perform real operations', async ({ page }) => {
  const win = await open(page, 'spider'); const original = await page.evaluate(() => JSON.stringify(XP.cardGames.get('spider').model.state));
  await win.locator('.card-game-deal-command').click(); expect(await page.evaluate(() => XP.cardGames.get('spider').model.state.stock.length)).toBe(40); const saved = await page.evaluate(() => JSON.stringify(XP.cardGames.get('spider').model.state)); await command(page, win, /Save This Game/);
  await page.keyboard.press('d'); expect(await page.evaluate(() => XP.cardGames.get('spider').model.state.stock.length)).toBe(30); await command(page, win, /Open Last Saved Game/); expect(await page.evaluate(() => JSON.stringify(XP.cardGames.get('spider').model.state))).toBe(saved);
  await command(page, win, /Restart This Deal/); expect(await page.evaluate(() => JSON.stringify(XP.cardGames.get('spider').model.state))).toBe(original);
  const hintBefore = await page.evaluate(() => JSON.stringify(XP.cardGames.get('spider').model.state)); await command(page, win, /Show Available Move/); expect(await page.evaluate(() => JSON.stringify(XP.cardGames.get('spider').model.state))).toBe(hintBefore); await expect(win.locator('.card-game-message')).toContainText(/column|deal|restart/i);
  await page.keyboard.press('F3'); const modal = page.locator('[data-window-id^="card-options-spider-"]'); await modal.locator('select[name="suits"]').evaluate(e => { e.value = '4'; e.dispatchEvent(new Event('change', { bubbles: true })); }); await modal.locator('.card-options-actions button').first().click(); expect(await page.evaluate(() => XP.cardGames.get('spider').model.suits)).toBe(4); expect(await page.evaluate(() => new Set(XP.cardGames.get('spider').model.state.tableau.flat().concat(XP.cardGames.get('spider').model.state.stock).map(c => c.suit)).size)).toBe(4);
});

test('Hearts Options updates real player names and Sound toggle is persisted', async ({ page }) => {
  const win = await open(page, 'hearts'); await page.keyboard.press('F7'); const modal = page.locator('[data-window-id^="card-options-hearts-"]'); await modal.locator('input[name="name0"]').fill('Player One'); await modal.locator('.card-options-actions button').first().click(); await expect(win.locator('.card-hearts-player').first().locator('strong')).toHaveText('Player One');
  await command(page, win, /Sound/); expect(await page.evaluate(() => JSON.parse(localStorage.getItem('winoid.cards.hearts.options')).sound)).toBe(true); await win.locator('.card-game-menu .app-menu-button').first().click(); await expect(page.locator('#context-menu button').filter({ hasText: /Sound/ }).locator('.context-check')).toHaveText('✓'); await page.keyboard.press('Escape');
  await handSelectEnter(page, win); await expect.poll(() => page.evaluate(() => XP.cardGames.get('hearts').model.state.phase)).toBe('play');
});

test('Hearts Enter activates the focused menu command instead of passing cards behind it', async ({ page }) => {
  const win = await open(page, 'hearts'); for (let i = 0; i < 3; i++) await win.locator('.card-hearts-hand [data-card-index="' + i + '"]').click(); await win.locator('.card-game-menu .app-menu-button').first().click(); await page.locator('#context-menu button').filter({ hasText: /Scores/ }).focus(); await page.keyboard.press('Enter'); await expect(page.locator('.card-scores-table')).toBeVisible(); expect(await page.evaluate(() => XP.cardGames.get('hearts').model.state.phase)).toBe('pass'); await page.locator('.card-scores-dialog .xp-button').click(); await page.keyboard.press('Enter'); expect(await page.evaluate(() => XP.cardGames.get('hearts').model.state.phase)).toBe('play');
});

test('classic help search finds actual rule text rather than a placeholder', async ({ page }) => {
  const win = await open(page, 'solitaire'); await win.locator('.card-game-menu .app-menu-button').last().click(); await page.locator('#context-menu button').filter({ hasText: 'Search Help Topics' }).click(); await page.locator('.xp-dialog-input').fill('King'); await page.locator('.xp-dialog-buttons button').first().click(); await expect(page.locator('.xp-dialog-text').last()).toContainText('King'); await expect(page.locator('.xp-dialog-text').last()).not.toContainText('No matching');
});

test('Chinese Game menus expose each original core command without a lower command row', async ({ page }) => {
  await page.addInitScript(() => { localStorage.setItem('winoid.setting.welcomed', 'true'); localStorage.setItem('winoid.setting.language', JSON.stringify('zh-CN')); }); await page.goto('/'); await page.waitForFunction(() => XP?.cardGames);
  const commands = { solitaire: ['发牌', '撤销', '背面图案', '选项', '退出'], freecell: ['开局', '选局', '重玩', '战况', '选项', '撤销', '退出'], spider: ['开局', '重新开局', '撤销', '新一轮发牌', '显示可行的操作', '难易级别', '战况', '选项', '保存本次游戏', '打开上次保存的游戏', '退出'], hearts: ['选项', '声音', '得分', '退出', '传出三张'] };
  for (const [id, labels] of Object.entries(commands)) { await page.evaluate(id => XP.cardGames.launch(id, { seed: 42 }), id); const win = page.locator('[data-window-id="' + id + '"]'); await expect(win.locator('.card-game-toolbar')).toHaveCount(0); await expect(win.locator('.card-game-menu .app-menu-button').first()).toHaveText('游戏(G)'); await win.locator('.card-game-menu .app-menu-button').first().click(); const menu = await page.locator('#context-menu').innerText(); for (const label of labels) expect(menu).toContain(label); await page.keyboard.press('Escape'); await win.locator('.win-close').click(); }
});

async function handSelectEnter(page, win) { for (let i = 0; i < 3; i++) await win.locator('.card-hearts-hand [data-card-index="' + i + '"]').click(); await page.keyboard.press('Enter'); }

