import { test, expect } from '@playwright/test';

const launch=(page,app,args)=>page.evaluate(([app,args])=>{XP.launch(app,args);},[app,args]);
test.beforeEach(async({page})=>{
  await page.addInitScript(()=>localStorage.setItem('winoid.setting.welcomed','true'));
  await page.goto('/');await page.waitForFunction(()=>window.XP?.wordpad);
});

test('写字板真实富文本保存、查找、纯文本另存与未保存关闭确认',async({page})=>{
  await launch(page,'wordpad');const editor=page.locator('.wp-editor');
  await editor.fill('Hello XP world\nSecond line');await editor.press('Control+a');
  await page.getByRole('button',{name:'粗体',exact:true}).click();
  expect(await editor.locator('b,strong').count()).toBeGreaterThan(0);
  await page.locator('.wp-toolbar').getByRole('button',{name:'保存',exact:true}).click();
  await page.locator('.xp-dialog-input').fill('rich-test.html');await page.getByRole('button',{name:'确定',exact:true}).click();
  const saved=await page.evaluate(()=>XP.fs.list('documents').find(n=>n.name==='rich-test.html'));
  expect(saved.mime).toBe('text/html');expect(saved.content).toMatch(/<b>|<strong>/);
  await page.locator('.wp-toolbar').getByRole('button',{name:'查找…',exact:true}).click();
  await page.locator('.xp-dialog-input').fill('XP');await page.getByRole('button',{name:'确定',exact:true}).click();
  expect(await page.evaluate(()=>getSelection().toString())).toBe('XP');
  await page.locator('.wp-toolbar').getByRole('button',{name:'另存为…',exact:true}).click();
  await page.locator('.xp-dialog-input').fill('rich-test.txt');await page.getByRole('button',{name:'确定',exact:true}).click();
  const txt=await page.evaluate(()=>XP.fs.list('documents').find(n=>n.name==='rich-test.txt'));
  expect(txt.mime).toBe('text/plain');expect(txt.content).toBe('Hello XP world\nSecond line');
  await editor.fill('unsaved change');await page.evaluate(()=>XP.activeWindow.close());
  await page.getByRole('button',{name:'取消',exact:true}).click();await expect(editor).toHaveCount(1);
  await page.evaluate(()=>XP.activeWindow.close());await page.getByRole('button',{name:'不保存',exact:true}).click();await expect(editor).toHaveCount(0);
});

test('Explorer HTML默认打开写字板，导入和粘贴移除外部内容与脚本',async({page})=>{
  const errors=[],external=[];page.on('pageerror',e=>errors.push(e.message));
  page.on('request',r=>{const u=new URL(r.url());if(!['127.0.0.1','localhost'].includes(u.hostname)&&u.protocol!=='data:')external.push(r.url());});
  const malicious='<html><head><title>HIDDEN TITLE</title><style>body{background:url(https://bad.invalid/css)}</style></head><body><p onclick="window.PWNED=1" style="color:red;background:url(https://bad.invalid/bg);font-size:24px">Safe <b>bold</b><a href="javascript:alert(1)">Link</a><img src="https://bad.invalid/pixel" onerror="window.PWNED=1"><svg onload="window.PWNED=1"></svg><iframe src="https://bad.invalid/frame"></iframe><script>window.PWNED=1</script></p></body></html>';
  await page.evaluate(source=>{const n=XP.fs.create('documents','unsafe-import.html',source,'text/html');XP.openFile(n);},malicious);
  const editor=page.locator('.wp-editor');await expect(editor).toBeVisible();await expect(editor).toHaveText('Safe boldLink');
  await expect(editor.locator('script,img,iframe,svg,style,a,[onclick],[onerror],[href],[src]')).toHaveCount(0);
  expect(await page.evaluate(()=>window.PWNED)).toBeUndefined();expect(await editor.locator('p').evaluate(n=>n.style.color)).toBe('red');
  await editor.click();await page.evaluate(source=>{const data=new DataTransfer();data.setData('text/html',source);document.querySelector('.wp-editor').dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:data}));},malicious);
  await expect(editor.locator('script,img,iframe,svg,style,a,[onclick],[href],[src]')).toHaveCount(0);
  await page.locator('.wp-toolbar').getByRole('button',{name:'保存',exact:true}).click();
  const saved=await page.evaluate(()=>XP.fs.list('documents').find(n=>n.name==='unsafe-import.html'));
  expect(saved.content).not.toMatch(/<script|<img|onclick|https:\/\/bad|<iframe|HIDDEN TITLE/);
  expect(errors).toEqual([]);expect(external).toEqual([]);
});

test('XP屏幕键盘与游戏控制器入口切换全局原生覆盖层',async({page})=>{
  await page.addInitScript(()=>{window.inputCalls=[];window.WinoidNative={postMessage(raw){const r=JSON.parse(raw);inputCalls.push(r);if(r.requestId)setTimeout(()=>WinoidNative.onmessage?.({data:JSON.stringify({requestId:r.requestId,type:r.type,ok:true,data:{}})}),0);}};});
  await page.reload();await page.waitForFunction(()=>XP.features);
  await launch(page,'gamecontrollers');await page.getByRole('button',{name:'显示 / 隐藏虚拟手柄',exact:true}).click();
  await expect.poll(()=>page.evaluate(()=>inputCalls.some(r=>r.type==='desktopInput'&&r.action==='toggleGamepad'))).toBe(true);
  await page.evaluate(()=>XP.activeWindow.close(true));await launch(page,'osk');
  await page.getByRole('button',{name:'显示 / 隐藏屏幕键盘',exact:true}).click();
  await expect.poll(()=>page.evaluate(()=>inputCalls.some(r=>r.type==='desktopInput'&&r.action==='toggleKeyboard'))).toBe(true);
});
