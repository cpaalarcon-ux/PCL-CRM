import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';
import {createCreditUI,TAX_CREDIT_ACTIONS} from '../staff-credits.mjs';
import {yearEndMonthField} from '../staff-proposals.mjs';
const root=path.resolve(import.meta.dirname,'..'),rd=f=>fs.readFileSync(path.join(root,f),'utf8');
test('client credit note buttons pass through the tax credit handler; tax credit buttons stay with it',async()=>{
 const ui=createCreditUI({esc:String,field:()=>'',select:()=>'',form:x=>x,modal:()=>{},request:async()=>({}),notice:()=>{},data:()=>({documents:[]}),button:()=>'',area:()=>'',check:()=>''});
 const suite=rd('staff-suite.mjs'),client=['credit-new','credit-edit','credit-submit','credit-issue','credit-return','credit-void'];
 for(const action of client){assert.equal(await ui.handle(action,'x'),false,action);assert.ok(suite.includes(`'${action}'`),action+' is handled in the suite');}
 for(const action of TAX_CREDIT_ACTIONS.filter(x=>x!=='credit-add'))assert.equal(await ui.handle(action,'x'),true,action);
 const drawn=[...rd('staff-credits.mjs').matchAll(/(?:out\.push\(\[|button\()'(credit-[a-z]+)'/g)].map(m=>m[1]);
 assert.ok(drawn.length>=7);for(const action of drawn)assert.ok(TAX_CREDIT_ACTIONS.includes(action),action);
});
test('a Manager or Partner adding a client is asked for the year-end month, and editing a client is not',()=>{
 const pilot=rd('staff-pilot.mjs');
 assert.match(yearEndMonthField(),/name="year_end_month" required/);assert.doesNotMatch(yearEndMonthField(),/selected/);
 assert.match(pilot,/\(c\.client_id\?'':yearEndMonthField\(\)\)/);
});
test('activation loads the documents, and filing set-up loads the client contacts, before their lists are drawn',()=>{
 assert.match(rd('staff-suite.mjs'),/action==='engagement'\)\{await ctx\.ensureWorkspaceSection\?\.\('document_register',\{persistForView:true\}\);await engagement\(id\)/);
 assert.match(rd('staff-procedures.mjs'),/op==='setup'\)\{b\.disabled=true;await ctx\.ensureWorkspaceSection\?\.\('contact_register',\{persistForView:true\}\);if\(current\?\.record\.task_id!==id\)return;\}action\(op,id\)/);
 assert.match(rd('staff-pilot.mjs'),/createProcedureUI\(\{ensureWorkspaceSection,/);
});
