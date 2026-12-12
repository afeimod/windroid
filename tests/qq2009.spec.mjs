import { test, expect } from '@playwright/test';

test.beforeEach(async ({ page }, testInfo) => {
  await page.addInitScript(() => localStorage.setItem('winoid.setting.welcomed', 'true'));
  await page.goto('/');
  await page.waitForFunction(() => window.XP?.qq2009?.launch);
  await page.evaluate(() => XP.launch('qq2009'));
  if(testInfo.title.includes('login window matches'))return;
  const auth=page.locator('.xp-window[data-window-id="qq2009-login"]');
  if(await auth.count()){
    await auth.locator('.qq09-auth-account-row .qq09-auth-link').click({force:true});
    await auth.getByLabel('QQ号码/账号').fill('10086test');
    await auth.getByLabel('密码', { exact: true }).fill('qq2009pass');
    await auth.getByLabel('确认密码', { exact: true }).fill('qq2009pass');
    await auth.getByRole('button',{name:'注册',exact:true}).click();
    await page.locator('.xp-window[data-window-id="qq2009"]').waitFor();
  }
});

test('opens a QQ2009-style local contacts panel and starts an offline AI chat', async ({ page }) => {
  const panel=page.locator('.xp-window[data-window-id="qq2009"]'),surface=panel.locator('.qq09'),canvas=surface.locator('.qq09-canvas');
  const geometry=await surface.evaluate(root=>({root:root.getBoundingClientRect(),canvas:root.querySelector('.qq09-canvas').getBoundingClientRect()}));
  expect(geometry.root.height).toBeGreaterThan(100);
  expect(geometry.canvas.width).toBeGreaterThan(100);
  await expect(panel.locator('.qq09-friend').first()).toBeVisible();
  await expect(canvas).toHaveCSS('width','235px');
  await expect(canvas).toHaveCSS('height','600px');
  await expect(surface.locator('.qq09-title-texture')).toHaveAttribute('src',/MainPanel_TitleBackgroundBluelight_background\.png$/);
  await expect(surface.locator('.qq09-head-avatar img')).toHaveAttribute('src',/assets\/qq2009\/avatars\/1\.png$/);
  await expect.poll(()=>surface.locator('.qq09-head-avatar img').evaluate(image=>image.naturalWidth)).toBeGreaterThan(0);
  await expect.poll(()=>panel.locator('.qq09-friend-avatar').first().evaluate(image=>image.naturalWidth)).toBeGreaterThan(0);
  await expect(surface.locator('.qq09-service-btn')).toHaveCount(7);
  await page.screenshot({path:'/tmp/qq2009-original-skin.png'});
  await expect(surface.locator('.qq09-friend').first()).toHaveCSS('height','53px');
  await expect(panel).toContainText('我的好友');
  await expect(panel).toContainText('我的好友');
  await expect(panel).toContainText('[2/2]');
  await expect(panel).toContainText('Sky-Sun/shd');
  await panel.getByRole('button', { name: /Sky-Sun\/shd/ }).dblclick();
  const chat = page.locator('.xp-window[data-window-id="qq09-chat-sky"]');
  await expect(chat).toBeVisible();
  await chat.getByRole('button', { name: '表情', exact: true }).click();
  await expect(chat.locator('.qq09-face-popup img').first()).toBeVisible();
  await chat.locator('.qq09-face-popup img').first().click();
  await expect(chat.getByLabel('输入消息')).toHaveValue(/\[表情/);
  await chat.getByLabel('输入消息').fill('你好呀');
  await chat.locator('.qq09-classic-send').click();
  await expect(chat).toContainText('你好呀');
  await expect(chat.locator('.qq09-message.theirs')).toContainText(/嗨|你好/);
  expect(await page.evaluate(() => location.protocol)).toBe('http:');
  expect(await page.evaluate(() => localStorage.getItem('winoid.qq2009.local.v1'))).toContain('你好呀');
});

test('finds a contact and adds the local result to a chosen group', async ({ page }) => {
  const panel = page.locator('.xp-window[data-window-id="qq2009"]');
  await panel.getByTitle('查找好友').click();
  const finder = page.locator('.xp-window[data-window-id="qq2009-find"]');
  await finder.getByLabel('查找昵称或QQ号').fill('孤星');
  await finder.getByRole('button', { name: '查找', exact: true }).click();
  await expect(finder).toContainText('孤星落叶');
  await finder.getByRole('button', { name: '添加好友' }).click();
  const add = page.locator('.xp-window[data-window-id="qq2009-add"]');
  await add.getByRole('button', { name: '添加', exact: true }).click();
  await expect(panel).toContainText('孤星落叶');
});

test('configures local AI scheduled messages for a friend', async ({ page }) => {
  const panel = page.locator('.xp-window[data-window-id="qq2009"]');
  await panel.getByRole('button', { name: /Sky-Sun\/shd/ }).click({ button: 'right' });
  const menu = page.getByRole('menu');
  await menu.getByRole('menuitem', { name: /AI 定时消息/ }).click();
  const schedule = page.locator('.xp-window[data-window-id="qq2009-schedule-sky"]');
  await schedule.getByText('启用本机主动消息').click();
  await schedule.getByRole('button', { name: '确定' }).click();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('winoid.qq2009.local.v1')).groups[0].friends[0].aiSchedule.enabled)).toBe(true);
});

