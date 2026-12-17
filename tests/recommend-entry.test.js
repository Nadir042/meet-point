'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const M = require('../core');

test('首轮未生成时，生成推荐按钮不会把普通成员送进「申请重新推荐」表单', () => {
  assert.equal(M.recommendEntry(true, 0), 'generate', '发起者首轮未生成时应执行生成');
  assert.equal(M.recommendEntry(false, 0), 'wait', '普通成员首轮未生成时应等待，而不是提交 round 0 的申请');
});

test('已有推荐后，发起者与成员都可以申请重新推荐', () => {
  assert.equal(M.recommendEntry(true, 2), 'request');
  assert.equal(M.recommendEntry(false, 2), 'request');
});
