import {test,expect} from '@playwright/test';

test.beforeEach(async({page})=>{
 await page.addInitScript(()=>localStorage.setItem('winoid.setting.welcomed','true'));
 await page.goto('/');await page.waitForFunction(()=>XP?.appsReady);
 await page.evaluate(()=>{XP.saveSetting('inputMode','trackpad');XP.applySettings();});
});

async function contact(page,type,dx=0,dy=0){
 await page.evaluate(({type,dx,dy})=>XP.desktopInput({action:'touch',type,points:type==='end'||type==='cancel'?[]:[{id:1,x:700+dx,y:500+dy}],changed:[{id:1,x:700+dx,y:500+dy}]}),{type,dx,dy});
}
async function position(page,point){
 await page.evaluate(p=>XP.desktopInput({action:'pointer',type:'move',x:p.x,y:p.y,buttons:0}),point);
}

test('native contacts use single hold to drag titlebar and cancel releases it',async({page})=>{
 await page.evaluate(()=>XP.openWindow({id:'hold',title:'Hold',x:220,y:150,width:420,height:280}));
 const win=page.locator('.xp-window[data-window-id="hold"]'),before=await win.boundingBox();
 await position(page,{x:before.x+100,y:before.y+15});
 await contact(page,'start');await page.waitForTimeout(650);
 await expect(page.locator('#virtual-cursor')).toHaveAttribute('data-kind','default');
 await contact(page,'move',32,24);await expect(page.locator('#virtual-cursor')).toHaveAttribute('data-kind','move');await contact(page,'cancel',32,24);
 const after=await win.boundingBox();expect(after.x).toBeCloseTo(before.x+40,0);expect(after.y).toBeCloseTo(before.y+30,0);
 await contact(page,'start');await contact(page,'move',20,20);await contact(page,'end',20,20);
 expect(await win.boundingBox()).toEqual(after);await expect(page.locator('#context-menu')).toBeHidden();
});

test('single hold resizes all eight edges then releases without continued dragging',async({page})=>{
 for(const side of ['n','s','e','w','nw','ne','sw','se']){
  await page.evaluate(()=>XP.openWindow({id:'edge',title:'Edge',x:260,y:180,width:420,height:300}));
  const win=page.locator('.xp-window[data-window-id="edge"]'),before=await win.boundingBox(),r=await win.locator('.resize-'+side).boundingBox();
  await position(page,{x:r.x+r.width/2,y:r.y+r.height/2});expect(await page.evaluate(({x,y})=>document.elementFromPoint(x,y)?.className,{x:r.x+r.width/2,y:r.y+r.height/2}),side).toContain('resize-'+side);await contact(page,'start');await page.waitForTimeout(650);await expect(page.locator('#screen')).toHaveAttribute('data-cursor','');
  const dx=side.includes('e')?24:side.includes('w')?-24:0,dy=side.includes('s')?16:side.includes('n')?-16:0;
  await contact(page,'move',dx,dy);await contact(page,'end',dx,dy);
  const after=await win.boundingBox();expect(after.width,side).toBeCloseTo(before.width+Math.abs(dx)*1.25,0);expect(after.height,side).toBeCloseTo(before.height+Math.abs(dy)*1.25,0);
  expect(after.x,side).toBeCloseTo(before.x+(side.includes('w')?dx*1.25:0),0);expect(after.y,side).toBeCloseTo(before.y+(side.includes('n')?dy*1.25:0),0);
  await position(page,{x:900,y:600});expect(await win.boundingBox()).toEqual(after);await page.evaluate(()=>XP.getWindow('edge').close(true));
 }
});

test('cursor artwork matches actual edge directions and hotspot',async({page})=>{
 const pixels=await page.evaluate(async()=>{
  const result={};for(const name of ['ns','ew','nwse','nesw']){
   const image=new Image();image.src='assets/cursors/xp-size-'+name+'.png';await image.decode();
   const c=document.createElement('canvas');c.width=c.height=32;const ctx=c.getContext('2d');ctx.drawImage(image,0,0);const d=ctx.getImageData(0,0,32,32).data;
   let minX=32,maxX=-1,minY=32,maxY=-1,cov=0;for(let y=0;y<32;y++)for(let x=0;x<32;x++)if(d[(y*32+x)*4+3]){minX=Math.min(minX,x);maxX=Math.max(maxX,x);minY=Math.min(minY,y);maxY=Math.max(maxY,y);cov+=(x-16)*(y-16);}
   result[name]={w:maxX-minX,h:maxY-minY,cov};
  }return result;
 });
 expect(pixels.ns.h).toBeGreaterThan(pixels.ns.w);expect(pixels.ew.w).toBeGreaterThan(pixels.ew.h);expect(pixels.nwse.cov).toBeGreaterThan(0);expect(pixels.nesw.cov).toBeLessThan(0);
});

