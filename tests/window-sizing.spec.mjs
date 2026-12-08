import {test,expect} from '@playwright/test';

async function boot(page,{trusted=true,scale=100}={}) {
  await page.addInitScript(({trusted,scale})=>{
    localStorage.setItem('winoid.setting.welcomed','true');
    localStorage.setItem('winoid.setting.uiScale',JSON.stringify(scale));
    window.nativeSizeCalls=[];
    window.WinoidNative={postMessage(raw){
      const request=JSON.parse(raw);nativeSizeCalls.push(request);
      // Native injection is deliberately unavailable: desktop-owned border
      // gestures must complete without an asynchronous Chromium round-trip.
      if(request.requestId)setTimeout(()=>WinoidNative.onmessage?.({data:JSON.stringify({requestId:request.requestId,type:request.type,ok:true,data:request.type==='getDeviceInfo'?{trustedPointer:trusted}:{}})}),0);
    }};
  },{trusted,scale});
  await page.goto('/');await page.waitForFunction(()=>XP?.appsReady&&XP.deviceInfo?.trustedPointer!==undefined);
  await page.evaluate(()=>{XP.saveSetting('inputMode','trackpad');XP.applySettings();XP.openWindow({id:'resize-test',title:'Resize test',x:220,y:150,width:420,height:300,minWidth:240,minHeight:150});});
}
async function position(page,x,y){await page.evaluate(({x,y})=>XP.desktopInput({action:'pointer',type:'move',x,y,buttons:0}),{x,y});}
async function contact(page,type,dx=0,dy=0){await page.evaluate(({type,dx,dy})=>XP.desktopInput({action:'touch',type,points:type==='end'||type==='cancel'?[]:[{id:1,x:700+dx,y:500+dy}],changed:[{id:1,x:700+dx,y:500+dy}]}),{type,dx,dy});}
const geometry=page=>page.evaluate(()=>({...XP.getWindow('resize-test').box}));

for(const scale of [100,125])test(`all eight borders resize without waiting for native injection at scale ${scale}`,async({page})=>{
  await boot(page,{scale});
  const win=page.locator('[data-window-id="resize-test"]');
  for(const side of ['n','s','e','w','nw','ne','sw','se']){
    await page.evaluate(()=>{const w=XP.getWindow('resize-test');Object.assign(w.box,{x:220,y:150,width:420,height:300});Object.assign(w.el.style,{left:'220px',top:'150px',width:'420px',height:'300px'});});
    const before=await win.boundingBox(),r=await win.locator('.resize-'+side).boundingBox();
    await position(page,r.x+r.width/2,r.y+r.height/2);await contact(page,'start');await page.waitForTimeout(650);
    const dx=side.includes('e')?24:side.includes('w')?-24:0,dy=side.includes('s')?16:side.includes('n')?-16:0;
    await contact(page,'move',dx,dy);await contact(page,'end',dx,dy);
    const after=await win.boundingBox();
    expect(after.width,side).toBeCloseTo(before.width+Math.abs(dx)*1.25,0);expect(after.height,side).toBeCloseTo(before.height+Math.abs(dy)*1.25,0);
    expect(after.x,side).toBeCloseTo(before.x+(side.includes('w')?dx*1.25:0),0);expect(after.y,side).toBeCloseTo(before.y+(side.includes('n')?dy*1.25:0),0);
    await position(page,950,650);expect(await win.boundingBox(),side+' release').toEqual(after);
  }
  expect(await page.evaluate(()=>nativeSizeCalls.filter(r=>r.action==='domPointer'&&['down','up'].includes(r.eventType)))).toEqual([]);
});

test('edges have usable hit areas above application scrollbars',async({page})=>{
  await boot(page);
  const edges=await page.evaluate(()=>[...XP.getWindow('resize-test').el.querySelectorAll('.resize-handle')].map(h=>{const r=h.getBoundingClientRect();return {side:h.className,thickness:Math.min(r.width,r.height),z:Number(getComputedStyle(h).zIndex)};}));
  for(const edge of edges){expect(edge.thickness,edge.side).toBeGreaterThanOrEqual(6);expect(edge.z).toBeGreaterThan(8);}
});

