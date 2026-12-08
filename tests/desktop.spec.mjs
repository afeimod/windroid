import { test, expect } from '@playwright/test';
import fs from 'node:fs/promises';

const win = (page, id) => page.locator(`.xp-window[data-window-id="${id}"]`);
const launch = (page, app, args) => page.evaluate(([app,args]) => { window.XP.launch(app,args); }, [app,args]);
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('winoid.setting.welcomed','true'));
  await page.goto('/');
  await page.waitForFunction(() => window.XP?.appsReady);
});

test('中文桌面、XP 开始菜单和所有本地资源完整加载', async ({ page }) => {
  const errors=[]; page.on('pageerror', error=>errors.push(error.message));
  await expect(page.locator('#start-button')).toHaveText('开始');
  await expect(page.locator('.desktop-icon[data-id="computer"]')).toHaveText('我的电脑');
  expect(await page.locator('#virtual-cursor').getAttribute('src')).toContain('xp-white-arrow.png');
  expect(await page.locator('#screen').evaluate(node=>getComputedStyle(node).cursor)).toContain('xp-white-arrow.png');
  await page.locator('#start-button').click();
  await expect(page.locator('#start-menu')).toBeVisible();
  await expect(page.locator('#start-menu')).toContainText('关闭计算机');
  await page.locator('#all-programs-button').click();
  await expect(page.locator('#programs-menu')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => [...document.images].every(img=>img.complete && img.naturalWidth>0));
  const missing = await page.evaluate(() => [...document.images].filter(img=>!img.complete || !img.naturalWidth).map(img=>img.getAttribute('src')));
  expect(missing).toEqual([]);
  expect(errors).toEqual([]);
});

test('双击打开、鼠标按住后标题栏拖动、边框缩放、最大化和任务栏切换', async ({ page }) => {
  await page.locator('.desktop-icon[data-id="computer"]').dblclick();
  const explorer=win(page,'explorer'); await expect(explorer).toBeVisible();
  await expect(explorer.locator('.xp-title')).toHaveText('我的电脑');
  const original=await explorer.boundingBox();
  await page.mouse.move(original.x+120,original.y+15);await page.mouse.down();await page.waitForTimeout(700);await page.mouse.move(original.x+180,original.y+55,{steps:6});await page.mouse.up();
  const moved=await explorer.boundingBox();expect(moved.x).toBeCloseTo(original.x+60,0);expect(moved.y).toBeCloseTo(original.y+40,0);
  const handle=await explorer.locator('.resize-se').boundingBox();await page.mouse.move(handle.x+handle.width-2,handle.y+handle.height-2);await page.mouse.down();await page.mouse.move(handle.x+42,handle.y+27,{steps:5});await page.mouse.up();
  expect((await explorer.boundingBox()).width).toBeGreaterThan(moved.width+20);
  await explorer.locator('.win-max').click();await expect(explorer).toHaveClass(/maximized/);expect((await explorer.boundingBox()).width).toBe(1024);
  await explorer.locator('.win-max').click();await explorer.locator('.win-min').click();await expect(explorer).toBeHidden();
  await page.locator('.task-button').filter({hasText:'我的电脑'}).click();await expect(explorer).toBeVisible();
  await page.keyboard.press('Alt+F4');await expect(explorer).toHaveCount(0);
});

test('鼠标支持全部八方向边框缩放，松开后停止跟随', async ({ page }) => {
  for (const side of ['n','s','e','w','nw','ne','sw','se']) {
    await page.evaluate(() => XP.openWindow({id:'resize-probe',title:'Resize probe',x:260,y:180,width:420,height:300}));
    const probe=win(page,'resize-probe'), before=await probe.boundingBox();
    const handle=await probe.locator(`.resize-${side}`).boundingBox();
    const start={x:handle.x+handle.width/2,y:handle.y+handle.height/2};
    const dx=side.includes('e')?28:side.includes('w')?-28:0;
    const dy=side.includes('s')?24:side.includes('n')?-24:0;
    await page.mouse.move(start.x,start.y);await page.mouse.down();
    await page.mouse.move(start.x+dx,start.y+dy,{steps:5});await page.mouse.up();
    const after=await probe.boundingBox();
    expect(after.x,side+' x').toBeCloseTo(before.x+(side.includes('w')?dx:0),0);
    expect(after.y,side+' y').toBeCloseTo(before.y+(side.includes('n')?dy:0),0);
    expect(after.width,side+' width').toBeCloseTo(before.width+Math.abs(dx),0);
    expect(after.height,side+' height').toBeCloseTo(before.height+Math.abs(dy),0);
    await page.mouse.move(start.x+dx+40,start.y+dy+40);
    expect(await probe.boundingBox()).toEqual(after);
    await probe.locator('.win-close').click();
  }
});

