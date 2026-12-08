import {test,expect} from '@playwright/test';

test.beforeEach(async({page})=>{
 await page.addInitScript(()=>{
  localStorage.setItem('winoid.setting.welcomed','true');window.cameraCalls=[];
  // A stateful native contract model: each attachment gets a different token,
  // and every subsequent request must address the currently attached session.
  window.cameraNative={session:null,nextSession:0,granted:false,permissionRequests:0,invalidRequests:[],pendingPermission:null};
  const state=()=>({sessionId:cameraNative.session,status:cameraNative.granted?'ready':'permission_required',permissionGranted:cameraNative.granted,ready:cameraNative.granted,canSwitch:true});
  const respond=(r,data={},error=null,delay=0)=>setTimeout(()=>{if(r.requestId)WinoidNative.onmessage?.({data:JSON.stringify({type:r.type,requestId:r.requestId,ok:!error,...(error?{error}:{data})})});},delay);
  window.completeCameraPermission=allowed=>{
   const r=cameraNative.pendingPermission;cameraNative.pendingPermission=null;cameraNative.granted=allowed;if(!r)return;
   respond(r,allowed?state():null,allowed?null:'permission_denied');
   window.dispatchEvent(new CustomEvent('xp:camera',{detail:{event:'state',sessionId:r.sessionId,state:{...state(),sessionId:r.sessionId,status:allowed?'ready':'permission_denied'}}}));
  };
  window.WinoidNative={postMessage(raw){
   const r=JSON.parse(raw);cameraCalls.push(r);
   if(!['camera','cameraLayout','cameraInput'].includes(r.type)){respond(r);return;}
   if(r.type==='camera'&&r.action==='attach'&&window.failPreviewInitOnce){window.failPreviewInitOnce=false;cameraNative.session=null;respond(r,null,'preview_initialization_failed');return;}
   if(r.type==='camera'&&r.action==='attach'){cameraNative.session='camera-'+(++cameraNative.nextSession);respond(r,state(),null,window.delayAttach||0);return;}
   if(!r.sessionId||r.sessionId!==cameraNative.session){cameraNative.invalidRequests.push(r);respond(r,null,'stale_session');return;}
   if(r.type!=='camera')return;
   if(r.action==='detach'){cameraNative.session=null;respond(r);return;}
   if(r.action==='start'&&window.rejectCameraSessionOnce){window.rejectCameraSessionOnce=false;cameraNative.session=null;respond(r,null,'stale_session');return;}
   if(r.action==='start'&&!cameraNative.granted){cameraNative.permissionRequests++;cameraNative.pendingPermission=r;if(!window.delayCameraPermission)completeCameraPermission(true);return;}
   if(r.action==='capture'||r.action==='review'){respond(r,{photo:{id:'photo-1',name:'test.jpg'},preview:{encoding:'base64',mime:'image/jpeg',base64:'/9j/4AAQSkZJRgABAQAAAQABAAD/2Q=='}});return;}
   respond(r,state());
  }};
 });
 await page.goto('/');await page.waitForFunction(()=>XP?.appsReady);
});

test('a failed native view initialization is explained and can reconnect cleanly',async({page})=>{
 await page.evaluate(()=>{window.failPreviewInitOnce=true;XP.launch('camera');});
 const win=page.locator('.xp-window[data-window-id="embedded-camera"]');
 await expect(win.locator('.cam-status')).toContainText('取景器初始化失败');
 await expect(win.getByRole('button',{name:'拍摄',exact:true})).toBeDisabled();
 expect(await page.evaluate(()=>cameraCalls.filter(c=>c.type==='cameraLayout').length)).toBe(0);
 await win.getByRole('button',{name:'启用相机',exact:true}).click();
 await expect(win.locator('.cam-status')).toHaveText('相机已就绪');
 expect(await page.evaluate(()=>cameraCalls.filter(c=>c.type==='camera'&&c.action==='attach').length)).toBe(2);
 expect(await page.evaluate(()=>cameraNative.invalidRequests)).toEqual([]);
});