async function openSizeMenu(page,from='task'){
  const win=page.locator('[data-window-id="resize-test"]');
  if(from==='status'){
    await page.evaluate(()=>{const s=document.createElement('div');s.className='app-status';s.textContent='Ready';XP.getWindow('resize-test').body.append(s);});
    await win.locator('.app-status').click({button:'right'});
  }else if(from==='title')await win.locator('.xp-titlebar').click({button:'right'});
  else await page.locator('.task-button').filter({hasText:'Resize test'}).click({button:'right'});
  const command=page.getByRole('menuitem',{name:'改变大小',exact:true}),r=await command.boundingBox();
  await command.click();return {x:r.x+r.width/2,y:r.y+r.height/2};
}
for(const source of ['task','title','status'])test(`${source} Size command grabs the bottom-right immediately without an input dialog`,async({page})=>{
  await boot(page,{trusted:false});const before=await geometry(page);await openSizeMenu(page,source);
  await expect(page.locator('.window-size-capture')).toBeVisible();await expect(page.getByRole('dialog')).toHaveCount(0);
  const cursor=await page.evaluate(()=>XP.cursorState());expect(cursor.kind).toBe('nwse-resize');
  expect(cursor.x).toBeCloseTo(before.x+before.width-2,0);expect(cursor.y).toBeCloseTo(before.y+before.height-2,0);
  await position(page,cursor.x+70,cursor.y+45);const after=await geometry(page);
  expect(after).toEqual({...before,width:before.width+70,height:before.height+45});
  await page.evaluate(()=>{const c=XP.cursorState();XP.desktopInput({action:'pointer',type:'click',x:c.x,y:c.y,button:0});});
  await expect(page.locator('.window-size-capture')).toHaveCount(0);await position(page,950,650);expect(await geometry(page)).toEqual(after);
});

test('physical mouse moves the selected bottom-right edge and a click commits',async({page})=>{
  await boot(page,{trusted:false});const before=await geometry(page),origin=await openSizeMenu(page,'title');
  await page.mouse.move(origin.x+50,origin.y+35,{steps:4});
  expect(await geometry(page)).toEqual({...before,width:before.width+50,height:before.height+35});
  await page.mouse.click(origin.x+50,origin.y+35);await expect(page.locator('.window-size-capture')).toHaveCount(0);
  const after=await geometry(page);await page.mouse.move(950,650);expect(await geometry(page)).toEqual(after);
});

test('Size supports touchpad drag, cancellation, keyboard confirmation and limits',async({page})=>{
  await boot(page,{trusted:false});const before=await geometry(page);await openSizeMenu(page);
  await contact(page,'start');await contact(page,'move',32,24);expect(await geometry(page)).toEqual({...before,width:before.width+40,height:before.height+30});
  await contact(page,'cancel',32,24);expect(await geometry(page)).toEqual(before);await expect(page.locator('.window-size-capture')).toHaveCount(0);
  await openSizeMenu(page);await page.keyboard.press('ArrowRight');await page.keyboard.press('Shift+ArrowDown');
  expect(await geometry(page)).toEqual({...before,width:before.width+10,height:before.height+20});
  await page.keyboard.press('Escape');expect(await geometry(page)).toEqual(before);
  await openSizeMenu(page);await contact(page,'start');await contact(page,'move',32,24);await contact(page,'end',32,24);
  await expect(page.locator('.window-size-capture')).toHaveCount(0);expect(await geometry(page)).toEqual({...before,width:before.width+40,height:before.height+30});
  await openSizeMenu(page);const cursor=await page.evaluate(()=>XP.cursorState());await position(page,0,0);const smallest=await geometry(page);expect(smallest.width).toBe(240);expect(smallest.height).toBe(150);
  await page.keyboard.press('Control+ArrowRight');await page.keyboard.press('Enter');expect((await geometry(page)).width).toBe(241);await expect(page.locator('.window-size-capture')).toHaveCount(0);
});

