'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { rank } = require('../recommendation');

const activity = count => ({
  type: '聚餐',
  members: Array.from({ length: count }, () => ({ preference: '不限' }))
});
const place = (placeId, times, transfers = []) => ({
  placeId,
  routes: times.map((minutes, index) => ({ minutes, transfers: transfers[index] ?? 0 }))
});

test('fairness measures dispersion across all members, even when two venues have the same time gap', () => {
  const result = rank(activity(4), [
    place('spread', [20, 20, 60, 60]),
    place('clustered', [20, 40, 40, 60]),
    place('equal', [100, 100, 100, 100])
  ], 1);
  const venues = Object.fromEntries(result.candidates.map(p => [p.placeId, p]));
  assert.equal(venues.spread.gap, venues.clustered.gap);
  assert.equal(venues.spread.routeSummary.averageMinutes, venues.clustered.routeSummary.averageMinutes);
  assert.equal(venues.spread.routeSummary.standardDeviationMinutes, 20);
  assert.equal(venues.clustered.routeSummary.standardDeviationMinutes, Math.sqrt(200));
  assert.equal(venues.spread.dimensions.fairness, 6.3);
  assert.equal(venues.clustered.dimensions.fairness, 7.2);
  assert.equal(venues.equal.dimensions.fairness, 10);
  assert.ok(venues.equal.dimensions.convenience < venues.clustered.dimensions.convenience);
  assert.deepEqual(result.groups.fairness, ['c_1_equal', 'c_1_clustered', 'c_1_spread']);
});

test('convenience combines time and transfers per member before comparing the longest adjusted trip', () => {
  const result = rank(activity(2), [
    place('shorter-burden', [110, 90], [0, 3]),
    place('longer-burden', [120, 70])
  ], 1);
  const venues = Object.fromEntries(result.candidates.map(p => [p.placeId, p]));
  assert.equal(venues['shorter-burden'].routeSummary.maxAdjustedMinutes, 117);
  assert.equal(venues['longer-burden'].routeSummary.maxAdjustedMinutes, 120);
  assert.equal(venues['shorter-burden'].dimensions.convenience, 4.1);
  assert.equal(venues['longer-burden'].dimensions.convenience, 4);
  assert.deepEqual(result.groups.convenience, ['c_1_shorter-burden', 'c_1_longer-burden']);
});

test('fairness and convenience can rank venues with identical rounded scores', () => {
  const fairness = rank(activity(2), [place('larger-gap', [9, 130]), place('smaller-gap', [40, 160])], 1);
  assert.deepEqual(fairness.candidates.map(p => p.dimensions.fairness), [2.5, 2.5]);
  assert.deepEqual(fairness.groups.fairness, ['c_1_smaller-gap', 'c_1_larger-gap']);

  const convenience = rank(activity(2), [place('longer-trip', [15, 141]), place('shorter-trip', [138, 140])], 1);
  assert.deepEqual(convenience.candidates.map(p => p.dimensions.convenience), [3.4, 3.4]);
  assert.deepEqual(convenience.groups.convenience, ['c_1_shorter-trip', 'c_1_longer-trip']);
});