test('browser forwards one desktop stream, keeps outside release, and sends no polling hover',async({page})=>{
 await page.addInitScript(()=>{
  window.inputCalls=[];
  window.WinoidNative={postMessage(raw){const r=JSON.parse(raw);inputCalls.push(r);if(!r.requestId)return;
   const data=r.type==='browser'?{mode:'reference',sessionId:'unified-test',activeTabId:'one',tabs:[{id:'one',home:false,url:'https://example.org',title:'Browser'}]}:{};
   setTimeout(()=>WinoidNative.onmessage?.({data:JSON.stringify({requestId:r.requestId,type:r.type,ok:true,data})}),0);
  }};
 });
 await page.reload();await page.waitForFunction(()=>XP?.appsReady);await page.evaluate(()=>XP.openBrowser('https://example.org'));
 await expect.poll(()=>page.evaluate(()=>inputCalls.some(r=>r.type==='browserLayout'&&r.visible))).toBe(true);
 await page.evaluate(()=>{window.mark=inputCalls.length;const v=document.querySelector('.app-ie-viewport'),r=v.getBoundingClientRect();XP.desktopInput({action:'pointer',type:'down',x:r.x+24,y:r.y+24,buttons:1});XP.desktopInput({action:'pointer',type:'move',x:r.x-30,y:r.y-40,buttons:1});XP.desktopInput({action:'pointer',type:'up',x:r.x-30,y:r.y-40,buttons:0});});
 await expect.poll(()=>page.evaluate(()=>inputCalls.slice(mark).filter(r=>r.type==='browserInput').map(r=>r.action))).toEqual(['down','move','up']);
 await page.evaluate(()=>{window.mark=inputCalls.length;const c=document.querySelector('#virtual-cursor');c.style.left='450px';c.style.top='350px';});
 await page.waitForTimeout(160);expect(await page.evaluate(()=>inputCalls.slice(mark).filter(r=>r.type==='browserInput'))).toEqual([]);
});

 test('floating controls atomically toggle the same persisted desktop setting',async({page})=>{
 const result=await page.evaluate(()=>{
  for(let i=0;i<2;i++)XP.desktopInput({action:'setting',name:'mouseControlMode',operation:'toggle'});
  XP.desktopInput({action:'setting',name:'mouseCursorEnabled',value:true});
  for(let i=0;i<3;i++)XP.desktopInput({action:'setting',name:'mouseCursorEnabled',operation:'toggle'});
  return {mode:XP.getSetting('inputMode'),cursor:XP.getSetting('mouseCursorEnabled')};
 });expect(result).toEqual({mode:'trackpad',cursor:false});
 await page.reload();await page.waitForFunction(()=>XP?.appsReady);expect(await page.evaluate(()=>XP.getSetting('mouseCursorEnabled'))).toBe(false);
});


test('a stationary first hold grabs a window and releases',async({page})=>{
 await page.evaluate(()=>XP.openWindow({id:'single-hold',title:'Single',x:220,y:150,width:420,height:280}));
 const win=page.locator('[data-window-id="single-hold"]'),before=await win.boundingBox();
 await position(page,{x:before.x+100,y:before.y+15});await contact(page,'start');await page.waitForTimeout(650);
 await contact(page,'move',40,30);await contact(page,'end',40,30);const after=await win.boundingBox();expect(after.x).toBeCloseTo(before.x+50,0);await position(page,{x:900,y:600});expect(await win.boundingBox()).toEqual(after);
});

test('browser trackpad tap forwards exactly one full click',async({page})=>{
 await page.addInitScript(()=>{
  window.inputCalls=[];window.WinoidNative={postMessage(raw){const r=JSON.parse(raw);inputCalls.push(r);if(!r.requestId)return;
   const data=r.type==='browser'?{mode:'reference',sessionId:'tap-test',activeTabId:'one',tabs:[{id:'one',home:false,url:'https://example.org',title:'Browser'}]}:{};
   setTimeout(()=>WinoidNative.onmessage?.({data:JSON.stringify({requestId:r.requestId,type:r.type,ok:true,data})}),0);
  }};
 });
 await page.reload();await page.waitForFunction(()=>XP?.appsReady);await page.evaluate(()=>{XP.saveSetting('inputMode','trackpad');XP.applySettings();XP.openBrowser('https://example.org');});
 await expect.poll(()=>page.evaluate(()=>inputCalls.some(r=>r.type==='browserLayout'&&r.visible))).toBe(true);
 const r=await page.locator('.app-ie-viewport').boundingBox();await position(page,{x:r.x+60,y:r.y+60});await page.evaluate(()=>window.mark=inputCalls.length);
 await contact(page,'start');await contact(page,'end');
 await expect.poll(()=>page.evaluate(()=>inputCalls.slice(mark).filter(r=>r.type==='browserInput'&&r.action!=='move').map(r=>r.action))).toEqual(['click']);
});