test('QQ2009 login window matches the provided landscape field order and menu links', async ({ page }) => {
  const login=page.locator('.xp-window[data-window-id="qq2009-login"]');
  await expect(login).toHaveCSS('width','482px');
  await expect(login).toHaveCSS('height','428px');
  await expect(login.getByRole('button',{name:'注册新帐号'})).toBeVisible();
  await expect(login.getByRole('button',{name:'找回密码'})).toBeVisible();
  await expect(login.locator('.qq09-auth-banner-art')).toHaveAttribute('src',/MiniLoginPanel_DefaultBanner\.bmp$/);
  const banner=login.locator('.qq09-auth-banner'),account=login.locator('.qq09-auth-account-row'),password=login.locator('.qq09-auth-password-row'),info=login.locator('.qq09-auth-info');
  expect(await banner.evaluate(el=>el.getBoundingClientRect().width)).toBeGreaterThan(300);
  expect(await banner.evaluate(el=>el.getBoundingClientRect().height)).toBeGreaterThan(60);
  expect(await account.evaluate(el=>el.getBoundingClientRect().top)).toBeLessThan(await password.evaluate(el=>el.getBoundingClientRect().top));
  const register=login.locator('.qq09-auth-account-row .qq09-auth-link'),field=login.getByLabel('QQ号码/账号');
  expect(await register.evaluate(el=>el.getBoundingClientRect().left)).toBeGreaterThan(await field.evaluate(el=>el.getBoundingClientRect().left));
  expect(await register.evaluate(el=>el.getBoundingClientRect().right)).toBeLessThanOrEqual(await login.evaluate(el=>el.getBoundingClientRect().right));
  expect(await info.evaluate(el=>el.getBoundingClientRect().bottom)).toBeLessThanOrEqual(await login.locator('.xp-window-body').evaluate(el=>el.getBoundingClientRect().bottom));
});

test('QQ2009 settings surface has no repeated contact-list grid background', async ({ page }) => {
  await page.locator('.xp-window[data-window-id="qq2009"] .qq09-main-menu').click();
  const menu=page.getByRole('menu');
  await menu.getByRole('menuitem',{name:'系统设置'}).click();
  const settings=page.locator('.xp-window[data-window-id="qq2009-settings"] .qq09-settings');
  await expect(settings).toBeVisible();
  await expect(settings).toHaveCSS('background-image','none');
});

test('QQ chat and secondary panes do not repeat the tiny blue contact grid', async ({ page }) => {
  const panel=page.locator('.xp-window[data-window-id="qq2009"]');
  await panel.getByRole('button',{name:/Sky-Sun\/shd/}).dblclick();
  const chat=page.locator('.xp-window[data-window-id="qq09-chat-sky"]');
  await expect(chat).toBeVisible();
  await expect(chat.locator('.qq09-classic-chat')).toHaveCSS('background-image','none');
  await expect(chat.locator('.qq09-messages')).toHaveCSS('background-image','none');
  await expect(chat.locator('.qq09-chat-edit')).toBeVisible();
});

