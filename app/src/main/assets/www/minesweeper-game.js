/* XP Minesweeper remake. Menus, artwork and sounds use the supplied winmine PE resources;
 * game rules are a new JavaScript implementation, not recovered original source code. */
(function () {
  'use strict';
  const XP = window.XP;
  const t = (zh, en) => XP.t(zh, en);
  const element = (tag, cls, text) => { const e = document.createElement(tag); e.className = cls || ''; if (text !== undefined) e.textContent = text; return e; };
  const button = (text, action, cls = '') => { const b = element('button', 'xp-button ' + cls, text); b.type = 'button'; b.addEventListener('click', action); return b; };
  const levels = [[9, 9, 10, '初级', 'Beginner'], [16, 16, 40, '中级', 'Intermediate'], [16, 30, 99, '高级', 'Expert']];
  const resource = 'assets/sysgame/minesweeper/';
  function launch() {
    const old = XP.getWindow('minesweeper'); if (old) { old.focus(); return old; }
    const saved = XP.getSetting('minesweeperLevel', [9, 9, 10]);
    let model = new XP.MinesweeperModel(...(Array.isArray(saved) ? saved : [9, 9, 10]));
    let win, timer = null, startTime = 0, seconds = 0, flagMode = false, recorded = false, focused = 0;
    let questions = XP.getSetting('minesweeperQuestions', true), color = XP.getSetting('minesweeperColor', true), sound = XP.getSetting('minesweeperSound', false);
    let chordIndex = null, suppressClickUntil = 0;
    const audio = new Set();
    const box = element('div', 'xp-app app-minesweeper sysgame-minesweeper'); box.tabIndex = 0;
    const menu = element('div', 'app-menubar');
    const counter = element('div', 'app-mine-counter sysgame-digits'), clock = element('div', 'app-mine-counter sysgame-digits');
    const face = button('🙂', () => reset(), 'app-mine-face sysgame-face'); face.setAttribute('aria-label', t('开局', 'New game'));
    const header = element('div', 'app-mine-header'); header.append(counter, face, clock);
    const grid = element('div', 'app-mine-grid'); grid.setAttribute('role', 'grid'); grid.setAttribute('aria-label', t('扫雷雷区', 'Minefield'));
    const panel = element('div', 'app-mine-panel'); panel.append(header, grid);
    const announcement = element('div', 'mine-announcement'); announcement.setAttribute('role', 'status'); announcement.setAttribute('aria-live', 'polite');
    box.append(menu, panel, announcement);
    const message = (title, text) => XP.dialog({ title, message: text, icon: 'minesweeper' });
    function play(id) {
      if (!sound) return;
      const clip = new Audio(resource + 'WAVE-' + id + '-2052.wav'); audio.add(clip);
      const release = () => audio.delete(clip); clip.addEventListener('ended', release, { once: true }); clip.addEventListener('error', release, { once: true });
      clip.play().catch(release);
    }
    function menuButton(label, items) {
      const b = button(label, () => { const r = b.getBoundingClientRect(); XP.showContextMenu(r.left, r.bottom, items()); }, 'app-menu-button');
      menu.append(b);
    }
    function choose(rows, cols, mines) {
      model = new XP.MinesweeperModel(rows, cols, mines); XP.saveSetting('minesweeperLevel', [model.rows, model.cols, model.mines]); reset(false);
    }
    function custom() {
      const content = element('form', 'xp-app mine-custom'), fields = []; content.noValidate = true;
      for (const [label, value, min, max] of [[t('高度（9–24）', 'Height (9–24)'), model.rows, 9, 24], [t('宽度（9–30）', 'Width (9–30)'), model.cols, 9, 30], [t('雷数', 'Mines'), model.mines, 10, Math.min(999, (model.rows - 1) * (model.cols - 1))]]) {
        const row = element('label', 'mine-custom-row', label), input = element('input', 'xp-input'); input.type = 'number'; input.min = min; input.max = max; input.value = value; row.append(input); fields.push(input); content.append(row);
      }
      const range = element('p', 'mine-custom-range'); content.append(range);
      const updateRange = () => { const r = Math.min(24, Math.max(9, Math.trunc(Number(fields[0].value) || 9))), c = Math.min(30, Math.max(9, Math.trunc(Number(fields[1].value) || 9))), max = Math.min(999, (r - 1) * (c - 1)); fields[2].max = max; range.textContent = t('雷数范围：10–', 'Mine range: 10–') + max; };
      fields[0].addEventListener('input', updateRange); fields[1].addEventListener('input', updateRange); updateRange();
      let dialog; const actions = element('div', 'app-dialog-actions');
      const submit = () => {
        // GetDlgItemInt + helper 0x01003df6 in the supplied EXE clamps each value.
        const [r, c, m] = fields.map(f => Number(f.value)); dialog.close(); choose(r, c, m);
      };
      const ok = element('button', 'xp-button', t('确定', 'OK')); ok.type = 'submit';
      actions.append(ok, button(t('取消', 'Cancel'), () => dialog.close())); content.append(actions);
      content.addEventListener('submit', event => { event.preventDefault(); submit(); });
      dialog = XP.openWindow({ id: 'minesweeper-custom', title: t('自定义雷区', 'Custom Field'), icon: 'minesweeper', width: 310, height: 270, minWidth: 280, minHeight: 240, modal: true, resizable: false, content });
    }
    function readBest() {
      const saved = XP.getSetting('minesweeperBest', {}), best = {};
      for (const [r, c, m] of levels) {
        const key = [r, c, m].join('-'), entry = saved && saved[key], value = typeof entry === 'number' ? entry : entry?.seconds;
        best[key] = { seconds: Number.isFinite(value) ? Math.min(999, Math.max(0, Math.floor(value))) : 999, name: typeof entry?.name === 'string' && entry.name.trim() ? entry.name.slice(0, 32) : t('匿名', 'Anonymous') };
      }
      return best;
    }
    function bestTimes() {
      const content = element('div', 'xp-app mine-best-times'), table = element('div', 'mine-best-table'); content.append(table);
      function renderTimes() {
        const best = readBest(); table.replaceChildren();
        for (const [r, c, m, zh, en] of levels) {
          const entry = best[[r, c, m].join('-')], row = element('div', 'mine-best-row');
          row.append(element('span', '', t(zh, en) + ':'), element('span', '', entry.seconds + t(' 秒', ' seconds')), element('span', 'mine-best-name', entry.name)); table.append(row);
        }
      }
      let dialog; const actions = element('div', 'app-dialog-actions');
      actions.append(button(t('重新计分(R)', 'Reset Scores'), () => { XP.saveSetting('minesweeperBest', {}); renderTimes(); }), button(t('确定', 'OK'), () => dialog.close())); content.append(actions); renderTimes();
      dialog = XP.openWindow({ id: 'minesweeper-best', title: t('扫雷英雄榜', 'Fastest Mine Sweepers'), icon: 'minesweeper', width: 370, height: 240, minWidth: 300, minHeight: 210, modal: true, resizable: false, content });
    }
    function recordBest() {
      if (recorded) return; recorded = true;
      const level = levels.find(([r, c, m]) => model.rows === r && model.cols === c && model.mines === m); if (!level) return;
      const key = level.slice(0, 3).join('-'), best = readBest(); if (seconds >= best[key].seconds) return;
      const result = { seconds, name: t('匿名', 'Anonymous') }; best[key] = result; XP.saveSetting('minesweeperBest', best);
      const content = element('form', 'xp-app mine-record'); content.append(element('p', '', t('已破' + level[3] + '记录。请留尊姓大名。', 'You have the fastest time for ' + level[4] + '. Please enter your name.')));
      const field = element('input', 'xp-input'); field.maxLength = 32; field.value = result.name; field.setAttribute('aria-label', t('姓名', 'Name')); content.append(field);
      let dialog; const submit = () => { const current = readBest(); if (current[key].seconds === result.seconds) { current[key].name = field.value.trim().slice(0, 32) || t('匿名', 'Anonymous'); XP.saveSetting('minesweeperBest', current); } dialog.close(); bestTimes(); };
      const actions = element('div', 'app-dialog-actions'); actions.append(button(t('确定', 'OK'), submit)); content.append(actions);
      content.addEventListener('submit', event => { event.preventDefault(); submit(); });
      dialog = XP.openWindow({ id: 'minesweeper-record', title: t('扫雷', 'Minesweeper'), icon: 'minesweeper', width: 370, height: 220, minWidth: 300, minHeight: 200, modal: true, resizable: false, content });
      field.focus(); field.select();
    }
    const helpSections = () => [
      [t('游戏规则', 'Rules'), t('翻开所有非地雷格即可获胜。数字表示周围八格的雷数。第一格不会触雷，但可能显示数字；周围八格并非必定安全。', 'Reveal every safe square to win. Each number counts mines in the eight neighboring squares. The first square is safe, but it can show a number; its neighbors are not guaranteed safe.')],
      [t('标记与展开', 'Marks and chording'), t('右键或双指轻点依次标记旗帜、问号、空白；关闭“标记(?)”后跳过问号。双击已翻开的数字，或同时按下左右键再松开，旗数匹配时展开周围；错误旗帜会触雷。单击已翻开的数字不展开。', 'Right-click or two-finger tap cycles flag, question mark and clear. Turn off Marks (?) to skip question marks. Double-click an open number, or press both mouse buttons then release, to reveal its neighbors when the flag count matches. Incorrect flags can explode a mine. A single click on an open number does not chord.')],
      [t('键盘与触控', 'Keyboard and touch'), t('方向键移动，空格翻开，F 插旗，Enter 展开数字，F2 开局，F1 打开帮助。触屏可在“游戏”菜单启用“触控插旗模式”，单指点击即可插旗；关闭后恢复翻开。', 'Arrows move, Space reveals, F flags, Enter chords, F2 starts a new game and F1 opens help. Touch users can enable Touch flag mode in the Game menu to mark squares with a single tap; disable it to reveal again.')],
      [t('设置与英雄榜', 'Options and best times'), t('颜色切换使用原版彩色/黑白图块；声音控制计时与胜负声音。英雄榜记录初级、中级、高级最快时间及姓名，自定义雷区不参与。重新计分可清空纪录。', 'Color switches the original color/monochrome artwork. Sound controls timer and game-result audio. Best times store the fastest time and name for Beginner, Intermediate and Expert; custom fields do not qualify. Reset Scores clears the records.')]
    ];
    function help(search = false, usage = false) {
      XP.getWindow('minesweeper-help')?.close();
      const content = element('div', 'xp-app mine-help'), results = element('div', 'mine-help-results');
      const topics = usage ? [[t('使用帮助', 'Using Help'), t('在“目录”查看所有玩法主题，或用“查找帮助主题”按关键词筛选。关闭帮助窗口可回到原来的雷区；F2 始终开新局。', 'Use Contents for all topics or Search for Help on to filter by keyword. Close this help window to return to the same minefield. F2 starts a new game.')]] : helpSections();
      const renderHelp = query => { results.replaceChildren(); const matches = topics.filter(([title, text]) => (title + text).toLowerCase().includes(query.toLowerCase())); for (const [title, text] of matches) { results.append(element('h3', '', title), element('p', '', text)); } if (!matches.length) results.append(element('p', '', t('没有找到匹配主题。', 'No matching topics.'))); };
      if (search) { const field = element('input', 'xp-input'); field.type = 'search'; field.placeholder = t('输入帮助关键词', 'Search help'); field.setAttribute('aria-label', field.placeholder); field.addEventListener('input', () => renderHelp(field.value.trim())); content.append(field); }
      content.append(results); renderHelp('');
      return XP.openWindow({ id: 'minesweeper-help', title: t('扫雷帮助', 'Minesweeper Help'), icon: 'help', width: 540, height: 430, minWidth: 300, minHeight: 240, content });
    }
    menuButton(t('游戏(G)', 'Game'), () => [
      { label: t('开局(N)', 'New') + '  F2', action: () => reset() }, { separator: true },
      ...levels.map(([r, c, m, zh, en]) => ({ label: t(zh, en), checked: model.rows === r && model.cols === c && model.mines === m, action: () => choose(r, c, m) })),
      { label: t('自定义(C)…', 'Custom…'), checked: !levels.some(([r, c, m]) => model.rows === r && model.cols === c && model.mines === m), action: custom }, { separator: true },
      { label: t('标记(?)(M)', 'Marks (?)'), checked: questions, action: () => { questions = !questions; XP.saveSetting('minesweeperQuestions', questions); } },
      { label: t('颜色(L)', 'Color'), checked: color, action: () => { color = !color; XP.saveSetting('minesweeperColor', color); box.classList.toggle('mine-monochrome', !color); } },
      { label: t('声音(S)', 'Sound'), checked: sound, action: () => { sound = !sound; XP.saveSetting('minesweeperSound', sound); if (!sound) stopAudio(); } }, { separator: true },
      { label: t('扫雷英雄榜(T)…', 'Best Times…'), action: bestTimes }, { separator: true },
      { label: t('退出(X)', 'Exit'), action: () => win.close() }, { separator: true },
      { label: t('触控插旗模式', 'Touch flag mode'), checked: flagMode, action: () => { flagMode = !flagMode; box.dataset.flagMode = String(flagMode); } }
    ]);
    menuButton(t('帮助(H)', 'Help'), () => [
      { label: t('目录(C)', 'Contents') + '  F1', action: () => help() },
      { label: t('查找帮助主题(S)…', 'Search for Help on…'), action: () => help(true) },
      { label: t('使用帮助(H)', 'Using Help'), action: () => help(false, true) }, { separator: true },
      { label: t('关于扫雷(A)…', 'About Minesweeper…'), action: () => message(t('关于扫雷', 'About Minesweeper'), t('扫雷\n原版署名：Robert Donner 与 Curt Johnson。\n本版使用所提供 EXE 中的菜单、图块及声音资源，以 JavaScript 重新实现游戏；不运行 EXE，也不声称恢复了原版 C 源码。', 'Minesweeper\nOriginal credits: Robert Donner and Curt Johnson.\nThis remake uses menu, bitmap and sound resources from the supplied EXE with newly implemented JavaScript rules. It does not execute the EXE or recover the original C source.')) }
    ]);
    function digits(node, number) {
      const text = number < 0 ? '-' + String(Math.min(99, Math.abs(number))).padStart(2, '0') : String(Math.min(999, number)).padStart(3, '0');
      node.setAttribute('aria-label', text); node.dataset.value = text; node.replaceChildren();
      for (const char of text) { const digit = element('span', 'mine-digit', char); digit.style.setProperty('--digit-frame', char === '-' ? 1 : 11 - Number(char)); node.append(digit); }
    }
    function layout() {
      if (!grid.isConnected) return;
      const size = Math.max(16, Math.floor(Math.min(grid.clientWidth / model.cols, grid.clientHeight / model.rows)));
      grid.style.setProperty('--mine-cell-size', size + 'px'); grid.style.setProperty('--mine-cell-font-size', Math.max(12, Math.floor(size * .72)) + 'px');
    }
    const resize = new ResizeObserver(layout); resize.observe(grid);
    function startTimer() {
      if (timer || !model.started) return;
      if (seconds === 0) { seconds = 1; digits(clock, seconds); play(432); }
      if (model.ended) return;
      startTime = performance.now(); timer = setInterval(() => { const next = Math.min(999, 1 + Math.floor((performance.now() - startTime) / 1000)); if (next !== seconds) { seconds = next; digits(clock, seconds); play(432); } }, 250);
    }
    function stopAudio() { for (const clip of audio) { clip.pause(); clip.currentTime = 0; } audio.clear(); }
    function cleanup() { clearInterval(timer); timer = null; stopAudio(); resize.disconnect(); document.removeEventListener('visibilitychange', pauseFace); }
    function pauseFace() { face.dataset.face = model.ended ? model.won ? '1' : '2' : '4'; }
    document.addEventListener('visibilitychange', pauseFace);
    function render() {
      grid.style.gridTemplateColumns = `repeat(${model.cols}, var(--mine-cell-size))`; grid.style.gridAutoRows = 'var(--mine-cell-size)';
      grid.setAttribute('aria-rowcount', model.rows); grid.setAttribute('aria-colcount', model.cols);
      if (grid.childElementCount !== model.cells.length) {
        grid.replaceChildren();
        model.cells.forEach((_, index) => {
          const cell = button('', event => { if (event.detail > 1 || performance.now() < suppressClickUntil) return; if (flagMode) act(index, 'mark'); else if (!model.cells[index].open) act(index, 'reveal'); }, 'app-mine-cell');
          cell.dataset.index = index; cell.setAttribute('role', 'gridcell');
          cell.addEventListener('contextmenu', event => { event.preventDefault(); if (performance.now() >= suppressClickUntil) act(index, 'mark'); });
          cell.addEventListener('dblclick', event => { event.preventDefault(); if (performance.now() >= suppressClickUntil) act(index, 'chord'); });
          cell.addEventListener('focus', () => { focused = index; });
          cell.addEventListener('pointerdown', event => { if (model.ended) return; if (event.buttons === 3 && model.cells[index].open) { chordIndex = index; event.preventDefault(); suppressClickUntil = performance.now() + 300; } if (event.button === 0) face.dataset.face = '3'; });
          cell.addEventListener('pointerup', event => { if (chordIndex !== null) { const target = chordIndex; chordIndex = null; suppressClickUntil = performance.now() + 300; event.preventDefault(); act(target, 'chord'); } });
          grid.append(cell);
        });
      }
      model.cells.forEach((cell, index) => {
        const b = grid.children[index]; b.classList.toggle('open', cell.open); b.classList.toggle('exploded', cell.exploded); b.classList.toggle('wrong', cell.wrong);
        const text = cell.wrong ? '✕' : cell.open ? cell.mine ? '✹' : cell.count ? String(cell.count) : '' : cell.mark === 'flag' ? '⚑' : cell.mark === 'question' ? '?' : '';
        b.textContent = text; b.tabIndex = index === focused ? 0 : -1;
        const frame = cell.wrong ? 4 : cell.exploded ? 3 : cell.open ? cell.mine ? 5 : cell.count ? 15 - cell.count : 15 : cell.mark === 'flag' ? 1 : cell.mark === 'question' ? 2 : 0;
        b.style.setProperty('--tile-frame', frame); if (cell.open && cell.count && !cell.mine) b.dataset.number = cell.count; else delete b.dataset.number;
        b.setAttribute('aria-label', t('第 ', 'Row ') + (Math.floor(index / model.cols) + 1) + t(' 行，第 ', ', column ') + (index % model.cols + 1) + t(' 列：', ': ') + (cell.open ? cell.mine ? t('地雷', 'mine') : cell.count || t('空白', 'empty') : cell.mark === 'flag' ? t('已标记', 'flagged') : cell.mark === 'question' ? t('问号', 'question mark') : t('未翻开', 'unopened')));
      });
      digits(counter, model.mines - model.flags); digits(clock, seconds); pauseFace(); box.dataset.gameState = model.ended ? model.won ? 'won' : 'lost' : model.started ? 'playing' : 'ready';
      if (model.ended) {
        clearInterval(timer); timer = null;
        announcement.textContent = model.won ? t('恭喜！用时 ', 'You won in ') + seconds + t(' 秒。', ' seconds.') : t('踩到地雷！点击笑脸重新开始。', 'You hit a mine! Click the face to restart.');
        face.title = announcement.textContent;
        if (model.won) recordBest();
      }
      layout();
    }
    function act(index, action) {
      const ended = model.ended, changed = action === 'mark' ? model.mark(index, questions) : action === 'chord' ? model.chord(index) : model.reveal(index);
      if (!changed) { pauseFace(); return; } startTimer(); render(); if (!ended && model.ended) play(model.won ? 433 : 434);
    }
    function reset(recreate = true) {
      clearInterval(timer); timer = null; seconds = 0; recorded = false; focused = 0; chordIndex = null; suppressClickUntil = 0; stopAudio();
      if (recreate) model = new XP.MinesweeperModel(model.rows, model.cols, model.mines);
      grid.scrollLeft = grid.scrollTop = 0; announcement.textContent = ''; face.title = t('开局', 'New game'); render();
    }
    box.addEventListener('pointerup', pauseFace); box.addEventListener('pointercancel', () => { chordIndex = null; pauseFace(); });
    box.addEventListener('keydown', event => {
      if (event.target.matches('input')) return;
      if (event.key === 'F2') { event.preventDefault(); reset(); return; }
      if (event.key === 'F1') { event.preventDefault(); help(); return; }
      if (event.target !== box && !event.target.closest('.app-mine-grid')) return;
      const delta = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -model.cols, ArrowDown: model.cols }[event.key];
      if (delta !== undefined) { event.preventDefault(); const row = Math.floor(focused / model.cols), col = focused % model.cols; if (event.key === 'ArrowLeft' && col === 0 || event.key === 'ArrowRight' && col === model.cols - 1 || event.key === 'ArrowUp' && row === 0 || event.key === 'ArrowDown' && row === model.rows - 1) return; grid.children[focused].tabIndex = -1; focused += delta; grid.children[focused].tabIndex = 0; grid.children[focused].focus(); }
      else if ([' ', 'Enter', 'f', 'F'].includes(event.key)) { event.preventDefault(); act(focused, event.key.toLowerCase() === 'f' ? 'mark' : event.key === 'Enter' && model.cells[focused].open ? 'chord' : 'reveal'); }
    });
    win = XP.openWindow({ id: 'minesweeper', title: t('扫雷', 'Minesweeper'), icon: 'minesweeper', width: 340, height: 450, minWidth: 300, minHeight: 240, content: box, onClose: cleanup });
    box.classList.toggle('mine-monochrome', !color); box.dataset.flagMode = 'false'; reset(false); win.maximize(); return win;
  }
  XP.minesweeperGame = { launch };
})();
