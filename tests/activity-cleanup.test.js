'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const { openStore } = require('../shared-store');
const { createServer } = require('../server');
const M = require('../core');

function fixture(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'meetpoint-cleanup-'));
  const filename = path.join(directory, 'test.sqlite');
  const store = openStore(filename), db = new DatabaseSync(filename);
  db.exec('PRAGMA foreign_keys = ON');
  t.after(() => { db.close(); store.close(); fs.rmSync(directory, { recursive: true, force: true }); });
  const now = Date.now();
  let sequence = 0;
  const read = id => {
    const row = db.prepare('SELECT payload FROM activities WHERE id = ?').get(id);
    return row && JSON.parse(row.payload);
  };
  const write = activity => db.prepare('UPDATE activities SET payload = ? WHERE id = ?').run(JSON.stringify(activity), activity.id);
  function create(kinds = ['account', 'account']) {
    let activity;
    const credentials = [];
    for (const kind of kinds) {
      const name = `cleanup_${++sequence}`;
      const account = kind === 'account' ? store.register({ username: name, password: 'password123' }) : null;
      const identity = account ? null : store.visitGuestIdentity();
      const input = activity ? { code: activity.code, nickname: name } : { title: name, nickname: name, requestId: randomUUID() };
      const result = activity ? store.join(input, account?.token, identity?.token) : store.create(input, account?.token, identity?.token);
      activity = result.activity;
      credentials.push({ token: account?.token || result.token, account });
    }
    activity = read(activity.id);
    for (const member of activity.members) member.lastActiveAt = now - (member.identityType === 'account' ? 7 : 1) * M.DAY;
    write(activity);
    return { activity, credentials };
  }
  return { store, db, now, create, read, write };
}

test('all account, guest and mixed memberships expire at their own exact recovery boundaries', t => {
  const f = fixture(t);
  for (const kinds of [['account', 'account'], ['guest', 'guest'], ['account', 'guest'], ['guest']]) {
    const { activity } = f.create(kinds);
    f.store.pruneExpiredGuests(f.now - 1);
    assert.ok(f.read(activity.id), 'one millisecond before expiry must retain the activity');
    f.store.pruneExpiredGuests(f.now);
    assert.equal(f.read(activity.id), undefined, kinds.join(','));
    f.store.pruneExpiredGuests(f.now);
  }
});

test('one recoverable account or guest keeps a shared activity accessible', t => {
  const f = fixture(t);
  for (const kinds of [['account', 'account'], ['guest', 'account'], ['account', 'guest']]) {
    const { activity, credentials } = f.create(kinds);
    activity.members[1].lastActiveAt = f.now;
    f.write(activity);
    f.store.pruneExpiredGuests(f.now);
    assert.equal(f.store.get(activity.id, credentials[1].token).activity.id, activity.id);
  }
});

test('disabled accounts within the recovery window do not qualify for whole-activity deletion', t => {
  const f = fixture(t);
  const { activity, credentials } = f.create();
  activity.members[1].lastActiveAt = f.now;
  f.write(activity);
  f.db.prepare('INSERT INTO disabled_accounts VALUES (?)').run(credentials[1].account.account.id);
  f.store.pruneExpiredGuests(f.now);
  assert.ok(f.read(activity.id));
});

test('cleanup removes activity-owned records but preserves accounts, logins and unrelated activities', t => {
  const f = fixture(t);
  const { activity, credentials } = f.create(['account', 'guest']);
  const keep = f.create().activity;
  keep.members[0].lastActiveAt = f.now; f.write(keep);
  const accountId = credentials[0].account.account.id;
  f.db.prepare('INSERT INTO guest_claims VALUES (?, ?, ?, ?)').run('claim', accountId, activity.id, activity.hostId);
  f.db.prepare('INSERT INTO private_diaries VALUES (?, ?, ?, ?)').run(activity.id, activity.hostId, '过期私密手账', f.now);
  f.db.prepare('INSERT INTO photos VALUES (?, ?, ?, ?, ?)').run('deleted-photo', activity.id, activity.hostId, 'image/png', Buffer.from([1, 2]));
  activity.journal.comments.push({ memberId: activity.hostId, text: '过期留言' });
  activity.journal.photos.push({ id: 'deleted-photo', memberId: activity.hostId });
  f.write(activity);
  assert.ok(f.db.prepare('SELECT 1 FROM activity_create_requests WHERE activity_id = ?').get(activity.id));
  f.store.pruneExpiredGuests(f.now);
  for (const table of ['activities', 'sessions', 'account_memberships', 'guest_memberships', 'guest_claims', 'private_diaries', 'activity_create_requests', 'photos']) {
    const key = table === 'activities' ? 'id' : 'activity_id';
    assert.equal(f.db.prepare(`SELECT count(*) AS n FROM ${table} WHERE ${key} = ?`).get(activity.id).n, 0, table);
  }
  assert.equal(f.db.prepare('SELECT count(*) AS n FROM guest_expiry').get().n, 0);
  assert.ok(f.read(keep.id));
  assert.equal(f.store.account(credentials[0].token).account.id, accountId);
  assert.deepEqual(f.db.prepare('PRAGMA foreign_key_check').all(), []);
});

