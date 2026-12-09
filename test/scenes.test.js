'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const SC = require('../scenes.js');

test('真的场景图：8 张，气泡方向都写了', () => {
  const list = SC.listScenes(path.join(__dirname, '..', 'art'));
  assert.ok(list.length >= 8);
  for (const s of list) {
    assert.ok(['left', 'right'].includes(s.bubble), s.name);
    assert.ok(s.desc, s.name);
    assert.match(s.still, /\.jpe?g$/);
  }
  assert.strictEqual(SC.byName(list, '01-kitchen').bubble, 'left');
  assert.strictEqual(SC.byName(list, '06').name, '06-night');
});

test('有 mp4 就用 mp4，新放进去的马上能看到', () => {
  const art = fs.mkdtempSync(path.join(os.tmpdir(), 'pet-scenes-'));
  fs.mkdirSync(path.join(art, 'scenes'));
  fs.writeFileSync(path.join(art, 'scenes', '02-cafe.png'), '');
  fs.writeFileSync(path.join(art, 'scenes', '02-cafe.jpg'), '');
  fs.writeFileSync(path.join(art, 'scenes', '05-exercise.png'), '');
  let s = SC.listScenes(art);
  assert.deepStrictEqual(SC.mediaFor(s[0]), { kind: 'image', file: path.join(art, 'scenes', '02-cafe.jpg') });
  assert.strictEqual(SC.mediaFor(s[1]).file, path.join(art, 'scenes', '05-exercise.png'));
  fs.mkdirSync(path.join(art, 'scenes-anim'));
  fs.writeFileSync(path.join(art, 'scenes-anim', '02-cafe-rain.mp4'), '');
  fs.mkdirSync(path.join(art, 'scenes-anim', '02-cafe-rain')); // 帧文件夹不算
  s = SC.listScenes(art);
  assert.deepStrictEqual(SC.mediaFor(s[0], () => 0), { kind: 'video', file: path.join(art, 'scenes-anim', '02-cafe-rain.mp4') });
  assert.strictEqual(SC.mediaFor(s[1]).kind, 'image');
  fs.rmSync(art, { recursive: true });
});

test('按时间挑：夜里睡衣、早上厨房、冬天下雪', () => {
  const list = SC.listScenes(path.join(__dirname, '..', 'art'));
  const at = (s) => new Date(s);
  assert.strictEqual(SC.pickScene(list, at('2026-06-10T23:30:00'), () => 0).name, '06-night');
  assert.strictEqual(SC.pickScene(list, at('2026-06-10T08:00:00'), () => 0).name, '01-kitchen');
  assert.strictEqual(SC.pickScene(list, at('2026-12-10T14:00:00'), () => 0).name, '02-cafe'); // 下午 + 冬天：先到先得
  const winter = new Set();
  for (let i = 0; i < 10; i++) winter.add(SC.pickScene(list, at('2026-12-10T20:00:00'), () => i / 10 * 0.69).name);
  assert.deepStrictEqual([...winter], ['04-winter']); // 冬天晚上 8 点只有雪景合适
  assert.notStrictEqual(SC.pickScene(list, at('2026-12-10T20:00:00'), () => 0.9).name, undefined); // 三成随机
  assert.strictEqual(SC.pickScene(list, at('2026-06-10T23:30:00'), () => 0, ['06-night']).name !== '06-night', true);
  assert.ok(SC.inHours(2, [22, 4]) && !SC.inHours(12, [22, 4]));
});
