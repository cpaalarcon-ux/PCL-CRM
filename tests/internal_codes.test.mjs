// iTax internal codes register (14 Dec 2026): one code per compliance client, linked to the KRA PIN, open to every staff member with
// compliance access (not per project), masked until shown, changed through a New + Confirm pop-up, every change and reveal recorded.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, readdirSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {JSDOM} from 'jsdom';
import {createInternalCodesUI, internalCodeProblem, matchesInternalCodeSearch, isComplianceTask} from '../staff-internal-codes.mjs';
import {internalCodeAction, internalCodeProblem as serverProblem} from '../supabase/functions/staff-workspace-v12/internal-code-actions.ts';
import {clientVaultAction} from '../supabase/functions/staff-workspace-v12/client-vault-actions.ts';
import {areaForStaffAction} from '../supabase/functions/staff-workspace-v12/staff-access-control.mjs';
import {moduleLinks} from '../staff-nav.mjs';
import {resourcesView} from '../staff-resources.mjs';

const fakeKey = '5c'.repeat(32);
const fakeCode = 'Fictional#Code 2026';
const id = () => crypto.randomUUID();
const rd = f => readFileSync(new URL('../'+f, import.meta.url), 'utf8');
const tick = () => new Promise(setImmediate);

test('code rules match on the browser and the server', () => {
 for (const [code, confirm, re] of [['', '', /Enter the new/], ['abc', 'abd', /do not match/], ['a\nb', 'a\nb', /control/], ['x'.repeat(1025), 'x'.repeat(1025), /too long/]]) {
  assert.match(internalCodeProblem(code, confirm), re);
  assert.equal(serverProblem(code, confirm), internalCodeProblem(code, confirm));
 }
 assert.equal(internalCodeProblem(fakeCode, fakeCode), '');
 const row = {company_name: 'ABC Limited', trading_name: 'ABC Stores', kra_pin: 'P051234567A'};
 assert.ok(matchesInternalCodeSearch(row, 'abc lim'));
 assert.ok(matchesInternalCodeSearch(row, 'p0512'));
 assert.ok(matchesInternalCodeSearch(row, 'stores'));
 assert.ok(!matchesInternalCodeSearch(row, 'XYZ'));
 assert.ok(isComplianceTask({task_name: 'Prepare file'}, {service_code: 'TAX-COMP'}));
 for (const name of ['VAT return November', 'PAYE filing', 'TOT for October', 'Income tax return 2025', 'Instalment tax Q3'])
  assert.ok(isComplianceTask({task_name: name}, {service_code: 'ACC-BOOK'}), name);
 assert.ok(!isComplianceTask({task_name: 'Audit planning'}, {service_code: 'AUD-STAT'}));
});

