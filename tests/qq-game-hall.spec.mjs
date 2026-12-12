import {test,expect} from '@playwright/test';

test.beforeEach(async({page})=>{
 await page.addInitScript(()=>localStorage.setItem('winoid.setting.welcomed','true'));
 await page.clock.install();
 await page.goto('/');
 await page.waitForFunction(()=>window.XP?.qqGameHall?.launch&&window.XP?.landlordModel);
});

test('QQ游戏大厅品牌、桌面图标和可扩展游戏目录',async({page})=>{
 await page.evaluate(()=>XP.launch('qq-game-hall'));
 const hall=page.locator('.xp-window[data-window-id="qq-game-hall"]');
 await expect(hall).toBeVisible();await expect(hall).toHaveAttribute('aria-label','QQ游戏大厅');
 const header=hall.locator('.qgh-header');await expect(header).toHaveCSS('height','108px');
 await expect(header.locator('.qgh-brand-icon')).toBeVisible();await expect(header.locator('.qgh-avatar')).toBeVisible();
 const branding=await header.evaluate(el=>{const nodes=[...el.querySelectorAll('.qgh-brand-icon,.qgh-avatar,.qgh-header-game')].map(n=>n.getBoundingClientRect());return nodes.map(r=>({left:r.left,right:r.right,top:r.top,bottom:r.bottom}));});expect(branding[0].right).toBeLessThan(branding[1].left);expect(branding[1].right).toBeLessThan(branding[2].left);
 await expect(hall.locator('.qgh-game-card')).toHaveCount(4);
 const desktop=page.locator('.desktop-icon[aria-label="QQ游戏大厅"]');await expect(desktop).toBeVisible();
 await expect(desktop.locator('img')).toHaveAttribute('src',/assets\/qq-game-hall\/qq-games-logo\.png$/);
 await expect(hall).toContainText('QQ游戏大厅');
 for(const label of ['斗地主','麻将','升级','中国象棋'])await expect(hall.locator('.qgh-game-card').filter({hasText:label})).toBeVisible();
 await expect(hall.locator('.qgh-game-card.playable')).toContainText('本地可玩');
 await hall.locator('.qgh-game-card.playable').click();
 await expect(hall.locator('.qgh-tree')).toHaveCSS('width','220px');
 await expect(hall.locator('.qgh-room')).toHaveCount(27);
 expect(await page.evaluate(()=>new Set(XP.qqGameHall.bots.map(bot=>bot.name)).size)).toBe(360);
});

test('大厅桌子无裁剪图片，头像与QQ资料同步',async({page})=>{
 await page.evaluate(()=>XP.launch('qq-game-hall'));
 const hall=page.locator('.xp-window[data-window-id="qq-game-hall"]');
 const qqAvatar=await page.evaluate(()=>XP.qq2009.readState().profile.avatar);
 const expected=qqAvatar==='penguin'?'1.png':qqAvatar;
 await expect(hall.locator('.qgh-avatar')).toHaveAttribute('src',new RegExp(`avatars/${expected.replace('.png','')}\\.(PNG|png)$`,'i'));
 await hall.locator('.qgh-game-card.playable').click();
 await hall.locator('.qgh-room[data-room-id="normal-1"]').click();
 const tables=hall.locator('.qgh-table');await expect(tables).toHaveCount(20);await expect(tables.first().locator('.qgh-seat')).toHaveCount(3);
 const images=await tables.first().locator('.qgh-seat img').evaluateAll(nodes=>nodes.map(n=>n.naturalWidth));expect(images.every(width=>width>0)).toBe(true);
 const bg=await tables.first().locator('.qgh-triangle-table').evaluate(el=>getComputedStyle(el).backgroundImage);expect(bg).not.toContain('url(');
});

test('斗地主地主手牌完整紧凑且公共出牌组合不被裁切',async({page})=>{
 await page.evaluate(()=>XP.qqGameHall.openLandlord({room:'fair-1',seed:123}));
 const game=page.locator('.xp-window[data-window-id="qq-landlord"]');
 await expect(game).toHaveAttribute('aria-label','斗地主 - 防作弊房间1');
 await expect(game.locator('.qgl-hand-card')).toHaveCount(17);
 await game.getByRole('button',{name:'3分',exact:true}).click();await expect(game.locator('.qgl-hand-card')).toHaveCount(20);
 const metrics=await game.locator('.qgl-hand').evaluate(el=>{const cards=[...el.children].map(c=>c.getBoundingClientRect());return {cardWidth:cards[0]?.width,span:cards.at(-1)?.right-cards[0]?.left,available:el.clientWidth,fit:el.dataset.cardsFit};});
 expect(metrics.cardWidth).toBeCloseTo(73,0);expect(metrics.fit).toBe('true');expect(metrics.span).toBeLessThanOrEqual(metrics.available);
 await game.getByRole('button',{name:'提示',exact:true}).click();await game.getByRole('button',{name:'出牌',exact:true}).click();
 const pile=game.locator('.qgl-last-cards');await expect(pile).toBeVisible();
 const publicCards=await pile.evaluate(el=>({height:el.getBoundingClientRect().height,children:[...el.children].map(c=>{const r=c.getBoundingClientRect(),parent=el.parentElement.getBoundingClientRect(),table=el.closest('.qgl-table').getBoundingClientRect();return {height:r.height,inside:r.top>=table.top&&r.bottom<=table.bottom&&r.left>=parent.left&&r.right<=parent.right};})}));
 expect(publicCards.height).toBeGreaterThanOrEqual(84);expect(publicCards.children.length).toBeGreaterThan(0);for(const c of publicCards.children){expect(c.height).toBeCloseTo(78,0);expect(c.inside).toBe(true);}
});

