/* Archive operations use native opaque storage IDs; no arbitrary native path crosses the bridge. */
(() => {
  'use strict';
  const XP = window.XP, t = (zh, en) => XP.t(zh, en);
  const element = (tag, cls, text) => { const e = document.createElement(tag); e.className = cls || ''; if (text !== undefined) e.textContent = text; return e; };
  const request = fields => XP.browserRequest('storageArchive', fields);
  const errors = {
    already_exists: ['目标名称已存在，请换一个名称；不会覆盖原文件。', 'This name exists. Choose another name; existing files are preserved.'],
    read_only: ['此位置只读，请在手机存储或应用文件中操作。', 'This location is read-only. Use phone storage or app files.'],
    archive_limit: ['压缩包超过安全限额（4096 项、单文件 256 MB、总计 1 GB、120 秒）。', 'Archive safety limit exceeded (4096 entries, 256 MB per file, 1 GB total, 120 seconds).'],
    archive_unsafe_path: ['压缩包含有不安全的路径，已停止。', 'Unsafe archive paths were rejected.'],
    archive_duplicate: ['压缩包包含重名或冲突条目，已停止。', 'Duplicate or conflicting archive entries were rejected.'],
    archive_unsupported: ['无法识别压缩包。支持 ZIP、RAR、7z。', 'Unrecognized archive. ZIP, RAR and 7z are supported.'],
    archive_rar5_unsupported: ['此压缩包使用 RAR5；当前支持 RAR4 解压，请先转为 ZIP 或 7z。', 'This archive uses RAR5. RAR4 extraction is supported; convert it to ZIP or 7z first.'],
    archive_multivolume_unsupported: ['暂不支持分卷压缩包，请先合并为单个 ZIP 或 7z。', 'Multi-volume archives are unsupported. Convert to a single ZIP or 7z first.'],
    archive_corrupt: ['压缩包已损坏或使用了暂不支持的压缩方式。', 'The archive is corrupt or uses an unsupported compression method.'],
    archive_encrypted: ['暂不支持加密压缩包。', 'Encrypted archives are not supported.'],
    archive_write_unsupported: ['仅支持创建 ZIP 或 7z；RAR 仅支持读取和解压。', 'Create ZIP or 7z; RAR supports reading and extraction only.']
  };
  const describe = e => { const key = e?.code || e?.message || String(e); return errors[key] ? t(...errors[key]) : t('操作失败：', 'Operation failed: ') + key; };
  const isArchive = file => /\.(zip|rar|7z)$/i.test(file?.name || '') || /^(application\/(zip|x-zip-compressed|x-rar-compressed|vnd.rar|x-7z-compressed))$/i.test(file?.mime || '');
  function fileType(file) {
    const name = file?.name || '';
    if (/\.(bat|cmd)$/i.test(name)) return 'batch';
    if (/\.(ps1|sh|vbs|vbe|wsf|wsh|js|jse|py)$/i.test(name)) return 'script';
    if (/\.(exe|dll)$/i.test(name)) return 'executable';
    return isArchive(file) ? 'archive' : null;
  }
  const typePaths = {
    archive: 'M5 2h14v20H5z M10 2v3h4v3h-4v3h4v3h-4v5h4v-5 M10 19h4',
    executable: 'M2 4h20v16H2z M2 8h20 M5 6h1 M8 6h1 M9 12l-3 2 3 2 M13 16h4',
    batch: 'M3 3h18v18H3z M6 8l4 4-4 4 M12 16h5',
    script: 'M5 2h10l4 4v16H5z M15 2v5h4 M10 10l-3 3 3 3 M14 10l3 3-3 3'
  };
  function typeIcon(file) { const kind = fileType(file); return kind ? 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect width="24" height="24" fill="#f4f4ed"/><path d="${typePaths[kind]}" fill="none" stroke="${kind === 'archive' ? '#896520' : '#244b8e'}" stroke-width="1.6" stroke-linejoin="round"/></svg>`) : null; }
  async function loadPeIcon(file) {
    if (fileType(file) !== 'executable' || !file.session || !file.entryId) return null;
    const r = await XP.browserRequest('storagePeIcon', { session: file.session, id: file.entryId });
    if (!r?.available || r.source !== 'pe-resource' || r.mime !== 'image/x-icon' || r.encoding !== 'base64' || !/^[A-Za-z0-9+/]+={0,2}$/.test(r.base64 || '') || r.base64.length > 1500000) return null;
    return { url: 'data:image/x-icon;base64,' + r.base64, source: r.source };
  }
  function launch(options = {}) {
    const file = options.file || options;
    const session = file.session || options.session, id = file.entryId || file.id;
    const parentId = options.parentId || file.parentId;
    const creating = Array.isArray(options.ids);
    const root = element('div', 'xp-app app-archive'), form = element('form', 'archive-actions');
    const info = element('p', 'archive-note', t('可读取/解压 ZIP、RAR4、7z；创建格式：ZIP、7z。暂不支持 RAR5、加密及分卷压缩包；RAR 不支持创建。解压到新文件夹，同名目标会报错。', 'Read/extract ZIP, RAR4 and 7z; create ZIP or 7z. RAR5, encrypted and multi-volume archives are unsupported. RAR creation is unavailable. Extraction uses a new folder and rejects existing names.'));
    const name = element('input', 'xp-input'); name.required = true; name.maxLength = 180; name.setAttribute('aria-label', t('目标名称', 'Destination name'));
    name.value = creating ? 'Archive.zip' : (file.name || 'Archive').replace(/\.(zip|rar|7z)$/i, '') + '-extracted';
    const format = element('select', 'xp-input'); format.setAttribute('aria-label', t('压缩格式', 'Archive format'));
    for (const value of ['zip', '7z']) { const o = element('option', '', value.toUpperCase()); o.value = value; format.append(o); }
    format.onchange = () => { name.value = name.value.replace(/\.(zip|7z)$/i, '') + '.' + format.value; };
    const submit = element('button', 'xp-button', creating ? t('创建压缩包', 'Create archive') : t('解压到新文件夹', 'Extract to new folder')); submit.type = 'submit';
    const status = element('p', 'archive-status'); status.setAttribute('role', 'status');
    const listing = element('div', 'archive-list'); listing.setAttribute('role', 'list');
    const label = element('label', '', t('目标名称：', 'Destination name: ')); label.append(name); form.append(label); if (creating) form.append(format); form.append(submit); root.append(info, form, status, listing);
    let busy = false, closed = false;
    const win = XP.openWindow({ id: 'archive-' + Date.now(), title: creating ? t('创建压缩包', 'Create archive') : file.name || t('压缩包', 'Archive'), icon: 'folder', width: 620, height: 450, minWidth: 300, minHeight: 240, content: root, onClose() { closed = true; } });
    function setBusy(value) { busy = value; submit.disabled = value || !parentId || file.readOnly === true; name.disabled = value; format.disabled = value; }
    setBusy(false);
    if (!session || (!creating && !id)) { status.textContent = t('请从手机存储或应用文件打开压缩包。', 'Open archives from phone storage or app files.'); submit.disabled = true; return win; }
    form.onsubmit = async e => {
      e.preventDefault(); if (busy || !parentId || !name.value.trim()) return;
      setBusy(true); status.textContent = t('正在处理…', 'Working…');
      try {
        const r = await request({ action: creating ? 'create' : 'extract', session, id, ids: options.ids, parentId, name: name.value.trim(), format: format.value });
        if (closed) return;
        status.textContent = t('已保存：', 'Saved: ') + (r.entry?.name || name.value);
        window.dispatchEvent(new CustomEvent('xp:storagechange', { detail: { session, parentId, entry: r.entry } }));
        options.onComplete?.(r);
      } catch (e) { if (!closed) status.textContent = describe(e); }
      finally { if (!closed) setBusy(false); }
    };
    if (!creating) {
      status.textContent = t('正在读取目录…', 'Reading archive…');
      request({ action: 'list', session, id }).then(r => {
        if (closed) return;
        status.textContent = (r.format || '').toUpperCase() + ' · ' + r.items.length + t(' 项', ' entries');
        for (const item of r.items) { const row = element('div', 'archive-entry', (item.directory ? '📁 ' : '▤ ') + item.name); row.setAttribute('role', 'listitem'); row.append(element('span', 'archive-size', item.directory ? '' : item.size < 0 ? '?' : item.size.toLocaleString() + ' B')); listing.append(row); }
      }).catch(e => { if (!closed) { status.textContent = describe(e); submit.disabled = true; } });
    }
    return win;
  }
  XP.archive = { open: launch, create: options => launch({ ...options, ids: options.ids || [] }), isArchive, fileType, typeIcon, loadPeIcon };
  XP.fileTypeIcon = typeIcon; XP.loadPeIcon = loadPeIcon;
})();
