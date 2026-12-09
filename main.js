'use strict';
const { app, BrowserWindow, ipcMain, globalShortcut, screen, Tray, Menu, nativeImage } = require('electron');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const S = require('./schedule.js');
const I = require('./interact.js');
const C = require('./chat.js');

// 打包后的 .app 会优先读源码目录里的 schedule.json 和 art（改了不用重新打包）
function baseDir() {
  try {
    const src = fs.readFileSync(path.join(__dirname, 'srcdir.txt'), 'utf8').trim();
    if (src && fs.existsSync(path.join(src, 'main.js'))) return src;
  } catch (_) {}
  return __dirname;
}
const BASE = baseDir();
const ART = process.env.PET_ART_DIR || path.join(BASE, 'art');
const CFG_FILE = S.configFile(BASE);
const OWN_CFG = path.join(BASE, 'schedule.json'); // 自己的配置（不进 git）
// 格子来自共用的 plan/evening.js，台词等来自 schedule.json；文件一改就重新读
let cfg = S.loadConfig(CFG_FILE);
function reloadConfig() {
  try { cfg = S.loadConfig(CFG_FILE); console.log('[pet] 重新读了安排，', cfg.slots.length, '格'); }
  catch (e) { console.error('[pet] 安排文件读不了，先用旧的：', e.message); }
}
for (const f of [CFG_FILE, cfg.planPath || S.DEFAULT_PLAN]) fs.watchFile(f, { interval: 5000 }, reloadConfig);
const chatCfg = Object.assign({ cwd: path.dirname(BASE), claudePath: path.join(require('os').homedir(), '.local/bin/claude'), timeoutSeconds: 60 }, cfg.chat || {});
if (!chatCfg.sessionId) { // 第一次：生成一个会话 ID 写回配置（只写 schedule.json 自己的内容）
  chatCfg.sessionId = crypto.randomUUID();
  try {
    const pet = JSON.parse(fs.readFileSync(CFG_FILE, 'utf8'));
    pet.chat = Object.assign(pet.chat || {}, { sessionId: chatCfg.sessionId });
    if (!process.env.PET_SELFTEST) fs.writeFileSync(OWN_CFG, JSON.stringify(pet, null, 2) + '\n'); // 写到 schedule.json，不动示例
  } catch (e) { console.error(e); }
}
if (process.env.PET_CHAT_SESSION) chatCfg.sessionId = process.env.PET_CHAT_SESSION; // 测试用的临时会话

// 时间（可用 PET_FAKE_TIME 假装成别的时间）
const offset = S.fakeOffset(process.env.PET_FAKE_TIME);
if (process.env.PET_FAKE_TIME) console.log('[pet] 假时间模式：', process.env.PET_FAKE_TIME);
const now = () => new Date(Date.now() + offset);

// 记住的状态（PET_USER_DATA 可换个地方存，测试用）
// 记忆一直放在老地方 ~/Library/Application Support/小秘书（改名小绒后也不丢）
app.setPath('userData', process.env.PET_USER_DATA || path.join(app.getPath('appData'), '小秘书'));
const STORE = path.join(app.getPath('userData'), 'pet-state.json');
let store = { hidden: false, muted: false, pos: null, layout: 4, lastGreet: '', praised: '', chatCreated: '' };
try { Object.assign(store, JSON.parse(fs.readFileSync(STORE, 'utf8'))); } catch (_) {}
if (store.layout === 2 && store.pos) { store.pos.x -= 110; store.layout = 3; } // 窗口变宽了，她在屏幕上的位置不变
if (store.layout === 3 && store.pos) { store.pos.x -= 100; store.layout = 4; } // 窗口又变宽了（两边留出面板和菜单的位置）
if (store.layout !== 4) { store.pos = null; store.layout = 4; } // 更老的布局，旧位置不要了
const save = () => { try { fs.writeFileSync(STORE, JSON.stringify(store, null, 1)); } catch (e) { console.error(e); } };

// 窗口很大且透明（点击会穿透），她在中间偏下，四周留空给摆动、气泡和面板
// 窗口里怎么摆（都是窗口里的像素）：
//   她：x 540–740，y 370–570。气泡 + 输入框：右边对齐她的右边，最宽 280（x 460–740），在她头上（y 56–364）。
//   面板 / ⋯ 菜单：放在她的一侧，底边对齐她的底边。左侧那一列右边到 x 450（不碰气泡），右侧那一列从 x 750 开始（气泡不会往右伸）。
//   最宽的面板（聊天记录）420：左侧 30–450，右侧 750–1170，都在窗口里。
const W = 1280, H = 600, PET = { left: 540, top: 370, size: 200 };
const PANEL_W = 430; // 两个面板里最宽的（聊天记录 420）
const LEFT_GAP = 90;  // 左侧面板离她左边的距离（让出气泡往左伸的地方）
let win, tray;

function artManifest() {
  const out = {};
  if (!fs.existsSync(ART)) return out;
  for (const st of fs.readdirSync(ART)) {
    const dir = path.join(ART, st);
    if (!fs.statSync(dir).isDirectory()) continue;
    const frames = fs.readdirSync(dir).filter((f) => /\.png$/i.test(f)).sort()
      .map((f) => 'file://' + encodeURI(path.join(dir, f)));
    if (frames.length) out[st] = frames;
  }
  return out;
}

function petRect(pos) {
  const [x, y] = pos ? [pos.x, pos.y] : win.getPosition();
  return { x: x + PET.left, y: y + PET.top, width: PET.size, height: PET.size };
}

function defaultPos() {
  const wa = screen.getPrimaryDisplay().workArea;
  return { x: wa.x + wa.width - 8 - PET.left - PET.size, y: wa.y + wa.height - PET.top - PET.size };
}

// 出界了就弹回来（ease-out-back，约 420ms）
let bounceTimer = null;
function bounceInside(animate = true) {
  if (!win || win.isDestroyed()) return;
  const r = petRect();
  const wa = screen.getDisplayMatching(r).workArea;
  const { dx, dy } = I.clampDelta(r, wa);
  const [x0, y0] = win.getPosition();
  const done = () => { const [x, y] = win.getPosition(); store.pos = { x, y }; save(); };
  if (!dx && !dy) return done();
  clearInterval(bounceTimer);
  if (!animate) { win.setPosition(x0 + dx, y0 + dy); return done(); }
  const t0 = Date.now(), dur = 420;
  bounceTimer = setInterval(() => {
    const t = Math.min(1, (Date.now() - t0) / dur), k = I.easeOutBack(t);
    win.setPosition(Math.round(x0 + dx * k), Math.round(y0 + dy * k));
    if (t >= 1) { clearInterval(bounceTimer); done(); }
  }, 16);
}