test('register is masked, searches by name or PIN, reveals on Show and saves only a matching New and Confirm code', async t => {
 const dom = new JSDOM('<body><main></main></body>', {pretendToBeVisual: true});
 t.after(() => dom.window.close());
 const doc = dom.window.document, host = doc.querySelector('main'), sent = [];
 const clients = [
  {client_id: 'c1', company_name: 'ABC Limited', kra_pin: 'P051111111A', has_code: true, revision: 3, updated_at: '2026-12-10T08:00:00Z', updated_by: 'Fictional Manager', can_edit: true},
  {client_id: 'c2', company_name: 'XYZ Limited', kra_pin: 'P052222222B', has_code: false, revision: 0, can_edit: true},
  {client_id: 'c3', company_name: 'No Pin Traders', kra_pin: null, has_code: false, revision: 0, can_edit: true},
 ];
 const ui = createInternalCodesUI({doc, esc: s => String(s ?? ''), request: async p => {
  sent.push({...p});
  if (p.action === 'internal_code_list') return {configured: true, clients};
  if (p.action === 'internal_code_reveal') return {code: fakeCode};
  return {revision: 1};
 }});
 ui.mountRegister(host);
 await tick();
 assert.equal(host.querySelectorAll('tbody tr').length, 3);
 const abc = host.querySelector('tr[data-client="c1"]');
 assert.equal(abc.querySelector('[data-code-value]').textContent, '••••••••');
 assert.match(abc.textContent, /Fictional Manager/);
 assert.match(host.querySelector('tr[data-client="c2"]').textContent, /Not saved/);
 const search = host.querySelector('[data-code-search]');
 search.value = 'p0522'; search.dispatchEvent(new dom.window.Event('input'));
 await new Promise(r => setTimeout(r, 5));
 assert.deepEqual([...host.querySelectorAll('tbody tr')].map(r => r.dataset.client), ['c2']);
 search.value = 'abc'; search.dispatchEvent(new dom.window.Event('input'));
 await new Promise(r => setTimeout(r, 5));
 const row = host.querySelector('tr[data-client="c1"]');
 row.querySelector('[data-code-show]').click();
 await tick();
 assert.equal(row.querySelector('[data-code-value]').textContent, fakeCode);
 dom.window.dispatchEvent(new dom.window.Event('blur'));
 assert.equal(row.querySelector('[data-code-value]').textContent, '••••••••', 'hidden again when the window loses focus');

 row.querySelector('[data-code-change]').click();
 const dialog = doc.querySelector('dialog.internal-code-dialog'), form = dialog.querySelector('form');
 assert.equal(form.elements.client_name.value, 'ABC Limited');
 assert.equal(form.elements.kra_pin.value, 'P051111111A');
 assert.equal(form.elements.client_name.readOnly, true);
 form.elements.code.value = 'one'; form.elements.confirm.value = 'two';
 form.dispatchEvent(new dom.window.Event('submit', {cancelable: true}));
 await tick();
 assert.match(dialog.querySelector('[data-code-error]').textContent, /do not match/);
 assert.ok(!sent.some(p => p.action === 'internal_code_change'), 'nothing is sent when the codes differ');
 form.elements.confirm.value = 'one';
 form.dispatchEvent(new dom.window.Event('submit', {cancelable: true}));
 await tick(); await tick();
 const change = sent.find(p => p.action === 'internal_code_change');
 assert.deepEqual(change, {action: 'internal_code_change', client_id: 'c1', code: 'one', confirm: 'one', revision: 3});
 assert.equal(doc.querySelector('dialog.internal-code-dialog'), null, 'the pop-up closes and is removed after saving');

 search.value = ''; search.dispatchEvent(new dom.window.Event('input'));
 await new Promise(r => setTimeout(r, 5));
 host.querySelector('[data-code-change="c3"]').click();
 const noPin = doc.querySelector('dialog.internal-code-dialog');
 assert.match(noPin.querySelector('[data-code-error]').textContent, /KRA PIN/);
 assert.equal(noPin.querySelector('[type=submit]').disabled, true);
 noPin.querySelector('[data-code-cancel]').click();
 assert.equal(doc.querySelector('dialog.internal-code-dialog'), null, 'Cancel closes the pop-up');
});

