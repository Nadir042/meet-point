'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { DatabaseSync } = require('node:sqlite');
const { createServer } = require('../server');
const { openStore } = require('../shared-store');
const { verifyFeedback } = require('../scripts/verify-feedback');

test('管理员精确查询、停用和恢复账号，原活动保留且所有旧会话失效', t => {
  const store = openStore(':memory:');
  t.after(() => store.close());
  const password = 'password123';
  const owner = store.register({ username: 'admin', password });
  const user = { username: 'member', password };
  const first = store.register(user).token;
  const second = store.login(user).token;
  const { activity } = store.create({ title: '聚会', nickname: '小陈' }, first);
  store.grantAdmin(owner.account.username);
  const admin = store.login({ username: 'admin', password }).token;
  assert.throws(() => store.lookupAccount(first, user.username), { status: 403 });
  assert.throws(() => store.lookupAccount(admin, 'mem'), { status: 404 });
  assert.equal(store.lookupAccount(admin, user.username).disabled, false);
  for (const disabled of [true, false])
    assert.throws(() => store.setAccountDisabled(first, user.username, disabled), { status: 403 });
  assert.throws(() => store.setAccountDisabled(admin, 'admin', true), { status: 403 });
  store.setAccountDisabled(admin, user.username, true);
  assert.equal(store.lookupAccount(admin, user.username).disabled, true);
  assert.throws(() => store.login(user), { status: 403, code: 'ACCOUNT_DISABLED' });
  assert.throws(() => store.get(activity.id, first), { status: 403, code: 'ACCOUNT_DISABLED' });
  store.setAccountDisabled(admin, user.username, false);
  for (const token of [first, second])
    assert.throws(() => store.account(token), { status: 401 });
  assert.equal(store.listAccountActivities(store.login(user).token).activities[0].id, activity.id);
});

test('停用账号在登录与被踢出时都返回 ACCOUNT_DISABLED，恢复后回到普通过期', async t => {
  const store = openStore(':memory:');
  t.after(() => store.close());
  const server = createServer(store);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;
  const password = 'password123';
  const admin = store.register({ username: 'admin_notice', password }).token;
  store.grantAdmin('admin_notice');
  const member = store.register({ username: 'member_notice', password }).token;
  store.create({ title: '停用演示', nickname: '小陈' }, member);

  store.setAccountDisabled(admin, 'member_notice', true);
  const login = await fetch(base + '/api/account/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'member_notice', password })
  });
  const loginBody = await login.json();
  assert.equal(login.status, 403);
  assert.equal(loginBody.code, 'ACCOUNT_DISABLED', '登录需要可识别的停用错误码');
  assert.equal(loginBody.error, '账号已停用');

  const kicked = await fetch(base + '/api/account/activities', { headers: { Authorization: `Bearer ${member}` } });
  assert.equal(kicked.status, 403, '页面内旧令牌要能区分停用与过期');
  assert.equal((await kicked.json()).code, 'ACCOUNT_DISABLED');

  store.setAccountDisabled(admin, 'member_notice', false);
  const expired = await fetch(base + '/api/account/activities', { headers: { Authorization: `Bearer ${member}` } });
  assert.equal(expired.status, 401, '解除停用后旧令牌仍然是普通过期登录');
});

test('活动页会把被停用成员标注为账号已停用', () => {
  const store = openStore(':memory:');
  try {
    const admin = store.register({ username: 'flag_admin', password: 'password123' }).token;
    store.grantAdmin('flag_admin');
    const host = store.register({ username: 'flag_host', password: 'password123' }).token;
    const guest = store.register({ username: 'flag_member', password: 'password123' }).token;
    const { activity } = store.create({ title: '停用标记', nickname: '甲', date: '2026-12-20', time: '18:30' }, host);
    store.join({ code: activity.code, nickname: '乙' }, guest);
    store.setAccountDisabled(admin, 'flag_member', true);

    const view = store.get(activity.id, host).activity;
    const disabled = view.members.find(member => member.name === '乙');
    assert.equal(disabled.disabled, true, '其他成员要能看到停用标记');
    assert.equal(view.members.find(member => member.name === '甲').disabled, undefined);
    assert.equal(view.voteStatus.totalMembers, 1, '停用成员不再计入有效成员');
  } finally { store.close(); }
});