test('记事本保存、重启后文件保留、删除与回收站还原', async ({ page }) => {
  await page.locator('#start-button').click();await page.locator('#start-menu .start-left .start-item').filter({hasText:'记事本'}).click();
  await page.locator('.app-notepad-editor').fill('中文 XP 体验\nWindows XP file persistence');
  await page.keyboard.press('Control+s');
  const picker=page.locator('.app-file-picker');await expect(picker).toBeVisible();
  await picker.locator('.app-picker-bottom input').fill('体验记录.txt');
  await picker.locator('.app-dialog-actions button').first().click();
  await expect(win(page,'notepad').locator('.xp-title')).toHaveText('体验记录.txt - 记事本');
  await page.reload();await page.waitForFunction(()=>window.XP?.appsReady);
  await page.locator('.desktop-icon[data-id="documents"]').dblclick();
  const file=page.locator('.app-file-item').filter({hasText:'体验记录.txt'});await expect(file).toBeVisible();
  await file.dblclick();await expect(page.locator('.app-notepad-editor')).toHaveValue('中文 XP 体验\nWindows XP file persistence');
  await page.locator('.xp-window:has(.app-notepad) .win-close').click();
  await file.click({button:'right'});await page.locator('#context-menu button').filter({hasText:/^删除$/}).click();
  await page.locator('.app-dialog-actions button').filter({hasText:'是'}).click();await expect(file).toHaveCount(0);
  await launch(page,'recycle');const recycled=page.locator('.app-file-item').filter({hasText:'体验记录.txt'});await expect(recycled).toBeVisible();
  await recycled.click({button:'right'});await page.locator('#context-menu button').filter({hasText:/^还原$/}).click();
  await launch(page,'documents');await expect(page.locator('.app-file-item').filter({hasText:'体验记录.txt'})).toBeVisible();
});

test('未保存文件退出时可取消，计算器遵循优先级并处理错误', async ({ page }) => {
  await launch(page,'notepad');await page.locator('.app-notepad-editor').fill('不要丢失');await win(page,'notepad').locator('.win-close').click();
  await expect(page.locator('.app-dialog-message')).toContainText('是否保存');
  await page.locator('.app-dialog-actions button').filter({hasText:'取消'}).click();await expect(page.locator('.app-notepad-editor')).toHaveValue('不要丢失');
  await launch(page,'calculator');await page.locator('.app-calc-display').click();await page.keyboard.type('2+3*4');await page.keyboard.press('Enter');await expect(page.locator('.app-calc-display')).toHaveValue('14');
  expect(await page.evaluate(()=>window.XP.calculate('(2+3)*4'))).toBe(20);
  expect(await page.evaluate(()=>{try{window.XP.calculate('8/0');return false;}catch{return true;}})).toBe(true);
});

test('桌面右键新建、中英切换和持久设置', async ({ page }) => {
  await page.locator('#desktop').click({button:'right',position:{x:650,y:360}});
  await page.locator('#context-menu button').filter({hasText:/^新建文件夹$/}).click();
  const prompt=page.locator('.app-dialog');await expect(prompt).toBeVisible();await prompt.locator('input').fill('我的资料');await prompt.getByRole('button',{name:'确定',exact:true}).click();
  await expect(page.locator('.desktop-icon').filter({hasText:'我的资料'})).toBeVisible();
  await page.locator('#language-button').click();await page.locator('#context-menu button').filter({hasText:'English'}).click();
  await page.waitForFunction(()=>window.XP?.lang==='en');
  await expect(page.locator('#start-button')).toHaveText('start');await expect(page.locator('.desktop-icon[data-id="computer"]')).toHaveText('My Computer');
  await launch(page,'control');await expect(page.locator('.xp-window .xp-title')).toContainText(['Control Panel']);
  await page.reload();await page.waitForFunction(()=>window.XP?.lang==='en');await expect(page.locator('#start-button')).toHaveText('start');
});

test('运行窗口和命令提示符执行本地文件命令', async ({ page }) => {
  await launch(page,'run');const run=page.locator('.app-run');await run.locator('input').fill('calc');await run.getByRole('button',{name:'确定',exact:true}).click();await expect(win(page,'calculator')).toBeVisible();
  await launch(page,'cmd');const command=page.locator('.app-cmd input');await command.fill('dir');await command.press('Enter');await expect(page.locator('.app-cmd')).toContainText('Documents');
  await command.fill('echo hello');await command.press('Enter');await expect(page.locator('.app-cmd')).toContainText('hello');
});

test('1024 桌面与开始菜单视觉记录', async ({ page }) => {
  await fs.mkdir('docs/screenshots',{recursive:true});
  await page.screenshot({path:'docs/screenshots/desktop-zh.png'});
  await page.locator('#start-button').click();await page.screenshot({path:'docs/screenshots/start-menu-zh.png'});
  await page.locator('#start-button').click();await launch(page,'display');await launch(page,'winver');await page.screenshot({path:'docs/screenshots/windows-zh.png'});
});

test('手机横屏缩放后窗口和任务栏保持在视口内', async ({ page }) => {
  await page.setViewportSize({width:844,height:390});
  await page.locator('.desktop-icon[data-id="computer"]').dblclick();
  const taskbar=await page.locator('#taskbar').boundingBox(),box=await win(page,'explorer').boundingBox();
  expect(taskbar.y+taskbar.height).toBeLessThanOrEqual(391);expect(box.x+box.width).toBeLessThanOrEqual(845);expect(box.y+box.height).toBeLessThanOrEqual(taskbar.y+1);
});

