'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const G = require('../gallery.js');
const M = require('../menu.js');

function mkArt() {
  const a = fs.mkdtempSync(path.join(os.tmpdir(), 'pet-gal-'));
  const put = (p) => { fs.mkdirSync(path.dirname(path.join(a, p)), { recursive: true }); fs.writeFileSync(path.join(a, p), ''); };
  ['idle/01.png', 'idle/02.png', 'idle/10.png', 'pat/01.png', 'zzz/01.png', '_weak/01.png', 'backup-1/01.png', 'empty/readme.txt',
    'full/exercise/02.png', 'full/exercise/01.png', 'full/_test/01.png',
    'scenes/02-cafe.png', 'scenes/02-cafe.jpg', 'scenes/01-kitchen.png', 'scenes/scenes.json',
    'scenes-anim/02-cafe-rain.mp4', 'scenes-anim/02-cafe-look.mp4', 'scenes-anim/odd.mp4', 'scenes-anim/_weak/x.mp4', 'scenes-anim/cafe-rain/000.jpg'].forEach(put);
  return a;
}

test('扫图：状态、帧数、顺序、藏起来的文件夹', () => {
  const a = mkArt();
  const tabs = G.scanAll(a, { pat: '摸头', idle: '平常', '02-cafe': '咖啡馆', rain: '下雨' });
  const [face, body, daily] = tabs;
  assert.deepStrictEqual(tabs.map((t) => t.title), ['表情', '动作', '日常']);
  assert.deepStrictEqual(face.items.map((s) => [s.id, s.label, s.frames.length]), [['pat', '摸头', 1], ['idle', '平常', 3], ['zzz', 'zzz', 1]]);
  assert.deepStrictEqual(face.items[1].frames.map((f) => path.basename(f)), ['01.png', '02.png', '10.png']); // 按数字排
  assert.deepStrictEqual(body.items.map((s) => [s.id, s.frames.map((f) => path.basename(f))]), [['exercise', ['01.png', '02.png']]]);
  assert.deepStrictEqual(daily.items.map((s) => [s.id, s.kind, s.label]), [
    ['01-kitchen', 'image', 'kitchen'], ['02-cafe', 'image', '咖啡馆'],
    ['02-cafe-look', 'video', '咖啡馆 · look'], ['02-cafe-rain', 'video', '咖啡馆 · 下雨'], ['odd', 'video', 'odd']]);
  assert.match(daily.items[1].file, /02-cafe\.jpg$/);
  fs.rmSync(a, { recursive: true });
});

test('真实的 art：三个分页都有东西', () => {
  const tabs = G.scanAll(path.join(__dirname, '..', 'art'));
  for (const t of tabs) assert.ok(t.items.length > 0, t.title);
  assert.ok(!tabs[2].items.some((i) => /_weak/.test(i.file)));
});

test('⋯ 菜单', () => {
  assert.deepStrictEqual(M.menuRows(false).map((r) => r.id), ['panel', 'history', 'scene', 'gallery', 'exercise', 'mute', 'keys']);
  assert.ok(M.menuRows(false).every((r) => r.emoji && r.label && [...r.label].length <= 4));
  assert.deepStrictEqual(M.menuRows(false)[5], { id: 'mute', emoji: '🔔', label: '声音' });
  assert.deepStrictEqual(M.menuRows(true)[5], { id: 'mute', emoji: '🔇', label: '静音' });
  assert.strictEqual(M.prettyKey('Command+Alt+P'), '⌘⌥P');
  const cfg = require('../schedule.example.json');
  const keys = M.keyRows(cfg.hotkeys);
  assert.ok(keys.length >= 6);
  assert.deepStrictEqual(keys[0], { keys: '⌘⌥P', label: '出来 / 藏起来' });
});
