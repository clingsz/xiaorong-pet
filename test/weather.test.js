'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const W = require('../weather.js');
const SC = require('../scenes.js');
const fx = require('./fixtures/open-meteo.json');

test('网址只带城市级坐标', () => {
  const u = W.buildUrl(47.61, -122.33);
  assert.match(u, /latitude=47\.61&longitude=-122\.33/);
  assert.match(u, /timezone=America%2FLos_Angeles/);
});

test('天气代码 → 中文和小图标', () => {
  assert.deepStrictEqual(W.codeInfo(0, 1), { text: '晴', emoji: '☀️', kind: 'clear' });
  assert.strictEqual(W.codeInfo(0, 0).emoji, '🌙');
  assert.strictEqual(W.codeInfo(3).text, '阴');
  assert.strictEqual(W.codeInfo(61).kind, 'rain');
  assert.strictEqual(W.codeInfo(95).text, '雷雨');
  assert.strictEqual(W.codeInfo(73).kind, 'snow');
  assert.strictEqual(W.codeInfo(999).text, '天气未知');
});

test('解析真实返回（fixture）+ 小结', () => {
  const w = W.parse(fx);
  assert.strictEqual(w.days.length, 2);
  assert.strictEqual(w.hours.length, 48);
  assert.strictEqual(typeof w.now.temp, 'number');
  assert.match(w.days[0].sunrise, /^\d\d:\d\d$/);
  const now = new Date(fx.current.time);
  const md = W.todayMd(w, now, 'Seattle ');
  for (const k of ['现在', '最高 / 最低', '下雨概率', '日出 / 日落', '一句话']) assert.ok(md.includes(k), k);
  assert.match(W.summary(w, now), /最高 \d+°/);
  assert.ok(JSON.parse(W.logLine(w, now)).summary);
  assert.match(W.contextLine(w, now, 'Seattle '), /^Seattle 天气：/);
});

// 小的人造数据：现在 20:10 多云，21:00 下雨
function fake(code21, nowCode = 2, temp = 8) {
  const hours = [];
  for (let h = 0; h < 24; h++) hours.push({ time: `2026-12-09T${String(h).padStart(2, '0')}:00`, temp, pop: h === 21 && code21 !== 2 ? 80 : 10, code: h === 21 ? code21 : 2 });
  return { now: Object.assign({ temp, feels: temp - 2, precip: 0, code: nowCode }, W.codeInfo(nowCode)),
    days: [{ date: '2026-12-09', max: 9, min: 4, rainMax: 80, sunrise: '07:44', sunset: '16:16', code: 61 }], hours };
}

test('快下雨了：一小时内才提醒，已经在下就不提醒', () => {
  const w = fake(61);
  assert.strictEqual(W.rainSoon(w, new Date('2026-12-09T19:50:00')), null); // 还有 70 分钟
  assert.deepStrictEqual(W.rainSoon(w, new Date('2026-12-09T20:10:00')), { kind: 'rain', at: '2026-12-09T21:00' });
  assert.strictEqual(W.rainSoon(fake(73), new Date('2026-12-09T20:10:00')).kind, 'snow');
  assert.strictEqual(W.rainSoon(fake(61, 63), new Date('2026-12-09T20:10:00')), null);
  assert.strictEqual(W.rainSoon(fake(2), new Date('2026-12-09T20:10:00')), null);
  assert.strictEqual(W.summary(w, new Date('2026-12-09T15:00:00')), '晚上 9 点后有雨，最高 9°');
  assert.strictEqual(W.eveningLine(w, new Date('2026-12-09T20:30:00')), '今晚 8° 左右，晚点会下雨哦～');
  assert.strictEqual(W.eveningLine(fake(2), new Date('2026-12-09T20:30:00')), '今晚 8° 左右，不下雨～');
});

test('挑场景：下雨→咖啡馆，很冷→雪景，夜里还是睡衣', () => {
  const list = SC.listScenes(path.join(__dirname, '..', 'art'));
  const at = (s) => new Date(s);
  assert.deepStrictEqual(W.tags(fake(2, 61)), ['rain']);
  assert.deepStrictEqual(W.tags(fake(2, 2, 0)), ['cold']);
  assert.strictEqual(SC.pickScene(list, at('2026-06-10T20:00:00'), () => 0, [], ['rain']).name, '02-cafe');
  assert.strictEqual(SC.pickScene(list, at('2026-06-10T08:00:00'), () => 0, [], ['rain']).name, '02-cafe'); // 天气比早上优先
  assert.strictEqual(SC.pickScene(list, at('2026-06-10T20:00:00'), () => 0, [], ['cold']).name, '04-winter');
  assert.strictEqual(SC.pickScene(list, at('2026-06-10T23:30:00'), () => 0, [], ['rain']).name, '06-night'); // 夜里还是睡衣
});