test('管理员只能巡查目标账号参与的活动及目标账号发布的手账内容', t => {
  const store = openStore(':memory:');
  t.after(() => store.close());
  const password = 'password123';
  const { token: admin } = store.register({ username: 'admin', password });
  store.grantAdmin('admin');
  const { token: target } = store.register({ username: 'target', password });
  const { token: partner } = store.register({ username: 'partner', password });
  const { activity } = store.create({ title: '聚会', nickname: '同行人' }, partner);
  store.join({ code: activity.code, nickname: '目标成员' }, target);
  store.act(activity.id, target, { action: 'feeling', data: { text: '我的感想' } });
  store.act(activity.id, partner, { action: 'comment', data: { text: '其他成员留言' } });
  const upload = (token, name) => {
    const id = randomUUID();
    const base64 = fs.readFileSync(path.join(__dirname, '..', 'assets', 'workspace-graduate.png')).toString('base64');
    store.uploadPhoto(activity.id, token, { id, name, mime: 'image/png', base64 });
    return id;
  };
  const targetPhoto = upload(target, '目标照片');
  const otherPhoto = upload(partner, '其他成员照片');
  store.setAccountDisabled(admin, 'target', true);

  assert.throws(() => store.reviewAccountActivities(partner, 'target'), { status: 403 });
  assert.throws(() => store.reviewAccountPhoto(partner, 'target', activity.id, targetPhoto), { status: 403 });
  const [review] = store.reviewAccountActivities(admin, 'target').activities;
  assert.equal(review.title, '聚会');
  assert.equal(review.nickname, '目标成员');
  assert.deepEqual(review.feelings, [{ text: '我的感想' }]);
  assert.deepEqual(review.comments, []);
  assert.deepEqual(review.photos, [{ id: targetPhoto, name: '目标照片' }]);
  assert.equal(Object.hasOwn(review, 'members'), false);
  assert.equal(Object.hasOwn(review, 'code'), false);
  assert.equal(store.reviewAccountPhoto(admin, 'target', activity.id, targetPhoto).mime, 'image/png');
  assert.throws(() => store.reviewAccountPhoto(admin, 'target', activity.id, otherPhoto), { status: 404 });
});

test('反馈由服务端保存，只有管理员可查看全部用户的反馈', t => {
  const store = openStore(':memory:');
  t.after(() => store.close());
  const password = 'password123';
  const admin = store.register({ username: 'admin', password });
  const member = store.register({ username: 'member', password });
  const other = store.register({ username: 'other', password });
  store.grantAdmin('admin');
  const submitted = store.submitFeedback(member.token, { category: '功能建议', content: '希望增加提醒' });
  assert.equal(submitted.status, '待处理');
  assert.equal(store.listMyFeedback(store.login({ username: 'member', password }).token).items[0].id, submitted.id);
  assert.deepEqual(store.listMyFeedback(other.token).items, []);
  assert.throws(() => store.listAdminFeedback(member.token), { status: 403 });
  assert.deepEqual(store.listAdminFeedback(admin.token).items.map(item => item.username), ['member']);
  assert.throws(() => store.submitFeedback(member.token, { category: '功能建议', content: 'x'.repeat(1001) }), { status: 400 });
});

