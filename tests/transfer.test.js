'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createServer } = require('../server');
const { openStore } = require('../shared-store');
const M = require('../core');

const PASSWORD = 'transfer-pass-123';
const origin = index => ({ ...M.ORIGINS[index], provider: 'amap', placeId: `transfer-place-${index}`, address: '上海市测试地址', category: '地名地址信息' });
const provider = {
  async search() {
    return [
      { provider: 'test', placeId: 'transfer-food-1', name: '测试餐厅一', address: '测试路 1 号', category: '中餐厅', typecode: '050100', lng: 121.47, lat: 31.22, rating: 4.6 },
      { provider: 'test', placeId: 'transfer-food-2', name: '测试餐厅二', address: '测试路 2 号', category: '咖啡厅', typecode: '050500', lng: 121.45, lat: 31.23, rating: 4.4 },
      { provider: 'test', placeId: 'transfer-food-3', name: '测试餐厅三', address: '测试路 3 号', category: '西餐厅', typecode: '050200', lng: 121.49, lat: 31.21, rating: 4.2 }
    ];
  },
  async route(from, to) {
    const distanceMeters = Math.round(Math.hypot((from.lng - to.lng) * 95000, (from.lat - to.lat) * 111000));
    return { minutes: Math.max(5, Math.ceil(distanceMeters / 500)), distanceMeters, cost: null, costStatus: 'unavailable', transfers: 0 };
  }
};

async function requestFactory(base) {
  return async function request(route, method = 'GET', data, token) {
    const response = await fetch(base + route, {
      method,
      headers: {
        ...(data ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {})
      },
      body: data ? JSON.stringify(data) : undefined
    });
    const payload = await response.json();
    return { status: response.status, body: payload.success ? payload.data : payload };
  };
}

test('manual transfer moves hostId and every management right with it', () => {
  const store = openStore(':memory:');
  try {
    const host = store.register({ username: 'transfer_host', password: PASSWORD }).token;
    const successor = store.register({ username: 'transfer_successor', password: PASSWORD }).token;
    const created = store.create({ title: '移交权限', nickname: '甲' }, host);
    const successorId = store.join({ code: created.activity.code, nickname: '乙' }, successor).activity.viewerId;
    const id = created.activity.id;

    const before = store.get(id, host).activity;
    assert.equal(before.hostId, before.viewerId);
    assert.deepEqual(before.successorIds, [successorId], '发起者只能移交给其他有效成员');

    const transferred = store.act(id, host, { action: 'transfer', data: { id: successorId } }).activity;
    assert.equal(transferred.hostId, successorId);
    assert.equal(transferred.viewerId, before.viewerId, '原发起者仍是活动成员，只是失去管理权限');
    assert.equal(transferred.members.length, before.members.length, '移交不改变成员名单');
    assert.equal(Object.hasOwn(transferred, 'successorIds'), false, '原发起者不再拿到接任候选列表');

    for (const [action, data] of [['pause', {}], ['cancel', {}], ['schedule', { date: '2026-12-20', time: '18:00' }]])
      assert.throws(() => store.act(id, host, { action, data }), { status: 403, code: 'NOT_INITIATOR' }, `${action} 应被收回`);

    const newHostView = store.get(id, successor).activity;
    assert.equal(newHostView.hostId, successorId);
    assert.deepEqual(newHostView.successorIds, [before.viewerId], '新发起者可以把权限再交回去');
    assert.equal(store.act(id, successor, { action: 'pause' }).activity.paused, true);
    assert.equal(store.act(id, successor, { action: 'resume' }).activity.paused, false);
    assert.equal(transferred.members.some(member => member.id === before.viewerId), true, '原发起者保留普通成员身份');
  } finally { store.close(); }
});

