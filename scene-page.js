'use strict';
// 看看小绒：一张场景（有 mp4 就放视频），空的那边放气泡；←/→ 或箭头换图；Esc / ✕ 退出
const $ = (id) => document.getElementById(id);
let typer = null;
function chime() {
  const ac = new AudioContext(), t0 = ac.currentTime;
  [[880, 0], [1318.5, 0.16]].forEach(([hz, dt]) => {
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = 'sine'; o.frequency.value = hz;
    g.gain.setValueAtTime(0, t0 + dt); g.gain.linearRampToValueAtTime(0.12, t0 + dt + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dt + 0.9);
    o.connect(g).connect(ac.destination); o.start(t0 + dt); o.stop(t0 + dt + 1);
  });
}
window.pet.on('sc-mode', (d) => { document.body.classList.toggle('auto', !!d.auto); if (d.chime) chime(); });
window.pet.on('sc-show', (d) => {
  const st = $('stage');
  st.innerHTML = '';
  let el;
  if (d.kind === 'video') { el = document.createElement('video'); Object.assign(el, { loop: true, muted: true, autoplay: true, playsInline: true }); }
  else el = document.createElement('img');
  el.src = d.url;
  st.appendChild(el);
  if (d.kind === 'video') el.play().catch(() => {});
  $('bubble').className = d.bubble === 'left' ? 'left' : 'right';
  clearInterval(typer); $('bubble').textContent = '';
});
window.pet.on('sc-line', (text) => {
  clearInterval(typer);
  const b = $('bubble'), chars = [...text];
  b.textContent = '';
  let k = 0;
  typer = setInterval(() => { b.textContent += chars[k++] || ''; if (k >= chars.length) clearInterval(typer); }, 36);
});
$('x').addEventListener('click', () => window.pet.scExit());
$('prev').addEventListener('click', () => window.pet.scNav(-1));
$('next').addEventListener('click', () => window.pet.scNav(1));
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') window.pet.scExit();
  else if (e.key === 'ArrowLeft') window.pet.scNav(-1);
  else if (e.key === 'ArrowRight') window.pet.scNav(1);
});
