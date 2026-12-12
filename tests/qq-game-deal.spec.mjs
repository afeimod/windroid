import {test,expect} from '@playwright/test';
test('deal cards are either hidden or fully opaque, never translucent',async({page})=>{
 await page.goto('/');await page.waitForFunction(()=>window.XP?.qqGameHall);
 await page.evaluate(()=>{localStorage.setItem('winoid.qqgame.soundEffects','true');XP.qqGameHall.openLandlord({seed:23});});
 const cards=page.locator('.qgl-hand-card.qgl-card-dealing');await expect(cards).toHaveCount(17);
 const samples=await cards.evaluateAll(nodes=>nodes.map((node,index)=>{
   const animation=node.getAnimations()[0];animation.pause();animation.currentTime=index*180+290;
   return {opacity:getComputedStyle(node).opacity,visibility:getComputedStyle(node).visibility};
 }));
 for(const sample of samples){expect(sample.opacity).toBe('1');expect(sample.visibility).toBe('visible');}
 const pending=await cards.last().evaluate(node=>{const a=node.getAnimations()[0];a.currentTime=0;return getComputedStyle(node).visibility;});
 expect(pending).toBe('hidden');
});
