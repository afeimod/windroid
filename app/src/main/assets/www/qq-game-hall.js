/* Local QQ Game Hall: screenshot-led layout; no network or texture-repeat backgrounds. */
(() => {
  'use strict';
  const XP = window.XP;
  if (!XP) return;
  const ASSET = 'assets/qq2009/';
  // Cropped from the original QQ Game title bar in the user's supplied screenshot.
  const ICON = 'assets/qq-game-hall/qq-games-logo.png';
  const GAME_ICONS={landlord:'assets/qq-game-hall/game-landlord.svg',mahjong:'assets/qq-game-hall/game-mahjong.svg',upgrade:'assets/qq-game-hall/game-upgrade.svg',chess:'assets/qq-game-hall/game-chess.svg'};
  const ROLE_ICONS={landlord:'assets/qq-game-hall/role-landlord.svg',farmer:'assets/qq-game-hall/role-farmer.svg'};
  const SUITS = ['♠', '♥', '♦', '♣'];
  const NAMES = ['天空', '好心情', '玉诚', '飞鹰', '子龙', '随缘', '山人', '本尊', '金木', '春草', '千里马', '老大爷', '腾玉', '荷', '明', '新朋友', '北斗', '龙落', '一叶知秋', '小企鹅', '清风', '海蓝', '夜猫子', '花开', '向日葵', '阿飞', '牌友', '小Q', '追风', '云朵'];
  const PROFILE_AVATAR_IDS = {penguin:1,sunflower:174,leaf:175,violet:176,cat:177,bear:178,moon:179,fox:180,rabbit:181,rose:182,star:183,panda:184,'🐧':1,'🌻':174,'🍂':175,'🌸':182,'🐱':177,'🐻':178,'🌙':179,'🦊':180,'🐰':181,'🐼':184,'⭐':183};
  const BOT_AVATAR_IDS = [1,10,100,101,102,103,104,105,11,113,114,115,116,117,12,13,14,15,16,17,18,181,182,183,184,185,186,187,188,189,19,190,191,192,193,194,195,196,197,198,199,20,2,200,201,21,22,23,24,25,26,27,28,29,3,30,31,32,33,34,35,36,37,38,39,4,40,41,42,43,44,45,46,47,48,49,5,50,51,53,52,54,55,56,57,58,6,59,60,61,64,62,63,66,65,67,68,69,7,70,71,72,73,74,75,76,77,78,79,80,81,8,82,83,84,85,86,87,89,88,9,90,92,91,93,94,95,96,97,98,99];
  function portrait(value) {
    if (typeof value === 'string' && value.startsWith('data:image/')) return value;
    const named=PROFILE_AVATAR_IDS[value];
    const match=typeof value==='string'?value.match(/^(\d+)\.png$/i):null;
    const id=named||Number(match?.[1])||1;
    return `${ASSET}avatars/${id}.png`;
  }
  const BOTS = Array.from({ length: 360 }, (_, i) => ({
    id: `local-bot-${i + 1}`, name: `${NAMES[i % NAMES.length]}${String(Math.floor(i / NAMES.length) + 1).padStart(2, '0')}`,
    avatar: `${ASSET}avatars/${BOT_AVATAR_IDS[(i * 37) % BOT_AVATAR_IDS.length]}.png`, score: (i * 137 + 390) % 50000, level: ['包身工', '知县', '巡抚', '丞相', '帝王'][i % 5], local: true
  }));
  const ROOMS = [
    ...Array.from({ length: 3 }, (_, i) => ({ id: `fair-${i + 1}`, name: `防作弊房间${i + 1}`, category: '普通防作弊场', base: 3, index: i })),
    ...Array.from({ length: 24 }, (_, i) => ({ id: `normal-${i + 1}`, name: `普通场${i + 1}`, category: '普通场', base: 3, index: i + 3 }))
  ];
  const DOUZHU_SOUND_SOURCE='https://m.sc.chinaz.com/tag_yinxiao/doudizhu.html';
  const DOUZHU_SOUNDS={bid:'assets/qq-game-hall/audio/bid-landlord.mp3',decline:'assets/qq-game-hall/audio/pass.mp3',rocket:'assets/qq-game-hall/audio/rocket.mp3',win:'assets/qq-game-hall/audio/win.mp3',lose:'assets/qq-game-hall/audio/lose.mp3',shuffle:'assets/qq-game-hall/audio/shuffle.mp3',background:'assets/qq-game-hall/audio/background.mp3'};
  const GAME_CATALOG=[
    {id:'landlord',name:'斗地主',status:'本地可玩'},
    {id:'mahjong',name:'麻将',status:'即将加入'},
    {id:'upgrade',name:'升级',status:'即将加入'},
    {id:'chess',name:'中国象棋',status:'即将加入'}
  ];
  const recordsKey = 'winoid.qqgame.landlord.records.v1';
  const progressKey = 'winoid.qqgame.landlord.progress.v1';
  function audioEngine() {
    let effects=localStorage.getItem('winoid.qqgame.soundEffects')!=='false';
    let background=null, audioContext=null;const cache=new Map();
    function tinyTick(kind){
      try{
        const C=window.AudioContext||window.webkitAudioContext;if(!C)return;
        if(!audioContext)audioContext=new C();
        if(audioContext.state==='suspended')audioContext.resume().catch(()=>{});
        const now=audioContext.currentTime,tones=kind==='select'?[880]:kind==='play'?[590]:kind==='pass'?[390]:kind==='bomb'?[740,520]:[660];
        tones.forEach((frequency,index)=>{
          const start=now+index*.085,o=audioContext.createOscillator(),g=audioContext.createGain();
          o.type='triangle';o.frequency.setValueAtTime(frequency,start);
          g.gain.setValueAtTime(.0001,start);g.gain.exponentialRampToValueAtTime(.12,start+.008);g.gain.exponentialRampToValueAtTime(.0001,start+.11);
          o.connect(g);g.connect(audioContext.destination);o.start(start);o.stop(start+.115);
        });
      }catch{}
    }
    function cue(kind='card'){
      if(!effects)return Promise.resolve();
      if(['card','select','play','bomb','pass'].includes(kind)){tinyTick(kind);return Promise.resolve();}
      const src=DOUZHU_SOUNDS[kind];if(!src)return Promise.resolve();let audio=cache.get(src);
      try{
        if(!audio){audio=new Audio(src);audio.preload='auto';audio.volume=.7;cache.set(src,audio);}
        audio.currentTime=0;
        return new Promise(resolve=>{
          let settled=false;const finish=()=>{if(settled)return;settled=true;clearTimeout(fallback);audio.removeEventListener('ended',finish);resolve();};
          const fallback=setTimeout(finish,Math.max(1200,((Number(audio.duration)||4)+.75)*1000));
          audio.addEventListener('ended',finish,{once:true});
          const p=audio.play();p?.catch(()=>{tinyTick(kind==='rocket'?'bomb':kind==='win'||kind==='lose'?'play':'card');finish();});
        });
      }catch{tinyTick(kind==='rocket'?'bomb':kind==='win'||kind==='lose'?'play':'card');return Promise.resolve();}
    }
    function toggleEffects(){effects=!effects;localStorage.setItem('winoid.qqgame.soundEffects',String(effects));return effects;}
    function toggleMusic(){
      if(background&&!background.paused){background.pause();background.currentTime=0;localStorage.setItem('winoid.qqgame.music','false');return false;}
      try{background=new Audio(DOUZHU_SOUNDS.background);background.loop=true;background.volume=.16;const play=background.play();play?.then(()=>localStorage.setItem('winoid.qqgame.music','true')).catch(()=>{});return true;}catch{return false;}
    }
    function close(){if(background){background.pause();background.currentTime=0;background=null;}for(const audio of cache.values()){audio.pause();audio.currentTime=0;}}
    return {cue,toggleEffects,toggleMusic,close,get effects(){return effects;},get music(){return !!background&&!background.paused;}};
  }
  let hallWindow = null, gameWindow = null, activeGame = null, hallMode = 'selection', activeRoom = null;

  function node(tag, cls = '', text) {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text !== undefined) el.textContent = text;
    return el;
  }
  function button(text, cls, action) {
    const el = node('button', cls, text); el.type = 'button';
    if (action) el.addEventListener('click', action);
    return el;
  }
  function image(src, cls = '', alt = '') {
    const el = node('img', cls); el.src = src; el.alt = alt; el.draggable = false;
    el.addEventListener('error', () => { if (!el.dataset.altCase && el.src.toLowerCase().endsWith('.png')) { el.dataset.altCase='1'; el.src=el.src.slice(0,-4)+'.PNG'; } else if (!el.dataset.fallback) { el.dataset.fallback='1'; el.src=ASSET+'avatars/1.png'; } });
    return el;
  }
  function read(key, fallback) { try { const value = JSON.parse(localStorage.getItem(key) || 'null'); return value === null ? fallback : value; } catch { return fallback; } }
  function save(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; } }
  function userProfile() {
    const profile = XP.qq2009?.readState?.()?.profile;
    return { name: String(profile?.name || '我的小世界').slice(0, 30), avatar: portrait(profile?.avatar) };
  }
  function roomValue(value) { return typeof value === 'string' ? ROOMS.find(room => room.id === value || room.name === value) || { ...ROOMS[0], name: value } : value?.id ? value : ROOMS[0]; }
  function roster(room) { const offset = (room.index || 0) * 13 % BOTS.length; return Array.from({ length: 60 }, (_, i) => BOTS[(offset + i) % BOTS.length]); }
  function rankText(card) { return ({ 11: 'J', 12: 'Q', 13: 'K', 14: 'A', 15: '2', 16: '小王', 17: '大王' })[card.rank] || String(card.rank); }
  function suitText(card) { return card.rank >= 16 ? '' : typeof card.suit === 'number' ? SUITS[card.suit] || '' : ({ s: '♠', h: '♥', d: '♦', c: '♣' }[card.suit] || card.suit || ''); }
  function cardLabel(card) { return String(card.label || suitText(card) + rankText(card)); }
  function cardNode(card, selectable = false, selected = false, action) {
    const el = selectable ? button('', 'qgl-hand-card', action) : node('div', 'qgl-card');
    el.classList.add('qgl-playing-card');
    const suit = suitText(card), isJoker=card.rank>=16;
    if (suit === '♥' || suit === '♦' || card.rank === 17) el.classList.add('red');
    if (isJoker) el.classList.add('joker',card.rank===17?'joker-big':'joker-small');
    el.dataset.cardId = String(card.id); el.dataset.rank = String(card.rank); el.dataset.suit = String(card.suit);
    el.setAttribute('aria-label', cardLabel(card));
    if (selectable) el.setAttribute('aria-pressed', String(selected));
    el.classList.toggle('selected', selected);
    if(isJoker){
      const corner=node('span','qgl-card-corner qgl-joker-corner');corner.setAttribute('aria-hidden','true');corner.append(node('i','qgl-joker-mark'));
      const art=node('img','qgl-joker-art');art.src=`assets/qq-game-hall/cards/${card.rank===17?'joker-big':'joker-small'}.svg`;art.alt='';art.draggable=false;
      el.append(corner,art);
    }else{
      const corner = node('span', 'qgl-card-corner'); corner.append(node('b', '', rankText(card)), node('span', '', suit));
      el.append(corner, node('span', 'qgl-card-suit', suit));
    }
    return el;
  }
  function dialog(title, content, id = 'qqgame-dialog') {
    XP.getWindow?.(id)?.close();
    return XP.openWindow({ id, title, icon: ICON, width: 490, height: 370, minWidth: 320, minHeight: 250, windowClass: 'qgh-dialog-window', content });
  }
  function showRules() {
    const box = node('div', 'qgh-dialog-body');
    box.append(node('h2', '', '斗地主游戏规则'), node('p', '', '本地标准三人斗地主。一副牌54张，三家各17张，剩余3张底牌归地主。叫分为1、2、3分或不叫，最高叫分者为地主。'), node('p', '', '可出单张、对子、三张、三带一、三带二、顺子、连对、飞机及其带牌、四带二、炸弹和王炸。顺子不能含2和大小王。跟牌需同型同长度且点数更大；炸弹压普通牌，王炸最大。'), node('p', '', '两家连续不出后，由最后出牌者领出。任意玩家出完手牌结束，地主与两位农民按阵营结算。提示、托管和机器人均调用同一规则模型。'), node('p', 'qgh-offline-note', '大厅人数、玩家、积分和道具都是本机模拟数据；没有联网、付费或真实玩家匹配。'));
    return dialog('游戏规则', box, 'qqgame-rules');
  }
  function showTasks() {
    const progress = read(progressKey, { played: 0, wins: 0, claimed: false });
    const box = node('div', 'qgh-dialog-body');
    const status = node('p', '', `完成对局：${Number(progress.played) || 0}　获胜：${Number(progress.wins) || 0}`);
    box.append(node('h2', '', '本地任务'), status, node('p', '', '任务：完成一次机器人对局。完成后可领取本机体验奖励，不涉及真实欢乐豆或充值。'));
    const claim = button(progress.claimed ? '体验奖励已领取' : '领取体验奖励', 'qgh-action', () => { progress.claimed = true; save(progressKey, progress); claim.textContent = '体验奖励已领取'; claim.disabled = true; });
    claim.disabled = progress.claimed || !(progress.played > 0); box.append(claim);
    return dialog('任务中心', box, 'qqgame-tasks');
  }
  function showRecords() {
    const box = node('div', 'qgh-dialog-body'), records = read(recordsKey, []);
    box.append(node('h2', '', '本地牌局记录'));
    if (!Array.isArray(records) || !records.length) box.append(node('p', '', '尚无已完成对局。完成一局后在这里显示。'));
    else for (const record of records.slice(-30).reverse()) box.append(node('p', 'qgh-record', `${new Date(record.time).toLocaleString()}　${record.room}　${record.result}　${record.score > 0 ? '+' : ''}${record.score} 分`));
    return dialog('牌局记录', box, 'qqgame-records');
  }
  function inviteBots(room, onInvite) {
    const box = node('div', 'qgh-dialog-body'); box.append(node('h2', '', '邀请本地机器人'), node('p', 'qgh-offline-note', '点击头像邀请到本机桌位。所有玩家均为本地机器人。'));
    const list = node('div', 'qgh-invite-list');
    for (const bot of roster(room).slice(0, 24)) {
      const row = button('', 'qgh-invite-bot', () => { onInvite(bot); win.close(); });
      row.append(image(bot.avatar, '', ''), node('span', '', bot.name), node('small', '', '本地机器人')); list.append(row);
    }
    box.append(list); const win = dialog('邀请好友', box, 'qqgame-invite'); return win;
  }

  function launch() {
    const old = XP.getWindow?.('qq-game-hall'); if (old) { old.focus(); return old; }
    const profile = userProfile(), root = node('div', 'qq-game-hall');
    const header = node('header', 'qgh-header');
    header.append(image(ICON, 'qgh-brand-icon'), image(profile.avatar, 'qgh-avatar'), node('div', 'qgh-header-game', 'QQ游戏大厅'));
    const details = node('div', 'qgh-profile-copy');
    details.append(node('strong', '', profile.name), node('small', '', 'QQ游戏大厅 · 首款本地游戏：斗地主'), node('div', 'qgh-user-stats', '本地机器人 360　更多游戏持续加入'));
    const tools = node('nav', 'qgh-header-tools');
    tools.append(button('帮助', '', showRules), button('设置', '', () => showHallSettings())); header.append(details, tools);
    const tabs = node('nav', 'qgh-nav');
    const gamesTab = button('游戏大厅', 'active', () => showGameCatalog());
    const selectionTab = button('斗地主场次', '', () => showSelection());
    tabs.append(gamesTab, selectionTab);
    const content = node('div', 'qgh-content'); root.append(header, tabs, content);
    let closed = false, selectedTable = 0, messages = [], ruleMode = '游戏规则';
    const win = XP.openWindow({ id: 'qq-game-hall', title: 'QQ游戏大厅', icon: ICON, width: 1160, height: 760, minWidth: 760, minHeight: 500, windowClass: 'qgh-window', content: root, onClose() { closed = true; if (hallWindow === win) hallWindow = null; } });
    hallWindow = win;
    function showHallSettings() {
      const box = node('div', 'qgh-dialog-body'); box.append(node('h2', '', '大厅设置'));
      const effects=node('input');effects.type='checkbox';effects.checked=localStorage.getItem('winoid.qqgame.soundEffects')!=='false';
      const effectsLabel=node('label','qgh-option');effectsLabel.append(effects,document.createTextNode('斗地主游戏音效'));
      const music=node('input');music.type='checkbox';music.checked=localStorage.getItem('winoid.qqgame.music')==='true';
      const musicLabel=node('label','qgh-option');musicLabel.append(music,document.createTextNode('斗地主背景音乐'));
      const saveButton = button('保存', 'qgh-action', () => { localStorage.setItem('winoid.qqgame.soundEffects',String(effects.checked));localStorage.setItem('winoid.qqgame.music',String(music.checked)); settings.close(); });
      const source=node('a','qgh-audio-source','音效来源：站长素材·斗地主');source.href=DOUZHU_SOUND_SOURCE;source.target='_blank';source.rel='noopener noreferrer';
      box.append(effectsLabel,musicLabel,source,node('p', 'qgh-offline-note', '斗地主采用本地下载的斗地主专用音效；大厅目录可继续添加其他游戏。'), saveButton);
      const settings = dialog('设置', box, 'qqgame-settings');
    }
    function showGameCatalog() {
      if(closed)return;hallMode='games';activeRoom=null;tabs.replaceChildren(gamesTab,selectionTab);gamesTab.classList.add('active');selectionTab.classList.remove('active');content.replaceChildren();
      const page=node('main','qgh-games-page'),heading=node('header','qgh-games-heading');heading.append(node('h1','','QQ游戏大厅'),node('p','','经典游戏，本地机器人体验 · 目前开放斗地主'));
      const grid=node('section','qgh-games-grid');
      const choices=GAME_CATALOG.map(game=>({id:game.id,name:game.name,status:game.status,icon:GAME_ICONS[game.id]||ICON,action:game.id==='landlord'?()=>showSelection():null}));
      for(const game of choices){const card=button('',`qgh-game-card${game.action?' playable':''}`,game.action||(()=>dialog('游戏暂未开放',node('div','qgh-dialog-body',`${game.name}将在后续版本加入。`),'qqgame-coming-soon')));card.append(image(game.icon),node('strong','',game.name),node('small','',game.status));grid.append(card);}
      page.append(heading,grid,node('p','qgh-offline-note','大厅与斗地主当前均为本地单机体验；其他游戏将按独立模块陆续加入。'));content.append(page);
    }
    function setTabs(room) {
      tabs.replaceChildren(gamesTab,selectionTab);gamesTab.classList.remove('active');selectionTab.classList.toggle('active',!room);
      if (room) { const tab = button(`${room.name}　×`, 'active', event => { if (event.offsetX > tab.offsetWidth - 25) showSelection(); else showRoom(room); }); tabs.append(tab); }
    }
    function showSelection() {
      if (closed) return; hallMode = 'selection'; activeRoom = null; setTabs(null); content.replaceChildren();
      const tree = node('aside', 'qgh-tree');
      const welcome = node('div', 'qgh-welcome'); welcome.append(node('span', '', '斗地主 · 场次选择'), button('快速开始', 'qgh-orange', () => showRoom(ROOMS[0]))); tree.append(welcome);
      tree.append(button('斗地主游戏规则与本地帮助', 'qgh-help-link', showRules));
      for (const category of ['普通防作弊场', '普通场']) {
        const branch = node('section', 'qgh-tree-branch'), heading = button(`▾　● ${category}（本地）`, 'qgh-tree-heading', () => branch.classList.toggle('collapsed'));
        branch.append(heading); const children = node('div', 'qgh-tree-children');
        for (const room of ROOMS.filter(item => item.category === category)) {
          const entry = button('', 'qgh-room', () => showRoom(room)); entry.dataset.roomId = room.id;
          entry.append(node('b', 'qgh-fair', '公平'), node('span', '', room.name), node('small', '', '(60 机器人)')); children.append(entry);
        }
        branch.append(children); tree.append(branch);
      }
      const rules = node('main', 'qgh-rules');
      const navigation = node('nav', 'qgh-rule-nav');
      for (const label of ['游戏规则', '棋牌福利', '限定形象秀等你来领', '个人信息安全及禁赌说明']) {
        const tab = button(label, label === ruleMode ? 'active' : '', () => { ruleMode = label; showSelection(); }); navigation.append(tab);
      }
      const article = node('article', 'qgh-rule-article');
      article.append(node('div', 'qgh-breadcrumb', '游戏规则说明　»　“斗地主角色版－我型我秀”　游戏规则　游戏下载　进入论坛'));
      if (ruleMode === '游戏规则') {
        article.append(node('h3', '', '蓝钻斗地主游戏特权（本地展示）'));
        const diamond = node('section', 'qgh-diamond');
        diamond.append(node('div', 'qgh-diamond-head', '蓝钻斗地主特权'), node('small', '', '本机体验界面 · 无充值、无真实蓝钻服务'));
        const privileges = node('div', 'qgh-diamond-body'); privileges.append(node('p', '', `你好，${profile.name}`), node('p', '', '登录本地大厅，完成机器人对局即可记录成绩。'), node('h3', '', '本地游戏体验'), node('p', '', '特权 1　快捷进入机器人房间'), node('p', '', '特权 2　提示、托管、牌局记录'), node('p', '', '特权 3　独立本地聊天与任务进度'));
        privileges.append(button('开始机器人对局', 'qgh-action', () => openLandlord(ROOMS[0]))); diamond.append(privileges); article.append(diamond);
        article.append(node('p', 'qgh-rules-summary', '一副牌54张，地主20张、农民17张。三人轮流叫分，出完手牌获胜。房间内的每个玩家都明确标为本地机器人。'));
      } else {
        article.append(node('h2', '', ruleMode), node('p', '', ruleMode === '个人信息安全及禁赌说明' ? '本地数据仅保存在当前设备。游戏没有真钱下注、充值或任何联网赌博功能。' : '本地任务、对局记录、头像和邀请机器人均可在本机使用。福利和形象秀仅作为经典大厅界面展示，不提供真实付费服务。'), button('任务中心', 'qgh-action', showTasks), button('查看牌局记录', 'qgh-action', showRecords));
      }
      rules.append(navigation, article); content.append(tree, rules);
    }
    function roomSide(room, bots) {
      const side = node('aside', 'qgh-room-side'), playerTabs = node('nav', 'qgh-player-tabs'); playerTabs.append(node('b', '', '房间'), node('span', '', '玩伴'));
      const heading = node('div', 'qgh-player-heading', '昵称　　　　　　级别　　积分');
      const players = node('div', 'qgh-player-list');
      const me = node('div', 'qgh-player-row me'); me.append(image(profile.avatar), node('span', '', profile.name), node('small', '', '包身工'), node('b', '', '0')); players.append(me);
      for (const bot of bots) { const row = node('div', 'qgh-player-row'); row.append(image(bot.avatar), node('span', '', bot.name), node('small', '', bot.level), node('b', '', String(bot.score))); row.title = '本地机器人'; players.append(row); }
      const log = node('div', 'qgh-system-log'); log.append(node('strong', '', '系统消息'), node('p', '', '欢迎来到本地QQ游戏大厅。所有桌位和玩家都是本机机器人，不连接网络。'), node('p', '', '选择桌位或点击“快速开始游戏”，与两名机器人进行一局斗地主。'));
      const chatForm = node('form', 'qgh-room-chat'), input = node('input'); input.placeholder = '输入房间消息…'; input.setAttribute('aria-label', '房间聊天'); input.maxLength = 300;
      const send = button('↵', '', null); send.type = 'submit'; chatForm.append(input, send);
      chatForm.addEventListener('submit', event => { event.preventDefault(); const text = input.value.trim(); if (!text) return; messages.push({ name: profile.name, text }); log.append(node('p', 'qgh-room-chat-message', `${profile.name}：${text}`)); input.value = ''; log.scrollTop = log.scrollHeight; });
      for (const item of messages) log.append(node('p', 'qgh-room-chat-message', `${item.name}：${item.text}`));
      side.append(playerTabs, heading, players, log, chatForm); return side;
    }
    function showRoom(room) {
      if (closed) return; room = roomValue(room); hallMode = 'room'; activeRoom = room; setTabs(room); content.replaceChildren();
      const page = node('div', 'qgh-room-page'), toolbar = node('nav', 'qgh-room-toolbar');
      toolbar.append(node('span', 'qgh-room-path', `斗地主　› ${room.category}　› ${room.name}`), button('快速开始游戏', 'qgh-orange', () => openLandlord({ room, bots: roster(room).slice(selectedTable * 3, selectedTable * 3 + 2) })), button('邀请好友', 'qgh-action', () => inviteBots(room, bot => { messages.push({ name: '系统', text: `已邀请本地机器人 ${bot.name} 到${selectedTable + 1}号桌。` }); showRoom(room); })), button('负分清零', '', () => { messages.push({ name: '系统', text: '本地大厅显示积分已重置。实际牌局历史不删除。' }); showRoom(room); }), button('更多功能 ▾', '', () => showHallSettings()));
      const region = node('div', 'qgh-room-region'), tableGrid = node('div', 'qgh-table-grid'), bots = roster(room);
      for (let index = 0; index < 20; index++) {
        const table = button('', `qgh-table${index === selectedTable ? ' selected' : ''}`, () => { selectedTable = index; tableGrid.querySelectorAll('.qgh-table').forEach(el => el.classList.toggle('selected', Number(el.dataset.table) === index)); });
        table.dataset.table = String(index); table.setAttribute('aria-label', `${index + 1}号桌，本地机器人三人`); table.title = '双击加入本地机器人牌桌';
        const wood = node('div', 'qgh-triangle-table'); wood.append(node('span', 'qgh-table-number', String(index + 1)), node('span', 'qgh-mini-cards', '▥ ▥ ▥'));
        for (let seat = 0; seat < 3; seat++) {
          const bot = bots[index * 3 + seat], occupant = node('span', `qgh-seat seat-${seat}`); occupant.append(image(bot.avatar), node('small', '', bot.name)); table.append(occupant);
        }
        table.append(wood); table.addEventListener('dblclick', () => openLandlord({ room, bots: bots.slice(index * 3, index * 3 + 2) })); tableGrid.append(table);
      }
      region.append(tableGrid, roomSide(room, bots)); page.append(toolbar, region); content.append(page);
    }
    showGameCatalog(); return win;
  }

  function openLandlord(options = {}) {
    const old = XP.getWindow?.('qq-landlord'); if (old) { old.focus(); return old; }
    const api = XP.landlordModel;
    if (!api?.create || !api.bid || !api.play || !api.pass || !api.hint || !api.aiTurn) {
      const box = node('div', 'qgh-dialog-body', '斗地主规则模型尚未加载，请重新打开大厅。'); return dialog('游戏组件未就绪', box, 'qqgame-model-error');
    }
    const room = roomValue(options.room || options), seed = options.seed === undefined ? Date.now() : options.seed;
    const opponents = Array.isArray(options.bots) && options.bots.length >= 2 ? options.bots.slice(0, 2) : roster(room).slice(0, 2);
    const profile = userProfile(), players = [{ ...profile, local: false }, opponents[0], opponents[1]];
    let state = api.create(seed), knownCards = new Map(), selected = new Set(), descending = true, auto = false, closed = false, aiTimer = null, clockTimer = null, dealTimer = null, pendingDealAction = null, deadline = Date.now() + 30000, recorded = false, previousRound = null, lastError = '', lastTurnKey = '', dealing = false;
    const sound = audioEngine();
    if(localStorage.getItem('winoid.qqgame.music')!=='false')sound.toggleMusic();
    for (const card of [...state.hands.flat(), ...state.kitty]) knownCards.set(card.id, card);
    activeGame = { room, players, state, auto: false };
    const root = node('div', 'qgh-landlord'), main = node('main', 'qgl-main'), side = node('aside', 'qgl-side');
    const top = node('header', 'qgl-top'); top.append(node('strong', '', 'QQ游戏大厅 · 斗地主'), node('span', '', `${room.name} · 本地机器人对局`), button('桌面', '', () => win.minimize()), button('帮助', '', showRules), button('设置', '', () => { lastError = '提示与托管使用同一规则模型；每手倒计时30秒。'; render(); }));
    const table = node('div', 'qgl-table'), kitty = node('div', 'qgl-kitty'), lastCards = node('div', 'qgl-last-play'), left = node('div', 'qgl-opponent qgl-left'), right = node('div', 'qgl-opponent qgl-right'), self = node('div', 'qgl-self'), timer = node('div', 'qgl-countdown');
    const result = node('div', 'qgl-result'); result.hidden = true;
    table.append(kitty, lastCards, left, right, timer, result);
    const handDock = node('div', 'qgl-hand-dock'), hand = node('div', 'qgl-hand'), actions = node('div', 'qgl-actions');
    handDock.append(self, hand);
    function fitHandCards() {
      const n=hand.children.length,available=Math.max(0,hand.clientWidth-20),cardWidth=73;
      if(!n||!available)return;
      const gap=n>1?Math.min(31,Math.max(0,(available-cardWidth)/(n-1))):0;
      hand.style.setProperty('--qgl-card-width',`${cardWidth}px`);
      hand.style.setProperty('--qgl-card-spacing',`${gap}px`);
      hand.dataset.cardsFit=String(cardWidth+(n-1)*gap<=available+1);
    }
    const handResizeObserver = typeof ResizeObserver==='function' ? new ResizeObserver(fitHandCards) : null;
    const bids = node('div', 'qgl-bids');
    for (const value of [1, 2, 3, 0]) { const bid = button(value ? `${value}分` : '不叫', 'qgl-bid', () => act(() => api.bid(state, 0, value))); bid.dataset.bid = String(value); bids.append(bid); }
    const play = button('出牌', 'qgl-play', () => act(() => api.play(state, 0, [...selected])));
    const pass = button('不出', 'qgl-pass', () => act(() => api.pass(state, 0)));
    const hint = button('提示', 'qgl-hint', () => { const ids = api.hint(state, 0); selected = new Set(ids || []); lastError = ids?.length ? '已高亮合法提示牌。' : '没有可出的牌，可以不出。'; render(); });
    const restart = button('开始新局', 'qgl-deal', () => newRound());
    actions.append(bids, play, pass, hint, restart);
    const note = node('div', 'qgl-turn-note'); note.setAttribute('role', 'status');
    main.append(table, note, actions, handDock);
    const playerInfo = node('section', 'qgl-profile-panel'), scores = node('table', 'qgl-scores');
    const props = node('section', 'qgl-props'); props.append(node('h3', '', '公共道具'), button('表情', '', () => addLocalChat('大家好，很高兴见到各位！')), button('记牌器', '', () => showCounter()), button('积分统计', '', () => showScoreDetails()), button('本地任务', '', showTasks));
    const effectsButton = button(sound.effects ? '音效：开' : '音效：关', 'qgl-sound-toggle', () => { effectsButton.textContent = sound.toggleEffects() ? '音效：开' : '音效：关'; });
    const musicButton = button(localStorage.getItem('winoid.qqgame.music')==='false'?'背景音乐：关':'背景音乐：开', 'qgl-music-toggle', () => { musicButton.textContent = sound.toggleMusic() ? '背景音乐：开' : '背景音乐：关'; }); props.append(effectsButton, musicButton);
    const tasks = button('任务', 'qgl-task-button', showTasks), chatLog = node('div', 'qgl-chat-log'), chatForm = node('form', 'qgl-chat-form'), chatInput = node('input', 'qgl-chat-input');
    chatInput.placeholder = '请输入聊天内容'; chatInput.setAttribute('aria-label', '对局聊天'); chatInput.maxLength = 300;
    const chatSend = button('发送', '', null); chatSend.type = 'submit'; chatForm.append(chatInput, chatSend); chatForm.addEventListener('submit', event => { event.preventDefault(); if (chatInput.value.trim()) { addLocalChat(chatInput.value.trim()); chatInput.value = ''; } });
    const extras = node('nav', 'qgl-extra-actions');
    const autoButton = button('托管', 'qgl-auto', () => { auto = !auto; selected.clear(); activeGame.auto = auto; render(); scheduleAI(); });
    extras.append(autoButton, button('排序', 'qgl-sort', () => { descending = !descending; render(); }), button('上一轮', 'qgl-previous', () => showPrevious()), button('邀请好友', '', () => inviteBots(room, bot => { players[1] = bot; addSystem(`已选择本地机器人 ${bot.name}；将在下一局参与。`); render(); })), button('返回房间', '', () => { win.close(); launch(); }));
    side.append(playerInfo, scores, props, tasks, chatLog, chatForm, extras); root.append(top, main, side);
    const win = XP.openWindow({ id: 'qq-landlord', title: `斗地主 - ${room.name}`, icon: ICON, width: 1160, height: 760, minWidth: 800, minHeight: 560, windowClass: 'qgl-window', content: root, onClose() { closed = true; clearTimeout(aiTimer); clearInterval(clockTimer); clearTimeout(dealTimer); handResizeObserver?.disconnect(); aiTimer = null; clockTimer = null; sound.close(); if (gameWindow === win) gameWindow = null; if (activeGame?.state === state) activeGame = null; } });
    gameWindow = win;
    handResizeObserver?.observe(hand);
    function startDeal(){
      if(dealing)return;dealing=true;root.classList.add('qgl-dealing');
      hand.querySelectorAll('.qgl-hand-card').forEach((card,index)=>{
        card.style.setProperty('--qgl-deal-index',String(index));card.classList.add('qgl-card-dealing');
      });
      kitty.querySelectorAll('.qgl-kitty-back').forEach((card,index)=>{
        card.style.setProperty('--qgl-deal-index',String(index));card.classList.add('qgl-card-dealing');
      });
      sound.cue('shuffle').then(()=>{
        if(closed)return;dealTimer=null;dealing=false;root.classList.remove('qgl-dealing');
        hand.querySelectorAll('.qgl-card-dealing').forEach(card=>card.classList.remove('qgl-card-dealing'));
        kitty.querySelectorAll('.qgl-card-dealing').forEach(card=>card.classList.remove('qgl-card-dealing'));
        const queued=pendingDealAction;pendingDealAction=null;if(queued)act(queued);else scheduleAI();
      });
    }
    function turnKey() { return `${state.phase}:${state.current}:${state.history?.length || 0}:${state.bidTurn || 0}`; }
    function addSystem(text) { const item = node('p', 'qgl-chat-system', text); chatLog.append(item); trimLog(); }
    function trimLog() { while (chatLog.children.length > 150) chatLog.firstChild.remove(); chatLog.scrollTop = chatLog.scrollHeight; }
    function addLocalChat(text) { const message = String(text).slice(0, 300); api.addChat?.(state, 0, message); chatLog.append(node('p', '', `${profile.name}：${message}`)); trimLog(); }
    function updateClock() {
      if (closed) return;
      const remaining = Math.max(0, Math.ceil((deadline - Date.now()) / 1000)); timer.textContent = String(remaining);
      timer.classList.toggle('urgent', remaining <= 5); timer.hidden = state.phase === 'ended';
      if (!remaining && state.current === 0 && state.phase !== 'ended' && !auto) {
        selected.clear(); lastError = '倒计时结束，已按规则代为行动。';
        const before = turnKey(); api.aiTurn(state);
        if (before !== turnKey()) afterAction(); else { deadline = Date.now() + 30000; render(); }
      }
    }
    function actionCue(action) {
       if(action?.kind==='bid')return action.value===0?'decline':'bid';
      // “不抢” is a bid phrase; gameplay passes use a neutral tick, not that recording.
      if(action?.kind==='pass')return 'pass';
      const pattern=state.history?.at(-1)?.pattern||state.last?.pattern;
      if(pattern?.type==='rocket')return 'rocket';
      if(pattern?.type==='bomb')return 'bomb';
      if(state.phase==='ended')return state.winner===0?'win':'lose';
      return 'play';
    }
    function act(action) {
      if (dealing) { if(!pendingDealAction)pendingDealAction=action; return; }
      if (closed || auto || state.current !== 0 || state.phase === 'ended') return;
      const ok = action();
      if (!ok) { lastError = state.phase === 'bidding' ? '叫分必须高于已有最高分，或选择不叫。' : '请选择合法牌型；跟牌需要压过上一手。领出时不能不出。'; render(); return; }
      const entry=state.history?.at(-1);
      sound.cue(actionCue(entry));
      selected.clear(); lastError = ''; afterAction();
    }
    function afterAction() { deadline = Date.now() + 30000; render(); scheduleAI(); }
    function scheduleAI() {
      if (dealing)return;
      clearTimeout(aiTimer); aiTimer = null;
      if (closed || state.phase === 'ended' || state.current === 0 && !auto) return;
      const expected = turnKey();
      aiTimer = setTimeout(() => {
        aiTimer = null; if (closed || expected !== turnKey() || state.current === 0 && !auto) return;
        const player = state.current, before = turnKey();
        let action = api.aiTurn(state);
        if (before === turnKey()) {
          // Recover rather than leaving the table permanently stuck if an AI strategy declines a turn.
          if(state.phase==='bidding'){
            if(api.bid(state,player,0))action={kind:'bid',player,value:0};
          }else if(state.phase==='playing'){
            const legal=api.hint(state,player);
            if(legal?.length&&api.play(state,player,legal))action={kind:'play',player,cards:legal};
            else if(state.last&&state.last.player!==player&&api.pass(state,player))action={kind:'pass',player};
          }
        }
        if (before === turnKey()) { lastError = '机器人暂时无法行动，请开始新一局。'; render(); return; }
        if (action) { sound.cue(actionCue(action));addSystem(`${players[player].name}${action.kind === 'bid' ? `：${action.value ? `${action.value}分` : '不叫'}` : action.kind === 'pass' ? '：不出' : '：出牌'}`); }
        lastError = ''; deadline = Date.now() + 30000; render(); scheduleAI();
      }, 900);
    }
    function renderOpponent(host, player) {
      host.dataset.playerIndex = String(player);
      host.replaceChildren(image(players[player].avatar, 'qgl-player-avatar'), node('strong', 'qgl-player-name', players[player].name), node('small', 'qgl-local-tag', '本地机器人'));
      const backs = node('div', 'qgl-opponent-stack');
      for (let index = 0; index < state.hands[player].length; index++) backs.append(node('span', 'qgl-card-back', 'QQ'));
      host.append(backs, node('b', 'qgl-remaining', `剩余 ${state.hands[player].length} 张牌`));
      host.classList.toggle('current', state.current === player && state.phase !== 'ended');
      if (state.landlord >= 0) {
        const role=node('span',`qgl-role-mark ${player===state.landlord?'landlord':'farmer'}`);
        const roleIcon=image(ROLE_ICONS[player===state.landlord?'landlord':'farmer'],'qgl-role-icon');roleIcon.alt=player===state.landlord?'地主':'农民';
        role.append(roleIcon,node('span','',player===state.landlord?'地主':'农民'));host.append(role);
      }
    }
    function render() {
      if (closed) return;
      activeGame.state = state;
      const key = turnKey(); if (key !== lastTurnKey) { lastTurnKey = key; deadline = Date.now() + 30000; }
      root.dataset.phase = state.phase; root.dataset.current = String(state.current); root.dataset.auto = String(auto);
      kitty.replaceChildren();
      for (const card of state.kitty) { const cardEl = state.phase === 'bidding' ? node('span', 'qgl-kitty-back', 'QQ') : cardNode(card); kitty.append(cardEl); }
      renderOpponent(left, 2); renderOpponent(right, 1); self.dataset.playerIndex = '0';
      const ownRole=state.landlord>=0?(state.landlord===0?'landlord':'farmer'):null;
      self.replaceChildren(image(profile.avatar,'qgl-player-avatar'),node('span','qgl-self-name',profile.name));
      if(ownRole){const role=node('span',`qgl-self-role ${ownRole}`),roleIcon=image(ROLE_ICONS[ownRole],'qgl-role-icon');role.setAttribute('aria-label',ownRole==='landlord'?'地主':'农民');role.append(roleIcon);self.append(role);}
      lastCards.replaceChildren();
      if (state.last?.cards?.length) {
        lastCards.append(node('div', 'qgl-last-author', `${players[state.last.player].name} 出牌`));
        const row = node('div', 'qgl-last-cards');
        for (const card of state.last.cards) row.append(cardNode(card));
        lastCards.append(row);
        const fitPile=()=>{const n=row.children.length,available=Math.max(0,lastCards.clientWidth-12);if(!n||!available)return;const width=Math.min(54,available/(1+Math.max(0,n-1)*.5)),gap=n>1?Math.min(28,Math.max(0,(available-width)/(n-1))):0;row.style.setProperty('--qgl-play-card-width',`${width}px`);row.style.setProperty('--qgl-play-card-gap',`${gap}px`);row.dataset.cardsFit=String(width+(n-1)*gap<=available+1);};
        fitPile();requestAnimationFrame(fitPile);
      } else lastCards.append(node('div', 'qgl-table-watermark', 'QQ游戏\n本地斗地主'));
      hand.replaceChildren();
      const sorted = [...state.hands[0]].sort((a, b) => (descending ? b.rank - a.rank : a.rank - b.rank) || String(a.suit).localeCompare(String(b.suit)));
      fitHandCards();
      for (const card of sorted) { const choice = cardNode(card, true, selected.has(card.id), () => { if (auto || state.current !== 0 || state.phase !== 'playing') return; selected.has(card.id) ? selected.delete(card.id) : selected.add(card.id); sound.cue('select'); render(); }); choice.disabled = state.phase !== 'playing' || state.current !== 0 || auto; hand.append(choice); }
      fitHandCards(); requestAnimationFrame(fitHandCards);
      const myTurn = state.current === 0 && !auto;
      bids.hidden = state.phase !== 'bidding';
      for (const bid of bids.children) bid.disabled = !myTurn || state.phase !== 'bidding' || Number(bid.dataset.bid) > 0 && Number(bid.dataset.bid) <= (state.bidTop || 0);
      play.hidden = pass.hidden = hint.hidden = state.phase !== 'playing';
      play.disabled = hint.disabled = !myTurn || state.phase !== 'playing'; pass.disabled = !myTurn || !state.last || state.last.player === 0;
      restart.hidden = state.phase !== 'ended'; autoButton.textContent = auto ? '取消托管' : '托管';
      const turnLabel = state.phase === 'bidding' ? '叫地主' : '出牌';
      note.textContent = lastError || (state.phase === 'ended' ? '本局结束，可查看积分或开始新局。' : `轮到 ${players[state.current].name}${turnLabel}${state.current ? '（本地机器人）' : auto ? '（托管）' : ''}`);
      playerInfo.replaceChildren(image(profile.avatar, 'qgl-side-avatar'), node('div', '', profile.name), node('p', '', `积分：${(state.scores || [0])[0]}　倍率：${state.multiplier || 1}`), node('small', '', '本地离线体验 · 不联网'));
      scores.replaceChildren(); const head = node('tr'); for (const title of ['昵称', '身份', '总成绩']) head.append(node('th', '', title)); scores.append(head);
      players.forEach((player, index) => { const row = node('tr'); row.append(node('td', '', player.name), node('td', '', state.landlord < 0 ? '待定' : index === state.landlord ? '地主' : '农民'), node('td', '', String(state.scores?.[index] || 0))); scores.append(row); });
      result.hidden = state.phase !== 'ended';
      if (state.phase === 'ended') { const won = state.winner === state.landlord ? state.landlord === 0 : state.landlord !== 0; result.replaceChildren(node('strong', '', won ? '你赢了！' : '本局结束'), node('p', '', `地主：${players[state.landlord]?.name}　倍率：${state.multiplier}　你的积分：${state.scores[0]}`)); recordResult(won); }
      updateClock();
    }
    function recordResult(won) {
      if (recorded) return; recorded = true;
      const records = read(recordsKey, []); const list = Array.isArray(records) ? records : [];
      list.push({ time: Date.now(), room: room.name, result: won ? '获胜' : '失利', score: state.scores?.[0] || 0 }); save(recordsKey, list.slice(-100));
      const progress = read(progressKey, { played: 0, wins: 0, claimed: false }); progress.played = (Number(progress.played) || 0) + 1; progress.wins = (Number(progress.wins) || 0) + Number(won); save(progressKey, progress);
      previousRound = JSON.parse(JSON.stringify(state));
    }
    function newRound() { clearTimeout(aiTimer);aiTimer=null;pendingDealAction=null;clearTimeout(dealTimer);dealing=false;root.classList.remove('qgl-dealing'); previousRound = JSON.parse(JSON.stringify(state)); state = api.create(Number(state.seed || Date.now()) + 1); knownCards = new Map([...state.hands.flat(), ...state.kitty].map(card => [card.id, card])); selected.clear(); recorded = false; lastError = ''; deadline = Date.now() + 30000; activeGame.state = state; addSystem('新一局开始，正在发牌。'); render(); startDeal(); }
    function showPrevious() {
      const box = node('div', 'qgh-dialog-body'); box.append(node('h2', '', '上一轮'));
      const snapshot = previousRound;
      if (!snapshot) box.append(node('p', '', '当前是第一局，还没有上一轮记录。'));
      else { box.append(node('p', '', `状态：${snapshot.phase}　倍率：${snapshot.multiplier}　你的积分：${snapshot.scores?.[0] || 0}`)); for (const item of (snapshot.history || []).slice(-25)) box.append(node('p', '', `${players[item.player]?.name || '系统'}：${item.kind === 'bid' ? `叫分 ${item.value}` : item.kind === 'pass' ? '不出' : item.kind === 'play' ? `出牌 ${item.cards?.length || 0} 张` : item.kind}`)); }
      dialog('上一轮', box, 'qqgame-previous');
    }
    function showCounter() {
      const box = node('div', 'qgh-dialog-body'); box.append(node('h2', '', '本地记牌器'), node('p', 'qgh-offline-note', '只统计公开历史中已经打出的牌，不显示对手手牌。'));
      const counts = new Map(); for (const item of state.history || []) if (item.kind === 'play') { for (const id of item.cards || []) { const card = knownCards.get(typeof id === 'object' ? id.id : id); if (card) counts.set(card.rank, (counts.get(card.rank) || 0) + 1); } }
      box.append(node('p', '', `公开出牌次数：${(state.history || []).filter(item => item.kind === 'play').length}`));
      if (counts.size) for (const [rank, count] of counts) box.append(node('p', '', `${api.rankLabel?.(rank) || rank}：已出 ${count} 张`));
      dialog('记牌器', box, 'qqgame-counter');
    }
    function showScoreDetails() { const box = node('div', 'qgh-dialog-body'); box.append(node('h2', '', '积分统计')); players.forEach((player, index) => box.append(node('p', '', `${player.name}：${state.scores?.[index] || 0} 分`))); box.append(node('p', 'qgh-offline-note', '所有成绩仅记录在本机，不具有真实货币价值。')); dialog('积分统计', box, 'qqgame-scores'); }
    addSystem('欢迎进入本地斗地主。对手为本地机器人，先选择叫分。'); render(); startDeal();
    clockTimer = setInterval(updateClock, 1000); return win;
  }

  XP.qqGameHall = {
    launch, openLandlord,
    getState() { return activeGame ? JSON.parse(JSON.stringify({ ...activeGame.state, room: activeGame.room, players: activeGame.players, auto: activeGame.auto })) : { mode: hallMode, room: activeRoom, botCount: BOTS.length }; },
    bots: BOTS.map(bot => ({ ...bot }))
  };
  const baseLaunch = XP.launch;
  XP.launch = function(name, args) { return ['qq-game-hall', 'gamehall', 'qqgame', 'qqgames'].includes(String(name || '').toLowerCase()) ? launch(args) : baseLaunch.call(this, name, args); };
  XP.extraPrograms = XP.extraPrograms || [];
  if (!XP.extraPrograms.some(item => item.app === 'qq-game-hall')) XP.extraPrograms.push({ app: 'qq-game-hall', icon: ICON, label: () => 'QQ游戏大厅' });
})();
