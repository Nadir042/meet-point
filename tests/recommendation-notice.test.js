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
    openModal: (...args) => opened.push(args), setInterval() {}, matchMedia: () => ({ matches: true }) };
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
  assert.match(opened[0][1], /碰个杯吧/);
  assert.doesNotMatch(opened[0][1], /cheers-art/);
  assert.equal(opened[0][3], 'recommendation-ready-dialog');
  const refreshed = { ...context };
  vm.createContext(refreshed);
  vm.runInContext(fragment + ';notifyRecommendationReady();', refreshed);
  assert.equal(opened.length, 1);
  activity.round = 2;
  context.notify();
  assert.equal(opened.length, 2);
});

test('full-page splash cleans up and does not interrupt a new dialog or activity', () => {
  const activity = { id: 'activity', viewerId: 'member', round: 1, status: 'voting', candidates: [{}] };
  const dialog = { open: false }, layers = [], timers = [], opened = [];
  const context = { document: { hidden: false, getElementById: () => null,
    createElement: () => ({ setAttribute() {}, showPopover() {}, remove() { this.removed = true; } }), body: { append: el => layers.push(el) } },
    HTMLElement: { prototype: { showPopover() {} } }, matchMedia: () => ({ matches: false }),
    appSurface: 'workspace', active: () => activity, $: () => dialog, isShared: () => true,
    localStorage: { getItem() {}, setItem() {} }, openModal: (...args) => opened.push(args),
    setInterval() {}, setTimeout: callback => timers.push(callback) };
  vm.createContext(context);
  vm.runInContext(fragment + ';globalThis.notify = notifyRecommendationReady;', context);
  context.notify();
  assert.equal(opened.length, 0);
  assert.equal((layers[0].innerHTML.match(/class="cheers-droplet"/g) || []).length, 6);
  assert.equal((layers[0].innerHTML.match(/class="cheers-jet"/g) || []).length, 6);
  assert.doesNotMatch(layers[0].innerHTML, /cheers-sheet/);
  assert.match(layers[0].innerHTML, /attributeName="d"/);
  dialog.open = true;
  timers.shift()();
  assert.equal(layers[0].removed, true);
  assert.equal(opened.length, 0);
  dialog.open = false;
  activity.round = 2;
  context.notify();
  activity.id = 'another-activity';
  timers.shift()();
  assert.equal(opened.length, 0);
  context.notify();
  timers.shift()();
  assert.equal(opened.length, 1);
});
