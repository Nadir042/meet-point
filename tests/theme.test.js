const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(require.resolve('../theme.js'), 'utf8');

function setup(saved, systemDark = false, brokenStorage = false) {
  const root = { dataset: {}, style: {} }, meta = {}, listeners = {};
  const storage = new Map(saved ? [['meetpoint-theme-v1', saved]] : []);
  const media = { matches: systemDark, addEventListener: (_, listener) => { listeners.system = listener; } };
  const context = { document: { documentElement: root, querySelector: () => ({ setAttribute: (name, value) => { meta[name] = value; } }), querySelectorAll: () => [], addEventListener() {} },
    window: { addEventListener: (name, listener) => { listeners[name] = listener; } }, matchMedia: () => media,
    localStorage: { getItem: key => { if (brokenStorage) throw Error('denied'); return storage.get(key); }, setItem: (key, value) => { if (brokenStorage) throw Error('denied'); storage.set(key, value); } } };
  vm.runInNewContext(source, context);
  return { root, meta, listeners, media, storage, theme: context.window.MeetPointTheme };
}
test('theme defaults to system, follows changes, and persists a manual override', () => {
  const state = setup(undefined, true);
  assert.equal(state.root.dataset.theme, 'dark');
  assert.equal(state.meta.content, '#1e1b1a');
  state.media.matches = false; state.listeners.system();
  assert.equal(state.root.dataset.theme, 'light');
  state.theme.setMode('dark');
  assert.equal(state.storage.get('meetpoint-theme-v1'), 'dark');
  state.listeners.system();
  assert.equal(state.root.dataset.theme, 'dark');
  assert.equal(setup(state.storage.get('meetpoint-theme-v1')).root.dataset.theme, 'dark');
});
test('theme handles corrupt or denied storage and synchronizes other tabs', () => {
  const state = setup('invalid', true);
  assert.equal(state.theme.getMode(), 'system');
  state.listeners.storage({ key: 'meetpoint-theme-v1', newValue: 'light' });
  assert.equal(state.root.dataset.theme, 'light');
  state.listeners.storage({ key: null, newValue: null });
  assert.equal(state.root.dataset.theme, 'dark');
  const denied = setup(null, false, true);
  denied.theme.setMode('dark');
  assert.equal(denied.root.dataset.theme, 'dark');
  denied.theme.setMode('bogus');
  assert.equal(denied.theme.getMode(), 'dark');
});
