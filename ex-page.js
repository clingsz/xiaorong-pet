'use strict';
// 陪练全屏页：她的大图按 4–5 帧/秒换，右边大气泡，倒计时，✕ 和 Esc 退出；别处点了没反应
const $ = (id) => document.getElementById(id);
let frames = {}, state = 'wave', i = 0, typer = null, typing = 30;
function cur() { return frames[state] || frames.exercise || frames.stand || []; }
setInterval(() => { const f = cur(); if (f.length) $('sprite').src = f[(i++) % f.length]; }, 220);
function chime(muted) {
  if (muted) return;
  const ac = new AudioContext(), t0 = ac.currentTime;
  [[659.25, 0], [880, 0.15], [1318.5, 0.3]].forEach(([hz, dt]) => {
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = 'sine'; o.frequency.value = hz;
    g.gain.setValueAtTime(0, t0 + dt); g.gain.linearRampToValueAtTime(0.12, t0 + dt + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dt + 0.9);
    o.connect(g).connect(ac.destination); o.start(t0 + dt); o.stop(t0 + dt + 1);
  });
}
function showLine(text) {
  clearInterval(typer);
  const b = $('bubble'), chars = [...text];
  b.textContent = '';
  let k = 0;
  typer = setInterval(() => { b.textContent += chars[k++] || ''; if (k >= chars.length) clearInterval(typer); }, typing);
}
const pad = (n) => String(n).padStart(2, '0');
window.pet.on('ex-tick', (d) => {
  $('clock').textContent = `${pad(Math.floor(d.left / 60))}:${pad(d.left % 60)}`;
  if (d.state !== state) { state = d.state; i = 0; }
});
window.pet.on('ex-line', showLine);
$('x').addEventListener('click', () => window.pet.exExit());
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') window.pet.exExit(); });
window.pet.exInit().then((d) => {
  frames = d.frames || {};
  $('her').classList.toggle('half', !!d.half);
  if (d.bg) { // 公园做背景，调暗一点
    const el = document.createElement(d.bg.kind === 'video' ? 'video' : 'img');
    if (d.bg.kind === 'video') Object.assign(el, { loop: true, muted: true, autoplay: true });
    el.src = d.bg.url; $('bg').appendChild(el);
  }
  chime(d.muted);
});
