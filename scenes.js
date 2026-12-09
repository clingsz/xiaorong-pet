// 场景图：列出有哪些、优先用动起来的 mp4、按时间挑一张。纯逻辑，方便测试。
'use strict';
const fs = require('fs');
const path = require('path');

// 读 art/scenes 和 art/scenes-anim。每次都现读，新放进去的 mp4 不用重新打包。
// 返回 [{ name, still, videos: [], bubble, desc, hours, months }]
function listScenes(artDir) {
  const dir = path.join(artDir, 'scenes'), animDir = path.join(artDir, 'scenes-anim');
  let meta = {};
  try { meta = JSON.parse(fs.readFileSync(path.join(dir, 'scenes.json'), 'utf8')); } catch (_) {}
  const files = fs.existsSync(dir) ? fs.readdirSync(dir) : [];
  const anims = fs.existsSync(animDir) ? fs.readdirSync(animDir).filter((f) => /\.mp4$/i.test(f)) : [];
  const byName = {};
  for (const f of files) {
    const m = f.match(/^(.+)\.(jpe?g|png)$/i);
    if (!m) continue;
    const s = byName[m[1]] || (byName[m[1]] = { name: m[1] });
    if (!s.still || /jpe?g/i.test(m[2])) s.still = path.join(dir, f); // 有 jpg 用 jpg（小，打开快）
  }
  return Object.values(byName).sort((a, b) => a.name.localeCompare(b.name)).map((s) => Object.assign({
    bubble: 'right', desc: '', videos: anims.filter((a) => a.startsWith(s.name + '-') || a === s.name + '.mp4').sort().map((a) => path.join(animDir, a)),
  }, meta[s.name] || {}, s));
}

// 显示什么：有 mp4 就用 mp4（几个里随便挑），没有就用静图
function mediaFor(scene, rnd = Math.random) {
  if (scene.videos && scene.videos.length) return { kind: 'video', file: scene.videos[Math.floor(rnd() * scene.videos.length)] };
  return { kind: 'image', file: scene.still };
}

function inHours(h, [a, b]) { return a <= b ? h >= a && h <= b : h >= a || h <= b; } // [22,4] 跨午夜

// 按现在的时间 / 季节 / 天气挑：合适的里面挑（七成），否则随便一张；exclude 里的不选
// 顺序：夜里这种 strongHours 的时间段 > 天气（下雨→咖啡馆，下雪或很冷→雪景）> 其他时间段 > 季节
function pickScene(scenes, date, rnd = Math.random, exclude = [], weatherTags = []) {
  const pool = scenes.filter((s) => !exclude.includes(s.name));
  if (!pool.length) return scenes[0] || null;
  const h = date.getHours(), mo = date.getMonth() + 1;
  const byHour = pool.filter((s) => s.hours && inHours(h, s.hours));
  const byWeather = pool.filter((s) => (s.weather || []).some((t) => weatherTags.includes(t)));
  const byMonth = pool.filter((s) => s.months && s.months.includes(mo));
  const strong = byHour.filter((s) => s.strongHours);
  const fit = strong.length ? strong : byWeather.length ? byWeather : byHour.length ? byHour : byMonth;
  if (fit.length && rnd() < 0.7) return fit[Math.floor(rnd() * fit.length)];
  return pool[Math.floor(rnd() * pool.length)];
}

function byName(scenes, name) { return scenes.find((s) => s.name === name || s.name.startsWith(name)) || null; }

module.exports = { listScenes, mediaFor, pickScene, byName, inHours };
