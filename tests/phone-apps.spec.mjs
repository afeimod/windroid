import {test,expect} from '@playwright/test';
const launch=(page,name,args)=>page.evaluate(([name,args])=>XP.launch(name,args),[name,args]);
const windowFor=(page,id)=>page.locator(`.xp-window[data-window-id="${id}"]`);
test.use({timezoneId:'America/Los_Angeles'});
const confirm=page=>page.locator('.xp-dialog-buttons').getByRole('button',{name:'确定',exact:true}).click();
test.beforeEach(async({page})=>{
  await page.addInitScript(()=>{
    localStorage.setItem('winoid.setting.welcomed','true');window.phoneCalls=[];window.nativeCalls=[];window.phoneFailure=null;
    const permissions={contacts:false,calendar:true,smsRead:true,smsSend:true,call:true,record:true};
    let contacts=[{id:'c1',name:'张三',number:'10086',email:'a@example.com',readOnly:false},{id:'c2',name:'只读用户',number:'10010',email:'',readOnly:true}],events=window.phoneTestEvents=[],sends=[],recordings=[],recording=false,playingId=null;
    const calls=[{id:'call1',number:'13800138000',state:'active',canAnswer:false,canHangup:true,canMute:true,canHold:true,muted:false,speaker:false}];let defaultDialer=false;
    window.WinoidNative={postMessage(raw){const r=JSON.parse(raw);nativeCalls.push(r);if(r.type!=='phone')return;phoneCalls.push(r);let data={},error=null;
      if(window.phoneFailure===r.action)error='operation_denied';
      else switch(r.action){
        case 'status':data={permissions:Object.fromEntries(Object.entries(permissions).map(([key,value])=>[key,{granted:value,permissions:[]}])),defaultDialer,recorder:{recording,startedAt:Date.now()-3000,playingId}};break;
        case 'permissions':for(const g of r.groups)permissions[g]=true;data={permissions};break;
        case 'contactsList':if(!permissions.contacts)error='permission_denied';else data={contacts:contacts.filter(c=>!r.query||(c.name+c.number).includes(r.query)),nextOffset:null};break;
        case 'contactsCreate':{const c={id:'c'+Date.now(),name:r.name,number:r.number,email:r.email,readOnly:false};contacts.push(c);data={contact:c};break;}
        case 'contactsUpdate':Object.assign(contacts.find(c=>c.id===r.id),{name:r.name,number:r.number,email:r.email});data={id:r.id};break;
        case 'contactsDelete':contacts=contacts.filter(c=>c.id!==r.id);data={deleted:true};break;
        case 'calendarCalendars':data={calendars:[{id:'cal1',name:'个人日历',account:'local',readOnly:false,timeZone:'UTC'}]};break;
        case 'calendarEvents':data={events:events.filter(e=>e.start<r.end&&e.end>r.start)};break;
        case 'calendarCreate':{const event={...r,id:'ev1',readOnly:false,recurring:false};events.push(event);data={event};break;}
        case 'calendarUpdate':Object.assign(events.find(e=>e.id===r.id),r);data={id:r.id};break;
        case 'calendarDelete':events=events.filter(e=>e.id!==r.id);data={deleted:true};break;
        case 'smsThreads':data={threads:[{id:'thread1',address:'10086',snippet:'余额提醒',body:'余额提醒',date:Date.now(),unread:1}],nextOffset:null};break;
        case 'smsMessages':data={messages:[{id:'sms1',threadId:'thread1',address:'10086',body:'您的余额为20元',date:Date.now(),type:1,status:0}],nextOffset:null};break;
        case 'smsSend':{const send={id:'send1',number:r.number,body:r.body,status:'sent',deliveryStatus:'delivered',parts:1,sentParts:1,created:Date.now()};sends.push(send);data={id:send.id,status:'submitted'};break;}
        case 'smsStatus':data={sends};break;
        case 'callRole':defaultDialer=true;data={defaultDialer};break;
        case 'callPlace':data={submitted:true};break;
        case 'callState':data={defaultDialer,calls};break;
        case 'callControl':{const c=calls.find(c=>c.id===r.id);if(r.command==='mute')c.muted=r.enabled;if(r.command==='disconnect')c.state='disconnected';data={requested:true};break;}
        case 'recorderList':data={recordings,recording,playingId};break;
        case 'recorderStart':recording=true;data={recording};break;
        case 'recorderStop':recording=false;recordings.push({id:'rec1',name:'录音1.m4a',durationMs:5000,size:1024,created:Date.now()});data={recording};break;
        case 'recorderPlay':playingId=r.id;data={playingId};break;
        case 'recorderPause':playingId=null;data={playingId};break;
      }
      if(r.requestId)setTimeout(()=>WinoidNative.onmessage?.({data:JSON.stringify({type:r.type,requestId:r.requestId,ok:!error,...(error?{error}:{data})})}),window.phoneDelay?.[r.action]||0);
    }};
  });
  await page.goto('/');await page.waitForFunction(()=>XP.phoneApps);
});