test('2400x1080 宽屏桌面、窗口关闭符号与菜单均不越界', async ({ page }) => {
  await page.setViewportSize({width:2400,height:1080});
  await launch(page,'notepad');
  const window=page.locator('.xp-window').first(),close=window.locator('.win-close');
  await expect(close).toHaveText('×');await expect(close).toBeVisible();
  const closeBox=await close.boundingBox();expect(closeBox.x+closeBox.width).toBeLessThanOrEqual(2400);expect(closeBox.y+closeBox.height).toBeLessThanOrEqual(1080);
  await page.locator('#start-button').click();
  for(const selector of ['#start-menu']){const box=await page.locator(selector).boundingBox();expect(box.x).toBeGreaterThanOrEqual(0);expect(box.y).toBeGreaterThanOrEqual(0);expect(box.x+box.width).toBeLessThanOrEqual(2400);expect(box.y+box.height).toBeLessThanOrEqual(1080);}
  await page.locator('#all-programs-button').click();
  const programs=await page.locator('#programs-menu').boundingBox();expect(programs.x+programs.width).toBeLessThanOrEqual(2400);expect(programs.y+programs.height).toBeLessThanOrEqual(1080);
  await page.evaluate(()=>XP.showContextMenu(innerWidth,innerHeight,[{label:'Edge check'}]));
  const menu=await page.locator('#context-menu').boundingBox();expect(menu.x).toBeGreaterThanOrEqual(0);expect(menu.y).toBeGreaterThanOrEqual(0);expect(menu.x+menu.width).toBeLessThanOrEqual(2400);expect(menu.y+menu.height).toBeLessThanOrEqual(1080);
});

test('触控板移动不点击，单指长按不右键，双指轻点能选择菜单', async ({ page }) => {
  await page.evaluate(()=>localStorage.setItem('winoid.setting.inputMode',JSON.stringify('trackpad')));
  await page.reload();await page.waitForFunction(()=>window.XP?.appsReady);
  await page.evaluate(()=>{
    const screen=document.querySelector('#screen'),probe=document.createElement('button');probe.id='trackpad-probe';probe.textContent='probe';probe.style.cssText='position:absolute;left:400px;top:230px;width:100px;height:50px;z-index:1';window.trackpadClicks=0;window.trackpadContexts=0;probe.addEventListener('click',()=>window.trackpadClicks++);probe.addEventListener('contextmenu',event=>{event.preventDefault();window.trackpadContexts++;XP.showContextMenu(event.clientX,event.clientY,[{label:'Select probe',action:()=>window.trackpadSelected=(window.trackpadSelected||0)+1}]);});screen.append(probe);
    window.sendTouch=(type,points)=>{const touches=points.map(([clientX,clientY],index)=>({identifier:index+1,clientX,clientY})),event=new Event(type,{bubbles:true,cancelable:true});Object.defineProperties(event,{touches:{value:touches},targetTouches:{value:touches},changedTouches:{value:touches}});screen.dispatchEvent(event);};
    sendTouch('touchstart',[[100,100]]);sendTouch('touchmove',[[120,110]]);sendTouch('touchend',[]);
  });
  await expect.poll(()=>page.evaluate(()=>window.trackpadClicks)).toBe(0);
  const pointer=await page.locator('#virtual-cursor').evaluate(node=>({x:parseFloat(node.style.left),y:parseFloat(node.style.top)}));expect(pointer.x).toBeGreaterThan(400);
  await page.evaluate(({x,y})=>{
    const probe=document.querySelector('#trackpad-probe');probe.style.left=(x-10)+'px';probe.style.top=(y-10)+'px';sendTouch('touchstart',[[200,200]]);sendTouch('touchend',[]);
  },pointer);
  await expect.poll(()=>page.evaluate(()=>window.trackpadClicks)).toBe(1);
  await page.evaluate(()=>{sendTouch('touchstart',[[200,200]]);});
  await page.waitForTimeout(650);await page.evaluate(()=>sendTouch('touchend',[]));
  expect(await page.evaluate(()=>window.trackpadContexts)).toBe(0);
  await page.evaluate(()=>{sendTouch('touchstart',[[200,200],[250,200]]);sendTouch('touchend',[]);});
  await expect.poll(()=>page.evaluate(()=>window.trackpadContexts)).toBe(1);
  const item=page.locator('#context-menu button').filter({hasText:'Select probe'});await expect(item).toBeVisible();
  await page.evaluate(async()=>{
    const box=document.querySelector('#context-menu button').getBoundingClientRect(),scale=XP.scale,cursor=document.querySelector('#virtual-cursor'),x=parseFloat(cursor.style.left),y=parseFloat(cursor.style.top),dx=(box.x+box.width/2)/scale-x,dy=(box.y+box.height/2)/scale-y;
    sendTouch('touchstart',[[300,300]]);sendTouch('touchmove',[[300+dx*scale/1.25,300+dy*scale/1.25]]);sendTouch('touchend',[]);await new Promise(resolve=>setTimeout(resolve,20));sendTouch('touchstart',[[300,300]]);sendTouch('touchend',[]);
  });
  await expect.poll(()=>page.evaluate(()=>window.trackpadSelected)).toBe(1);
});

test('触控板轻点后仍须按住再移动才能拖动并正确松开', async ({ page }) => {
  await page.evaluate(()=>localStorage.setItem('winoid.setting.inputMode',JSON.stringify('trackpad')));
  await page.reload();await page.waitForFunction(()=>window.XP?.appsReady);
  await page.evaluate(()=>{
    const screen=document.querySelector('#screen'),probe=document.createElement('button');probe.id='trackpad-drag-probe';probe.textContent='drag';probe.style.cssText='position:absolute;left:400px;top:230px;width:100px;height:50px;z-index:2';
    window.trackpadDragEvents=[];for(const type of ['pointerdown','pointermove','pointerup','pointercancel','click'])probe.addEventListener(type,event=>trackpadDragEvents.push({type,buttons:event.buttons}));screen.append(probe);
    window.sendTouch=(type,points)=>{const touches=points.map(([clientX,clientY],index)=>({identifier:index+1,clientX,clientY})),event=new Event(type,{bubbles:true,cancelable:true});Object.defineProperties(event,{touches:{value:touches},targetTouches:{value:touches},changedTouches:{value:touches}});screen.dispatchEvent(event);};
    sendTouch('touchstart',[[100,100]]);sendTouch('touchend',[]);
    sendTouch('touchstart',[[100,100]]);
  });
  await page.waitForTimeout(650);
  expect(await page.evaluate(()=>trackpadDragEvents.filter(event=>event.type==='pointerdown').length)).toBe(1);
  await page.evaluate(()=>{sendTouch('touchmove',[[120,100]]);sendTouch('touchend',[]);});
  await expect.poll(()=>page.evaluate(()=>trackpadDragEvents.filter(event=>event.type==='pointermove'&&event.buttons===1).length)).toBeGreaterThan(0);
  const buttons=await page.evaluate(()=>({down:trackpadDragEvents.filter(event=>event.type==='pointerdown').length,up:trackpadDragEvents.filter(event=>event.type==='pointerup').length,click:trackpadDragEvents.filter(event=>event.type==='click').length}));
  expect(buttons.down).toBe(2);expect(buttons.up).toBe(2);expect(buttons.click).toBe(1);
});

