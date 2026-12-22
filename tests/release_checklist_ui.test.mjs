import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';

const require = createRequire(import.meta.url);
const {JSDOM} = require(require.resolve('jsdom', {paths: [process.env.PCL_TEST_MODULES || process.cwd()]}));
const dom = new JSDOM('<!doctype html><dialog id="editor"><p id="editorNotice"></p><div id="editorBody"></div></dialog>');
globalThis.document = dom.window.document;
const $ = selector => document.querySelector(selector);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const {createTaxConfigUI} = await import('../staff-tax-config.mjs');

function setup() {
  const row = {check_code: 'TAX', title: 'Sample computations signed off', owner_position: 'Engagement Partner', status: 'Passed',
    evidence: '14 Dec 2026\nFictional evidence', reviewed_at: '2026-12-14T11:44:25Z', reviewed_by_name: 'Fictional <Partner>', revision: 2};
  const untouched = {check_code: 'UAT', title: 'Staff acceptance', owner_position: 'Manager', status: 'Not tested', evidence: '', reviewed_at: null, reviewed_by_name: null, revision: 1};
  const sent = [], modals = [];
  let failRead = false;
  const ctx = {
    $, esc,
    field: () => '', check: () => '', today: () => '2026-12-22', shortDate: v => v.slice(0, 10), badge: esc,
    select: (name, label, items, value) => `<select name="${name}">${items.map(i => `<option${i === value ? ' selected' : ''}>${i}</option>`).join('')}</select>`,
    area: (name, label, value) => `<textarea name="${name}">${esc(value)}</textarea>`,
    form: body => `<form id="editForm">${body}</form>`,
    table: (head, rows) => `<table>${rows.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join('')}</tr>`).join('')}</table>`,
    button: (action, label, id) => `<button data-action="${action}" data-id="${id}">${label}</button>`,
    modal(title, html, submit, afterSave, options = {}) { modals.push({title, submit, afterSave, options}); $('#editorNotice').textContent = ''; $('#editorBody').innerHTML = html; },
    async request(p) {
      sent.push(p);
      if (p.action === 'release_read') { if (failRead) throw Error('offline'); return {environment: 'TEST', automatic_checks: null, checks: [row, untouched], limits: []}; }
      return {ok: true};
    },
    data: () => ({me: {category_code: 'PARTNER', staff_id: 'p1'}, suite: {rates: []}, clients: [], firms: []}), render() {}
  };
  return {ui: createTaxConfigUI(ctx), sent, modals, breakReads: () => { failRead = true; }};
}
const values = () => new dom.window.FormData($('#editForm'));

test('the checklist shows who last reviewed an entry and when, only where it was reviewed', async () => {
  const {ui} = setup();
  await ui.handle('release-read');
  const [reviewed, untouched] = document.querySelectorAll('table:last-of-type tr');
  assert.match(reviewed.textContent, /Last reviewed 2026-12-14 by Fictional <Partner>/);
  assert.doesNotMatch(untouched.textContent, /Last reviewed/);
});

test('an unchanged entry is refused with an explanation and is never sent', async () => {
  const {ui, sent, modals} = setup();
  await ui.handle('release-read');
  await ui.handle('release-edit', 'TAX');
  const edit = modals.at(-1);
  await assert.rejects(async () => edit.submit(values()), /Nothing was changed, so nothing was saved/);
  $('[name=evidence]').value += '  \n';
  await assert.rejects(async () => edit.submit(values()), /Nothing was changed/);
  assert.equal(sent.some(p => p.action === 'release_check_save'), false);
});

test('a status or evidence change is saved, then the checklist reopens with a confirmation', async () => {
  const {ui, sent, modals} = setup();
  await ui.handle('release-read');
  await ui.handle('release-edit', 'TAX');
  const edit = modals.at(-1);
  $('[name=status]').value = 'Blocked';
  await edit.submit(values());
  assert.deepEqual({...sent.at(-1)}, {action: 'release_check_save', status: 'Blocked', evidence: '14 Dec 2026\nFictional evidence', check_code: 'TAX', revision: 2});
  await edit.afterSave();
  assert.equal(sent.at(-1).action, 'release_read');
  assert.equal(modals.at(-1).title, 'Testing & go-live readiness');
  assert.equal($('#releaseSaved').textContent, 'Saved: Sample computations signed off');
  assert.equal(edit.options.refreshWorkspace, false);
  await edit.options.onBack();
  assert.equal(modals.at(-1).title, 'Testing & go-live readiness');
  assert.equal($('#releaseSaved'), null, 'going back is not reported as a save');
});

test('a failed reopen says that the entry was saved', async () => {
  const {ui, modals, breakReads} = setup();
  await ui.handle('release-read');
  await ui.handle('release-edit', 'UAT');
  breakReads();
  await assert.rejects(modals.at(-1).afterSave(), /Your update was saved, but the checklist could not be reopened/);
});