test('QQ2009 notification-area icon opens/focuses the QQ window', async ({ page }) => {
  const tray=page.locator('#qq2009-tray');
  await expect(tray).toBeVisible();
  await expect(tray.locator('img')).toHaveAttribute('src',/assets\/qq2009\/mainpanel-icons\/SideBar\/QQBtn\.png$/);
  await tray.click();
  await expect(page.locator('.xp-window[data-window-id="qq2009"]')).toBeVisible();
});

test('friend context menu exposes the QQ2009-style actions without claiming network delivery', async ({ page }) => {
  const panel = page.locator('.xp-window[data-window-id="qq2009"]');
  await panel.getByRole('button', { name: /Sky-Sun\/shd/ }).click({ button: 'right' });
  const menu = page.getByRole('menu');
  for (const action of ['发送即时消息', '发送手机信息', '发送电子邮件', '影音交谈', '发送文件', '进入 QQ 空间', '消息记录', '查看资料', '修改备注姓名', '设置权限', '移至黑名单', '删除好友', '举报此用户']) {
    await expect(menu).toContainText(action);
  }
  await menu.getByRole('menuitem', { name: '发送即时消息' }).click();
  await expect(page.locator('.xp-window[data-window-id="qq09-chat-sky"]')).toBeVisible();
});

test('QQ2009 groups tab shows local rooms and opens a group chat', async ({ page }) => {
  const panel=page.locator('.xp-window[data-window-id="qq2009"]');
  await panel.getByTitle('群').click();
  const room=panel.locator('.qq09-room-row');
  await expect(room).toBeVisible();
  await expect(room).toContainText('本地讨论组');
  await room.dblclick();
  const chat=page.locator('.xp-window[data-window-id="qq09-room-room-local"]');
  await expect(chat).toBeVisible();
  await chat.getByLabel('输入消息').fill('群消息');
  await chat.getByRole('button',{name:/发送/}).click();
  await expect(chat).toContainText('群消息');
});

test('local accounts keep profiles and contacts isolated across logout and login', async ({ page }) => {
  const panel=page.locator('.xp-window[data-window-id="qq2009"]');
  await panel.locator('.qq09-name').click();
  const profile=page.locator('.xp-window[data-window-id="qq09-profile-self"]');
  await profile.locator('.qq09-profile-field').filter({hasText:'昵称'}).locator('input').fill('账号甲昵称');
  await profile.getByRole('button',{name:'保存资料'}).click();
  await panel.locator('.qq09-main-menu').click();
  await page.getByRole('menuitem',{name:/退出 \/ 切换账号/}).click();
  const auth=page.locator('.xp-window[data-window-id="qq2009-login"]');
  await auth.locator('.qq09-auth-account-row .qq09-auth-link').click({force:true});
  await auth.getByLabel('QQ号码/账号').fill('本地账号乙');
  await auth.getByLabel('密码',{exact:true}).fill('qq2009pass');
  await auth.getByLabel('确认密码',{exact:true}).fill('qq2009pass');
  await auth.getByRole('button',{name:'注册',exact:true}).click();
  const panelB=page.locator('.xp-window[data-window-id="qq2009"]');
  await expect(panelB.locator('.qq09-name')).toHaveText('本地账号乙');
  expect(await page.evaluate(()=>JSON.parse(localStorage.getItem('winoid.qq2009.local.v1')).groups[0].friends[0].name)).toBe('Sky-Sun/shd');
  await panelB.locator('.qq09-main-menu').click();
  await page.getByRole('menuitem',{name:/退出 \/ 切换账号/}).click();
  const authAgain=page.locator('.xp-window[data-window-id="qq2009-login"]');
  await authAgain.getByLabel('QQ号码/账号').fill('10086test');
  await authAgain.getByLabel('密码',{exact:true}).fill('qq2009pass');
  await authAgain.getByRole('button',{name:'登录',exact:true}).click();
  await expect(page.locator('.xp-window[data-window-id="qq2009"] .qq09-name')).toHaveText('账号甲昵称');
});