test('XP地址簿显式授权、搜索、真实桥新增修改删除及只读限制',async({page})=>{
  await launch(page,'contacts');const app=windowFor(page,'phone-contacts');await expect(app).toContainText('等待通讯录授权');
  expect(await page.evaluate(()=>phoneCalls.some(c=>c.action==='permissions'))).toBe(false);
  await app.getByRole('button',{name:'通讯录权限',exact:true}).click();await expect(app.locator('.ph-row')).toHaveCount(2);
  await app.getByRole('textbox',{name:'搜索联系人'}).fill('张三');await app.getByRole('button',{name:'搜索',exact:true}).click();await expect(app.locator('.ph-row')).toHaveCount(1);
  await app.getByRole('textbox',{name:'搜索联系人'}).fill('');await app.getByRole('button',{name:'搜索',exact:true}).click();
  await app.getByRole('button',{name:'新建联系人',exact:true}).click();await app.getByLabel('姓名：',{exact:true}).fill('李四');await app.getByLabel('电话号码：',{exact:true}).fill('12345');
  expect(await page.evaluate(()=>phoneCalls.some(c=>c.action==='contactsCreate'))).toBe(false);
  await app.getByRole('button',{name:'保存联系人',exact:true}).click();await expect(app.locator('.ph-row')).toHaveCount(3);await app.locator('.ph-row').filter({hasText:'李四'}).click();
  await app.getByRole('button',{name:'编辑',exact:true}).click();await app.getByLabel('姓名：',{exact:true}).fill('李四修改');await app.getByRole('button',{name:'保存联系人',exact:true}).click();await expect(app.locator('.ph-row').filter({hasText:'李四修改'})).toHaveCount(1);
  await app.getByRole('button',{name:'删除',exact:true}).click();await confirm(page);await expect(app.locator('.ph-row')).toHaveCount(2);
  await app.locator('.ph-row').filter({hasText:'只读用户'}).click();await expect(app.getByRole('button',{name:'编辑',exact:true})).toBeDisabled();await expect(app.getByRole('button',{name:'删除',exact:true})).toBeDisabled();
});

test('XP日历月视图新增修改删除直接使用手机日历协议',async({page})=>{
  await launch(page,'calendar');const app=windowFor(page,'phone-calendar');await expect(app.locator('.ph-day')).toHaveCount(42);await expect(app.locator('select[aria-label="日历账户"]')).toContainText('个人日历');
  await app.getByRole('button',{name:'新建事件',exact:true}).click();await app.getByLabel('标题：',{exact:true}).fill('项目会议');await app.getByLabel('地点：',{exact:true}).fill('办公室');
  await app.getByRole('button',{name:'保存事件',exact:true}).click();await expect(app.locator('.ph-day-events')).toContainText('项目会议');
  await app.locator('.ph-day-events .ph-row').click();await app.getByRole('button',{name:'编辑事件',exact:true}).click();await app.getByLabel('标题：',{exact:true}).fill('项目会议修改');await app.getByRole('button',{name:'保存事件',exact:true}).click();await expect(app.locator('.ph-day-events')).toContainText('项目会议修改');
  await app.locator('.ph-day-events .ph-row').click();await app.getByRole('button',{name:'删除事件',exact:true}).click();await confirm(page);await expect(app.locator('.ph-day-events')).toContainText('此日没有事件');
  expect(await page.evaluate(()=>phoneCalls.filter(c=>c.action==='calendarCreate')[0].calendarId)).toBe('cal1');
});