test('maximized and fixed windows disable Size; closing an actively sized window removes capture',async({page})=>{
  await boot(page,{trusted:false});await openSizeMenu(page);await page.evaluate(()=>XP.getWindow('resize-test').close(true));await expect(page.locator('.window-size-capture')).toHaveCount(0);
  await page.evaluate(()=>{const w=XP.openWindow({id:'resize-test',title:'Resize test'});w.maximize();});
  await page.locator('[data-window-id="resize-test"] .xp-titlebar').click({button:'right'});await expect(page.getByRole('menuitem',{name:'改变大小',exact:true})).toBeDisabled();
  await page.keyboard.press('Escape');await page.evaluate(()=>XP.openWindow({id:'fixed-size',title:'Fixed size',resizable:false}));
  await page.locator('[data-window-id="fixed-size"] .xp-titlebar').click({button:'right'});await expect(page.getByRole('menuitem',{name:'改变大小',exact:true})).toBeDisabled();
});

test('the painted outer blue frame also starts all eight resize directions',async({page})=>{
  await boot(page);
  for(const side of ['n','s','e','w','nw','ne','sw','se']){
    await page.evaluate(()=>{XP.getWindow('resize-test').close(true);XP.openWindow({id:'resize-test',title:'Resize test',x:220,y:150,width:420,height:300});});
    const win=page.locator('[data-window-id="resize-test"]'),r=await win.boundingBox();
    const x=side.includes('w')?r.x+1:side.includes('e')?r.x+r.width-1:r.x+r.width/2;
    const y=side.includes('n')?r.y+(side.length===2?10:1):side.includes('s')?r.y+r.height-1:r.y+r.height/2;
    const dx=side.includes('e')?24:side.includes('w')?-24:0,dy=side.includes('s')?16:side.includes('n')?-16:0;
    await position(page,x,y);await contact(page,'start');await page.waitForTimeout(650);await contact(page,'move',dx,dy);await contact(page,'end',dx,dy);
    const after=await win.boundingBox();expect(after.width,side).toBeCloseTo(r.width+Math.abs(dx)*1.25,0);expect(after.height,side).toBeCloseTo(r.height+Math.abs(dy)*1.25,0);
  }
});

test('a direct-touch second finger cancels Size and removes its capture surface',async({page})=>{
  await boot(page,{trusted:false});await page.evaluate(()=>{XP.saveSetting('inputMode','direct');XP.applySettings();});
  const before=await geometry(page);await openSizeMenu(page);const c=await page.evaluate(()=>XP.cursorState());await position(page,c.x+30,c.y+20);
  expect((await geometry(page)).width).toBe(before.width+30);
  const touch=await page.context().newCDPSession(page);
  await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:300,y:400,id:1}]});
  await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:300,y:400,id:1},{x:350,y:400,id:2}]});
  await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  await expect(page.locator('.window-size-capture')).toHaveCount(0);expect(await geometry(page)).toEqual(before);
  await page.locator('[data-window-id="resize-test"] .xp-titlebar').click({button:'right'});await expect(page.getByRole('menuitem',{name:'改变大小',exact:true})).toBeEnabled();
});

test('physical edge drag still resizes and stops on release',async({page})=>{
  await boot(page,{trusted:false});
  const win=page.locator('[data-window-id="resize-test"]'),before=await win.boundingBox(),r=await win.locator('.resize-se').boundingBox();
  await page.mouse.move(r.x+r.width/2,r.y+r.height/2);await page.mouse.down();await page.mouse.move(r.x+r.width/2+65,r.y+r.height/2+45,{steps:4});await page.mouse.up();
  const after=await win.boundingBox();expect(after.width).toBeCloseTo(before.width+65,0);expect(after.height).toBeCloseTo(before.height+45,0);
  await page.mouse.move(900,650);expect(await win.boundingBox()).toEqual(after);
});
