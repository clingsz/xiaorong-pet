// 相册：现扫 art/ 下面的文件夹，新画的图放进去就出现，不用改代码、不用重新打包。
'use strict';
const fs = require('fs');
const path = require('path');

const RESERVED = ['full', 'scenes', 'scenes-anim'];
const hidden = (n) => n.startsWith('_') || n.startsWith('.') || /^backup/i.test(n);
const isDir = (p) => { try { return fs.statSync(p).isDirectory(); } catch (_) { return false; } };
const ls = (d) => { try { return fs.readdirSync(d); } catch (_) { return []; } };
const byNum = (a, b) => a.localeCompare(b, undefined, { numeric: true });

// 排序：names 里写过的按写的顺序在前，其余按字母
function orderBy(names) {
  const keys = Object.keys(names || {});
  return (a, b) => {
    const ia = keys.indexOf(a), ib = keys.indexOf(b);
    if (ia >= 0 && ib >= 0) return ia - ib;
    if (ia >= 0) return -1;
    if (ib >= 0) return 1;
    return a.localeCompare(b);
  };
}

// 一层文件夹 = 一个状态，里面的 png 是帧
function scanStates(dir, names = {}, skip = []) {
  return ls(dir).filter((n) => !hidden(n) && !skip.includes(n) && isDir(path.join(dir, n)))
    .map((n) => ({ id: n, frames: ls(path.join(dir, n)).filter((f) => /\.png$/i.test(f) && !hidden(f)).sort(byNum).map((f) => path.join(dir, n, f)) }))
    .filter((s) => s.frames.length)
    .sort((a, b) => orderBy(names)(a.id, b.id));
}

// 场景：每张静图一项，后面跟着它的 mp4（文件名以场景名开头）；对不上的 mp4 放最后
function scanScenes(artDir) {
  const sd = path.join(artDir, 'scenes'), ad = path.join(artDir, 'scenes-anim');
  const stills = {};
  for (const f of ls(sd)) {
    const m = f.match(/^(.+)\.(jpe?g|png)$/i);
    if (!m || hidden(f)) continue;
    if (!stills[m[1]] || /jpe?g/i.test(m[2])) stills[m[1]] = path.join(sd, f);
  }
  const mp4s = ls(ad).filter((f) => /\.mp4$/i.test(f) && !hidden(f)).sort(byNum);
  const used = new Set(), out = [];
  for (const name of Object.keys(stills).sort(byNum)) {
    out.push({ id: name, scene: name, kind: 'image', file: stills[name] });
    for (const v of mp4s) if (v.startsWith(name + '-') || v === name + '.mp4') {
      used.add(v);
      out.push({ id: v.replace(/\.mp4$/i, ''), scene: name, kind: 'video', file: path.join(ad, v) });
    }
  }
  for (const v of mp4s) if (!used.has(v)) out.push({ id: v.replace(/\.mp4$/i, ''), scene: null, kind: 'video', file: path.join(ad, v) });
  return out;
}

// 三个分页：表情（半身）、动作（全身）、日常（场景）
function scanAll(artDir, names = {}) {
  const label = (id) => names[id] || id;
  const sceneLabel = (it) => {
    if (it.kind === 'image') return names[it.id] || it.id.replace(/^\d+-/, '');
    const base = it.scene ? (names[it.scene] || it.scene.replace(/^\d+-/, '')) : '';
    const variant = it.scene ? it.id.slice(it.scene.length + 1) : it.id;
    return base ? `${base} · ${names[variant] || variant}` : variant;
  };
  return [
    { id: 'face', title: '表情', items: scanStates(artDir, names, RESERVED).map((s) => Object.assign(s, { kind: 'frames', label: label(s.id), half: true })) },
    { id: 'body', title: '动作', items: scanStates(path.join(artDir, 'full'), names).map((s) => Object.assign(s, { kind: 'frames', label: label(s.id), full: true })) },
    { id: 'daily', title: '日常', items: scanScenes(artDir).map((s) => Object.assign(s, { label: sceneLabel(s) })) },
  ];
}

module.exports = { scanStates, scanScenes, scanAll, hidden };