function createWindow() {
  const p = store.pos || defaultPos();
  win = new BrowserWindow({
    x: p.x, y: p.y, width: W, height: H,
    transparent: true, frame: false, resizable: false, hasShadow: false, enableLargerThanScreen: true,
    alwaysOnTop: true, skipTaskbar: true, focusable: true, show: false,
    backgroundColor: '#00000000',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true },
  });
  win.setAlwaysOnTop(true, 'floating');
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  win.setIgnoreMouseEvents(true, { forward: true });
  win.webContents.on('console-message', (e) => { if (e.level === 'warning' || e.level === 'error') console.log('[页面]', e.message); });
  win.webContents.on('preload-error', (_e, p, err) => console.error('[preload 出错]', err));
  win.loadFile(path.join(__dirname, 'index.html'));
  win.once('ready-to-show', () => { bounceInside(false); if (!store.hidden) win.showInactive(); });
}

function send(ch, data) { if (win && !win.isDestroyed()) win.webContents.send(ch, data); }

function setHidden(h) {
  store.hidden = h; save();
  if (h) win.hide(); else win.showInactive();
  refreshTray();
}

function setMuted(m) { store.muted = m; save(); send('muted', m); refreshTray(); }

function panelSide() {
  const r = petRect();
  const wa = screen.getDisplayMatching(r).workArea;
  return r.x - wa.x >= PANEL_W + LEFT_GAP + 12 ? 'left' : 'right';
}

function togglePanel() { if (store.hidden) setHidden(false); send('toggle-panel', panelSide()); }

// ---------- 天气（Open-Meteo，城市级坐标，不带任何个人信息） ----------
const W_ = require('./weather.js');
const wxCfg = () => Object.assign({ enabled: true, lat: 47.61, lon: -122.33, name: 'Seattle', tz: 'America/Los_Angeles', everyMinutes: 60 }, cfg.weather);
const WX_CACHE = path.join(app.getPath('userData'), 'weather.json');
const WX_DIR = (cfg.weather && cfg.weather.dir) || path.join(app.getPath('userData'), 'weather');
let wx = null;
try { wx = JSON.parse(fs.readFileSync(WX_CACHE, 'utf8')); } catch (_) {}
async function fetchWeather() {
  const c = wxCfg();
  if (!c.enabled) return;
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), 15000);
  try {
    const r = await fetch(W_.buildUrl(c.lat, c.lon, c.tz), { headers: { 'User-Agent': 'weather-client/1.0' }, signal: ac.signal });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const w = W_.parse(await r.json());
    if (!w.days.length || w.now.temp == null) throw new Error('数据不全');
    wx = w;
    const n = new Date(); // 天气按真实时间记
    fs.writeFileSync(WX_CACHE, JSON.stringify(w));
    if (!process.env.PET_SELFTEST) {
      fs.mkdirSync(WX_DIR, { recursive: true });
      fs.appendFileSync(path.join(WX_DIR, W_.dateKey(n) + '.jsonl'), W_.logLine(w, n));
      fs.writeFileSync(path.join(WX_DIR, 'today.md'), W_.todayMd(w, n, c.name + ' '));
    }
    console.log('[天气]', W_.contextLine(w, n, c.name + ' '));
  } catch (e) {
    console.log('[天气] 这次没拿到，用上次的：', e.message); // 不打扰
  } finally { clearTimeout(timer); }
}
const wxLine = () => (wx ? W_.contextLine(wx, now(), wxCfg().name + ' ') : '');
const wxTags = () => W_.tags(wx);

function todayInfo() {
  const n = now();
  const cur = S.currentSlot(cfg, n);
  return {
    slots: S.slotsFor(cfg, n).map((s) => ({ start: s.start, end: s.end, name: s.name, note: s.note, face: s.face, color: s.color })),
    current: cur ? cur.index : -1,
    minutesLeft: cur ? cur.minutesLeft : 0,
    clock: n.toTimeString().slice(0, 5),
    muted: store.muted,
    side: panelSide(),
    weather: wx ? { emoji: wx.now.emoji, temp: Math.round(wx.now.temp), text: wx.now.text, summary: W_.summary(wx, now()) } : null,
  };
}

function toSpeaker() {} // 外接屏幕推送：公开版不带

function say(speech, opts = {}) {
  if (ex) return exShow(speech.text); // 陪练时说的话放到全屏的大气泡里
  if (sc) return scLine(speech.text);  // 看场景时也一样
  if (store.hidden) return; // 藏起来的时候不打扰
  toSpeaker({ state: speech.state, say: speech.text, seconds: (opts.seconds || cfg.bubbleSeconds || 8) + 2 });
  send('say', Object.assign({ seconds: cfg.bubbleSeconds || 8, chime: true }, speech, opts));
}

// 每秒看一眼有没有到点
let last = now();
function tick() {
  const n = now();
  // 睡眠唤醒等大跳跃：只补最近 90 秒内的事件
  const from = new Date(Math.max(+last, +n - 90 * 1000));
  for (const ev of S.eventsBetween(cfg, from, n)) {
    const sp = S.speechFor(cfg, ev);
    console.log('[pet]', ev.type, ev.slot.name, sp.text);
    if (ev.type === 'start' && ev.slot.scene && !ex && !sc) { openScene({ name: ev.slot.scene, line: sp.text, seconds: (cfg.scene || {}).popSeconds || 10, chime: true }); continue; }
    if (E.shouldStart(ev) && !ex) { startExercise({ endAt: +ev.at + (ev.slot.endMin - ev.slot.startMin) * 60000, slot: ev.slot.name }); continue; }
    // 晚上第一次跳出来（20:30 或 21:00 那格）顺便说一句天气，一晚一次
    if (ev.type === 'start' && ev.index <= 1 && wx && store.wxSaid !== S.dateKey(n)) {
      store.wxSaid = S.dateKey(n); save();
      sp.text += ' ' + W_.eveningLine(wx, n);
    }
    say(sp, { popout: ev.type === 'start' });
  }
  last = n;
  // 晚上安排时段里，一小时内要下雨 / 下雪：轻轻提醒一次
  if (wx && n.getSeconds() === 0 && S.currentSlot(cfg, n) && store.rainWarned !== S.dateKey(n)) {
    const soon = W_.rainSoon(wx, n);
    if (soon) { store.rainWarned = S.dateKey(n); save(); say({ state: 'remind', text: W_.rainSoonLine(soon.kind) }); }
  }
  if (ex) exTick();
}

function greetIfFirst() {
  const n = now();
  const key = S.dateKey(n);
  if (S.currentSlot(cfg, n) && store.lastGreet !== key) {
    store.lastGreet = key; save();
    say({ state: 'surprised', text: '咦，你来啦～今晚也一起加油吧' }, { popout: true });
  }
}