test('register is reachable from Tax & Returns, Resources and every compliance task', () => {
 assert.equal(areaForStaffAction('internal_code_list'), 'projects');
 assert.equal(areaForStaffAction('internal_code_change'), 'projects');
 for (const role of ['PARTNER', 'MANAGER', 'SUPERVISOR', 'ASSISTANT'])
  assert.ok(moduleLinks({category_code: role}, 'tax').some(l => l.suite === 'internal-codes-open'), role);
 assert.ok(!moduleLinks({category_code: 'INTERN'}, 'tax').some(l => l.suite === 'internal-codes-open'));
 assert.match(resourcesView(false, 'ASSISTANT'), /data-suite="internal-codes-open"/);
 assert.doesNotMatch(resourcesView(false, 'INTERN'), /internal-codes-open/);
 const suite = rd('staff-suite.mjs');
 assert.match(suite, /button\('internal-codes-open','Internal codes \(iTax\)'\)/);
 assert.match(suite, /await internalCodes\.handle\(action,id\)/);
 assert.match(suite, /button\('internal-code','Internal Code',cid\)/);
 assert.match(rd('staff-task-workspace.mjs'), /isComplianceTask\(t,p\)\?`<button type="button" data-suite="internal-code"/);
 for (const f of ['staff-action-rights.mjs', 'supabase/functions/staff-workspace-v12/staff-action-rights.mjs'])
  assert.match(rd(f), /\['itaxcode','projects','iTax internal codes \(compliance clients\)',staff,\{view:\['internal_code_list','internal_code_reveal'\],edit:\['internal_code_change'\]\}\]/);
 assert.equal(rd('staff-action-rights.mjs'), rd('supabase/functions/staff-workspace-v12/staff-action-rights.mjs'));
 assert.match(rd('supabase/functions/staff-workspace-v12/index.ts'), /await internalCodeAction\(tx,a,p\)/);
});

test('compliance-level access, one central code shared with the vault, audit of who and when, nothing in clear', async t => {
 const db = new PGlite();
 t.after(() => db.close());
 globalThis.Deno = {env: {get: key => ({PCL_CLIENT_VAULT_KEY_V1: fakeKey, PCL_CLIENT_VAULT_ACTIVE_KEY: 'V1'}[key])}};
 t.after(() => delete globalThis.Deno);
 const tx = async (parts, ...values) => {
  const query = parts.reduce((sql, part, i) => sql + part + (i < values.length ? '$' + (i + 1) : ''), '');
  return (await db.query(query, values)).rows;
 };
 tx.json = JSON.stringify;
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;
  create table auth.users(id uuid primary key);create table auth.sessions(id uuid primary key,user_id uuid references auth.users);
  create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;
  create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;`);
 const migrations = new URL('../supabase/migrations/', import.meta.url);
 for (const name of readdirSync(migrations).sort()) {
  const sql = readFileSync(new URL(name, migrations), 'utf8').replace('CREATE EXTENSION IF NOT EXISTS pg_cron;', '').replace(/SELECT cron.schedule[^\n]+/g, '');
  try { await db.exec(sql); } catch (error) { throw Error('Migration failed: ' + name + ' · ' + error.message, {cause: error}); }
 }
 const firm = id(), otherFirm = id(), taxClient = id(), bookClient = id(), farClient = id(), staff = {};
 await tx`insert into erp_private.firms(firm_id,firm_code,legal_name) values(${firm},'CODESQA','Fictional codes firm'),(${otherFirm},'FARQA','Fictional far firm')`;
 for (const [name, role, f] of [['partner', 'PARTNER', firm], ['manager', 'MANAGER', firm], ['assistant', 'ASSISTANT', firm], ['far', 'ASSISTANT', otherFirm], ['intern', 'INTERN', firm]]) {
  const a = staff[name] = {staff_id: id(), auth_user_id: id(), session: id(), category_code: role, full_name: name};
  await tx`insert into auth.users(id) values(${a.auth_user_id})`;
  await tx`insert into auth.sessions(id,user_id) values(${a.session},${a.auth_user_id})`;
  await tx`insert into erp_private.staff_members(staff_id,auth_user_id,staff_identifier,login_id,full_name,category_code,employment_type,
   contract_end_date,access_status,sessions_invalid_before) values(${a.staff_id},${a.auth_user_id},${name},${name},${name},${role},
   'Permanent',(current_date+365),'Active',now()-interval '1 day')`;
  await tx`insert into erp_private.pilot_sessions(session_id,staff_id,expires_at) values(${a.session},${a.staff_id},now()+interval '1 hour')`;
  await tx`insert into erp_private.staff_firm_access(staff_id,firm_id,scope) values(${a.staff_id},${f},'Assigned')`;
 }
 const as = async (name, run) => {
  const s = staff[name];
  await db.exec('begin');
  try {
   await tx`select set_config('request.jwt.claims',${JSON.stringify({sub: s.auth_user_id, session_id: s.session})},true)`;
   await db.exec('set local role erp_api');
   const r = await run(s);
   await db.exec('commit');
   return r;
  } catch (e) { await db.exec('rollback'); throw e; }
 };
 const ic = (name, p) => as(name, a => internalCodeAction(tx, a, p));
 await tx`insert into erp_private.clients(client_id,company_name,kra_pin,owner_staff_id) values
  (${taxClient},'Fictional Compliance Ltd','P051234567A',${staff.manager.staff_id}),
  (${bookClient},'Fictional Books Only Ltd','P051234567B',${staff.manager.staff_id}),
  (${farClient},'Fictional Far Firm Ltd','P051234567C',${staff.manager.staff_id})`;
 await tx`insert into erp_private.client_firm_links(client_id,firm_id) values(${taxClient},${firm}),(${bookClient},${firm}),(${farClient},${otherFirm})`;
 await tx`insert into erp_private.projects(project_id,client_id,handling_firm_id,project_name,service_code,owner_staff_id) values
  (${id()},${taxClient},${firm},'Fictional tax compliance','TAX-COMP',${staff.manager.staff_id}),
  (${id()},${bookClient},${firm},'Fictional bookkeeping','ACC-BOOK',${staff.manager.staff_id}),
  (${id()},${farClient},${otherFirm},'Fictional far tax compliance','TAX-COMP',${staff.manager.staff_id})`;

 // The Assistant is on no project at all, yet sees every compliance client of their firm, and only those.
 const list = await ic('assistant', {action: 'internal_code_list'});
 assert.deepEqual(list.clients.map(c => c.company_name), ['Fictional Compliance Ltd']);
 assert.equal(list.clients[0].has_code, false);
 assert.equal(list.clients[0].can_edit, true);
 assert.deepEqual((await ic('assistant', {action: 'internal_code_list', search: 'p0512345'})).clients.length, 1, 'search by PIN');
 assert.deepEqual((await ic('assistant', {action: 'internal_code_list', search: 'nothing like it'})).clients, []);
 assert.deepEqual((await ic('far', {action: 'internal_code_list'})).clients.map(c => c.company_name), ['Fictional Far Firm Ltd'], 'another firm sees only its own clients');
 assert.deepEqual((await ic('intern', {action: 'internal_code_list'})).clients, [], 'Interns never see codes');
 await assert.rejects(ic('assistant', {action: 'internal_code_list', client_id: bookClient}), /compliance access/);
 await assert.rejects(ic('assistant', {action: 'internal_code_change', client_id: bookClient, code: fakeCode, confirm: fakeCode, revision: 0}), /compliance access/);
 await assert.rejects(ic('far', {action: 'internal_code_reveal', client_id: taxClient}), /compliance access/);

 await assert.rejects(ic('assistant', {action: 'internal_code_change', client_id: taxClient, code: fakeCode, confirm: 'different', revision: 0}), /do not match/);
 await assert.rejects(ic('assistant', {action: 'internal_code_reveal', client_id: taxClient}), /No internal code/);
 const saved = await ic('assistant', {action: 'internal_code_change', client_id: taxClient, code: fakeCode, confirm: fakeCode, revision: 0});
 assert.equal(saved.revision, 1);
 await assert.rejects(ic('manager', {action: 'internal_code_change', client_id: taxClient, code: 'x', confirm: 'x', revision: 0}), /Someone else changed/);
 assert.equal((await ic('manager', {action: 'internal_code_reveal', client_id: taxClient})).code, fakeCode);
 const after = (await ic('manager', {action: 'internal_code_list'})).clients.find(c => c.client_id === taxClient);
 assert.deepEqual([after.has_code, after.revision, after.updated_by], [true, 1, 'assistant'], 'who last changed it is shown');
 assert.ok(after.updated_at);
 assert.equal('code' in after, false, 'the list never carries the code');

 // One central record: the client-file vault (per-client permission, unchanged) reads the same row with the KRA PIN as username.
 const vault = await as('partner', a => tx`select username,revision from erp_private.client_credentials where client_id=${taxClient}`);
 assert.deepEqual(vault, [{username: 'P051234567A', revision: 1}]);
 await tx`insert into erp_private.project_assignments(project_id,staff_id,handling_firm_id,role_on_job)
  select project_id,${staff.partner.staff_id},handling_firm_id,'PARTNER' from erp_private.projects where client_id=${taxClient}`;
 await db.exec('set session_replication_role=replica');
 await tx`update erp_private.projects set status='Active' where client_id=${taxClient}`;
 await db.exec('set session_replication_role=origin');
 assert.equal((await as('partner', a => clientVaultAction(tx, a, {action: 'client_vault_reveal', client_id: taxClient, credential_type: 'KRA_ITAX'}))).password, fakeCode);
 const second = await ic('manager', {action: 'internal_code_change', client_id: taxClient, code: 'Next-Code', confirm: 'Next-Code', revision: 1});
 assert.equal(second.revision, 2);
 assert.equal((await as('partner', a => clientVaultAction(tx, a, {action: 'client_vault_reveal', client_id: taxClient, credential_type: 'KRA_ITAX'}))).password, 'Next-Code');

 // Who and when for every change and reveal; the code itself is nowhere in clear.
 const events = await tx`select e.action,s.full_name from erp_private.client_credential_events e join erp_private.staff_members s on s.staff_id=e.actor_id order by e.occurred_at`;
 assert.deepEqual(events.map(e => [e.action, e.full_name]), [['UPDATE', 'assistant'], ['REVEAL', 'manager'], ['REVEAL', 'partner'], ['UPDATE', 'manager'], ['REVEAL', 'partner']]);
 const dump = JSON.stringify(await tx`select * from erp_private.client_credentials`) + JSON.stringify(await tx`select * from erp_private.client_credential_events`)
  + JSON.stringify(await tx`select * from erp_private.audit_events`);
 assert.equal(dump.includes(fakeCode) || dump.includes('Next-Code'), false);

 // A Manager or Partner can switch the right off for one person: edit off keeps view; view off removes the register.
 await tx`insert into erp_private.staff_right_restrictions(staff_id,right_code,reason,created_by) values(${staff.assistant.staff_id},'itaxcode.edit','Test restriction',${staff.partner.staff_id})`;
 assert.equal((await ic('assistant', {action: 'internal_code_list'})).clients[0].can_edit, false);
 await assert.rejects(ic('assistant', {action: 'internal_code_change', client_id: taxClient, code: 'y', confirm: 'y', revision: 2}), /compliance access/);
 assert.equal((await ic('assistant', {action: 'internal_code_reveal', client_id: taxClient})).code, 'Next-Code');
 await tx`insert into erp_private.staff_right_restrictions(staff_id,right_code,reason,created_by) values(${staff.assistant.staff_id},'itaxcode.view','Test restriction',${staff.partner.staff_id})`;
 assert.deepEqual((await ic('assistant', {action: 'internal_code_list'})).clients, []);
 assert.deepEqual(await as('assistant', () => tx`select client_id from erp_private.client_credentials`), [], 'the database itself hides the row');
});
