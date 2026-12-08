const test = require('node:test');
const assert = require('node:assert/strict');
const { openStore } = require('../shared-store');
const { createServer } = require('../server');

for (const identity of ['account', 'guest']) {
test(`${identity}: last member requirements automatically generate once, preserving caller privacy`, async () => {
  const store = openStore(':memory:');
  let searches = 0;
  const provider = {
    search: async () => { searches++; return [{ placeId: 'food', provider: 'amap', name: '餐厅', category: '中餐厅', typecode: '050100', lng: 121.47, lat: 31.22 }]; },
    route: async () => ({ minutes: 10, distanceMeters: 1000, cost: 0, costStatus: 'known', transfers: 0 })
  };
  const server = createServer(store, provider);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    let host = identity === 'account' ? store.register({ username: 'auto_host', password: 'password123' }).token : undefined;
    let member = identity === 'account' ? store.register({ username: 'auto_member', password: 'password123' }).token : undefined;
    const created = store.create({ title: '自动推荐测试', nickname: '发起者', type: '聚餐', date: '2026-12-12', time: '18:30' }, host);
    const activity = created.activity;
    const joined = store.join({ code: activity.code, nickname: '成员' }, member);
    host ||= created.token;
    member ||= joined.token;
    const needs = { origin: { provider: 'amap', placeId: 'origin', name: '私密出发地', lng: 121.46, lat: 31.23 }, mode: '公共交通', preference: '不限', budget: 100, shared: false, autoRecommend: true };
    const save = async token => {
      const response = await fetch(`${base}/api/activities/${activity.id}/requirements`, { method: 'PUT', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(needs) });
      assert.equal(response.status, 200);
      return (await response.json()).data;
    };
    assert.equal((await save(host)).activity.round, 0);
    const generated = await save(member);
    assert.equal(generated.autoRecommendationError, undefined);
    assert.equal(generated.activity.round, 1);
    assert.equal(generated.activity.status, 'voting');
    assert.equal(generated.activity.members.find(m => m.id === activity.hostId).origin, null);
    const count = searches;
    await save(member);
    assert.equal(searches, count);
    assert.equal(store.get(activity.id, host).activity.round, 1);
  } finally { await new Promise(resolve => server.close(resolve)); store.close(); }
});
}

for (const changed of [false, true]) {
test(`saving ${changed ? 'changed' : 'identical'} requirements during automatic recommendation ${changed ? 'invalidates stale results' : 'preserves the running job'}`, async () => {
  const store = openStore(':memory:');
  let releaseSearch, searchStarted, secondSaved;
  const gate = new Promise(resolve => { releaseSearch = resolve; });
  const started = new Promise(resolve => { searchStarted = resolve; });
  const saved = new Promise(resolve => { secondSaved = resolve; });
  let saves = 0, jobs = 0;
  const requirements = store.requirements.bind(store), recommendLive = store.recommendLive.bind(store);
  store.requirements = (...args) => { const result = requirements(...args); if (++saves === 3) secondSaved(); return result; };
  store.recommendLive = (...args) => { jobs++; return recommendLive(...args); };
  const provider = {
    search: async () => { searchStarted(); await gate; return [{ placeId: 'food', provider: 'amap', name: '餐厅', category: '中餐厅', typecode: '050100', lng: 121.47, lat: 31.22 }]; },
    route: async () => ({ minutes: 10, distanceMeters: 1000, cost: 0, costStatus: 'known', transfers: 0 })
  };
  const server = createServer(store, provider);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const created = store.create({ title: '重复保存测试', nickname: '发起者', type: '聚餐', date: '2026-12-12', time: '18:30' });
    const joined = store.join({ code: created.activity.code, nickname: '成员' });
    const needs = { origin: { provider: 'amap', placeId: 'origin', name: '私密出发地', lng: 121.46, lat: 31.23 }, mode: '公共交通', preference: '不限', budget: 100, shared: false, autoRecommend: true };
    const save = async (token, input = needs) => {
      const response = await fetch(`http://127.0.0.1:${server.address().port}/api/activities/${created.activity.id}/requirements`, {
        method: 'PUT', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(input)
      });
      assert.equal(response.status, 200);
      return (await response.json()).data;
    };
    await save(created.token);
    const first = save(joined.token);
    await started;
    const second = save(joined.token, changed ? { ...needs, origin: { ...needs.origin, lng: 121.48 } } : needs);
    await saved;
    releaseSearch();
    const results = await Promise.all([first, second]);
    assert.equal(jobs, 1);
    for (const result of results) {
      assert.equal(result.activity.round, changed ? 0 : 1);
      if (changed) assert.match(result.autoRecommendationError, /活动已更新/);
      else assert.equal(result.autoRecommendationError, undefined);
    }
    if (changed) {
      const latest = store.get(created.activity.id, joined.token).activity;
      assert.equal(latest.members.find(member => member.id === latest.viewerId).origin.lng, 121.48);
      assert.equal((await save(joined.token, { ...needs, origin: { ...needs.origin, lng: 121.48 } })).activity.round, 1);
    }
  } finally {
    releaseSearch();
    await new Promise(resolve => server.close(resolve));
    store.close();
  }
});
}
