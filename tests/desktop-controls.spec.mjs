import { test, expect } from '@playwright/test';
const launch=(page,name,args)=>page.evaluate(([n,a])=>{XP.launch(n,a);},[name,args]);
const win=(page,id)=>page.locator(`[data-window-id="${id}"]`);
test.beforeEach(async({page})=>{await page.addInitScript(()=>localStorage.setItem('winoid.setting.welcomed','true'));await page.goto('/');await page.waitForFunction(()=>XP?.controls);});

test('language and every control-panel select use desktop listbox; Escape and Back keep the parent open',async({page})=>{
  await launch(page,'display',{tab:'language'});const display=win(page,'display-properties');
  await display.locator('.xp-control-button').click();const list=page.getByRole('listbox');await expect(list).toBeVisible();await expect(list.getByRole('option')).toHaveText(['简体中文','English']);await page.screenshot({path:'test-results/desktop-language-menu.png'});
  await list.getByRole('option',{name:'English'}).click();await expect(display.locator('select')).toHaveValue('en');await expect(list).toHaveCount(0);
  await display.locator('.xp-control-button').click();await page.keyboard.press('Escape');await expect(list).toHaveCount(0);await expect(display).toBeVisible();
  await display.locator('.xp-control-button').click();await page.evaluate(()=>XP.handleBack());await expect(list).toHaveCount(0);await expect(display).toBeVisible();await display.locator('.win-close').click();
  for(const app of ['mouse','folders','users','datetime','power','fonts']){
    await launch(page,app);const panel=page.locator('.xp-window').last();
    for(const tab of await panel.locator('[role=tab]').all()){
      await tab.click();for(const control of await panel.locator('.xp-control-host[data-kind=select]').all()){
        const source=control.locator('select'),proxy=control.locator('.xp-control-button');await expect(proxy).toBeVisible();await expect(source).toHaveAttribute('aria-hidden','true');
        await proxy.click();await expect(list).toBeVisible();await page.evaluate(()=>XP.handleBack());await expect(list).toHaveCount(0);
      }
    }await panel.locator('.win-close').click();
  }
});

test('custom choices preserve events, dynamic options, disabled choices and keyboard selection',async({page})=>{
  await page.evaluate(()=>{const box=XP.element('div');box.innerHTML='<select aria-label="Test choices"><option value="a">Alpha</option><option value="b" disabled>Blocked</option><option value="c">Charlie</option></select>';window.choiceEvents=[];for(const type of ['input','change'])box.firstChild.addEventListener(type,e=>choiceEvents.push([type,e.target.value]));XP.openWindow({id:'choice-test',title:'Choices',content:box});});
  const proxy=page.getByRole('combobox',{name:'Test choices'});await proxy.click();await expect(page.getByRole('option',{name:'Blocked'})).toBeDisabled();await page.keyboard.press('ArrowDown');await page.keyboard.press('Enter');await expect(proxy).toHaveText('Charlie');expect(await page.evaluate(()=>choiceEvents)).toEqual([['input','c'],['change','c']]);
  await page.evaluate(()=>{const source=document.querySelector('[aria-label="Test choices"]');const option=document.createElement('option');option.value='d';option.textContent='Delta';source.append(option);});await proxy.click();await page.getByRole('option',{name:'Delta'}).click();await expect(proxy).toHaveText('Delta');
  await proxy.click();await win(page,'choice-test').locator('.win-close').click();await expect(page.getByRole('listbox')).toHaveCount(0);
});

test('trackpad contacts preserve an open list and changing active windows closes it',async({page})=>{
  await launch(page,'display',{tab:'language'});const display=win(page,'display-properties');await display.getByRole('combobox').click();
  await page.evaluate(()=>{XP.saveSetting('inputMode','trackpad');XP.applySettings();document.getElementById('screen').dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,pointerType:'touch',clientX:900,clientY:600}));});
  await expect(page.getByRole('listbox')).toBeVisible();await page.getByRole('option',{name:'English'}).click();await expect(display.locator('select')).toHaveValue('en');
  await display.getByRole('combobox').click();await page.evaluate(()=>XP.openWindow({id:'front-test',title:'Front'}));await expect(page.getByRole('listbox')).toHaveCount(0);
});

