/* QQ2009-inspired offline messenger shell; all messages stay in localStorage. */
(() => {
  'use strict';
  const XP = window.XP;
  if (!XP) return;
  const E = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; };
  const t = (zh, en) => XP.t ? XP.t(zh, en) : zh;
  const avatarKinds=['1.png','2.png','3.png','4.png','5.png','6.png','7.png','8.png','9.png','10.png','11.png','12.png','13.png','14.png','15.png','16.png','17.png','18.png','19.png','20.png','21.png','22.png','23.png','24.png','25.png','26.png','27.png','28.png','29.png','30.png'];
  const oldAvatarKeys={penguin:'1.png',sunflower:'174.png',leaf:'175.png',violet:'176.png',cat:'177.png',bear:'178.png',moon:'179.png',fox:'180.png',rabbit:'181.png',rose:'182.png',star:'183.png',panda:'184.png','🐧':'1.png','🌻':'174.png','🍂':'175.png','🌸':'182.png','🐱':'177.png','🐻':'178.png','🌙':'179.png','🦊':'180.png','🐰':'181.png','🐼':'184.png','⭐':'183.png'};
  const qqAsset=(area,name)=>`assets/qq2009/${area}/${name}`;
  function avatarUrl(value){const file=oldAvatarKeys[value]||value||'1.png';return qqAsset('avatars',/^[0-9]+\.png$/.test(file)?file:'1.png');}
  function avatarImage(value,className='qq09-avatar-art'){const image=E('img',className);image.src=typeof value==='string'&&value.startsWith('data:image/')?value:avatarUrl(value);image.alt='';image.onerror=()=>{if(image.dataset.altCase!=='1'&&image.src.toLowerCase().endsWith('.png')){image.dataset.altCase='1';image.src=image.src.slice(0,-4)+'.PNG';}else if(!image.dataset.fallback){image.dataset.fallback='1';image.src=qqAsset('avatars','1.png');}};return image;}
  function iconButton(symbol,title,asset=null){const button=E('button','qq09-icon-button');button.title=title;button.setAttribute('aria-label',title);if(asset){const image=E('img','qq09-symbol');image.src=asset.startsWith('assets/')?asset:XP.icon(asset);image.alt='';button.append(image);}else button.textContent=symbol;return button;}
  function appendRichMessage(target,text){
    const expression=/\[表情(\d+)\]/g;let start=0,match;
    while((match=expression.exec(text))){if(match.index>start)target.append(document.createTextNode(text.slice(start,match.index)));const image=E('img','qq09-face-inline');image.src=qqAsset('faces',`${match[1]}.gif`);image.alt='[表情]';image.onerror=()=>{const fallback=qqAsset('faces',`${match[1]}fix.bmp`);if(image.dataset.fallback){image.replaceWith(document.createTextNode('[表情]'));}else{image.dataset.fallback='1';image.src=fallback;}};target.append(image);start=expression.lastIndex;}
    if(start<text.length)target.append(document.createTextNode(text.slice(start)));
  }
  const KEY='winoid.qq2009.local.v1', ACCOUNT_KEY='winoid.qq2009.accounts.v1';
  const QQ_ICON=qqAsset('mainpanel-icons','SideBar/QQBtn.png');
  const defaults = {
    profile: { name: '晓宇', qq: '1067395916', signature: '编辑个性签名', status: '我在线上', avatar: 'penguin' },
    groups: [
      { id: 'online', name: '我的好友', expanded: true, friends: [
        { id: 'sky', name: 'Sky-Sun/shd', qq: '385741845', avatar: 'sunflower', status: '认真的态度很重要~', online: true, persona: 'warm', aiSchedule:{enabled:false,minutes:5,nextAt:0} },
        { id: '孤星落叶', name: '孤星落叶', qq: '951495202', avatar: 'leaf', status: '梦很美♡但也会让人醒来', online: true, persona: 'poetic', aiSchedule:{enabled:false,minutes:10,nextAt:0} }
      ]},
      { id: 'friends', name: '朋友', expanded: false, friends: [] },
      { id: 'family', name: '家人', expanded: false, friends: [] },
      { id: 'classmates', name: '同学', expanded: false, friends: [] },
      { id: 'strangers', name: '陌生人', expanded: false, friends: [] },
      { id: 'blacklist', name: '黑名单', expanded: false, friends: [] }
    ], threads: {}, rooms:[{id:'room-local',name:'本地讨论组',members:['sky','孤星落叶'],thread:[]}], notices: []
  };
  function load(){
    try{
      const value=JSON.parse(localStorage.getItem(KEY)||'null');
      const users=JSON.parse(localStorage.getItem(ACCOUNT_KEY)||'[]');
      const owner=value?.accountId||value?.lastAccountId;
      const stored=Array.isArray(users)?users.find(item=>item.qq===owner)?.data:null;
      const source=stored&&Array.isArray(stored.groups)?stored:value;
      if(!source||!Array.isArray(source.groups))return structuredClone(defaults);
      return {...structuredClone(defaults),...source,profile:{...defaults.profile,...source.profile},groups:source.groups};
    }catch{return structuredClone(defaults);}
  }
  let model = load();
  function save(){try{localStorage.setItem(KEY,JSON.stringify(model));const owner=model.accountId||model.lastAccountId;if(owner){const users=accounts(),user=users.find(item=>item.qq===owner);if(user){user.data=structuredClone(model);saveAccounts(users);}}}catch{/* Keep current session usable if local storage is full. */}}
  function accounts(){try{const value=JSON.parse(localStorage.getItem(ACCOUNT_KEY)||'[]');return Array.isArray(value)?value:[];}catch{return[];}}
  function saveAccounts(items){localStorage.setItem(ACCOUNT_KEY,JSON.stringify(items));}
  async function passwordDigest(salt,password){const bytes=new TextEncoder().encode(`${salt}:${password}`);if(globalThis.crypto?.subtle){const hash=await crypto.subtle.digest('SHA-256',bytes);return Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,'0')).join('');}let h=2166136261;for(const value of bytes)h=Math.imul(h^value,16777619);return 'local-'+(h>>>0).toString(16);}
  const allFriends = () => model.groups.flatMap(group => group.friends.map(friend => ({ ...friend, groupId: group.id })));
  const esc = value => String(value ?? '').slice(0, 2000);
  const timeNow = () => new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const formatBytes=value=>{const bytes=Number(value)||0;return bytes<1024?`${bytes} B`:bytes<1048576?`${(bytes/1024).toFixed(1)} KB`:`${(bytes/1048576).toFixed(2)} MB`;};
  function localReply(friend,message){
    const text=message.trim(),lower=text.toLowerCase(),history=model.threads[friend.id]||[],hasQuestion=/吗|么|什么|怎么|如何|为什么|？|\?/.test(text);
    const lastBot=[...history].reverse().find(item=>item.from==='bot')?.text||'';
    let choices;
    if(/你好|嗨|hello|hi|早上好|下午好/.test(lower))choices=['嗨，终于等到你啦。今天过得怎么样？','你好呀！最近有什么新鲜事想跟我分享吗？'];
    else if(/在吗|忙吗/.test(text))choices=['在呢，我正好有空。你想聊什么？','当然在呀，刚刚还在想你今天会不会来找我。'];
    else if(/谢谢|谢啦|感谢/.test(text))choices=['不用谢啦，能帮到你我很开心。','朋友之间不用客气。你还有别的事想聊吗？'];
    else if(/再见|拜拜|晚安/.test(text))choices=['好呀，回头再聊，记得照顾好自己。','晚安，祝你今晚做个好梦，明天再聊。'];
    else if(/难过|伤心|烦|焦虑|压力|累死/.test(text))choices=['听起来你最近真的不容易。想从哪件事开始说？我会认真听。','先别急着一个人扛着。发生什么了？我们可以一起理一理。','抱抱你。你现在最希望有什么事情能变得不一样？'];
    else if(/开心|高兴|快乐|成功|通过|拿到|考上/.test(text))choices=['哇，这真是个好消息！你最开心的是哪一部分？','听你这么说我也替你高兴。快讲讲具体发生了什么。'];
    else if(/工作|上班|同事|老板|项目|面试/.test(text))choices=['工作上的事有时确实挺消耗人的。你现在最想先解决哪一点？','如果把这件事拆成最小的一步，你觉得可以先做什么？'];
    else if(/学习|考试|作业|课程|学校|论文/.test(text))choices=['学习任务多的时候，先分成小块会轻松些。你现在在准备哪一门？','你愿意先挑最难的部分，还是先从容易完成的开始？'];
    else if(/吃|饭|午餐|晚餐|早餐/.test(text))choices=['说到吃的我也来精神啦。你今天吃了什么好吃的？','今天想吃点清淡的还是来点喜欢的？'];
    else if(/天气|下雨|晴天|冷|热/.test(text))choices=['天气变化真的会影响心情。你那边现在是什么天气？','记得按天气添减衣服呀，你今天要出门吗？'];
    else if(/喜欢|恋爱|感情|朋友/.test(text))choices=['人与人相处确实需要一点时间和理解。你最在意的是什么？','听起来这段关系对你很重要。最近发生了什么让你这样想？'];
    else if(/建议|怎么办|帮我|应该/.test(text))choices=['我可以陪你一起想办法。你最希望达成的结果是什么？','先说说你已经尝试过什么，也许能找到新的方向。'];
    else if(hasQuestion)choices=['这个问题值得好好想想。你目前倾向哪一种答案？','我想先了解一点背景：是什么让你开始考虑这件事？','如果不急着下结论，你觉得有哪些可能性？'];
    else if(lastBot&&history.length>2)choices=['我记得你刚才提到了“'+lastBot.slice(0,18)+'”。这和你现在说的有关吗？','我在认真听你说。然后呢？','你愿意再多讲一点吗？'];
    else choices=['嗯，我听着呢。你最想让我记住哪一点？','我能理解你的意思。你自己怎么看这件事？','如果从今天开始做一点改变，你会想先做什么？','这件事对你来说应该挺重要的。愿意多说一点吗？'];
    const seed=Array.from(text).reduce((sum,char)=>sum+char.charCodeAt(0),0)+history.length*13;
    return choices[seed%choices.length];
  }
  function refImage(area,path,cls=''){const image=E('img',cls);image.src=qqAsset(area,path);image.alt='';image.draggable=false;return image;}
  function launch(){
    const session=accounts().find(item=>item.qq===model.accountId);
    if(session)return mainWindow();
    return authWindow();
  }
  function authWindow(){
    const old=XP.getWindow?.('qq2009-login');if(old){old.focus();return old;}
    const root=E('div','qq09-auth');
    const banner=E('header','qq09-auth-banner');banner.append(refImage('login','MiniLoginPanel_DefaultBanner.bmp','qq09-auth-banner-art'));
    const form=E('form','qq09-auth-form'),status=E('p','qq09-auth-status-message','');status.setAttribute('role','status');
    const accountRow=E('div','qq09-auth-account-row'),accountLabel=E('label','qq09-auth-label','账号:');
    const accountField=E('input','qq09-auth-input');accountField.autocomplete='username';accountField.placeholder='';accountField.setAttribute('aria-label','QQ号码/账号');accountField.value=model.lastAccountId||'';
    const accountPicker=E('select','qq09-auth-account-picker');accountPicker.setAttribute('aria-label','选择已注册账号');accountPicker.title='选择账号';
    const emptyAccount=E('option','','');emptyAccount.value='';accountPicker.append(emptyAccount);
    accounts().forEach(user=>{const option=E('option','',user.qq);option.value=user.qq;accountPicker.append(option);});
    accountPicker.onchange=()=>{if(accountPicker.value)accountField.value=accountPicker.value;};
    const registerLink=E('button','qq09-auth-link','注册新帐号');registerLink.type='button';
    accountRow.append(accountLabel,accountField,accountPicker,registerLink);
    const passwordRow=E('div','qq09-auth-password-row'),passwordLabel=E('label','qq09-auth-label','密码:');
    const password=E('input','qq09-auth-input');password.type='password';password.autocomplete='current-password';password.placeholder='';password.setAttribute('aria-label','密码');
    const keyboard=E('button','qq09-auth-keyboard','');keyboard.type='button';keyboard.title='软键盘';keyboard.append(refImage('login','keyboard.png'));
    const passwordBorder=E('div','qq09-auth-pwdborder');passwordBorder.append(keyboard,password);passwordRow.append(passwordLabel,passwordBorder);
    const confirmRow=E('div','qq09-auth-confirm-row'),confirmLabel=E('label','qq09-auth-label','确认:');
    const confirmPassword=E('input','qq09-auth-input');confirmPassword.type='password';confirmPassword.autocomplete='new-password';confirmPassword.placeholder='';confirmPassword.setAttribute('aria-label','确认密码');confirmRow.append(confirmLabel,confirmPassword);
    const forget=E('button','qq09-auth-link qq09-auth-forget','找回密码');forget.type='button';
    const statusRow=E('div','qq09-auth-status-row'),stateLabel=E('span','qq09-auth-label','状态:');
    const statusSelect=E('select','qq09-auth-status-select');[['我在线上','在线'],['忙碌','忙碌'],['离开','离开'],['请勿打扰','请勿打扰'],['隐身','隐身'],['离线','离线']].forEach(([label,value])=>{const option=E('option','',label);option.value=value;statusSelect.append(option);});
    const remember=E('label','qq09-remember'),rememberBox=E('input','');rememberBox.type='checkbox';rememberBox.checked=false;remember.append(rememberBox,E('span','','记住密码'));
    const auto=E('label','qq09-remember qq09-auto-login'),autoBox=E('input','');autoBox.type='checkbox';autoBox.checked=false;auto.append(autoBox,E('span','','自动登录'));
    statusRow.append(stateLabel,statusSelect,remember,auto);
    const footer=E('div','qq09-auth-footer'),setting=E('button','qq09-auth-setting');setting.type='button';setting.append(refImage('login','netsetting.png'),E('span','','设置'));
    const loginButton=E('button','qq09-auth-submit','登录');loginButton.type='submit';footer.append(setting,loginButton);
    const info=E('div','qq09-auth-info');info.append(refImage('login','infomation.png'),E('p','','QQ2009 本地离线模拟版：账号和聊天数据保存在当前设备，不会连接腾讯服务器。'));
    const brand=E('span','qq09-auth-local','本机数据保存在此设备');
    form.append(accountRow,passwordRow,confirmRow,forget,statusRow,status,footer,info);root.append(banner,form);
    let mode='login';
    const win=XP.openWindow({id:'qq2009-login',title:'QQ2009 正式版',icon:QQ_ICON,width:482,height:428,minWidth:482,minHeight:428,windowClass:'qq09-login-window',content:root,resizable:false});
    function setMode(next){mode=next;status.textContent=next==='register'?'创建本机QQ账号':next==='reset'?'本机密码找回：输入账号和新密码':'';registerLink.textContent=next==='register'?'返回登录':'注册新帐号';forget.textContent=next==='reset'?'返回登录':'找回密码';confirmRow.hidden=next==='login';accountRow.classList.toggle('qq09-auth-account-reset',next==='reset');passwordRow.hidden=false;passwordLabel.textContent=next==='reset'?'新密码:':'密码:';confirmLabel.textContent=next==='reset'?'确认新密码:':'确认:';rememberBox.closest('label').style.display=next==='login'?'flex':'none';autoBox.closest('label').style.display=next==='login'?'flex':'none';loginButton.textContent=next==='register'?'注册':next==='reset'?'保存新密码':'登录';accountField.value=model.lastAccountId||'';password.value='';confirmPassword.value='';accountField.focus();}
    setMode('login');
    registerLink.onclick=()=>setMode(mode==='register'?'login':'register');
    forget.onclick=()=>setMode(mode==='reset'?'login':'reset');
    keyboard.onclick=()=>password.focus();setting.onclick=()=>{status.textContent='网络设置仅用于以后配置本地服务；当前所有账号和聊天均保存在此设备。';};
    autoBox.onchange=()=>{if(autoBox.checked)rememberBox.checked=true;};
    form.addEventListener('submit',async event=>{
      event.preventDefault();loginButton.disabled=true;
      try{
        const identity=accountField.value.trim(),secret=password.value,users=accounts();
        if(identity.length<2)throw new Error('请输入账号或QQ号码。');
        if(mode==='reset'){
          const user=users.find(item=>item.qq===identity||item.name===identity);if(!user)throw new Error('未找到本机账号，请先核对账号。');
          if(secret.length<4||secret!==confirmPassword.value)throw new Error('新密码至少4位且两次输入必须一致。');
          user.salt=crypto.getRandomValues(new Uint8Array(16)).join('-');user.hash=await passwordDigest(user.salt,secret);saveAccounts(users);status.textContent='本机密码已重设，请登录。';setMode('login');return;
        }
        if(secret.length<4)throw new Error('密码至少4位。');
        if(mode==='register'){
          if(secret!==confirmPassword.value)throw new Error('两次输入的密码不一致。');
          if(users.some(user=>user.qq===identity||user.name===identity))throw new Error('本地账号已存在，请直接登录。');
          const qq=identity.replace(/[^0-9]/g,'')||String(Date.now()).slice(-10),salt=crypto.getRandomValues(new Uint8Array(16)).join('-'),hash=await passwordDigest(salt,secret);
          users.push({qq,name:identity,salt,hash,createdAt:Date.now()});saveAccounts(users);
          model=structuredClone(defaults);model.profile.name=identity;model.profile.qq=qq;model.accountId=qq;model.autoLogin=autoBox.checked;model.lastAccountId=rememberBox.checked?qq:null;save();win.close();mainWindow();return;
        }
        const user=users.find(item=>item.qq===identity||item.name===identity);if(!user)throw new Error('未找到本机账号，请先注册。');
        if(await passwordDigest(user.salt,secret)!==user.hash)throw new Error('密码不正确。');
        model={...structuredClone(defaults),...(user.data||{}),profile:{...defaults.profile,...user.data?.profile,name:user.data?.profile?.name||user.name,qq:user.qq},accountId:user.qq,lastAccountId:rememberBox.checked?user.qq:null,autoLogin:autoBox.checked};save();
        win.close();mainWindow();
      }catch(error){status.textContent=error.message||'登录失败';}
      finally{loginButton.disabled=false;}
    });
    accountField.focus();return win;
  }
  function mainWindow() {
    const existing=XP.getWindow?.('qq2009');if(existing){existing.focus();return existing;}
    const root=E('div','qq09');
    const canvas=E('div','qq09-canvas');
    const titleTexture=refImage('default-mainpanel','MainPanel_TitleBackgroundBluelight_background.png','qq09-title-texture');
    const profile=E('section','qq09-head');
    const avatar=E('button','qq09-head-avatar');avatar.title='更换头像';avatar.setAttribute('aria-label','更换头像');avatar.append(avatarImage(model.profile.avatar));
    const identity=E('div','qq09-identity');
    const account=E('button','qq09-name',model.profile.name);account.title='状态';
    const state=E('button','qq09-status',`● ${model.profile.status}`);state.title='切换在线状态';
    const signature=E('button','qq09-signature',model.profile.signature);
    identity.append(account,state,signature);
    const weather=E('div','qq09-weather','');weather.title='天气';
    profile.append(avatar,identity,weather,titleTexture);
    const service=E('nav','qq09-service');
    [['MainMenuFrame/QQZone.png','QQ空间'],['MainMenuFrame/TencentNet.png','腾讯网'],['MainMenuFrame/PaiPai.png','拍拍'],['MainMenuFrame/tenpay20.png','财付通'],['MainMenuFrame/msgmgr.png','消息管理'],['MainMenuFrame/find.png','查找好友'],['MainMenuFrame/Setting.png','设置']].forEach(([path,label])=>{const button=E('button','qq09-service-btn');button.title=label;button.append(refImage('mainpanel-icons',path));service.append(button);});
    const searchWrap=E('div','qq09-search-wrap');
    const search=E('input','qq09-search');search.placeholder='搜索好友及关联信息';search.setAttribute('aria-label','搜索好友');searchWrap.append(refImage('default-mainpanel/search','MainPanel_SearchContact_background.png','qq09-search-skin'),search);
    const yellow=E('button','qq09-yellow');yellow.append(refImage('default-mainpanel','MainPanel_YellowBar_background.bmp','qq09-yellow-skin'),E('span','', '好友动态'));yellow.title='好友动态';
    const tabs=E('nav','qq09-tabs');
    const tabDefs=[['最近','MainPanel_RecentMainTabButton_texture.png','MainPanel_RecentMainTabButton_texture2.png','messages'],['联系人','MainPanel_ContactMainTabButton_texture.png','MainPanel_ContactMainTabButton_texture2.png','contacts'],['群','MainPanel_GroupMainTabButton_texture.png','MainPanel_GroupMainTabButton_texture2.png','groups']];
    tabDefs.forEach(([label,normal,selected,key],i)=>{const b=E('button','qq09-tab'+(i===1?' active':''));b.title=label;b.dataset.tab=key;b.append(refImage('default-mainpanel',i===1?selected:normal));tabs.append(b);});
    const list=E('section','qq09-list');
    const sidebar=E('nav','qq09-sidebar');
    [['QQBtn.png','QQ好友'],['MyServiceBtn.png','服务'],['panelcenterbtn.png','面板中心'],['hidebtn.png','隐藏侧栏']].forEach(([file,label])=>{const b=E('button','qq09-sidebar-btn');b.title=label;b.append(refImage('mainpanel-icons/SideBar',file));sidebar.append(b);});
    const friendArea=E('div','qq09-friend-area');friendArea.append(list);
    const sidebarButtons=[...sidebar.querySelectorAll('button')];
    sidebarButtons[0].onclick=()=>{currentTab='contacts';tabs.querySelectorAll('button').forEach(button=>button.classList.toggle('active',button.dataset.tab==='contacts'));render();};
    sidebarButtons[1].onclick=()=>openLocalTools();sidebarButtons[2].onclick=()=>settings();
    sidebarButtons[3].onclick=()=>{const collapsed=sidebar.classList.toggle('collapsed');friendArea.classList.toggle('sidebar-collapsed',collapsed);sidebarButtons[3].title=collapsed?'显示侧栏':'隐藏侧栏';};
    yellow.onclick=()=>openSpace(model.profile);
    const bottom=E('footer','qq09-bottom');
    const mainMenu=E('button','qq09-main-menu');mainMenu.title='主菜单';mainMenu.append(refImage('default-mainpanel/MainMenuButton','MainPanel_MainMenuButton_Background_background.png'));
    const quick=E('nav','qq09-quick');
    [['MainMenuFrame/msgmgr.png','消息管理','messages'],['MainMenuFrame/find.png','查找联系人','find'],['MainMenuFrame/Tools.png','工具','tools']].forEach(([path,label,action])=>{const b=E('button','qq09-quick-btn');b.title=label;b.dataset.action=action;b.append(refImage('mainpanel-icons',path));quick.append(b);});
    bottom.append(mainMenu,quick);
    const frame=E('div','qq09-frame');frame.append(titleTexture,profile,service,searchWrap,yellow,tabs,sidebar,friendArea,bottom);canvas.append(frame);root.append(canvas);
    let currentTab='contacts',selectedFriend='sky',resizeObserver,aiTicker;
    const panel=XP.openWindow({id:'qq2009',title:'QQ2009',icon:QQ_ICON,width:400,height:950,minWidth:300,minHeight:520,contentAspect:235/600,windowClass:'qq09-main-window',content:root,onClose(){resizeObserver?.disconnect();if(aiTicker)clearInterval(aiTicker);}});
    const fit=()=>{const scale=Math.min(root.clientWidth/235,root.clientHeight/600);canvas.style.transform=`scale(${scale})`;canvas.style.width='235px';canvas.style.height='600px';};
    resizeObserver=new ResizeObserver(fit);resizeObserver.observe(root);fit();
    function toast(title,message){XP.notify?.(title,message);}
    function scheduleSettings(friend){
      const schedule=friend.aiSchedule||{enabled:false,minutes:5,nextAt:0};friend.aiSchedule=schedule;
      const box=E('div','qq09-settings'),heading=E('h3','',`与 ${friend.name} 的 AI 定时消息`),enabled=E('input','');enabled.type='checkbox';enabled.checked=!!schedule.enabled;
      const toggle=E('label','qq09-schedule-toggle');toggle.append(enabled,E('span','','启用本机主动消息'));
      const interval=E('select','qq09-input');[1,5,10,15,30,60].forEach(minutes=>{const option=E('option','',`${minutes} 分钟`);option.value=String(minutes);option.selected=minutes===Number(schedule.minutes||5);interval.append(option);});
      const preview=E('p','qq09-schedule-note','启用后只在QQ2009保持打开时运行；消息保存在本机，不会联网。');
      const saveButton=E('button','qq09-send','确定'),cancel=E('button','qq09-send','取消');box.append(heading,toggle,E('label','qq09-schedule-label','发送间隔：'),interval,preview,saveButton,cancel);
      const win=XP.openWindow({id:`qq2009-schedule-${friend.id}`,title:'AI 定时消息',icon:QQ_ICON,width:380,height:330,minWidth:310,minHeight:280,content:box});
      saveButton.onclick=()=>{schedule.enabled=enabled.checked;schedule.minutes=Number(interval.value);schedule.nextAt=Date.now()+schedule.minutes*60000;friend.aiSchedule=schedule;save();ensureAiTicker();win.close();};cancel.onclick=()=>win.close();return win;
    }
    function scheduledMessage(friend){
      const recent=(model.threads[friend.id]||[]).slice(-6).filter(item=>item.from==='me');
      const prompts=recent.length?[
        `刚才你提到“${recent.at(-1).text.slice(0,24)}”，后来怎么样啦？`,
        '我想起我们刚才聊的事情了，你现在感觉好些了吗？',
        '路过来问候一下，今天有没有什么新鲜事想分享？'
      ]:['来打个招呼～今天过得怎么样？','我刚上线，想起你啦。最近有什么开心的事吗？','有空聊两句吗？今天有没有遇到什么有趣的事情？'];
      const index=(Math.floor(Date.now()/60000)+friend.name.length+(model.threads[friend.id]?.length||0))%prompts.length;
      return prompts[index];
    }
    function ensureAiTicker(){
      if(aiTicker)return;
      if(!allFriends().some(friend=>friend.aiSchedule?.enabled))return;
      aiTicker=setInterval(()=>{
        const scheduled=allFriends().filter(friend=>friend.aiSchedule?.enabled);
        if(!scheduled.length){clearInterval(aiTicker);aiTicker=null;return;}
        let changed=false;const now=Date.now();
        for(const friend of scheduled){
          const schedule=friend.aiSchedule;if(Number(schedule.nextAt)>now)continue;
          const thread=model.threads[friend.id]||(model.threads[friend.id]=[]);
          thread.push({from:'bot',text:scheduledMessage(friend),time:timeNow(),scheduled:true});
          schedule.nextAt=now+Math.max(1,Number(schedule.minutes)||5)*60000;changed=true;
          XP.notify?.(friend.name,'QQ2009：'+thread.at(-1).text);
          window.dispatchEvent(new CustomEvent('qq09-thread-updated',{detail:{friendId:friend.id}}));
        }
        if(changed)save();
      },10000);
    }
    function localContactAction(friend,kind){
      if(kind==='qq')return openChat(friend);
      if(kind==='zone')return openSpace(friend);
      if(kind==='file')return openLocalFilePicker(friend,false);
      if(kind==='image')return openLocalFilePicker(friend,true);
      if(kind==='voice'||kind==='video'){
        const win=openChat(friend),chat=document.querySelector(`.xp-window[data-window-id="qq09-chat-${friend.id}"] .qq09-classic-chat`);if(!chat)return win;
        const workspace=chat.querySelector('.qq09-classic-workspace'),shows=chat.querySelector('.qq09-classic-shows');chat.querySelector('.qq09-call-inline')?.remove();
        const panel=E('section',`qq09-call-inline ${kind==='video'?'video-call':'voice-call'}`);panel.setAttribute('aria-label',kind==='video'?'视频通话':'语音通话');
        const screen=E('div','qq09-call-screen');if(kind==='video'){const video=E('img','qq09-call-video');video.src=friend.callPreview||'assets/qq2009/chat-reference/peer-show.png';video.alt=`${friend.name} 的本地模拟视频画面`;video.onerror=()=>{video.src=avatarUrl(friend.avatar);};screen.append(video);}else{screen.append(avatarImage(friend.avatar,'qq09-call-avatar'));}
        const name=E('strong','qq09-call-name',friend.name),state=E('span','qq09-call-state','等待对方接受邀请…'),audio=E('div','qq09-call-audio');audio.append(E('label','','语音'),E('span','qq09-call-speaker','◖))'),E('input',''));audio.querySelector('input').type='range';audio.querySelector('input').value='60';audio.querySelector('input').setAttribute('aria-label','语音音量');
        const controls=E('div','qq09-call-controls'),accept=E('button','qq09-call-control','开始本地会话'),end=E('button','qq09-call-control','关闭(C)');controls.append(accept,end);panel.append(screen,name,state,audio,controls);shows.replaceWith(panel);
        accept.onclick=()=>{state.textContent='本地模拟会话中 · 00:00';accept.textContent='通话中';accept.disabled=true;panel.classList.add('connected');};end.onclick=()=>{panel.replaceWith(shows);};return win;
      }
      const box=E('div','qq09-local-compose'),heading=E('h3','',kind==='sms'?'本地短信':'本地邮件'),field=E('textarea','qq09-input');field.placeholder=kind==='sms'?'输入本地短信记录…':'输入邮件内容…';field.setAttribute('aria-label',field.placeholder);const send=E('button','qq09-send','保存到本地记录');box.append(heading,E('p','qq09-local-note',`记录对象：${friend.name}。这只保存在当前设备，不会发送到手机短信或邮件服务器。`),field,send);
      const win=XP.openWindow({id:`qq2009-${kind}-${friend.id}`,title:`${friend.name} - ${heading.textContent}`,icon:QQ_ICON,width:440,height:340,minWidth:320,minHeight:260,content:box});
      send.onclick=()=>{const text=field.value.trim();if(!text)return;const list=model.threads[friend.id]||(model.threads[friend.id]=[]);list.push({from:'me',text:`[${kind==='sms'?'短信':'邮件'}] ${text}`,time:timeNow()});save();window.dispatchEvent(new CustomEvent('qq09-thread-updated',{detail:{friendId:friend.id}}));win.close();};return win;
    }
    function openLocalFilePicker(friend,imagesOnly){
      const picker=E('div','qq09-local-picker'),search=E('input','qq09-input');search.placeholder=imagesOnly?'选择图片':'选择本地文件';search.setAttribute('aria-label','筛选本地文件');const listNode=E('div','qq09-local-picker-list'),cancel=E('button','qq09-send','取消');picker.append(search,listNode,cancel);
      const files=(XP.fs?.all?.()||[]).filter(node=>node.type==='file'&&!node.deleted&&(!imagesOnly||node.mime?.startsWith('image/')));
      const win=XP.openWindow({id:`qq2009-attachment-${Date.now()}`,title:imagesOnly?'选择图片':'选择本地文件',icon:QQ_ICON,width:420,height:400,minWidth:300,minHeight:300,content:picker});
      const draw=()=>{listNode.replaceChildren();const query=search.value.trim().toLowerCase();files.filter(node=>node.name.toLowerCase().includes(query)).slice(0,150).forEach(node=>{const item=E('button','qq09-local-file'),icon=E('img','');icon.src=XP.fileIcon?.(node)||qqAsset('mainpanel-icons','menu/name.png');const label=E('span','',`${XP.fs.path?.(node.id)||node.name} · ${formatBytes(node.size||0)}`);item.append(icon,label);item.onclick=()=>{try{const dataUrl=XP.fs.read(node.id);if(typeof dataUrl!=='string'||dataUrl.length>3*1024*1024)throw new Error('文件大于本地聊天限制。');const list=model.threads[friend.id]||(model.threads[friend.id]=[]);list.push({from:'me',text:'',time:timeNow(),attachment:{name:node.name,mime:node.mime||'application/octet-stream',size:node.size||0,dataUrl}});save();window.dispatchEvent(new CustomEvent('qq09-thread-updated',{detail:{friendId:friend.id}}));win.close();XP.getWindow?.(`qq09-chat-${friend.id}`)?.focus();}catch(error){toast('本地附件',error.message||'无法读取本地文件。');}};listNode.append(item);});if(!listNode.children.length)listNode.append(E('p','qq09-empty','本地文件列表为空。'));};
      search.oninput=draw;cancel.onclick=()=>win.close();draw();return win;
    }
    function toggleFollow(friend){friend.followed=!friend.followed;save();XP.notify?.('QQ2009',friend.followed?`已关注 ${friend.name}。`:`已取消关注 ${friend.name}。`);}
    function sendLocalGift(friend){const box=E('div','qq09-gift-picker');box.append(E('h3','',`给 ${friend.name} 送一份本地礼物`));[['🌹','玫瑰'],['🎂','蛋糕'],['⭐','星星'],['🎁','礼物']].forEach(([symbol,label],index)=>{const button=E('button','qq09-gift-choice',label);button.onclick=()=>{const gifts=friend.gifts||(friend.gifts=[]);gifts.push({name:label,index,time:timeNow()});const thread=model.threads[friend.id]||(model.threads[friend.id]=[]);thread.push({from:'me',text:`[赠送${label}]`,time:timeNow()});save();win.close();openChat(friend);};box.append(button);});const win=XP.openWindow({id:`qq09-gift-${friend.id}`,title:'赠送礼品',icon:QQ_ICON,width:350,height:240,minWidth:300,minHeight:210,content:box});}
    function openLocalMembership(friend){
      const box=E('div','qq09-membership'),header=E('header','qq09-membership-head');header.append(refImage('common','All_logo32-xp.ico'),E('div','','QQ会员 · 本机体验'));
      const days=Number(friend.memberDays)||0,checkin=E('button','qq09-send',friend.checkedIn?'今日已签到':'每日签到'),note=E('p','qq09-local-note',`本机体验天数：${days} 天。会员图标和签到记录只保存在此设备。`),badge=E('p','qq09-member-badge',friend.memberBadge||'普通好友');
      checkin.disabled=!!friend.checkedIn;checkin.onclick=()=>{friend.checkedIn=true;friend.memberDays=days+1;friend.memberBadge='本地活跃会员';save();note.textContent=`本机体验天数：${friend.memberDays} 天。今日签到已记录。`;badge.textContent=friend.memberBadge;checkin.textContent='今日已签到';checkin.disabled=true;};
      const toggle=E('button','qq09-send',friend.vip?'取消本机会员体验':'启用本机会员体验');toggle.onclick=()=>{friend.vip=!friend.vip;friend.memberBadge=friend.vip?'本地体验会员':'普通好友';badge.textContent=friend.memberBadge;toggle.textContent=friend.vip?'取消本机会员体验':'启用本机会员体验';save();};box.append(header,badge,note,checkin,toggle);
      return XP.openWindow({id:`qq09-vip-${friend.id}`,title:`${friend.name} - 会员快捷功能`,icon:QQ_ICON,width:360,height:300,minWidth:300,minHeight:240,content:box});
    }
    function reportLocally(friend){
      const box=E('div','qq09-report'),reason=E('select','qq09-input');['骚扰信息','虚假资料','垃圾内容','其他原因'].forEach(value=>reason.append(E('option','',value)));
      const note=E('textarea','qq09-input');note.placeholder='补充本机备注（不会上传）';const saveReport=E('button','qq09-send','保存本机记录');box.append(E('h3','',`关于 ${friend.name}`),E('p','qq09-local-note','离线版本不会将投诉发送给任何服务器；仅保存为本机备注。'),reason,note,saveReport);
      const win=XP.openWindow({id:`qq09-report-${friend.id}`,title:'本地举报记录',icon:QQ_ICON,width:360,height:300,minWidth:300,minHeight:230,content:box});
      saveReport.onclick=()=>{friend.localReport={reason:reason.value,note:note.value,time:timeNow()};save();win.close();XP.notify?.('QQ2009','已保存在本机联系人备注。');};return win;
    }
    function context(friend,event) {
      event.preventDefault(); event.stopPropagation();
      XP.showContextMenu?.(event.clientX,event.clientY,[
        {label:'发送即时消息',icon:'assets/qq2009/mainpanel-icons/menu/sendmsg.png',action:()=>localContactAction(friend,'qq')},
        {label:'发送手机信息',icon:'assets/qq2009/mainpanel-icons/MainMenuFrame/mainmenu_mobilebtn20_mobile.png',action:()=>localContactAction(friend,'sms')},
        {label:'发送电子邮件',icon:'assets/qq2009/mainpanel-icons/MainMenuFrame/msgmgr.png',action:()=>localContactAction(friend,'email')},
        {label:'影音交谈',icon:'assets/qq2009/mainpanel-icons/MainMenuFrame/MiniService.png',action:()=>localContactAction(friend,'video')},
        {label:'发送文件',icon:'assets/qq2009/mainpanel-icons/menu/moveuser.png',action:()=>localContactAction(friend,'file')},
        {label:'进入 QQ 空间',icon:'assets/qq2009/mainpanel-icons/MainMenuFrame/QQZone.png',action:()=>localContactAction(friend,'zone')},
        {label:'会员快捷功能',icon:'assets/qq2009/mainpanel-icons/MainMenuFrame/Vip.png',action:()=>openLocalMembership(friend)},
        {label:'一起玩游戏',icon:'minesweeper',action:()=>XP.launch('games')},
        {label:'给好友赠送礼品',icon:'assets/qq2009/mainpanel-icons/MainMenuFrame/PaiPai.png',action:()=>sendLocalGift(friend)},
        {label:'关注此好友',icon:'assets/qq2009/mainpanel-icons/MainMenuFrame/QQZone.png',action:()=>toggleFollow(friend)},
        {separator:true},
        {label:'查看资料',icon:'assets/qq2009/mainpanel-icons/menu/name.png',action:()=>showProfile(friend)},
        {label:'修改备注姓名',icon:'assets/qq2009/mainpanel-icons/menu/name.png',action:()=>editRemark(friend)},
        {label:'设置权限',icon:'assets/qq2009/mainpanel-icons/MainMenuFrame/Setting.png',action:()=>friendSettings(friend)},
        {label:'消息记录',icon:'assets/qq2009/mainpanel-icons/menu/msgmgr.png',action:()=>historyWindow(friend)},
        {label:'AI 定时消息…',icon:'assets/qq2009/mainpanel-icons/MainMenuFrame/MiniService.png',action:()=>scheduleSettings(friend)},
        {separator:true},
        {label:'移动联系人至…',icon:'assets/qq2009/mainpanel-icons/menu/moveuser.png',action:()=>moveFriend(friend)},
        {label:'移至黑名单',icon:'assets/qq2009/mainpanel-icons/menu/deluser.png',action:()=>moveToBlacklist(friend)},
        {label:'删除好友',icon:'assets/qq2009/mainpanel-icons/menu/deluser.png',action:()=>removeFriend(friend)},
        {label:'举报此用户',icon:'assets/qq2009/mainpanel-icons/MainMenuFrame/Safe.png',action:()=>reportLocally(friend)}
      ]);
    }
    function render() {
      list.replaceChildren();
      if(currentTab==='groups'){
        const roomTools=E('div','qq09-room-tools'),create=E('button','qq09-room-create','创建讨论组');create.onclick=createLocalRoom;roomTools.append(create);list.append(roomTools);
        (model.rooms||[]).forEach(room=>{const row=E('button','qq09-room-row'),icon=refImage('default-mainpanel','MainPanel_GroupMainTabButton_texture.png','qq09-room-icon');row.append(icon,E('span','qq09-room-name',room.name),E('small','',`[${room.members.length}]`));row.ondblclick=()=>openRoom(room);row.onclick=()=>{selectedFriend=room.id;};row.oncontextmenu=event=>{event.preventDefault();XP.showContextMenu?.(event.clientX,event.clientY,[{label:'打开讨论组',action:()=>openRoom(room)},{label:'编辑成员',action:()=>editRoom(room)},{label:'删除讨论组',action:()=>deleteRoom(room)}]);};list.append(row);});
        if(!(model.rooms||[]).length)list.append(E('p','qq09-empty','还没有本地讨论组。'));return;
      }
      if (currentTab==='messages' || currentTab==='recent') {
        const chats=allFriends().filter(friend => (model.threads[friend.id]||[]).length);
        const rows=chats.length?chats:allFriends();
        rows.forEach(friend=>list.append(friendRow(friend,true)));
        if (!chats.length) list.append(E('p','qq09-empty','还没有消息，双击好友开始聊天。'));
        return;
      }
      const query=search.value.trim().toLocaleLowerCase();
      model.groups.forEach(group=>{
        const friends=group.friends.filter(friend=>!query||`${friend.name} ${friend.qq} ${friend.status}`.toLocaleLowerCase().includes(query));
        if(query&&!friends.length)return;
        const heading=E('button','qq09-group');
        const arrow=E('img','qq09-triangle');arrow.src=qqAsset('default-mainpanel',group.expanded?'MainPanel_FolderNode_expandTexture.png':'MainPanel_FolderNode_collapseTexture.png');
        heading.append(arrow,E('span','',group.name),E('small','',`[${friends.filter(f=>f.online).length}/${friends.length}]`));
        heading.onclick=()=>{group.expanded=!group.expanded;save();render();};list.append(heading);
        if(group.expanded)friends.forEach(friend=>list.append(friendRow(friend)));
      });
      if(query&&!list.children.length)list.append(E('p','qq09-empty','没有找到联系人。'));
    }
    function createLocalRoom(){
      const box=E('div','qq09-add-form'),name=E('input','qq09-input');name.placeholder='讨论组名称';name.setAttribute('aria-label','讨论组名称');const members=E('div','qq09-room-members');allFriends().forEach(friend=>{const label=E('label','qq09-room-member'),check=E('input','');check.type='checkbox';check.value=friend.id;check.checked=true;label.append(check,E('span','',friend.name));members.append(label);});box.append(E('p','', '创建仅保存在本机的讨论组'),name,members);const saveRoom=E('button','qq09-send','创建');box.append(saveRoom);const win=XP.openWindow({id:'qq2009-room-new',title:'创建讨论组',icon:QQ_ICON,width:370,height:330,minWidth:300,minHeight:250,content:box});saveRoom.onclick=()=>{const value=name.value.trim();if(!value){name.focus();return;}const room={id:`room-${Date.now()}`,name:value,members:[...members.querySelectorAll('input:checked')].map(input=>input.value),thread:[]};model.rooms.push(room);save();win.close();render();openRoom(room);};}
    function editRoom(room){const box=E('div','qq09-add-form'),members=E('div','qq09-room-members');allFriends().forEach(friend=>{const label=E('label','qq09-room-member'),check=E('input','');check.type='checkbox';check.value=friend.id;check.checked=room.members.includes(friend.id);label.append(check,E('span','',friend.name));members.append(label);});box.append(E('p','',`编辑“${room.name}”成员`),members);const saveRoom=E('button','qq09-send','保存');box.append(saveRoom);const win=XP.openWindow({id:`qq2009-room-edit-${room.id}`,title:'讨论组成员',icon:QQ_ICON,width:340,height:300,content:box});saveRoom.onclick=()=>{room.members=[...members.querySelectorAll('input:checked')].map(input=>input.value);save();win.close();render();};}
    function deleteRoom(room){model.rooms=model.rooms.filter(item=>item.id!==room.id);save();render();XP.getWindow?.(`qq09-room-${room.id}`)?.close();}
    function openRoom(room){
      const id=`qq09-room-${room.id}`,prior=XP.getWindow?.(id);if(prior){prior.focus();return prior;}
      const box=E('div','qq09-chat'),profile=E('header','qq09-chat-head');profile.append(E('span','qq09-chat-avatar','群'),E('strong','qq09-chat-title',room.name),E('span','qq09-chat-status',`本地 ${room.members.length} 人`));
      const topbar=E('nav','qq09-chat-topbar');[['创建讨论组','assets/qq2009/mainpanel-icons/Menu/Family.png'],['编辑成员','assets/qq2009/mainpanel-icons/menu/name.png'],['关闭','assets/qq2009/chatframe/Group/Icons/TopToolbar/aio_toobar_exit.png']].forEach(([label,icon])=>{const button=E('button','');button.title=label;button.append(refImage(icon.startsWith('assets/')?'': 'chatframe',icon));button.onclick=()=>label==='编辑成员'?editRoom(room):label==='创建讨论组'?createLocalRoom():win.close();topbar.append(button);});
      const messages=E('div','qq09-messages'),input=E('textarea','qq09-chat-edit');input.placeholder='发送群消息…';input.setAttribute('aria-label','输入消息');const bottom=E('footer','qq09-chat-bottom'),send=E('button','qq09-chat-send','发送(S) ▾');bottom.append(E('input','','本地讨论组记录'),send);box.append(profile,topbar,messages,input,bottom);
      const paint=()=>{messages.replaceChildren();for(const item of room.thread){const row=E('article','qq09-message'),author=model.profile.name;row.append(E('small','',`${item.name||author} ${item.time}`),E('div','',''+item.text));messages.append(row);}messages.scrollTop=messages.scrollHeight;};
      const win=XP.openWindow({id,title:`${room.name} - QQ2009`,icon:QQ_ICON,width:530,height:510,minWidth:360,minHeight:380,content:box});send.onclick=()=>{const text=input.value.trim();if(!text)return;room.thread.push({name:model.profile.name,text,time:timeNow()});input.value='';save();paint();};input.addEventListener('keydown',event=>{if(event.key==='Enter'&&!event.shiftKey){event.preventDefault();send.click();}});paint();return win;
    }
    function localPortal(kind){
      if(kind==='space')return openSpace(model.profile);
      if(kind==='history'){const friend=allFriends().find(item=>(model.threads[item.id]||[]).length)||allFriends()[0];return historyWindow(friend);}
      const titles={news:'腾讯网 · 本地资讯',market:'拍拍 · 本地市集',wallet:'财付通 · 本地账本'};
      const box=E('div','qq09-local-portal'),head=E('header','qq09-portal-head'),body=E('div','qq09-portal-body');
      if(kind==='news'){head.append(E('h2','','本地资讯'));[['电脑软件','离线收藏的网页和本机文件都保存在“我的文档”。'],['校园生活','今天适合给朋友发送一条问候。'],['本地动态','发布个人动态可在QQ空间本机查看。']].forEach(([title,text])=>{const item=E('article','qq09-portal-item');item.append(E('h3','',title),E('p','',text));body.append(item);});}
      else if(kind==='market'){head.append(E('h2','','本地市集'));[['鲜花礼物','为联系人保存一条本地赠礼记录。'],['趣味头像','在个人资料中从原版头像库选择头像。'],['经典表情','从聊天工具栏选择QQ2009原版表情。']].forEach(([title,text])=>{const item=E('article','qq09-portal-item');item.append(E('h3','',title),E('p','',text));const button=E('button','qq09-send','浏览');button.onclick=()=>title==='鲜花礼物'?sendLocalGift(allFriends()[0]):title==='趣味头像'?showProfile():openChat(allFriends()[0]);item.append(button);body.append(item);});}
      else{head.append(E('h2','','本地账本'));const balance=Number(model.walletBalance)||0;body.append(E('p','',`可用余额：¥ ${balance.toFixed(2)}`),E('p','qq09-local-note','本地离线版本不连接银行、支付平台，也不会真实付款。'));const add=E('button','qq09-send','增加演示余额');add.onclick=()=>{model.walletBalance=(Number(model.walletBalance)||0)+10;save();body.querySelector('p').textContent=`可用余额：¥ ${model.walletBalance.toFixed(2)}`;};body.append(add);}
      box.append(head,body);return XP.openWindow({id:`qq2009-portal-${kind}`,title:titles[kind]||'QQ2009',icon:QQ_ICON,width:440,height:380,minWidth:320,minHeight:280,content:box});
    }
    function friendRow(friend,recent=false) {
      const row=E('button','qq09-friend'+(friend.online?'':' offline')+(selectedFriend===friend.id?' selected':''));
      const picture=E('span','qq09-friend-picture');picture.append(avatarImage(friend.avatar,'qq09-friend-avatar'));const presence=E('img','qq09-presence');presence.src=qqAsset('status',friend.online?'imonline.png':'imoffline.png');presence.alt='';picture.append(presence);row.append(picture);
      const copy=E('span','qq09-friend-copy');copy.append(E('strong','',friend.name),E('small','',recent?((model.threads[friend.id]||[]).at(-1)?.text||friend.status):friend.status));
      row.append(copy);row.ondblclick=()=>openChat(friend);row.onclick=()=>{selectedFriend=friend.id;row.parentElement.querySelectorAll('.qq09-friend').forEach(item=>item.classList.toggle('selected',item===row));};row.oncontextmenu=event=>context(friend,event);return row;
    }
    function showProfile(friend=model.profile) {
      const self=friend===model.profile||!friend.id;
      const box=E('div','qq09-profile');
      const left=E('aside','qq09-profile-nav');['个人资料','基本资料','更多资料','系统设置'].forEach(label=>left.append(E('button','',label)));
      const body=E('div','qq09-profile-body'),avatarTile=E('button','qq09-profile-avatar');avatarTile.title='更换头像';avatarTile.append(avatarImage(friend.avatar||'penguin'));
      const title=E('h2','',friend.name),number=E('p','',`账号：${friend.qq||'本地账号'}`);body.append(avatarTile,title,number);
      const fields=[['昵称',friend.name||''],['个性签名',friend.signature||friend.status||''],['性别',friend.gender||'男'],['年龄',friend.age||'24'],['生日',friend.birthday||'11月13日'],['国家/地区',friend.country||'中国'],['省份',friend.province||'北京'],['城市',friend.city||'']];
      const inputs=[];
      fields.forEach(([label,value],index)=>{const row=E('label','qq09-profile-field');row.append(E('span','',label+'：'));const input=E('input','qq09-input');input.value=value;input.readOnly=!self;row.append(input);body.append(row);inputs.push(input);});
      body.append(E('p','qq09-local-badge',self?'本地个人资料只保存在此设备。':'本地模拟联系人资料。'));
      const actions=E('div','qq09-profile-actions'),edit=E('button','qq09-send',self?'保存资料':'发送消息');actions.append(edit);body.append(actions);box.append(left,body);
      const win=XP.openWindow({id:`qq09-profile-${friend.id||'self'}`,title:'我的资料',icon:'user',width:520,height:560,minWidth:340,minHeight:400,content:box});
      if(self){edit.onclick=()=>{model.profile.name=inputs[0].value.trim().slice(0,30)||'晓宇';model.profile.signature=inputs[1].value.trim().slice(0,80);model.profile.gender=inputs[2].value;model.profile.age=inputs[3].value;model.profile.birthday=inputs[4].value;model.profile.country=inputs[5].value;model.profile.province=inputs[6].value;model.profile.city=inputs[7].value;save();renderProfile();render();win.close();};avatarTile.onclick=()=>avatarPicker(choice=>{model.profile.avatar=choice;save();renderProfile();avatarTile.replaceChildren(avatarImage(choice));});}
      else edit.onclick=()=>{win.close();openChat(friend);};
      return win;
    }
    function editRemark(friend){const value=prompt('请输入备注姓名',friend.remark||friend.name);if(value===null)return;friend.remark=value.trim().slice(0,40)||friend.name;save();render();}
    function friendSettings(friend){const box=E('div','qq09-settings');const allow=E('input','',null);allow.type='checkbox';allow.checked=friend.allowChat!==false;const label=E('label','');label.append(allow,E('span','', '允许此联系人与我聊天'));box.append(E('h2','','联系人权限'),label);const ok=E('button','qq09-send','确定');const win=XP.openWindow({id:'qq2009-friend-settings',title:'设置权限',icon:'settings',width:350,height:200,minWidth:300,minHeight:180,content:box});ok.onclick=()=>{friend.allowChat=allow.checked;save();win.close();};box.append(ok);}
    function moveToBlacklist(friend){const source=model.groups.find(group=>group.id===friend.groupId),target=model.groups.find(group=>group.id==='blacklist');if(!source||!target)return;source.friends=source.friends.filter(item=>item.id!==friend.id);target.friends.push(friend);target.expanded=true;save();render();}
    function avatarPicker(onChoose){const box=E('div','qq09-avatar-picker'),upload=E('button','qq09-avatar-upload','自定义头像'),file=E('input','');file.type='file';file.accept='image/png,image/jpeg,image/gif,image/webp';file.hidden=true;upload.onclick=()=>file.click();file.onchange=()=>{const blob=file.files?.[0];if(!blob)return;if(blob.size>1024*1024){toast('头像','头像文件不能超过1 MiB。');return;}const reader=new FileReader();reader.onload=()=>{if(typeof reader.result==='string'){onChoose(reader.result);win.close();}};reader.readAsDataURL(blob);};box.append(upload,file);avatarKinds.forEach(kind=>{const b=E('button','qq09-avatar-choice');b.title=kind;b.setAttribute('aria-label',kind);b.append(avatarImage(kind));b.onclick=()=>{onChoose(kind);win.close();};box.append(b);});const win=XP.openWindow({id:'qq2009-avatar-picker',title:'更换头像',icon:QQ_ICON,width:390,height:320,minWidth:300,minHeight:250,content:box});}
    function findContacts(){
      const box=E('div','qq09-find'),tabsRow=E('nav','qq09-find-tabs');['查找联系人','查找群','查找企业'].forEach((label,index)=>tabsRow.append(E('button',index===0?'active':'',label)));
      const intro=E('p','','查找方式');const exact=E('label','qq09-radio');exact.innerHTML='<input type="radio" name="findmode" checked> 精确查找';const fuzzy=E('label','qq09-radio');fuzzy.innerHTML='<input type="radio" name="findmode"> 按条件查找';
      const field=E('input','qq09-input');field.placeholder='请输入对方昵称或 QQ 号';field.setAttribute('aria-label','查找昵称或QQ号');const results=E('div','qq09-find-results'),status=E('p','qq09-find-status','当前在线人数：66,471,412');
      const actions=E('footer','qq09-find-actions'),searchBtn=E('button','qq09-send','查找'),cancel=E('button','qq09-send','取消');actions.append(searchBtn,cancel);box.append(tabsRow,intro,exact,fuzzy,E('label','', '昵称：'),field,results,status,actions);
      const win=XP.openWindow({id:'qq2009-find',title:'查找联系人/群/企业',icon:'search',width:560,height:430,minWidth:360,minHeight:320,content:box});
      const lookup=()=>{const query=field.value.trim().toLowerCase();results.replaceChildren();const matches=allFriends().filter(friend=>!query||`${friend.name} ${friend.qq}`.toLowerCase().includes(query));matches.forEach(friend=>{const row=E('div','qq09-find-result');row.append(avatarImage(friend.avatar,'qq09-friend-avatar'),E('span','',`${friend.name}（${friend.qq}） · 河北 石家庄`));const add=E('button','qq09-send','添加好友');add.onclick=()=>addFriend(friend);row.append(add);results.append(row);});if(!matches.length)results.append(E('p','qq09-empty','没有找到联系人。'));};
      searchBtn.onclick=lookup;field.addEventListener('keydown',event=>{if(event.key==='Enter')lookup();});cancel.onclick=()=>win.close();setTimeout(()=>field.focus(),40);return win;
    }
    function openSpace(friend){
      const box=E('div','qq09-space'),head=E('div','qq09-space-head');head.append(avatarImage(friend.avatar||'sunflower','qq09-profile-avatar'),E('div','',`${friend.name} 的空间`));
      const composer=E('div','qq09-space-compose'),field=E('textarea','qq09-input');field.placeholder='说点什么…（仅保存在本机）';const publish=E('button','qq09-send','发表');composer.append(field,publish);
      const feed=E('div','qq09-space-feed');const posts=Array.isArray(friend.feed)?friend.feed:[];friend.feed=posts;
      const draw=()=>{feed.replaceChildren();if(!posts.length)feed.append(E('p','qq09-empty','还没有本地动态。'));posts.slice().reverse().forEach(post=>{const card=E('article','qq09-space-post');card.append(E('small','',post.time),E('p','',post.text));feed.append(card);});};
      publish.onclick=()=>{const text=field.value.trim();if(!text)return;posts.push({text,time:timeNow()});field.value='';save();draw();};box.append(head,composer,feed);
      return XP.openWindow({id:`qq09-space-${friend.id}`,title:`${friend.name} - QQ空间`,icon:'pictures',width:490,height:470,minWidth:330,minHeight:300,content:box});
    }
    function historyWindow(friend){
      if(!friend?.id)return;
      const prior=XP.getWindow?.(`qq2009-history-${friend.id}`);if(prior){prior.focus();return prior;}
      const thread=()=>model.threads[friend.id]||[];
      const box=E('div','qq09-history'),toolbar=E('nav','qq09-history-toolbar');
      const refresh=E('button','qq09-send','刷新'),clear=E('button','qq09-send','清空记录'),exportButton=E('button','qq09-send','导出文本');
      toolbar.append(refresh,clear,exportButton);
      const filter=E('input','qq09-input');filter.placeholder='搜索本地消息记录';filter.setAttribute('aria-label','搜索消息记录');
      const list=E('div','qq09-history-list');box.append(toolbar,filter,list);
      const win=XP.openWindow({id:`qq2009-history-${friend.id}`,title:`${friend.name} - 消息记录`,icon:qqAsset('mainpanel-icons','menu/msgmgr.png'),width:540,height:430,minWidth:330,minHeight:300,content:box,onClose(){window.removeEventListener('qq09-thread-updated',updated);}});
      const paint=()=>{
        list.replaceChildren();const query=filter.value.trim().toLowerCase();
        const items=thread().filter(item=>!query||`${item.text||''} ${item.attachment?.name||''}`.toLowerCase().includes(query));
        for(const item of items){
          const row=E('article','qq09-history-item');
          const author=item.from==='me'?model.profile.name:item.from==='system'?'系统消息':friend.name;
          row.append(E('small','',`${author}  ${item.time}`));const body=E('div','qq09-message-content');appendRichMessage(body,item.text||'');
          if(item.attachment){if(item.attachment.mime?.startsWith('image/')&&/^data:image\//i.test(item.attachment.dataUrl||'')){const image=E('img','qq09-message-image');image.src=item.attachment.dataUrl;image.alt=item.attachment.name;body.append(image);}else body.append(E('span','qq09-local-note',`[附件] ${item.attachment.name}`));}
          row.append(body);list.append(row);
        }
        if(!items.length)list.append(E('p','qq09-empty','没有符合条件的本地消息记录。'));
      };
      function updated(event){if(event.detail?.friendId===friend.id)paint();}
      window.addEventListener('qq09-thread-updated',updated);
      refresh.onclick=paint;filter.oninput=paint;
      clear.onclick=()=>{
        const warning=E('div','qq09-add-form');warning.append(E('p','',`清空与 ${friend.name} 的全部本地聊天记录？此操作不能撤销。`));
        const yes=E('button','qq09-send','清空'),no=E('button','qq09-send','取消');warning.append(yes,no);
        const confirmation=XP.openWindow({id:`qq09-clear-history-${friend.id}`,title:'清空消息记录',icon:QQ_ICON,width:340,height:190,minWidth:290,minHeight:170,modal:true,content:warning});
        yes.onclick=()=>{model.threads[friend.id]=[];save();window.dispatchEvent(new CustomEvent('qq09-thread-updated',{detail:{friendId:friend.id}}));confirmation.close();paint();};no.onclick=()=>confirmation.close();
      };
      exportButton.onclick=()=>{
        const text=thread().map(item=>`${item.time} ${item.from==='me'?model.profile.name:item.from==='system'?'系统消息':friend.name}: ${item.text||''}${item.attachment?' [附件] '+item.attachment.name:''}`).join('\n');
        try{
          if(!XP.fs?.create)throw new Error('本地文件系统暂不可用');
          const safeName=String(friend.name).replace(/[\\/:*?"<>|\x00-\x1f]/g,'_').slice(0,80)||'好友';
          const node=XP.fs.create('documents',`${safeName}-聊天记录-${Date.now()}.txt`,text,'text/plain');
          toast('消息记录',`聊天记录已保存到“我的文档”：${node.name}`);
        }catch(error){toast('消息记录',error.message||'保存失败');}
      };
      paint();return win;
    }
    function openLocalTools(){
      const box=E('div','qq09-local-tools');
      [['QQ空间','本地动态'],['查找联系人','在本地联系人中搜索'],['消息记录','浏览/导出聊天记录'],['设置','修改个人资料与状态'],['AI定时消息','配置本地主动消息']].forEach(([label,detail])=>{const item=E('button','qq09-local-tool');item.append(E('strong','',label),E('small','',detail));item.onclick=()=>label==='QQ空间'?openSpace(model.profile):label==='查找联系人'?findContacts():label==='消息记录'?historyWindow(allFriends()[0]):label==='设置'?settings():scheduleSettings(allFriends()[0]);box.append(item);});
      return XP.openWindow({id:'qq2009-local-tools',title:'本地工具与服务',icon:QQ_ICON,width:410,height:360,minWidth:320,minHeight:280,content:box});
    }
    function chat(friend) {
      const id=`qq09-chat-${friend.id}`,prior=XP.getWindow?.(id);if(prior){prior.focus();return prior;}
      const accountId=model.accountId;let closed=false,composing=false,compositionEndedAt=0,bubbleMode=false,replyTimers=new Set(),localTimers=new Set(),fontPrefs={font:'SimSun,宋体,serif',size:13,color:'#202020',bold:false,italic:false,underline:false};
      const box=E('div','qq09-classic-chat');box.dataset.friendId=friend.id;
      const topbar=E('nav','qq09-classic-topbar');topbar.setAttribute('aria-label','聊天功能');
      const workspace=E('div','qq09-classic-workspace'),left=E('section','qq09-classic-left');
      const signature=E('header','qq09-classic-signature');
      signature.append(avatarImage(friend.avatar,'qq09-chat-avatar'),E('span','',`${friend.name}：${friend.status||friend.signature||'本地轻量AI好友'}`));
      const messages=E('div','qq09-messages');messages.setAttribute('role','log');messages.setAttribute('aria-live','polite');messages.setAttribute('aria-label','聊天记录');
      const toolbar=E('nav','qq09-chat-toolbar');toolbar.setAttribute('aria-label','消息编辑工具');
      const input=E('textarea','qq09-chat-edit');input.placeholder='';input.setAttribute('aria-label','输入消息');input.spellcheck=false;
      const shows=E('aside','qq09-classic-shows');shows.setAttribute('aria-label','QQ形象');
      const peerCard=showCard('对方形象',friend.classicShow||'assets/qq2009/chat-reference/peer-show.png',false);
      const selfCard=showCard('我的形象',model.profile.classicShow||'assets/qq2009/chat-reference/self-show.png',true);
      shows.append(peerCard,selfCard);left.append(signature,messages,toolbar,input);workspace.append(left,shows);
      const bottom=E('footer','qq09-classic-bottom'),bottomControls=E('div','qq09-classic-bottom-controls'),history=E('button','qq09-history-button','聊天记录(H)'),modeButton=E('button','qq09-mode-button','消息模式(T)'),spacer=E('span','qq09-classic-bottom-spacer'),close=E('button','qq09-classic-close','关闭(C)'),send=E('button','qq09-classic-send','发送(S)'),options=E('button','qq09-send-options','↓');
      options.title='发送选项';options.setAttribute('aria-label','发送选项');options.setAttribute('aria-expanded','false');options.type='button';
      [history,modeButton,close,send].forEach(button=>button.type='button');bottomControls.append(history,modeButton,spacer,close,send,options);bottom.append(bottomControls);left.append(bottom);box.append(topbar,workspace);
      const active=()=>!closed&&model.accountId===accountId;
      const log=()=>model.threads[friend.id]||[];
      function persist(){save();window.dispatchEvent(new CustomEvent('qq09-thread-updated',{detail:{friendId:friend.id}}));}
      function delay(callback,ms=0){const timer=setTimeout(()=>{localTimers.delete(timer);if(active())callback();},ms);localTimers.add(timer);return timer;}
      function nameFor(item){return item.from==='me'?model.profile.name:item.from==='system'?'系统消息':item.name||friend.name;}
      function paint(){
        if(!active())return;messages.replaceChildren();
        for(const item of log()){
          const row=E('article',`qq09-message ${item.from==='me'?'mine':item.from==='system'?'system':'theirs'}`);
          row.append(E('small','',`${nameFor(item)}  ${item.time||''}`));const content=E('div','qq09-message-content');appendRichMessage(content,item.text||'');
          if(item.style){content.style.fontFamily=item.style.font||'SimSun,宋体,serif';content.style.fontSize=`${Math.min(24,Math.max(10,Number(item.style.size)||13))}px`;content.style.color=/^#[0-9a-f]{6}$/i.test(item.style.color||'')?item.style.color:'#202020';content.style.fontWeight=item.style.bold?'bold':'normal';content.style.fontStyle=item.style.italic?'italic':'normal';content.style.textDecoration=item.style.underline?'underline':'none';}
          if(item.attachment){const data=item.attachment.dataUrl||'';if(item.attachment.mime?.startsWith('image/')&&/^data:image\/(png|jpeg|gif|webp|bmp);base64,/i.test(data)){const image=E('img','qq09-message-image');image.src=data;image.alt=item.attachment.name;image.onclick=()=>previewImage(data,item.attachment.name);content.append(image);}else{const link=E('a','qq09-message-attachment',`${item.attachment.name} (${formatBytes(item.attachment.size)})`);link.href=/^data:(?!text\/html)[^,]*;base64,/i.test(data)?data:'data:text/plain;charset=utf-8,'+encodeURIComponent(data);link.download=item.attachment.name;content.append(link);}}
          row.append(content);messages.append(row);
        }
        messages.scrollTop=messages.scrollHeight;
      }
      function showCard(label,src,self){
        const card=E('section','qq09-show-card'),heading=E('button','qq09-show-heading'),picture=E('img','qq09-show-image');heading.type='button';heading.append(E('span','',`▴ ${label}`),E('span','qq09-show-expand','»'));heading.setAttribute('aria-expanded','true');picture.src=src;picture.alt=label;
        picture.onerror=()=>{if(!picture.dataset.fallback){picture.dataset.fallback='1';picture.src=avatarUrl(self?model.profile.avatar:friend.avatar);}};
        heading.onclick=()=>{const collapsed=card.classList.toggle('collapsed');heading.setAttribute('aria-expanded',String(!collapsed));heading.firstElementChild.textContent=`${collapsed?'▾':'▴'} ${label}`;};
        picture.onclick=()=>self?selectSelfShow():previewImage(picture.src,`${friend.name} - 对方形象`);card.append(heading,picture);return card;
      }
      function previewImage(src,title){const body=E('div','qq09-classic-image-preview'),image=E('img','');image.src=src;image.alt=title;body.append(image);return XP.openWindow({id:`qq09-image-preview-${Date.now()}`,title,icon:QQ_ICON,width:350,height:430,minWidth:250,minHeight:300,content:body});}
      function selectSelfShow(){
        const body=E('div','qq09-avatar-picker'),pick=E('input','');pick.type='file';pick.accept='image/png,image/jpeg,image/gif,image/webp';pick.hidden=true;
        const upload=E('button','qq09-avatar-upload','自定义我的形象');upload.onclick=()=>pick.click();body.append(upload,pick);
        const choices=[['参考形象','assets/qq2009/chat-reference/self-show.png'],['我的头像',avatarUrl(model.profile.avatar)]];
        choices.forEach(([name,src])=>{const button=E('button','qq09-avatar-choice');button.title=name;const image=E('img','');image.src=src;image.alt=name;button.append(image);button.onclick=()=>{model.profile.classicShow=src;selfCard.querySelector('.qq09-show-image').src=src;save();picker.close();};body.append(button);});
        const picker=XP.openWindow({id:`qq09-self-show-${friend.id}`,title:'我的形象',icon:QQ_ICON,width:340,height:300,minWidth:280,minHeight:230,content:body});
        pick.onchange=()=>{const file=pick.files?.[0];if(!file)return;if(file.size>1024*1024){toast('我的形象','图片不能超过1 MiB。');return;}const reader=new FileReader();reader.onload=()=>{if(!active()||typeof reader.result!=='string')return;model.profile.classicShow=reader.result;selfCard.querySelector('.qq09-show-image').src=reader.result;save();picker.close();};reader.readAsDataURL(file);};
      }
      function toggleShows(){const hidden=box.classList.toggle('shows-hidden');topbar.querySelector('[data-chat-action="3D秀"]').setAttribute('aria-pressed',String(!hidden));}
      function makeToolbarButton(label,src,action,cls='qq09-classic-toolbar-button'){const button=E('button',cls);button.type='button';button.title=label;button.setAttribute('aria-label',label);if(src){const image=E('img','');image.src=src;image.alt='';button.append(image);}button.append(E('span','',label));button.onclick=action;return button;}
      [
        ['短信',qqAsset('mainpanel-icons','MainMenuFrame/mainmenu_mobilebtn20_mobile.png'),()=>localContactAction(friend,'sms')],
        ['视频',qqAsset('chatframe','Group/Icons/TopToolbar/b2m0_0.png'),()=>localContactAction(friend,'video')],
        ['语音',qqAsset('chatframe','Group/Icons/TopToolbar/b1m0_0.png'),()=>localContactAction(friend,'voice')],
        ['传文件',qqAsset('chatframe','MidToolbar/aio_quickbar_register.png'),()=>chooseLocalAttachment(false)],
        ['3D秀',qqAsset('chatframe','MidToolbar/aio_quickbar_richface.png'),toggleShows],
        ['邀请',qqAsset('chatframe','Buddy/Icons/TopToolbar/aio_toobar_addhuman.png'),()=>createLocalRoom()]
      ].forEach(([label,src,action])=>{const button=makeToolbarButton(label,src,action);button.dataset.chatAction=label;if(label==='3D秀')button.setAttribute('aria-pressed','true');topbar.append(button);});
      function dismissPopups(){box.querySelectorAll('.qq09-face-popup,.qq09-send-menu').forEach(node=>node.remove());options.setAttribute('aria-expanded','false');}
      function insertText(text){const start=input.selectionStart||0,end=input.selectionEnd||0;input.value=input.value.slice(0,start)+text+input.value.slice(end);input.focus();input.setSelectionRange(start+text.length,start+text.length);}
      function insertFace(magic=false){
        dismissPopups();const palette=E('div','qq09-face-popup');palette.setAttribute('aria-label',magic?'魔法表情选择':'表情选择');const caption=E('div','qq09-face-caption');caption.append(E('span','',magic?'本地魔法表情':'选择表情'));const done=E('button','','×');done.type='button';done.title='关闭表情';done.onclick=()=>palette.remove();caption.append(done);palette.append(caption);
        for(let i=magic?96:0;i<(magic?135:135);i++){const button=E('button','qq09-face-choice');button.type='button';button.title=`表情 ${i}`;button.setAttribute('aria-label',`表情 ${i}`);const image=E('img','');image.src=qqAsset('faces',`${i}.gif`);image.alt='';image.onerror=()=>{if(!image.dataset.fallback){image.dataset.fallback='1';image.src=qqAsset('faces',`${i}fix.bmp`);}else button.remove();};button.append(image);button.onclick=()=>{insertText(`[表情${i}]`);palette.remove();};palette.append(button);}left.append(palette);
      }
      function applyFont(){Object.assign(input.style,{fontFamily:fontPrefs.font,fontSize:`${fontPrefs.size}px`,color:fontPrefs.color,fontWeight:fontPrefs.bold?'bold':'normal',fontStyle:fontPrefs.italic?'italic':'normal',textDecoration:fontPrefs.underline?'underline':'none'});}
      function chatSettings(){
        const body=E('div','qq09-settings'),font=E('select','qq09-input'),size=E('select','qq09-input'),color=E('input','qq09-color');
        [['宋体','SimSun,宋体,serif'],['微软雅黑','Microsoft YaHei,sans-serif'],['Arial','Arial,sans-serif']].forEach(([label,value])=>{const option=E('option','',label);option.value=value;option.selected=value===fontPrefs.font;font.append(option);});
        [10,11,12,13,14,16,18,20,24].forEach(value=>{const option=E('option','',`${value} 像素`);option.value=String(value);option.selected=value===fontPrefs.size;size.append(option);});color.type='color';color.value=fontPrefs.color;
        [['字体',font],['字号',size],['颜色',color]].forEach(([label,control])=>{const row=E('label','qq09-setting-row');row.append(E('span','',label),control);body.append(row);});
        const flags={};[['bold','粗体'],['italic','斜体'],['underline','下划线']].forEach(([key,label])=>{const row=E('label','qq09-setting-row'),check=E('input','');check.type='checkbox';check.checked=fontPrefs[key];flags[key]=check;row.append(check,E('span','',label));body.append(row);});
        const apply=E('button','qq09-send','应用'),cancel=E('button','qq09-send','取消');body.append(apply,cancel);const settingsWin=XP.openWindow({id:`qq2009-chat-settings-${friend.id}`,title:'设置字体颜色和格式',icon:QQ_ICON,width:340,height:330,minWidth:290,minHeight:280,content:body});
        apply.onclick=()=>{fontPrefs={font:font.value,size:Number(size.value),color:color.value,bold:flags.bold.checked,italic:flags.italic.checked,underline:flags.underline.checked};applyFont();settingsWin.close();input.focus();};cancel.onclick=()=>settingsWin.close();
      }
      function addAttachment(attachment){if(!active())return;const thread=log();thread.push({from:'me',text:'',time:timeNow(),attachment});model.threads[friend.id]=thread;persist();paint();}
      function chooseLocalAttachment(imagesOnly){
        const body=E('div','qq09-local-picker'),search=E('input','qq09-input');search.placeholder='筛选本地文件';search.setAttribute('aria-label','筛选本地文件');const list=E('div','qq09-local-picker-list'),upload=E('button','qq09-send',imagesOnly?'从设备选择图片':'从设备选择文件'),picker=E('input','');picker.type='file';picker.accept=imagesOnly?'image/png,image/jpeg,image/gif,image/webp':'*/*';picker.hidden=true;const cancel=E('button','qq09-send','取消');body.append(search,list,upload,picker,cancel);
        const pickerWin=XP.openWindow({id:`qq2009-attachment-${Date.now()}`,title:imagesOnly?'选择图片':'选择本地文件',icon:QQ_ICON,width:430,height:390,minWidth:310,minHeight:290,content:body});
        const files=(XP.fs?.all?.()||[]).filter(item=>item.type==='file'&&!item.deleted&&(!imagesOnly||item.mime?.startsWith('image/')));
        function attachmentFromText(name,mime,content){const text=String(content);const dataUrl=/^data:[^,]+;base64,/i.test(text)?text:'data:text/plain;charset=utf-8,'+encodeURIComponent(text);return {name,mime:mime||'application/octet-stream',dataUrl,size:new Blob([text]).size};}
        const draw=()=>{list.replaceChildren();const query=search.value.trim().toLowerCase();files.filter(item=>item.name.toLowerCase().includes(query)).slice(0,150).forEach(item=>{const button=E('button','qq09-local-file');button.type='button';button.append(E('span','',XP.fs?.path?.(item.id)||item.name));button.onclick=()=>{try{const attachment=attachmentFromText(item.name,item.mime,XP.fs.read(item.id));if(attachment.size>2*1024*1024)throw new Error('附件不能超过2 MiB。');if(imagesOnly&&!/^data:image\//i.test(attachment.dataUrl))throw new Error('这份图片缺少可读取的本地图像数据。');addAttachment(attachment);pickerWin.close();}catch(error){toast('本地附件',error.message||'附件无法读取。');}};list.append(button);});if(!list.children.length)list.append(E('p','qq09-empty','没有匹配的虚拟磁盘文件，可从设备选择。'));};
        upload.onclick=()=>picker.click();picker.onchange=()=>{const file=picker.files?.[0];if(!file)return;if(file.size>2*1024*1024){toast('本地附件','附件不能超过2 MiB。');return;}const reader=new FileReader();reader.onload=()=>{if(!active()||typeof reader.result!=='string')return;addAttachment({name:file.name,mime:file.type||'application/octet-stream',size:file.size,dataUrl:reader.result});pickerWin.close();};reader.onerror=()=>toast('本地附件','设备文件无法读取。');reader.readAsDataURL(file);};search.oninput=draw;cancel.onclick=()=>pickerWin.close();draw();return pickerWin;
      }
      function captureLocalHistory(){
        const canvas=document.createElement('canvas');canvas.width=620;canvas.height=Math.min(1600,100+Math.max(1,log().slice(-12).length)*88);const context=canvas.getContext('2d');if(!context){toast('截图','本地绘图组件不可用。');return;}
        context.fillStyle='#fff';context.fillRect(0,0,canvas.width,canvas.height);context.fillStyle='#235a79';context.font='bold 18px sans-serif';context.fillText(`与 ${friend.name} 聊天中`,16,30);context.font='13px sans-serif';let y=58;
        for(const item of log().slice(-12)){context.fillStyle='#68859a';context.fillText(`${nameFor(item)} ${item.time||''}`,16,y);context.fillStyle='#202020';const text=String(item.text||item.attachment?.name||'[附件]');for(let i=0;i<Math.min(text.length,120);i+=40){y+=18;context.fillText(text.slice(i,i+40),16,y);}y+=24;}
        const dataUrl=canvas.toDataURL('image/png');addAttachment({name:`聊天截图-${Date.now()}.png`,mime:'image/png',size:Math.ceil(dataUrl.length*3/4),dataUrl});
      }
      function shakeChat(){box.classList.remove('qq09-shake');void box.offsetWidth;box.classList.add('qq09-shake');delay(()=>box.classList.remove('qq09-shake'),500);const thread=log();thread.push({from:'system',text:`${model.profile.name} 向 ${friend.name} 发送了一个本地窗口抖动。`,time:timeNow()});model.threads[friend.id]=thread;persist();}
      [
        ['字体','MidToolbar/aio_quickbar_font.png',chatSettings],['表情','MidToolbar/aio_quickbar_face.png',()=>insertFace()],['魔法表情','MidToolbar/aio_quickbar_richface.png',()=>insertFace(true)],['发送图片','MidToolbar/aio_quickbar_sendpic.png',()=>chooseLocalAttachment(true)],['截图','MidToolbar/aio_quickbar_cut.png',captureLocalHistory],['文件','MidToolbar/aio_quickbar_register.png',()=>chooseLocalAttachment(false)],['窗口抖动','MidToolbar/aio_notescreen.png',shakeChat],['消息记录','NoteWndFrame_BtnHistory_highlightBackground.bmp',()=>historyWindow(friend)]
      ].forEach(([label,src,action])=>toolbar.append(makeToolbarButton(label,qqAsset('chatframe',src),action,'qq09-classic-edit-button')));
      function sendMessage(){
        if(!active()||composing)return;const text=input.value.trim();if(!text)return;
        if(friend.allowChat===false){const thread=log();thread.push({from:'system',text:'此联系人已在本机权限设置中禁止聊天。',time:timeNow()});model.threads[friend.id]=thread;persist();return;}
        const thread=log();thread.push({from:'me',text,time:timeNow(),style:{...fontPrefs}});model.threads[friend.id]=thread;input.value='';persist();input.focus();
        const timer=setTimeout(()=>{replyTimers.delete(timer);if(!active())return;const current=model.threads[friend.id]||(model.threads[friend.id]=[]);current.push({from:'bot',text:localReply(friend,text),time:timeNow()});persist();},420);replyTimers.add(timer);
      }
      const shortcut=()=>model.preferences?.sendShortcut==='Ctrl+Enter'?'Ctrl+Enter':'Enter';
      function showSendOptions(){
        const old=box.querySelector('.qq09-send-menu');if(old){old.remove();options.setAttribute('aria-expanded','false');return;}dismissPopups();const menu=E('div','qq09-send-menu');menu.setAttribute('role','menu');
        [['Enter','按 Enter 发送'],['Ctrl+Enter','按 Ctrl+Enter 发送']].forEach(([value,label])=>{const button=E('button','',label);button.type='button';button.setAttribute('role','menuitemradio');button.setAttribute('aria-checked',String(shortcut()===value));button.onclick=()=>{model.preferences={...(model.preferences||{}),sendShortcut:value};save();input.title=value==='Enter'?'Enter发送，Shift+Enter换行':'Ctrl+Enter发送，Enter换行';menu.remove();options.setAttribute('aria-expanded','false');};menu.append(button);});bottom.append(menu);options.setAttribute('aria-expanded','true');
      }
      send.onclick=sendMessage;close.onclick=()=>win.close();history.onclick=()=>historyWindow(friend);options.onclick=showSendOptions;
      modeButton.onclick=()=>{bubbleMode=!bubbleMode;box.classList.toggle('bubble-mode',bubbleMode);modeButton.textContent=bubbleMode?'聊天模式(T)':'消息模式(T)';modeButton.setAttribute('aria-pressed',String(bubbleMode));};modeButton.setAttribute('aria-pressed','false');
      input.addEventListener('compositionstart',()=>{composing=true;});input.addEventListener('compositionend',()=>{composing=false;compositionEndedAt=Date.now();});
      input.addEventListener('keydown',event=>{if(event.key!=='Enter'||event.shiftKey||event.altKey||event.isComposing||event.keyCode===229||composing||Date.now()-compositionEndedAt<120)return;const shouldSend=shortcut()==='Ctrl+Enter'?(event.ctrlKey||event.metaKey):!event.ctrlKey&&!event.metaKey;if(shouldSend){event.preventDefault();sendMessage();}});
      function updated(event){if(event.detail?.friendId===friend.id)paint();}
      window.addEventListener('qq09-thread-updated',updated);
      const win=XP.openWindow({id,title:`与 ${friend.name} 聊天中`,icon:QQ_ICON,width:740,height:675,minWidth:500,minHeight:400,windowClass:'qq09-classic-window',content:box,onClose(){closed=true;window.removeEventListener('qq09-thread-updated',updated);for(const timer of replyTimers)clearTimeout(timer);for(const timer of localTimers)clearTimeout(timer);replyTimers.clear();localTimers.clear();}});
      applyFont();paint();return win;
    }
    function openChat(friend){return chat(friend);}
    function addFriend(existingFriend=null) {
      const box=E('div','qq09-add-form');const field=E('input','qq09-input');field.placeholder='输入昵称或 QQ 号';field.setAttribute('aria-label','昵称或QQ号');const group=E('select','qq09-input');model.groups.filter(g=>g.id!=='blacklist').forEach(g=>{const o=E('option','',g.name);o.value=g.id;group.append(o);});box.append(E('p','','添加一个本地 AI 联系人（无需网络）：'),field,group);
      const win=XP.openWindow({id:'qq2009-add',title:'添加好友',icon:'user',width:360,height:230,minWidth:300,minHeight:200,content:box});
      if(existingFriend){field.value=existingFriend.name;field.readOnly=true;}
      const add=E('button','qq09-send','添加');add.onclick=()=>{const label=field.value.trim();if(!label){field.focus();return;}const target=model.groups.find(g=>g.id===group.value)||model.groups[0];if(existingFriend){if(!allFriends().some(f=>f.id===existingFriend.id)){target.friends.push(existingFriend);}target.expanded=true;save();render();win.close();return;}if(allFriends().some(f=>f.name.toLowerCase()===label.toLowerCase())){field.setCustomValidity('联系人已存在');field.reportValidity();return;}const friend={id:`local-${Date.now()}`,name:label,qq:String(Math.floor(100000000+Math.random()*899999999)),avatar:['rose','cat','bear','moon'][allFriends().length%4],status:'本地 AI 好友',online:true,persona:'warm',aiSchedule:{enabled:!!model.preferences?.aiAutoReply,minutes:Number(model.preferences?.aiInterval)||5,nextAt:Date.now()+(Number(model.preferences?.aiInterval)||5)*60000}};target.friends.push(friend);target.expanded=true;save();render();win.close();openChat(friend);};box.append(add);setTimeout(()=>field.focus(),50);
    }
    function moveFriend(friend) {
      const box=E('div','qq09-add-form');const select=E('select','qq09-input');model.groups.filter(g=>g.id!=='blacklist').forEach(group=>{const option=E('option','',group.name);option.value=group.id;select.append(option);});box.append(E('p','',`选择“${friend.name}”的新分组：`),select);const win=XP.openWindow({id:'qq2009-move',title:'移动联系人',icon:'folder',width:320,height:200,minWidth:270,minHeight:180,content:box});const ok=E('button','qq09-send','确定');ok.onclick=()=>{const source=model.groups.find(g=>g.id===friend.groupId),target=model.groups.find(g=>g.id===select.value);if(source&&target&&source!==target){const item=source.friends.find(f=>f.id===friend.id);source.friends=source.friends.filter(f=>f.id!==friend.id);target.friends.push(item);target.expanded=true;save();render();}win.close();};box.append(ok);
    }
    function removeFriend(friend) {
      const source=model.groups.find(g=>g.id===friend.groupId);if(!source)return;
      const box=E('div','qq09-add-form');box.append(E('p','',`将“${friend.name}”移出本地联系人列表？聊天记录也会删除。`));const win=XP.openWindow({id:'qq2009-delete',title:'删除好友',icon:'warning',width:350,height:190,minWidth:290,minHeight:170,content:box});const ok=E('button','qq09-send','删除');ok.onclick=()=>{source.friends=source.friends.filter(f=>f.id!==friend.id);delete model.threads[friend.id];save();render();win.close();};box.append(ok);
    }
    function settings() {
      const box=E('div','qq09-settings'),title=E('h2','','系统设置');box.append(title);
      const statusRow=E('label','qq09-setting-row');statusRow.append(E('span','','在线状态'));const statusSelect=E('select','qq09-input');[['在线','我在线上'],['忙碌','忙碌'],['离开','离开'],['请勿打扰','请勿打扰'],['隐身','隐身']].forEach(([value,label])=>{const option=E('option','',label);option.value=value;option.selected=model.profile.status===value;statusSelect.append(option);});statusRow.append(statusSelect);
      const aiRow=E('label','qq09-setting-row');aiRow.append(E('span','','新好友AI默认'));const ai=E('input','');ai.type='checkbox';ai.checked=!!model.preferences?.aiAutoReply;aiRow.append(ai);
      const timerRow=E('label','qq09-setting-row');timerRow.append(E('span','','主动消息间隔'));const interval=E('select','qq09-input');[1,5,10,15,30,60].forEach(minute=>{const option=E('option','',`${minute} 分钟`);option.value=String(minute);option.selected=minute===Number(model.preferences?.aiInterval||5);interval.append(option);});timerRow.append(interval);
      const autoRow=E('label','qq09-setting-row'),auto=E('input','');auto.type='checkbox';auto.checked=!!model.autoLogin;autoRow.append(auto,E('span','','自动登录QQ')); 
      const shortcut=E('label','qq09-setting-row');shortcut.append(E('span','','发送快捷键'));const sendMode=E('select','qq09-input');[['Enter','Enter发送'],['Ctrl+Enter','Ctrl+Enter发送']].forEach(([v,label])=>{const option=E('option','',label);option.value=v;option.selected=v===(model.preferences?.sendShortcut||'Enter');sendMode.append(option);});shortcut.append(sendMode);
      const info=E('p','qq09-local-note','所有设置、账号、联系人和消息均保存在本机浏览器数据中。离线AI为内置中文对话策略，不连接腾讯服务或外网模型。');
      const saveButton=E('button','qq09-send','应用并保存');
      [statusRow,aiRow,timerRow,autoRow,shortcut,info,saveButton].forEach(node=>box.append(node));
      const win=XP.openWindow({id:'qq2009-settings',title:'QQ2009 系统设置',icon:QQ_ICON,width:430,height:440,minWidth:330,minHeight:350,content:box});
      saveButton.onclick=()=>{model.profile.status=statusSelect.value;model.autoLogin=auto.checked;model.preferences={...(model.preferences||{}),aiAutoReply:ai.checked,aiInterval:Number(interval.value),sendShortcut:sendMode.value};save();renderProfile();win.close();};
      return win;
    }
    function renderProfile(){account.textContent=model.profile.name;state.textContent=`● ${model.profile.status}`;signature.textContent=model.profile.signature;avatar.replaceChildren(avatarImage(model.profile.avatar));}
    avatar.onclick=()=>avatarPicker(choice=>{model.profile.avatar=choice;save();renderProfile();});
    account.onclick=()=>showProfile();
    state.onclick=()=>XP.showContextMenu?.(state.getBoundingClientRect().left,state.getBoundingClientRect().bottom,[{label:'我在线上',action:()=>setStatus('我在线上')},{label:'忙碌',action:()=>setStatus('忙碌')},{label:'隐身',action:()=>setStatus('隐身')}]);
    signature.onclick=()=>settings();
    function setStatus(value){model.profile.status=value;save();renderProfile();}
    service.querySelectorAll('button').forEach((button,index)=>button.onclick=()=>index===0?localPortal('space'):index===1?localPortal('news'):index===2?localPortal('market'):index===3?localPortal('wallet'):index===4?localPortal('history'):index===5?findContacts():settings());
    quick.querySelectorAll('button').forEach(button=>button.onclick=()=>button.dataset.action==='messages'?localPortal('history'):button.dataset.action==='find'?findContacts():openLocalTools());
    mainMenu.onclick=()=>XP.showContextMenu?.(mainMenu.getBoundingClientRect().left,mainMenu.getBoundingClientRect().top,[{label:'添加好友',icon:'assets/qq2009/mainpanel-icons/menu/adduser.png',action:()=>addFriend()},{label:'查找联系人/群/企业',icon:'assets/qq2009/mainpanel-icons/MainMenuFrame/find.png',action:findContacts},{label:'个人资料',icon:'assets/qq2009/mainpanel-icons/menu/name.png',action:()=>showProfile()},{label:'系统设置',icon:'assets/qq2009/mainpanel-icons/MainMenuFrame/Setting.png',action:settings},{label:'消息记录',icon:'assets/qq2009/mainpanel-icons/menu/msgmgr.png',action:()=>{currentTab='messages';render();}},{separator:true},{label:'退出 / 切换账号',icon:'assets/qq2009/mainpanel-icons/MainMenuFrame/menu_exit.png',action:()=>{model.accountId=null;save();panel.close();authWindow();}}]);
    search.addEventListener('input',render);
    tabs.addEventListener('click',event=>{const button=event.target.closest('button[data-tab]');if(!button)return;currentTab=button.dataset.tab;tabs.querySelectorAll('button').forEach(item=>item.classList.toggle('active',item===button));render();});
    renderProfile();render();ensureAiTicker();
    // Keep the window object reachable for desktop shortcuts and tests.
    XP.qq2009.window=panel;
    return panel;
  }
  XP.qq2009={launch,readState:()=>structuredClone(model)};
  const original=XP.launch;
  XP.launch=function(name,args){if(String(name||'').toLowerCase()==='qq2009'||String(name||'').toLowerCase()==='qq')return launch(args);return original.call(this,name,args);};
  XP.extraPrograms=XP.extraPrograms||[];
  if(!XP.extraPrograms.some(item=>item.app==='qq2009'))XP.extraPrograms.unshift({app:'qq2009',icon:QQ_ICON,label:()=>t('QQ2009 本地 AI','QQ2009 Local AI'),group:'通信'});
})();
