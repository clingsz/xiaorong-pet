'use strict';
const $ = (id) => document.getElementById(id);
const sprite = $('sprite'), petEl = $('pet'), bubble = $('bubble'), btext = $('btext'), panel = $('panel');
const chatBox = $('chat'), msg = $('msg');
const P = window.PetI;
let art = {}, muted = false, typing = { charMs: 36, streamTickMs: 16 };

// ---------- 动画：任意状态、任意帧数；缺的状态按链条退回 ----------
const FALLBACK = { dangle: 'surprised', dizzy: 'surprised', pat: 'happy', shy: 'happy', giggle: 'happy',
  proud: 'happy', excited: 'happy', love: 'shy', thanks: 'happy', awkward: 'shy', shh: 'remind', sleepy: 'yawn', angry: 'urge', worried: 'sad' };
let state = 'idle', frame = 0, animTimer = null, blinkTimer = null;
function framesOf(st) {
  for (let i = 0; i < 5 && st; i++) {
    if (art[st] && art[st].length) return art[st];
    st = FALLBACK[st] || (st === 'idle' ? null : 'idle');
  }
  return art.idle || [];
}
function show(st, i) { const f = framesOf(st); if (f.length) sprite.src = f[i % f.length]; }
// 预先加载所有帧，换帧时不闪
function preload() { for (const fr of Object.values(art)) for (const u of fr) { const im = new Image(); im.src = u; } }
function setState(st) {
  state = st; frame = 0;
  clearInterval(animTimer); clearTimeout(animTimer); clearTimeout(blinkTimer);
  show(st, 0);
  if (st === 'idle') return idleLoop();
  const f = framesOf(st);
  if (st === 'talk' && f.length > 2) return talkLoop(f.length);
  if (f.length > 1) animTimer = setInterval(() => show(st, ++frame), st === 'talk' ? 1000 / 6 : 250);
}
// idle：8 帧时按小剧本走（呼吸为主，隔几秒眨眼，偶尔晃头发）；2 帧时老办法（隔几秒眨一下）
let lastBlink = 0;
function idleLoop() {
  const f = framesOf('idle');
  if (f.length >= 8) {
    const P = window.PetI.IDLE8;
    let seq = [], ms = [];
    const kind = window.PetI.idleNext(performance.now() - lastBlink);
    if (kind === 'blink') { seq = P.blink; ms = P.blinkMs; lastBlink = performance.now(); }
    else if (kind === 'sway') { seq = P.sway; ms = seq.map(() => P.swayMs); }
    else { seq = P.breathe; ms = seq.map(() => P.breatheMs); }
    let k = 0;
    const step = () => {
      if (state !== 'idle') return;
      if (k >= seq.length) return idleLoop();
      show('idle', seq[k]);
      blinkTimer = setTimeout(step, ms[k] || 1);
      k++;
    };
    return step();
  }
  blinkTimer = setTimeout(() => {
    if (state !== 'idle') return;
    if (f.length > 1) { show('idle', 1); setTimeout(() => state === 'idle' && show('idle', 0), 150); }
    idleLoop();
  }, 2500 + Math.random() * 3000);
}
// talk：嘴型不规则地换
function talkLoop(n) {
  let prev = 0;
  const step = () => {
    if (state !== 'talk') return;
    const t = window.PetI.talkNext(prev, n);
    prev = t.frame; show('talk', t.frame);
    animTimer = setTimeout(step, t.ms);
  };
  step();
}
const restState = () => (held || swinging ? 'dangle' : 'idle');

// ---------- 叮咚：WebAudio 合成 ----------
let ac = null;
function chime() {
  if (muted) return;
  ac = ac || new AudioContext();
  const t0 = ac.currentTime;
  [[880, 0], [1318.5, 0.16]].forEach(([hz, dt]) => {
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = 'sine'; o.frequency.value = hz;
    g.gain.setValueAtTime(0, t0 + dt);
    g.gain.linearRampToValueAtTime(0.12, t0 + dt + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dt + 0.9);
    o.connect(g).connect(ac.destination); o.start(t0 + dt); o.stop(t0 + dt + 1);
  });
}