async function gestureProbe(page, mode = 'direct') {
  await page.evaluate(mode => {
    XP.saveSetting('inputMode', mode); XP.applySettings();
    const probe = document.createElement('button');
    probe.id = 'gesture-probe'; probe.textContent = 'Gesture probe';
    probe.style.cssText = 'position:absolute;left:380px;top:210px;width:140px;height:70px;z-index:1';
    window.gestureCounts = { click:0, context:0, selected:0, wheel:0 };
    probe.addEventListener('click', () => gestureCounts.click++);
    probe.addEventListener('wheel', () => gestureCounts.wheel++);
    probe.addEventListener('contextmenu', event => {
      event.preventDefault(); gestureCounts.context++;
      XP.showContextMenu(event.clientX, event.clientY, [{label:'Select gesture probe', action:() => gestureCounts.selected++}]);
    });
    document.querySelector('#screen').append(probe);
  }, mode);
}
async function touchInput(page) {
  const client = await page.context().newCDPSession(page);
  return (type, points = []) => client.send('Input.dispatchTouchEvent', {
    type, touchPoints:points.map(([x,y], index) => ({x,y,id:index+1}))
  });
}

test('标准鼠标按住不合成右键，仍支持物理右键', async ({ page }) => {
  await gestureProbe(page);
  await page.mouse.move(420,240);await page.mouse.down();await page.waitForTimeout(750);
  expect(await page.evaluate(()=>gestureCounts.context)).toBe(0);
  await page.mouse.up();expect(await page.evaluate(()=>gestureCounts.click)).toBe(1);
  await page.mouse.click(420,240,{button:'right'});
  expect(await page.evaluate(()=>gestureCounts.context)).toBe(1);
  await page.getByRole('menuitem',{name:'Select gesture probe'}).click();
  expect(await page.evaluate(()=>gestureCounts.selected)).toBe(1);
});

test('触控板同时双指短按和先后双指稳定均触发一次右键', async ({ page }) => {
  await gestureProbe(page, 'trackpad'); const touch = await touchInput(page);
  await touch('touchStart', [[780,510],[840,510]]); await touch('touchEnd');
  expect(await page.evaluate(() => gestureCounts.context)).toBe(1);
  await expect(page.locator('#context-menu')).toBeVisible();
  await page.evaluate(() => XP.hideContextMenu());
  await touch('touchStart', [[780,510]]); await touch('touchStart', [[780,510],[840,510]]);
  expect(await page.evaluate(()=>gestureCounts.context)).toBe(1);
  await touch('touchEnd', [[780,510]]); await touch('touchEnd');
  expect(await page.evaluate(() => gestureCounts)).toEqual({click:0,context:2,selected:0,wheel:0});
  await expect(page.locator('#context-menu')).toBeVisible();
});

test('触控板真实触点和微动不关闭菜单，虚拟点击选中菜单项或关闭菜单', async ({ page }) => {
  await gestureProbe(page, 'trackpad'); const touch = await touchInput(page);
  await page.evaluate(() => document.querySelector('#gesture-probe').dispatchEvent(new MouseEvent('contextmenu', {bubbles:true,cancelable:true,button:2,clientX:400,clientY:230})));
  await touch('touchStart', [[800,550]]); await touch('touchMove', [[801,551]]);
  await expect(page.locator('#context-menu')).toBeVisible();
  // Cancel this contact so the test can position the virtual cursor before clicking an item.
  await touch('touchCancel');
  const item = await page.getByRole('menuitem', {name:'Select gesture probe'}).boundingBox();
  const cursor = await page.locator('#virtual-cursor').evaluate(node => ({x:parseFloat(node.style.left),y:parseFloat(node.style.top),scale:XP.scale}));
  await touch('touchStart', [[700,500]]);
  await touch('touchMove', [[700+(item.x+item.width/2-cursor.x*cursor.scale)/1.25,500+(item.y+item.height/2-cursor.y*cursor.scale)/1.25]]);
  await touch('touchEnd');
  await expect(page.locator('#context-menu')).toBeVisible();
  await touch('touchStart', [[800,550]]); await touch('touchMove', [[801,550]]); await touch('touchEnd');
  expect(await page.evaluate(() => gestureCounts.selected)).toBe(1);
  await expect(page.locator('#context-menu')).toBeHidden();
  // Put a menu far from the virtual cursor: only the completed virtual click should dismiss it.
  await page.evaluate(() => XP.showContextMenu(50,80,[{label:'Outside check'}]));
  await touch('touchStart', [[800,550]]); await touch('touchMove', [[801,551]]);
  await expect(page.locator('#context-menu')).toBeVisible();
  await touch('touchEnd');
  await expect(page.locator('#context-menu')).toBeHidden();
});

