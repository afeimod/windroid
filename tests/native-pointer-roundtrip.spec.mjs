import {test,expect} from '@playwright/test';

// Deliver bridge requests back as real Chromium input. Unlike a message-only
// mock, this fixture must produce trusted DOM events and change the target UI.
// Android's BUTTON_PRESS/RELEASE protocol is checked separately by JVM tests.
async function boot(page,trustedPointer=true,{dropNativeUp=false}={}){
 let pending=Promise.resolve(),lastClick=null;
 await page.exposeBinding('deliverNativeMouse',(_,r)=>{
  pending=pending.then(async()=>{
   await page.mouse.move(r.x,r.y);
   if(r.eventType==='click'){
    const now=Date.now(),count=lastClick&&now-lastClick.time<500&&Math.hypot(r.x-lastClick.x,r.y-lastClick.y)<4?2:1;
    await page.mouse.down({clickCount:count});await page.mouse.up({clickCount:count});lastClick=count===1?{x:r.x,y:r.y,time:now}:null;
   }
   else if(r.eventType==='down')await page.mouse.down();
   else if(r.eventType==='cancel'){await page.mouse.move(-1,-1);await page.mouse.up();}
   else if(r.eventType==='up'&&!dropNativeUp)await page.mouse.up();
  });
  return pending;
 });
 await page.addInitScript(trustedPointer=>{
  localStorage.setItem('winoid.setting.welcomed','true');
  window.inputCalls=[];
  window.WinoidNative={postMessage(raw){
   const r=JSON.parse(raw);inputCalls.push(r);
   if(r.type==='desktopInput'&&r.action==='domPointer')window.deliverNativeMouse(r);
   if(r.requestId)setTimeout(()=>WinoidNative.onmessage?.({data:JSON.stringify({requestId:r.requestId,type:r.type,ok:true,data:r.type==='getDeviceInfo'?{trustedPointer}:{}})}),0);
  }};
 },trustedPointer);
 await page.goto('/');await page.waitForFunction(()=>XP?.appsReady&&typeof XP.deviceInfo?.trustedPointer==='boolean');
 await page.evaluate(()=>{XP.saveSetting('inputMode','trackpad');XP.applySettings();});
 return async()=>{await pending;};
}
async function position(page,p){await page.evaluate(p=>XP.desktopInput({action:'pointer',type:'move',x:p.x,y:p.y,buttons:0}),p);}
async function contact(page,type,x=700,y=500){await page.evaluate(({type,x,y})=>XP.desktopInput({action:'touch',type,points:type==='end'||type==='cancel'?[]:[{id:1,x,y}],changed:type==='end'?[{id:1,x,y}]:[]}),{type,x,y});}
async function tap(page,p,flush){await position(page,p);await flush();await contact(page,'start');await contact(page,'end');await flush();}

test('native roundtrip activates Start and a button once, then double-tap opens a desktop icon',async({page})=>{
 const flush=await boot(page);
 const start=await page.locator('#start-button').boundingBox();
 await tap(page,{x:start.x+20,y:start.y+15},flush);await expect(page.locator('#start-menu')).toBeVisible();
 await tap(page,{x:start.x+20,y:start.y+15},flush);await expect(page.locator('#start-menu')).toBeHidden();
 await page.evaluate(()=>{window.activations=0;const n=document.createElement('button');n.textContent='Activate';n.onclick=e=>{window.activations++;window.trustedClick=e.isTrusted;};XP.openWindow({id:'trusted-test',title:'Trusted',x:220,y:150,width:420,height:280,content:n});});
 const r=await page.locator('[data-window-id="trusted-test"] button').filter({hasText:'Activate'}).boundingBox();
 await tap(page,{x:r.x+15,y:r.y+10},flush);
 expect(await page.evaluate(()=>({count:activations,trusted:trustedClick}))).toEqual({count:1,trusted:true});
 const icon=await page.locator('.desktop-icon').filter({hasText:'我的电脑'}).boundingBox();
 await tap(page,{x:icon.x+20,y:icon.y+20},flush);await tap(page,{x:icon.x+20,y:icon.y+20},flush);
 await expect(page.locator('.xp-window').filter({hasText:'我的电脑'}).first()).toBeVisible();
});

