import {test,expect} from '@playwright/test';

test('a real card play emits a short audible WebAudio cue',async({page})=>{
  await page.addInitScript(()=>localStorage.setItem('winoid.setting.welcomed','true'));
  await page.goto('/');
  await page.waitForFunction(()=>window.XP?.qqGameHall?.openLandlord);
  await page.evaluate(()=>{
    localStorage.setItem('winoid.qqgame.soundEffects','true');
    window.__gameTones=[];
    window.AudioContext=class{
      constructor(){this.state='running';this.currentTime=0;this.destination={};}
      createOscillator(){return {type:'',frequency:{setValueAtTime:value=>window.__gameTones.push(value)},connect(){},start(){},stop(){}};}
      createGain(){return {gain:{setValueAtTime(){},exponentialRampToValueAtTime(){}},connect(){}};}
      resume(){return Promise.resolve();}
    };
    XP.qqGameHall.openLandlord({room:'fair-1',seed:23});
  });
  const game=page.locator('.xp-window[data-window-id="qq-landlord"]');
  await game.getByRole('button',{name:'3分',exact:true}).click();
  await game.getByRole('button',{name:'提示',exact:true}).click();
  await game.getByRole('button',{name:'出牌',exact:true}).click();
  await expect.poll(()=>page.evaluate(()=>window.__gameTones.length)).toBeGreaterThan(0);
  const tones=await page.evaluate(()=>window.__gameTones);
  expect(tones.some(tone=>[590,740,520].includes(tone))).toBe(true);
});