test('XP短信显示手机会话和正文，确认后发送并显示回执和真实错误',async({page})=>{
  await launch(page,'sms');const app=windowFor(page,'system-sms');await app.locator('.ph-list .ph-row').filter({hasText:'10086'}).click();await expect(app.locator('.ph-messages')).toContainText('您的余额为20元');
  await app.getByLabel('短信内容：',{exact:true}).fill('测试短信');await app.getByRole('button',{name:'发送短信',exact:true}).click();expect(await page.evaluate(()=>phoneCalls.some(c=>c.action==='smsSend'))).toBe(false);await confirm(page);
  await expect(app.locator('.ph-send-status')).toContainText('已发送');await expect(app.locator('.ph-send-status')).toContainText('已送达');
  await page.evaluate(()=>window.phoneFailure='smsSend');await app.getByLabel('短信内容：',{exact:true}).fill('失败测试');await app.getByRole('button',{name:'发送短信',exact:true}).click();await confirm(page);await expect(app.locator('.ph-status')).toContainText('operation_denied');await expect(app.getByLabel('短信内容：',{exact:true})).toHaveValue('失败测试');
  expect(await page.evaluate(()=>phoneCalls.find(c=>c.action==='smsSend').confirm)).toBe(true);
});

test('XP拨号器角色、拨出、实际通话静音与不支持操作禁用',async({page})=>{
  await launch(page,'dialer',{number:'12345'});const app=windowFor(page,'system-dialer');await expect(app.locator('.ph-call-card')).toContainText('通话中');await expect(app.getByRole('button',{name:'接听',exact:true})).toBeDisabled();
  await app.getByRole('button',{name:'设为默认电话应用…',exact:true}).click();await expect(app.locator('.ph-role-state')).toContainText('已是默认');
  await app.getByRole('button',{name:'拨打电话',exact:true}).click();expect(await page.evaluate(()=>phoneCalls.some(c=>c.action==='callPlace'))).toBe(false);await confirm(page);await expect.poll(()=>page.evaluate(()=>phoneCalls.some(c=>c.action==='callPlace'&&c.confirm&&c.number==='12345'))).toBe(true);
  await app.getByRole('button',{name:'静音',exact:true}).click();await expect(app.getByRole('button',{name:'取消静音',exact:true})).toBeVisible();await app.getByRole('button',{name:'挂断',exact:true}).click();await expect(app.locator('.ph-call-state')).toHaveText('已断开');
});

test('XP录音机内部开始保存播放，窗口无系统应用跳转',async({page})=>{
  await launch(page,'recorder');const app=windowFor(page,'phone-recorder');await expect(app.getByRole('button',{name:'开始录音',exact:true})).toBeEnabled();await expect(app.getByRole('button',{name:'停止并保存',exact:true})).toBeDisabled();
  await app.getByRole('button',{name:'开始录音',exact:true}).click();await expect(app.locator('.ph-recorder-time')).toContainText('录音中');await app.getByRole('button',{name:'停止并保存',exact:true}).click();await expect(app.locator('.ph-row')).toContainText('录音1.m4a');
  await app.locator('.ph-row').click();await app.getByRole('button',{name:'播放选中录音',exact:true}).click();await expect(app.locator('.ph-recorder-time')).toHaveText('正在播放');await app.getByRole('button',{name:'停止播放',exact:true}).click();await expect(app.locator('.ph-recorder-time')).toHaveText('就绪');
  expect(await page.evaluate(()=>nativeCalls.some(c=>c.type==='systemAction'||['systemDial','systemSms'].includes(c.type)))).toBe(false);
});


test('全天事件在负时区按UTC日期显示和编辑，重复事件禁写',async({page})=>{
  await page.clock.setFixedTime(new Date('2026-12-04T20:00:00Z'));
  await page.evaluate(()=>phoneTestEvents.push({id:'day1',calendarId:'cal1',title:'全天安排',start:Date.UTC(2026,11,4),end:Date.UTC(2026,11,5),allDay:true,timeZone:'UTC',readOnly:false},{id:'repeat1',calendarId:'cal1',title:'每周会议',start:Date.UTC(2026,11,4,18),end:Date.UTC(2026,11,4,19),allDay:false,recurring:true,readOnly:true}));
  await launch(page,'calendar');const app=windowFor(page,'phone-calendar');await expect(app.locator('.ph-day-events')).toContainText('全天安排');
  await app.locator('.ph-day-events .ph-row').filter({hasText:'全天安排'}).click();await app.getByRole('button',{name:'编辑事件',exact:true}).click();await expect(app.getByRole('button',{name:'开始：',exact:true})).toHaveText('2026-12-04 00:00');await expect(app.getByRole('button',{name:'结束：',exact:true})).toHaveText('2026-12-05 00:00');
  await expect(app.getByRole('combobox',{name:'保存日历：',exact:true})).toBeDisabled();await app.getByRole('button',{name:'保存事件',exact:true}).click();await expect.poll(()=>page.evaluate(()=>phoneCalls.filter(r=>r.action==='calendarUpdate').length)).toBe(1);
  expect(await page.evaluate(()=>{const r=phoneCalls.find(r=>r.action==='calendarUpdate');return [r.start,r.end,r.timeZone];})).toEqual([Date.UTC(2026,11,4),Date.UTC(2026,11,5),'UTC']);
  await app.locator('.ph-day-events .ph-row').filter({hasText:'每周会议'}).click();await expect(app.getByRole('button',{name:'编辑事件',exact:true})).toBeDisabled();await expect(app.getByRole('button',{name:'删除事件',exact:true})).toBeDisabled();
  await page.screenshot({path:'test-results/phone-calendar.png'});
});