// ---------- 说话：先做动作，再一边打字一边张嘴 ----------
let sayTimers = [], closeTimer = null;
function clearSay() {
  sayTimers.forEach((t) => { clearTimeout(t); clearInterval(t); }); sayTimers = [];
  clearTimeout(closeTimer); stopTyper(); chatMode = false;
}
function closeBubble() { clearSay(); bubble.classList.add('hidden'); setState(restState()); }
function closeLater(sec) { clearTimeout(closeTimer); closeTimer = setTimeout(closeBubble, sec * 1000); }
function say(d) {
  clearSay();
  if (d.chime) chime();
  if (!held && !swinging) { petEl.classList.remove('pop', 'bob'); void petEl.offsetWidth; petEl.classList.add(d.popout ? 'pop' : 'bob'); }
  const st = d.state || 'wave';
  setState(held ? 'dangle' : st);
  btext.textContent = '';
  bubble.classList.remove('hidden');
  const chars = [...d.text];
  const lead = d.lead == null ? 900 : d.lead;
  sayTimers.push(setTimeout(() => {
    if (!held) setState('talk');
    let i = 0;
    const typer = setInterval(() => {
      btext.textContent += chars[i++] || '';
      if (i >= chars.length) { clearInterval(typer); if (!held) setState(st); }
    }, typing.charMs);
    sayTimers.push(typer);
  }, lead));
  closeLater(lead / 1000 + chars.length * typing.charMs / 1000 + (d.seconds || 8));
}
bubble.addEventListener('click', closeBubble);