// ---------- 点她：随机反应 / 连点头晕 / 刚做完一段就夸 ----------
const clicks = I.clickTracker(4, 2000);
let lastReaction = '', dizzyUntil = 0;
function onPetClick() {
  const n = now();
  if (Date.now() < dizzyUntil) return; // 晕着呢，先缓一下
  if (clicks.click(Date.now())) { // 连点：一半头晕，一半生气
    dizzyUntil = Date.now() + 1500;
    if (Math.random() < 0.5) say({ state: 'dizzy', text: S.pick(cfg.dizzyLines || ['头晕了…']) }, { chime: false, lead: 300, seconds: 4 });
    else say({ state: 'angry', text: S.pick(cfg.angryLines || ['不要一直戳啦！']) }, { chime: false, lead: 300, seconds: 4 });
    return;
  }
  const cur = S.currentSlot(cfg, n);
  const done = S.justFinished(cfg, n);
  const key = S.dateKey(n) + ' ' + (done ? done.name : '');
  let speech;
  if (done && store.praised !== key) {
    store.praised = key; save();
    speech = { state: 'thanks', text: S.pick(['做完「' + done.name + '」啦，好棒！', '「' + done.name + '」辛苦啦～', '真厉害，又完成一段！']) };
  } else {
    const pool = Object.assign({}, cfg.reactions || { happy: ['嘿嘿'] });
    if (!cur && cfg.reactionsOffHours) Object.assign(pool, cfg.reactionsOffHours);
    const name = I.pickReaction(Object.keys(pool), lastReaction, Math.random, I.reactionWeights(n.getHours(), cfg.reactionWeights));
    lastReaction = name;
    const text = S.pick(pool[name])
      .replace('{slot}', cur ? cur.slot.name : '')
      .replace('{left}', cur ? cur.minutesLeft : '');
    speech = { state: name, text };
  }
  say(speech, { chime: false, lead: 400, seconds: 6 });
  send('open-chat');
}

// ---------- 聊天：一个一直开着的 Claude Code 会话（别的会话也能给她发消息） ----------
function persona() {
  const n = now();
  const list = S.slotsFor(cfg, n).map((s) => `${s.start}-${s.end} ${s.name}（${s.note}）`).join('；');
  return [
    '你是「小绒」，他的小秘书，一个住在他电脑桌面右下角的温柔、有点害羞的动漫女孩。你自称小绒。',
    '你回他的话只用简单的大白话中文，每次 1 到 3 句，短一点，暖一点，可以带一点点可爱的语气词，但不要用表情符号刷屏。',
    '你从不唠叨、不催、不说教。他问什么就好好答；不知道就说不知道。',
    '你只聊天和传话：可以读文件，不改任何文件，不执行命令。',
    `他今晚的安排（当地时间）：${list}。`,
    '他从聊天框发的消息，开头括号里是现在的时间和所在时段，供你参考，不用复述。',
    '别的 Claude 会话可能会给你发消息；收到了就简短回应，需要的话用 SendMessage 回给对方。',
    '他让你去问别的会话时，先用 ListAgents 看准确的会话名字，再用 SendMessage 发过去，然后简短告诉他你发了什么。',
    '你说的每句话都会出现在他桌面的气泡里，所以就算是给自己记一笔，也要短。',
  ].join('\n');
}
function prefix() {
  const n = now();
  const cur = S.currentSlot(cfg, n);
  const wd = '日一二三四五六'[n.getDay()];
  const where = cur ? `正在「${cur.slot.name}」，还剩 ${cur.minutesLeft} 分钟` : '不在晚间安排时段';
  const w = wxLine();
  return `（现在 周${wd} ${n.toTimeString().slice(0, 5)}，${where}${w ? '；' + w : ''}）\n`;
}
const PID_FILE = path.join(app.getPath('userData'), 'claude-child.pid');
let live = null, chatT0 = 0;
function startLive() {
  if (C.killStale(PID_FILE, chatCfg.sessionId)) console.log('[chat] 关掉了上次没关的子进程');
  live = new C.LiveChat({
    bin: chatCfg.claudePath, cwd: chatCfg.cwd, sessionId: chatCfg.sessionId, name: chatCfg.name || '小绒',
    model: chatCfg.model, persona, env: C.childEnv(), firstTag: '【小绒】', pidFile: PID_FILE,
    timeoutMs: (chatCfg.timeoutSeconds || 60) * 1000,
  });
  live.on('status', (s, info) => console.log('[chat] 子进程', s, info));
  live.on('turn-start', (source) => {
    if (source === 'coach' || source === 'scene') return;
    if (source === 'inbox') { // 别的会话发来的：跳出来让他看到
      console.log('[chat] 收到别处的消息');
      if (!store.hidden) send('inbox-start', { chime: !store.muted });
    } else console.log('[chat] 第一个字用时', Date.now() - chatT0, 'ms');
  });
  live.on('text', (t, source) => { if (source === 'chat' || source === 'inbox') send('chat-text', t); });
  live.on('turn-end', (source, r) => {
    console.log('[chat] 这一轮完了', source, Date.now() - chatT0, 'ms：', (r.text || '').slice(0, 120));
    if (source === 'coach') return exReply(r.text);
    if (source === 'scene') return scReply(r.text);
    if (source === 'inbox' && ex) exShow(r.text);
    else if (!store.hidden && r.text) toSpeaker({ state: 'happy', say: r.text, seconds: 15 }); // 气泡里那段（音箱上最多 120 字）
    send('chat-done');
  });
  live.on('chat-error', (why, source) => {
    console.error('[chat] 出错：', why, source || '');
    if (source === 'coach') return exFail();
    if (source === 'scene') return scFail();
    toSpeaker({ state: 'sad', say: '我现在连不上…等会儿再试试', seconds: 6 });
    send('chat-error', '我现在连不上…等会儿再试试');
  });
  live.start();
}
function chatSend(text) {
  text = String(text || '').trim();
  if (!text) return;
  if (!live) startLive();
  chatT0 = Date.now();
  const r = live.send(prefix() + text);
  console.log('[chat] 发送', r, text);
  if (r === 'ok') { send('chat-think'); toSpeaker({ state: 'think', say: '嗯…让我想想', seconds: 60 }); }
  else if (r === 'down') send('chat-error', '我现在连不上…等会儿再试试');
  else send('chat-done'); // 忙着呢：只把输入框放开
}
Object.defineProperty(global, 'chatBusy', { get: () => !!(live && live.busy) }); // 自检用