test('鼠标短按、移动和取消长按不会误触右键或吞掉下一次点击', async ({ page }) => {
  await gestureProbe(page);
  await page.mouse.click(420,240);
  expect(await page.evaluate(() => gestureCounts.click)).toBe(1);
  await page.mouse.down(); await page.mouse.move(450,240);
  await page.waitForTimeout(650); await page.mouse.up();
  expect(await page.evaluate(() => gestureCounts.context)).toBe(0);
  await page.mouse.down();
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await page.waitForTimeout(650); await page.mouse.up();
  expect(await page.evaluate(() => gestureCounts.context)).toBe(0);
  const clicks = await page.evaluate(() => gestureCounts.click);
  await page.mouse.click(450,240);
  expect(await page.evaluate(() => gestureCounts.click)).toBe(clicks+1);
});

test('触控板双指滚动、剩余单指、取消及三指接触不误触点击或右键', async ({ page }) => {
  await gestureProbe(page, 'trackpad'); const touch = await touchInput(page);
  await page.evaluate(() => {
    const probe=document.querySelector('#gesture-probe'),content=document.createElement('div');
    probe.style.overflowY='auto'; content.style.height='600px'; probe.append(content);
  });
  const cursor = await page.locator('#virtual-cursor').getAttribute('style');
  await touch('touchStart', [[780,510],[840,510]]);
  await touch('touchMove', [[780,480],[840,480]]);
  await page.waitForTimeout(220);
  await touch('touchEnd', [[780,480]]); await touch('touchMove', [[780,450]]); await touch('touchEnd');
  expect(await page.evaluate(() => gestureCounts.wheel)).toBeGreaterThan(0);
  expect(await page.locator('#gesture-probe').evaluate(node => node.scrollTop)).toBeGreaterThan(0);
  expect(await page.locator('#virtual-cursor').getAttribute('style')).toBe(cursor);
  await touch('touchStart', [[780,510],[840,510]]); await touch('touchCancel');
  await touch('touchStart', [[780,510]]); await touch('touchStart', [[780,510],[840,510],[900,510]]); await touch('touchEnd');
  await page.waitForTimeout(650);
  expect(await page.evaluate(() => [gestureCounts.click,gestureCounts.context])).toEqual([0,0]);
  await expect(page.locator('#context-menu')).toBeHidden();
});

test('触控板双指稳定允许微动且只发一次右键，单指接触后取消不点击', async ({ page }) => {
  await gestureProbe(page, 'trackpad'); const touch = await touchInput(page);
  await touch('touchStart', [[780,510],[840,510]]); await touch('touchMove', [[782,511],[841,512]]);
  expect(await page.evaluate(()=>gestureCounts.context)).toBe(0);
  await touch('touchMove', [[783,511],[842,512]]); await touch('touchEnd', [[783,511]]); await touch('touchEnd');
  expect(await page.evaluate(() => gestureCounts)).toEqual({click:0,context:1,selected:0,wheel:0});
  await touch('touchStart', [[780,510]]); await touch('touchCancel');
  await page.waitForTimeout(650);
  expect(await page.evaluate(() => gestureCounts.context)).toBe(1);
  await expect(page.locator('#context-menu')).toBeVisible();
});

test('默认直接触摸单指长按不右键，双指轻点右键且不产生左击', async ({ page }) => {
  await gestureProbe(page); const touch = await touchInput(page);
  await touch('touchStart', [[420,240]]); await touch('touchEnd');
  expect(await page.evaluate(() => gestureCounts.click)).toBe(1);
  await touch('touchStart', [[420,240]]); await page.waitForTimeout(750); await touch('touchEnd');
  expect(await page.evaluate(() => gestureCounts.context)).toBe(0);
  await expect(page.locator('#context-menu')).toBeHidden();
  const clicks = await page.evaluate(() => gestureCounts.click);
  await touch('touchStart', [[420,240],[470,240]]); await touch('touchEnd');
  expect(await page.evaluate(() => [gestureCounts.click,gestureCounts.context])).toEqual([clicks,1]);
  await expect(page.locator('#context-menu')).toBeVisible();
  const item = await page.getByRole('menuitem', {name:'Select gesture probe'}).boundingBox();
  await touch('touchStart', [[item.x+item.width/2,item.y+item.height/2]]); await touch('touchEnd');
  expect(await page.evaluate(() => gestureCounts.selected)).toBe(1);
});

test('直接触摸先后双指只右键一次，移动、取消和三指不触发右键', async ({ page }) => {
  await gestureProbe(page); const touch = await touchInput(page);
  await touch('touchStart', [[420,240]]); await touch('touchStart', [[420,240],[470,240]]);
  await touch('touchEnd', [[420,240]]); await touch('touchEnd');
  expect(await page.evaluate(() => [gestureCounts.click,gestureCounts.context])).toEqual([0,1]);
  await page.evaluate(() => XP.hideContextMenu());
  await touch('touchStart', [[420,240],[470,240]]); await touch('touchMove', [[420,270],[470,270]]); await touch('touchEnd');
  await touch('touchStart', [[420,240],[470,240]]); await touch('touchCancel');
  await touch('touchStart', [[420,240],[470,240],[500,240]]); await touch('touchEnd');
  expect(await page.evaluate(() => [gestureCounts.click,gestureCounts.context])).toEqual([0,1]);
  await expect(page.locator('#context-menu')).toBeHidden();
});

