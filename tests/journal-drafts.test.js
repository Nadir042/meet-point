const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(require.resolve('../journal.js'), 'utf8');
const helpers = source.slice(source.indexOf('  let session = null;'), source.indexOf('  function decorateJournal('));

test('journal close only prompts for actual unsaved edits and refuses while saving', () => {
  const diary = { value: '已经保存的日记' }, comment = { value: '' };
  const prompts = [], messages = [];
  const context = { document: { getElementById: () => ({ scrollTop: 80 }), querySelector: selector => selector.includes('diary') ? diary : comment },
    getState: () => ({ activities: [{ id: 'a', journal: { feelings: [{ memberId: 'me', text: '已经保存的感受' }] } }] }),
    viewer: () => 'me', pendingPhotos: [], busy: false, confirm: message => { prompts.push(message); return false; }, toast: message => messages.push(message) };
  vm.createContext(context);
  vm.runInContext(helpers + ";session = { id:'a',tab:'diary',diary:{text:'已经保存的日记'},scroll:{},drafts:{} }; globalThis.closeJournal = beforeClose;", context);
  assert.equal(context.closeJournal(), true);
  assert.equal(prompts.length, 0);
  diary.value = '修改但还没保存';
  assert.equal(context.closeJournal(), false);
  assert.equal(diary.value, '修改但还没保存');
  diary.value = '已经保存的日记';
  comment.value = '留言草稿';
  assert.equal(context.closeJournal(), false);
  comment.value = '';
  context.pendingPhotos.push({ id: 'pending' });
  assert.equal(context.closeJournal(), false);
  context.pendingPhotos.length = 0;
  context.busy = true;
  assert.equal(context.closeJournal(), false);
  assert.match(messages.at(-1), /正在保存/);
});