test('出牌顺时针由地主到右家再到左家，本人头像贴在手牌旁',async({page})=>{
 await page.evaluate(()=>XP.qqGameHall.openLandlord({room:'fair-1',seed:23}));
 const game=page.locator('.xp-window[data-window-id="qq-landlord"]'),state=game.locator('.qgh-landlord'),table=game.locator('.qgl-table'),dock=game.locator('.qgl-hand-dock');
 await expect(game.locator('.qgl-right')).toHaveAttribute('data-player-index','1');await expect(game.locator('.qgl-left')).toHaveAttribute('data-player-index','2');
 const self=await dock.locator('.qgl-self').evaluate(el=>el.getBoundingClientRect()),dockRect=await dock.evaluate(el=>el.getBoundingClientRect());expect(Math.abs(self.bottom-dockRect.bottom)).toBeLessThan(2);expect(await table.locator('.qgl-self').count()).toBe(0);
 await game.getByRole('button',{name:'3分',exact:true}).click();await game.getByRole('button',{name:'提示',exact:true}).click();await game.getByRole('button',{name:'出牌',exact:true}).click();
 await expect(state).toHaveAttribute('data-current','1');await expect(game.locator('.qgl-right')).toHaveClass(/current/);
 await page.clock.runFor(900);await expect(state).toHaveAttribute('data-current','2');await expect(game.locator('.qgl-left')).toHaveClass(/current/);
});

test('王炸是本地插画，地主背景音乐启动且音效对应事件',async({page})=>{
 await page.evaluate(()=>localStorage.removeItem('winoid.qqgame.music'));
 const seed=await page.evaluate(()=>{for(let n=1;n<1000;n++)if(XP.landlordModel.create(n).hands[0].some(c=>c.rank===17))return n;return 42;});
 await page.evaluate(seed=>XP.qqGameHall.openLandlord({room:'fair-1',seed}),seed);
 const game=page.locator('.xp-window[data-window-id="qq-landlord"]');
 const joker=game.locator('.qgl-hand-card[data-rank="17"]');await expect(joker).toHaveCount(1);await expect(joker.locator('.qgl-joker-art')).toHaveAttribute('src',/joker-big\.svg$/);await expect(joker.locator('.qgl-card-suit')).toHaveCount(0);
 await expect(game.getByRole('button',{name:/背景音乐：/})).toBeVisible();
 for(const file of ['joker-big.svg','joker-small.svg'])await expect((await page.request.get(`/assets/qq-game-hall/cards/${file}`)).ok()).toBeTruthy();
});

test('使用站长素材斗地主专用音效和背景音乐，无QQ通用音效和外网请求',async({page})=>{
 const remote=[];page.on('request',r=>{if(!r.url().startsWith('http://127.0.0.1:4173/'))remote.push(r.url());});
 await page.evaluate(()=>{localStorage.setItem('winoid.qqgame.music','false');XP.qqGameHall.openLandlord({room:'fair-1',seed:42});});
 const game=page.locator('.xp-window[data-window-id="qq-landlord"]');
 await game.getByRole('button',{name:'背景音乐：关',exact:true}).click();await expect(game.getByRole('button',{name:'背景音乐：开',exact:true})).toBeVisible();
 await game.getByRole('button',{name:'背景音乐：开',exact:true}).click();await expect(game.getByRole('button',{name:'背景音乐：关',exact:true})).toBeVisible();
 await game.getByRole('button',{name:'音效：开',exact:true}).click();await expect(game.getByRole('button',{name:'音效：关',exact:true})).toBeVisible();
 const files=['gameplay','bid-landlord','pass','rocket','win','lose','shuffle','background'];
 const results={};for(const name of files)results[name]=(await page.request.get(`/assets/qq-game-hall/audio/${name}.mp3`)).ok();expect(Object.values(results).every(Boolean)).toBe(true);
 expect(remote).toEqual([]);
});