test('browser cannot steal another windows pointer release by hit coordinates',async({page})=>{
 await page.addInitScript(()=>{
  window.inputCalls=[];window.WinoidNative={postMessage(raw){const r=JSON.parse(raw);inputCalls.push(r);if(!r.requestId)return;
   const data=r.type==='browser'?{mode:'reference',sessionId:'release-test',activeTabId:'one',tabs:[{id:'one',home:false,url:'https://example.org',title:'Browser'}]}:{};
   setTimeout(()=>WinoidNative.onmessage?.({data:JSON.stringify({requestId:r.requestId,type:r.type,ok:true,data})}),0);
  }};
 });
 await page.reload();await page.waitForFunction(()=>XP?.appsReady);await page.evaluate(()=>XP.openBrowser('https://example.org'));
 await expect.poll(()=>page.evaluate(()=>inputCalls.some(r=>r.type==='browserLayout'&&r.visible))).toBe(true);
 const result=await page.evaluate(()=>{
  const v=document.querySelector('.app-ie-viewport'),r=v.getBoundingClientRect(),other=document.createElement('div');document.body.append(other);
  let released=false;other.addEventListener('pointerup',()=>released=true);const mark=inputCalls.length;
  other.dispatchEvent(new PointerEvent('pointerup',{bubbles:true,clientX:r.x+40,clientY:r.y+40,pointerType:'mouse',pointerId:999}));other.remove();
  return {released,forwarded:inputCalls.slice(mark).filter(r=>r.type==='browserInput')};
 });expect(result).toEqual({released:true,forwarded:[]});
});


test('browser leaves unowned terminal events on its viewport available to desktop cleanup',async({page})=>{
 await page.addInitScript(()=>{
  window.inputCalls=[];window.WinoidNative={postMessage(raw){const r=JSON.parse(raw);inputCalls.push(r);if(!r.requestId)return;
   const data=r.type==='browser'?{mode:'reference',sessionId:'unowned-release-test',activeTabId:'one',tabs:[{id:'one',home:false,url:'https://example.org',title:'Browser'}]}:{};
   setTimeout(()=>WinoidNative.onmessage?.({data:JSON.stringify({requestId:r.requestId,type:r.type,ok:true,data})}),0);
  }};
 });
 await page.reload();await page.waitForFunction(()=>XP?.appsReady);await page.evaluate(()=>XP.openBrowser('https://example.org'));
 await expect.poll(()=>page.evaluate(()=>inputCalls.some(r=>r.type==='browserLayout'&&r.visible))).toBe(true);
 const result=await page.evaluate(()=>{
  const viewport=document.querySelector('.app-ie-viewport'),r=viewport.getBoundingClientRect(),received=[];
  const cleanup=event=>received.push(event.type);
  document.addEventListener('pointerup',cleanup);document.addEventListener('pointercancel',cleanup);
  const mark=inputCalls.length;
  for(const type of ['pointerup','pointercancel'])viewport.dispatchEvent(new PointerEvent(type,{bubbles:true,cancelable:true,clientX:r.x+40,clientY:r.y+40,pointerType:'mouse',pointerId:1,buttons:0}));
  document.removeEventListener('pointerup',cleanup);document.removeEventListener('pointercancel',cleanup);
  return {received,forwarded:inputCalls.slice(mark).filter(r=>r.type==='browserInput')};
 });
 expect(result).toEqual({received:['pointerup','pointercancel'],forwarded:[]});
});


test('all window scrollbars page on track click and single hold drags thumb',async({page})=>{
 await page.evaluate(()=>{const n=document.createElement('div');n.className='scroll-fixture';Object.assign(n.style,{overflow:'auto',width:'100%',height:'100%'});for(let i=0;i<100;i++){const row=document.createElement('div');row.textContent='Row '+i;row.style.height='25px';n.append(row);}XP.openWindow({id:'scroll-test',title:'Scroll',x:220,y:150,width:420,height:280,content:n});});
 const win=page.locator('[data-window-id="scroll-test"]');
 await expect.poll(()=>win.locator('.xp-scrollbar-y:not([hidden])').count()).toBe(1);
 const r=await win.locator('.xp-scrollbar-y:not([hidden])').boundingBox();await position(page,{x:r.x+r.width/2,y:r.y+r.height-35});await contact(page,'start');await contact(page,'end');
 await expect.poll(()=>win.locator('.scroll-fixture').evaluate(n=>n.scrollTop)).toBeGreaterThan(100);
 await page.waitForTimeout(120);const thumb=await win.locator('.xp-scrollbar-y:not([hidden]) .xp-scroll-thumb').boundingBox();
 await position(page,{x:thumb.x+thumb.width/2,y:thumb.y+thumb.height/2});await contact(page,'start');await page.waitForTimeout(650);await contact(page,'move',0,50);await contact(page,'end',0,50);
 const after=await win.locator('.scroll-fixture').evaluate(n=>n.scrollTop);expect(after).toBeGreaterThan(500);
 await position(page,{x:900,y:600});expect(await win.locator('.scroll-fixture').evaluate(n=>n.scrollTop)).toBe(after);
});
