/* One native-owned file session, rendered as an ordinary XP window. */
(() => {
  'use strict';
  const XP = window.XP, e = XP.element, t = XP.t; let active = null;
  window.addEventListener('xp:file-picker', event => {
    const state = event.detail; if (!state?.token) return;
    if (state.event === 'closed') { if (active?.token === state.token) { active.done = true; active.win.close(); active = null; } return; }
    if (state.event !== 'open') return;
    if (active) { active.done = true; active.win.close(); }
    const s = { token: state.token, done: false, selected: new Set(), parents: [], current: null, generation: 0 }; active = s;
    const box = e('div', 'desktop-picker'), toolbar = e('div', 'desktop-picker-toolbar'), area = e('div', 'desktop-picker-files'), status = e('div', 'app-status'), footer = e('div', 'desktop-picker-footer'), name = e('input', 'xp-input');
    name.value = state.name || ''; name.setAttribute('aria-label', t('文件名', 'File name')); area.tabIndex = 0;
    const previews = XP.filePreviews?.createScope(area);
    const request = (action, fields = {}) => XP.browserRequest('desktopPicker', { action, token: s.token, ...fields });
    const report = err => { status.textContent = String(err.message || err); };
    const button = (label, fn) => { const b = e('button', 'xp-button', label); b.type = 'button'; b.onclick = () => Promise.resolve().then(fn).catch(report); return b; };
    async function browse(dir, push = true) {
      if (push && s.current) s.parents.push(s.current);
      s.current = dir; s.selected.clear(); previews?.reset();
      const g = ++s.generation; status.textContent = t('正在读取…', 'Reading…'); area.replaceChildren();
      try {
        let offset = 0;
        do {
          const result = await request('list', { id: dir.id, offset }); if (s.done || g !== s.generation) return;
          for (const item of result.entries) {
            const row = e('button', 'desktop-picker-file'); row.type = 'button'; row.dataset.pickerId = item.id;
            row.append(XP.image(XP.fileIcon(item)), e('span', '', item.name));
            previews?.attach(row.querySelector('img'), { ...item, pickerToken: s.token, entryId: item.id });
            row.onclick = ev => {
              if (item.kind === 'directory') { s.selected.clear(); area.querySelectorAll('.selected').forEach(n => n.classList.remove('selected')); return; }
              if (!state.multiple || !ev.ctrlKey) { s.selected.clear(); area.querySelectorAll('.selected').forEach(n => n.classList.remove('selected')); }
              if (s.selected.has(item.id)) { s.selected.delete(item.id); row.classList.remove('selected'); }
              else { s.selected.add(item.id); row.classList.add('selected'); }
              name.value = item.name;
            };
            row.ondblclick = () => item.kind === 'directory' ? browse(item).catch(report) : submit().catch(report);
            area.append(row);
          }
          offset = result.nextOffset;
        } while (offset !== null && offset !== undefined);
        status.textContent = dir.name + ' · ' + (state.types || []).join(', ');
      } catch (err) { if (!s.done && g === s.generation) report(err); }
    }
    async function submit() {
      if (s.done || !s.current) return;
      if (state.mode === 'open' && !s.selected.size) { status.textContent = t('请先选择文件。', 'Select a file first.'); return; }
      save.disabled = true;
      try {
        await request('select', state.mode === 'save' ? { id: s.current.id, name: name.value.trim() } : state.mode === 'directory' ? { id: s.current.id } : { ids: [...s.selected] });
        s.done = true; s.win.close(); if (active === s) active = null;
      } catch (err) { report(err); } finally { save.disabled = false; }
    }
    toolbar.append(button(t('向上', 'Up'), () => { const parent = s.parents.pop(); if (parent) return browse(parent, false); }));
    for (const root of state.roots || []) toolbar.append(button(root.name, () => { s.parents = []; return browse(root, false); }));
    toolbar.append(button(t('存储权限…', 'Storage access…'), () => { XP.phoneExplorer?.(); status.textContent = t('在文件管理器中授权后，请关闭并重新打开此选择窗。', 'Grant access in Explorer, then reopen this picker.'); }));
    const save = button(state.mode === 'save' ? t('保存', 'Save') : t('打开', 'Open'), submit);
    footer.append(e('label', '', t('文件名：', 'File name:')), name, save, button(t('取消', 'Cancel'), () => s.win.close())); if (state.mode !== 'save') name.readOnly = true;
    box.append(toolbar, area, footer, status);
    s.win = XP.openWindow({ id: 'desktop-file-picker-' + s.token, title: state.title || t('打开文件', 'Open file'), icon: 'folder', width: 640, height: 450, minWidth: 360, minHeight: 260, content: box, onClose: () => { s.generation++; previews?.dispose(); if (!s.done) { s.done = true; request('cancel').catch(() => {}); } if (active === s) active = null; } });
    const root = (state.roots || []).find(r => r.scope === 'shared') || state.roots?.[0]; if (root) browse(root, false);
  });
})();
