// 小绒的"常驻" Claude Code 会话：一个一直开着的子进程，stdin/stdout 都是 stream-json。
// 聊天框写进 stdin；别的会话发来的消息也会变成新的一轮，从 stdout 出来。不依赖 Electron，方便测试。
'use strict';
const os = require('os');
const fs = require('fs');
const path = require('path');
const { EventEmitter } = require('events');

// 能读文件，能找别的会话、给它们发消息；不能改文件、不能跑命令
const ALLOW_TOOLS = 'Read,Glob,Grep,ListAgents,SendMessage';
const DENY_TOOLS = 'Bash,Edit,Write,MultiEdit,NotebookEdit,Task,Agent,WebFetch';

function buildArgs({ sessionId, exists, model, persona, name }) {
  const a = ['-p'];
  if (exists) a.push('--resume', sessionId); else a.push('--session-id', sessionId);
  if (name) a.push('--name', name); // 在 Claude 桌面版和别的会话的列表里显示的名字
  a.push('--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose',
    '--include-partial-messages', '--replay-user-messages');
  a.push('--tools', ALLOW_TOOLS, '--strict-mcp-config', '--disallowedTools', DENY_TOOLS);
  if (model) a.push('--model', model);
  if (persona) a.push('--append-system-prompt', persona);
  return a;
}

// 会话文件存在 ~/.claude/projects/<cwd 把非字母数字换成 -> /<id>.jsonl
function sessionFile(cwd, sessionId, home = os.homedir()) {
  return path.join(home, '.claude', 'projects', cwd.replace(/[^A-Za-z0-9]/g, '-'), sessionId + '.jsonl');
}

function userLine(text) {
  return JSON.stringify({ type: 'user', message: { role: 'user', content: text } }) + '\n';
}

// 打包后的 app 只有很少的 PATH，这里补全
function childEnv(base = process.env) {
  const home = base.HOME || os.homedir();
  const extra = [path.join(home, '.local/bin'), '/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin', '/usr/sbin', '/sbin'];
  const parts = (base.PATH || '').split(':').filter(Boolean);
  for (const p of extra) if (!parts.includes(p)) parts.push(p);
  return Object.assign({}, base, { HOME: home, PATH: parts.join(':') });
}

// 用户消息的文字（tool_result 那种不算，返回 null）
function userText(m) {
  const c = m.message && m.message.content;
  if (typeof c === 'string') return c;
  if (Array.isArray(c)) {
    if (c.some((x) => x.type === 'tool_result')) return null;
    const t = c.filter((x) => x.type === 'text').map((x) => x.text).join('');
    return t || null;
  }
  return null;
}

// 一行一行读 stream-json。回调：onText(片段)、onUser(文字)、onResult(结果)
function streamParser(h) {
  let buf = '', sawDelta = false, turnText = '';
  const emit = (t) => { if (!t) return; turnText += t; h.onText && h.onText(t); };
  function line(l) {
    l = l.trim();
    if (!l) return;
    let m;
    try { m = JSON.parse(l); } catch (_) { return; }
    if (m.type === 'stream_event' && m.event) {
      const ev = m.event;
      if (ev.type === 'content_block_start' && ev.content_block && ev.content_block.type === 'text' && turnText && !/\n$/.test(turnText)) emit('\n');
      if (ev.type === 'content_block_delta' && ev.delta && ev.delta.type === 'text_delta') { sawDelta = true; emit(ev.delta.text); }
    } else if (m.type === 'assistant' && !sawDelta && m.message && Array.isArray(m.message.content)) {
      for (const c of m.message.content) if (c.type === 'text') emit((turnText ? '\n' : '') + c.text);
    } else if (m.type === 'user') {
      const t = userText(m);
      if (t != null && h.onUser) h.onUser(t);
    } else if (m.type === 'result') {
      const text = turnText;
      turnText = ''; sawDelta = false;
      h.onResult && h.onResult(m, text);
    }
  }
  return {
    feed(chunk) {
      buf += chunk;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) { line(buf.slice(0, i)); buf = buf.slice(i + 1); }
    },
  };
}

const isJunk = (t) => !String(t || '').replace(/<\/?[a-z_]+>/g, '').trim();