test('QQ classic chat follows reference split-pane layout and all bottom controls', async ({ page }) => {
  const panel=page.locator('.xp-window[data-window-id="qq2009"]');await panel.getByRole('button',{name:/Sky-Sun\/shd/}).dblclick();
  const chat=page.locator('.xp-window[data-window-id="qq09-chat-sky"]'),root=chat.locator('.qq09-classic-chat');
  await expect(chat).toHaveCSS('width','740px');await expect(root.locator('.qq09-classic-topbar .qq09-classic-toolbar-button')).toHaveCount(6);
  for(const label of ['短信','视频','语音','传文件','3D秀','邀请'])await expect(root.getByRole('button',{name:label,exact:true})).toBeVisible();
  await expect(chat.locator('.resize-handle')).toHaveCount(8);
  await root.getByRole('button',{name:'视频',exact:true}).click();await expect(root.locator('.qq09-call-inline')).toBeVisible();await expect(root.locator('.qq09-call-screen')).toBeVisible();await expect(page.locator('.xp-window[data-window-id="qq2009-call-sky"]')).toHaveCount(0);
  await root.getByRole('button',{name:'开始本地会话'}).click();await expect(root.locator('.qq09-call-state')).toContainText('本地模拟会话中');await root.locator('.qq09-call-inline').getByRole('button',{name:'关闭(C)'}).click();await expect(root.locator('.qq09-call-inline')).toHaveCount(0);await expect(root.locator('.qq09-classic-shows')).toBeVisible();
  const footer=await root.evaluate(node=>{const close=node.querySelector('.qq09-classic-close').getBoundingClientRect(),send=node.querySelector('.qq09-classic-send').getBoundingClientRect(),workspace=node.querySelector('.qq09-classic-workspace').getBoundingClientRect(),left=node.querySelector('.qq09-classic-left').getBoundingClientRect();return {close,send,workspace,left};});
  expect(footer.close.left).toBeGreaterThan(footer.left.left);expect(footer.send.right).toBeLessThanOrEqual(footer.left.right+2);expect(footer.send.left).toBeGreaterThan(footer.close.left);
  const shows=await root.locator('.qq09-classic-shows').evaluate(node=>{const box=node.getBoundingClientRect(),cards=[...node.querySelectorAll('.qq09-show-card')].map(card=>({box:card.getBoundingClientRect(),image:card.querySelector('.qq09-show-image').getBoundingClientRect(),fit:getComputedStyle(card.querySelector('.qq09-show-image')).objectFit}));const workspace=node.closest('.qq09-classic-workspace').getBoundingClientRect(),footer=node.closest('.qq09-classic-chat').querySelector('.qq09-classic-bottom').getBoundingClientRect();return {box,cards,workspace,footer};});
  expect(shows.cards).toHaveLength(2);for(const card of shows.cards){expect(card.box.height).toBeGreaterThan(0);expect(card.image.height).toBeGreaterThan(0);expect(card.fit).toBe('fill');}expect(shows.cards.at(-1).image.bottom).toBeGreaterThanOrEqual(shows.box.bottom-2);expect(shows.box.bottom).toBeGreaterThanOrEqual(shows.footer.bottom-1);expect(shows.footer.right).toBeLessThanOrEqual(shows.box.left+1);expect(shows.box.bottom).toBeGreaterThanOrEqual(shows.workspace.bottom-2);
  await expect(root.locator('.qq09-classic-workspace')).toHaveCSS('display','grid');await expect(root.locator('.qq09-classic-shows .qq09-show-card')).toHaveCount(2);
  await expect(root.getByRole('button',{name:'聊天记录(H)'})).toBeVisible();await expect(root.getByRole('button',{name:'消息模式(T)'})).toBeVisible();
  await expect(root.locator('.qq09-classic-close')).toBeVisible();await expect(root.locator('.qq09-classic-send')).toBeVisible();
  await root.locator('.qq09-send-options').click();await root.getByRole('menuitemradio',{name:'按 Ctrl+Enter 发送'}).click();
  await expect(root.locator('.qq09-classic-send')).toBeVisible();
  await expect(root.locator('.qq09-chat-toolbar .qq09-classic-edit-button')).toHaveCount(8);
  await root.getByRole('button',{name:'消息模式(T)'}).click();await expect(root).toHaveClass(/bubble-mode/);
  await root.getByRole('button',{name:'聊天记录(H)'}).click();await expect(page.locator('.xp-window[data-window-id="qq2009-history-sky"]')).toBeVisible();
});

