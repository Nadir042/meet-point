const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(require.resolve('../journal.js'), 'utf8');
const helper = source.slice(source.indexOf('  function calendarMove('), source.indexOf('  let busy ='));
const context = vm.createContext({});
vm.runInContext(helper + ';globalThis.move = calendarMove;', context);

test('calendar arrows cross month and year without skipping days', () => {
  assert.equal(context.move('2026-12-31', 'ArrowRight'), '2027-01-01');
  assert.equal(context.move('2027-01-01', 'ArrowLeft'), '2026-12-31');
  assert.equal(context.move('2026-03-02', 'ArrowUp'), '2026-02-23');
  assert.equal(context.move('2026-02-23', 'ArrowDown'), '2026-03-02');
});
test('calendar week boundaries use Monday through Sunday', () => {
  assert.equal(context.move('2026-12-13', 'Home'), '2026-12-07');
  assert.equal(context.move('2026-12-07', 'End'), '2026-12-13');
  assert.equal(context.move('2026-12-09', 'Home'), '2026-12-07');
});
test('calendar month keys clamp dates in leap and non-leap years', () => {
  assert.equal(context.move('2028-01-31', 'PageDown'), '2028-02-29');
  assert.equal(context.move('2027-03-31', 'PageUp'), '2027-02-28');
  assert.equal(context.move('2026-12-08', 'PageDown'), '2027-01-08');
  assert.equal(context.move('2026-12-08', 'Enter'), null);
});
