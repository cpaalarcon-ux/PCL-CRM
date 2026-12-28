// Settings layout and the "Who can do what" page (build 2836). Pure: no database, no browser.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';
const root=path.resolve(import.meta.dirname,'..'),rd=f=>fs.readFileSync(path.join(root,f),'utf8');
const L=await import('../staff-settings-layout.mjs');
const button=(a,l,id='',x='')=>`<button type="button" data-su="${a}" data-id="${id}" ${x}>${l}</button>`;

const rows=(ids=Object.keys(L.CARD_TAB))=>L.settingRows(ids.map(id=>({id,tab:L.tabForCard(id),html:`<section class="card settings-card" id="${id}"><h2>${id} title</h2></section>`,words:id==='exportProfilesCard'?'p10':''})));
const view=o=>L.layoutView({rows:rows(),button,...o});

test('six groups, and every setting sits in exactly one of them',()=>{
 assert.deepEqual(L.SETTINGS_TABS.map(t=>t.label),['Firm','Policies','Accounting & tax','Services & file layouts','Billing & rates','Connections']);
 const suite=rd('staff-suite.mjs'),block=suite.slice(suite.indexOf('const pieces=['),suite.indexOf('].map(([id,html,words])')),ids=[...block.matchAll(/^   \['(\w+)'/gm)].map(x=>x[1]);
 assert.deepEqual([...ids].sort(),Object.keys(L.CARD_TAB).sort(),'each placed setting is drawn once');
 const tabs=new Set(L.SETTINGS_TABS.map(t=>t.code));for(const id of ids)assert.ok(tabs.has(L.tabForCard(id)),id);
 for(const id of Object.keys(L.PAGE_TITLES))assert.ok(id in L.CARD_TAB,id);
 assert.equal(L.tabForCard('aFutureCard'),'firm','a setting nobody placed still shows');
 assert.match(suite,/staff-settings-layout\.mjs\?v=20261228-groups/);assert.match(rd('staff-pilot.mjs'),/staff-suite\.mjs\?v=20261119-fixes-v1/);
});
test('one group is shown at a time, as a list on the left; old addresses still open the right group',()=>{
 const html=view({active:'accounting'});
 assert.equal((html.match(/class="settings-panel"/g)||[]).length,6);assert.equal((html.match(/role="tabpanel"[^>]* hidden>/g)||[]).length,5);
 assert.match(html,/data-id="accounting" aria-selected="true"/);assert.equal((html.match(/id="chartCard"/g)||[]).length,1);
 for(const [old,now] of [['overview','firm'],['access','policies'],['templates','services'],['payroll','services'],['integrations','connections'],['records','firm'],['nonsense','firm']])assert.equal(L.resolveTab(old),now);
 assert.match(L.layoutView({active:'connections',rows:[],button}),/Only a Partner can open the settings in this group/);
});
test('a setting opens as a page in its group, with a way back',()=>{
 const html=view({active:'accounting',page:{html:'<p>RULES</p>'}});
 assert.match(html,/data-suite="settings-tab" data-id="accounting">Back to Accounting &amp; tax<\/button><p>RULES<\/p>/);assert.doesNotMatch(html,/id="chartCard"/);
});
test('Find a setting: searches every group and what is kept with the work, and escapes the text',()=>{
 const all=L.elsewhereRows('PARTNER');assert.equal(L.elsewhereRows('SUPERVISOR').length,0);
 assert.deepEqual(L.findSettings(rows(),'P10').map(r=>r.id),['exportProfilesCard']);assert.equal(L.findSettings(rows(),'  ').length,0);
 const html=view({active:'firm',query:'payroll',elsewhere:all});assert.match(html,/id="settingsPanel-firm"[^>]* hidden>/);assert.match(html,/Payroll access log/);assert.match(html,/Compliance &amp; Risk/);
 const found=L.foundView(rows(),all,'chart',button);assert.match(found,/data-setting="chartCard"/);assert.doesNotMatch(found,/ id="chartCard"/,'no id is repeated');
 assert.match(L.foundView(rows(),all,'"><script>',button),/No setting matches “&quot;&gt;&lt;script&gt;”/);
 for(const x of L.ELSEWHERE){assert.ok(x.go.view||x.go.open,x.title);assert.ok(x.where,x.title);}
});
test('Who can do what: ranked, a Partner never below a Manager, the viewer is marked',()=>{
 assert.deepEqual(L.ROLE_COLUMNS.map(c=>c[0]),['PARTNER','MANAGER','SUPERVISOR','ASSISTANT','INTERN']);
 const rank=v=>v==='—'?0:v==='Yes'?3:2;
 for(const g of L.RIGHTS_ROWS)for(const r of g.rows){
  assert.equal(r.who.length,5,r.what);
  assert.ok(rank(r.who[0])>=rank(r.who[1]),'Partner is not below Manager: '+r.what);
  for(let i=1;i<4;i++)assert.ok(rank(r.who[i-1])>=rank(r.who[i])||r.what.startsWith('Issue a client letter'),'ranked down the table: '+r.what);
 }
 const taxRow=L.RIGHTS_ROWS.flatMap(g=>g.rows).find(r=>/VAT, withholding tax and excise/.test(r.what));
 assert.match(taxRow.who[0],/^Yes/);assert.match(taxRow.who[1],/named as a Tax Lead/);assert.equal(taxRow.who[2],'—');
 const html=L.rightsView({me:'PARTNER'});
 assert.match(html,/id="rightsTable"/);assert.match(html,/Engagement Partner<small> \(you\)<\/small>/);assert.match(html,/never approves it/);
 assert.doesNotMatch(L.rightsView({me:'ADMIN'}),/\(you\)/);
});
test('the rights page says what the server enforces',()=>{
 const fx='supabase/functions/staff-workspace-v12/';
 const all=fs.readdirSync(path.join(root,fx)).filter(f=>/\.(ts|mjs)$/.test(f)).map(f=>rd(fx+f)).join('\n');
 for(const msg of ['Only an Engagement Partner can manage additional rights','Only a Partner can sign off or withdraw a policy','Only a Partner can set the go-live date','Only the Engagement Partner can approve the audit file','The measurement register is kept by Supervisors, Managers and Partners','Only a Partner, or a Manager named as a Tax Lead for this tax, can confirm and approve tax rules'])assert.ok(all.includes(msg),msg);
 const letters=rd('supabase/migrations/20270307100000_official_letters.sql');for(const rule of ["WHEN 'MANAGER' THEN p_class='Routine' OR","WHEN 'SUPERVISOR' THEN p_class='Routine' AND",'Another authorised person issues a letter you prepared.'])assert.ok(letters.includes(rule),rule);
 assert.match(rd('supabase/migrations/20261116250000_partner_rank_tax_rules.sql'),/category_code='PARTNER'/);
 assert.match(rd(fx+'release.json'),/2026-11-19\.2906/);assert.match(rd('staff-pilot.html'),/data-build="2026-11-19\.2906"/);
});
test('the rights list is on Staff & Access, and what left Settings is reachable where the work is',()=>{
 assert.match(rd('staff-pilot.mjs'),/\['PARTNER','MANAGER'\]\.includes\(role\)\?suite\.rightsCard\(\)/);
 const suite=rd('staff-suite.mjs');for(const id of ['overviewFeedsCard','starterConfirmCard','dueBacklogCard','toolsCard','referenceCard'])assert.doesNotMatch(suite,new RegExp(`\\['${id}'`),id);
 assert.match(rd('staff-billing-office.mjs'),/settingsPage=\(\)=>html\('Billing settings'/);assert.doesNotMatch(suite.match(/const financeSections=.*$/m)[0],/Billing settings/);
});