test('first stationary hold drags a titlebar through native roundtrip and release stops movement',async({page})=>{
 const flush=await boot(page);
 await page.evaluate(()=>XP.openWindow({id:'native-drag',title:'Native drag',x:220,y:150,width:420,height:280}));
 const win=page.locator('[data-window-id="native-drag"]'),before=await win.boundingBox();
 await position(page,{x:before.x+100,y:before.y+15});await flush();
 await contact(page,'start');await page.waitForTimeout(650);await flush();
 await contact(page,'move',740,530);await flush();await contact(page,'end',740,530);await flush();
 const after=await win.boundingBox();expect(after.x).toBeCloseTo(before.x+50,0);expect(after.y).toBeCloseTo(before.y+37.5,0);
 await position(page,{x:900,y:600});await flush();expect(await win.boundingBox()).toEqual(after);
});

test('cancelling a native hold does not activate a button or swallow the next tap',async({page})=>{
 const flush=await boot(page);
 await page.evaluate(()=>{window.activations=0;const b=document.createElement('button');b.textContent='Cancel target';b.onclick=()=>window.activations++;b.onpointerdown=e=>b.setPointerCapture(e.pointerId);XP.openWindow({id:'cancel-native',title:'Cancel',x:220,y:150,width:420,height:280,content:b});});
 const r=await page.locator('[data-window-id="cancel-native"] button').filter({hasText:'Cancel target'}).boundingBox(),p={x:r.x+15,y:r.y+10};
 await position(page,p);await flush();await contact(page,'start');await page.waitForTimeout(650);await contact(page,'move',725,515);await flush();await contact(page,'cancel');await flush();
 expect(await page.evaluate(()=>activations)).toBe(0);
 await tap(page,p,flush);expect(await page.evaluate(()=>activations)).toBe(1);
});

test('unsupported native mouse falls back to desktop clicks double taps and first hold dragging',async({page})=>{
 const flush=await boot(page,false);
 const start=await page.locator('#start-button').boundingBox();await tap(page,{x:start.x+20,y:start.y+15},flush);await expect(page.locator('#start-menu')).toBeVisible();await tap(page,{x:start.x+20,y:start.y+15},flush);await expect(page.locator('#start-menu')).toBeHidden();
 const icon=await page.locator('.desktop-icon').filter({hasText:'我的电脑'}).boundingBox();await tap(page,{x:icon.x+20,y:icon.y+20},flush);await tap(page,{x:icon.x+20,y:icon.y+20},flush);await expect(page.locator('.xp-window').filter({hasText:'我的电脑'}).first()).toBeVisible();
 await page.evaluate(()=>XP.openWindow({id:'fallback-drag',title:'Fallback',x:220,y:150,width:420,height:280}));
 const win=page.locator('[data-window-id="fallback-drag"]'),before=await win.boundingBox();await position(page,{x:before.x+100,y:before.y+15});await contact(page,'start');await page.waitForTimeout(650);await contact(page,'move',740,530);await contact(page,'end',740,530);const after=await win.boundingBox();expect(after.x).toBeCloseTo(before.x+50,0);expect(after.y).toBeCloseTo(before.y+37.5,0);
 expect(await page.evaluate(()=>inputCalls.filter(r=>r.action==='domPointer').length)).toBe(0);
});

test('runtime native failure replays one click without inventing a double click',async({page})=>{
 const flush=await boot(page);
 await page.evaluate(()=>{
  window.activations=0;window.doubleActivations=0;const b=document.createElement('button');b.textContent='Runtime fallback';b.onclick=()=>window.activations++;b.ondblclick=()=>window.doubleActivations++;XP.openWindow({id:'runtime-fallback',title:'Fallback',x:220,y:150,width:420,height:280,content:b});
  const original=WinoidNative.postMessage;WinoidNative.postMessage=raw=>{const r=JSON.parse(raw);if(r.action==='domPointer'&&r.eventType==='click'){setTimeout(()=>{XP.deviceInfo.trustedPointer=false;XP.desktopInput({action:'pointer',type:'click',x:r.x,y:r.y,button:0,buttons:0,fallback:true});},0);}else original(raw);};
 });
 const r=await page.locator('[data-window-id="runtime-fallback"] button').filter({hasText:'Runtime fallback'}).boundingBox();await tap(page,{x:r.x+15,y:r.y+10},flush);await expect.poll(()=>page.evaluate(()=>activations)).toBe(1);expect(await page.evaluate(()=>doubleActivations)).toBe(0);
});

