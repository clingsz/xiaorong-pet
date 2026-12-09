// 陪练模式的小逻辑：什么时候进全屏、她现在做什么动作、什么时候说下一句、Claude 慢了用备用台词。纯函数，方便测试。
'use strict';

// 到点事件要不要开陪练：格子开始，且这一格在 plan 里标了 fullscreen
function shouldStart(ev) {
  return !!(ev && ev.type === 'start' && ev.slot && ev.slot.fullscreen);
}

// 她现在用哪个动作：最后 3 分钟拉伸；平时大多在锻炼，偶尔喝口水、挥挥手
function pickState(elapsedSec, leftSec, rnd = Math.random) {
  if (leftSec <= 180) return 'stretch';
  if (elapsedSec < 20) return 'wave';
  const r = rnd();
  if (r < 0.08) return 'drink';
  if (r < 0.14) return 'wave';
  if (r < 0.42) return 'cheer'; // 常常给他加油
  return 'exercise';
}

// 说话的节奏。tick(t) 到点了返回 {type:'ask', n, prompt}；Claude 太慢 → {type:'line', source:'fallback'}；
// reply(text) 在等的时候返回 {type:'line', source:'claude'}，晚到的回复返回 null。
function createCoach(o) {
  const opt = Object.assign({ minGap: 45000, maxGap: 60000, timeoutMs: 20000, rnd: Math.random, lines: ['加油～'] }, o);
  let nextAt = 0, waiting = null, n = 0, lastLine = '', startAt = 0, endAt = 0;
  const gap = () => opt.minGap + Math.floor(opt.rnd() * (opt.maxGap - opt.minGap + 1));
  function canned() {
    const pool = opt.lines.filter((l) => l !== lastLine);
    const use = pool.length ? pool : opt.lines;
    return use[Math.floor(opt.rnd() * use.length)];
  }
  function say(text, source, t) {
    waiting = null; lastLine = text; nextAt = t + gap();
    return { type: 'line', text, source };
  }
  return {
    start(t, end) { startAt = t; endAt = end; n = 0; waiting = null; nextAt = t + (opt.firstDelay == null ? 8000 : opt.firstDelay); },
    tick(t) {
      if (waiting && t - waiting.at >= opt.timeoutMs) return say(canned(), 'fallback', t);
      if (!waiting && t >= nextAt && endAt - t > 20000) {
        n++;
        const min = Math.floor((t - startAt) / 60000) + 1;
        const left = Math.max(0, Math.ceil((endAt - t) / 60000));
        const what = n % 3 === 0 ? '喊一句加油（可以带上他现在在做的动作）' : '给老板讲一小段故事的下一段（接着上次讲的，故事轻松可爱），或者喊一句加油';
        waiting = { at: t, n };
        return { type: 'ask', n, prompt: `（陪练模式，第 ${min} 分钟，还剩 ${left} 分钟）${what}，两三句话以内，只回要说的话。` };
      }
      return null;
    },
    reply(text, t) {
      if (!waiting) return null;
      const clean = String(text || '').replace(/<\/?[a-z_]+>/g, '').trim();
      return clean ? say(clean, 'claude', t) : say(canned(), 'fallback', t);
    },
    fail(t) { return waiting ? say(canned(), 'fallback', t) : null; },
    get waiting() { return !!waiting; },
  };
}

// 结束时庆祝一下：跳一跳或者跳个舞
const celebrateState = (rnd = Math.random) => (rnd() < 0.5 ? 'jump' : 'dance');

module.exports = { shouldStart, pickState, createCoach, celebrateState };