// ---------- 陪练模式：全屏陪着锻炼 ----------
const E = require('./exercise.js');
let ex = null, exWin = null, sayProc = null;
const exCfg = () => Object.assign({ manualMinutes: 15, lineGapSeconds: [45, 60], claudeTimeoutSeconds: 20, lines: ['加油～'], endLines: ['辛苦啦！今天也动了～'], startLines: ['开始锻炼啦～'] }, cfg.exercise);
function fullArt() {
  const all = artManifest(), out = {};
  const dir = path.join(ART, 'full');
  if (fs.existsSync(dir)) for (const st of fs.readdirSync(dir)) {
    const d = path.join(dir, st);
    if (!fs.statSync(d).isDirectory()) continue;
    const fr = fs.readdirSync(d).filter((f) => /\.png$/i.test(f)).sort().map((f) => 'file://' + encodeURI(path.join(d, f)));
    if (fr.length) out[st] = fr;
  }
  // 全身图还没有时，用半身的顶上
  const half = { stand: 'idle', wave: 'wave', drink: 'happy', stretch: 'happy', exercise: 'urge', read: 'idle', happy: 'happy' };
  let usedHalf = false;
  for (const [st, h] of Object.entries(half)) if (!out[st]) { out[st] = all[h] || all.idle || []; usedHalf = true; }
  return { frames: out, half: usedHalf && !fs.existsSync(dir) };
}
function speak(text) {
  if (!store.speak || store.muted || !text) return;
  stopSay();
  try { sayProc = require('child_process').spawn('/usr/bin/say', ['-v', exCfg().voice || 'Meijia', text], { stdio: 'ignore' }); } catch (_) {}
}
function stopSay() { if (sayProc) { try { sayProc.kill(); } catch (_) {} sayProc = null; } }
function exSend(ch, d) { if (exWin && !exWin.isDestroyed()) exWin.webContents.send(ch, d); }
function exShow(text) { if (!ex || !text) return; console.log('[陪练] 说：', text); ex.line = text; exSend('ex-line', text); speak(text); exSpeaker(); }
function exSpeaker() { if (ex) toSpeaker({ full: ex.state, say: ex.line, seconds: Math.min(600, Math.max(2, (ex.endAt - +now()) / 1000)) }); }
function startExercise({ endAt, slot } = {}) {
  if (ex) return;
  if (sc) closeScene('exercise');
  const n = now();
  const c = exCfg();
  if (!endAt) {
    const cur = S.currentSlot(cfg, n);
    endAt = cur && cur.slot.fullscreen ? +n + cur.minutesLeft * 60000 : +n + c.manualMinutes * 60000;
  }
  const g = c.lineGapSeconds || [45, 60];
  const coach = E.createCoach({ lines: c.lines, minGap: g[0] * 1000, maxGap: g[1] * 1000, timeoutMs: c.claudeTimeoutSeconds * 1000 });
  coach.start(+n, endAt);
  ex = { startAt: +n, endAt, coach, state: 'wave', lastStateAt: 0 };
  console.log('[陪练] 开始，到', new Date(endAt).toTimeString().slice(0, 8), slot || '');
  const disp = screen.getDisplayMatching(petRect());
  exWin = new BrowserWindow({
    x: disp.bounds.x, y: disp.bounds.y, width: disp.bounds.width, height: disp.bounds.height,
    transparent: true, frame: false, resizable: false, movable: false, hasShadow: false, enableLargerThanScreen: true,
    alwaysOnTop: true, skipTaskbar: true, show: false, backgroundColor: '#00000000',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true },
  });
  exWin.setAlwaysOnTop(true, 'screen-saver');
  exWin.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  exWin.webContents.on('console-message', (e) => { if (e.level === 'warning' || e.level === 'error') console.log('[陪练页面]', e.message); });
  exWin.loadFile(path.join(__dirname, 'exercise.html'));
  exWin.once('ready-to-show', () => {
    exWin.show();
    if (!process.env.PET_SELFTEST) { app.focus({ steal: true }); exWin.focus(); }
    exShow(S.pick(c.startLines));
    exTick();
  });
  const myWin = exWin;
  myWin.on('closed', () => { if (exWin !== myWin) return; exWin = null; if (ex) stopExercise('closed'); });
}
function exTick() {
  if (!ex || ex.ending) return;
  const t = +now();
  const left = Math.max(0, Math.round((ex.endAt - t) / 1000));
  if (left <= 0) return stopExercise('time');
  if (t - ex.lastStateAt > 8000 || (left <= 180 && ex.state !== 'stretch')) { const was = ex.state; ex.state = E.pickState((t - ex.startAt) / 1000, left); ex.lastStateAt = t; if (ex.state !== was) exSpeaker(); }
  exSend('ex-tick', { left, state: ex.state, muted: store.muted });
  const a = ex.coach.tick(t);
  if (!a) return;
  if (a.type === 'line') return exShow(a.text);
  // 问她的常驻会话；没连上 / 忙 → 直接用备用台词
  const w = wxLine();
  const r = live ? live.send(a.prompt + (w ? `（${w}）` : ''), 'coach') : 'down';
  console.log('[陪练] 问小绒', a.n, r);
  if (r !== 'ok') exFail();
}
function exReply(text) { if (!ex) return; const a = ex.coach.reply(text, +now()); if (a) exShow(a.text); }
function exFail() { if (!ex) return; const a = ex.coach.fail(+now()); if (a) exShow(a.text); }
function stopExercise(why) {
  if (!ex) return;
  // 先在全屏里跳一跳 / 跳个舞庆祝一下（约 2.5 秒），再收起来
  if (!ex.ending && why !== 'closed' && exWin && !exWin.isDestroyed()) {
    ex.ending = true;
    const st = E.celebrateState();
    ex.state = st;
    exSend('ex-tick', { left: 0, state: st, muted: store.muted });
    exShow(S.pick(exCfg().celebrateLines || ['完成啦！耶～']));
    return setTimeout(() => { if (ex) { ex.ending = 'done'; stopExercise(why); } }, process.env.PET_SELFTEST ? 1200 : 2600);
  }
  if (ex.ending === true && why !== 'closed') return; // 庆祝中，再按也等它跳完
  console.log('[陪练] 结束：', why);
  ex = null;
  stopSay();
  if (exWin && !exWin.isDestroyed()) exWin.close();
  exWin = null;
  const line = S.pick(exCfg().endLines);
  say({ state: 'thanks', text: line }, { chime: true, lead: 300, seconds: 8 });
  speak(line);
}
function toggleExercise() { if (ex) stopExercise('toggle'); else startExercise({}); }
ipcMain.handle('ex-init', () => {
  const park = SC.byName(SC.listScenes(ART), (cfg.exercise || {}).backdrop || '05-exercise');
  const m = park ? SC.mediaFor(park) : null;
  return Object.assign(fullArt(), { muted: store.muted, bg: m ? { kind: m.kind, url: fileUrl(m.file) } : null });
});
ipcMain.on('ex-exit', () => stopExercise('user'));