// 常驻子进程。事件：
//   'turn-start' (source)          source = 'chat'（聊天框发的）或 'inbox'（别的会话发来 / 其他）
//   'text' (片段, source)
//   'turn-end' (source, {text, isError})
//   'chat-error' (原因)            聊天框那一轮出错 / 超时 / 进程挂了
//   'status' ('up'|'down', 信息)
class LiveChat extends EventEmitter {
  constructor(o) {
    super();
    this.o = Object.assign({ timeoutMs: 60000, spawn: require('child_process').spawn, backoff: [2000, 5000, 15000, 30000, 60000] }, o);
    this.child = null; this.stopped = false; this.fails = 0;
    this.pending = []; this.cur = null; this.busy = false; this.timer = null;
  }
  get alive() { return !!this.child; }
  start() {
    if (this.stopped || this.child) return;
    const o = this.o;
    const exists = o.exists ? o.exists() : fs.existsSync(sessionFile(o.cwd, o.sessionId));
    this.tagFirst = !exists && o.firstTag; // 全新会话的第一句加【小绒】
    const persona = typeof o.persona === 'function' ? o.persona() : o.persona;
    const args = buildArgs({ sessionId: o.sessionId, exists, model: o.model, persona, name: o.name });
    const child = o.spawn(o.bin, args, { cwd: o.cwd, env: o.env, stdio: ['pipe', 'pipe', 'pipe'] });
    this.child = child; this.startedAt = Date.now();
    let stderr = '';
    if (o.pidFile && child.pid) { try { fs.writeFileSync(o.pidFile, String(child.pid)); } catch (_) {} }
    const parser = streamParser({
      onUser: (t) => this._onUser(t),
      onText: (t) => this._onText(t),
      onResult: (m, text) => this._onResult(m, text),
    });
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (d) => parser.feed(d));
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (d) => { stderr = (stderr + d).slice(-2000); });
    child.stdin.on('error', () => {});
    child.on('error', (e) => { stderr += String(e); });
    child.on('close', (code) => this._onExit(child, code, stderr));
    this.emit('status', 'up', (exists ? 'resume ' : 'new ') + o.sessionId);
  }
  // 聊天框发一句。忙 / 没连上就返回原因
  // source：'chat' 聊天框；'coach' 陪练模式（不弹小气泡）
  send(text, source = 'chat') {
    if (!this.child) return 'down';
    if (this.busy) return 'busy';
    let line = text;
    if (this.tagFirst) { line = this.o.firstTag + line; this.tagFirst = false; }
    this.busy = true; this.busySource = source;
    this.pending.push({ source, text: line });
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this._chatFail('timeout'), this.o.timeoutMs);
    if (this.timer.unref) this.timer.unref();
    this.child.stdin.write(userLine(line));
    return 'ok';
  }
  _turn() {
    if (!this.cur) {
      this.cur = this.pending.length ? this.pending.shift() : { source: 'inbox' };
      this.emit('turn-start', this.cur.source);
    }
    return this.cur;
  }
  _onUser(t) {
    // 有回显时用它分清是谁开的这一轮：和我们刚写进去的一样 → 聊天框；不一样 → 别处来的
    if (this.cur) return; // 这一轮里中途插进来的消息，算在当前这轮
    const i = this.pending.findIndex((p) => p.text === t);
    this.cur = i >= 0 ? this.pending.splice(i, 1)[0] : { source: 'inbox' };
    this.emit('turn-start', this.cur.source);
  }
  _onText(t) { const c = this._turn(); this.emit('text', t, c.source); }
  _onResult(m, text) {
    const c = this._turn();
    this.cur = null;
    const mine = c.source !== 'inbox';
    if (mine) { this.busy = false; clearTimeout(this.timer); }
    const isError = !!m.is_error || (mine && isJunk(text));
    if (mine && isError) return this.emit('chat-error', 'error: ' + String(m.result || text).slice(0, 200), c.source);
    this.emit('turn-end', c.source, { text, isError });
  }
  _chatFail(why) {
    if (!this.busy) return;
    this.busy = false; clearTimeout(this.timer);
    const src = this.busySource || 'chat';
    this.pending = this.pending.filter((p) => p.source === 'inbox');
    if (this.cur && this.cur.source !== 'inbox') this.cur = null;
    this.emit('chat-error', why, src);
    if (why === 'timeout') this.restart(); // 卡住了，重开一个
  }
  _onExit(child, code, stderr) {
    if (this.child !== child) return;
    this.child = null; this.cur = null;
    if (this.o.pidFile) { try { fs.unlinkSync(this.o.pidFile); } catch (_) {} }
    this._chatFail('died');
    this.pending = [];
    this.emit('status', 'down', `退出码 ${code} ${String(stderr).trim().slice(-300)}`);
    if (this.stopped) return;
    if (Date.now() - this.startedAt > 60000) this.fails = 0; // 跑了一阵才挂的，从头算
    const wait = this.o.backoff[Math.min(this.fails, this.o.backoff.length - 1)];
    this.fails++;
    this.respawnTimer = setTimeout(() => this.start(), wait);
  }
  restart() { if (this.child) { try { this.child.kill('SIGTERM'); } catch (_) {} } }
  stop() {
    this.stopped = true; clearTimeout(this.respawnTimer); clearTimeout(this.timer);
    if (this.child) { try { this.child.kill('SIGTERM'); } catch (_) {} }
    if (this.o.pidFile) { try { fs.unlinkSync(this.o.pidFile); } catch (_) {} }
  }
}

// 上次崩掉留下的子进程：按 PID 文件找，确认是 claude 且带这个会话 ID 才杀
function killStale(pidFile, mustContain) {
  let pid;
  try { pid = parseInt(fs.readFileSync(pidFile, 'utf8'), 10); } catch (_) { return false; }
  try { fs.unlinkSync(pidFile); } catch (_) {}
  if (!pid) return false;
  try {
    const cmd = require('child_process').execFileSync('ps', ['-p', String(pid), '-o', 'command='], { encoding: 'utf8' });
    if (!/claude/.test(cmd) || (mustContain && !cmd.includes(mustContain))) return false;
    process.kill(pid, 'SIGTERM');
    return true;
  } catch (_) { return false; }
}

module.exports = { buildArgs, sessionFile, userLine, childEnv, streamParser, LiveChat, killStale, ALLOW_TOOLS, DENY_TOOLS };