test('stationary hold never presses or long-clicks a button, then a quick tap still clicks once',async({page})=>{
 const flush=await boot(page);
 await page.evaluate(()=>{window.holdClicks=0;window.holdDowns=0;const b=document.createElement('button');b.textContent='Hold without click';b.onclick=()=>holdClicks++;b.onpointerdown=()=>holdDowns++;XP.openWindow({id:'hold-intent',title:'Hold intent',x:220,y:150,width:420,height:280,content:b});});
 const r=await page.locator('[data-window-id="hold-intent"] button').filter({hasText:'Hold without click'}).boundingBox(),p={x:r.x+15,y:r.y+10};
 await position(page,p);await flush();await contact(page,'start');await page.waitForTimeout(750);await flush();
 expect(await page.evaluate(()=>holdDowns)).toBe(0);
 await contact(page,'end');await flush();expect(await page.evaluate(()=>holdClicks)).toBe(0);
 await tap(page,p,flush);expect(await page.evaluate(()=>({downs:holdDowns,clicks:holdClicks}))).toEqual({downs:1,clicks:1});
});

test('drag release returns to the original native route after capability changes',async({page})=>{
 const flush=await boot(page);
 await page.evaluate(()=>XP.openWindow({id:'route-drag',title:'Route drag',x:220,y:150,width:420,height:280}));
 const win=page.locator('[data-window-id="route-drag"]'),before=await win.boundingBox();
 await position(page,{x:before.x+100,y:before.y+15});await flush();await contact(page,'start');await page.waitForTimeout(650);
 await contact(page,'move',740,530);await flush();
 await page.evaluate(()=>{XP.deviceInfo.trustedPointer=false;});
 await contact(page,'end',740,530);await flush();
 expect(await page.evaluate(()=>inputCalls.filter(r=>r.action==='domPointer'&&r.eventType==='down').length)).toBe(1);
 expect(await page.evaluate(()=>inputCalls.filter(r=>r.action==='domPointer'&&r.eventType==='up').length)).toBe(1);
 const after=await win.boundingBox();await page.mouse.move(900,600);await flush();expect(await win.boundingBox()).toEqual(after);
});

test('DOM drag keeps its release route when native support becomes available',async({page})=>{
 const flush=await boot(page,false);
 await page.evaluate(()=>XP.openWindow({id:'dom-route',title:'DOM route',x:220,y:150,width:420,height:280}));
 const win=page.locator('[data-window-id="dom-route"]'),before=await win.boundingBox();
 await position(page,{x:before.x+100,y:before.y+15});await contact(page,'start');await page.waitForTimeout(650);await contact(page,'move',740,530);
 await page.evaluate(()=>{XP.deviceInfo.trustedPointer=true;});await contact(page,'end',740,530);await flush();
 const after=await win.boundingBox();expect(after.x).toBeCloseTo(before.x+50,0);
 expect(await page.evaluate(()=>inputCalls.filter(r=>r.action==='domPointer'&&['down','up','cancel'].includes(r.eventType)))).toEqual([]);
 await page.mouse.move(900,600);expect(await win.boundingBox()).toEqual(after);
});

test('a fresh contact cancels a lost terminal and an empty move snapshot releases a drag',async({page})=>{
 const flush=await boot(page);
 await page.evaluate(()=>XP.openWindow({id:'lost-release',title:'Lost release',x:220,y:150,width:420,height:280}));
 const win=page.locator('[data-window-id="lost-release"]'),before=await win.boundingBox();
 await position(page,{x:before.x+100,y:before.y+15});await flush();await contact(page,'start');await page.waitForTimeout(650);await contact(page,'move',740,530);await flush();
 await contact(page,'start');await flush();
 expect(await page.evaluate(()=>inputCalls.filter(r=>r.action==='domPointer'&&r.eventType==='cancel').length)).toBe(1);
 await page.waitForTimeout(650);await contact(page,'move',730,520);await flush();
 await page.evaluate(()=>XP.desktopInput({action:'touch',type:'move',points:[],changed:[]}));await flush();
 expect(await page.evaluate(()=>inputCalls.filter(r=>r.action==='domPointer'&&r.eventType==='cancel').length)).toBe(2);
 const after=await win.boundingBox();await page.mouse.move(900,600);expect(await win.boundingBox()).toEqual(after);
});