// ---------- 聊天：输入框 + 一边收一边打字 ----------
let chatMode = false, queue = [], streamDone = false, typer = null, idleTimer = null;
function stopTyper() { clearInterval(typer); typer = null; queue = []; }
function bumpIdle() {
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => { if (!msg.value.trim() && !msg.disabled && menuEl.classList.contains('hidden')) hideChat(); else bumpIdle(); }, 20000);
}
function openChat() {
  chatBox.classList.remove('hidden');
  window.pet.focusMe();
  setTimeout(() => msg.focus(), 50);
  bumpIdle();
}
function hideChat() { closeMenu(false); chatBox.classList.add('hidden'); clearTimeout(idleTimer); msg.blur(); }
msg.addEventListener('input', bumpIdle);
msg.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { if (!menuEl.classList.contains('hidden')) closeMenu(true); else hideChat(); return; }
  if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) { // 中文输入法选字时的回车不算
    const v = msg.value.trim();
    if (!v || msg.disabled) return;
    msg.value = ''; msg.disabled = true;
    window.pet.chatSend(v);
    bumpIdle();
  }
});
// ---------- ⋯ 菜单：所有入口收在这里 ----------
const menuEl = $('menu'), mrows = $('mrows'), mkeys = $('mkeys');
function setSideOf(el, side) { el.classList.toggle('side-left', side !== 'right'); el.classList.toggle('side-right', side === 'right'); }
function renderMenu() {
  mrows.innerHTML = '';
  for (const r of window.PetMenu.menuRows(muted)) {
    const b = document.createElement('button');
    b.className = 'mrow'; b.dataset.id = r.id;
    b.innerHTML = '<span class="e"></span><span class="l"></span>';
    b.querySelector('.e').textContent = r.emoji; b.querySelector('.l').textContent = r.label;
    b.addEventListener('click', () => menuPick(r.id));
    mrows.appendChild(b);
  }
}
async function showKeys() {
  const rows = window.PetMenu.keyRows(await window.pet.hotkeys());
  mkeys.innerHTML = '';
  const back = document.createElement('button');
  back.className = 'mrow'; back.innerHTML = '<span class="e">‹</span><span class="l">快捷键</span>';
  back.addEventListener('click', () => { mkeys.classList.add('hidden'); mrows.classList.remove('hidden'); mrows.querySelector('button').focus(); });
  mkeys.appendChild(back);
  for (const r of rows) {
    const d = document.createElement('div'); d.className = 'mkey';
    d.innerHTML = '<span></span><b></b>'; d.firstChild.textContent = r.label; d.lastChild.textContent = r.keys;
    mkeys.appendChild(d);
  }
  mrows.classList.add('hidden'); mkeys.classList.remove('hidden'); back.focus();
}
async function openMenu() {
  if (!panel.classList.contains('hidden')) togglePanel();
  if (!hist.classList.contains('hidden')) toggleHistory();
  renderMenu();
  mkeys.classList.add('hidden'); mrows.classList.remove('hidden');
  const t = await window.pet.today();
  setSideOf(menuEl, t.side);
  menuEl.classList.remove('hidden');
  bumpIdle();
  const first = mrows.querySelector('button'); if (first) first.focus();
}
function closeMenu(refocus) {
  if (menuEl.classList.contains('hidden')) return;
  menuEl.classList.add('hidden');
  if (refocus && !chatBox.classList.contains('hidden')) msg.focus(); // 关了菜单，光标回到输入框
}
function menuPick(id) {
  if (id === 'keys') return showKeys();
  closeMenu(true);
  if (id === 'panel') window.pet.togglePanel();
  else if (id === 'history') window.pet.toggleHistory();
  else if (id === 'mute') { muted = !muted; window.pet.setMuted(muted); }
  else window.pet.menuAction(id);
}
$('more').addEventListener('click', () => { if (menuEl.classList.contains('hidden')) openMenu(); else closeMenu(true); });
menuEl.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { e.stopPropagation(); closeMenu(true); }
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { // 上下键在几行之间走
    const bs = [...menuEl.querySelectorAll('button')].filter((b) => b.offsetParent);
    const i = bs.indexOf(document.activeElement);
    const nx = bs[(i + (e.key === 'ArrowDown' ? 1 : -1) + bs.length) % bs.length]; if (nx) { nx.focus(); e.preventDefault(); }
  }
});
// 点到别处（窗口失去焦点）或点了窗口里菜单以外的地方，就收起
window.addEventListener('blur', () => closeMenu(false));
document.addEventListener('mousedown', (e) => { if (!menuEl.contains(e.target) && e.target !== $('more')) closeMenu(false); });
function startTyper() {
  if (typer) return;
  typer = setInterval(() => {
    if (queue.length) {
      if (state !== 'talk' && !held) setState('talk');
      btext.textContent += queue.splice(0, Math.max(1, Math.ceil(queue.length / 4))).join(''); // 来多少显示多少，只轻轻抹平
      bubble.scrollTop = bubble.scrollHeight;
    } else if (streamDone) {
      clearInterval(typer); typer = null;
      if (!held) setState('happy');
      setTimeout(() => { if (state === 'happy' && chatMode) setState('idle'); }, 1500);
      closeLater(Math.max(8, [...btext.textContent].length / 5));
    } else if (state === 'talk' && !held) setState('listen');
  }, typing.streamTickMs);
}
window.pet.on('chat-think', () => {
  clearSay(); chatMode = true; streamDone = false; gotText = false;
  setState('think');
  btext.textContent = '嗯…让我想想';
  bubble.classList.remove('hidden');
});
let gotText = false;
// 别的会话发来消息：她跳出来，接着把回的话打出来
window.pet.on('inbox-start', (d) => {
  clearSay(); chatMode = true; streamDone = false; gotText = true;
  if (d && d.chime) chime();
  if (!held && !swinging) { petEl.classList.remove('pop', 'bob'); void petEl.offsetWidth; petEl.classList.add('pop'); }
  setState(held ? 'dangle' : 'wave');
  btext.textContent = '';
  bubble.classList.remove('hidden');
});
window.pet.on('chat-text', (t) => {
  if (!chatMode) return;
  if (!gotText) { gotText = true; btext.textContent = ''; }
  queue.push(...t);
  startTyper();
});
window.pet.on('chat-done', () => {
  msg.disabled = false;
  if (!chatMode) return;
  streamDone = true; startTyper();
  if (!chatBox.classList.contains('hidden')) msg.focus();
});
let errFlip = false;
window.pet.on('chat-error', (text) => {
  msg.disabled = false;
  clearSay();
  errFlip = !errFlip;
  setState(errFlip ? 'worried' : 'sad'); // 连不上：担心和难过轮着来
  btext.textContent = text;
  bubble.classList.remove('hidden');
  closeLater(6);
});

