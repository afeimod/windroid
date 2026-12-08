/* A local XP-style rich text editor. This is not original WordPad or an RTF engine. */
(() => {
  'use strict';
  const XP = window.XP; if (!XP?.appsReady || XP.wordpad) return;
  const t = XP.t, e = XP.element, originalLaunch = XP.launch;
  const allowed = new Set('P DIV BR SPAN B STRONG I EM U S STRIKE UL OL LI BLOCKQUOTE PRE H1 H2 H3 H4 SUB SUP'.split(' '));
  const remove = new Set('SCRIPT STYLE HEAD TITLE IFRAME FRAME FRAMESET OBJECT EMBED APPLET SVG MATH IMG PICTURE SOURCE VIDEO AUDIO FORM INPUT BUTTON TEXTAREA SELECT OPTION LINK META BASE TEMPLATE NOSCRIPT CANVAS'.split(' '));
  const families = new Set(['Arial','Tahoma','Verdana','Times New Roman','Courier New','Microsoft YaHei','serif','sans-serif','monospace']);
  function sanitizeHTML(source) {
    if (String(source).length > 2 * 1024 * 1024) throw new Error(t('文档超过 2 MB，无法编辑。', 'The document exceeds the 2 MB editor limit.'));
    const template = document.createElement('template'); template.innerHTML = String(source);
    const output = document.createDocumentFragment(); let count = 0;
    function visit(node, parent, depth) {
      if (++count > 50000 || depth > 80) throw new Error(t('文档结构过于复杂。', 'The document structure is too complex.'));
      if (node.nodeType === Node.TEXT_NODE) { parent.append(document.createTextNode(node.textContent)); return; }
      if (node.nodeType !== Node.ELEMENT_NODE || remove.has(node.tagName.toUpperCase())) return;
      let target = parent;
      if (allowed.has(node.tagName.toUpperCase()) || node.tagName.toUpperCase() === 'FONT') {
        target = document.createElement(node.tagName.toUpperCase() === 'FONT' ? 'span' : node.tagName.toUpperCase().toLowerCase());
        const style = node.style;
        const align = style.textAlign || node.getAttribute('align'); if (['left','center','right','justify'].includes(align)) target.style.textAlign = align;
        const weight = style.fontWeight; if (/^(normal|bold|[1-9]00)$/.test(weight)) target.style.fontWeight = weight;
        if (['normal','italic','oblique'].includes(style.fontStyle)) target.style.fontStyle = style.fontStyle;
        const decoration = style.textDecorationLine; if (/^(none|underline|line-through|underline line-through)$/.test(decoration)) target.style.textDecorationLine = decoration;
        const color = style.color || node.getAttribute('color') || ''; if (/^(#[\da-f]{3,8}|rgba?\([\d\s.,%]+\)|black|white|red|green|blue|gray|yellow|purple|navy|teal|maroon)$/i.test(color)) target.style.color = color;
        const font = (style.fontFamily || node.getAttribute('face') || '').replace(/^["']|["']$/g, ''); if (families.has(font)) target.style.fontFamily = font;
        const size = style.fontSize.match(/^(\d+(?:\.\d+)?)(px|pt)$/); if (size && +size[1] >= 8 && +size[1] <= 72) target.style.fontSize = size[1] + size[2];
        else if (node.tagName.toUpperCase() === 'FONT' && /^[1-7]$/.test(node.getAttribute('size') || '')) target.style.fontSize = [10,13,16,18,24,32,48][+node.getAttribute('size') - 1] + 'px';
        parent.append(target);
      }
      for (const child of node.childNodes) visit(child, target, depth + 1);
    }
    for (const node of template.content.childNodes) visit(node, output, 0);
    return output;
  }
  function prompt(title, message, value = '') { return new Promise(resolve => { let done = false; const finish = result => { if (!done) { done = true; resolve(result); } }; XP.dialog({ title, message, input: value, buttons: [{ label: t('确定','OK'), onClick: value => finish(value) }, { label: t('取消','Cancel'), onClick: () => finish(null) }], onCancel: () => finish(null) }); }); }
  function info(message) { XP.dialog({ title: t('写字板','WordPad'), message, icon: 'info' }); }
  function launch(args = {}) {
    const node = args.fileId ? XP.fs.get(args.fileId) : args.path ? XP.fs.resolve(args.path, 'documents') : null;
    const id = node ? 'wordpad-' + node.id : 'wordpad'; const existing = XP.getWindow(id); if (existing) { existing.focus(); return existing; }
    let win, fileId = null, fileName = t('文档','Document') + '.html', fileType = 'html', dirty = false, savedRange = null, allowClose = false, closePending = false;
    const box = e('div','wp-app'), menu = e('div','wp-menu'), toolbar = e('div','wp-toolbar'), formatbar = e('div','wp-formatbar'), ruler = e('div','wp-ruler'), paperArea = e('div','wp-paper-area'), editor = e('div','wp-editor'), status = e('div','wp-status');
    editor.contentEditable = 'true'; editor.setAttribute('role','textbox'); editor.setAttribute('aria-multiline','true'); editor.setAttribute('aria-label',t('写字板文档内容','WordPad document contents')); editor.spellcheck = !!XP.getSetting('desktopSpellcheck', false);
    const btn = (label, action, cls = '') => { const b = e('button','xp-button wp-button ' + cls,label); b.type = 'button'; b.title = label; b.setAttribute('aria-label',label); b.onclick = () => { try { const result = action(); if (result?.catch) result.catch(err => info(String(err.message || err))); } catch (err) { info(String(err.message || err)); } }; return b; };
    function remember() { const selection = getSelection(); if (selection?.rangeCount && editor.contains(selection.anchorNode)) savedRange = selection.getRangeAt(0).cloneRange(); }
    function restore() { editor.focus(); if (savedRange && editor.contains(savedRange.commonAncestorContainer)) { const selection = getSelection(); selection.removeAllRanges(); selection.addRange(savedRange); } }
    function title() { win?.setTitle((dirty ? '* ' : '') + fileName + ' - ' + t('写字板','WordPad')); status.textContent = (fileId ? XP.fs.path(fileId) : t('未保存','Unsaved')) + '  |  ' + editor.innerText.length.toLocaleString() + t(' 个字符',' characters') + '  |  ' + (fileType === 'html' ? 'HTML' : t('纯文本','Plain text')); }
    function changed() { dirty = true; title(); }
    function command(name, value) { restore(); document.execCommand(name, false, value ?? null); remember(); changed(); }
    function formatButton(label, name) { const b = btn(label, () => command(name)); b.onpointerdown = event => event.preventDefault(); return b; }
    function serialized() { const tmp = e('div'); tmp.append(sanitizeHTML(editor.innerHTML)); return tmp.innerHTML; }
    function plain() { return editor.innerText.replace(/\u00a0/g,' '); }
    function load(data, name, type, id = null) { if (String(data).length > 2 * 1024 * 1024) throw new Error(t('文档超过 2 MB，无法编辑。','The document exceeds the 2 MB editor limit.')); const content = type === 'html' ? sanitizeHTML(data) : document.createTextNode(String(data)); editor.replaceChildren(content); fileId = id; fileName = name; fileType = type; dirty = false; savedRange = null; title(); }
    async function save(as = false) {
      let target = fileId && !as ? XP.fs.get(fileId) : null;
      if (!target) {
        let name = await prompt(t('另存为','Save As'),t('保存到“我的文档”。扩展名 .html 保留格式；.txt 保存纯文本。\n文件名：','Save in My Documents. Use .html for formatting or .txt for plain text.\nFile name:'), fileName); if (name === null) return false; name = name.trim();
        if (!/\.(html?|txt)$/i.test(name)) name += '.html';
        if (!name || name.length > 160 || /[\\/:*?"<>|\u0000-\u001f]/.test(name)) { info(t('文件名无效。','Invalid file name.')); return false; }
        const match = XP.fs.list('documents').find(n => n.name.toLowerCase() === name.toLowerCase());
        if (match) {
          if (match.type !== 'file') { info(t('同名文件夹已存在。','A folder with this name already exists.')); return false; }
          const overwrite = await new Promise(resolve => { let finished = false; const finish = v => { if (!finished) { finished = true; resolve(v); } }; XP.dialog({ title: t('确认另存为','Confirm Save As'), message: t('文件已存在，要覆盖吗？','The file exists. Replace it?'), buttons: [{ label:t('覆盖','Replace'), onClick:()=>finish(true) }, { label:t('取消','Cancel'), onClick:()=>finish(false) }], onCancel:()=>finish(false) }); }); if (!overwrite) return false;
          target = match;
        } else { const html = /\.html?$/i.test(name); target = XP.fs.create('documents', name, html ? serialized() : plain(), html ? 'text/html' : 'text/plain'); }
      }
      if (!target) return false; const html = /\.html?$/i.test(target.name); XP.fs.write(target.id, html ? serialized() : plain(), html ? 'text/html' : 'text/plain'); fileId = target.id; fileName = target.name; fileType = html ? 'html' : 'text'; dirty = false; title(); return true;
    }
    function afterDiscard(action) { const proceed = () => { try { action(); } catch(err) { info(String(err.message || err)); } }; if (!dirty) { proceed(); return; } XP.dialog({ title: t('写字板','WordPad'), message: t('当前文档已修改。是否保存更改？','The document has changed. Save your changes?'), buttons: [{ label: t('保存','Save'), onClick: async () => { try { if (await save()) proceed(); } catch(err) { info(String(err.message || err)); } } }, { label: t('不保存','Don’t Save'), onClick: proceed }, { label: t('取消','Cancel') }] }); }
    function picker() { afterDiscard(() => { const choose = e('div','wp-file-picker'), list = e('div','wp-file-list'); choose.append(e('p','wp-note',t('选择虚拟磁盘中的 HTML 或文本文件。HTML 会按白名单清洗。','Choose an HTML or text file from the virtual disk. HTML is sanitized using an allowlist.')),list); let pickerWin; const deleted = new Set(XP.fs.all().filter(n => n.deleted).map(n => n.id)); const live = n => { let p = n; while (p) { if (deleted.has(p.id)) return false; p = XP.fs.get(p.parent); } return true; }; const nodes = XP.fs.all().filter(n => n.type === 'file' && live(n) && (/\.(html?|txt|md|log)$/i.test(n.name) || /^text\//.test(n.mime || ''))); nodes.forEach(n => list.append(btn(XP.fs.path(n.id), () => { load(XP.fs.read(n.id),n.name,n.mime === 'text/html' || /\.html?$/i.test(n.name) ? 'html' : 'text',n.id); pickerWin.close(); }))); if (!nodes.length) list.append(e('p','wp-note',t('没有可打开的文本文件。','No text documents are available.'))); choose.append(btn(t('取消','Cancel'),()=>pickerWin.close())); pickerWin = XP.openWindow({ id:'wordpad-open-' + Date.now(), title:t('打开','Open'), icon:'folder', width:510,height:350,minWidth:320,minHeight:230,modal:true,content:choose }); }); }
    const deviceFile = e('input'); deviceFile.type = 'file'; deviceFile.accept = '.html,.htm,.txt,text/plain,text/html'; deviceFile.hidden = true; deviceFile.onchange = async () => { const file = deviceFile.files?.[0]; if (!file) return; try { if (file.size > 2 * 1024 * 1024) throw new Error(t('文件超过 2 MB。','The file exceeds 2 MB.')); const source = await file.text(); afterDiscard(() => load(source, file.name, file.type === 'text/html' || /\.html?$/i.test(file.name) ? 'html' : 'text')); } catch(err) { info(String(err.message || err)); } deviceFile.value = ''; };
    async function exportDoc(type) { const html = type === 'html', name = fileName.replace(/\.(html?|txt)$/i,'') + (html ? '.html' : '.txt'); const body = html ? '<!doctype html>\n<html><head><meta charset="utf-8"><title>winoid document</title></head><body>' + serialized() + '</body></html>' : plain(); const result = await XP.exportFile(new Blob([body],{type:html?'text/html':'text/plain;charset=utf-8'}),name); if (result === false) status.textContent = t('导出未完成或已取消。','Export was not completed or was cancelled.'); }
    function find() { prompt(t('查找','Find'),t('查找内容：','Find what:')).then(query => { if (!query) return; const walker = document.createTreeWalker(editor,NodeFilter.SHOW_TEXT), nodes = []; let all = '', n; while ((n=walker.nextNode())) { nodes.push({node:n,start:all.length}); all += n.textContent; } const start = savedRange ? (() => { let total = 0; for (const item of nodes) { if (item.node === savedRange.endContainer) return item.start + savedRange.endOffset; total += item.node.length; } return 0; })() : 0; let pos = all.toLocaleLowerCase().indexOf(query.toLocaleLowerCase(),start); if (pos<0) pos=all.toLocaleLowerCase().indexOf(query.toLocaleLowerCase()); if(pos<0) return info(t('找不到指定文字。','The text was not found.')); const first=nodes.findLast(x=>x.start<=pos),last=nodes.findLast(x=>x.start<=pos+query.length); const r=document.createRange(); r.setStart(first.node,pos-first.start);r.setEnd(last.node,pos+query.length-last.start);savedRange=r;restore(); }); }
    function popup(button, items) { const r = button.getBoundingClientRect(); XP.showContextMenu(r.left,r.bottom,items.map(([label,action])=>({label,action}))); }
    const fileMenu = btn(t('文件(F)','File'),()=>popup(fileMenu,[[t('新建  Ctrl+N','New  Ctrl+N'),()=>afterDiscard(()=>load('',t('文档','Document')+'.html','html'))],[t('打开…  Ctrl+O','Open…  Ctrl+O'),picker],[t('从设备导入…','Import from device…'),()=>deviceFile.click()],[t('保存  Ctrl+S','Save  Ctrl+S'),()=>save()],[t('另存为…','Save As…'),()=>save(true)],[t('导出 HTML…','Export HTML…'),()=>exportDoc('html')],[t('导出纯文本…','Export plain text…'),()=>exportDoc('text')],[t('退出','Exit'),()=>win.close()]]));
    const editMenu = btn(t('编辑(E)','Edit'),()=>popup(editMenu,[[t('撤销  Ctrl+Z','Undo  Ctrl+Z'),()=>command('undo')],[t('重做  Ctrl+Y','Redo  Ctrl+Y'),()=>command('redo')],[t('全选  Ctrl+A','Select All  Ctrl+A'),()=>command('selectAll')],[t('查找…  Ctrl+F','Find…  Ctrl+F'),find],[t('清除格式','Clear formatting'),()=>command('removeFormat')]]));
    const helpMenu = btn(t('帮助(H)','Help'),()=>info(t('这是本地富文本编辑器，支持 HTML 和纯文本，不是 Windows 原版 WordPad，也不读写 RTF/DOC。HTML 导入、粘贴及导出均保留有限的安全格式，不执行脚本或加载图片、链接和外部资源。','This local rich text editor supports HTML and plain text, not original Windows WordPad, RTF or DOC. HTML imports, pastes and exports retain a limited safe set of formatting without scripts, images, links or external resources.'))); menu.append(fileMenu,editMenu,helpMenu); for(const [button,iconName,dropdown] of [[fileMenu,'folder',true],[editMenu,'txt',true],[helpMenu,'help',false]]){const image=e('img','wp-menu-icon');image.src=XP.icon(iconName);image.alt='';button.prepend(image);if(dropdown)button.append(e('span','wp-menu-arrow','▾'));}
    toolbar.append(btn(t('新建','New'),()=>afterDiscard(()=>load('',t('文档','Document')+'.html','html'))),btn(t('打开…','Open…'),picker),btn(t('保存','Save'),()=>save()),btn(t('另存为…','Save As…'),()=>save(true)),formatButton(t('撤销','Undo'),'undo'),formatButton(t('重做','Redo'),'redo'),btn(t('查找…','Find…'),find));
    const family=e('select','xp-input'); family.setAttribute('aria-label',t('字体','Font')); for(const name of ['Arial','Tahoma','Verdana','Times New Roman','Courier New','Microsoft YaHei']) {const o=e('option','',name);o.value=name;family.append(o);} family.onchange=()=>command('fontName',family.value);
    const size=e('select','xp-input'); size.setAttribute('aria-label',t('字号','Font size')); [[1,10],[2,13],[3,16],[4,18],[5,24],[6,32],[7,48]].forEach(([value,label])=>{const o=e('option','',String(label));o.value=value;size.append(o);});size.value='3';size.onchange=()=>command('fontSize',size.value);
    formatbar.append(family,size,formatButton(t('粗体','Bold'),'bold'),formatButton(t('斜体','Italic'),'italic'),formatButton(t('下划线','Underline'),'underline'),formatButton(t('左对齐','Align Left'),'justifyLeft'),formatButton(t('居中','Center'),'justifyCenter'),formatButton(t('右对齐','Align Right'),'justifyRight'),formatButton(t('项目符号','Bulleted List'),'insertUnorderedList'),formatButton(t('编号','Numbered List'),'insertOrderedList'));
    for(let i=0;i<18;i++)ruler.append(e('span','',i===0?'':String(i))); paperArea.append(editor); box.append(menu,toolbar,formatbar,ruler,paperArea,status,deviceFile);
    editor.oninput=()=>{remember();changed();}; editor.onkeyup=remember;editor.onpointerup=remember; editor.addEventListener('paste', event=>{event.preventDefault();try{restore();const data=event.clipboardData;if(!data)return;const html=data.getData('text/html'), text=data.getData('text/plain'); if(html){const div=e('div');div.append(sanitizeHTML(html));document.execCommand('insertHTML',false,div.innerHTML);}else document.execCommand('insertText',false,text.slice(0,2*1024*1024));remember();changed();}catch(err){info(String(err.message||err));}});
    editor.addEventListener('drop',event=>{event.preventDefault();});editor.addEventListener('dragover',event=>event.preventDefault());
    box.addEventListener('keydown',event=>{if(!(event.ctrlKey||event.metaKey))return; const key=event.key.toLowerCase();const actions={s:()=>save(event.shiftKey),o:picker,n:()=>afterDiscard(()=>load('',t('文档','Document')+'.html','html')),f:find,b:()=>command('bold'),i:()=>command('italic'),u:()=>command('underline')};if(actions[key]){event.preventDefault();event.stopPropagation();actions[key]();}});
    win=XP.openWindow({id,title:t('写字板','WordPad'),icon:'txt',width:760,height:560,minWidth:400,minHeight:300,content:box,onClose:()=>{if(!dirty||allowClose)return true;if(!closePending){closePending=true;XP.dialog({title:t('写字板','WordPad'),message:t('是否保存对文档的更改？','Save changes to the document?'),buttons:[{label:t('保存','Save'),onClick:async()=>{closePending=false;try{if(await save()){allowClose=true;win.close();}}catch(err){info(String(err.message||err));}}},{label:t('不保存','Don’t Save'),onClick:()=>{closePending=false;allowClose=true;win.close();}},{label:t('取消','Cancel'),onClick:()=>{closePending=false;}}],onCancel:()=>{closePending=false;}});}return false;}});
    if(node){try{load(XP.fs.read(node.id),node.name,node.mime==='text/html'||/\.html?$/i.test(node.name)?'html':'text',node.id);}catch(err){load('',fileName,'html');info(String(err.message||err));}}else load('',fileName,'html');
    return win;
  }
  XP.launch=function(name,args){const key=String(name||'').toLowerCase().replace(/\.exe$/,'');return ['wordpad','write'].includes(key)?launch(typeof args==='string'?{path:args}:args):originalLaunch(name,args);};
  XP.extraPrograms=XP.extraPrograms||[];XP.extraPrograms.push({app:'wordpad',icon:'txt',label:t('写字板','WordPad'),group:'accessories'});
  XP.wordpad={open:launch,sanitizeHTML,format:'HTML/plain text'};
})();
