'use strict';
// 相册：上面分页，左边大图（帧动画 / 视频），右边缩略图。点缩略图只是看；「让她做这个」才会让小窗的她动。
const $ = (id) => document.getElementById(id);
let tabs = [], tab = 0, idx = 0, anim = null;

function renderTabs() {
  document.querySelectorAll('.tab').forEach((b) => b.remove());
  tabs.forEach((t, i) => {
    const b = document.createElement('button');
    b.className = 'tab' + (i === tab ? ' on' : '');
    b.innerHTML = '<span class="t"></span><span class="n"></span>';
    b.querySelector('.t').textContent = t.title; b.querySelector('.n').textContent = t.items.length;
    b.addEventListener('click', () => { tab = i; idx = 0; renderTabs(); renderGrid(); show(0); });
    $('tabs').insertBefore(b, $('x'));
  });
}
function thumb(it) {
  if (it.kind === 'video') { const v = document.createElement('video'); v.muted = true; v.preload = 'metadata'; v.src = it.url + '#t=0.5'; return v; }
  const im = document.createElement('img'); im.loading = 'lazy'; im.src = it.kind === 'frames' ? it.frames[0] : it.url; return im;
}
function renderGrid() {
  const g = $('grid'); g.innerHTML = '';
  const items = tabs[tab] ? tabs[tab].items : [];
  if (!items.length) { g.innerHTML = '<div class="empty">这里还没有图</div>'; return; }
  items.forEach((it, i) => {
    const c = document.createElement('button');
    c.className = 'cell' + (tabs[tab].id === 'daily' ? ' daily' : '') + (i === idx ? ' sel' : '');
    const t = document.createElement('div'); t.className = 't'; t.appendChild(thumb(it));
    if (it.kind === 'video') { const p = document.createElement('span'); p.className = 'play'; p.textContent = '▶'; t.appendChild(p); }
    const l = document.createElement('div'); l.className = 'l'; l.textContent = it.label;
    c.append(t, l);
    c.addEventListener('click', () => show(i));
    g.appendChild(c);
  });
}
function show(i) {
  const items = tabs[tab] ? tabs[tab].items : [];
  if (!items.length) { $('stage').innerHTML = ''; $('name').textContent = ''; $('sub').textContent = ''; $('do').classList.add('hidden'); return; }
  idx = ((i % items.length) + items.length) % items.length;
  const it = items[idx];
  clearInterval(anim);
  const st = $('stage'); st.innerHTML = '';
  st.classList.toggle('cover', tabs[tab].id === 'daily');
  if (it.kind === 'video') {
    const v = document.createElement('video'); Object.assign(v, { loop: true, muted: true, autoplay: true, playsInline: true }); v.src = it.url;
    st.appendChild(v); v.play().catch(() => {});
  } else if (it.kind === 'frames') {
    const im = document.createElement('img'); im.src = it.frames[0]; st.appendChild(im);
    let k = 0;
    if (it.frames.length > 1) anim = setInterval(() => { im.src = it.frames[(++k) % it.frames.length]; }, 220); // 约 4.5 帧/秒
  } else { const im = document.createElement('img'); im.src = it.url; st.appendChild(im); }
  $('name').textContent = it.label;
  $('sub').textContent = it.kind === 'frames' ? `${it.frames.length} 帧` : it.kind === 'video' ? '动起来的' : '';
  $('do').classList.toggle('hidden', it.kind !== 'frames');
  document.querySelectorAll('.cell').forEach((c, j) => c.classList.toggle('sel', j === idx));
  const sel = document.querySelectorAll('.cell')[idx]; if (sel) sel.scrollIntoView({ block: 'nearest' });
}
$('do').addEventListener('click', () => { const it = tabs[tab].items[idx]; if (it) window.pet.galDo({ id: it.id, full: it.full }); });
$('x').addEventListener('click', () => window.pet.galExit());
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') window.pet.galExit();
  else if (e.key === 'ArrowRight') show(idx + 1);
  else if (e.key === 'ArrowLeft') show(idx - 1);
});
window.pet.galData().then((d) => { tabs = d; renderTabs(); renderGrid(); show(0); });
