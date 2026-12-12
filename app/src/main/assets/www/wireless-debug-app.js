/* Android 11+ wireless debugging: real TLS pairing and an explicitly labelled ADB console. */
(() => {
  'use strict';
  const XP = window.XP, E = XP.element, t = XP.t;
  const errors = {
    invalid_endpoint: ['请输入有效的手机 IP 地址和 1–65535 端口。', 'Enter a valid device IP address and port (1–65535).'],
    invalid_code: ['配对码必须是 6 位数字。', 'The pairing code must contain six digits.'],
    pair_failed: ['配对失败或超时。保持手机配对码弹窗打开，确认 IP、配对端口和新配对码；两台设备须在可互通的 Wi-Fi 网络。', 'Pairing failed or timed out. Keep the pairing dialog open and check its IP, pairing port and fresh code. Both devices need reachable Wi-Fi.'],
    connect_failed: ['连接失败或超时。请使用无线调试主页面的连接端口（与配对端口不同），确认已配对并启用无线调试。', 'Connection failed or timed out. Use the connection port on the main Wireless debugging page, not the pairing port. Check pairing and Wireless debugging.'],
    not_connected: ['请先连接手机。', 'Connect the device first.'],
    app_not_found: ['手机上未找到可启动的此应用。请检查包名。', 'No launchable app with that package name was found on the phone.'],
    screen_capture_failed: ['无法解析手机屏幕截图，请确认目标系统支持 ADB screencap。', 'Could not decode the phone screenshot; check ADB screencap support.'],
    connection_lost: ['连接已中断，请检查 Wi-Fi 和无线调试开关后重新连接。', 'Connection lost. Check Wi-Fi and Wireless debugging, then reconnect.'],
    timeout: ['操作超时；命令连接已关闭，请重新连接。', 'Operation timed out; the command connection was closed. Reconnect.'],
    busy: ['已有操作正在处理，请稍后重试。', 'Another operation is pending. Try again shortly.'],
    pairing_required: ['系统未接受当前配对身份，请保持配对码弹窗打开重新配对。', 'The device rejected the pairing identity. Keep its pairing dialog open and pair again.'],
    cancelled: ['操作已取消。', 'Operation cancelled.'],
    invalid_command: ['请输入不超过 4096 字符的命令。', 'Enter a command of up to 4096 characters.'],
    unsupported: ['需要在 Android 应用中使用此功能。', 'This feature requires the Android app.'],
    bridge_unavailable: ['Android 桥接不可用，请重新打开应用。', 'Android bridge unavailable. Reopen the app.'],
    settings_unavailable: ['无法打开开发者选项，请手动进入手机设置。', 'Cannot open Developer options. Open device Settings manually.']
  };
  let refreshOpen = null;
  function open() {
    const old = XP.getWindow('wireless-debug'); if (old) { old.focus(); refreshOpen?.(); return old; }
    const root = E('div', 'xp-app wireless-debug-app');
    const intro = E('p', 'wireless-debug-intro', t('Android 11+ 无线调试 · TLS 配对 / ADB 控制台', 'Android 11+ Wireless debugging · TLS pairing / ADB console'));
    const scope = E('p', 'wireless-debug-scope', t('在此配对和连接本机无线调试；手机应用会在各自独立的 XP 窗口中显示和接受触控。', 'Pair and connect Wireless debugging on this phone; each phone app gets its own interactive XP window.'));
    const status = E('p', 'wireless-debug-status', t('未连接', 'Disconnected')); status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite');
    root.append(intro, scope, status);
    let connected = false, busy = false, closed = false, operation = 0, statusTimer = 0;
    const buttons = [];
    const input = (parent, label, type = 'text') => { const row = E('label', 'wireless-debug-field'), title = E('span', '', label), field = E('input', 'xp-input'); field.type = type; field.setAttribute('aria-label', label); field.autocomplete = 'off'; row.append(title, field); parent.append(row); return field; };
    const button = (parent, label, fn, needsConnection = false, independent = false) => { const b = E('button', 'xp-button', label); b.type = 'button'; b.onclick = fn; parent.append(b); buttons.push({ b, needsConnection, independent }); return b; };
    function refresh() { for (const { b, needsConnection, independent } of buttons) b.disabled = !independent && busy || needsConnection && !connected; }
    function state(s) {
      if (typeof s?.connected === 'boolean') connected = s.connected;
      if (host && !host.value && (s?.lastHost || s?.pairedHost)) host.value = s.lastHost || s.pairedHost;
      if (connectPort && (!connectPort.value || s?.connected) && s?.lastPort) connectPort.value = String(s.lastPort);
      const label = connected ? t('已连接：', 'Connected: ') + (s.endpoint || '') : t('未连接', 'Disconnected');
      status.textContent = s?.identitySaved
        ? label + t(' · 配对身份已保存在本机', ' · pairing identity saved on this device')
        : s?.identityFilePresent
          ? label + t(' · 配对身份文件无法读取', ' · saved pairing identity could not be read')
          : label;
      refresh();
    }
    async function perform(action, fields = {}) {
      const independent = ['status', 'disconnect', 'settings'].includes(action);
      if (closed || busy && !independent) return null;
      const turn = action === 'status' || action === 'settings' ? operation : ++operation;
      if (!independent || action === 'disconnect') busy = true;
      refresh();
      if (action !== 'status') status.textContent = t('正在处理… 可随时点“断开”取消。', 'Working… Disconnect can cancel the operation.');
      let watchdog;
      try {
        const result = await Promise.race([
          XP.browserRequest('wirelessDebug', { action, ...fields }),
          new Promise((_, reject) => { watchdog = setTimeout(() => reject(Object.assign(new Error('timeout'), { code: 'timeout' })), independent ? 5000 : 30000); })
        ]);
        if (closed || turn !== operation) return null;
        state(result);
        if (action === 'pair' && result.paired) status.textContent = t('配对成功，身份密钥已保存在本机。', 'Paired; the identity key is saved on this device.');
        if (action === 'shell') {
          output.textContent += '\n$ ' + fields.command + '\n' + (result.output || '') + (result.truncated ? t('\n[输出已截断：64 KiB 上限]', '\n[Output truncated at 64 KiB]') : '');
          output.textContent = output.textContent.slice(-131072); output.scrollTop = output.scrollHeight;
        }
        return result;
      } catch (error) {
        if (closed || turn !== operation) return null;
        if (['connection_lost', 'timeout', 'connect_failed', 'not_connected'].includes(error.code)) connected = false;
        if (error.code === 'timeout' && !independent) XP.browserPost?.('wirelessDebug', { action: 'disconnect' });
        status.textContent = t(...(errors[error.code] || [t('操作失败，请检查帮助后重试。', 'Operation failed. Review Help and try again.'), 'Operation failed. Review Help and try again.']));
        refresh(); return null;
      } finally { clearTimeout(watchdog); if (turn === operation && action !== 'status' && action !== 'settings') busy = false; if (!closed) refresh(); }
    }
    async function reconnectPaired(result, expectedOperation, pairedNow = false) {
      if (closed || busy || operation !== expectedOperation || !(result?.canReconnect || result?.paired) || result.connected) return;
      const reconnectOperation = operation + 1;
      const restored = await perform('reconnect');
      if (closed || operation !== reconnectOperation) return;
      if (pairedNow) status.textContent = restored?.connected
        ? t('配对成功 · ', 'Paired · ') + status.textContent
        : t('配对成功，身份已保留。', 'Paired; identity preserved. ') + status.textContent;
    }
    function restoreSavedConnection() {
      if (closed || busy) return;
      const expectedOperation = operation;
      perform('status').then(result => reconnectPaired(result, expectedOperation));
    }
    const setup = E('fieldset', 'wireless-debug-setup'); setup.append(E('legend', '', t('1. 配对手机', '1. Pair device')));
    const host = input(setup, t('手机 IP 地址', 'Device IP address')); host.placeholder = '192.168.1.100'; host.spellcheck = false;
    const pairPort = input(setup, t('配对端口', 'Pairing port'), 'number'); pairPort.min = '1'; pairPort.max = '65535';
    const code = input(setup, t('六位配对码', 'Six-digit pairing code'), 'password'); code.inputMode = 'numeric'; code.maxLength = 6; code.pattern = '[0-9]{6}'; code.setAttribute('autocomplete', 'new-password');
    setup.append(E('p', 'wireless-debug-note', t('配对码仅用于本次握手，提交后立即清空，不保存。配对身份密钥保存在应用私有存储中。', 'The code is used only for this handshake, cleared on submission and never saved. The pairing identity key is stored in app-private storage.')));
    button(setup, t('🔗 配对', '🔗 Pair'), () => {
      const secret = code.value; code.value = '';
      if (!/^\d{6}$/.test(secret)) { status.textContent = t(...errors.invalid_code); return; }
      const expectedOperation = operation + 1;
      perform('pair', { host: host.value.trim(), port: Number(pairPort.value), code: secret })
        .then(result => reconnectPaired(result, expectedOperation, true));
    });
    const connect = E('fieldset', 'wireless-debug-connect'); connect.append(E('legend', '', t('2. 连接 ADB', '2. Connect ADB')));
    const connectPort = input(connect, t('连接端口（非配对端口）', 'Connection port (not pairing port)'), 'number'); connectPort.min = '1'; connectPort.max = '65535';
    const row = E('div', 'wireless-debug-buttons'); connect.append(row);
    button(row, t('▶ 连接', '▶ Connect'), () => perform('connect', { host: host.value.trim(), port: Number(connectPort.value) }));
    button(row, t('自动发现 / 重连', 'Discover / reconnect'), () => perform('reconnect'));
     button(row, t('■ 断开', '■ Disconnect'), () => perform('disconnect'), false, true);
    button(row, t('↻ 状态', '↻ Status'), () => perform('status'), false, true);
    const console = E('fieldset', 'wireless-debug-console'); console.append(E('legend', '', t('4. ADB 控制台', '4. ADB console')));
    console.append(E('p', 'wireless-debug-note', t('命令以 ADB shell 权限在目标手机执行。请确认命令含义。每次最多 15 秒、输出 64 KiB；不支持交互式终端。', 'Commands run with ADB shell privileges on the target device. Check each command. Limit: 15 seconds and 64 KiB per command; no interactive terminal.')));
    const command = input(console, t('Shell 命令', 'Shell command')); command.maxLength = 4096; command.value = 'getprop ro.product.model'; command.spellcheck = false;
    const run = () => { if (connected) perform('shell', { command: command.value }); };
    button(console, t('⌨ 执行命令', '⌨ Run command'), run, true);
    command.addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); run(); } });
    const output = E('pre', 'wireless-debug-output', t('命令输出将显示在这里。\n注意：旧版 shell 协议不提供退出码。', 'Command output appears here.\nNote: the legacy shell service does not provide exit codes.')); output.tabIndex = 0; output.setAttribute('aria-label', t('命令输出', 'Command output')); console.append(output);
    button(console, t('清空输出', 'Clear output'), () => { output.textContent = ''; });
    const help = E('details', 'wireless-debug-help'); help.open = true; help.append(E('summary', '', t('帮助与故障排查', 'Help and troubleshooting')));
    const steps = E('ol');
    for (const [zh, en] of [
      ['目标手机需 Android 11 或更新版本，打开开发者选项 → 无线调试；接入可互通的 Wi-Fi。', 'The target needs Android 11 or later. Open Developer options → Wireless debugging and join reachable Wi-Fi.'],
      ['点“使用配对码配对设备”，保持弹窗打开，将其中 IP、配对端口、六位码填入上方。', 'Tap Pair device with pairing code, keep the dialog open and enter its IP, pairing port and code above.'],
      ['配对成功后会自动发现连接端口并重连。若发现失败，返回无线调试主页面，输入该页“IP 地址和端口”中的端口连接；不要使用配对端口。重启或切换 Wi-Fi 后连接端口可能变化。', 'After pairing, WinDroid discovers the connection port and reconnects automatically. If discovery fails, use the IP address & port on the main Wireless debugging page, not the pairing port. It may change after restarting or switching Wi-Fi.'],
      ['同机配对可用分屏同时显示本窗口与设置；连接自己的手机也需手动打开无线调试。不能自动开启系统开关。', 'For pairing this phone, use split screen to keep this window and Settings visible. Wireless debugging must be enabled manually.'],
      ['若连接被拒绝，检查配对设备列表；必要时在系统中“忘记”winoid 后重新配对。关闭无线调试可撤销连接，卸载应用会移除本地身份。', 'If rejected, check Paired devices. Forget winoid in Settings and pair again if necessary. Turning off Wireless debugging disconnects it; uninstalling removes the local identity.']
    ]) steps.append(E('li', '', t(zh, en)));
    help.append(steps); button(help, t('⚙ 打开开发者选项', '⚙ Open Developer options'), () => perform('settings'));
    const sources = E('p', 'wireless-debug-note', t('窗口实现参考 OpalDesk：独立 VirtualDisplay、TextureView 原生画面与按显示 ID 分发输入。', 'Window architecture follows OpalDesk: per-app VirtualDisplay, native TextureView surfaces and display-scoped input.')); help.append(sources);
    const phone = E('fieldset', 'wireless-debug-phone'); phone.append(E('legend', '', t('3. 手机应用窗口', '3. Phone app windows')));
    phone.append(E('p', 'wireless-debug-note', t('选择本机已安装应用后在独立 XP 窗口运行。首次使用需配对本机无线调试；端口变化时可点“自动发现 / 重连”。同一应用只打开一个窗口。', 'Select an installed app to run in its own XP window. First pair this phone with Wireless debugging. Use Discover / reconnect if the port changes. Each app has one window.')));
    const packageField = input(phone, t('应用包名', 'App package name')); packageField.placeholder = 'com.example.app'; packageField.spellcheck = false;
    const appList = E('select', 'xp-input wireless-debug-app-list'); appList.setAttribute('aria-label', t('选择手机应用', 'Select phone app')); appList.hidden = true; phone.append(appList);
    let installed = [], selected = null;
    packageField.oninput = () => { selected = null; };
    appList.onchange = () => { selected = installed[Number(appList.value)]; if (selected) packageField.value = selected.packageName; };
    button(phone, t('读取手机应用列表', 'Load phone apps'), async () => {
      appList.disabled = true; appList.hidden = false; appList.replaceChildren();
      try {
        installed = []; let offset = 0;
        do { const data = await XP.browserRequest('androidApps', { action: 'list', offset, limit: 100 }); if (closed) return; installed.push(...(data.apps || [])); offset = data.nextOffset; } while (offset != null && installed.length < 2000);
        installed.forEach((app, index) => { const option = E('option', '', app.label + ' · ' + app.packageName); option.value = String(index); appList.append(option); });
        if (installed.length) { appList.value = '0'; appList.onchange(); }
      } catch (e) { status.textContent = t(...(errors[e.code] || errors.unsupported)); }
      finally { appList.disabled = false; }
    });
    const target = () => ({ ...(selected || {}), packageName: packageField.value.trim() });
    function launchPackage() {
      try { XP.appWindows.open(target()); return true; }
      catch (e) { status.textContent = String(e.message || e); return false; }
    }
    button(phone, t('▶ 在独立窗口启动', '▶ Launch in app window'), launchPackage);
    button(phone, t('创建此应用的桌面快捷方式', 'Create desktop shortcut for this app'), () => {
      const app = target();
      if (!/^[A-Za-z_][A-Za-z0-9_]*(\.[A-Za-z_][A-Za-z0-9_]*)*$/.test(app.packageName)) { status.textContent = t('请先输入有效应用包名。', 'Enter a valid package name first.'); return; }
      XP.shortcuts.create({ ...app, kind: 'wireless', label: app.label || app.packageName, icon: app.icon || 'network' });
      status.textContent = t('桌面快捷方式已创建；双击后会打开该应用的独立 XP 窗口。', 'Desktop shortcut created; double-click to open the app in its own XP window.');
    });
    root.append(setup, connect, phone, console, help);
    const win = XP.openWindow({ id: 'wireless-debug', title: t('手机无线调试', 'Wireless debugging'), icon: 'network', width: 760, height: 720, minWidth: 360, minHeight: 360, content: root, onClose() { closed = true; clearInterval(statusTimer); code.value = ''; operation++; refreshOpen = null; /* Keep the ADB host connected when only closing this XP window. */ } });
    refreshOpen = restoreSavedConnection;
    statusTimer = setInterval(() => { if (!closed && !busy) perform('status'); }, 5000);
    refresh(); restoreSavedConnection(); return win;
  }
  XP.wirelessDebug = { open, launchShortcut(packageName, target = {}) { XP.appWindows.open({ ...target, packageName }); return Promise.resolve(true); } };
})();
