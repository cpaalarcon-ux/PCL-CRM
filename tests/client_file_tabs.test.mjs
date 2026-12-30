// Build 2848: client set-up and returns live in the client file. The Set-up tab and the Tax & returns tab host the screens that used to sit
// behind the card menu item "Entity and activities". Layout and names only: no approval, posting or tax rule changes.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
import {clientProfile,PROFILE_TABS,PROFILE_GROUPS,groupOf} from '../staff-client-profile.mjs';
const rd=f=>fs.readFileSync(new URL('../'+f,import.meta.url),'utf8');
const esc=s=>String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const data={me:{category_code:'MANAGER'},clients:[{client_id:'c1',company_name:'Fictional Alpha Ltd',kra_pin:'A123456789Z',details_visible:true}],projects:[],tasks:[],documents:[],firms:[],suite:{contacts:[],compliance:[],tax_profiles:[]}};
const ctx=(over={})=>({data,clientId:'c1',esc,shortDate:x=>String(x).slice(0,10),badge:s=>esc(s),staffName:id=>id,structureLabel:()=>'',leader:true,...over});

test('navigation step 5: the tabs hold the old sections, and old links still land in the right section',()=>{
 assert.deepEqual(PROFILE_GROUPS.map(g=>g[1]),['Overview','Client details','Know your client','Set-up','Work','Activity']);
 assert.deepEqual(PROFILE_GROUPS.map(g=>g[2]),[['overview'],['details'],['contacts','documents','aml','understanding'],['setup','tax','credentials'],['projects'],['activity']]);
 assert.equal(groupOf('glance'),'overview','At a glance is part of Overview');assert.equal(groupOf('aml'),'kyc');assert.equal(groupOf('tax'),'setup');assert.equal(groupOf('projects'),'work');
 const h=clientProfile(ctx({tab:'aml'}));assert.match(h,/aria-selected="true"[^>]*data-cprofile-group="kyc"/);assert.match(h,/class="subtabs actions"[^]*data-cprofile-tab="contacts"[^]*data-cprofile-tab="aml" class="on" aria-current="true"/);
 assert.match(clientProfile(ctx({tab:'glance'})),/aria-selected="true"[^>]*data-cprofile-group="overview"/);
});

test('a Manager or Partner gets the Set-up tab, with a host the page fills from the existing client read',()=>{
 const h=clientProfile(ctx({tab:'setup'}));
 assert.match(h,/data-cprofile-tab="setup"/);assert.match(h,/aria-selected="true"[^>]*data-cprofile-tab="setup"/);
 assert.match(h,/<div id="clientTabHost" class="section-space" data-tab="setup" data-id="c1">/);
 assert.doesNotMatch(h,/Everything that sets this client up for work/,'the long intro is replaced by the checklist');
});

test('anyone else does not see the Set-up tab, and cannot land on it',()=>{
 const h=clientProfile(ctx({leader:false,tab:'setup',data:{...data,me:{category_code:'ASSISTANT'}}}));
 assert.doesNotMatch(h,/data-cprofile-tab="setup"/);assert.doesNotMatch(h,/data-tab="setup"/);assert.match(h,/aria-selected="true"[^>]*data-cprofile-tab="overview"/);
 const t=clientProfile(ctx({leader:false,tab:'tax',data:{...data,me:{category_code:'ASSISTANT'}}}));
 assert.doesNotMatch(t,/data-v3="returns"|data-v3="exceptions"|routing-map-open|data-tab="tax"/,'no set-up controls and no host for staff who cannot use them');
});

test('Tax & returns: tax profile, payroll returns, tax rule exceptions and the routing map, then the verified obligations',()=>{
 const h=clientProfile(ctx({tab:'tax'}));
 for(const [attr,label] of [['data-suite="tax-profile"','Open tax profile'],['data-v3="returns"','Payroll returns'],['data-v3="exceptions"','Tax rule exceptions'],['data-suite="routing-map-open"','Routing map']])assert.match(h,new RegExp(attr.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+' data-id="c1"[^>]*>'+label+'<'),label);
 assert.match(h,/data-tab="tax" data-id="c1"/);
});