test('invalid successors are rejected with INVALID_SUCCESSOR and keep the original host', () => {
  const store = openStore(':memory:');
  try {
    const host = store.register({ username: 'transfer_host_check', password: PASSWORD }).token;
    const outsider = store.register({ username: 'transfer_outsider', password: PASSWORD }).token;
    store.grantAdmin('transfer_host_check');
    const created = store.create({ title: '移交校验', nickname: '甲' }, host);
    const successorId = store.join({ code: created.activity.code, nickname: '乙' }, outsider).activity.viewerId;
    const other = store.create({ title: '另一场活动', nickname: '丙' }, host);
    const otherMemberId = store.join({ code: other.activity.code, nickname: '丁' }, outsider).activity.viewerId;
    const hostId = store.get(created.activity.id, host).activity.viewerId;

    const expectInvalid = target =>
      assert.throws(() => store.act(created.activity.id, host, { action: 'transfer', data: { id: target } }),
        { status: 409, code: 'INVALID_SUCCESSOR' });

    expectInvalid(hostId);
    expectInvalid('member-of-nothing');
    expectInvalid(otherMemberId);
    assert.equal(store.get(created.activity.id, host).activity.hostId, hostId, '失败的移交不能改动 hostId');

    store.setAccountDisabled(host, 'transfer_outsider', true);
    expectInvalid(successorId);
    store.setAccountDisabled(host, 'transfer_outsider', false);
    assert.equal(store.get(created.activity.id, host).activity.hostId, hostId);
  } finally { store.close(); }
});

test('transfer during a pause keeps the pause and hands resume to the new host', () => {
  const store = openStore(':memory:');
  try {
    const host = store.register({ username: 'transfer_pause_host', password: PASSWORD }).token;
    const successor = store.register({ username: 'transfer_pause_next', password: PASSWORD }).token;
    const created = store.create({ title: '暂停中移交', nickname: '甲' }, host);
    const successorId = store.join({ code: created.activity.code, nickname: '乙' }, successor).activity.viewerId;
    const paused = store.act(created.activity.id, host, { action: 'pause' }).activity;
    assert.equal(paused.paused, true);

    const moved = store.act(created.activity.id, host, { action: 'transfer', data: { id: successorId } }).activity;
    assert.equal(moved.hostId, successorId);
    assert.equal(moved.paused, true, '移交不解除暂停');
    assert.equal(moved.remainingMs, paused.remainingMs);

    assert.throws(() => store.act(created.activity.id, host, { action: 'resume' }), { status: 403, code: 'NOT_INITIATOR' });
    const resumed = store.act(created.activity.id, successor, { action: 'resume' }).activity;
    assert.equal(resumed.paused, false);
    assert.equal(resumed.deadline, paused.deadline);
  } finally { store.close(); }
});

test('the transferred host can leave while the new host must transfer before leaving', () => {
  const store = openStore(':memory:');
  try {
    const host = store.register({ username: 'transfer_leave_host', password: PASSWORD }).token;
    const successor = store.register({ username: 'transfer_leave_next', password: PASSWORD }).token;
    const created = store.create({ title: '移交后退出', nickname: '甲' }, host);
    const successorId = store.join({ code: created.activity.code, nickname: '乙' }, successor).activity.viewerId;
    store.act(created.activity.id, host, { action: 'transfer', data: { id: successorId } });

    const left = store.act(created.activity.id, host, { action: 'leave' }).activity;
    assert.equal(left.members.length, 1);
    assert.equal(left.hostId, successorId);
    assert.throws(() => store.act(created.activity.id, successor, { action: 'leave' }), { status: 409, code: 'TRANSFER_REQUIRED' });
    assert.throws(() => store.act(created.activity.id, successor, { action: 'remove', data: { id: successorId } }), { status: 409, code: 'TRANSFER_REQUIRED' });
  } finally { store.close(); }
});