test('直接触摸双指菜单接管标题栏拖动，单指仍能拖动窗口', async ({ page }) => {
  await page.evaluate(() => XP.openWindow({id:'touch-window',title:'Touch window',x:220,y:140,width:420,height:280}));
  const target=win(page,'touch-window'),touch=await touchInput(page),before=await target.boundingBox();
  const x=before.x+110,y=before.y+15;
  await touch('touchStart',[[x,y]]);await touch('touchStart',[[x,y],[x+50,y]]);await touch('touchEnd');
  await expect(page.locator('#context-menu')).toBeVisible();
  expect(await target.boundingBox()).toEqual(before);
  await page.evaluate(()=>XP.hideContextMenu());
  await touch('touchStart',[[x,y]]);await touch('touchMove',[[x+40,y+30]]);await touch('touchEnd');
  const moved=await target.boundingBox();expect(moved.x).toBeCloseTo(before.x+40,0);expect(moved.y).toBeCloseTo(before.y+30,0);
  await touch('touchStart',[[800,500]]);await touch('touchMove',[[820,520]]);await touch('touchEnd');
  expect(await target.boundingBox()).toEqual(moved);
});

test('扫雷默认双指轻点插旗，单指长按不插旗且关闭无异常', async ({ page }) => {
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  await launch(page,'minesweeper');const game=win(page,'minesweeper'),touch=await touchInput(page);
  const cell=await game.locator('.app-mine-cell').first().boundingBox(),x=cell.x+12,y=cell.y+12;
  await touch('touchStart',[[x,y]]);await page.waitForTimeout(750);
  await expect(game.locator('.app-mine-cell').filter({hasText:'⚑'})).toHaveCount(0);await touch('touchCancel');
  await touch('touchStart',[[x,y],[x+48,y]]);await touch('touchEnd');
  await expect(game.locator('.app-mine-cell').first()).toHaveText('⚑');
  await expect(game.locator('.app-mine-cell.open')).toHaveCount(0);
  await game.locator('.win-close').click();await expect(game).toHaveCount(0);expect(errors).toEqual([]);
});

test('内嵌浏览器只接受安全 HTTP(S) URL 并在 XP 窗口内导航', async ({ page }) => {
  await page.addInitScript(()=>{
    window.browserBridgeCalls=[];window.browserLayouts=[];
    window.WinoidNative={postMessage(raw){
      const request=JSON.parse(raw);window.browserBridgeCalls.push(request);
      if(request.type==='browserLayout')window.browserLayouts.push(request);
      let data={};
      if(request.type==='browser'&&request.action==='attach')data={mode:'reference',sessionId:'test-session',activeTabId:'tab-1',tabs:[{id:'tab-1',title:'New Tab',url:'',home:true,loading:false,progress:0,canGoBack:false,canGoForward:false}]};
      else if(request.type==='browser'&&request.action==='navigate')data={mode:'reference',sessionId:'test-session',activeTabId:'tab-1',tabs:[{id:'tab-1',title:request.url,url:request.url,home:false,loading:true,progress:0,canGoBack:true,canGoForward:false}]};
      setTimeout(()=>window.WinoidNative?.onmessage?.({data:JSON.stringify({requestId:request.requestId,type:request.type,ok:true,data})}),0);
    }};
  });
  await page.reload();await page.waitForFunction(()=>window.XP?.appsReady&&window.XP.nativeAvailable);
  const opened=await page.evaluate(async()=>[await XP.openBrowser('https://example.org/path?q=hello'),await XP.openBrowser('http://example.net')]);
  expect(opened).toEqual([true,true]);
  await expect(page.locator('.xp-window[data-window-id="iexplore"]')).toBeVisible();
  await expect.poll(()=>page.evaluate(()=>window.browserLayouts.some(layout=>layout.visible))).toBe(true);
  await expect(page.locator('.app-ie-reference')).toBeVisible();
  for (const selector of ['.app-ie .app-menubar','.app-ie .app-ie-toolbar','.app-ie .app-addressbar','.app-ie .app-ie-tabs','.app-ie .app-ie-progress','.app-ie .app-ie-portal','.app-ie .app-ie-remote']) await expect(page.locator(selector)).toBeHidden();
  const homeLayout=await page.evaluate(()=>window.browserLayouts.find(layout=>layout.visible));
  // Transparent edge handles reserve input without clipping native rendering.
  expect(homeLayout.inputHoles.some(rect=>rect.width>0&&rect.height>0&&(rect.width<=6||rect.height<=6))).toBe(true);
  await expect(page.locator('.app-ie button').first()).toHaveCSS('cursor', /xp-white-arrow\.png/);
  await page.evaluate(()=>{
    XP.saveSetting('inputMode','trackpad');XP.applySettings();
    const viewport=document.querySelector('.app-ie-viewport'),r=viewport.getBoundingClientRect(),x=r.left+24,y=r.top+24;
    const send=(type,buttons)=>viewport.dispatchEvent(new PointerEvent(type,{bubbles:true,cancelable:true,clientX:x,clientY:y,pointerId:77,pointerType:'mouse',button:0,buttons}));
    send('pointerdown',1);send('pointermove',1);send('pointerup',0);
  });
  await expect.poll(()=>page.evaluate(()=>window.browserBridgeCalls.filter(request=>request.type==='browserInput').map(request=>request.action))).toEqual(expect.arrayContaining(['down','move','up']));
  await page.evaluate(async()=>{
    const viewport=document.querySelector('.app-ie-viewport'),r=viewport.getBoundingClientRect(),x=r.left+40,y=r.top+40;
    const send=(type,buttons,dx=0)=>viewport.dispatchEvent(new PointerEvent(type,{bubbles:true,cancelable:true,clientX:x+dx,clientY:y,pointerId:999,pointerType:'mouse',button:0,buttons}));
    window.browserDragStart=window.browserBridgeCalls.length;
    send('pointerdown',1);
    for(let i=1;i<=3;i++){
      document.querySelector('#virtual-cursor').style.left=(x+i*5)/XP.scale+'px';
      document.querySelector('#virtual-cursor').style.top=y/XP.scale+'px';
      send('pointermove',1,i*5);
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    }
    send('pointerup',0,15);
  });
  const drag=await page.evaluate(()=>window.browserBridgeCalls.slice(window.browserDragStart).filter(request=>request.type==='browserInput'&&request.pointerId===999));
  expect(drag.map(request=>request.action)).toEqual(['down','move','move','move','up']);
  expect(drag.filter(request=>request.action==='move').every(request=>request.buttons===1)).toBe(true);
  await page.evaluate(()=>{
    const viewport=document.querySelector('.app-ie-viewport'),win=viewport.closest('.xp-window'),r=viewport.getBoundingClientRect();
    viewport.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,cancelable:true,clientX:r.left+24,clientY:r.top+24,pointerId:78,pointerType:'mouse',button:0,buttons:1}));
    win.dataset.testHidden='';win.style.display='none';window.testBrowserWin=win;
  });
  await expect.poll(()=>page.evaluate(()=>window.browserBridgeCalls.filter(request=>request.type==='browserInput').map(request=>request.action))).toContain('cancel');
  await page.evaluate(()=>{window.testBrowserWin.style.removeProperty('display');delete window.testBrowserWin.dataset.testHidden;});
  await expect.poll(()=>page.evaluate(()=>window.browserLayouts.at(-1)?.visible)).toBe(true);
  await expect.poll(()=>page.evaluate(()=>window.browserBridgeCalls.filter(request=>request.type==='browser'&&request.action==='navigate').map(request=>request.url))).toEqual(['https://example.org/path?q=hello','http://example.net/']);
  expect(await page.evaluate(()=>window.browserBridgeCalls.filter(request=>request.type==='browser').map(request=>request.action))).toContain('attach');
  const rejected=await page.evaluate(()=>XP.openBrowser('javascript:alert(1)'));
  expect(rejected).toBe(false);
  await expect(page.locator('.xp-window[role="dialog"]')).toBeVisible();
  expect(await page.evaluate(()=>window.browserBridgeCalls.filter(request=>request.type==='browser'&&request.action==='navigate').length)).toBe(2);
  await page.evaluate(()=>window.dispatchEvent(new CustomEvent('xp:browser',{detail:{event:'close',sessionId:'test-session'}})));
  await expect(page.locator('.xp-window[data-window-id="iexplore"]')).toBeHidden();
});