test('gesture identifiers follow drag events and stale termination cannot release the next gesture',async({page})=>{
 const flush=await boot(page);
 await page.evaluate(()=>XP.openWindow({id:'gesture-route',title:'Gesture route',x:220,y:150,width:420,height:280}));
 const win=page.locator('[data-window-id="gesture-route"]'),before=await win.boundingBox();
 const send=async(type,gestureId,x=700,y=500)=>page.evaluate(({type,gestureId,x,y})=>XP.desktopInput({action:'touch',type,gestureId,points:type==='end'||type==='cancel'?[]:[{id:1,x,y}],changed:[]}),{type,gestureId,x,y});
 await position(page,{x:before.x+100,y:before.y+15});await flush();
 await send('start',101);await page.waitForTimeout(650);await send('move',101,730,520);await flush();
 await send('start',102);await flush();await page.waitForTimeout(650);await send('move',102,730,520);await flush();
 expect(await send('end',101)).toBe(false);
 expect(await page.evaluate(()=>inputCalls.filter(r=>r.action==='domPointer'&&r.gestureId===102&&r.eventType==='up').length)).toBe(0);
 await send('end',102);await flush();
 expect(await page.evaluate(()=>inputCalls.filter(r=>r.action==='domPointer'&&r.eventType==='down').map(r=>r.gestureId))).toEqual([101,102]);
 expect(await page.evaluate(()=>inputCalls.filter(r=>r.action==='domPointer'&&r.eventType==='cancel').map(r=>r.gestureId))).toEqual([101]);
 expect(await page.evaluate(()=>inputCalls.filter(r=>r.action==='domPointer'&&r.eventType==='up').map(r=>r.gestureId))).toEqual([102]);
 const after=await win.boundingBox();await page.mouse.move(900,600);expect(await win.boundingBox()).toEqual(after);
});

test('native roundtrip changes range values and pages and drags a window scrollbar',async({page})=>{
 const flush=await boot(page);
 await page.evaluate(()=>{
  const n=document.createElement('div');n.style.cssText='height:100%;display:flex;flex-direction:column';
  const range=document.createElement('input');range.type='range';range.min=0;range.max=100;range.value=0;range.className='native-range';range.style.width='260px';n.append(range);
  const list=document.createElement('div');list.className='native-scroll';list.style.cssText='overflow:auto;flex:1;min-height:0';
  for(let i=0;i<100;i++){const row=document.createElement('div');row.textContent='Row '+i;row.style.height='25px';list.append(row);}n.append(list);
  XP.openWindow({id:'native-controls',title:'Controls',x:220,y:150,width:420,height:280,content:n});
 });
 const win=page.locator('[data-window-id="native-controls"]');
 const range=win.locator('.native-range'),rr=await range.boundingBox();
 await tap(page,{x:rr.x+rr.width*.75,y:rr.y+rr.height/2},flush);await expect.poll(()=>range.inputValue()).not.toBe('0');
 await expect.poll(()=>win.locator('.xp-scrollbar-y:not([hidden])').count()).toBe(1);
 const r=await win.locator('.xp-scrollbar-y:not([hidden])').boundingBox();
 await tap(page,{x:r.x+r.width/2,y:r.y+r.height-35},flush);
 await expect.poll(()=>win.locator('.native-scroll').evaluate(n=>n.scrollTop)).toBeGreaterThan(100);
 const thumb=await win.locator('.xp-scrollbar-y:not([hidden]) .xp-scroll-thumb').boundingBox();
 await position(page,{x:thumb.x+thumb.width/2,y:thumb.y+thumb.height/2});await flush();await contact(page,'start');await page.waitForTimeout(650);await flush();
 await contact(page,'move',700,550);await flush();await contact(page,'end',700,550);await flush();
 await expect.poll(()=>win.locator('.native-scroll').evaluate(n=>n.scrollTop)).toBeGreaterThan(500);
});

test('physical lift retires the actual Chromium drag owner even when native UP is lost',async({page})=>{
 const flush=await boot(page,true,{dropNativeUp:true});
 await page.evaluate(()=>{window.dragPointerIds=[];document.addEventListener('pointerdown',e=>dragPointerIds.push(e.pointerId),true);XP.openWindow({id:'lost-native-up',title:'Lost native UP',x:220,y:150,width:420,height:280});});
 const win=page.locator('[data-window-id="lost-native-up"]'),before=await win.boundingBox();
 await position(page,{x:before.x+100,y:before.y+15});await flush();await contact(page,'start');await page.waitForTimeout(650);
 await contact(page,'move',740,530);await flush();const moved=await win.boundingBox();expect(moved.x).toBeGreaterThan(before.x);
 expect(await page.evaluate(()=>dragPointerIds.includes(1))).toBe(true);
 await contact(page,'end',740,530);await flush();
 await page.mouse.move(900,600);expect(await win.boundingBox()).toEqual(moved);
 await expect(page.locator('#selection-box')).toBeHidden();
 expect(await page.evaluate(()=>document.getElementById('screen').dataset.cursor||'')).not.toBe('move');
 await page.mouse.move(-1,-1);await page.mouse.up();
});

