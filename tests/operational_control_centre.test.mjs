import test from 'node:test';
import assert from 'node:assert/strict';
import {controlAllowed,controlMonths,controlSources,controlPanel,loadControlSources} from '../staff-operational-control.mjs';
const me={category_code:'MANAGER',allowed_areas:['projects','billing_wip','communications','documents','clients','settings'],restricted_rights:[]};
test('Operational Control Centre is leader-only, source-specific, scoped and lazy',()=>{
 assert.equal(controlAllowed(me),true);assert.equal(controlAllowed({...me,category_code:'INTERN'}),false);
 const months=controlMonths(new Date('2026-12-22T10:00:00Z'));assert.deepEqual(months,{calendar:'2026-12',work:'2026-11'});
 const sources=controlSources(me,'fictional-firm',months);
 assert.equal(sources.find(x=>x.id==='work').request.month,'2026-11');
 assert.equal(sources.find(x=>x.id==='finance').request.firm_id,'fictional-firm');
 assert.equal(sources.find(x=>x.id==='messages').request.firm_id,undefined);
 assert.ok(!controlSources({...me,restricted_rights:['invoice.view']},null,months).some(x=>x.id==='finance'));
 assert.ok(!controlSources({...me,restricted_rights:['clientsetup.view']},null,months).some(x=>x.id==='profiles'));
 assert.ok(!controlSources({...me,allowed_areas:['settings']},null,months).some(x=>x.id==='rates'));
 assert.ok(!controlSources({...me,restricted_rights:['taxsetting.view']},null,months).some(x=>x.id==='rates'));
 assert.match(controlPanel(sources,{},months,false),/Open control centre/);
 assert.doesNotMatch(controlPanel(sources,{},months,false),/Loading/);
});
test('a failed source stays unavailable while another source succeeds',async()=>{
 const months={calendar:'2026-12',work:'2026-11'},sources=controlSources(me,null,months).filter(x=>['finance','messages'].includes(x.id)),state={};
 await loadControlSources(sources,async p=>{if(p.action==='social_badge')throw Error();return {invoice_page:{summary:{overdueCount:2,overdue:1,outstanding:3}}};},(id,value)=>{state[id]=value;});
 assert.equal(state.messages.status,'failed');assert.equal(state.finance.status,'ready');
 assert.match(controlPanel(sources,state,months,true),/Unavailable or access not granted/);
 assert.match(controlPanel(sources,state,months,true),/Overdue invoices/);
});