// ---------- 看看小绒：全屏场景图 ----------
const SC = require('./scenes.js');
const fileUrl = (f) => 'file://' + encodeURI(f);
let sc = null, scWin = null;
const scCfg = () => Object.assign({ popSeconds: 10, claudeTimeoutSeconds: 15, lines: {} }, cfg.scene);
function scSend(ch, d) { if (scWin && !scWin.isDestroyed()) scWin.webContents.send(ch, d); }
function scLine(text) {
  if (!sc || !text) return;
  console.log('[场景] 说：', text); scSend('sc-line', text); speak(text);
  if (text !== '…') toSpeaker({ scene: sc.list[sc.idx].name, say: text, seconds: sc.timer ? (scCfg().popSeconds || 10) : 120 });
}
function openScene({ name, line, seconds, chime } = {}) {
  if (sc || ex) return;
  const list = SC.listScenes(ART);
  if (!list.length) return console.error('[场景] 没找到场景图');
  const first = (name && SC.byName(list, name)) || SC.pickScene(list, now(), Math.random, [], wxTags());
  sc = { list, idx: list.indexOf(first), wait: null, tok: 0 };
  console.log('[场景] 打开', first.name, seconds ? `（${seconds} 秒）` : '');
  const disp = screen.getDisplayMatching(petRect());
  scWin = new BrowserWindow({
    x: disp.bounds.x, y: disp.bounds.y, width: disp.bounds.width, height: disp.bounds.height,
    frame: false, resizable: false, movable: false, hasShadow: false, enableLargerThanScreen: true,
    alwaysOnTop: true, skipTaskbar: true, show: false, backgroundColor: '#1b1714',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true },
  });
  scWin.setAlwaysOnTop(true, 'screen-saver');
  scWin.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  scWin.webContents.on('console-message', (e) => { if (e.level === 'warning' || e.level === 'error') console.log('[场景页面]', e.message); });
  scWin.loadFile(path.join(__dirname, 'scene.html'));
  scWin.once('ready-to-show', () => {
    scWin.show();
    if (!process.env.PET_SELFTEST) { app.focus({ steal: true }); scWin.focus(); }
    scSend('sc-mode', { auto: !!seconds, chime: !!chime && !store.muted });
    sceneShow(sc.idx, line);
    if (seconds) sc.timer = setTimeout(() => closeScene('time'), seconds * 1000);
  });
  const myWin = scWin; // 只管自己这一个窗口（关旧的、开新的时别误关新的）
  myWin.on('closed', () => { if (scWin !== myWin) return; scWin = null; if (sc) closeScene('closed'); });
}
function sceneShow(idx, line) {
  if (!sc) return;
  const n = sc.list.length;
  sc.idx = ((idx % n) + n) % n;
  const s = sc.list[sc.idx], m = SC.mediaFor(s);
  if (sc.wait) { clearTimeout(sc.wait.timer); sc.wait = null; }
  scSend('sc-show', { name: s.name, kind: m.kind, url: fileUrl(m.file), bubble: s.bubble });
  if (line) return scLine(line);
  // 让她的常驻会话说一句；慢了 / 忙 / 没连上就用备用台词
  const tok = ++sc.tok;
  const w = wxLine();
  const prompt = `（看看小绒：你现在在这个画面里——${s.desc || s.name}${w ? '；外面真实的' + w : ''}）用一两句话跟他说说你在这儿干嘛，可爱一点，短一点，只回要说的话。`;
  const r = live ? live.send(prompt, 'scene') : 'down';
  console.log('[场景] 问小绒', s.name, r);
  if (r !== 'ok') return scCanned();
  sc.wait = { tok, timer: setTimeout(() => { if (sc && sc.wait && sc.wait.tok === tok) scCanned(); }, scCfg().claudeTimeoutSeconds * 1000) };
  scSend('sc-line', '…');
}
function scCanned() {
  if (!sc) return;
  if (sc.wait) { clearTimeout(sc.wait.timer); sc.wait = null; }
  const s = sc.list[sc.idx];
  const lines = scCfg().lines[s.name] || ['嘿嘿，你来看我啦～'];
  scLine(S.pick(lines));
}
function scReply(text) {
  if (!sc || !sc.wait) return; // 换了图以后才到的回复：不要了（聊天记录里还有）
  clearTimeout(sc.wait.timer); sc.wait = null;
  const clean = String(text || '').replace(/<\/?[a-z_]+>/g, '').trim();
  if (clean) scLine(clean); else scCanned();
}
function scFail() { if (sc && sc.wait) scCanned(); }
function closeScene(why) {
  if (!sc) return;
  if (why !== 'exercise') toSpeaker({ state: 'idle', seconds: 2 }); // 音箱上的场景也收掉
  console.log('[场景] 关闭：', why);
  clearTimeout(sc.timer);
  if (sc.wait) clearTimeout(sc.wait.timer);
  sc = null;
  stopSay();
  if (scWin && !scWin.isDestroyed()) scWin.close();
  scWin = null;
}
function toggleScene() { if (sc) closeScene('toggle'); else openScene({}); }
ipcMain.on('sc-exit', () => closeScene('user'));
ipcMain.on('sc-nav', (_e, d) => { if (sc) sceneShow(sc.idx + (d > 0 ? 1 : -1)); });
const { shell } = require('electron');
function openWallpapers() { shell.openPath(path.join(ART, 'scenes')); }

// ---------- 相册：表情 / 动作 / 日常，现扫 art 文件夹 ----------
const GAL = require('./gallery.js');
let galWin = null;
function openGallery() {
  if (galWin || ex) return;
  if (sc) closeScene('gallery');
  const disp = screen.getDisplayMatching(petRect());
  galWin = new BrowserWindow({
    x: disp.bounds.x, y: disp.bounds.y, width: disp.bounds.width, height: disp.bounds.height,
    frame: false, resizable: false, movable: false, hasShadow: false, enableLargerThanScreen: true,
    alwaysOnTop: true, skipTaskbar: true, show: false, backgroundColor: '#f3e6cf',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true },
  });
  const myWin = galWin;
  galWin.setAlwaysOnTop(true, 'screen-saver');
  galWin.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  galWin.webContents.on('console-message', (e) => { if (e.level === 'warning' || e.level === 'error') console.log('[相册页面]', e.message); });
  galWin.loadFile(path.join(__dirname, 'gallery.html'));
  galWin.once('ready-to-show', () => { myWin.show(); if (!process.env.PET_SELFTEST) { app.focus({ steal: true }); myWin.focus(); } });
  myWin.on('closed', () => { if (galWin === myWin) galWin = null; });
  console.log('[相册] 打开');
}
function closeGallery() { if (galWin && !galWin.isDestroyed()) galWin.close(); galWin = null; }
function toggleGallery() { if (galWin) closeGallery(); else openGallery(); }
ipcMain.handle('gal-data', () => GAL.scanAll(ART, cfg.galleryNames || {}).map((t) => Object.assign({}, t, {
  items: t.items.map((it) => ({ id: it.id, label: it.label, kind: it.kind, full: !!it.full, half: !!it.half,
    frames: (it.frames || []).map(fileUrl), url: it.file ? fileUrl(it.file) : null })),
})));
ipcMain.on('gal-exit', closeGallery);
// 「让她做这个」：小窗的她做一下这个动作，音箱也推一份
const FULL_TO_HALF = { stand: 'idle', wave: 'wave', drink: 'happy', stretch: 'happy', exercise: 'urge', read: 'idle' };
ipcMain.on('gal-do', (_e, d) => {
  if (!d || !d.id) return;
  const half = d.full ? (FULL_TO_HALF[d.id] || 'happy') : d.id;
  send('play-state', { state: half, seconds: 3 });
  toSpeaker(d.full ? { full: d.id, seconds: 6 } : { state: d.id, seconds: 6 });
});
// ⋯ 菜单里的几项
ipcMain.on('menu-action', (_e, id) => {
  if (id === 'scene') toggleScene();
  else if (id === 'gallery') toggleGallery();
  else if (id === 'exercise') toggleExercise();
});
ipcMain.handle('hotkeys', () => cfg.hotkeys || {});

