// 互动的小逻辑：点击反应、连点头晕、贴边弹回的位置和缓动。纯函数，方便测试。
'use strict';

// 从反应池里挑一个，不和上一次一样
// weights：{ love: 0.3 } 这种，没写的算 1；0 = 这次不出现
function pickReaction(names, last, rnd = Math.random, weights = {}) {
  const w = (n) => (weights[n] == null ? 1 : weights[n]);
  let pool = names.filter((n) => n !== last && w(n) > 0);
  if (!pool.length) pool = names.filter((n) => w(n) > 0);
  if (!pool.length) pool = names;
  const total = pool.reduce((a, n) => a + w(n), 0);
  let r = rnd() * total;
  for (const n of pool) { r -= w(n); if (r < 0) return n; }
  return pool[pool.length - 1];
}

// 点她时各个反应的分量：love、shh 少见；晚上 11 点后 sleepy、shh 多一点，之前不出 sleepy
function reactionWeights(hour, base = {}) {
  const late = hour >= 23 || hour < 5;
  return Object.assign({ love: 0.3, shh: late ? 1 : 0.25, sleepy: late ? 1.5 : 0 }, base);
}

// 半身 idle 有 8 帧时的小剧本：01–03 呼吸，04–06 眨眼（半闭→闭→半闭），07–08 头发晃
const IDLE8 = { breathe: [0, 1, 2, 1], breatheMs: 650, blink: [3, 4, 5, 0], blinkMs: [55, 85, 60, 0], sway: [6, 7, 6, 0], swayMs: 260 };
// 下一个 idle 小动作：大多是继续呼吸，隔几秒眨一次眼，偶尔晃一下头发
function idleNext(sinceBlinkMs, rnd = Math.random) {
  if (sinceBlinkMs > 2600 + rnd() * 2600) return 'blink';
  return rnd() < 0.06 ? 'sway' : 'breathe';
}

// 说话时嘴型：不规则地换，偶尔闭一下嘴停顿
function talkNext(prev, n, rnd = Math.random) {
  if (n <= 1) return { frame: 0, ms: 150 };
  if (rnd() < 0.15) return { frame: 0, ms: 120 + Math.floor(rnd() * 80) };
  let f = 1 + Math.floor(rnd() * (n - 1));
  if (f === prev) f = 1 + (f % (n - 1));
  return { frame: f, ms: 70 + Math.floor(rnd() * 90) };
}

// 连点检测：2 秒内 ≥4 下算头晕
function clickTracker(n = 4, windowMs = 2000) {
  let times = [];
  return {
    click(t) {
      times = times.filter((x) => t - x < windowMs);
      times.push(t);
      if (times.length >= n) { times = []; return true; }
      return false;
    },
  };
}

// 把一个矩形挪回工作区里面；返回需要的平移 {dx, dy}
function clampDelta(rect, wa) {
  let dx = 0, dy = 0;
  if (rect.x < wa.x) dx = wa.x - rect.x;
  else if (rect.x + rect.width > wa.x + wa.width) dx = wa.x + wa.width - (rect.x + rect.width);
  if (rect.y < wa.y) dy = wa.y - rect.y;
  else if (rect.y + rect.height > wa.y + wa.height) dy = wa.y + wa.height - (rect.y + rect.height);
  return { dx, dy };
}

// 先冲过头一点再回来
function easeOutBack(t, s = 1.70158) {
  const u = t - 1;
  return 1 + (s + 1) * u * u * u + s * u * u;
}

// 摆动：弹簧 + 阻尼，一步。state={angle, vel}，target 角度，dt 秒
function swingStep(state, target, dt, k = 60, damp = 5) {
  const acc = k * (target - state.angle) - damp * state.vel;
  const vel = state.vel + acc * dt;
  return { angle: state.angle + vel * dt, vel };
}

// 拖动速度 → 目标角度（往右拖，身子往左甩 = 顺时针为正），最大 ±maxDeg
function swingTarget(vx, maxDeg = 25, gain = 0.04) {
  return Math.max(-maxDeg, Math.min(maxDeg, vx * gain));
}

const api = { pickReaction, reactionWeights, IDLE8, idleNext, talkNext, clickTracker, clampDelta, easeOutBack, swingStep, swingTarget };
if (typeof module !== "undefined" && module.exports) module.exports = api; else window.PetI = api; // 页面里也能用