// ---------- 面板 ----------
async function renderPanel() {
  const t = await window.pet.today();
  $('clock').textContent = '今晚 · ' + t.clock;
  $('wxline').textContent = t.weather ? `${t.weather.emoji} ${t.weather.temp}° ${t.weather.text} · ${t.weather.summary}` : '';
  panel.classList.toggle('side-left', t.side !== 'right');
  panel.classList.toggle('side-right', t.side === 'right');
  $('list').innerHTML = '';
  t.slots.forEach((s, i) => {
    const el = document.createElement('div');
    el.className = 'slot' + (i === t.current ? ' now' : (t.current >= 0 && i < t.current ? ' past' : ''));
    el.style.setProperty('--c', s.color || '#fff');
    el.title = s.note || '';
    const left = i === t.current ? `<span class="left">还剩 ${t.minutesLeft} 分</span>` : '';
    el.innerHTML = `<span class="f"></span><span class="t">${s.start}</span><span class="n"></span>${left}`;
    el.querySelector('.f').textContent = s.face || '';
    el.querySelector('.n').textContent = s.name;
    $('list').appendChild(el);
  });
}
let panelTimer = null;
function togglePanel(side) {
  if (side) { panel.classList.toggle('side-left', side !== 'right'); panel.classList.toggle('side-right', side === 'right'); }
  if (panel.classList.toggle('hidden')) { clearInterval(panelTimer); return; }
  if (typeof hist !== 'undefined' && !hist.classList.contains('hidden')) toggleHistory();
  closeMenu(false);
  renderPanel(); panelTimer = setInterval(renderPanel, 20000);
}

// ---------- 聊天记录（只读） ----------
const hist = $('history'), hlist = $('hlist');
let histTimer = null, histMtime = 0;
const pad2 = (n) => String(n).padStart(2, '0');
function setSide(el, side) { el.classList.toggle('side-left', side !== 'right'); el.classList.toggle('side-right', side === 'right'); }
async function renderHistory(force) {
  const r = await window.pet.history(force ? 0 : histMtime);
  setSide(hist, r.side);
  if (r.same) return;
  histMtime = r.mtime;
  const atBottom = force || hlist.scrollHeight - hlist.scrollTop - hlist.clientHeight < 40;
  hlist.innerHTML = '';
  if (!r.items.length) { hlist.innerHTML = '<div class="hday">还没有聊过天哦</div>'; return; }
  const face = (framesOf('idle')[0]) || '';
  let lastDay = '';
  for (const it of r.items) {
    const d = new Date(it.time);
    const ok = !isNaN(d);
    const day = ok ? `${d.getMonth() + 1}月${d.getDate()}日 周${'日一二三四五六'[d.getDay()]}` : '';
    if (day && day !== lastDay) { const h = document.createElement('div'); h.className = 'hday'; h.textContent = day; hlist.appendChild(h); lastDay = day; }
    const row = document.createElement('div');
    row.className = 'hrow ' + (it.kind === 'user' ? 'me' : it.kind);
    const msgEl = document.createElement('div'); msgEl.className = 'hmsg';
    if (it.kind === 'peer' || it.kind === 'sent') {
      const lab = document.createElement('span'); lab.className = 'hlabel';
      lab.textContent = it.kind === 'peer' ? '来自 ' + it.who : '她发给 ' + it.who;
      msgEl.appendChild(lab);
    }
    msgEl.appendChild(document.createTextNode(it.text));
    const tm = document.createElement('span'); tm.className = 'htime'; tm.textContent = ok ? `${pad2(d.getHours())}:${pad2(d.getMinutes())}` : '';
    if (it.kind === 'user') { row.append(tm, msgEl); }
    else { const f = document.createElement('div'); f.className = 'hface'; if (face) f.style.backgroundImage = `url("${face}")`; row.append(f, msgEl, tm); }
    hlist.appendChild(row);
  }
  if (atBottom) hlist.scrollTop = hlist.scrollHeight;
}
function toggleHistory(side) {
  if (side) setSide(hist, side);
  if (hist.classList.toggle('hidden')) { clearInterval(histTimer); return; }
  if (!panel.classList.contains('hidden')) togglePanel(); // 两个面板一个位置，只开一个
  window.pet.focusMe();
  closeMenu(false);
  renderHistory(true); histTimer = setInterval(() => renderHistory(false), 3000);
}
$('hclose').addEventListener('click', () => toggleHistory());
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !hist.classList.contains('hidden')) toggleHistory(); });
window.pet.on('toggle-history', toggleHistory);

// ---------- 点击穿透：只有她、气泡、输入框、面板接鼠标 ----------
let interactive = false;
function setInteractive(on) { if (on !== interactive) { interactive = on; window.pet.mouse(on); } }
window.addEventListener('mousemove', (e) => {
  if (held) return;
  const el = document.elementFromPoint(e.clientX, e.clientY);
  setInteractive(!!(el && el.closest('.hit')));
});
document.addEventListener('mouseleave', () => { if (!held) setInteractive(false); });

