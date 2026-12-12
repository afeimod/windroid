/* Real, bounded Canvas editing for XP Picture Viewer. Load after apps.js. */
(() => {
  'use strict';
  const XP = window.XP, E = XP.element, t = XP.t;
  const MAX_PIXELS = 16 * 1024 * 1024, HISTORY_BYTES = 64 * 1024 * 1024;
  XP.imageEditor = { attach({ root, stage, media, toolbar, status, args, win }) {
    let canvas, ctx, loaded = false, disposed = false, dirty = false, revision = 0, savedRevision = 0, nextRevision = 0;
    let history = [], future = [], gesture = null, selection = null, currentTool = 'pen', fileId = args.source === 'storage' ? null : args.fileId;
    let fileName = args.name || 'picture.png', saving = false;
    const panel = E('div', 'image-editor-panel'), tools = E('div', 'image-editor-tools'), surface = E('div', 'image-editor-surface');
    panel.hidden = true; stage.after(panel); surface.hidden = true; stage.append(surface);
    const note = message => { status.textContent = message; };
    const fail = error => note(String(error?.message || error));
    const B = (label, action, parent = tools) => { const b = E('button', 'xp-button', label); b.type = 'button'; b.onclick = () => { try { action(); } catch (error) { fail(error); } }; parent.append(b); return b; };
    const input = (parent, label, type, value, min, max) => { const row = E('label', 'image-editor-field'), title = E('span', '', label), x = E('input', 'xp-input'); x.type = type; x.value = value; x.setAttribute('aria-label', label); if (min != null) x.min = min; if (max != null) x.max = max; row.append(title, x); parent.append(row); return x; };
    const group = label => { const field = E('fieldset', 'image-editor-group'); field.append(E('legend', '', label)); panel.append(field); return field; };
    const edit = B(t('编辑图片', 'Edit picture'), () => {
      if (!loaded) return;
      panel.hidden = !panel.hidden; tools.hidden = panel.hidden;
      if (!panel.hidden) { media.hidden = true; surface.hidden = false; root.classList.add('image-editor-active'); }
      edit.setAttribute('aria-expanded', String(!panel.hidden));
    }, toolbar);
    edit.disabled = true; edit.setAttribute('aria-expanded', 'false');
    panel.before(tools); tools.hidden = true;
    const undo = B(t('撤销', 'Undo'), () => restore(false)), redo = B(t('重做', 'Redo'), () => restore(true));
    const save = B(t('保存', 'Save'), () => void persist(false)), saveAs = B(t('另存为…', 'Save as…'), () => void persist(true));
    B(t('导出到设备…', 'Export to device…'), () => void exportImage());
    const hint = E('p', 'image-editor-hint', t('所有工具直接修改图片；拖动画笔/矩形/箭头，裁剪可拖选或输入像素范围。保存 GIF/SVG 等格式时生成 PNG 静态副本。', 'Tools change the image directly. Drag to draw or select a crop; crop bounds also accept pixels. GIF/SVG and other formats save as a static PNG copy.')); panel.append(hint);
    function refresh() {
      dirty = revision !== savedRevision;
      undo.disabled = !history.length; redo.disabled = !future.length;
      save.disabled = saveAs.disabled = !loaded || saving;
      win.setTitle((dirty ? '* ' : '') + fileName + ' - ' + t('图片查看器', 'Picture Viewer'));
      if (canvas) note(`${fileName} · ${canvas.width} × ${canvas.height}` + (dirty ? t(' · 未保存', ' · Unsaved') : ''));
    }
    function snapshot() { return { data: ctx.getImageData(0, 0, canvas.width, canvas.height), revision }; }
    function trim() { let bytes = history.concat(future).reduce((n, s) => n + s.data.data.byteLength, 0); while (bytes > HISTORY_BYTES && history.length > 1) bytes -= history.shift().data.data.byteLength; while (bytes > HISTORY_BYTES && future.length) bytes -= future.shift().data.data.byteLength; }
    function changed(before) { history.push(before); future = []; revision = ++nextRevision; selection = null; trim(); refresh(); }
    function mutate(fn) { if (!loaded || gesture) return; const before = snapshot(); try { fn(); changed(before); } catch (error) { canvas.width = before.data.width; canvas.height = before.data.height; ctx.putImageData(before.data, 0, 0); throw error; } }
    function restore(forward) { if (gesture) cancelGesture(); const source = forward ? future : history, target = forward ? history : future; if (!source.length) return; const next = source.pop(); target.push(snapshot()); canvas.width = next.data.width; canvas.height = next.data.height; ctx.putImageData(next.data, 0, 0); revision = next.revision; selection = null; cropDefaults(); trim(); refresh(); }
    const crop = group(t('裁剪', 'Crop'));
    const cx = input(crop, 'X', 'number', 0, 0), cy = input(crop, 'Y', 'number', 0, 0), cw = input(crop, t('宽度', 'Width'), 'number', 1, 1), ch = input(crop, t('高度', 'Height'), 'number', 1, 1);
    function cropDefaults() { cx.value = cy.value = 0; cw.value = canvas.width; ch.value = canvas.height; }
    B(t('拖选裁剪区域', 'Select crop area'), () => chooseTool('crop'), crop);
    B(t('应用裁剪', 'Apply crop'), () => {
      const [x, y, w, h] = [cx, cy, cw, ch].map(i => Number(i.value));
      if (![x, y, w, h].every(Number.isInteger) || x < 0 || y < 0 || w < 1 || h < 1 || x + w > canvas.width || y + h > canvas.height) throw new Error(t('裁剪范围必须位于图片内，宽高为正整数。', 'Crop bounds must be inside the image with positive integer dimensions.'));
      mutate(() => { const data = ctx.getImageData(x, y, w, h); canvas.width = w; canvas.height = h; ctx.putImageData(data, 0, 0); }); cropDefaults();
    }, crop);
    const beauty = group(t('美化', 'Beautify'));
    B(t('一键美化', 'Auto enhance'), () => mutate(() => {
      const image = ctx.getImageData(0, 0, canvas.width, canvas.height), data = image.data;
      const hist = [new Uint32Array(256), new Uint32Array(256), new Uint32Array(256)]; let count = 0;
      for (let i = 0; i < data.length; i += 4) if (data[i + 3]) { count++; for (let c = 0; c < 3; c++) hist[c][data[i + c]]++; }
      const bounds = hist.map(h => { let total = 0, low = 0, high = 255; for (let n = 0; n < 256; n++) { total += h[n]; if (total > count * .01) { low = n; break; } } total = 0; for (let n = 255; n >= 0; n--) { total += h[n]; if (total > count * .01) { high = n; break; } } return [low, high]; });
      for (let i = 0; i < data.length; i += 4) for (let c = 0; c < 3; c++) { const [lo, hi] = bounds[c], v = data[i + c]; data[i + c] = Math.max(0, Math.min(255, hi - lo > 20 ? v * .35 + (v - lo) * 255 / (hi - lo) * .65 : (v - 128) * 1.06 + 132)); }
      ctx.putImageData(image, 0, 0);
    }), beauty);
    B(t('柔化', 'Soften'), () => mutate(() => { const copy = document.createElement('canvas'); copy.width = canvas.width; copy.height = canvas.height; const c = copy.getContext('2d'); c.filter = 'blur(1px)'; c.drawImage(canvas, 0, 0); ctx.save(); ctx.globalAlpha = .35; ctx.drawImage(copy, 0, 0); ctx.restore(); }), beauty);
    const adjust = group(t('画面调节', 'Adjust image'));
    const brightness = input(adjust, t('亮度', 'Brightness'), 'range', 0, -100, 100), contrast = input(adjust, t('对比度', 'Contrast'), 'range', 0, -100, 100), saturation = input(adjust, t('饱和度', 'Saturation'), 'range', 0, -100, 100);
    B(t('应用调节', 'Apply adjustments'), () => { const b = Number(brightness.value), c = 1 + Number(contrast.value) / 100, s = 1 + Number(saturation.value) / 100; mutate(() => { const im = ctx.getImageData(0, 0, canvas.width, canvas.height), p = im.data; for (let i = 0; i < p.length; i += 4) { const gray = .2126 * p[i] + .7152 * p[i + 1] + .0722 * p[i + 2]; for (let n = 0; n < 3; n++) p[i + n] = ((gray + (p[i + n] - gray) * s) - 128) * c + 128 + b * 2.55; } ctx.putImageData(im, 0, 0); }); brightness.value = contrast.value = saturation.value = 0; }, adjust);
    const filters = group(t('滤镜', 'Filters'));
    for (const [zh, en, kind] of [['黑白', 'Grayscale', 'gray'], ['复古', 'Sepia', 'sepia'], ['反色', 'Invert', 'invert'], ['暖色', 'Warm', 'warm'], ['冷色', 'Cool', 'cool']]) B(t(zh, en), () => mutate(() => { const im = ctx.getImageData(0, 0, canvas.width, canvas.height), p = im.data; for (let i = 0; i < p.length; i += 4) { const r = p[i], g = p[i + 1], b = p[i + 2]; if (kind === 'gray') p[i] = p[i + 1] = p[i + 2] = .299 * r + .587 * g + .114 * b; else if (kind === 'sepia') { p[i] = .393 * r + .769 * g + .189 * b; p[i + 1] = .349 * r + .686 * g + .168 * b; p[i + 2] = .272 * r + .534 * g + .131 * b; } else if (kind === 'invert') { p[i] = 255 - r; p[i + 1] = 255 - g; p[i + 2] = 255 - b; } else { p[i] += kind === 'warm' ? 20 : -10; p[i + 2] += kind === 'warm' ? -10 : 20; } } ctx.putImageData(im, 0, 0); }), filters);
    const marks = group(t('标记', 'Markup'));
    const color = input(marks, t('标记颜色', 'Mark color'), 'color', '#ff0000'), width = input(marks, t('线宽（像素）', 'Line width (px)'), 'number', 4, 1, 100);
    const toolButtons = new Map();
    for (const [zh, en, tool] of [['画笔', 'Pen', 'pen'], ['矩形', 'Rectangle', 'rectangle'], ['箭头', 'Arrow', 'arrow']]) toolButtons.set(tool, B(t(zh, en), () => chooseTool(tool), marks));
    function chooseTool(tool) { if (gesture) cancelGesture(); currentTool = tool; surface.dataset.tool = tool; for (const [key, b] of toolButtons) b.setAttribute('aria-pressed', String(key === tool)); note(tool === 'crop' ? t('在图片上拖动选取裁剪范围。', 'Drag on the image to select crop bounds.') : t('在图片上拖动添加标记。', 'Drag on the image to draw a mark.')); }
    const watermark = group(t('水印', 'Watermark'));
    const markText = input(watermark, t('水印文字', 'Watermark text'), 'text', 'winoid'), fontSize = input(watermark, t('字号（像素）', 'Font size (px)'), 'number', 24, 6, 500), opacity = input(watermark, t('水印透明度（%）', 'Watermark opacity (%)'), 'range', 65, 5, 100);
    const position = E('select', 'xp-input'); position.setAttribute('aria-label', t('水印位置', 'Watermark position')); for (const [value, label] of [['bottom-right', t('右下', 'Bottom right')], ['bottom-left', t('左下', 'Bottom left')], ['top-left', t('左上', 'Top left')], ['top-right', t('右上', 'Top right')], ['center', t('居中', 'Center')]]) { const o = E('option', '', label); o.value = value; position.append(o); } watermark.append(position);
    B(t('添加水印', 'Add watermark'), () => { const value = markText.value.trim(), size = Number(fontSize.value); if (!value || !Number.isFinite(size) || size < 6 || size > 500) throw new Error(t('请输入水印文字及有效字号。', 'Enter watermark text and a valid font size.')); mutate(() => { ctx.save(); ctx.font = `${size}px sans-serif`; ctx.fillStyle = color.value; ctx.globalAlpha = Number(opacity.value) / 100; const center = position.value === 'center', right = position.value.endsWith('right'), top = position.value.startsWith('top'); ctx.textAlign = center ? 'center' : right ? 'right' : 'left'; ctx.textBaseline = center ? 'middle' : top ? 'top' : 'bottom'; const margin = Math.min(12, canvas.width / 10, canvas.height / 10); ctx.fillText(value, center ? canvas.width / 2 : right ? canvas.width - margin : margin, center ? canvas.height / 2 : top ? margin : canvas.height - margin, Math.max(1, canvas.width - margin * 2)); ctx.restore(); }); }, watermark);
    function point(event) { const r = canvas.getBoundingClientRect(); return { x: Math.max(0, Math.min(canvas.width - 1, (event.clientX - r.left) * canvas.width / r.width)), y: Math.max(0, Math.min(canvas.height - 1, (event.clientY - r.top) * canvas.height / r.height)) }; }
    function stroke(a, b, tool) { ctx.save(); ctx.strokeStyle = color.value; ctx.lineWidth = Math.max(1, Math.min(100, Number(width.value) || 1)); ctx.lineCap = ctx.lineJoin = 'round'; ctx.beginPath(); if (tool === 'rectangle') ctx.rect(a.x, a.y, b.x - a.x, b.y - a.y); else { ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); if (tool === 'arrow') { const angle = Math.atan2(b.y - a.y, b.x - a.x), len = Math.max(10, ctx.lineWidth * 3); ctx.moveTo(b.x - len * Math.cos(angle - Math.PI / 6), b.y - len * Math.sin(angle - Math.PI / 6)); ctx.lineTo(b.x, b.y); ctx.lineTo(b.x - len * Math.cos(angle + Math.PI / 6), b.y - len * Math.sin(angle + Math.PI / 6)); } } ctx.stroke(); ctx.restore(); }
    function cancelGesture() { if (!gesture) return; ctx.putImageData(gesture.before.data, 0, 0); gesture = null; }
    function pointerDown(event) { if (event.button !== 0 || !loaded || gesture) return; event.preventDefault(); canvas.setPointerCapture(event.pointerId); const p = point(event); gesture = { id: event.pointerId, start: p, last: p, before: snapshot() }; if (currentTool === 'pen') stroke(p, { x: p.x + .01, y: p.y + .01 }, 'pen'); }
    function pointerMove(event) { if (!gesture || gesture.id !== event.pointerId) return; const p = point(event), g = gesture; if (currentTool !== 'pen') ctx.putImageData(g.before.data, 0, 0); if (currentTool === 'crop') { const x = Math.floor(Math.min(p.x, g.start.x)), y = Math.floor(Math.min(p.y, g.start.y)), w = Math.max(1, Math.ceil(Math.abs(p.x - g.start.x))), h = Math.max(1, Math.ceil(Math.abs(p.y - g.start.y))); selection = { x, y, w, h }; [cx.value, cy.value, cw.value, ch.value] = [x, y, w, h]; ctx.save(); ctx.strokeStyle = '#00bfff'; ctx.lineWidth = Math.max(1, canvas.width / canvas.clientWidth); ctx.setLineDash([ctx.lineWidth * 4, ctx.lineWidth * 3]); ctx.strokeRect(x, y, w, h); ctx.restore(); } else stroke(currentTool === 'pen' ? g.last : g.start, p, currentTool); g.last = p; }
    function pointerUp(event) { if (!gesture || gesture.id !== event.pointerId) return; pointerMove(event); const before = gesture.before; gesture = null; if (currentTool === 'crop') ctx.putImageData(before.data, 0, 0); else changed(before); }
    async function persist(as) {
      if (!loaded || saving) return; if (gesture) cancelGesture();
      const node = fileId && XP.fs.get(fileId), compatible = node && /\.(png|jpe?g|webp)$/i.test(node.name);
      if (as || !compatible) { showSaveDialog(); return; }
      try { saving = true; refresh(); const mime = /\.jpe?g$/i.test(node.name) ? 'image/jpeg' : /\.webp$/i.test(node.name) ? 'image/webp' : 'image/png'; const data = encoded(mime); XP.fs.write(node.id, data, mime); savedRevision = revision; note(t('图片已保存。', 'Picture saved.')); } catch (error) { fail(error); } finally { saving = false; const message = status.textContent; refresh(); note(message); }
    }
    function encoded(mime) { const data = canvas.toDataURL(mime, .92); if (!data.startsWith(`data:${mime};`)) throw new Error(t('当前浏览器不支持此输出格式，请选择 PNG。', 'This output format is unsupported; choose PNG.')); return data; }
    function showSaveDialog() {
      const content = E('div', 'image-editor-save'), name = input(content, t('文件名（PNG/JPEG/WebP）', 'File name (PNG/JPEG/WebP)'), 'text', fileName.replace(/\.[^.]*$/, '') + '-edited.png');
      content.append(E('p', '', t('保存到虚拟磁盘 C: 的“图片”文件夹。手机原图保持不变，可使用“导出到设备”另存到手机。', 'Saves to Pictures on virtual C:. The phone original stays unchanged; use Export to device for a phone copy.')));
      const error = E('p', 'image-editor-error'); error.setAttribute('role', 'alert'); content.append(error); let dialog;
      B(t('保存副本', 'Save copy'), () => { try { const value = name.value.trim(); if (!/\.(png|jpe?g|webp)$/i.test(value)) throw new Error(t('请选择 .png、.jpg 或 .webp 扩展名。', 'Use a .png, .jpg or .webp extension.')); const mime = /\.jpe?g$/i.test(value) ? 'image/jpeg' : /\.webp$/i.test(value) ? 'image/webp' : 'image/png'; const target = XP.fs.create('pictures', value, encoded(mime), mime); fileId = target.id; fileName = target.name; savedRevision = revision; refresh(); note(t('副本已保存到图片文件夹。', 'Copy saved to Pictures.')); dialog.close(); } catch (e) { error.textContent = String(e.message || e); } }, content);
      B(t('取消', 'Cancel'), () => dialog.close(), content);
      dialog = XP.openWindow({ id: 'image-save-' + Date.now(), title: t('图片另存为', 'Save picture as'), icon: 'pictures', width: 430, height: 265, minWidth: 300, minHeight: 230, modal: true, content });
    }
    async function exportImage() { if (!loaded || saving) return; if (gesture) cancelGesture(); try { saving = true; refresh(); const blob = await new Promise((resolve, reject) => canvas.toBlob(b => b ? resolve(b) : reject(new Error(t('无法编码图片。', 'Cannot encode picture.'))), 'image/png')); const result = await XP.exportFile(blob, fileName.replace(/\.[^.]*$/, '') + '.png'); note(result === false ? t('导出已取消或未完成。', 'Export cancelled or incomplete.') : t('图片已导出。', 'Picture exported.')); } catch (e) { fail(e); } finally { saving = false; const message = status.textContent; refresh(); note(message); } }
    function initialize() {
      if (disposed || loaded || !media.naturalWidth) return;
      if (media.naturalWidth * media.naturalHeight > MAX_PIXELS) { note(t('此图超过 1600 万像素，仍可查看，但不能编辑。', 'This picture exceeds 16 megapixels. Viewing is available; editing is disabled.')); return; }
      try { canvas = E('canvas', 'image-editor-canvas'); canvas.width = media.naturalWidth; canvas.height = media.naturalHeight; canvas.setAttribute('aria-label', t('图片编辑画布', 'Picture editing canvas')); canvas.tabIndex = 0; ctx = canvas.getContext('2d', { willReadFrequently: true }); ctx.drawImage(media, 0, 0); ctx.getImageData(0, 0, 1, 1); surface.append(canvas); canvas.addEventListener('pointerdown', pointerDown); canvas.addEventListener('pointermove', pointerMove); canvas.addEventListener('pointerup', pointerUp); canvas.addEventListener('pointercancel', cancelGesture); loaded = true; edit.disabled = false; cropDefaults(); chooseTool('pen'); refresh(); } catch (error) { fail(t('无法编辑此图片：', 'Cannot edit this picture: ') + String(error.message || error)); }
    }
    function keyboard(event) { if (!panel.hidden && (event.ctrlKey || event.metaKey) && !event.target.matches('input,select,textarea')) { if (event.key.toLowerCase() === 'z') { event.preventDefault(); restore(event.shiftKey); } if (event.key.toLowerCase() === 's') { event.preventDefault(); void persist(event.shiftKey); } } if (event.key === 'Escape' && gesture) cancelGesture(); }
    root.addEventListener('keydown', keyboard); media.addEventListener('load', initialize); if (media.complete) initialize();
    return {
      get dirty() { return dirty; },
      confirmClose(close) { if (!dirty || disposed) return true; XP.dialog({ title: t('未保存的图片', 'Unsaved picture'), message: t('图片编辑尚未保存。关闭并放弃修改？', 'Picture edits have not been saved. Close and discard them?'), icon: 'warning', buttons: [{ label: t('放弃修改', 'Discard edits'), onClick: close }, { label: t('继续编辑', 'Keep editing') }] }); return false; },
      dispose() { disposed = true; history = future = []; gesture = null; media.removeEventListener('load', initialize); root.removeEventListener('keydown', keyboard); if (canvas) { canvas.width = canvas.height = 1; } }
    };
  } };
})();
