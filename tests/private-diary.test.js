'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { openStore } = require('../shared-store');
const { createServer } = require('../server');

test('private diary HTTP responses are scoped to the authenticated member and absent from public/admin data', async t => {
  const store = openStore(':memory:');
  const server = createServer(store, {});
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => { await new Promise(resolve => server.close(resolve)); store.close(); });
  const password = 'password123';
  const a = store.register({ username: 'diary_owner', password }).token;
  const b = store.register({ username: 'diary_partner', password }).token;
  const admin = store.register({ username: 'diary_admin', password }).token;
  store.grantAdmin('diary_admin');
  const activity = store.create({ title: '私密记录测试', nickname: '甲' }, a).activity;
  store.join({ code: activity.code, nickname: '乙' }, b);
  const route = `/api/activities/${activity.id}/private-diary`;
  async function request(token, method = 'GET', body) {
    const response = await fetch(`http://127.0.0.1:${server.address().port}${route}`, { method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
    return { status: response.status, cache: response.headers.get('cache-control'), body: await response.json() };
  }
  assert.equal((await request(a, 'PUT', { text: '仅属于甲的私密内容' })).status, 200);
  const mine = await request(a);
  assert.equal(mine.body.data.text, '仅属于甲的私密内容');
  assert.equal(mine.cache, 'no-store');
  assert.equal((await request(b)).body.data.text, '');
  assert.equal((await request(b, 'PUT', { text: '乙自己的记录', memberId: activity.hostId })).status, 200);
  assert.equal((await request(a)).body.data.text, '仅属于甲的私密内容');
  assert.equal((await request(admin)).status, 403);
  assert.equal((await request(undefined)).status, 401);
  for (const value of [store.get(activity.id, a),store.get(activity.id, b),store.history(activity.id, b),store.listAccountActivities(a),store.reviewAccountActivities(admin, 'diary_owner')]) {
    assert.ok(!JSON.stringify(value).includes('仅属于甲的私密内容'));
    assert.ok(!JSON.stringify(value).includes('乙自己的记录'));
  }
});

test('private diary validates writes, supports clearing, and leaves cancelled activities read-only', t => {
  const store = openStore(':memory:'); t.after(() => store.close());
  const token = store.register({ username: 'diary_validation', password: 'password123' }).token;
  const id = store.create({ title: '记录验证', nickname: '甲' }, token).activity.id;
  store.savePrivateDiary(id, token, { text: '已保存' });
  for (const body of [{},{text:null},{text:4},{text:'a'.repeat(2001)}]) assert.throws(() => store.savePrivateDiary(id, token, body), { status:400 });
  assert.equal(store.privateDiary(id, token).text, '已保存');
  assert.equal(store.savePrivateDiary(id, token, { text:'  ' }).text, '');
  store.savePrivateDiary(id, token, { text: '取消前的记录' });
  store.act(id, token, { action:'cancel' });
  assert.equal(store.privateDiary(id, token).text, '取消前的记录');
  assert.throws(() => store.savePrivateDiary(id, token, { text:'取消后的修改' }), { status:403 });
});

test('private diary survives reopening the database without entering activity payloads', t => {
  const parent = path.join(__dirname, '..', 'data'); fs.mkdirSync(parent, { recursive:true });
  const dir = fs.mkdtempSync(path.join(parent, 'diary-test-'));
  const filename = path.join(dir, 'test.sqlite');
  let store = openStore(filename);
  t.after(() => { store.close(); fs.rmSync(dir, { recursive:true, force:true }); });
  const token = store.register({ username:'diary_persistent', password:'password123' }).token;
  const id = store.create({ title:'持久化', nickname:'甲' }, token).activity.id;
  store.savePrivateDiary(id, token, { text:'重启后保留' });
  store.close(); store = openStore(filename);
  assert.equal(store.privateDiary(id, token).text, '重启后保留');
  assert.ok(!JSON.stringify(store.get(id, token)).includes('重启后保留'));
});