test('completed and cancelled activities survive, including solo guest activities', t => {
  const f = fixture(t);
  for (const status of ['completed', 'cancelled']) {
    for (const kinds of [['account', 'account'], ['guest']]) {
      const { activity } = f.create(kinds);
      activity.status = status; f.write(activity);
      f.store.pruneExpiredGuests(f.now);
      assert.equal(f.read(activity.id).status, status);
    }
  }
});

test('completed and cancelled activities retain public journals, private diaries and stored photos', t => {
  const f = fixture(t);
  for (const content of ['feelings', 'comments', 'photos', 'private', 'photo-bytes']) {
    const { activity } = f.create(['guest']);
    activity.status = content === 'private' ? 'cancelled' : 'completed';
    f.write(activity);
    if (['feelings', 'comments', 'photos'].includes(content)) {
      activity.journal[content].push({ id: content, memberId: activity.hostId, text: '保留内容' });
      f.write(activity);
    } else if (content === 'private') {
      f.db.prepare('INSERT INTO private_diaries VALUES (?, ?, ?, ?)').run(activity.id, activity.hostId, '私密手账', f.now);
    } else {
      f.db.prepare('INSERT INTO photos VALUES (?, ?, ?, ?, ?)').run('bytes', activity.id, activity.hostId, 'image/png', Buffer.from([1, 2]));
    }
    f.store.pruneExpiredGuests(f.now);
    assert.ok(f.read(activity.id), content);
    if (content === 'private') assert.equal(f.db.prepare('SELECT text FROM private_diaries WHERE activity_id = ?').get(activity.id).text, '私密手账');
    else if (content === 'photo-bytes') assert.deepEqual(Buffer.from(f.db.prepare('SELECT data FROM photos WHERE activity_id = ?').get(activity.id).data), Buffer.from([1, 2]));
    else assert.deepEqual(f.read(activity.id).journal[content], activity.journal[content]);
  }
});

test('a winning round due before final expiry is settled and kept, even without visits', t => {
  const f = fixture(t);
  const { activity } = f.create();
  activity.status = 'voting'; activity.round = 1; activity.paused = false;
  activity.deadline = f.now - 1;
  activity.candidates = [{ id: 'winner', name: '地点', overallRank: 1 }];
  activity.votes = { [activity.hostId]: 'winner' };
  f.write(activity);
  f.store.pruneExpiredGuests(f.now);
  assert.equal(f.read(activity.id).status, 'completed');
  assert.equal(f.read(activity.id).winningCandidateId, 'winner');
});

test('paused and no-vote unfinished activities can be removed once everyone expires', t => {
  const f = fixture(t);
  for (const paused of [false, true]) {
    const { activity } = f.create();
    activity.status = 'voting'; activity.round = 1; activity.paused = paused;
    activity.deadline = f.now - 1; activity.votes = {};
    f.write(activity);
    f.store.pruneExpiredGuests(f.now);
    assert.equal(f.read(activity.id), undefined);
  }
});

test('failed deletion rolls back membership cleanup and can be retried', t => {
  const f = fixture(t);
  const { activity } = f.create(['account', 'guest']);
  f.db.exec("CREATE TRIGGER block_cleanup BEFORE DELETE ON activities BEGIN SELECT RAISE(ABORT, 'test failure'); END");
  assert.throws(() => f.store.pruneExpiredGuests(f.now), /test failure/);
  assert.ok(f.read(activity.id));
  assert.equal(f.db.prepare('SELECT count(*) AS n FROM sessions WHERE activity_id = ?').get(activity.id).n, 1);
  assert.equal(f.db.prepare('SELECT count(*) AS n FROM account_memberships WHERE activity_id = ?').get(activity.id).n, 1);
  f.db.exec('DROP TRIGGER block_cleanup');
  f.store.pruneExpiredGuests(f.now);
  assert.equal(f.read(activity.id), undefined);
});

test('server startup cleans expired account activities without an HTTP request', async t => {
  const f = fixture(t);
  const { activity } = f.create();
  const server = createServer(f.store, {});
  try {
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    assert.equal(f.read(activity.id), undefined);
  } finally { await new Promise(resolve => server.close(resolve)); }
});

test('idle periodic cleanup retries failures and stops when the server closes', async t => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const errors = t.mock.method(console, 'error', () => {});
  let calls = 0;
  const server = createServer({ pruneExpiredGuests() { if (++calls === 1) throw Error('temporary failure'); } }, {});
  try {
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    assert.equal(calls, 1); assert.equal(errors.mock.callCount(), 1);
    t.mock.timers.tick(60000);
    assert.equal(calls, 2);
  } finally { await new Promise(resolve => server.close(resolve)); }
  t.mock.timers.tick(60000);
  assert.equal(calls, 2);
});