test('升级旧版反馈表后可以回复已有反馈，重启后仍保留回复和待处理状态', t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'meetpoint-feedback-'));
  const filename = path.join(directory, 'test.sqlite');
  let store = openStore(filename);
  t.after(() => {
    store.close();
    fs.rmSync(directory, { recursive: true, force: true });
  });
  const password = 'password123';
  const admin = store.register({ username: 'admin', password }).token;
  const author = store.register({ username: 'author', password }).token;
  store.grantAdmin('admin');
  const item = store.submitFeedback(author, { category: '功能建议', content: '升级前的反馈' });
  store.close();

  // Match the six-column feedback table used before the reply feature.
  const db = new DatabaseSync(filename);
  try { db.exec('ALTER TABLE feedback DROP COLUMN reply'); } finally { db.close(); }
  store = openStore(filename);
  assert.equal(store.listAdminFeedback(admin).items[0].reply, null);
  store.replyToFeedback(admin, item.id, { reply: '收到' });
  store.close();
  store = openStore(filename);
  const [saved] = store.listMyFeedback(author).items;
  assert.deepEqual({ ...saved }, { ...item, reply: '收到' });
});

test('管理员保存回复与更新处理状态互相独立，只有提交人能在我的反馈看到回复', async t => {
  const store = openStore(':memory:');
  const server = createServer(store, {});
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    store.close();
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const request = (path, token, method = 'GET', body) => fetch(base + path, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {})
    },
    body: body ? JSON.stringify(body) : undefined
  });
  const password = 'password123';
  const admin = store.register({ username: 'admin', password }).token;
  const author = store.register({ username: 'author', password }).token;
  const other = store.register({ username: 'other', password }).token;
  store.grantAdmin('admin');
  store.create({ title: '聚会', nickname: '发起人' }, author);

  const submitted = await request('/api/feedback', author, 'POST', { category: '功能建议', content: '希望增加提醒' });
  assert.equal(submitted.status, 201);
  const { id } = await submitted.json();
  const url = `/api/admin/feedback/${id}`;
  const resolved = { status: '已处理' };

  assert.equal((await request(url, null, 'PATCH', resolved)).status, 401);
  assert.equal((await request(url, author, 'PATCH', resolved)).status, 403);
  assert.equal((await request(url, admin, 'PATCH', { status: '未知状态' })).status, 400);
  assert.equal((await request(`/api/admin/feedback/${randomUUID()}`, admin, 'PATCH', resolved)).status, 404);
  assert.equal((await (await request('/api/feedback', author)).json()).items[0].status, '待处理');

  const replyUrl = url + '/reply';
  await verifyFeedback(base);
  const reply = { reply: '已修正提醒时间，请刷新查看。' };
  assert.equal((await request(replyUrl, author, 'PUT', reply)).status, 403);
  assert.equal((await request(replyUrl, admin, 'PUT', { reply: '  ' })).status, 400);
  assert.equal((await request(replyUrl, admin, 'PUT', reply)).status, 200);
  const maxReply = '复'.repeat(1000);
  assert.equal((await request(replyUrl, admin, 'PUT', { reply: maxReply })).status, 200);
  assert.equal((await request(replyUrl, admin, 'PUT', { reply: maxReply + '字' })).status, 400);
  const pending = (await (await request('/api/feedback', author)).json()).items[0];
  assert.equal(pending.reply, maxReply);
  assert.equal(pending.status, '待处理');
  assert.deepEqual((await (await request('/api/feedback', other)).json()).items, []);

  for (let attempt = 0; attempt < 2; attempt++) {
    const response = await request(url, admin, 'PATCH', resolved);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { id, ...resolved });
  }
  assert.equal((await (await request('/api/admin/feedback', admin)).json()).items[0].status, '已处理');
  const processed = (await (await request('/api/feedback', author)).json()).items[0];
  assert.equal(processed.status, '已处理');
  assert.equal(processed.reply, maxReply);
  const amended = { reply: '已确认修复生效。' };
  assert.equal((await request(replyUrl, admin, 'PUT', amended)).status, 200);
  assert.equal((await (await request('/api/feedback', author)).json()).items[0].reply, amended.reply);
  assert.equal((await (await request('/api/admin/feedback', admin)).json()).items[0].reply, amended.reply);
  assert.deepEqual((await (await request('/api/feedback', other)).json()).items, []);
});
