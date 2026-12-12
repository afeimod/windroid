import {test,expect} from '@playwright/test';

test('card plays and passes never replay music or the “不抢” bid recording',async({page})=>{
  await page.addInitScript(()=>localStorage.setItem('winoid.setting.welcomed','true'));
  await page.goto('/');
  await page.waitForFunction(()=>window.XP?.qqGameHall);
  const source=await (await page.request.get('/qq-game-hall.js')).text();
  expect(source).toContain("tones=kind==='select'?[880]:kind==='play'?[590]:kind==='pass'?[390]:kind==='bomb'?[740,520]:[660]");
  expect(source).toContain("g.gain.exponentialRampToValueAtTime(.12,start+.008)");
  expect(source).toContain("if(pattern?.type==='rocket')return 'rocket';");
  expect(source).toContain("if(pattern?.type==='bomb')return 'bomb';");
  expect(source).toContain("if(action?.kind==='bid')return action.value===0?'decline':'bid';");
  expect(source).toContain("decline:'assets/qq-game-hall/audio/pass.mp3'");
  expect(source).not.toContain("pass:'assets/qq-game-hall/audio/pass.mp3'");
  expect(source).not.toContain("play:'assets/qq-game-hall/audio/gameplay.mp3'");
  expect(source).not.toContain("bomb:'assets/qq-game-hall/audio/gameplay.mp3'");
});