test('开始菜单内容与底栏在宽屏和小屏均不重叠',async({page})=>{
  for(const viewport of [{width:2400,height:1080},{width:844,height:390}]){
    await page.setViewportSize(viewport);await page.locator('#start-button').click();
    const geometry=await page.locator('#start-menu').evaluate(menu=>{
      const footer=menu.querySelector('.start-footer').getBoundingClientRect(),cols=menu.querySelector('.start-columns').getBoundingClientRect();
      return {footer:{top:footer.top,bottom:footer.bottom},columns:{top:cols.top,bottom:cols.bottom},menu:menu.getBoundingClientRect().toJSON()};
    });
    expect(geometry.columns.bottom).toBeLessThanOrEqual(geometry.footer.top+.5);
    expect(geometry.footer.bottom).toBeLessThanOrEqual(geometry.menu.bottom+.5);
    await expect(page.locator('#all-programs-button')).toBeVisible();
    await page.locator('#start-button').click();
  }
});

test('边缘缩放与标题栏拖动使用对应XP鼠标符号',async({page})=>{
  await launch(page,'notepad');const target=win(page,'notepad');
  for(const [side,kind] of [['n','ns-resize'],['e','ew-resize'],['nw','nwse-resize'],['ne','nesw-resize']]){
    await target.locator('.resize-'+side).hover();await expect(page.locator('#virtual-cursor')).toHaveAttribute('data-kind',kind);
  }
  const r=await target.boundingBox();await page.mouse.move(r.x+120,r.y+15);await page.mouse.down();await page.waitForTimeout(700);
  await expect(page.locator('#virtual-cursor')).toHaveAttribute('data-kind','move');await expect(page.locator('#context-menu')).toBeHidden();
  await page.mouse.move(r.x+160,r.y+35);await page.mouse.up();await expect(page.locator('#screen')).toHaveAttribute('data-cursor','');
});

test('全局虚拟输入可以编辑记事本并控制桌面快捷键',async({page})=>{
  await launch(page,'notepad');const editor=page.locator('.app-notepad-editor');await editor.focus();
  await page.evaluate(()=>{XP.desktopInput({action:'text',text:'Desktop input'});XP.desktopInput({action:'key',type:'down',key:'!',code:'Digit1'});XP.desktopInput({action:'key',type:'up',key:'!',code:'Digit1'});});
  await expect(editor).toHaveValue('Desktop input!');
  await page.evaluate(()=>XP.desktopInput({action:'key',type:'down',key:'Escape',ctrlKey:true}));await expect(page.locator('#start-menu')).toBeVisible();
});

