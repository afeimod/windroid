/* winoid Space Cadet remake: original supplied DAT art/ground geometry, new fixed-step physics. */
(function () {
  'use strict';
  const XP = window.XP = window.XP || {};
  const W = 365, H = 430, STEP = 1 / 240, BASE = 'assets/sysgame/';
  const t = (zh, en) => XP.t ? XP.t(zh, en) : zh;
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const sessions = new Set();
  // Perspective fitted to the original DAT bumper centers and flipper pivots.
  // Physics remains in the original table-plane units rather than image pixels.
  function project(x, y) {
    const denominator = Math.max(0.4, 1 - 0.014 * y);
    return { x: 182.5 - 16.9 * x / denominator, y: (178.7 + 11.74 * y) / denominator, scale: 16.9 / denominator };
  }
  function nearest(x, y, ax, ay, bx, by) {
    const dx = bx - ax, dy = by - ay;
    const u = clamp(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1), 0, 1);
    return { x: ax + dx * u, y: ay + dy * u, u };
  }
  function createEngine(data, options) {
    if (!data?.walls?.length || data.bumpers?.length !== 7 || data.flippers?.length !== 2) throw new Error('Pinball DAT geometry unavailable');
    options = options || {};
    const state = { score: 0, highScore: Number(options.highScore) || 0, ballNumber: 1, balls: 3,
      phase: 'ready', paused: false, time: 0, accumulator: 0, charge: 0, combo: 0, hits: 0,
      message: 'ready', sound: true, ball: { x: -7.18, y: 11.45, vx: 0, vy: 0, radius: 0.3 },
      controls: { left: false, right: false, plunger: false }, flashes: {}, sensorCooldown: {},
      flippers: data.flippers.map((f, index) => ({ ...f, index, progress: 0, previous: 0, strokeUntil: 0 })) };
    const sound = name => { if (state.sound) options.onSound?.(name); };
    function addScore(points, group) {
      state.score += points; state.highScore = Math.max(state.highScore, state.score);
      if (group != null) state.flashes[group] = state.time + 0.17;
      options.onScore?.(state.score, state.highScore);
    }
    function releaseControls() {
      state.controls.left = false; state.controls.right = false; state.controls.plunger = false;
      state.charge = 0;
      state.flippers.forEach(f => { f.strokeUntil = 0; });
    }
    function prepareBall() {
      state.ball = { x: -7.18, y: 11.45, vx: 0, vy: 0, radius: 0.3 };
      state.phase = 'ready'; state.charge = 0; state.message = 'ready'; state.combo = 0;
    }
    function newGame() {
      releaseControls(); state.score = 0; state.ballNumber = 1; state.balls = 3; state.paused = false;
      state.hits = 0; state.flashes = {}; state.sensorCooldown = {}; state.accumulator = 0;
      state.flippers.forEach(f => { f.progress = 0; f.previous = 0; }); prepareBall();
      options.onScore?.(0, state.highScore);
    }
    function launch(power) {
      if (state.paused || state.phase !== 'ready') return false;
      const strength = clamp(power == null ? Math.max(0.45, state.charge) : power, 0.15, 1);
      state.ball.vx = 0; state.ball.vy = -(28 + strength * 18);
      state.phase = 'playing'; state.message = 'playing'; state.charge = 0;
      state.controls.plunger = false; sound('sound1'); return true;
    }
    function cancelControl(name) {
      if (Object.hasOwn(state.controls, name)) state.controls[name] = false;
      if (name === 'plunger') state.charge = 0;
      else { const flipper = state.flippers[name === 'left' ? 0 : name === 'right' ? 1 : -1]; if (flipper) flipper.strokeUntil = 0; }
    }
    function control(name, down) {
      if (!Object.hasOwn(state.controls, name)) return;
      if (name === 'plunger' && !down && state.controls.plunger) { launch(); return; }
      if (state.paused || state.phase === 'over') return;
      const was = state.controls[name]; state.controls[name] = !!down;
      if (down && !was && name !== 'plunger') {
        // Android's click bridge delivers DOWN and UP before the next animation
        // frame. Latch one short stroke so a real tap cannot disappear between
        // physics ticks. Holding still raises the flipper only once; cancel and
        // focus/pause loss clear the latch, rather than queueing another hit.
        state.flippers[name === 'left' ? 0 : 1].strokeUntil = state.time + 0.065;
        sound('sound3');
      }
    }
    function bounceSegment(a, b, restitution, push, surfaceVx, surfaceVy) {
      const ball = state.ball, n = nearest(ball.x, ball.y, a[0], a[1], b[0], b[1]);
      let dx = ball.x - n.x, dy = ball.y - n.y, distance = Math.hypot(dx, dy);
      if (distance >= ball.radius + (push || 0)) return false;
      if (distance < 0.000001) { dx = -(b[1] - a[1]); dy = b[0] - a[0]; distance = Math.hypot(dx, dy) || 1; }
      const nx = dx / distance, ny = dy / distance;
      ball.x = n.x + nx * (ball.radius + (push || 0) + 0.001);
      ball.y = n.y + ny * (ball.radius + (push || 0) + 0.001);
      const sx = surfaceVx || 0, sy = surfaceVy || 0;
      const dot = (ball.vx - sx) * nx + (ball.vy - sy) * ny;
      if (dot >= 0) return false;
      ball.vx -= (1 + restitution) * dot * nx; ball.vy -= (1 + restitution) * dot * ny;
      return true;
    }
    function polygonCollision(shape, restitution, scoring) {
      let hit = false;
      for (let i = 1; i < shape.points.length; i++) if (bounceSegment(shape.points[i - 1], shape.points[i], restitution)) hit = true;
      if (hit && scoring && (state.sensorCooldown[shape.group] || 0) < state.time) {
        state.sensorCooldown[shape.group] = state.time + 0.16; state.hits++;
        addScore(scoring, shape.group); sound('sound12');
      }
      return hit;
    }
    function flipperPoints(flipper, progress) {
      const pivot = flipper.pivot, rest = flipper.rest, raised = flipper.raised;
      const angle0 = Math.atan2(rest[1] - pivot[1], rest[0] - pivot[0]);
      let delta = Math.atan2(raised[1] - pivot[1], raised[0] - pivot[0]) - angle0;
      while (delta > Math.PI) delta -= Math.PI * 2;
      while (delta < -Math.PI) delta += Math.PI * 2;
      const angle = angle0 + delta * progress, length = Math.hypot(rest[0] - pivot[0], rest[1] - pivot[1]);
      return [pivot, [pivot[0] + Math.cos(angle) * length, pivot[1] + Math.sin(angle) * length]];
    }
    function step(dt) {
      if (state.paused || state.phase === 'over') return;
      state.time += dt;
      for (const f of state.flippers) {
        f.previous = f.progress;
        const pressed = (f.index === 0 ? state.controls.left : state.controls.right) || state.time <= f.strokeUntil;
        f.progress = clamp(f.progress + (pressed ? 20 : -12) * dt, 0, 1);
      }
      if (state.phase === 'ready') {
        if (state.controls.plunger) state.charge = clamp(state.charge + dt * 0.8, 0, 1);
        return;
      }
      const b = state.ball;
      b.vy += 19 * dt; const drag = Math.pow(0.995, dt * 60); b.vx *= drag; b.vy *= drag;
      b.x += b.vx * dt; b.y += b.vy * dt;
      for (const wall of data.walls) polygonCollision(wall, 0.72, 0);
      for (const target of data.targets) polygonCollision(target, 0.84, 500);
      // The original table contains two lower triangular rebound rubbers.
      for (const s of [[[3.87, 7.18], [2.91, 10.18]], [[-3.87, 7.18], [-2.91, 10.18]]]) {
        if (bounceSegment(s[0], s[1], 1.05, 0.07)) {
          b.vx += b.x > 0 ? -3.5 : 3.5; b.vy -= 4; addScore(100); sound('sound7');
        }
      }
      for (const bumper of data.bumpers) {
        const dx = b.x - bumper.x, dy = b.y - bumper.y, distance = Math.hypot(dx, dy);
        const radius = b.radius + bumper.radius;
        if (distance < radius) {
          const nx = dx / (distance || 1), ny = dy / (distance || 1);
          b.x = bumper.x + nx * (radius + 0.002); b.y = bumper.y + ny * (radius + 0.002);
          const inward = b.vx * nx + b.vy * ny;
          if (inward < 0) {
            const impulse = Math.max(10, -inward * 1.9 + 5);
            b.vx += impulse * nx; b.vy += impulse * ny;
            state.hits++; state.combo = state.time - (state.lastBumper || -10) < 1.2 ? state.combo + 1 : 1;
            state.lastBumper = state.time;
            addScore(1000 * Math.min(5, state.combo), bumper.group); sound('sound4'); state.message = 'bumper';
          }
        }
      }
      for (const f of state.flippers) {
        const current = flipperPoints(f, f.progress), previous = flipperPoints(f, f.previous);
        const contact = nearest(b.x, b.y, ...current[0], ...current[1]);
        const surfaceVx = (current[1][0] - previous[1][0]) * contact.u / dt;
        const surfaceVy = (current[1][1] - previous[1][1]) * contact.u / dt;
        if (bounceSegment(current[0], current[1], 0.8, 0.16, surfaceVx, surfaceVy)) {
          // Bound a fast rising flipper's impulse; no held-button auto-fire.
          if (f.progress > f.previous) {
            b.vy = Math.min(b.vy, -16 - contact.u * 10);
            b.vx += (f.index === 0 ? -1 : 1) * contact.u * 4;
          }
          sound('sound3');
        }
      }
      for (const sensor of data.sensors) {
        const xs = sensor.points.map(p => p[0]), ys = sensor.points.map(p => p[1]);
        if (b.x > Math.min(...xs) - 0.1 && b.x < Math.max(...xs) + 0.1 && b.y > Math.min(...ys) - 0.1 && b.y < Math.max(...ys) + 0.1 && (state.sensorCooldown[sensor.group] || 0) < state.time) {
          state.sensorCooldown[sensor.group] = state.time + 0.8; addScore(1500, sensor.group); sound('sound14'); state.message = 'lane';
        }
      }
      // The one-way shooter-lane gate prevents a launched ball re-entering its plunger.
      if (b.x < -6.32 && b.y < -10.8) { b.vx = Math.max(7, b.vx); b.vy = Math.min(-4, b.vy); }
      // A hard numerical containment rail surrounds the extracted ground outlines.
      if (b.x > 8.1) { b.x = 8.1; b.vx = -Math.abs(b.vx) * 0.7; }
      if (b.x < -8.1) { b.x = -8.1; b.vx = Math.abs(b.vx) * 0.7; }
      if (b.y < -13.8) { b.y = -13.8; b.vy = Math.abs(b.vy) * 0.7; }
      const speed = Math.hypot(b.vx, b.vy); if (speed > 52) { b.vx *= 52 / speed; b.vy *= 52 / speed; }
      if (b.y > 14.45) {
        state.balls--; sound('sound9'); releaseControls();
        if (!state.balls) { state.phase = 'over'; state.message = 'over'; options.onScore?.(state.score, state.highScore); }
        else { state.ballNumber++; prepareBall(); state.message = 'drained'; }
      }
    }
    function advance(seconds) {
      if (!Number.isFinite(seconds) || seconds <= 0 || state.paused) return;
      state.accumulator += Math.min(seconds, 0.1);
      let ticks = 0;
      while (state.accumulator >= STEP && ticks++ < 25) { step(STEP); state.accumulator -= STEP; }
    }
    function pause(value) { state.paused = value == null ? !state.paused : !!value; releaseControls(); state.accumulator = 0; }
    function nudge() {
      if (state.phase !== 'playing' || state.paused || state.time - (state.lastNudge || -100) < 1) return false;
      state.lastNudge = state.time; bNudge(); return true;
    }
    function bNudge() { state.ball.vy -= 3.5; state.ball.vx += state.ball.x > 0 ? -1.5 : 1.5; sound('sound7'); }
    return { state, step, advance, launch, control, cancelControl, newGame, pause, nudge, releaseControls, flipperPoints };
  }
  function element(tag, cls, text) { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
  function launch() {
    const existing = XP.getWindow?.('pinball'); if (existing) { existing.focus(); return existing; }
    const data = window.WinoidPinballData;
    if (!data) { XP.notify?.(t('三维弹球', '3D Pinball'), t('原始弹球资源未加载。', 'Pinball resource data did not load.')); return null; }
    let disposed = false, raf = 0, lastTime = 0, hiddenPaused = false, soundEnabled = true;
    const root = element('div', 'xp-app pinball-game');
    const menu = element('div', 'app-menubar pinball-menu');
    const stage = element('div', 'pinball-stage'), boardBox = element('div', 'pinball-board-box');
    const canvas = element('canvas', 'pinball-board'); canvas.width = W; canvas.height = H;
    canvas.tabIndex = 0; canvas.setAttribute('aria-label', t('太空军校生弹球台；Z、/ 控制挡板，空格蓄力发射', 'Space Cadet table; Z and / flippers, hold Space to launch'));
    const context = canvas.getContext('2d', { alpha: false });
    boardBox.append(canvas); stage.append(boardBox);
    const panel = element('aside', 'pinball-panel');
    const panelArt = element('img', 'pinball-panel-art'); panelArt.src = BASE + data.sprites[2].file; panelArt.alt = '3D Pinball Space Cadet';
    const ballText = element('output', 'pinball-ball-number', '1');
    const scoreText = element('output', 'pinball-score', '0'); scoreText.setAttribute('aria-label', t('得分', 'Score'));
    const messageText = element('div', 'pinball-message'); messageText.setAttribute('aria-live', 'polite');
    const high = element('div', 'pinball-high-score'), charge = element('progress', 'pinball-charge'); charge.max = 1; charge.value = 0;
    charge.setAttribute('aria-label', t('发射力度', 'Launch power'));
    panel.append(panelArt, ballText, scoreText, messageText, high, charge); stage.append(panel);
    // The visible launcher sits over the original right-hand shooter lane, not
    // in an extra bottom toolbar. Its wrapper also advertises held game input
    // ownership to the desktop's touch/trackpad router.
    const buttons = element('div', 'pinball-controls pinball-plunger-zone');
    const status = element('div', 'app-status pinball-status');
    boardBox.append(buttons); root.append(menu, stage, status);
    const audio = new Map();
    function playSound(name) {
      if (disposed || !soundEnabled || !name) return;
      let a = audio.get(name); if (!a) { a = new Audio(BASE + 'pinball/' + name + '.wav'); a.volume = 0.35; audio.set(name, a); }
      try { a.currentTime = 0; const result = a.play(); result?.catch(() => {}); } catch (_) { /* autoplay or silent device */ }
    }
    const engine = createEngine(data, { highScore: XP.getSetting?.('pinballHighScore', 0), onSound: playSound,
      onScore: (_, value) => { try { XP.saveSetting?.('pinballHighScore', value); } catch (_) {} } });
    let win;
    function button(label, handler, cls) { const b = element('button', 'xp-button ' + (cls || ''), label); b.type = 'button'; b.addEventListener('click', handler); return b; }
    function newGame() { clearContacts(); engine.newGame(); render(); }
    function togglePause() { clearContacts(); engine.pause(); lastTime = 0; render(); }
    function help() {
      const wasPaused = engine.state.paused; engine.pause(true); clearContacts();
      XP.dialog?.({ title: t('三维弹球玩法', 'Pinball Controls'), message: t('Z / 左方向键：左挡板\n/ / 右方向键：右挡板\n按住空格或球台右侧发射杆，松开发射\nP 暂停，F2 新游戏，向上方向键轻推球台。\n\n每局 3 球；碰撞缓冲器、目标与通道计分。点按球台左右半侧也能控制挡板。', 'Z / Left: left flipper\n/ / Right: right flipper\nHold Space or the right-hand plunger, then release to shoot\nP: pause, F2: new game, Up: nudge\n\nThree balls; bumpers, targets and lanes score. The two halves of the table also control the flippers.'), width: 510, height: 440, buttons: [{ label: t('确定', 'OK'), onClick: () => { engine.pause(wasPaused); } }] });
      render();
    }
    function toggleSound() { soundEnabled = !soundEnabled; engine.state.sound = soundEnabled; if (!soundEnabled) audio.forEach(a => a.pause()); }
    function showMenu(anchor, items) { clearContacts(); const rect = anchor.getBoundingClientRect(); XP.showContextMenu?.(rect.left, rect.bottom, items); }
    function highScores() { XP.dialog?.({ title: t('弹球高分', 'Pinball High Scores'), message: t('最高分：', 'High score: ') + engine.state.highScore.toLocaleString('en-US') }); }
    function maximize() { clearContacts(); win.maximize(); canvas.focus({ preventScroll: true }); }
    // Names and grouping follow MENU_1 in the supplied PINBALL.EXE. Entries
    // whose original runtime is not implemented stay explicitly unavailable.
    const gameMenu = button(t('游戏(G)', 'Game'), () => showMenu(gameMenu, [
      { label: t('开局(N)', 'New Game') + '  F2', action: newGame },
      { label: t('发射球(L)', 'Launch Ball'), disabled: engine.state.phase !== 'ready' || engine.state.paused, action: () => { engine.launch(0.65); render(); } },
      { label: t('暂停/继续游戏(P)', 'Pause / Resume') + '  F3', checked: engine.state.paused, action: togglePause },
      { separator: true }, { label: t('高分(H)…', 'High Scores…'), action: highScores },
      { label: t('演示(D)', 'Demo'), disabled: true },
      { label: t('退出(X)', 'Exit'), action: () => win.close() }
    ]), 'app-menu-button');
    const optionsMenu = button(t('选项(O)', 'Options'), () => showMenu(optionsMenu, [
      { label: t('全屏显示(F)', 'Full Screen') + '  F4', checked: win.maximized, action: maximize },
      { label: t('选定桌面(T)', 'Select Table'), disabled: true },
      { label: t('选定玩家(P)：1 个玩家', 'Players: 1 Player'), checked: true, disabled: true },
      { separator: true }, { label: t('声音(S)', 'Sound'), checked: soundEnabled, action: toggleSound },
      { label: t('音乐(M)', 'Music'), disabled: true }, { separator: true },
      { label: t('玩家控制(L)…', 'Player Controls…') + '  F8', action: help }
    ]), 'app-menu-button');
    const helpMenu = button(t('帮助(H)', 'Help'), () => showMenu(helpMenu, [
      { label: t('帮助主题(H)', 'Help Topics') + '  F1', action: help }, { separator: true },
      { label: t('关于弹球(A)', 'About Pinball'), action: () => XP.dialog?.({ title: t('关于弹球', 'About Pinball'), message: t('太空军校生\n采用提供的 PINBALL.DAT 图像、挡板端点和球台平面几何重制。物理、计分和输入为本地实现，尚未完整还原 EXE 的任务、演示、多人和音乐逻辑。', 'Space Cadet\nA local remake using the supplied PINBALL.DAT artwork, flipper endpoints and table-plane geometry. Physics, scoring and input are local implementations; the EXE’s missions, demo, multiplayer and music logic are not fully reconstructed.') }) }
    ]), 'app-menu-button');
    menu.append(gameMenu, optionsMenu, helpMenu);
    const launchButton = button(t('按住\n松开发射', 'HOLD\nRELEASE'), () => {}, 'pinball-launch');
    launchButton.setAttribute('aria-label', t('按住发射杆蓄力，松开发射', 'Hold the plunger to charge; release to launch'));
    launchButton.title = t('按住蓄力，松开发射（空格）', 'Hold to charge; release to launch (Space)'); buttons.append(launchButton);
    const images = new Map();
    for (const id of [107, 108, 109, 110, 111, 112, 113, 114, ...Array.from({ length: 16 }, (_, i) => 355 + i), ...data.bumpers.flatMap(b => [b.group, b.group + 1]), ...data.sensors.map(s => s.group)]) {
      const sprite = data.sprites[id]; if (!sprite) continue;
      const image = new Image(); image.src = BASE + sprite.file; image.onload = () => { if (!disposed) render(); }; images.set(id, image);
    }
    function sprite(id) {
      const im = images.get(id), metadata = data.sprites[id];
      if (im?.complete && im.naturalWidth && metadata) context.drawImage(im, metadata.x - 137, metadata.y - 2, metadata.width, metadata.height);
    }
    const contacts = new Map(), held = new Map();
    function syncPressed() {
      canvas.dataset.leftPressed = String(engine.state.controls.left);
      canvas.dataset.rightPressed = String(engine.state.controls.right);
      launchButton.classList.toggle('pressed', engine.state.controls.plunger);
    }
    function clearContacts() { contacts.clear(); held.clear(); engine.releaseControls(); syncPressed(); }
    function updateControls() {
      for (const name of ['left', 'right', 'plunger']) {
        const down = [...contacts.values()].includes(name) || [...held.values()].includes(name);
        engine.control(name, down);
      }
      syncPressed();
    }
    function releasePointer(event) { if (contacts.delete(event.pointerId)) updateControls(); }
    function cancelPointer(event) {
      const name = contacts.get(event.pointerId); if (!contacts.delete(event.pointerId)) return;
      if (![...contacts.values()].includes(name) && ![...held.values()].includes(name)) engine.cancelControl(name);
      updateControls();
    }
    function bindHold(node, nameForEvent) {
      let lastPointer = -Infinity;
      const controlName = event => typeof nameForEvent === 'function' ? nameForEvent(event) : nameForEvent;
      node.addEventListener('pointerdown', event => {
        if (event.button > 0 || engine.state.paused) return;
        event.preventDefault(); win.focus(); canvas.focus({ preventScroll: true }); lastPointer = performance.now();
        contacts.set(event.pointerId, controlName(event));
        try { node.setPointerCapture(event.pointerId); } catch (_) {} updateControls();
      });
      node.addEventListener('lostpointercapture', cancelPointer);
      // Keyboard/accessibility activation may produce click without a pointer
      // stream. Native/desktop clicks that already had DOWN/UP must not fire twice.
      node.addEventListener('click', event => {
        if (event.button > 0 || performance.now() - lastPointer < 700 || engine.state.paused) return;
        const name = controlName(event); engine.control(name, true); engine.control(name, false); syncPressed();
      });
    }
    // DOM-synthetic pointers cannot obtain real capture. Listen at document level
    // as well so an outside release/cancel retires the exact contact that began.
    document.addEventListener('pointerup', releasePointer);
    document.addEventListener('pointercancel', cancelPointer);
    bindHold(launchButton, 'plunger');
    bindHold(canvas, event => { const rect = canvas.getBoundingClientRect(); const x = (event.clientX - rect.left) / rect.width; return x > 0.87 ? 'plunger' : x < 0.5 ? 'left' : 'right'; });
    function keyName(event) { return ({ KeyZ: 'left', ArrowLeft: 'left', Slash: 'right', ArrowRight: 'right', Space: 'plunger' })[event.code] || ({ z: 'left', Z: 'left', '/': 'right', ArrowLeft: 'left', ArrowRight: 'right', ' ': 'plunger', Spacebar: 'plunger' })[event.key]; }
    function keyToken(event) { return event.code || event.key; }
    function keydown(event) {
      if (XP.activeWindow?.id !== 'pinball' || /INPUT|TEXTAREA|SELECT/.test(event.target?.tagName)) return;
      const name = keyName(event);
      if (name) { event.preventDefault(); if (!event.repeat) { held.set(keyToken(event), name); updateControls(); } }
      else if (!event.repeat && (['KeyP', 'F3', 'Pause'].includes(event.code) || ['p', 'P', 'F3', 'Pause'].includes(event.key))) { event.preventDefault(); togglePause(); }
      else if (!event.repeat && (event.code === 'F2' || event.key === 'F2')) { event.preventDefault(); newGame(); }
      else if (!event.repeat && (event.code === 'F4' || event.key === 'F4')) { event.preventDefault(); maximize(); }
      else if (!event.repeat && (['F1', 'F8'].includes(event.code) || ['F1', 'F8'].includes(event.key))) { event.preventDefault(); help(); }
      else if (!event.repeat && (event.code === 'ArrowUp' || event.key === 'ArrowUp')) { event.preventDefault(); engine.nudge(); }
    }
    function keyup(event) { const name = keyName(event); if (name && held.delete(keyToken(event))) { event.preventDefault(); updateControls(); } }
    function blur() { clearContacts(); if (!engine.state.paused && engine.state.phase !== 'over') { engine.pause(true); render(); } }
    function visibility() { if (document.hidden) blur(); }
    document.addEventListener('keydown', keydown); document.addEventListener('keyup', keyup);
    window.addEventListener('blur', blur); document.addEventListener('visibilitychange', visibility);
    let resizeObserver;
    function fitBoard() {
      if (disposed) return;
      const style = getComputedStyle(stage), number = value => parseFloat(value) || 0;
      const height = stage.clientHeight - number(style.paddingTop) - number(style.paddingBottom);
      const width = stage.clientWidth - number(style.paddingLeft) - number(style.paddingRight) - panel.offsetWidth - number(style.columnGap);
      const fittedWidth = Math.max(1, Math.min(width, height * W / H));
      // Keep the actual canvas element at the artwork's aspect ratio. Otherwise
      // flex shrink + object-fit creates internal letterboxing and the plunger
      // hit target drifts away from the painted lane in narrow/tall windows.
      boardBox.style.width = fittedWidth + 'px'; boardBox.style.height = fittedWidth * H / W + 'px';
    }
    function dispose() {
      if (disposed) return; disposed = true; cancelAnimationFrame(raf); resizeObserver?.disconnect(); clearContacts(); sessions.delete(engine);
      document.removeEventListener('keydown', keydown); document.removeEventListener('keyup', keyup); window.removeEventListener('blur', blur); document.removeEventListener('visibilitychange', visibility);
      document.removeEventListener('pointerup', releasePointer); document.removeEventListener('pointercancel', cancelPointer);
      audio.forEach(a => { a.pause(); a.removeAttribute('src'); a.load(); }); audio.clear(); images.forEach(im => { im.onload = null; });
    }
    win = XP.openWindow({ id: 'pinball', title: t('三维弹球 · 太空军校生', '3D Pinball · Space Cadet'), icon: 'pinball', width: 645, height: 608, minWidth: 380, minHeight: 390, content: root, onClose: dispose });
    win.pinball = engine; sessions.add(engine);
    resizeObserver = new ResizeObserver(fitBoard); resizeObserver.observe(stage); resizeObserver.observe(panel); fitBoard();
    const messages = {
      ready: t('准备就绪\n按住空格蓄力，松开发射', 'READY\nHold Space and release'),
      drained: t('失去一球\n准备再次发射', 'BALL LOST\nLaunch the next ball'),
      playing: t('太空军校生\n命中目标积累得分', 'SPACE CADET\nHit targets to score'),
      bumper: t('命中缓冲器！\n连续命中可获得倍数', 'BUMPER HIT!\nChain hits for a multiplier'),
      lane: t('通过通道！\n获得 1,500 分', 'LANE COMPLETE!\n1,500 POINTS'),
      over: t('游戏结束\n按 F2 再来一局', 'GAME OVER\nPress F2 to play again')
    };
    let lastStatus = '';
    function render() {
      if (disposed) return;
      const s = engine.state;
      context.fillStyle = '#000'; context.fillRect(0, 0, W, H);
      const table = images.get(107); if (table?.complete && table.naturalWidth) context.drawImage(table, 0, 0);
      for (const b of data.bumpers) {
        sprite(s.flashes[b.group] > s.time ? b.group + 1 : b.group);
        if (s.flashes[b.group] > s.time) { const p = project(b.x, b.y); context.beginPath(); context.arc(p.x, p.y - 4, 14, 0, Math.PI * 2); context.strokeStyle = '#fff89b'; context.lineWidth = 2; context.stroke(); }
      }
      for (const f of s.flippers) sprite(f.group + Math.round(f.progress * 7));
      const p = project(s.ball.x, s.ball.y), radius = p.scale * s.ball.radius;
      if (s.phase !== 'over') {
        context.fillStyle = 'rgba(0,0,0,.55)'; context.beginPath(); context.ellipse(p.x + 2, p.y + 4, radius, radius * 0.65, 0, 0, 2 * Math.PI); context.fill();
        const sizeId = clamp(Math.round(radius * 2) - 9 + 108, 108, 114), ballImage = images.get(sizeId);
        if (ballImage?.complete && ballImage.naturalWidth) context.drawImage(ballImage, p.x - radius, p.y - radius - 2, radius * 2, radius * 2);
        else { const fill = context.createRadialGradient(p.x - radius / 3, p.y - radius / 3, 0, p.x, p.y, radius); fill.addColorStop(0, '#fff'); fill.addColorStop(0.4, '#eee'); fill.addColorStop(1, '#777'); context.fillStyle = fill; context.beginPath(); context.arc(p.x, p.y, radius, 0, Math.PI * 2); context.fill(); }
      }
      if (s.paused || s.phase === 'over') {
        context.fillStyle = 'rgba(0,0,0,.6)'; context.fillRect(36, 174, 293, 78); context.strokeStyle = '#8c7a9d'; context.strokeRect(36.5, 174.5, 292, 77);
        context.fillStyle = '#ffe87d'; context.font = 'bold 22px sans-serif'; context.textAlign = 'center'; context.fillText(s.paused ? t('已暂停', 'PAUSED') : t('游戏结束', 'GAME OVER'), W / 2, 208);
        context.font = '13px sans-serif'; context.fillText(s.paused ? t('按 P 或暂停按钮继续', 'Press P to resume') : t('按 F2 开始新游戏', 'Press F2 for a new game'), W / 2, 233);
      }
      ballText.textContent = String(s.ballNumber); scoreText.textContent = s.score.toLocaleString('en-US');
      const message = s.paused ? t('已暂停\n按 P 继续', 'PAUSED\nPress P to resume') : messages[s.message];
      if (lastStatus !== message) { messageText.textContent = message; lastStatus = message; }
      high.textContent = t('最高分', 'HIGH SCORE') + '\n' + s.highScore.toLocaleString('en-US'); charge.value = s.charge;
      launchButton.disabled = s.phase !== 'ready' || s.paused; root.dataset.phase = s.phase; root.dataset.paused = String(s.paused);
      buttons.hidden = s.phase !== 'ready';
      status.textContent = s.paused ? t('已暂停', 'Paused') : s.phase === 'ready' ? t('按住右侧发射杆，松开发射', 'Hold the right-hand plunger; release to launch') : t('左侧 / Z：左挡板　右侧 / /：右挡板', 'Left / Z: left flipper    Right / /: right flipper');
    }
    function tick(time) {
      if (disposed || !root.isConnected) { dispose(); return; }
      if (win.minimized) { if (!engine.state.paused) { engine.pause(true); clearContacts(); hiddenPaused = true; } lastTime = 0; }
      else if (hiddenPaused) { hiddenPaused = false; /* explicit resume prevents surprise launches */ }
      if (XP.activeWindow?.id !== 'pinball' && (held.size || contacts.size)) clearContacts();
      if (lastTime && !win.minimized) engine.advance((time - lastTime) / 1000);
      lastTime = time; render(); raf = requestAnimationFrame(tick);
    }
    render(); raf = requestAnimationFrame(tick); return win;
  }
  XP.pinballGame = { launch, createEngine, project, get activeCount() { return sessions.size; } };
})();
