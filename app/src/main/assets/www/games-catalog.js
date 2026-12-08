(function () {
  'use strict';
  const XP = window.XP;
  const games = [
    ['minesweeper', '扫雷', 'Minesweeper', '运用数字推理，找出雷区中的安全方格。', 'Use number clues to uncover every safe square.'],
    ['solitaire', '纸牌', 'Solitaire', '按红黑交替整理牌列，将四种花色归位。', 'Build alternating-color columns and four suit foundations.'],
    ['freecell', '空当接龙', 'FreeCell', '利用四个空当，解开所有明牌。', 'Use four free cells to solve an open deal.'],
    ['hearts', '红心大战', 'Hearts', '与三位对手比赛，避开红心与黑桃皇后。', 'Face three opponents and avoid hearts and the queen of spades.'],
    ['spider', '蜘蛛纸牌', 'Spider Solitaire', '完成八组从 K 到 A 的同花顺序。', 'Complete eight same-suit runs from King to Ace.'],
    ['pinball', '三维弹球', '3D Pinball', '发射弹球，控制挡板，挑战最高分。', 'Launch the ball and work the flippers for a high score.']
  ];
  function launch() {
    const previous = XP.getWindow('games'); if (previous) { previous.focus(); return previous; }
    const box = document.createElement('div'); box.className = 'xp-app games-catalog';
    const heading = document.createElement('div'); heading.className = 'games-heading'; heading.textContent = XP.t('游戏', 'Games'); box.append(heading);
    const list = document.createElement('div'); list.className = 'games-list';
    for (const [id, zh, en, descriptionZh, descriptionEn] of games) {
      const button = document.createElement('button'); button.type = 'button'; button.className = 'games-entry'; button.dataset.game = id;
      const icon = document.createElement('img'); icon.src = XP.icon(id); icon.alt = ''; icon.draggable = false;
      const copy = document.createElement('span'), title = document.createElement('strong'), description = document.createElement('span');
      title.textContent = XP.t(zh, en); description.textContent = XP.t(descriptionZh, descriptionEn); copy.append(title, description); button.append(icon, copy);
      button.addEventListener('click', () => XP.launch(id)); list.append(button);
    }
    box.append(list); return XP.openWindow({ id: 'games', title: XP.t('游戏', 'Games'), icon: 'minesweeper', width: 590, height: 440, minWidth: 320, minHeight: 260, content: box });
  }
  XP.gamesCatalog = { launch, games };
  XP.extraPrograms = XP.extraPrograms || [];
  XP.extraPrograms.push({ label: () => XP.t('游戏', 'Games'), icon: 'minesweeper', app: 'games' });
})();
