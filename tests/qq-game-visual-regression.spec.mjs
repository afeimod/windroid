import {test,expect} from '@playwright/test';
test('regression: nondefault QQ portrait, clean tables, compact hand and full-height public cards',async({page},info)=>{
 await page.addInitScript(()=>localStorage.setItem('winoid.setting.welcomed','true'));
 await page.clock.install();await page.goto('/');
 await page.waitForFunction(()=>window.XP?.qqGameHall&&window.XP?.landlordModel);
 await page.evaluate(()=>{const read=XP.qq2009.readState;XP.qq2009.readState=()=>({...read(),profile:{...read().profile,avatar:'2.png'}});XP.qqGameHall.launch();});
 const hall=page.locator('[data-window-id="qq-game-hall"]');
 await expect(hall.locator('.qgh-avatar')).toHaveAttribute('src','assets/qq2009/avatars/2.png');
 await hall.locator('.qgh-game-card.playable').click();
  await hall.locator('[data-room-id="fair-1"]').click();
 const bg=await hall.locator('.qgh-triangle-table').first().evaluate(el=>getComputedStyle(el).backgroundImage);expect(bg).not.toContain('url(');
 await hall.screenshot({path:info.outputPath('clean-hall.png')});
 await page.evaluate(()=>XP.qqGameHall.openLandlord({room:'fair-1',seed:23}));
 const game=page.locator('[data-window-id="qq-landlord"]');
 await expect(game.locator('.qgl-self img')).toHaveAttribute('src','assets/qq2009/avatars/2.png');
 await expect(game.locator('.qgl-side-avatar')).toHaveAttribute('src','assets/qq2009/avatars/2.png');
 await game.getByRole('button',{name:'3分',exact:true}).click();
 const layout=await game.locator('.qgl-hand').evaluate(el=>{const a=[...el.children].map(c=>c.getBoundingClientRect());return {width:a[0].width,span:a.at(-1).right-a[0].left,available:el.clientWidth};});
 expect(layout.width).toBeCloseTo(73,0);expect(layout.span).toBeLessThanOrEqual(73+19*31+1);expect(layout.span).toBeLessThanOrEqual(layout.available);
 await game.getByRole('button',{name:'提示',exact:true}).click();await game.getByRole('button',{name:'出牌',exact:true}).click();
 const pile=game.locator('.qgl-last-cards');await expect(pile).toBeVisible();
 const rects=await pile.evaluate(el=>{const p=el.parentElement.getBoundingClientRect(),t=el.closest('.qgl-table').getBoundingClientRect();return [...el.children].map(c=>{const r=c.getBoundingClientRect();return {width:r.width,height:r.height,inside:r.left>=p.left&&r.right<=p.right&&r.top>=t.top&&r.bottom<=t.bottom};});});
 expect(rects.length).toBeGreaterThan(0);for(const r of rects){expect(r.height).toBeCloseTo(78,0);expect(r.inside).toBe(true);}
 await game.screenshot({path:info.outputPath('complete-public-pile.png')});
});
