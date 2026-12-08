/* Permission status and explicit requests stay discoverable inside the XP desktop. */
(() => {
  'use strict';
  const XP=window.XP,E=XP.element,t=XP.t,baseLaunch=XP.launch,baseSystem=XP.systemAction;
  const groups=[
    ['camera',t('相机','Camera'),t('桌面相机预览和拍照','Desktop camera preview and photos')],
    ['record',t('麦克风','Microphone'),t('录音机和网页麦克风','Sound recorder and website microphone')],
    ['audio',t('音频资料库','Audio library'),t('扫描手机中的音乐','Scan music stored on this phone')],
    ['location',t('定位','Location'),t('网页定位仍需单独允许站点访问','Websites still require separate location consent')],
    ['contacts',t('通讯录','Contacts'),t('查看和编辑手机联系人','Read and edit phone contacts')],
    ['calendar',t('日历','Calendar'),t('查看和编辑手机日程','Read and edit calendar events')],
    ['smsRead',t('读取短信','Read SMS'),t('显示手机短信会话','Show phone message threads')],
    ['smsSend',t('发送短信','Send SMS'),t('发送时另需在桌面中确认','Sending also requires desktop confirmation')],
    ['call',t('电话','Phone'),t('拨号还需默认电话角色','Calling also requires the default phone role')],
    ['notifications',t('来电通知','Incoming call notifications'),t('用于电话提醒，音乐不使用通知','Used for calls; music does not use notifications')]
  ];
  function open(){
    const old=XP.getWindow('desktop-permissions');if(old){old.focus();return old;}
    const box=E('div','xp-permissions'),body=E('div','xp-permission-body'),status=E('div','xp-permission-status'),footer=E('div','xp-permission-footer');
    let alive=true,busy=false,state={},win;
    const rows=new Map();
    const btn=(label,fn)=>{const b=E('button','xp-button',label);b.type='button';b.onclick=()=>run(fn);return b;};
    async function run(fn){if(busy||!alive)return;busy=true;paint();try{await fn();}catch(error){if(alive)status.textContent=t('操作未完成：','Action incomplete: ')+String(error.message||error);}finally{busy=false;if(alive)paint();}}
    async function refresh(){state=await XP.browserRequest('phone',{action:'status'});if(alive){status.textContent=t('已读取手机当前授权状态。','Read current phone permission status.');paint();}}
    async function request(group){const result=await XP.browserRequest('phone',{action:'permissions',groups:[group]});if(!alive)return;state=result;paint();const current=state.permissions?.[group];status.textContent=current?.granted?t('权限已允许。','Permission allowed.'):current?.settingsRequired?t('系统未再显示授权窗口。请点击“应用权限设置”检查权限，然后返回刷新。','Android did not show another prompt. Open App permissions, then return and refresh.'):t('权限未允许，可再次申请或打开应用权限设置。','Permission was not allowed. Retry or open App permissions.');}
    function paint(){for(const [key]of groups){const r=rows.get(key),s=state.permissions?.[key];r.badge.textContent=s?.granted?t('已允许','Allowed'):s?.settingsRequired?t('需在设置中允许','Allow in settings'):t('未允许','Not allowed');r.b.disabled=busy||!!s?.granted||!XP.nativeAvailable;}}
    body.append(E('p','',t('首次启动会集中申请存储、相机、麦克风、音频、定位、通讯录和日历权限，由你逐项选择。电话、短信和来电通知在使用对应功能时申请。拒绝后可在此查看状态和重试。','On first launch, choose access to storage, camera, microphone, audio, location, contacts and calendar. Phone, SMS and call notifications are requested when you use those features. Review or retry denied permissions here.')));
    for(const [key,label,note]of groups){const row=E('div','xp-permission-row'),name=E('div','',label),badge=E('span',''),b=btn(t('申请权限','Request'),()=>request(key));name.append(E('small','',note));row.append(name,badge,b);body.append(row);rows.set(key,{badge,b});}
    const storage=E('div','xp-permission-row');storage.append(E('div','',t('共享文件和图片','Shared files and pictures')),E('span','',t('按需选择存储范围','Choose storage scope')),btn(t('打开存储','Open storage'),()=>XP.launch('phone')));body.append(storage);
    footer.append(btn(t('刷新状态','Refresh'),refresh),btn(t('应用权限设置','App permissions'),()=>XP.browserRequest('systemAction',{action:'appPermissions'})),btn(t('关闭','Close'),()=>win.close()));box.append(body,status,footer);
    win=XP.openWindow({id:'desktop-permissions',title:t('权限管理','Permissions'),icon:'settings',width:640,height:560,minWidth:410,minHeight:300,content:box,onClose:()=>{alive=false;}});
    const onFocus=()=>{if(alive&&!busy)run(refresh);};window.addEventListener('focus',onFocus);
    document.addEventListener('xp:windowclosed',function closed(event){if(event.detail?.id!==win.id)return;window.removeEventListener('focus',onFocus);document.removeEventListener('xp:windowclosed',closed);});
    if(XP.nativeAvailable)run(refresh);else{paint();status.textContent=t('浏览器预览不能读取或申请手机权限。','Browser preview cannot read or request phone permissions.');}
    return win;
  }
  XP.launch=(name,args)=>['permissions','app-permissions'].includes(String(name).toLowerCase())?open():baseLaunch(name,args);
  XP.systemAction=action=>{
    const internal={camera:'camera',gallery:'gallery',contacts:'contacts',calendar:'calendar',recorder:'recorder',dialer:'dialer',permissions:'permissions'};
    if(internal[action])return Promise.resolve(XP.launch(internal[action]));
    return baseSystem(action);
  };
  XP.extraPrograms.push({app:'permissions',icon:'settings',label:()=>t('权限管理','Permissions'),group:t('系统工具','System Tools')});
})();