test('QQ avatar column reaches the window bottom beside the footer at every size', async ({ page }) => {
  await page.locator('.xp-window[data-window-id="qq2009"]').getByRole('button',{name:/Sky-Sun\/shd/}).dblclick();
  const chat=page.locator('.xp-window[data-window-id="qq09-chat-sky"]'),root=chat.locator('.qq09-classic-chat');
  async function checkBottom(label){
    await expect.poll(()=>root.locator('.qq09-show-image').last().evaluate(image=>image.complete&&image.naturalWidth>0)).toBe(true);
    const geometry=await root.evaluate(node=>{
      const footer=node.querySelector('.qq09-classic-bottom').getBoundingClientRect(),shows=node.querySelector('.qq09-classic-shows').getBoundingClientRect(),image=node.querySelector('.qq09-show-card:last-child .qq09-show-image').getBoundingClientRect(),box=node.getBoundingClientRect();
      const bottomPixel=document.elementFromPoint((shows.left+shows.right)/2,(footer.top+footer.bottom)/2);
      return {footer,shows,image,box,bottomPixelIsImage:bottomPixel?.matches('.qq09-show-image')};
    });
    expect(Math.abs(geometry.shows.bottom-geometry.box.bottom)).toBeLessThanOrEqual(1);
    expect(Math.abs(geometry.image.bottom-geometry.box.bottom)).toBeLessThanOrEqual(2);
    expect(geometry.footer.right).toBeLessThanOrEqual(geometry.shows.left+1);
    expect(geometry.image.bottom-geometry.footer.top).toBeGreaterThanOrEqual(geometry.footer.height-2);
    expect(geometry.bottomPixelIsImage).toBe(true);
    await chat.screenshot({path:`/tmp/qq-chat-footer-fixed-${label}.png`});
  }
  await checkBottom('default');
  await page.setViewportSize({width:1440,height:900});
  const handle=await chat.locator('.resize-se').boundingBox();
  await page.mouse.move(handle.x+handle.width/2,handle.y+handle.height/2);await page.mouse.down();await page.mouse.move(handle.x+handle.width/2+260,handle.y+handle.height/2+90,{steps:8});await page.mouse.up();
  await checkBottom('resized');
  await chat.locator('.win-max').click();await checkBottom('maximized');
  await root.getByRole('button',{name:'视频',exact:true}).click();
  const call=await root.locator('.qq09-call-inline').boundingBox(),footer=await root.locator('.qq09-classic-bottom').boundingBox();
  expect(footer.x+footer.width).toBeLessThanOrEqual(call.x+1);
  await root.locator('.qq09-call-inline').getByRole('button',{name:'关闭(C)'}).click();
  await checkBottom('call-closed');
});

test('edits the local profile and persists QQ2009 detail fields', async ({ page }) => {
  const panel = page.locator('.xp-window[data-window-id="qq2009"]');
  await panel.locator('.qq09-name').click();
  const profile = page.locator('.xp-window[data-window-id="qq09-profile-self"]');
  await profile.locator('.qq09-profile-field').filter({ hasText: '昵称' }).locator('input').fill('新昵称');
  await profile.locator('.qq09-profile-field').filter({ hasText: '城市' }).locator('input').fill('石家庄');
  await profile.getByRole('button', { name: '保存资料' }).click();
  await expect(panel).toContainText('新昵称');
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('winoid.qq2009.local.v1')).profile.city)).toBe('石家庄');
});
