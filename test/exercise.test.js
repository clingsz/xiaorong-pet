'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const E = require('../exercise.js');
const S = require('../schedule.js');
const cfg = S.loadConfig(path.join(__dirname, '..', 'schedule.example.json'));

test('22:20 锻炼开始时进全屏，别的不进', () => {
  const ev = S.eventsBetween(cfg, new Date('2026-12-09T22:19:50'), new Date('2026-12-09T22:20:00'));
  assert.strictEqual(ev.length, 1);
  assert.strictEqual(ev[0].slot.name, '锻炼');
  assert.ok(E.shouldStart(ev[0]));
  const others = S.eventsFor(cfg, new Date('2026-12-09T12:00:00')).filter(E.shouldStart);
  assert.deepStrictEqual(others.map((e) => e.slot.name), ['锻炼']);
  assert.ok(cfg.exercise.lines.length >= 8);
});

test('动作：最后 3 分钟拉伸，平时多是锻炼', () => {
  assert.strictEqual(E.pickState(600, 170, () => 0.5), 'stretch');
  assert.strictEqual(E.pickState(5, 800, () => 0.5), 'wave');
  assert.strictEqual(E.pickState(100, 600, () => 0.5), 'exercise');
  assert.strictEqual(E.pickState(100, 600, () => 0.01), 'drink');
  assert.strictEqual(E.pickState(100, 600, () => 0.3), 'cheer');
  const n = Array.from({ length: 100 }, (_, i) => E.pickState(100, 600, () => i / 100));
  assert.ok(n.filter((x) => x === 'cheer').length >= 25, '常常加油');
  assert.ok(!n.includes('sleep') && !n.includes('sit'));
  assert.strictEqual(E.celebrateState(() => 0.1), 'jump');
  assert.strictEqual(E.celebrateState(() => 0.9), 'dance');
});

test('说话节奏：45–60 秒一句，Claude 慢了用备用，晚到的不要', () => {
  const c = E.createCoach({ lines: ['a', 'b'], rnd: () => 0, firstDelay: 0, timeoutMs: 20000 });
  const t0 = 1e6, end = t0 + 15 * 60000;
  c.start(t0, end);
  const ask = c.tick(t0);
  assert.strictEqual(ask.type, 'ask');
  assert.match(ask.prompt, /第 1 分钟，还剩 15 分钟/);
  assert.strictEqual(c.tick(t0 + 1000), null); // 等着呢
  const ok = c.reply('加油呀～', t0 + 3000);
  assert.deepStrictEqual([ok.source, ok.text], ['claude', '加油呀～']);
  assert.strictEqual(c.tick(t0 + 3000 + 44000), null); // 不到 45 秒
  const ask2 = c.tick(t0 + 3000 + 45000);
  assert.strictEqual(ask2.type, 'ask');
  const fb = c.tick(t0 + 3000 + 45000 + 20000); // 20 秒没回
  assert.deepStrictEqual([fb.type, fb.source], ['line', 'fallback']);
  assert.strictEqual(c.reply('晚到的', t0 + 70000 + 30000), null);
  // 出错也用备用，而且不和上一句一样
  const t3 = t0 + 70000 + 46000 + 45000;
  assert.strictEqual(c.tick(t3).type, 'ask');
  const f2 = c.fail(t3 + 100);
  assert.strictEqual(f2.source, 'fallback');
  assert.notStrictEqual(f2.text, fb.text);
  // 快结束了（不到 20 秒）就不再问
  const c2 = E.createCoach({ firstDelay: 0 });
  c2.start(0, 10000);
  assert.strictEqual(c2.tick(0), null);
});