ipcMain.on('pet-click', onPetClick);
ipcMain.on('chat-send', (_e, t) => chatSend(t));
ipcMain.on('toggle-panel', togglePanel);
ipcMain.on('focus-me', () => { if (win && !process.env.PET_SELFTEST) { app.focus({ steal: true }); win.focus(); } });
ipcMain.handle('init', () => ({ art: artManifest(), muted: store.muted, typing: Object.assign({ charMs: 36, streamTickMs: 16 }, cfg.typing), layout: { W, H, PET, LEFT_GAP } }));
ipcMain.handle('today', () => todayInfo());
// 聊天记录：只读会话的 jsonl
const H_ = require('./history.js');
function historyFile() { return C.sessionFile(chatCfg.cwd, chatCfg.sessionId); }
ipcMain.handle('history', (_e, lastMtime) => {
  const f = historyFile();
  let st;
  try { st = fs.statSync(f); } catch (_) { return { side: panelSide(), items: [], mtime: 0 }; }
  if (lastMtime && st.mtimeMs === lastMtime) return { side: panelSide(), same: true, mtime: lastMtime };
  return { side: panelSide(), items: H_.parseHistory(fs.readFileSync(f, 'utf8')), mtime: st.mtimeMs };
});
function toggleHistory() { if (store.hidden) setHidden(false); send('toggle-history', panelSide()); }
ipcMain.on('toggle-history', toggleHistory);
ipcMain.on('mouse', (_e, interactive) => {
  if (win) win.setIgnoreMouseEvents(!interactive, { forward: true });
});
ipcMain.on('set-muted', (_e, m) => setMuted(!!m));
ipcMain.on('swing-done', (_e, big) => {
  if (big) say({ state: 'dizzy', text: S.pick(cfg.swingLines || ['哇啊…']) }, { chime: false, lead: 200, seconds: 4 });
});

let dragStart = null;
ipcMain.on('drag-start', () => { clearInterval(bounceTimer); const [x, y] = win.getPosition(); dragStart = { x, y }; });
ipcMain.on('drag-move', (_e, d) => {
  if (dragStart) win.setPosition(Math.round(dragStart.x + d.dx), Math.round(dragStart.y + d.dy));
});
ipcMain.on('drag-end', () => {
  if (!dragStart) return;
  dragStart = null;
  bounceInside(true);
});

// 托盘图标：一个小圆脸（没有字）
function trayIcon() {
  const size = 32, buf = Buffer.alloc(size * size * 4);
  const set = (x, y, a) => { const i = (y * size + x) * 4; buf[i] = buf[i + 1] = buf[i + 2] = 0; buf[i + 3] = a; };
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const dx = x - 15.5, dy = y - 15.5, r = Math.hypot(dx, dy);
    let a = 0;
    if (r < 14 && r > 11.5) a = 255; // 脸的圈
    if (Math.hypot(x - 11, y - 13) < 2.2 || Math.hypot(x - 20, y - 13) < 2.2) a = 255; // 眼睛
    if (r > 5 && r < 7.2 && dy > 2.5) a = 255; // 微笑
    set(x, y, a);
  }
  const img = nativeImage.createFromBitmap(buf, { width: size, height: size, scaleFactor: 2 });
  img.setTemplateImage(true);
  return img;
}

function refreshTray() {
  if (!tray) return;
  const login = app.getLoginItemSettings().openAtLogin;
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: store.hidden ? '显示小绒' : '藏起来', click: () => setHidden(!store.hidden) },
    { label: '看今晚安排', click: togglePanel },
    { label: '聊天记录', click: toggleHistory },
    { label: '看看小绒', click: toggleScene },
    { label: '相册', click: toggleGallery },
    { label: '陪我锻炼', click: toggleExercise },
    { label: '壁纸', click: openWallpapers },
    { label: '静音', type: 'checkbox', checked: store.muted, click: (i) => setMuted(i.checked) },
    { label: '读出来', type: 'checkbox', checked: !!store.speak, click: (i) => { store.speak = i.checked; save(); } },
    { label: '开机自动启动', type: 'checkbox', checked: login, click: (i) => app.setLoginItemSettings({ openAtLogin: i.checked }) },
    { label: '放回右下角', click: () => { const p = defaultPos(); win.setPosition(p.x, p.y); bounceInside(false); } },
    { label: '关于小绒', click: () => app.showAboutPanel() },
    { type: 'separator' },
    { label: '退出', click: () => app.quit() },
  ]));
}

if (!app.requestSingleInstanceLock()) app.quit();

