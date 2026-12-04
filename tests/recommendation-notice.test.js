const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');

const source = fs.readFileSync(require.resolve('../app.js'), 'utf8');
const fragment = source.slice(source.indexOf('  const recommendationNotices = new Set();'), source.indexOf('  function openModal('));

test('recommendation celebration only appears once per member and round, including after refresh', () => {
  const activity = { id: 'activity', viewerId: 'member', round: 1, status: 'voting', candidates: [{ id: 'place' }] };
  const storage = new Map();
  const opened = [];
  const dialog = { open: false };
  const context = { document: { hidden: false }, appSurface: 'workspace', active: () => activity,
    $: () => dialog, isShared: () => true, localStorage: { getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value) },
    openModal: (...args) => opened.push(args), setInterval() {} };
  const load = () => { vm.createContext(context); vm.runInContext(fragment + ';globalThis.notify = notifyRecommendationReady;', context); };
  load();
  dialog.open = true;
  context.notify();
  assert.equal(opened.length, 0);
  dialog.open = false;
  activity.candidates = [];
  context.notify();
  assert.equal(opened.length, 0);
  activity.candidates = [{ id: 'place' }];
  context.notify();
  context.notify();
  assert.equal(opened.length, 1);
  assert.match(opened[0][1], /cheers-art/);
  assert.equal(opened[0][3], 'recommendation-ready-dialog');
  const refreshed = { ...context };
  vm.createContext(refreshed);
  vm.runInContext(fragment + ';notifyRecommendationReady();', refreshed);
  assert.equal(opened.length, 1);
  activity.round = 2;
  context.notify();
  assert.equal(opened.length, 2);
});