test('系统拨号入口在XP填号，不自动拨打或跳转系统电话',async({page})=>{
  await page.evaluate(()=>window.dispatchEvent(new CustomEvent('xp:phone',{detail:{event:'openDialer',number:'10010'}})));
  const app=windowFor(page,'system-dialer');await expect(app.getByLabel('电话号码：',{exact:true})).toHaveValue('10010');
  expect(await page.evaluate(()=>phoneCalls.some(c=>c.action==='callPlace'))).toBe(false);expect(await page.evaluate(()=>nativeCalls.some(c=>['systemDial','systemApp'].includes(c.type)))).toBe(false);
  await page.evaluate(()=>window.dispatchEvent(new CustomEvent('xp:phone',{detail:{event:'openDialer',number:'10086'}})));
  await expect(page.locator('.xp-window[data-window-id="system-dialer"]')).toHaveCount(1);await expect(app.getByLabel('电话号码：',{exact:true})).toHaveValue('10086');
  await page.screenshot({path:'test-results/phone-dialer.png'});
});


test('关闭窗口后遗留确认不得继续拨号或发短信',async({page})=>{
  for(const [id,windowId,action,label]of[['dialer','system-dialer','callPlace','拨打电话'],['sms','system-sms','smsSend','发送短信']]){
    await launch(page,id,{number:'10086'});const app=windowFor(page,windowId);if(id==='sms')await app.getByLabel('短信内容：',{exact:true}).fill('关闭前的草稿');
    await app.getByRole('button',{name:label,exact:true}).click();await page.evaluate(id=>XP.getWindow(id).close(),windowId);await confirm(page);
    expect(await page.evaluate(action=>phoneCalls.some(c=>c.action===action),action)).toBe(false);
  }
});

test('发送确认冻结号码与正文，编辑中的新草稿保留',async({page})=>{
  await launch(page,'sms',{number:'10086'});const app=windowFor(page,'system-sms');await app.getByLabel('短信内容：',{exact:true}).fill('已确认正文');await app.getByRole('button',{name:'发送短信',exact:true}).click();
  await page.evaluate(()=>{document.querySelector('.ph-sms input[type=tel]').value='10010';document.querySelector('.ph-sms textarea').value='新草稿';});await confirm(page);
  await expect.poll(()=>page.evaluate(()=>phoneCalls.filter(c=>c.action==='smsSend').map(c=>[c.number,c.body]))).toEqual([['10086','已确认正文']]);await expect(app.getByLabel('短信内容：',{exact:true})).toHaveValue('新草稿');
});

test('开始录音回包未到就关闭也必须停止录音和播放',async({page})=>{
  await launch(page,'recorder');const app=windowFor(page,'phone-recorder');await expect(app.getByRole('button',{name:'开始录音',exact:true})).toBeEnabled();await page.evaluate(()=>window.phoneDelay={recorderStart:1000});await app.getByRole('button',{name:'开始录音',exact:true}).click();
  await page.evaluate(()=>XP.getWindow('phone-recorder').close());expect(await page.evaluate(()=>phoneCalls.filter(c=>/^recorder(Start|Stop|Pause)$/.test(c.action)).map(c=>c.action))).toEqual(['recorderStart','recorderStop','recorderPause']);
  await launch(page,'recorder');await expect(windowFor(page,'phone-recorder').getByRole('button',{name:'开始录音',exact:true})).toBeEnabled();
});