app.whenReady().then(() => {
  const iconPng = path.join(BASE, 'build', 'icon.png');
  if (fs.existsSync(iconPng)) {
    app.setAboutPanelOptions({ applicationName: '小绒', iconPath: iconPng });
    if (app.dock) app.dock.setIcon(iconPng);
  } else app.setAboutPanelOptions({ applicationName: '小绒' });
  if (app.dock) app.dock.hide();
  createWindow();
  tray = new Tray(trayIcon());
  tray.setToolTip('小绒');
  refreshTray();
  const hk = cfg.hotkeys || {};
  if (hk.toggleShow && !globalShortcut.register(hk.toggleShow, () => setHidden(!store.hidden))) console.error('[pet] 快捷键注册失败', hk.toggleShow);
  if (hk.togglePanel && !globalShortcut.register(hk.togglePanel, togglePanel)) console.error('[pet] 快捷键注册失败', hk.togglePanel);
  if (hk.toggleHistory && !globalShortcut.register(hk.toggleHistory, toggleHistory)) console.error('[pet] 快捷键注册失败', hk.toggleHistory);
  if (hk.toggleExercise && !globalShortcut.register(hk.toggleExercise, toggleExercise)) console.error('[pet] 快捷键注册失败', hk.toggleExercise);
  if (hk.toggleScene && !globalShortcut.register(hk.toggleScene, toggleScene)) console.error('[pet] 快捷键注册失败', hk.toggleScene);
  if (hk.toggleGallery && !globalShortcut.register(hk.toggleGallery, toggleGallery)) console.error('[pet] 快捷键注册失败', hk.toggleGallery);
  const relayout = () => setTimeout(() => bounceInside(true), 300);
  screen.on('display-metrics-changed', relayout);
  screen.on('display-added', relayout);
  screen.on('display-removed', relayout);
  win.webContents.once('did-finish-load', () => setTimeout(greetIfFirst, 800));
  setInterval(tick, 1000);
  // 天气：开的时候拉一次，之后每小时一次（自检时只在 PET_SELFTEST_WEATHER 才拉）
  if (!process.env.PET_SELFTEST || process.env.PET_SELFTEST_WEATHER) {
    fetchWeather();
    setInterval(fetchWeather, wxCfg().everyMinutes * 60000);
  }
  // 常驻聊天子进程（自检时不开，除非 PET_SELFTEST_CHAT；PET_NO_CHAT=1 也不开）
  if (!process.env.PET_NO_CHAT && (!process.env.PET_SELFTEST || process.env.PET_SELFTEST_CHAT)) startLive();
  console.log('[pet] 启动好了。下一个事件：', (() => { const e = S.nextEvent(cfg, now()); return e ? e.type + ' ' + e.slot.name + ' @ ' + e.at.toString() : '无'; })());
});

app.on('will-quit', () => { globalShortcut.unregisterAll(); if (live) live.stop(); stopSay(); });
for (const sig of ['SIGTERM', 'SIGINT', 'SIGHUP']) process.on(sig, () => { if (live) live.stop(); app.quit(); });
app.on('window-all-closed', (e) => e.preventDefault && e.preventDefault());