test('the old long window is split in two and every entry point lands in the file',()=>{
 const imp=rd('staff-improvements.mjs');
 const i=imp.indexOf('function clientParts('),j=imp.indexOf('async function paintClientTab');const body=imp.slice(i,j);
 const set=body.slice(body.indexOf('setup:`'),body.indexOf(',tax:`')),tax=body.slice(body.indexOf(',tax:`'));
 assert.match(tax,/Active tax obligations/);assert.doesNotMatch(set,/Active tax obligations/);
 for(const t of ['Activities','Current dependency map','Setup changes waiting for review','Verified reporting periods','Stock settings history'])assert.match(set,new RegExp('<h3>'+t+'</h3>'),t);
 const chk=rd('staff-setup-checklist.mjs');for(const b of ["'activity'","'chart'","'vat-cats'","'period'","'identity'","'setup-review'"])assert.match(chk,new RegExp('\\['+b),b);
 assert.doesNotMatch(set,/Payroll returns|Tax rule exceptions|routing-map-open/,'these moved to Tax & returns');
 assert.match(imp,/async function client\(id,options=\{\}\)\{if\(options\.stockSetup\)\{await loadClient\(id\);policy\(options\);return;\}openFile\(id,'setup'\);\}/);
 assert.match(imp,/b\.dataset\.clientOpen=id;b\.dataset\.clientTab=tab/);assert.match(imp,/return \{client,project,bank,chart,paintClientTab(?:,resumeActivityDraft)?(?:,mountAllocations:[^}]*)?\}/);
 assert.match(imp,/\['identity','vat-cats','activity','period','partners','stock-policy','stock-policy-step'\]\.includes\(a\)&&clientData\?\.client\?\.client_id!==id\)await loadClient\(id\)/,'a button in the tab always works on this client');
 assert.match(imp,/now\.dataset\.tab!==tab\|\|now\.dataset\.id!==id\)return/,'a slow answer for a tab the person has left is dropped');
});

test('the page paints the host after every render of the tab, for Managers and Partners only, and shows a failure in place',()=>{
 const p=rd('staff-pilot.mjs');
 assert.match(p,/if\(view==='clientfile'&&\(\(isLeader\(\)&&clientTab==='setup'\)\|\|\['overview','glance','details','tax','aml','understanding'\]\.includes\(clientTab\)\)\)void improvements\.paintClientTab\(\['overview','glance'\]\.includes\(clientTab\)\?'glance':clientTab,selectedClient\)\.catch\(/);
 assert.match(p,/staff-improvements\.mjs\?v=20261119-drafts2-v1/);
});

test('names: the card menu says Set-up and opens the tab; the old seven-name window title is gone',()=>{
 const c=rd('staff-client-cards.mjs');assert.match(c,/data-client-open="\$\{id\}" data-client-tab="setup"`,'Set-up'\]/);assert.doesNotMatch(c,/Entity and activities/);
 assert.doesNotMatch(rd('staff-improvements.mjs'),/Client setup · activities, obligations & reporting/);
 assert.match(rd('staff-client-profile.mjs'),/primary:\{label:'Continue set-up'/);
});

test('presentation only: no new server action and nothing posts or approves',()=>{
 for(const f of ['staff-client-profile.mjs'])assert.doesNotMatch(rd(f),/request\(|fetch\(/);
 assert.match(rd('staff-improvements.mjs'),/action:'v3_client_read'/);
});


test('client setup lists private Permanent File documents and sighting notes, while audit files stay in the project',()=>{
 const fixture={...data,documents:[
  {client_id:'c1',document_id:'digital',category:'Permanent File',doc_ref:'DOC-2026-00021',file_name:'Client PIN.pdf'},
  {client_id:'c1',project_id:'a1',document_id:'audit',category:'Working Papers',file_name:'Audit bank confirmation.pdf'},
 ],suite:{...data.suite,kyc_evidence:[
  {client_id:'c1',document_type:'KRA PIN',evidence_form:'upload',document_id:'digital'},
  {client_id:'c1',document_type:'CR12',evidence_form:'physical',physical_location:'Original seen and returned to client on 2026-11-26.'},
 ]}};
 const h=clientProfile(ctx({tab:'documents',data:fixture}));
 assert.match(h,/Client setup documents/);
 assert.match(h,/DOC-2026-00021/);
 assert.match(h,/Original seen and returned to client/);
 assert.doesNotMatch(h,/Audit bank confirmation/);
});
