'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { EventEmitter } = require('node:events');
const C = require('../chat.js');

test('参数：常驻 stream-json，新建 / resume，工具限制', () => {
  const a = C.buildArgs({ sessionId: 'abc', exists: false, name: '小绒', persona: 'P' });
  assert.deepStrictEqual(a.slice(0, 3), ['-p', '--session-id', 'abc']);
  const b = C.buildArgs({ sessionId: 'abc', exists: true, model: 'sonnet', persona: 'P', name: '小绒' });
  assert.deepStrictEqual(b.slice(0, 3), ['-p', '--resume', 'abc']);
  const v = (k) => b[b.indexOf(k) + 1];
  assert.strictEqual(v('--name'), '小绒');
  assert.strictEqual(v('--input-format'), 'stream-json');
  assert.strictEqual(v('--output-format'), 'stream-json');
  assert.strictEqual(v('--model'), 'sonnet');
  assert.strictEqual(v('--append-system-prompt'), 'P');
  assert.ok(v('--tools').includes('SendMessage') && v('--tools').includes('ListAgents') && !v('--tools').includes('Bash'));
  assert.ok(v('--disallowedTools').includes('Bash') && v('--disallowedTools').includes('Write'));
  assert.ok(!b.includes('--no-session-persistence'));
  assert.strictEqual(C.sessionFile('/Users/a/b.c', 'id', '/H'), '/H/.claude/projects/-Users-a-b-c/id.jsonl');
  assert.deepStrictEqual(JSON.parse(C.userLine('你好')), { type: 'user', message: { role: 'user', content: '你好' } });
  assert.ok(C.childEnv({ PATH: '/usr/bin', HOME: '/Users/x' }).PATH.includes('/Users/x/.local/bin'));
});

const L = (o) => JSON.stringify(o) + '\n';
const user = (t) => L({ type: 'user', message: { role: 'user', content: t } });
const delta = (t) => L({ type: 'stream_event', event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: t } } });
const result = (r = 'x', err = false) => L({ type: 'result', subtype: 'success', is_error: err, result: r });

test('读 stream-json：片段、回显、结果，切块也行', () => {
  const got = { text: [], user: [], res: [] };
  const p = C.streamParser({ onText: (t) => got.text.push(t), onUser: (t) => got.user.push(t), onResult: (m, t) => got.res.push(t) });
  const s = user('你好') + delta('好') + delta('呀') + L({ type: 'assistant', message: { content: [{ type: 'text', text: '好呀' }] } })
    + L({ type: 'user', message: { content: [{ type: 'tool_result', content: 'x' }] } }) + result() + 'junk\n';
  for (let i = 0; i < s.length; i += 5) p.feed(s.slice(i, i + 5));
  assert.deepStrictEqual(got, { text: ['好', '呀'], user: ['你好'], res: ['好呀'] });
});

function fakeSpawn() {
  const kids = [];
  const fn = () => {
    const c = new EventEmitter();
    c.pid = 4242;
    c.stdout = new EventEmitter(); c.stdout.setEncoding = () => {};
    c.stderr = new EventEmitter(); c.stderr.setEncoding = () => {};
    c.written = [];
    c.stdin = new EventEmitter(); c.stdin.write = (s) => c.written.push(JSON.parse(s));
    c.kill = () => setImmediate(() => c.emit('close', 143));
    c.out = (s) => c.stdout.emit('data', s);
    kids.push(c);
    return c;
  };
  fn.kids = kids;
  return fn;
}
const mk = (spawn, extra) => new C.LiveChat(Object.assign({ bin: 'claude', cwd: '/', sessionId: 's', name: '小绒', spawn, exists: () => false, firstTag: '【小绒】', backoff: [5] }, extra));

test('聊天框一轮 + 别的会话发来的一轮', () => {
  const sp = fakeSpawn(); const lc = mk(sp); const ev = [];
  lc.on('turn-start', (s) => ev.push('start:' + s));
  lc.on('text', (t, s) => ev.push(s + ':' + t));
  lc.on('turn-end', (s, r) => ev.push('end:' + s + ':' + r.text));
  lc.start();
  const c = sp.kids[0];
  assert.strictEqual(lc.send('你好'), 'ok');
  assert.strictEqual(lc.send('再来'), 'busy');
  assert.strictEqual(c.written[0].message.content, '【小绒】你好'); // 新会话第一句带标记
  c.out(user('【小绒】你好') + delta('嗨') + result());
  assert.strictEqual(lc.send('第二句'), 'ok');
  assert.strictEqual(c.written[1].message.content, '第二句');
  c.out(delta('第二') + result());
  c.out(user('<cross-session message from 别的会话>') + delta('收到啦') + result()); // 别处来的
  assert.deepStrictEqual(ev, ['start:chat', 'chat:嗨', 'end:chat:嗨', 'start:chat', 'chat:第二', 'end:chat:第二',
    'start:inbox', 'inbox:收到啦', 'end:inbox:收到啦']);
  lc.stop();
});

test('超时、进程挂了会重开、旧 PID', async () => {
  const sp = fakeSpawn(); const lc = mk(sp, { timeoutMs: 20 }); const errs = []; const st = [];
  lc.on('chat-error', (w) => errs.push(w));
  lc.on('status', (s) => st.push(s));
  lc.start();
  lc.send('喂');
  await new Promise((ok) => setTimeout(ok, 60));
  assert.strictEqual(errs[0], 'timeout');
  assert.ok(sp.kids.length >= 2, '超时后重开了');
  lc.send('喂2');
  sp.kids[sp.kids.length - 1].emit('close', 1);
  assert.strictEqual(errs[1], 'died');
  assert.strictEqual(lc.send('喂3'), 'down');
  await new Promise((ok) => setTimeout(ok, 30));
  assert.ok(lc.alive, '挂了以后自己重开');
  lc.stop();
  assert.strictEqual(C.killStale('/nonexistent/pid'), false);
});

test('陪练的一轮标成 coach', () => {
  const sp = fakeSpawn(); const lc = mk(sp, { exists: () => true }); const ev = [];
  lc.on('turn-start', (s) => ev.push('start:' + s));
  lc.on('turn-end', (s, r) => ev.push('end:' + s + ':' + r.text));
  lc.start();
  assert.strictEqual(lc.send('讲故事', 'coach'), 'ok');
  sp.kids[0].out(user('讲故事') + delta('从前') + result());
  assert.deepStrictEqual(ev, ['start:coach', 'end:coach:从前']);
  lc.stop();
});