// 自检：PET_SELFTEST=秒数，到时打印页面状态后退出（不用看屏幕也能确认在跑）
// PET_SELFTEST_CHAT=一句话 → 顺便真发一条聊天（配合 PET_CHAT_SESSION 用临时会话）
if (process.env.PET_SELFTEST) {
  const js = (s) => win.webContents.executeJavaScript(s);
  const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
  const peek = () => js(`({ bubble: document.getElementById('btext').textContent, shown: !document.getElementById('bubble').classList.contains('hidden'), sprite: (document.getElementById('sprite').src.split('/art/')[1]||''), state, chat: !document.getElementById('chat').classList.contains('hidden') })`);
  app.whenReady().then(() => setTimeout(async () => {
    if (process.env.PET_SELFTEST_UI) { // ⋯ 菜单 + 相册
      try {
        onPetClick(); await wait(1200);
        const rect = (id) => `(()=>{const r=document.getElementById('${id}').getBoundingClientRect();return [Math.round(r.left),Math.round(r.top),Math.round(r.right),Math.round(r.bottom)]})()`;
        await js(`document.getElementById('more').click()`); await wait(500);
        const m = await js(`({ shown: !document.getElementById('menu').classList.contains('hidden'), side: document.getElementById('menu').className, rows: [...document.querySelectorAll('#mrows .mrow')].map(b=>b.textContent), h: [...document.querySelectorAll('#mrows .mrow')].map(b=>b.offsetHeight)[0], focus: document.activeElement.className })`);
        console.log('[自检] 菜单:', JSON.stringify(m));
        const overlap = (a, b) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
        for (const side of ['side-left', 'side-right']) {
          await js(`document.getElementById('menu').className='hit '+'${side}'; document.getElementById('panel').className='hit ${side}'; document.getElementById('history').className='hit ${side}'`);
          await wait(100);
          const r = { menu: await js(rect('menu')), panel: await js(rect('panel')), history: await js(rect('history')), stack: await js(rect('stack')), pet: await js(rect('pet')) };
          const bad = ['menu', 'panel', 'history'].filter((k) => overlap(r[k], r.stack) || overlap(r[k], r.pet) || r[k][0] < 0 || r[k][2] > W || r[k][1] < 0);
          console.log(`[自检] ${side} 位置:`, JSON.stringify(r), '重叠/出界:', JSON.stringify(bad));
        }
        await js(`document.getElementById('panel').className='hit hidden side-left'; document.getElementById('history').className='hit hidden side-left'; document.getElementById('menu').className='hit side-left'`);
        await js(`document.querySelector('#mrows .mrow[data-id=keys]').click()`); await wait(300);
        console.log('[自检] 快捷键:', await js(`[...document.getElementById('mkeys').children].map(x=>x.textContent).join(' | ')`));
        await js(`document.getElementById('menu').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`); await wait(200);
        console.log('[自检] Esc 后:', JSON.stringify(await js(`({ menuHidden: document.getElementById('menu').classList.contains('hidden'), focusIsInput: document.activeElement.id === 'msg' })`)));
        openGallery(); await wait(1800);
        const gj = (x) => galWin.webContents.executeJavaScript(x);
        console.log('[自检] 相册分页:', await gj(`[...document.querySelectorAll('.tab')].map(b=>b.textContent).join(' / ')`));
        await gj(`document.querySelectorAll('.cell')[1].click()`);
        const a1 = await gj(`document.querySelector('#stage img').src.split('/art/')[1]`); await wait(500);
        const a2 = await gj(`document.querySelector('#stage img').src.split('/art/')[1]`);
        console.log('[自检] 表情第 2 个:', await gj(`document.getElementById('name').textContent + ' ' + document.getElementById('sub').textContent`), '帧在换:', a1, '→', a2);
        await gj(`document.querySelectorAll('.tab')[2].click()`); await wait(300);
        await gj(`[...document.querySelectorAll('.cell')].find(c=>c.querySelector('video')).click()`); await wait(1200);
        console.log('[自检] 日常里的视频:', JSON.stringify(await gj(`(()=>{const v=document.querySelector('#stage video');return { name: document.getElementById('name').textContent, src: v && v.src.split('/art/')[1], playing: v && !v.paused, w: v && v.videoWidth }})()`)));
        await gj(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))`); await wait(500);
        console.log('[自检] Esc 后相册还在?', !!galWin);
      } catch (e) { console.error('[自检失败]', e); }
      return app.quit();
    }
    if (process.env.PET_SELFTEST_SCENE) { // 场景：假时间设在 23:15 前几秒，睡前读书那格应该自己放睡衣那张
      try {
        const look = () => scWin.webContents.executeJavaScript(`({ media: (document.querySelector('#stage img,#stage video')||{}).src?.split('/art/')[1], loaded: !!(document.querySelector('#stage img')||{}).naturalWidth, bubble: document.getElementById('bubble').textContent, side: document.getElementById('bubble').className, auto: document.body.className })`);
        console.log('[自检] 睡前读书时自动开场景:', !!sc, !!scWin);
        if (scWin) { await wait(1500); console.log('[自检] 场景页面:', JSON.stringify(await look())); }
        closeScene('selftest');
        openScene({}); await wait(1500);
        console.log('[自检] 手动打开:', JSON.stringify(await look()));
        await scWin.webContents.executeJavaScript(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }))`); await wait(800);
        console.log('[自检] 按 → 换图:', JSON.stringify(await look()));
        await scWin.webContents.executeJavaScript(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))`); await wait(600);
        console.log('[自检] Esc 后场景还在?', !!sc, !!scWin);
        startExercise({}); await wait(1800);
        console.log('[自检] 陪练背景:', JSON.stringify(await exWin.webContents.executeJavaScript(`({ bg: (document.querySelector('#bg img,#bg video')||{}).src?.split('/art/')[1], sprite: document.getElementById('sprite').src.split('/art/')[1], half: document.getElementById('her').className, loaded: document.getElementById('sprite').naturalWidth })`)));
        stopExercise('selftest');
      } catch (e) { console.error('[自检失败]', e); }
      return app.quit();
    }
    if (process.env.PET_SELFTEST_EX) { // 陪练：假时间设在 22:20 前几秒，到点应该自己开全屏
      try {
        console.log('[自检] 陪练开了:', !!ex, !!exWin);
        if (exWin) {
          await wait(1500);
          const b = exWin.getBounds(), d = screen.getDisplayMatching(petRect()).bounds;
          console.log('[自检] 全屏大小', JSON.stringify(b), '屏幕', JSON.stringify(d));
          console.log('[自检] 陪练页面:', JSON.stringify(await exWin.webContents.executeJavaScript(`({ sprite: document.getElementById('sprite').src.split('/art/')[1], bubble: document.getElementById('bubble').textContent, clock: document.getElementById('clock').textContent, half: document.getElementById('her').className, frames: Object.fromEntries(Object.entries(frames).map(([k,v])=>[k,v.length])) })`)));
          exSend('ex-tick', { left: 600, state: 'cheer' }); await wait(500);
          console.log('[自检] 加油:', await exWin.webContents.executeJavaScript(`document.getElementById('sprite').src.split('/art/')[1]`));
          exSend('ex-tick', { left: 100, state: 'stretch' }); await wait(500);
          console.log('[自检] 最后几分钟:', await exWin.webContents.executeJavaScript(`document.getElementById('sprite').src.split('/art/')[1]`));
          await exWin.webContents.executeJavaScript(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))`);
          await wait(400);
          console.log('[自检] 庆祝:', JSON.stringify(await exWin.webContents.executeJavaScript(`({ s: document.getElementById('sprite').src.split('/art/')[1], b: document.getElementById('bubble').textContent })`)));
          await wait(1200);
          await wait(1000);
          console.log('[自检] Esc 后：全屏还在?', !!exWin, '小窗:', JSON.stringify(await peek()));
          send('play-state', { state: 'talk', seconds: 2 }); const talk = [];
          for (let i = 0; i < 12; i++) { talk.push((await js(`document.getElementById('sprite').src.split('/talk/')[1]||'-'`)).slice(0, 2)); await wait(110); }
          console.log('[自检] 说话嘴型:', talk.join(' '));
          await wait(1200); const idle = [];
          for (let i = 0; i < 24; i++) { idle.push((await js(`document.getElementById('sprite').src.split('/idle/')[1]||'-'`)).slice(0, 2)); await wait(250); }
          console.log('[自检] idle 帧:', idle.join(' '));
        }
      } catch (e) { console.error('[自检失败]', e); }
      return app.quit();
    }
    try {
      console.log('[自检] 图:', JSON.stringify(Object.keys(await js('art'))));
      console.log('[自检] 现在:', JSON.stringify(await peek()));
      // 拖到屏幕外 → 应该弹回来
      const wa = screen.getDisplayMatching(petRect()).workArea;
      dragStart = { x: wa.x + wa.width - PET.left - 60, y: wa.y + wa.height - PET.top - 120 };
      win.setPosition(dragStart.x, dragStart.y);
      ipcMain.emit('drag-end');
      await wait(600);
      const r = petRect();
      console.log('[自检] 弹回后她的位置', JSON.stringify(r), '工作区', JSON.stringify(wa), '在里面:', r.x + r.width <= wa.x + wa.width && r.y + r.height <= wa.y + wa.height);
      // 点一下
      onPetClick(); await wait(1500);
      console.log('[自检] 点了一下:', JSON.stringify(await peek()));
      for (let i = 0; i < 4; i++) onPetClick();
      await wait(800);
      console.log('[自检] 连点四下:', JSON.stringify(await peek()));
      togglePanel(); await wait(400);
      console.log('[自检] 面板(' + panelSide() + '):', await js(`document.getElementById('list').innerText.replace(/\\n/g,' | ')`));
      toggleHistory(); await wait(600);
      console.log('[自检] 聊天记录:', JSON.stringify(await js(`({ shown: !document.getElementById('history').classList.contains('hidden'), side: document.getElementById('history').className, rows: document.querySelectorAll('#hlist .hrow').length, days: [...document.querySelectorAll('#hlist .hday')].map(x=>x.textContent), labels: [...document.querySelectorAll('#hlist .hlabel')].map(x=>x.textContent), atBottom: (()=>{const h=document.getElementById('hlist');return h.scrollHeight-h.scrollTop-h.clientHeight<5})(), panelHidden: document.getElementById('panel').classList.contains('hidden') })`)));
      // 假的流式回复，检查气泡（不花钱）
      send('chat-think'); await wait(300);
      for (const t of ['好呀～', '现在是兴趣时间，', '慢慢来就好。']) { send('chat-text', t); await wait(150); }
      send('chat-done'); await wait(1500);
      console.log('[自检] 假聊天:', JSON.stringify(await peek()));
      send('inbox-start', { chime: false }); await wait(100); send('chat-text', '那边说：收到～'); await wait(100);
      console.log('[自检] 别处来消息:', JSON.stringify(await peek()));
      send('chat-done'); await wait(800);
      send('chat-error', '我现在连不上…等会儿再试试'); await wait(200);
      console.log('[自检] 出错时:', JSON.stringify(await peek()));
      if (process.env.PET_SELFTEST_CHAT) {
        const t0 = Date.now();
        chatSend(process.env.PET_SELFTEST_CHAT);
        await wait(600);
        console.log('[自检] 等回复时:', JSON.stringify(await peek()));
        while (chatBusy && Date.now() - t0 < 70000) await wait(200);
        await wait(1500);
        console.log('[自检] 聊天回复(' + (Date.now() - t0) + 'ms):', JSON.stringify(await peek()));
      }
    } catch (e) { console.error('[自检失败]', e); }
    app.quit();
  }, Number(process.env.PET_SELFTEST) * 1000));
}