test('embedded camera keeps layout lease alive and review hides native preview',async({page})=>{
 await page.evaluate(()=>XP.launch('camera'));const win=page.locator('.xp-window[data-window-id="embedded-camera"]');
 await expect.poll(()=>page.evaluate(()=>cameraCalls.filter(c=>c.type==='cameraLayout'&&c.visible).length)).toBeGreaterThan(0);
 await win.getByRole('button',{name:'启用相机',exact:true}).click();await expect(win.locator('.cam-status')).toHaveText('相机已就绪');
 const count=await page.evaluate(()=>cameraCalls.filter(c=>c.type==='cameraLayout').length);
 await page.waitForTimeout(4300);expect(await page.evaluate(()=>cameraCalls.filter(c=>c.type==='cameraLayout').length)).toBeGreaterThanOrEqual(count+2);
 await win.getByRole('button',{name:'拍摄',exact:true}).click();await expect.poll(()=>page.evaluate(()=>cameraCalls.filter(c=>c.type==='cameraLayout').at(-1)?.visible)).toBe(false);
 await win.getByRole('button',{name:'返回取景器',exact:true}).click();await expect.poll(()=>page.evaluate(()=>cameraCalls.filter(c=>c.type==='cameraLayout').at(-1)?.visible)).toBe(true);
 const cursor=await page.evaluate(()=>cameraCalls.filter(c=>c.type==='cameraLayout').at(-1).cursor);expect(cursor).toMatchObject({kind:'default',hotspotX:0,hotspotY:0});
 await win.locator('.win-close').click();await expect.poll(()=>page.evaluate(()=>cameraCalls.some(c=>c.type==='camera'&&c.action==='detach'))).toBe(true);
 expect(await page.evaluate(()=>cameraNative.invalidRequests)).toEqual([]);
 expect(await page.evaluate(()=>cameraCalls.some(c=>c.type==='systemCamera'||c.type==='openSystemApp'))).toBe(false);
});

test('camera waits for attachment and reacquires a fresh token before retrying an invalidated session',async({page})=>{
 await page.evaluate(()=>{window.delayAttach=2000;XP.launch('camera');document.querySelector('.cam-toolbar button:nth-child(2)').click();});
 const win=page.locator('.xp-window[data-window-id="embedded-camera"]'),start=win.getByRole('button',{name:'启用相机',exact:true});
 await expect(start).toBeDisabled();
 expect(await page.evaluate(()=>cameraCalls.filter(c=>c.type==='camera'&&c.action==='start').length)).toBe(0);
 await expect(start).toBeEnabled();
 await page.evaluate(()=>{window.delayAttach=0;window.rejectCameraSessionOnce=true;});
 await start.click();await expect(win.locator('.cam-status')).toHaveText('相机已就绪');
 const calls=await page.evaluate(()=>cameraCalls.filter(c=>c.type==='camera'));
 expect(calls.filter(c=>c.action==='attach')).toHaveLength(2);
 expect(calls.filter(c=>c.action==='start').map(c=>c.sessionId)).toEqual(['camera-1','camera-2']);
 expect(await page.evaluate(()=>cameraNative.permissionRequests)).toBe(1);
 expect(await page.evaluate(()=>cameraNative.invalidRequests)).toEqual([]);
});

test('a late attachment from a closed window cannot detach the replacement session',async({page})=>{
 await page.evaluate(()=>{window.delayAttach=500;XP.launch('camera');XP.getWindow('embedded-camera').close();window.delayAttach=0;XP.launch('camera');});
 const win=page.locator('.xp-window[data-window-id="embedded-camera"]');
 await expect.poll(()=>page.evaluate(()=>cameraCalls.some(c=>c.type==='camera'&&c.action==='detach'&&c.sessionId==='camera-1'))).toBe(true);
 expect(await page.evaluate(()=>cameraNative.session)).toBe('camera-2');
 await win.getByRole('button',{name:'启用相机',exact:true}).click();await expect(win.locator('.cam-status')).toHaveText('相机已就绪');
 expect(await page.evaluate(()=>cameraCalls.filter(c=>c.type==='camera'&&c.action==='start').map(c=>c.sessionId))).toEqual(['camera-2']);
});

test('permission denial remains visible and a callback for a closed window cannot update its replacement',async({page})=>{
 await page.evaluate(()=>{window.delayCameraPermission=true;XP.launch('camera');});
 let win=page.locator('.xp-window[data-window-id="embedded-camera"]');
 await win.getByRole('button',{name:'启用相机',exact:true}).click();
 await expect.poll(()=>page.evaluate(()=>cameraNative.permissionRequests)).toBe(1);
 await expect(win.getByRole('button',{name:'启用相机',exact:true})).toBeDisabled();
 await page.evaluate(()=>completeCameraPermission(false));
 await expect(win.locator('.cam-status')).toContainText('相机权限未授予');
 await expect(win.getByRole('button',{name:'打开权限设置',exact:true})).toBeVisible();
 await win.getByRole('button',{name:'启用相机',exact:true}).click();
 await expect.poll(()=>page.evaluate(()=>cameraNative.permissionRequests)).toBe(2);
 await page.evaluate(()=>{XP.getWindow('embedded-camera').close();XP.launch('camera');});
 win=page.locator('.xp-window[data-window-id="embedded-camera"]');
 await expect(win.locator('.cam-status')).toContainText('点击“启用相机”');
 await page.evaluate(()=>completeCameraPermission(true));
 await expect(win.locator('.cam-status')).toContainText('点击“启用相机”');
 expect(await page.evaluate(()=>cameraNative.session)).toBe('camera-2');
});
