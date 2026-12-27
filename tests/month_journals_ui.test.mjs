import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
const {createMonthJournalsUI}=await import('../staff-month-journals.mjs');const {areaForStaffAction}=await import('../supabase/functions/staff-workspace-v12/staff-access-control.mjs');
const {canUseAction}=await import('../staff-action-rights.mjs');
const rd=f=>fs.readFileSync(new URL('../'+f,import.meta.url),'utf8'),ACTIONS=['month_journals_read','month_journals_draft','month_journals_submit','month_vat_read','month_vat_confirm'];
const ui=()=>{const u=createMonthJournalsUI({esc:s=>String(s??'').replace(/</g,'&lt;')})._test;u.set({});return u;};
const J=x=>({journal_id:'j1',kind:'Bank',reference:'BANK-1',status:'Submitted',stage:'Ready to approve',total:10,tie:{ok:true,source:10,what:'x'},can:[],can_submit:false,...x}),R=x=>({open:true,groups:[],journals:[],changes:[],change_rule:{min:10000,percent:25},min_note:10,caps:{},...x});
test('the actions are in the accounting area, listed in both rights copies and called by the server',()=>{
 for(const a of ACTIONS){assert.equal(areaForStaffAction(a),'projects',a);assert.match(rd('staff-action-rights.mjs'),new RegExp("'"+a+"'"));}
 for(const f of ['staff-action-rights.mjs','staff-rights-catalog.mjs'])assert.equal(rd(f),rd('supabase/functions/staff-workspace-v12/'+f));
 assert.equal(canUseAction(['journal.create'],{action:'month_journals_draft'}),false,'a person whose journal right is off cannot draft here either');
 const index=rd('supabase/functions/staff-workspace-v12/index.ts');assert.match(index,/monthJournalsAction\(tx,a,p/);assert.match(index,/monthVatAction\(tx,a,p/);assert.match(rd('staff-pilot.mjs'),/staff-month-journals\.mjs\?v=/);
});
test('buttons appear only for what the person may do',()=>{
 const u=ui(),html=x=>u.journalsPane(R(x));
 assert.doesNotMatch(html({journals:[J()]}),/data-mj-(submit|decide|draft)/);assert.match(html({journals:[J({can_submit:true})]}),/data-mj-submit/);
 const a=html({journals:[J({can:['return','approve']})]});assert.match(a,/Approve and post/);assert.doesNotMatch(a,/as checked/);const c=html({journals:[J({can:['check']})]});assert.match(c,/as checked/);assert.doesNotMatch(c,/Approve and post/);
});
test('a difference, a missing record and an outdated draft are shown in words',()=>{
 const u=ui(),h=u.journalsPane(R({groups:[{key:'purchases',label:'Purchases',state:'Blocked',n:0,waiting:2,problems:[],notes:[],left:[{n:2,reason:'Map <every> line'}]}],journals:[J({stale:true,tie:{ok:false,source:10,journal:9,what:'x'},can:['approve']})]}));
 assert.match(h,/2 not ready: Map &lt;every> line/);assert.match(h,/Differs: records 10\.00, journal 9\.00/);assert.match(h,/records changed after/);assert.match(h,/Still open this month: Purchases/);
});
test('the reviewer sees what each VAT batch claims, and someone who imported the lines cannot tick them',()=>{
 const u=ui(),v={lines:3,matched:2,can_confirm:true,mixed:false,warning:'',export:{file_name:'e.csv',from:'2026-11-01',to:'2026-11-30'},held:[{reason:'Credit note.',n:1,vat:-16,examples:[]}],batches:[{key:'k',account_code:'61000',account_name:'Office',rate:'16%',n:2,net:100,vat:16,decision:'Eligible',income:'Allowable',suppliers:1,largest:[{party:'S',net:100}],mine:false}]};
 assert.match(u.vatPane(v),/data-mj-batch="k"/);assert.doesNotMatch(u.vatPane(v),/exempt sales/);assert.match(u.vatPane({...v,mixed:true}),/name="used" required/);const own=u.vatPane({...v,batches:[{...v.batches[0],mine:true}]});assert.doesNotMatch(own,/data-mj-batch|data-mj-confirm/);assert.match(own,/another person confirms/);
 assert.doesNotMatch(u.vatPane({...v,can_confirm:false}),/data-mj-confirm/);assert.match(u.vatPane({...v,lines:0}),/All purchases of this month are confirmed/);
});
