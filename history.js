// 读小绒会话的 jsonl，挑出人能看的几种：他说的话、她回的话、别的会话发来的、她发给别人的。只读，不写。
'use strict';

const NOTE_TAIL = /\n+<artifact-content-authored-by-others\/>[\s\S]*$/;

// 去掉聊天框加的前缀：【小绒】和（现在 周二 22:09，正在…）
function cleanUser(t) {
  return String(t).replace(/^【小绒】/, '').replace(/^（现在[^）]*）\n?/, '').trim();
}

function textOf(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  if (content.some((x) => x.type === 'tool_result')) return '';
  return content.filter((x) => x.type === 'text').map((x) => x.text).join('');
}

// 返回 [{kind:'user'|'her'|'peer'|'sent', text, time, who}]，按文件顺序（最新在后）
function parseHistory(raw) {
  const out = [];
  const names = {}; // 会话地址 → 名字（从别人发来的消息里学）
  for (const line of String(raw).split('\n')) {
    if (!line.trim()) continue;
    let d;
    try { d = JSON.parse(line); } catch (_) { continue; }
    if (d.isSidechain) continue;
    const time = d.timestamp || '';
    const m = d.message || {};
    if (d.type === 'user') {
      const o = d.origin;
      if (o && o.kind === 'peer') { // 别的会话发来的
        if (o.from && o.name) names[o.from] = o.name;
        const body = String(o.body || textOf(m.content)).replace(NOTE_TAIL, '').trim();
        if (body) out.push({ kind: 'peer', text: body, time, who: o.name || o.fromSession || '别的会话' });
        continue;
      }
      if (d.isMeta) continue;
      const t = textOf(m.content);
      if (!t || /^\s*</.test(t)) continue; // 系统提示、命令之类
      const c = cleanUser(t);
      if (c) out.push({ kind: 'user', text: c, time });
    } else if (d.type === 'assistant' && Array.isArray(m.content)) {
      for (const x of m.content) {
        if (x.type === 'text' && x.text && x.text.replace(/<\/?[a-z_]+>/g, '').trim()) out.push({ kind: 'her', text: x.text.trim(), time });
        if (x.type === 'tool_use' && x.name === 'SendMessage' && x.input) {
          const to = x.input.to || x.input.recipient || '';
          const msg = x.input.message || x.input.content || '';
          if (msg) out.push({ kind: 'sent', text: String(msg), time, who: names[to] || x.input.recipient_name || to });
        }
      }
    }
  }
  return out;
}

module.exports = { parseHistory, cleanUser };
