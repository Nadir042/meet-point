'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const source = fs.readFileSync(require.resolve('../app.js'), 'utf8');
function fragment(start, end) {
  const offset = source.indexOf(start);
  return source.slice(offset, source.indexOf(end, offset));
}

test('管理员重开反馈时，待处理与已处理记录均能编辑原回复', async () => {
  const items = ['待处理', '已处理'].map((status, id) => ({ id, status, reply: '原回复', createdAt: 0 }));
  const action = fragment("    'admin-feedback':", "    'resolve-feedback':");
  let html;
  const open = vm.runInNewContext(`({${action}})['admin-feedback']`, {
    accountAuth: { token: 'admin' }, api: async () => ({ items }), esc: String,
    openModal: (_, content) => { html = content; }
  });
  await open();
  assert.equal(html.match(/保存回复/g).length, 2);
  assert.equal(html.match(/标为已处理/g).length, 1);
  for (const item of items) {
    assert.ok(html.includes(`data-feedback-id="${item.id}"`));
  }
  assert.equal(html.match(/<textarea name="reply" maxlength="1000"[^>]*>原回复<\/textarea>/g).length, 2);
});

test('收到回复时只更新我的反馈列表，切换账号后丢弃旧请求', async () => {
  const list = {};
  const context = {
    accountAuth: { token: 'user' }, isAccount: () => true, accountFeedback: [], feedbackRequest: null,
    $: selector => { assert.equal(selector, '#my-feedback'); return list; },
    esc: String, api: async () => ({ items: [{ reply: '已收到', status: '待处理', createdAt: 1 }] })
  };
  const refresh = vm.runInNewContext(
    fragment('  async function refreshFeedback()', '  function refreshCurrentView()') +
    fragment('  function feedbackList(', '  function ensureDemoFeedback()') + 'refreshFeedback', context);
  await refresh();
  assert.match(list.innerHTML, /管理员回复.*已收到/);
  assert.match(list.innerHTML, /待处理/);
  const before = list.innerHTML;
  context.api = async () => ({ items: [{ reply: '旧账号的回复' }] });
  const pending = refresh();
  context.accountAuth = { token: 'other' };
  await pending;
  assert.equal(list.innerHTML, before);
  assert.equal(context.accountFeedback[0].reply, '已收到');
});