test('XP可写手机目录可创建文件夹并确认删除',async({page})=>{
  await page.addInitScript(()=>{
    window.systemCalls=[];let files=[{id:'file-1',name:'hello.txt',kind:'file',mime:'text/plain',size:5,readOnly:false}];
    const root={id:'root-1',name:'Shared',kind:'directory',readOnly:false};
    window.WinoidNative={postMessage(raw){const r=JSON.parse(raw);systemCalls.push(r);if(!r.requestId)return;let data={};
      if(r.type==='storageLocal')data={connected:true,session:'phone-test',root,readOnly:false};
      if(r.type==='storageList')data={session:'phone-test',entries:files,nextOffset:null,parent:root};
      if(r.type==='storageCreate'){files.push({id:'folder-'+files.length,name:r.name,kind:r.kind,readOnly:false});data={session:'phone-test',entry:files.at(-1)};}
      if(r.type==='storageDelete'){files=files.filter(f=>f.id!==r.id);data={deleted:true};}
      if(r.type==='storageCopy')data={entry:{id:'copied',name:'copy.txt'}};
      if(r.type==='systemCamera')data={name:'photo.jpg',path:'/storage/emulated/0/Pictures/photo.jpg'};
      setTimeout(()=>WinoidNative.onmessage?.({data:JSON.stringify({requestId:r.requestId,type:r.type,ok:true,data})}),0);
    }};
  });
  await page.reload();await page.waitForFunction(()=>XP.appsReady);
  await launch(page,'computer');await page.locator('.app-drive-item[data-drive="D:"]').dblclick();
  const storage=win(page,'phone-storage');await expect(storage).toBeVisible();await expect(storage.locator('.ds-file')).toHaveCount(1);
  await storage.getByRole('button',{name:'新建文件夹',exact:true}).click();await page.locator('.xp-dialog-input').fill('Test folder');await page.locator('.xp-dialog-buttons').getByRole('button',{name:'确定',exact:true}).click();await expect(storage.locator('.ds-file')).toHaveCount(2);
  await storage.locator('.ds-file').filter({hasText:'hello.txt'}).click({button:'right'});await page.getByRole('menuitem',{name:'删除',exact:true}).click();await page.locator('.xp-dialog-buttons').getByRole('button',{name:'删除',exact:true}).click();await expect(storage.locator('.ds-file')).toHaveCount(1);
  expect(await page.evaluate(()=>systemCalls.find(c=>c.type==='storageDelete').confirm)).toBe(true);
});


test('XP控制面板覆盖分类、经典视图和全部属性入口且无脚本异常',async({page})=>{
  const errors=[];page.on('pageerror',err=>errors.push(err.message));
  await launch(page,'control');const control=page.locator('.xpf-control');await expect(control).toBeVisible();
  await control.getByRole('button',{name:'切换到经典视图',exact:true}).click();await expect(control.locator('.xpf-control-item')).toHaveCount(28);
  await control.getByRole('textbox',{name:'搜索控制面板'}).fill('鼠标');await expect(control.locator('.xpf-control-item')).toHaveCount(1);
  await control.locator('.xpf-control-item').click();await expect(page.locator('.xpf-tabs')).toContainText('指针选项');
  await page.evaluate(()=>{for(const item of XP.features.catalog){const w=XP.features.open(item.id);if(w?.id!=='xpf-control')w?.close(true);}});
  expect(errors).toEqual([]);
});

test('XP属性设置应用后实际改变任务栏与用户显示并持久保存',async({page})=>{
  await launch(page,'taskbar');let target=page.locator('.xpf-properties');await target.getByLabel('显示快速启动',{exact:true}).uncheck();await target.getByRole('button',{name:'应用(A)',exact:true}).click();await expect(page.locator('#quick-launch')).toBeHidden();
  await target.getByRole('tab',{name:'「开始」菜单',exact:true}).click();await target.getByLabel('用户显示名称：',{exact:true}).fill('XP User');await target.getByRole('button',{name:'确定',exact:true}).click();
  await page.locator('#start-button').click();await expect(page.locator('.start-header')).toContainText('XP User');await page.reload();await page.waitForFunction(()=>XP.appsReady);await expect(page.locator('#quick-launch')).toBeHidden();await page.locator('#start-button').click();await expect(page.locator('.start-header')).toContainText('XP User');
});


test('全局手柄鼠标的按下抬起可点击按钮且跨区域拖动不中断',async({page})=>{
  await page.evaluate(()=>{
    const control=document.querySelector('#start-button').getBoundingClientRect();
    XP.desktopInput({action:'pointer',type:'down',x:control.x+20,y:control.y+15,buttons:1});
    XP.desktopInput({action:'pointer',type:'up',x:control.x+20,y:control.y+15,buttons:0});
  });await expect(page.locator('#start-menu')).toBeVisible();await page.locator('#start-button').click();
  await page.evaluate(()=>XP.openWindow({id:'overlay-drag',title:'Overlay drag',x:180,y:120,width:420,height:280}));
  const target=win(page,'overlay-drag'),before=await target.boundingBox();
  await page.evaluate(r=>{XP.desktopInput({action:'pointer',type:'down',x:r.x+100,y:r.y+15,buttons:1});XP.desktopInput({action:'pointer',type:'move',x:r.x+160,y:r.y+80,buttons:1});XP.desktopInput({action:'pointer',type:'up',x:r.x+160,y:r.y+80,buttons:0});},before);
  const after=await target.boundingBox();expect(after.x).toBeCloseTo(before.x+60,0);expect(after.y).toBeCloseTo(before.y+65,0);
});
