'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { matches } = require('../place-policy');
const { recommend } = require('../recommendation');

const cinema = {
  placeId: 'cinema', name: '红星电影世界(百联曲阳购物中心店)',
  category: '体育休闲服务;影剧院;电影院', typecode: '080601',
  lng: 121.48, lat: 31.28, venueCost: 60, venueCostStatus: 'known'
};
const mall = { ...cinema, placeId: 'mall', name: '百联曲阳购物中心',
  category: '购物服务;商场;购物中心', typecode: '060101', lng: 121.49 };
function run(places, preferences) {
  const members = preferences.map((preference, i) => ({
    id: String(i), modes: ['步行'],
    ...(typeof preference === 'string' ? { preferences: [preference] } : preference),
    origin: { lng: 121.48, lat: 31.28 + i * 0.01 }, budgetMin: 0, budgetMax: 200, budget: 200
  }));
  return recommend({ type: '休闲娱乐', members, round: 0 }, {
    search: async () => places,
    route: async () => ({ minutes: 10, distanceMeters: 500 })
  });
}

const customMall = { preferenceSelections: ['其他'], preferenceDetail: '购物中心' };

test('自定义购物中心不应因影院分店名称而获得匹配分', async () => {
  const result = await run([cinema], [{ preferenceSelections: ['电影院'] }, customMall]);
  const [candidate] = result.candidates;
  assert.equal(candidate.dimensions.preference, 7);
  assert.ok(!candidate.reasons.some(reason => reason.includes('购物中心')));
  assert.ok(result.warnings.some(warning => warning.includes('未覆盖') && warning.includes('购物中心')));
});

test('自定义购物中心只匹配商场本身，缺少分类时忽略分店后缀', async () => {
  const result = await run([cinema, mall], [customMall, customMall]);
  assert.deepEqual(result.candidates.map(p => p.placeId), ['mall']);
  assert.equal(result.candidates[0].dimensions.preference, 10);
  assert.equal(matches({ name: '某影城（百联购物中心店）' }, '购物中心'), false);
  assert.equal(matches({ name: '百联购物中心' }, '购物中心'), true);
});

test('BUG-A-003: a branch location is not a second venue type', () => {
  assert.equal(matches(cinema, '电影院'), true);
  assert.equal(matches(cinema, '商场'), false);
  assert.equal(matches(cinema, '逛街'), false);
  assert.equal(matches({ ...cinema, category: '' }, '商场'), false);
  assert.equal(matches({ name: '餐厅（某购物中心店）', category: '餐饮服务;中餐厅' }, '商场'), false);
  assert.equal(matches(mall, '逛街'), true);
  assert.equal(matches(cinema, '红星电影世界'), true);
});

test('BUG-A-003: handle missing metadata and unparenthesized branch names', () => {
  assert.equal(matches({ name: cinema.name }, '商场'), false);
  assert.equal(matches({ name: '某影城百联购物中心店' }, '商场'), false);
  assert.equal(matches({ name: '某影城百联购物中心店' }, '电影院'), true);
  assert.equal(matches({ name: '某购物中心' }, '商场'), true);
  assert.equal(matches({ name: '某购物中心店', category: '生活服务;美容美发店' }, '商场'), false);
  assert.equal(matches({ ...mall, name: '某购物中心（影城旁）' }, '电影院'), false);
});

test('BUG-A-003: score and reasons reflect only the cinema, without relaxing budgets', async () => {
  const result = await run([cinema, { ...mall, venueCost: 201 }], ['电影院', '商场']);
  assert.deepEqual(result.candidates.map(p => p.placeId), ['cinema']);
  const [p] = result.candidates;
  assert.equal(p.dimensions.preference, 7);
  assert.ok(p.reasons.some(s => s.includes('匹配偏好：电影院')));
  assert.ok(!p.reasons.some(s => s.includes('商场')));
  assert.ok(result.warnings.some(s => s.includes('未覆盖') && s.includes('商场')));
});

test('BUG-A-003: distinct venues cover both preferences', async () => {
  const result = await run([cinema, mall], ['电影院', '商场']);
  assert.deepEqual(result.candidates.map(p => p.dimensions.preference), [7, 7]);
  assert.ok(!result.warnings.some(s => s.includes('未覆盖')));
});

for (const [preference, id] of [['电影院', 'cinema'], ['商场', 'mall'], ['红星电影世界', 'cinema']]) {
  test('BUG-A-003: single preference ' + preference, async () => {
    const result = await run([cinema, mall], [preference, preference]);
    assert.deepEqual(result.candidates.map(p => p.placeId), [id]);
    assert.equal(result.candidates[0].dimensions.preference, 10);
  });
}