test('a quick second tap with movement cannot arm a pressed drag',async({page})=>{
 const flush=await boot(page);
 await page.evaluate(()=>XP.openWindow({id:'second-tap',title:'Second tap',x:220,y:150,width:420,height:280}));
 const win=page.locator('[data-window-id="second-tap"]'),before=await win.boundingBox(),p={x:before.x+100,y:before.y+15};
 await tap(page,p,flush);await contact(page,'start');await contact(page,'move',724,516);await flush();await contact(page,'end',724,516);await flush();
 expect(await page.evaluate(()=>inputCalls.filter(r=>r.action==='domPointer'&&r.eventType==='down').length)).toBe(0);
 expect(await win.boundingBox()).toEqual(before);
});

test('zero-button mouse motion recovers a lost DOM release before moving the window',async({page})=>{
 await boot(page,false);await page.evaluate(()=>XP.openWindow({id:'zero-buttons',title:'Zero buttons',x:220,y:150,width:420,height:280}));
 const win=page.locator('[data-window-id="zero-buttons"]'),before=await win.boundingBox();
 await win.locator('.xp-titlebar').dispatchEvent('pointerdown',{pointerId:77,pointerType:'mouse',button:0,buttons:1,clientX:before.x+100,clientY:before.y+15});
 await page.evaluate(()=>document.dispatchEvent(new PointerEvent('pointermove',{bubbles:true,pointerId:77,pointerType:'mouse',buttons:0,clientX:900,clientY:600})));
 expect(await win.boundingBox()).toEqual(before);
});

test('lost native UP retires a captured scrollbar thumb before later mouse motion',async({page})=>{
 const flush=await boot(page,true,{dropNativeUp:true});
 await page.evaluate(()=>{const list=document.createElement('div');list.className='release-scroll';list.style.cssText='overflow:auto;height:100%';for(let i=0;i<100;i++){const row=document.createElement('div');row.textContent='Row '+i;row.style.height='25px';list.append(row);}XP.openWindow({id:'lost-scroll-up',title:'Lost scrollbar UP',x:220,y:150,width:420,height:280,content:list});});
 const win=page.locator('[data-window-id="lost-scroll-up"]');await expect.poll(()=>win.locator('.xp-scrollbar-y:not([hidden])').count()).toBe(1);
 const thumb=await win.locator('.xp-scrollbar-y:not([hidden]) .xp-scroll-thumb').boundingBox();
 await position(page,{x:thumb.x+thumb.width/2,y:thumb.y+thumb.height/2});await flush();await contact(page,'start');await page.waitForTimeout(650);await contact(page,'move',700,540);await flush();
 const before=await win.locator('.release-scroll').evaluate(n=>n.scrollTop);expect(before).toBeGreaterThan(100);
 await contact(page,'end',700,540);await flush();await page.mouse.move(900,650);
 expect(await win.locator('.release-scroll').evaluate(n=>n.scrollTop)).toBe(before);
 await page.mouse.move(-1,-1);await page.mouse.up();
});

test('lost native UP finishes and saves an icon drag with the real pointer id',async({page})=>{
 const flush=await boot(page,true,{dropNativeUp:true});const icon=page.locator('.desktop-icon[data-id="computer"]'),before=await icon.boundingBox();
 await position(page,{x:before.x+20,y:before.y+20});await flush();await contact(page,'start');await page.waitForTimeout(650);await contact(page,'move',740,530);await flush();
 const after=await icon.boundingBox();expect(after.x).toBeGreaterThan(before.x);
 await contact(page,'end',740,530);await flush();await expect(icon).not.toHaveClass(/dragging/);
 expect(await page.evaluate(()=>XP.getSetting('iconPositions',{}).computer)).toEqual({x:after.x,y:after.y});
 await page.mouse.move(900,650);expect(await icon.boundingBox()).toEqual(after);
 await page.mouse.move(-1,-1);await page.mouse.up();
});
