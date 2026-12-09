// 纯逻辑：时段、周二/周五换班、两分钟提醒、下一个事件。不依赖 Electron，方便测试。
'use strict';

function toMin(hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

function dateKey(d) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

// 某一天的时段列表（已应用周二/周五规则）
function slotsFor(cfg, date) {
  const day = date.getDay();
  const swapOn = (cfg.swapDays || []).includes(day);
  return cfg.slots.map((s) => {
    const base = Object.assign({}, s);
    delete base.swap;
    const out = swapOn && s.swap ? Object.assign(base, s.swap) : base;
    out.startMin = toMin(out.start);
    out.endMin = toMin(out.end);
    return out;
  });
}

function minuteOfDay(date) {
  return date.getHours() * 60 + date.getMinutes() + date.getSeconds() / 60;
}

// 当前所在时段（不在晚间时段返回 null）
function currentSlot(cfg, date) {
  const t = minuteOfDay(date);
  const list = slotsFor(cfg, date);
  const i = list.findIndex((s) => t >= s.startMin && t < s.endMin);
  if (i < 0) return null;
  const s = list[i];
  return { index: i, slot: s, minutesLeft: Math.ceil(s.endMin - t) };
}

function atMinute(date, min) {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 0, 0, 0, 0);
  d.setMinutes(min);
  return d;
}

// 某一天的所有事件：时段开始 + 结束前两分钟提醒
function eventsFor(cfg, date) {
  const hu = cfg.headsUpMinutes == null ? 2 : cfg.headsUpMinutes;
  const ev = [];
  slotsFor(cfg, date).forEach((s, index) => {
    ev.push({ type: 'start', index, slot: s, at: atMinute(date, s.startMin) });
    if (!s.noHeadsUp && hu > 0) {
      ev.push({ type: 'headsup', index, slot: s, at: atMinute(date, s.endMin - hu) });
    }
  });
  return ev.sort((a, b) => a.at - b.at);
}

// 下一个事件（严格晚于 now；今天没有就找明天）
function nextEvent(cfg, now) {
  for (let k = 0; k < 2; k++) {
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + k);
    const e = eventsFor(cfg, day).find((x) => x.at > now);
    if (e) return e;
  }
  return null;
}

// (from, to] 之间到点的事件
function eventsBetween(cfg, from, to) {
  const out = [];
  const d0 = new Date(from.getFullYear(), from.getMonth(), from.getDate());
  for (let d = d0; d <= to; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)) {
    for (const e of eventsFor(cfg, d)) if (e.at > from && e.at <= to) out.push(e);
  }
  return out;
}

// 时段是否刚结束（当前时段开始不到 withinMin 分钟，且不是第一段）
function justFinished(cfg, date, withinMin = 5) {
  const c = currentSlot(cfg, date);
  if (!c || c.index === 0) return null;
  const t = minuteOfDay(date);
  if (t - c.slot.startMin < withinMin) return slotsFor(cfg, date)[c.index - 1];
  return null;
}

function pick(arr, rnd = Math.random) {
  return arr[Math.floor(rnd() * arr.length)];
}

// 把一个事件变成她要说的话和动作
function speechFor(cfg, ev, rnd) {
  if (ev.type === 'headsup') return { state: 'urge', text: pick(cfg.headsUpLines, rnd) };
  return { state: ev.slot.state || 'wave', text: pick(ev.slot.lines, rnd) };
}

// 解析 PET_FAKE_TIME（按本地时间）；返回相对真实时间的偏移毫秒
function fakeOffset(str, realNow = Date.now()) {
  if (!str) return 0;
  const m = String(str).match(/^(\d{4})-(\d\d)-(\d\d)[T ](\d\d):(\d\d)(?::(\d\d))?$/);
  if (!m) return 0;
  const d = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0));
  return d.getTime() - realNow;
}

// ---------- 读共用的晚间安排（plan/evening.js），和桌宠自己的设置合起来 ----------
const path_ = require('path');
// 安排文件：schedule.json 的 planPath > 环境变量 PET_PLAN > 自带的示例 plan/evening.example.js
const DEFAULT_PLAN = process.env.PET_PLAN || path_.join(__dirname, 'plan', 'evening.example.js');
// 配置文件：有 schedule.json 用它，没有就用 schedule.example.json
function configFile(dir) {
  const own = path_.join(dir, 'schedule.json');
  return require('fs').existsSync(own) ? own : path_.join(dir, 'schedule.example.json');
}

// 每次都重新读文件（不走 require 缓存），改了马上生效
function loadPlan(file) {
  const fs = require('fs');
  if (!fs.existsSync(file)) { // 找不到就用示例，示例也没有就空着，不崩
    console.error('[pet] 安排文件找不到：', file);
    file = path_.join(__dirname, 'plan', 'evening.example.js');
    if (!fs.existsSync(file)) return { slots: [] };
  }
  const src = fs.readFileSync(file, 'utf8');
  return require('vm').runInNewContext(src + '\n;EVENING_PLAN', { module: undefined }, { filename: file });
}

// 没写台词的格子：用名字和备注拼一句
function genericLines(s) {
  const first = String(s.note || '').split(/[。！!]/)[0].trim();
  return [s.name + '时间到啦～' + (first || '慢慢来就好')];
}

function mergeConfig(pet, plan) {
  const lines = pet.lines || {};
  const withLines = (s) => Object.assign({}, s, { lines: (lines[s.name] && lines[s.name].length) ? lines[s.name] : genericLines(s) });
  return Object.assign({}, pet, {
    swapDays: plan.swapDays || [],
    headsUpMinutes: plan.headsUpMinutes == null ? 2 : plan.headsUpMinutes,
    slots: plan.slots.map((s) => {
      const o = withLines(s);
      if (s.swap) o.swap = withLines(s.swap);
      return o;
    }),
  });
}

function loadConfig(petFile) {
  const pet = JSON.parse(require('fs').readFileSync(petFile, 'utf8'));
  return mergeConfig(pet, loadPlan(pet.planPath || DEFAULT_PLAN));
}

module.exports = { configFile,
  loadPlan, mergeConfig, loadConfig, genericLines, DEFAULT_PLAN,
  toMin, dateKey, slotsFor, currentSlot, eventsFor, nextEvent, eventsBetween,
  justFinished, speechFor, fakeOffset, pick,
};
