'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const S = require('../schedule.js');
const cfg = S.loadConfig(path.join(__dirname, '..', 'schedule.example.json'));

// 2026-12-08 是周二，2026-12-09 周三，2026-12-11 周五
const at = (d, hms) => new Date(`${d}T${hms}`);

test('当前时段', () => {
  assert.strictEqual(S.currentSlot(cfg, at('2026-12-09', '20:29:59')), null);
  assert.strictEqual(S.currentSlot(cfg, at('2026-12-09', '20:30:00')).slot.name, '自由时间');
  const c = S.currentSlot(cfg, at('2026-12-09', '21:15:00'));
  assert.strictEqual(c.slot.name, '兴趣时间');
  assert.strictEqual(c.minutesLeft, 45);
  assert.strictEqual(S.currentSlot(cfg, at('2026-12-09', '23:59:30')).slot.name, '睡觉');
  assert.strictEqual(S.currentSlot(cfg, at('2026-12-09', '22:25:00')).slot.name, '锻炼');
  assert.strictEqual(S.currentSlot(cfg, at('2026-12-09', '22:25:00')).minutesLeft, 10);
  assert.strictEqual(S.currentSlot(cfg, at('2026-12-09', '22:35:00')).slot.name, '玩');
  assert.strictEqual(S.nextEvent(cfg, at('2026-12-09', '22:19:59')).slot.name, '锻炼');
  assert.strictEqual(S.currentSlot(cfg, at('2026-12-09', '12:00:00')), null);
});

test('周二/周五 22:00 换格子', () => {
  assert.strictEqual(S.currentSlot(cfg, at('2026-12-09', '22:05:00')).slot.name, '明天计划');
  assert.strictEqual(S.currentSlot(cfg, at('2026-12-08', '22:05:00')).slot.name, '整理房间');
  assert.strictEqual(S.currentSlot(cfg, at('2026-12-11', '22:05:00')).slot.name, '整理房间');
  assert.strictEqual(S.currentSlot(cfg, at('2026-12-12', '22:05:00')).slot.name, '明天计划');
  const pb = S.slotsFor(cfg, at('2026-12-09', '00:00:00'))[2];
  assert.ok(pb.lines.every((l) => l.includes('明天') || l.includes('一两件')));
});

test('结束前两分钟提醒', () => {
  const ev = S.eventsFor(cfg, at('2026-12-09', '00:00:00'));
  const hu = ev.filter((e) => e.type === 'headsup').map((e) => e.at.toTimeString().slice(0, 5));
  assert.deepStrictEqual(hu, ['20:58', '21:58', '22:18', '22:33', '23:13', '23:28']);
  const e = S.nextEvent(cfg, at('2026-12-09', '21:57:00'));
  assert.strictEqual(e.type, 'headsup');
  assert.strictEqual(S.speechFor(cfg, e, () => 0).state, 'urge');
});

test('下一个事件', () => {
  let e = S.nextEvent(cfg, at('2026-12-09', '21:59:50'));
  assert.strictEqual(e.type, 'start');
  assert.strictEqual(e.slot.name, '明天计划');
  assert.strictEqual(+e.at, +at('2026-12-09', '22:00:00'));
  e = S.nextEvent(cfg, at('2026-12-09', '23:45:00'));
  assert.strictEqual(+e.at, +at('2026-12-10', '20:30:00'));
  e = S.nextEvent(cfg, at('2026-12-07', '23:50:00')); // 周一深夜 → 周二
  assert.strictEqual(e.slot.name, '自由时间');
  const between = S.eventsBetween(cfg, at('2026-12-09', '22:59:00'), at('2026-12-09', '23:15:00'));
  assert.deepStrictEqual(between.map((x) => x.type + x.slot.name), ['headsup玩', 'start睡前读书']);
  assert.strictEqual(S.speechFor(cfg, between[1], () => 0).state, 'yawn');
});

test('刚结束 + 假时间', () => {
  assert.strictEqual(S.justFinished(cfg, at('2026-12-09', '22:02:00')).name, '兴趣时间');
  assert.strictEqual(S.justFinished(cfg, at('2026-12-09', '22:10:00')), null);
  const real = +at('2026-12-01', '10:00:00');
  assert.strictEqual(S.fakeOffset('2026-12-01T10:00:05', real), 5000);
  assert.strictEqual(S.fakeOffset('', real), 0);
});

test('共用的 plan 文件 + 台词合并', () => {
  const plan = S.loadPlan(S.DEFAULT_PLAN);
  assert.ok(plan.slots.length >= 7);
  const m = S.mergeConfig({ lines: { 玩: ['开玩～'] } }, { swapDays: [2], slots: [
    { start: '20:00', end: '21:00', name: '玩', note: 'x' },
    { start: '21:00', end: '22:00', name: '新格子', note: '随便做点啥。后面不要' },
  ] });
  assert.deepStrictEqual(m.slots[0].lines, ['开玩～']);
  assert.deepStrictEqual(m.slots[1].lines, ['新格子时间到啦～随便做点啥']);
  assert.deepStrictEqual(m.swapDays, [2]);
  assert.strictEqual(m.headsUpMinutes, 2);
  // 真配置里每一格（含换班）都有自己写的台词
  for (const d of ['2026-12-08', '2026-12-09']) for (const s of S.slotsFor(cfg, new Date(d + 'T12:00:00'))) assert.ok(!/时间到啦～/.test(s.lines[0]) || s.name === '玩', s.name);
});