test('color picker stages changes and commits only on OK inside an XP modal',async({page})=>{
  await launch(page,'display',{tab:'desktop'});const display=win(page,'display-properties'),control=display.locator('.xp-control-host[data-kind=color]');const before=await control.locator('input').inputValue();
  await control.locator('button').click();let picker=win(page,'desktop-color-picker');await picker.getByLabel('十六进制颜色').fill('#123456');await picker.getByRole('button',{name:'取消',exact:true}).click();await expect(control.locator('input')).toHaveValue(before);
  await control.locator('button').click();picker=win(page,'desktop-color-picker');await picker.getByLabel('十六进制颜色').fill('#123456');await picker.getByRole('button',{name:'确定',exact:true}).click();await expect(control.locator('input')).toHaveValue('#123456');
});

test('date and time picker commits local wall time without a native dialog and enforces bounds',async({page})=>{
  await page.evaluate(()=>{const input=document.createElement('input');input.type='datetime-local';input.value='2026-12-05T09:00';input.min='2026-12-01T00:00';input.max='2026-12-31T23:59';input.setAttribute('aria-label','Event start');const box=XP.element('div');box.append(input);XP.openWindow({id:'date-test',title:'Date',content:box});});
  const parent=win(page,'date-test');await parent.locator('.xp-control-button').click();const picker=win(page,'desktop-date-picker');await picker.getByRole('button',{name:'2026-12-08',exact:true}).click();await picker.getByLabel('小时',{exact:true}).fill('14');await picker.getByLabel('分钟',{exact:true}).fill('35');await picker.getByRole('button',{name:'确定',exact:true}).click();await expect(parent.locator('input')).toHaveValue('2026-12-08T14:35');
  await parent.locator('.xp-control-button').click();await picker.getByRole('button',{name:'▶',exact:true}).click();await picker.getByRole('button',{name:'2027-01-01',exact:true}).click();await picker.getByRole('button',{name:'确定',exact:true}).click();await expect(picker).toContainText('不在允许范围内');await picker.getByRole('button',{name:'取消',exact:true}).click();await expect(parent.locator('input')).toHaveValue('2026-12-08T14:35');
});

test('editing a date keeps seconds and supports second-resolution time controls',async({page})=>{
  await page.evaluate(()=>{const input=document.createElement('input');input.type='datetime-local';input.step='0.001';input.value='2026-12-05T09:00:17.125';const box=XP.element('div');box.append(input);XP.openWindow({id:'seconds-test',title:'Seconds',content:box});});
  const parent=win(page,'seconds-test');await parent.locator('.xp-control-button').click();const picker=win(page,'desktop-date-picker');await expect(picker.getByLabel('秒',{exact:true})).toHaveValue('17.125');await picker.getByRole('button',{name:'2026-12-08',exact:true}).click();await picker.getByRole('button',{name:'确定',exact:true}).click();await expect(parent.locator('input')).toHaveValue('2026-12-08T09:00:17.125');
});

test('permission panel reads status without requesting, requests one group, and shows settings recovery',async({page})=>{
  await page.evaluate(()=>{window.permissionCalls=[];let allowed=false;XP.nativeAvailable=true;XP.browserRequest=async(type,fields)=>{permissionCalls.push({type,...fields});if(fields.action==='permissions')return{permissions:{camera:{granted:allowed,settingsRequired:!allowed}}};return{permissions:{camera:{granted:allowed}}};};});
  await launch(page,'permissions');const panel=win(page,'desktop-permissions'),row=panel.locator('.xp-permission-row').filter({hasText:'桌面相机预览'});
  await expect(row).toContainText('未允许');expect(await page.evaluate(()=>permissionCalls.filter(r=>r.action==='permissions'))).toHaveLength(0);
  await row.getByRole('button',{name:'申请权限'}).click();await expect(panel.locator('.xp-permission-status')).toContainText('应用权限设置');expect(await page.evaluate(()=>permissionCalls.find(r=>r.action==='permissions').groups)).toEqual(['camera']);
  await panel.getByRole('button',{name:'应用权限设置',exact:true}).click();expect(await page.evaluate(()=>permissionCalls.at(-1))).toEqual({type:'systemAction',action:'appPermissions'});
});
