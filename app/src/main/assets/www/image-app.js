/* XP Pictures and safe, built-in viewers for user-authorized storage entries. */
(() => {
  'use strict';
  const XP=window.XP,E=XP.element,t=XP.t;
  const text=(zh,en)=>t(zh,en), states=new Map();
  const mimeOf=(name,mime)=>XP.fileMime(name,mime);
  const isImage=x=>mimeOf(x.name,x.mime).startsWith('image/');
  const isVideo=x=>mimeOf(x.name,x.mime).startsWith('video/');
  const icon=(name)=>{const img=E('img','img-app-icon');img.src=XP.icon(name);img.alt='';return img;};
  const button=(label,fn,disabled=false)=>{const b=E('button','xp-button',label);b.type='button';b.disabled=disabled;b.onclick=fn;return b;};
  const request=(action,fields={})=>XP.browserRequest('desktopMedia',{action,...fields});
  const safeUrl=value=>{const url=new URL(String(value||''),location.href);if(url.origin!==location.origin||!url.pathname.startsWith('/__media/'))throw new Error('媒体资源链接无效');return url.href;};
  const release=token=>{if(token)request('release',{assetToken:token}).catch(()=>{});};
  function report(err){XP.dialog({title:text('媒体文件','Media File'),message:String(err?.message||err),icon:'warning'});}
  async function connectStorage(scope){if(!XP.nativeAvailable)throw new Error(text('手机存储需要 Android 安装版本。','Phone storage requires the Android app.'));const state=await XP.browserRequest('storageLocal',{scope});if(!state?.session||!state?.root)throw new Error(text('未能连接所选存储。','Could not connect to the selected storage.'));return state;}
  function bytesFromBase64(value){const bin=atob(value),out=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)out[i]=bin.charCodeAt(i);return out;}
  function dataUrlBlob(value,mime){const raw=String(value||''),match=/^data:([^;,]*)(;base64)?,(.*)$/is.exec(raw);if(!match)throw new Error(text('本地媒体数据无效。','Invalid local media data.'));const type=match[1]||mime||'application/octet-stream';if(match[2]){const bin=atob(match[3]),bytes=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)bytes[i]=bin.charCodeAt(i);return new Blob([bytes],{type});}return new Blob([decodeURIComponent(match[3])],{type});}
  function openViewer(args){
    const key='image-'+(args.entryId||args.fileId||args.name||Date.now());
    if(states.has(key)){states.get(key).win.focus();return states.get(key).win;}
    const box=E('div','app-image-viewer xp-app'),toolbar=E('div','app-toolbar'),stage=E('div','app-image-stage'),bar=E('div','app-status',text('正在打开图片…','Opening picture…'));
    const media=E('img','app-image-content');media.alt=args.name||'';
    stage.append(media);box.append(toolbar,stage,bar);
    let assetToken=null,objectUrl=null,closed=false,editor=null,discardConfirmed=false;
    const dispose=()=>{if(!discardConfirmed&&editor?.confirmClose(()=>{discardConfirmed=true;win.close();})===false)return false;closed=true;editor?.dispose();if(objectUrl)URL.revokeObjectURL(objectUrl);release(assetToken);states.delete(key);};
    const win=XP.openWindow({id:key,title:args.name||text('图片查看器','Picture Viewer'),icon:'pictures',width:720,height:500,minWidth:330,minHeight:250,content:box,onClose:dispose});
    states.set(key,{win,dispose});
    const closeBtn=button(text('关闭','Close'),()=>win.close());toolbar.append(closeBtn);
    editor=XP.imageEditor?.attach({root:box,stage,media,toolbar,status:bar,args,win});
    if(args.source==='storage'){
      request('open',{session:args.session,id:args.entryId}).then(result=>{
        if(closed){release(result?.assetToken);return;}if(!result?.url)throw new Error(text('原生媒体服务没有返回可播放资源。','The native media service did not return a playable asset.'));
        assetToken=result.assetToken;const url=safeUrl(result.url);media.src=url;bar.textContent=(result.name||args.name||'')+' · '+(result.mime||args.mime||'');
        media.onerror=()=>{bar.textContent=text('当前设备无法解码此格式。','This format could not be decoded on this device.');};
      }).catch(err=>{if(!closed)bar.textContent=String(err.message||err);});
    }else{
      try{const node=XP.fs?.get(args.fileId);if(!node)throw new Error(text('本地文件已不存在。','The local file no longer exists.'));const raw=XP.fs.read(node.id);objectUrl=URL.createObjectURL(dataUrlBlob(raw,mimeOf(node.name,node.mime)));media.src=objectUrl;bar.textContent=node.name+' · '+mimeOf(node.name,node.mime);}catch(err){bar.textContent=String(err.message||err);}
    }
    return win;
  }
  function browseStorage(options={}){
    const choose=!!options.selectOnly,browserId=choose?'image-picker':'image-browser';
    const old=states.get(browserId);if(old){old.win.focus();return old.promise||old.win;}
    let finish;
    const promise=choose?new Promise(resolve=>finish=resolve):null;
    const box=E('div','app-image-browser xp-app'),toolbar=E('div','app-toolbar'),path=E('div','app-image-path'),grid=E('div','app-image-grid'),bar=E('div','app-status',text('正在读取存储…','Reading storage…'));
    box.append(toolbar,path,grid,bar);const previews=XP.filePreviews?.createScope(grid);let session=null,root=null,current=null,parents=[],selected=null,entries=[],offset=0,busy=0,win;
    const fail=err=>{bar.textContent=String(err?.message||err);};
    const end=value=>{if(finish){const f=finish;finish=null;f(value);}win?.close();};
    const up=button(text('向上','Up'),()=>{if(parents.length){current=parents.pop();load();}}),refresh=button(text('刷新','Refresh'),()=>load()),open=button(text(choose?'选择':'打开','Open'),()=>activateSelected(),true),more=button(text('更多…','More…'),()=>loadMore());toolbar.append(up,refresh,more);
    function visibleEntries(items){return items.filter(x=>x.kind==='directory'||isImage(x)||(options.allowVideo&&isVideo(x)));}
    function render(){previews?.reset();grid.replaceChildren();path.textContent=current?.name||'';up.disabled=!parents.length;open.disabled=!selected;if(chooseBtn)chooseBtn.disabled=!selected||selected.kind==='directory';more.disabled=offset==null;for(const entry of entries){const row=E('button','app-image-item'+(selected?.id===entry.id?' selected':''));row.type='button';row.dataset.phoneId=entry.id;row.append(icon(XP.fileIcon(entry)),E('span','',entry.name));previews?.attach(row.querySelector('img'),{...entry,session,entryId:entry.id});if(entry.size!=null)row.append(E('small','',String(entry.size)+' B'));row.onclick=()=>{selected=entry;grid.querySelectorAll('.selected').forEach(x=>x.classList.remove('selected'));row.classList.add('selected');open.disabled=false;if(chooseBtn)chooseBtn.disabled=entry.kind==='directory';};row.ondblclick=()=>entry.kind==='directory'?enter(entry):choose?finishChoice(entry):openEntry(entry);grid.append(row);}if(!entries.length)grid.append(E('p','app-empty',text('此目录没有可显示的图片'+(options.allowVideo?'或视频':'' )+'。','No supported pictures'+(options.allowVideo?' or videos':'')+' in this folder.')));bar.textContent=entries.length+text(' 个项目',' item(s)')+(offset?text(' · 可加载更多',' · More available'):'');}
    async function load(){const g=++busy;selected=null;offset=0;entries=[];previews?.reset();grid.replaceChildren();try{const r=await XP.storage.list({session,id:current.id,offset:0,limit:200});if(g!==busy||!win.el.isConnected)return;entries=visibleEntries(r.entries||[]);offset=r.nextOffset??null;render();}catch(err){fail(err);}}
    async function loadMore(){if(offset==null)return;const g=busy;try{const r=await XP.storage.list({session,id:current.id,offset,limit:200});if(g!==busy||!win.el.isConnected)return;entries.push(...visibleEntries(r.entries||[]));offset=r.nextOffset??null;render();}catch(err){fail(err);}}
    function enter(entry){parents.push(current);current=entry;load();}
    function finishChoice(entry){end({session,entry});}
    function openEntry(entry){if(entry.kind==='directory'){enter(entry);return;}const m=mimeOf(entry.name,entry.mime);if(m.startsWith('image/'))XP.image.open({source:'storage',session,entryId:entry.id,name:entry.name,mime:m,size:entry.size});else if(m.startsWith('video/'))XP.media.open({source:'storage',session,entryId:entry.id,name:entry.name,mime:m,size:entry.size});}
    function activateSelected(){if(!selected)return;if(selected.kind==='directory'){enter(selected);return;}if(choose){finishChoice(selected);return;}openEntry(selected);}
    const onClose=()=>{busy++;previews?.dispose();if(finish){const f=finish;finish=null;f(null);}states.delete(browserId);};
    win=XP.openWindow({id:browserId,title:choose?text('选择桌面背景','Choose Desktop Background'):text('图片','Pictures'),icon:'pictures',width:700,height:480,minWidth:330,minHeight:250,modal:choose,content:box,onClose});
    states.set(browserId,{win,promise});
    open.disabled=true;
    const chooseBtn=choose?button(text('使用所选项目','Use Selected'),()=>selected&&finishChoice(selected),true):null;if(chooseBtn)toolbar.append(chooseBtn);toolbar.append(open);
    async function connectScope(scope){bar.textContent=scope==='shared'?text('正在检查共享存储授权…','Checking shared-storage access…'):text('正在连接应用文件夹…','Connecting the app folder…');try{const state=await connectStorage(scope);if(!win.el.isConnected)return;session=state.session;root=state.root;current=root;parents=[];await load();}catch(err){showAccessPrompt(err);}}
    function showAccessPrompt(err){previews?.reset();session=null;root=null;current=null;parents=[];entries=[];selected=null;grid.replaceChildren();path.textContent='';const panel=E('div','app-image-permission');panel.append(icon('computer'),E('h3','',text('选择图片存储位置','Choose Picture Storage')),E('p','',text('共享存储访问尚未建立。可以打开 Android 的“所有文件访问”设置，然后返回并重新检查；也可以明确选择只浏览本应用文件夹。','Shared-storage access is not connected. Open Android “All files access”, return and recheck; or explicitly choose to browse only this app’s folder.')));if(err)panel.append(E('p','app-storage-error',String(err.message||err)));
      const actions=E('div','app-background-actions'),shared=button(text('共享存储访问…','Shared Storage Access…'),async()=>{try{bar.textContent=text('正在请求共享存储权限…','Requesting shared-storage access…');const result=await XP.browserRequest('storageAllFiles');if(result?.granted===true)await connectScope('shared');else{bar.textContent=text('请在 Android 设置中启用权限并返回，再点击“重新检查”。','Enable the permission in Android Settings, return, then choose “Check Again”.');}}catch(e){bar.textContent=String(e.message||e);}}),retry=button(text('重新检查共享存储','Check Shared Storage Again'),()=>connectScope('shared')),appFolder=button(text('只浏览应用文件夹','Browse App Folder Only'),()=>connectScope('app'));
      actions.append(shared,retry,appFolder);panel.append(actions);grid.append(panel);bar.textContent=text('请选择存储位置。','Choose a storage location.');}
    async function initialize(){await connectScope('shared');}
    initialize();
    return promise||win;
  }
  Object.assign(XP.image,{
    browseStorage:()=>browseStorage(),
    chooseStorage:options=>browseStorage({...options,selectOnly:true}),
    open:args=>openViewer(args||{},false),
    mimeOf
  });
  XP.documentViewer={openStorage(args){
    const key='phone-text-'+args.session+'-'+args.entryId;if(states.has(key)){states.get(key).win.focus();return states.get(key).win;}
    const box=E('div','app-document-viewer xp-app'),toolbar=E('div','app-toolbar'),copy=button(text('复制文本','Copy Text'),async()=>{try{await navigator.clipboard.writeText(area.value);}catch(_){area.focus();area.select();}}),area=E('textarea','app-notepad-editor');area.readOnly=true;area.setAttribute('aria-label',text('手机文本文档','Phone text document'));toolbar.append(copy);box.append(toolbar,area);const bar=E('div','app-status',text('正在读取文本…','Reading text…'));box.append(bar);let closed=false;
    const dispose=()=>{closed=true;states.delete(key);};const win=XP.openWindow({id:key,title:args.name+' - '+text('记事本','Notepad'),icon:'notepad',width:620,height:440,minWidth:320,minHeight:220,content:box,onClose:dispose});states.set(key,{win,dispose});
    request('readText',{session:args.session,id:args.entryId,maxBytes:4*1024*1024}).then(result=>{if(closed)return;const bytes=bytesFromBase64(result.base64);area.value=new TextDecoder('utf-8').decode(bytes);bar.textContent=args.name+' · '+area.value.length+text(' 个字符 · 只读',' chars · Read only');}).catch(err=>{if(!closed)bar.textContent=String(err.message||err);});return win;
  }};
})();
