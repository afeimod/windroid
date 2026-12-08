import {test,expect} from '@playwright/test';

test('trusted desktop clicks and single-hold releases use one native mouse stream',async({page})=>{
 await page.addInitScript(()=>{
  localStorage.setItem('winoid.setting.welcomed','true');window.inputCalls=[];window.WinoidNative={postMessage(raw){const r=JSON.parse(raw);inputCalls.push(r);if(r.requestId)setTimeout(()=>WinoidNative.onmessage?.({data:JSON.stringify({requestId:r.requestId,type:r.type,ok:true,data:r.type==='getDeviceInfo'?{trustedPointer:true}:{}})}),0);}};
 });
 await page.goto('/');await page.waitForFunction(()=>XP?.appsReady&&XP.deviceInfo?.trustedPointer);
 await page.evaluate(()=>{XP.saveSetting('inputMode','trackpad');XP.applySettings();const n=document.createElement('button');n.textContent='Activate';n.onclick=()=>window.fakeClick=true;XP.openWindow({id:'trusted-test',title:'Trusted',x:200,y:150,width:400,height:250,content:n});});
 const point=await page.locator('[data-window-id="trusted-test"] button').filter({hasText:'Activate'}).boundingBox();
 await page.evaluate(p=>{XP.desktopInput({action:'pointer',type:'move',x:p.x+15,y:p.y+10,buttons:0});window.mark=inputCalls.length;XP.desktopInput({action:'touch',type:'start',points:[{id:1,x:700,y:500}],changed:[]});XP.desktopInput({action:'touch',type:'end',points:[],changed:[{id:1,x:700,y:500}]});},point);
 await expect.poll(()=>page.evaluate(()=>inputCalls.slice(mark).filter(r=>r.action==='domPointer').map(r=>r.eventType))).toEqual(['click']);
 expect(await page.evaluate(()=>window.fakeClick)).toBeUndefined();
 await page.evaluate(()=>{window.mark=inputCalls.length;XP.desktopInput({action:'touch',type:'start',points:[{id:1,x:700,y:500}],changed:[]});});
 await page.waitForTimeout(650);
 expect(await page.evaluate(()=>inputCalls.slice(mark).filter(r=>r.action==='domPointer'))).toEqual([]);
 await page.evaluate(()=>{XP.desktopInput({action:'touch',type:'move',points:[{id:1,x:730,y:520}],changed:[]});XP.desktopInput({action:'touch',type:'cancel',points:[],changed:[]});});
 await expect.poll(()=>page.evaluate(()=>inputCalls.slice(mark).filter(r=>r.action==='domPointer').map(r=>r.eventType))).toEqual(['down','move','cancel']);
 await page.evaluate(p=>{window.mark=inputCalls.length;XP.desktopInput({action:'pointer',type:'down',x:p.x+15,y:p.y+10,button:0,buttons:1});XP.desktopInput({action:'pointer',type:'up',x:p.x+15,y:p.y+10,button:0,buttons:0});},point);
 await expect.poll(()=>page.evaluate(()=>inputCalls.slice(mark).filter(r=>r.action==='domPointer').map(r=>r.eventType))).toEqual(['down','up']);
 expect(await page.evaluate(()=>window.fakeClick)).toBeUndefined();
});
