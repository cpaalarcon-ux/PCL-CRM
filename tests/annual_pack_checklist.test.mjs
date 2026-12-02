import test from 'node:test';import assert from 'node:assert/strict';
import {buildChecklist,CHECKLIST_CODES} from '../supabase/functions/staff-workspace-v12/annual-pack-checklist.mjs';
const reporting={framework:'IFRS for SMEs Accounting Standard',edition:'Third Edition (2025)'};
const sec=(...k)=>k.map(key=>({key,text:'Fictional text.'}));
const ap=(...c)=>Object.fromEntries(c.map(x=>[x,{status:'Approved'}]));
const by=(c,code)=>c.items.find(i=>i.code===code);
test('the checklist applies items by note family and legal form, and gives each a Section reference',()=>{
 const c=buildChecklist({reporting,form:'Company',noteRefs:['PPE','TAX'],sections:[],declarations:{}});
 assert.equal(by(c,'POL_PPE').status,'Not met');assert.equal(by(c,'POL_LEASES').status,'Not applicable');assert.equal(by(c,'TAX_NOTE').status,'Not met');assert.equal(by(c,'SHARE_CAPITAL').status,'Not met');
 const sp=buildChecklist({reporting,form:'Sole proprietor',noteRefs:['PPE','TAX'],sections:[],declarations:{}});
 for(const k of ['SHARE_CAPITAL','DIVIDENDS','TAX_NOTE','POL_TAX','POL_DEFTAX'])assert.equal(by(sp,k).status,'Not applicable',k);
 for(const i of c.items)assert.match(i.reference,/^Section \d+/,i.code);
 assert.equal(c.items.length,CHECKLIST_CODES.length);assert.equal(c.applicable,c.items.filter(i=>i.status!=='Not applicable').length);
});
test('an item is met by approved wording or an approved disclosure, and says which',()=>{
 const c=buildChecklist({reporting,form:'Company',noteRefs:['PPE','TAX','PROV'],sections:sec('POLICY_PPE','BASIS_OF_PREPARATION'),declarations:ap('TAX_NOTE','COMMITMENTS')});
 assert.deepEqual([by(c,'POL_PPE').status,by(c,'POL_PPE').where],['Met','Standard wording']);assert.deepEqual([by(c,'TAX_NOTE').status,by(c,'TAX_NOTE').where],['Met','Declared disclosure']);
 assert.equal(by(c,'COMMITMENTS').status,'Met');assert.equal(by(c,'PROVISIONS').status,'Not met');assert.equal(by(c,'CONTINGENCIES').status,'Not met');
 assert.equal(c.met+c.unmet,c.applicable);
 assert.equal(buildChecklist({reporting,form:'Company',noteRefs:[],sections:[{key:'SCOPE_STATEMENT',text:null}],declarations:{}}).items.find(i=>i.code==='SCOPE').status,'Not met','wording that is not ready is not met');
 assert.equal(by(buildChecklist({reporting,form:'Company',noteRefs:[],sections:[],declarations:{TAX_NOTE:{status:'Draft'}}}),'GENERAL_INFO').status,'Not met');
});
test('a note approved against figures that have moved is not counted as met',()=>{
 const c=buildChecklist({reporting,form:'Company',noteRefs:['TAX'],sections:[],declarations:ap('TAX_NOTE'),stale:['TAX_NOTE']});assert.equal(by(c,'TAX_NOTE').status,'Not met');
});
test('there is no checklist for another framework, and it is a guide that gives no paragraph numbers',()=>{
 assert.equal(buildChecklist({reporting:{framework:'IFRS Accounting Standards'},form:'Company'}),null);assert.equal(buildChecklist({reporting:null,form:'Company'}),null);
 const c=buildChecklist({reporting,form:'Company',noteRefs:['TAX']});assert.match(c.note,/never holds the pack back/);assert.ok(!c.items.some(i=>/paragraph|para\.? \d|\d+\.\d+/.test(i.reference+i.text)));
});