test('HTTP transfer during voting keeps ballots, switches management and survives a restart', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'meetpoint-transfer-'));
  const filename = path.join(directory, 'test.sqlite');
  let store = openStore(filename);
  let server = createServer(store, provider);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const request = await requestFactory(`http://127.0.0.1:${server.address().port}`);
  try {
    const host = store.register({ username: 'http_transfer_host', password: PASSWORD }).token;
    const member = store.register({ username: 'http_transfer_member', password: PASSWORD }).token;
    const created = await request('/api/activities', 'POST', { title: '投票中移交', nickname: '甲', type: '聚餐', date: '2026-12-20', time: '18:30' }, host);
    assert.equal(created.status, 201);
    const id = created.body.activity.id;
    const code = created.body.activity.code;
    const joined = await request('/api/activities/join', 'POST', { code, nickname: '乙' }, member);
    assert.equal(joined.status, 201);
    const memberId = joined.body.activity.viewerId;

    for (const [token, index] of [[host, 0], [member, 1]]) {
      const saved = await request(`/api/activities/${id}/requirements`, 'PUT',
        { origin: origin(index), modes: ['公共交通'], preferences: ['火锅'], budgetMin: 0, budgetMax: 150, shared: true }, token);
      assert.equal(saved.status, 200);
    }
    const recommended = await request(`/api/activities/${id}/actions`, 'POST', { action: 'recommend' }, host);
    assert.equal(recommended.status, 200);
    assert.equal(recommended.body.activity.status, 'voting');
    const candidateId = recommended.body.activity.candidates[0].id;
    assert.equal((await request(`/api/activities/${id}/actions`, 'POST', { action: 'vote', data: { round: 1, candidateId } }, member)).status, 200);

    const transferred = await request(`/api/activities/${id}/actions`, 'POST', { action: 'transfer', data: { id: memberId } }, host);
    assert.equal(transferred.status, 200);
    assert.equal(transferred.body.activity.hostId, memberId);
    assert.equal(transferred.body.activity.viewerId, created.body.activity.viewerId, '原发起者的成员身份与令牌继续有效');
    assert.equal(transferred.body.activity.members.length, 2);
    assert.equal(transferred.body.activity.voteStatus.status, 'voting', '移交不打断投票');
    assert.equal(transferred.body.activity.voteStatus.round, 1);
    assert.equal(transferred.body.activity.voteStatus.votedMembers, 1, '选票在移交后保留');
    assert.equal(transferred.body.activity.candidates[0].id, candidateId);

    const denied = await request(`/api/activities/${id}/actions`, 'POST', { action: 'pause' }, host);
    assert.equal(denied.status, 403);
    assert.equal(denied.body.error.code, 'NOT_INITIATOR');

    const invalid = await request(`/api/activities/${id}/actions`, 'POST', { action: 'transfer', data: { id: 'member-of-nothing' } }, member);
    assert.equal(invalid.status, 409);
    assert.equal(invalid.body.error.code, 'INVALID_SUCCESSOR', '接任资格校验有专属错误码');

    assert.equal((await request(`/api/activities/${id}/actions`, 'POST', { action: 'pause' }, member)).status, 200);

    await new Promise(resolve => server.close(resolve));
    store.close();
    store = openStore(filename);
    const reopened = store.get(id, member).activity;
    assert.equal(reopened.hostId, memberId, '移交结果持久化到 SQLite');
    assert.equal(reopened.paused, true);
    assert.throws(() => store.act(id, host, { action: 'resume' }), { status: 403, code: 'NOT_INITIATOR' });
  } finally {
    if (server.listening) await new Promise(resolve => server.close(resolve));
    store.close();
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('concurrent transfers resolve to exactly one success', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'meetpoint-transfer-race-'));
  const store = openStore(path.join(directory, 'test.sqlite'));
  const server = createServer(store, provider);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const request = await requestFactory(`http://127.0.0.1:${server.address().port}`);
  try {
    const host = store.register({ username: 'race_host', password: PASSWORD }).token;
    const first = store.register({ username: 'race_first', password: PASSWORD }).token;
    const second = store.register({ username: 'race_second', password: PASSWORD }).token;
    const created = await request('/api/activities', 'POST', { title: '并发移交', nickname: '甲', type: '聚餐', date: '2026-12-20', time: '18:30' }, host);
    const id = created.body.activity.id;
    const code = created.body.activity.code;
    const firstId = (await request('/api/activities/join', 'POST', { code, nickname: '乙' }, first)).body.activity.viewerId;
    const secondId = (await request('/api/activities/join', 'POST', { code, nickname: '丙' }, second)).body.activity.viewerId;

    const results = await Promise.all([
      request(`/api/activities/${id}/actions`, 'POST', { action: 'transfer', data: { id: firstId } }, host),
      request(`/api/activities/${id}/actions`, 'POST', { action: 'transfer', data: { id: secondId } }, host)
    ]);
    assert.deepEqual(results.map(result => result.status).sort(), [200, 403]);
    const rejected = results.find(result => result.status === 403);
    assert.equal(rejected.body.error.code, 'NOT_INITIATOR');

    const settled = store.get(id, first).activity;
    assert.ok([firstId, secondId].includes(settled.hostId), '最终只能有一位发起者');
    const loser = settled.hostId === firstId ? second : first;
    assert.throws(() => store.act(id, loser, { action: 'transfer', data: { id: settled.hostId } }),
      { status: 403, code: 'NOT_INITIATOR' }, '落败的成员不能继续移交');
  } finally {
    await new Promise(resolve => server.close(resolve));
    store.close();
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
