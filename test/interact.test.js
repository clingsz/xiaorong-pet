'use strict';
const test = require('node:test');
const assert = require('node:assert');
const I = require('../interact.js');

test('反应不重复上一次', () => {
  for (let i = 0; i < 50; i++) assert.notStrictEqual(I.pickReaction(['a', 'b', 'c'], 'b'), 'b');
  assert.strictEqual(I.pickReaction(['a'], 'a'), 'a');
});

test('连点 4 下（2 秒内）头晕', () => {
  const t = I.clickTracker();
  assert.deepStrictEqual([0, 500, 1000].map((x) => t.click(x)), [false, false, false]);
  assert.strictEqual(t.click(1500), true);
  const t2 = I.clickTracker();
  assert.deepStrictEqual([0, 900, 1800, 2700].map((x) => t2.click(x)), [false, false, false, false]);
});

test('出界弹回 + 缓动 + 摆动会停', () => {
  const wa = { x: 0, y: 25, width: 1440, height: 875 };
  assert.deepStrictEqual(I.clampDelta({ x: 1400, y: 800, width: 200, height: 200 }, wa), { dx: -160, dy: -100 });
  assert.deepStrictEqual(I.clampDelta({ x: -50, y: 0, width: 200, height: 200 }, wa), { dx: 50, dy: 25 });
  assert.deepStrictEqual(I.clampDelta({ x: 100, y: 100, width: 200, height: 200 }, wa), { dx: 0, dy: 0 });
  assert.ok(Math.abs(I.easeOutBack(0)) < 1e-9);
  assert.ok(Math.abs(I.easeOutBack(1) - 1) < 1e-9);
  assert.ok(Math.max(...[0.6, 0.7, 0.8].map((t) => I.easeOutBack(t))) > 1); // 冲过头
  assert.strictEqual(I.swingTarget(5000), 25);
  assert.strictEqual(I.swingTarget(-5000), -25);
  let s = { angle: 20, vel: 0 }, maxNeg = 0;
  for (let i = 0; i < 180; i++) { s = I.swingStep(s, 0, 1 / 60); maxNeg = Math.min(maxNeg, s.angle); }
  assert.ok(maxNeg < -1, '会晃过去一点');
  assert.ok(Math.abs(s.angle) < 1.5, '3 秒内基本停下');
});

test('反应分量：love/shh 少见，11 点前没有 sleepy', () => {
  const names = ['happy', 'love', 'sleepy', 'shh'];
  const w = I.reactionWeights(21);
  assert.strictEqual(w.sleepy, 0);
  assert.ok(w.love < 1 && w.shh < 1);
  const count = {};
  for (let i = 0; i < 1000; i++) { const n = I.pickReaction(names, '', () => i / 1000, w); count[n] = (count[n] || 0) + 1; }
  assert.ok(!count.sleepy);
  assert.ok(count.happy > count.love * 2);
  const late = I.reactionWeights(23);
  assert.ok(late.sleepy > 1 && late.shh === 1);
  assert.notStrictEqual(I.pickReaction(names, 'happy', () => 0, late), 'happy');
});

test('idle 小剧本和说话嘴型', () => {
  assert.deepStrictEqual(I.IDLE8.blink.slice(0, 3), [3, 4, 5]);
  assert.strictEqual(I.idleNext(1000, () => 0.5), 'breathe');
  assert.strictEqual(I.idleNext(6000, () => 0.5), 'blink');
  assert.strictEqual(I.idleNext(1000, () => 0.01), 'sway');
  let prev = 0;
  for (let i = 0; i < 50; i++) {
    const t = I.talkNext(prev, 6);
    assert.ok(t.frame >= 0 && t.frame < 6 && t.ms >= 70 && t.ms <= 200);
    if (t.frame) assert.notStrictEqual(t.frame, prev);
    prev = t.frame;
  }
});
