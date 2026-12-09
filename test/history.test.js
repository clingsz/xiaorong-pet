'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const H = require('../history.js');

test('聊天记录：只留人能看的', () => {
  const items = H.parseHistory(fs.readFileSync(path.join(__dirname, 'fixtures', 'session.jsonl'), 'utf8'));
  assert.deepStrictEqual(items.map((x) => [x.kind, x.text, x.who]), [
    ['user', '我一会儿要干啥？', undefined],
    ['her', '22:20 先锻炼一会儿～', undefined],
    ['peer', '小绒你好，帮我转告一句话。说完回我"收"。', '另一个会话'],
    ['sent', '收', '另一个会话'],
    ['her', '那边来消息啦，我回了「收」。', undefined],
  ]);
  assert.strictEqual(items[0].time, '2026-12-09T06:09:19.997Z');
  assert.strictEqual(H.cleanUser('（现在 周三 21:30，不在晚间安排时段）\n你好'), '你好');
});