// ---------- 拖起来：从抓的地方吊着，像钟摆一样晃 ----------
let start = null, moved = false, held = false, swinging = false;
let sw = { angle: 0, vel: 0 }, vx = 0, lastMove = null, maxAbs = 0, lastFrame = 0;
function swingLoop(ts) {
  const dt = Math.min(0.05, (ts - (lastFrame || ts)) / 1000) || 1 / 60;
  lastFrame = ts;
  if (held && lastMove && performance.now() - lastMove.t > 60) vx *= 0.8; // 手停了，速度慢慢归零
  const target = held ? P.swingTarget(vx) : 0;
  sw = P.swingStep(sw, target, dt);
  sw.angle = Math.max(-35, Math.min(35, sw.angle));
  maxAbs = Math.max(maxAbs, Math.abs(sw.angle));
  petEl.style.transform = `rotate(${sw.angle.toFixed(2)}deg)`;
  if (!held && Math.abs(sw.angle) < 0.3 && Math.abs(sw.vel) < 2) {
    swinging = false; petEl.style.transform = ''; lastFrame = 0;
    if (state === 'dangle') setState('idle');
    window.pet.swingDone(maxAbs > 18);
    return;
  }
  requestAnimationFrame(swingLoop);
}
petEl.addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return;
  start = { x: e.screenX, y: e.screenY }; moved = false;
  const r = petEl.getBoundingClientRect();
  petEl.style.transformOrigin = `${e.clientX - r.left}px ${e.clientY - r.top}px`;
  petEl.setPointerCapture(e.pointerId);
  setInteractive(true);
  window.pet.dragStart();
});
petEl.addEventListener('pointermove', (e) => {
  if (!start) return;
  const dx = e.screenX - start.x, dy = e.screenY - start.y;
  if (!moved && Math.hypot(dx, dy) > 4) {
    moved = true; held = true; maxAbs = 0; vx = 0;
    petEl.classList.remove('pop', 'bob');
    setState('dangle');
    if (!swinging) { swinging = true; requestAnimationFrame(swingLoop); }
  }
  if (!moved) return;
  const t = performance.now();
  if (lastMove) { const inst = (e.screenX - lastMove.x) / Math.max(1, t - lastMove.t) * 1000; vx = vx * 0.6 + inst * 0.4; }
  lastMove = { x: e.screenX, t };
  window.pet.dragMove(dx, dy);
});
petEl.addEventListener('pointerup', () => {
  if (!start) return;
  start = null; lastMove = null;
  if (held) { held = false; window.pet.dragEnd(); }  // 松手：在主进程里检查出界弹回，这边继续晃到停
  else { window.pet.dragEnd(); window.pet.click(); }
});

// ---------- 和主进程连起来 ----------
window.pet.on('say', say);
window.pet.on('toggle-panel', togglePanel);
window.pet.on('open-chat', openChat);
window.pet.on('muted', (m) => { muted = m; if (!menuEl.classList.contains('hidden')) renderMenu(); });
// 相册里点了「让她做这个」：做几秒再回去
window.pet.on('play-state', (d) => {
  if (held || swinging || chatMode) return;
  petEl.classList.remove('pop', 'bob'); void petEl.offsetWidth; petEl.classList.add('bob');
  setState(d.state);
  clearTimeout(window.__playT); window.__playT = setTimeout(() => { if (state === d.state) setState('idle'); }, (d.seconds || 3) * 1000);
});
window.pet.init().then((d) => {
  art = d.art; muted = d.muted; typing = d.typing || typing; preload();
  const { W, H, PET } = d.layout, s = document.documentElement.style;
  s.setProperty('--petL', PET.left + 'px'); s.setProperty('--petT', PET.top + 'px'); s.setProperty('--petS', PET.size + 'px');
  s.setProperty('--stackR', (W - PET.left - PET.size) + 'px'); s.setProperty('--stackB', (H - PET.top + 6) + 'px');
  s.setProperty('--panelB', (H - PET.top - PET.size) + 'px'); s.setProperty('--sideL', (W - (PET.left - (d.layout.LEFT_GAP || 90))) + 'px'); s.setProperty('--sideR', (PET.left + PET.size + 10) + 'px');
  setState('idle');
});
