// Tax & Returns working area, step 1 (17 Dec 2026): obligations register, period list by the client's own financial year,
// the firm compliance calendar, and the read-only client tax area screen.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
import {OBLIGATION_RULES,statutoryDue,financialYear,yearMonths,periodRow,periodList,pageReturnPeriods,obligationRegister,areaSummary,complianceCalendar,complianceCalendarPage} from '../supabase/functions/staff-workspace-v12/tax-area-rules.mjs';
import {calendarHtml,registerHtml,periodListHtml,periodDetailHtml,ledgerHtml,noticesHtml,createTaxAreaUI,shiftMonth,periodName} from '../staff-tax-area.mjs';
import {ACTION_RIGHTS} from '../staff-action-rights.mjs';
import {areaForStaffAction} from '../supabase/functions/staff-workspace-v12/staff-access-control.mjs';
const rd=f=>fs.readFileSync(new URL('../'+f,import.meta.url),'utf8');

test('return pages preserve order, group counts and every period across page boundaries',()=>{
 const groups=['VAT','PAYE','TOT'].map(code=>({code,counts:{overdue:6},periods:Array.from({length:12},(_,i)=>({key:`${code}-${i}`}))}));
 const first=pageReturnPeriods(groups,0,25),second=pageReturnPeriods(groups,1,25),empty=pageReturnPeriods(groups,2,25);
 const periods=result=>result.groups.flatMap(group=>group.periods.map(period=>period.key));
 assert.equal(first.total,36);assert.equal(second.total,36);assert.equal(empty.total,36);
 assert.equal(first.has_more,true);assert.equal(second.has_more,false);
 assert.equal(periods(first).length,25);assert.equal(periods(second).length,11);assert.deepEqual(periods(empty),[]);
 assert.deepEqual([...periods(first),...periods(second)],periods({groups}));
 assert.equal(first.groups.at(-1).counts.overdue,second.groups[0].counts.overdue);
});

test('a saved client Tax pane requests only its client, year and records',async()=>{
 const clientId='62700000-0000-4000-8000-000000000031',host={innerHTML:'',querySelector:()=>null},calls=[],routes=[];
 const doc={querySelector:()=>host,addEventListener(){}};
 const ui=createTaxAreaUI({doc,onRouteChange:route=>routes.push(route),request:async payload=>{
  calls.push(payload);
  return {client:{company_name:'Fictional client'},financial_year:{starts_on:'2027-01-01',ends_on:'2027-12-31'},years:[2027],
   notices:[],groups:[],itax_check:null,entries_page:{page:0,page_size:25,total:0,has_more:false}};
 }});
 ui.shell('',{tab:'Client tax area',itab:'Notices',clientId,year:'2027',month:'2026-12'});
 await ui.paint();
 assert.deepEqual(calls,[{action:'tax_area_read',client_id:clientId,pane:'Notices',page:0,year:2027}]);
 assert.match(host.innerHTML,/aria-selected="true"[^>]+data-id="Notices"/);
 await ui.handle('itab','Ledger');
 assert.deepEqual(calls[1],{action:'tax_area_read',client_id:clientId,pane:'Ledger',page:0,year:2027});
 assert.deepEqual(routes[0],{tab:'Client tax area',itab:'Ledger',clientId,year:'2027',month:'2026-12'});
});

test('statutory due dates follow the KRA rules, including the 2027 IT1/IT2P date',()=>{
 assert.equal(statutoryDue('VAT','2026-11-30'),'2026-12-20');assert.equal(statutoryDue('PAYE','2026-12-31'),'2027-01-09');
 assert.equal(statutoryDue('TOT','2026-11-30'),'2026-12-20');assert.equal(statutoryDue('Fringe benefit','2026-11-30'),'2026-12-09','FBT is in the P10');
 assert.equal(statutoryDue('Company','2026-06-30'),'2026-12-31');assert.equal(statutoryDue('Company','2026-12-31'),'2027-06-30');
 assert.equal(statutoryDue('Individual','2026-12-31'),'2027-04-30','IT1 for 2026 is due 30 April 2027 (Finance Act 2026)');
 assert.equal(statutoryDue('Individual','2025-12-31'),'2026-06-30');assert.equal(statutoryDue('Partnership','2026-12-31'),'2027-04-30');
 assert.equal(statutoryDue('WHT','2026-11-30'),null,'withholding is due within days of each payment, never guessed');
});

test('the financial year is the client\'s own, from the ledger first, then the recorded year end',()=>{
 assert.deepEqual(financialYear({yearEndMonth:6,yearEndDay:30,onDate:'2026-12-17'}),{starts_on:'2026-07-01',ends_on:'2027-06-30',source:'year_end'});
 assert.deepEqual(financialYear({yearEndMonth:12,onDate:'2026-12-17'}),{starts_on:'2026-01-01',ends_on:'2026-12-31',source:'year_end'});
 assert.deepEqual(financialYear({yearEndMonth:3,yearEndDay:31,endYear:2026}),{starts_on:'2025-04-01',ends_on:'2026-03-31',source:'year_end'});
 assert.equal(financialYear({yearEndMonth:2,endYear:2028}).ends_on,'2028-02-29');
 const ledgerYears=[{starts_on:'2026-04-01',ends_on:'2027-03-31'}];
 assert.deepEqual(financialYear({yearEndMonth:12,ledgerYears,onDate:'2026-12-17'}),{starts_on:'2026-04-01',ends_on:'2027-03-31',source:'ledger'});
 const months=yearMonths({starts_on:'2026-07-01',ends_on:'2027-06-30'});
 assert.equal(months.length,12);assert.equal(months[0].key,'2026-07');assert.equal(months[11].ends_on,'2027-06-30');
});

const caseRow=(o)=>({case_id:o.id,project_id:'p1',client_id:'c1',kind:'VAT',starts_on:'2026-10-01',ends_on:'2026-10-31',status:'Draft',amendment_no:0,...o});

test('a period merges the return, its filing record, due date, declarations and amendments',()=>{
 const base={code:'VAT',starts_on:'2026-10-01',ends_on:'2026-10-31',dues:[],today:'2026-12-17'};
 assert.equal(periodRow({...base,cases:[],filings:[]}).state,'overdue');
 assert.equal(periodRow({...base,starts_on:'2026-11-01',ends_on:'2026-11-30',cases:[],filings:[]}).state,'not_started','November VAT is due on 20 December');
 assert.equal(periodRow({...base,starts_on:'2026-12-01',ends_on:'2026-12-31',cases:[],filings:[]}).state,'not_open');
 const draft=periodRow({...base,cases:[caseRow({id:'a'})],filings:[]});
 assert.equal(draft.state,'draft');assert.equal(draft.overdue,true,'a late draft is still flagged overdue');assert.equal(draft.case_id,'a');
 assert.equal(periodRow({...base,cases:[caseRow({id:'a',status:'Locked'})],filings:[]}).state,'approved');
 const filed=periodRow({...base,cases:[caseRow({id:'a',status:'Filed'}),caseRow({id:'b',status:'Draft',amendment_no:1,amends_case_id:'a',amendment_reason:'Missed invoice'})],
  filings:[{case_id:'a',filed_on:'2026-11-19',itax_reference:'KRA2026',prn:'PRN1',acknowledgement_status:'ACKNOWLEDGEMENT_RECEIVED'}],declarations:[{obligation_code:'VAT',period_month:'2026-10-01'}]});
 assert.equal(filed.state,'filed_on_time');assert.equal(filed.itax_reference,'KRA2026');assert.equal(filed.prn,'PRN1');assert.equal(filed.nil_declared,true);
 assert.equal(filed.amended,true);assert.equal(filed.amendments[0].reason,'Missed invoice');assert.equal(filed.latest_case_id,'b');assert.equal(filed.overdue,false);
 const late=periodRow({...base,cases:[caseRow({id:'a',status:'Filed'})],filings:[{case_id:'a',filed_on:'2026-11-21'}]});assert.equal(late.state,'filed_late');
 const confirmed=periodRow({...base,cases:[caseRow({id:'a',status:'Filed'})],filings:[{case_id:'a',filed_on:'2026-11-21'}],dues:[{filing_class:'VAT',starts_on:'2026-10-01',ends_on:'2026-10-31',kra_due_date:'2026-11-23'}]});
 assert.equal(confirmed.state,'filed_on_time');assert.equal(confirmed.due_confirmed,true);
 const legacy=periodRow({...base,cases:[caseRow({id:'a',status:'Filed',filing_date:'2026-11-10'})],filings:[]});assert.equal(legacy.state,'filed_on_time','an older Filed return without a filing record uses its filing date');
});

test('the period list follows the client year and only the obligations held',()=>{
 const obligations=[{obligation_code:'VAT',registered:'YES',applicable:'YES',effective_from:'2020-01-01',effective_to:'2099-12-31'},
  {obligation_code:'Company',registered:'YES',applicable:'YES',effective_from:'2020-01-01',effective_to:'2099-12-31'},
  {obligation_code:'TOT',registered:'NO',applicable:'NO',effective_from:'2020-01-01',effective_to:'2099-12-31'},
  {obligation_code:'PAYE',registered:'YES',applicable:'YES',effective_from:'2026-10-01',effective_to:'2099-12-31'}];
 const fy={starts_on:'2026-07-01',ends_on:'2027-06-30'};
 const groups=periodList({obligations,cases:[caseRow({id:'a',status:'Filed'})],filings:[{case_id:'a',filed_on:'2026-11-18'}],dues:[],declarations:[],fy,today:'2026-12-17'});
 assert.deepEqual(groups.map(g=>g.code),['VAT','PAYE','Company']);
 const vat=groups[0];assert.equal(vat.periods.length,12);assert.equal(vat.periods[0].starts_on,'2027-06-01','newest first');
 assert.equal(vat.periods.find(p=>p.starts_on==='2026-10-01').state,'filed_on_time');
 assert.equal(groups[1].periods.length,9,'PAYE starts in October, so July to September are not listed');
 assert.deepEqual(groups[2].periods.map(p=>[p.starts_on,p.ends_on,p.due_on]),[['2026-07-01','2027-06-30','2027-12-31']]);
 const s=areaSummary(groups,'2026-12-17');
 assert.equal(s.overdue,5,'VAT July to September and PAYE October and November are past due');
 assert.equal(s.next_due.due_on,'2026-12-20');
});

test('the obligations register lists held obligations with their iTax rule and every obligation not held',()=>{
 const r=obligationRegister([{obligation_code:'PAYE',registered:'YES',applicable:'YES',client_status:'ACTIVE',effective_from:'2026-01-01',effective_to:'2026-12-31',is_selected:true},
  {obligation_code:'VAT',registered:'YES',applicable:'YES',client_status:'ACTIVE',effective_from:'2026-01-01',effective_to:'2026-06-30',is_selected:true}],'2026-12-17');
 assert.deepEqual(r.rows.map(x=>[x.code,x.in_force]),[['VAT',false],['PAYE',true]]);
 assert.match(r.rows[1].rule,/9th/);assert.ok(r.not_held.some(n=>n.code==='Company'));assert.ok(!r.not_held.some(n=>n.code==='VAT'));
 assert.equal(Object.keys(OBLIGATION_RULES).length,19,'every tax period kind and tracked obligation has an iTax rule');
});

test('the compliance calendar lists returns due in the month across clients',()=>{
 const ob=c=>({obligation_code:c,registered:'YES',applicable:'YES',effective_from:'2020-01-01',effective_to:'2099-12-31'});
 const clients=[{client_id:'c1',company_name:'Beta Ltd',kra_pin:'P051234567A',year_end_month:6,year_end_day:30,obligations:[ob('VAT'),ob('PAYE'),ob('Company')]},
  {client_id:'c2',company_name:'Alpha Ltd',kra_pin:null,year_end_month:12,obligations:[ob('TOT')]},{client_id:'c3',company_name:'Quiet',obligations:[]}];
 const cal=complianceCalendar({month:'2026-12',clients,cases:[caseRow({id:'a',kind:'VAT',starts_on:'2026-11-01',ends_on:'2026-11-30',status:'Submitted'})],filings:[],dues:[],declarations:[],today:'2026-12-17'});
 assert.deepEqual(cal.rows.map(r=>r.company_name),['Alpha Ltd','Beta Ltd']);
 const beta=cal.rows[1].items;
 assert.deepEqual(beta.map(i=>[i.code,i.starts_on,i.due_on,i.state]),[['VAT','2026-11-01','2026-12-20','submitted'],['PAYE','2026-11-01','2026-12-09','overdue'],['Company','2025-07-01','2026-12-31','not_started']],'the June year-end company return is due on 31 December');
 assert.equal(cal.totals.due,4);assert.equal(cal.totals.overdue,1);assert.deepEqual(cal.codes.map(c=>c.code),['VAT','PAYE','TOT','Company']);
});

test('calendar pagination preserves complete due totals, skips clients without a due period and has no overlapping pages',async()=>{
 const obligation={obligation_code:'VAT',registered:'YES',applicable:'YES'};
 const clients=Array.from({length:63},(_,i)=>({
  client_id:String(i),company_name:`Fictional Client ${String(i).padStart(2,'0')}`,
  obligations:i%7===0?[]:[obligation]
 }));
 const source={cases:[],filings:[],dues:[],declarations:[]};
 const date={month:'2026-12',today:'2026-12-17'};
 const expected=complianceCalendar({...date,...source,clients});
 async function* loadBatches(){
  for(let i=0;i<clients.length;i+=12)yield {...source,clients:clients.slice(i,i+12)};
 }
 const results=await Promise.all([0,1,2,3].map(page=>complianceCalendarPage({...date,page,loadBatches})));
 assert.deepEqual(results.map(result=>result.rows.length),[25,25,4,0]);
 assert.deepEqual(results.map(result=>result.has_more),[true,true,false,false]);
 for(const view of ['overdue','not_started','in_progress','to_file','filed']){const one=await complianceCalendarPage({...date,page:0,loadBatches,view,size:100});assert.equal(one.total_clients,one.views[view],view);assert.equal(one.rows.length,one.total_clients);assert.deepEqual(one.totals,expected.totals,'a view does not change the totals of the month');}
 assert.deepEqual(results.flatMap(result=>result.rows),expected.rows);
 for(const result of results){
  assert.equal(result.total_clients,54);assert.equal(result.views.all,54);
  assert.deepEqual(result.totals,expected.totals);
  assert.deepEqual(result.codes,expected.codes);
 }
});
test('the client tax area screens render read only and route actions to the existing screens',async()=>{
 const esc=s=>String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
 assert.equal(shiftMonth('2026-01',-1),'2025-12');assert.equal(shiftMonth('2026-12',1),'2027-01');
 assert.equal(periodName({starts_on:'2026-11-01',ends_on:'2026-11-30'}),'Nov 2026');
 const cal=complianceCalendar({month:'2026-12',clients:[{client_id:'c1',company_name:'Beta <Ltd>',kra_pin:'P051234567A',obligations:[{obligation_code:'VAT',registered:'YES',applicable:'YES'}]}],cases:[],filings:[],dues:[],declarations:[],today:'2026-12-17'});
 const ch=calendarHtml(cal,{esc});assert.match(ch,/Beta &lt;Ltd&gt;/);assert.match(ch,/data-taxarea="open-client" data-id="c1"/);assert.match(ch,/Monthly returns due this month are for Nov 2026/);
 const fy={starts_on:'2026-01-01',ends_on:'2026-12-31'};
 const groups=periodList({obligations:[{obligation_code:'VAT',registered:'YES',applicable:'YES'}],cases:[caseRow({id:'a',status:'Filed'})],filings:[{case_id:'a',filed_on:'2026-11-18',itax_reference:'KRA9'}],dues:[],declarations:[],fy,today:'2026-12-17'});
 const oct=groups[0].periods.find(p=>p.starts_on==='2026-10-01'),sep=groups[0].periods.find(p=>p.starts_on==='2026-09-01');
 assert.match(periodListHtml(groups,oct.key,{esc}),/class="tax-period on" aria-pressed="true" data-taxarea="period" data-id="VAT:2026-10-01"/);
 const button=(a,l,id)=>`<button data-suite="${a}" data-id="${id}">${l}</button>`;
 const d1=periodDetailHtml(oct,{esc,button,canPrepare:true,canAmend:true});
 assert.match(d1,/data-suite="tax-open" data-id="a"/);assert.match(d1,/data-suite="tax-amend" data-id="a"/);assert.match(d1,/KRA9/);assert.match(d1,/existing intake screens/);
 assert.doesNotMatch(periodDetailHtml(oct,{esc,button,canPrepare:true,canAmend:false}),/tax-amend/,'only a Manager or Partner sees Amend');
 const d2=periodDetailHtml(sep,{esc,button,canPrepare:true});assert.match(d2,/data-taxarea="prepare" data-id="VAT:2026-09-01"/);
 assert.doesNotMatch(periodDetailHtml(sep,{esc,button,canPrepare:false}),/prepare/,'an intern cannot start a return');
 const area={client:{company_name:'Beta',kra_pin:'P051234567A'},financial_year:{...fy,source:'year_end'},profile:null,register:obligationRegister([{obligation_code:'VAT',registered:'YES',applicable:'YES'}],'2026-12-17'),
  itax_check:{checked_on:'2026-12-11',tcc_status:'Valid',balances:[{tax_head:'VAT',main_balance:1200,penalty_interest:0,advance_payment:0}]},notices:[]};
 assert.match(registerHtml(area,{esc}),/Value Added Tax \(VAT\)/);assert.match(ledgerHtml(area,{esc}),/2026-12-11/);assert.match(noticesHtml(area,{esc}),/No KRA notices/);
 // The controller asks only the two read actions and passes the chosen period to the existing New tax period form.
 const host={innerHTML:'',querySelector:()=>null,contains:()=>true},doc={querySelector:q=>q==='#taxAreaCard'?host:null,addEventListener(){}};
 const calls=[],requests=[],prepared=[];const ui=createTaxAreaUI({esc,doc,request:async p=>{calls.push(p.action);requests.push(p);return p.action==='tax_area_read'?{...area,years:[2026],groups,summary:areaSummary(groups,'2026-12-17')}:cal;},prepare:async x=>prepared.push(x)});
 await ui.paint();await ui.handle('open-client','c1');await ui.handle('prepare',sep.key);
 assert.deepEqual(prepared,[{client_id:'c1',kind:'VAT',starts_on:'2026-09-01',ends_on:'2026-09-30',due_on:'2026-10-20'}]);
 assert.ok(calls.every(a=>['tax_area_read','tax_calendar_read','tax_return_form_read','tax_report_read','tax_alerts_read','tax_instalment_plan_read'].includes(a)));
 assert.match(host.innerHTML,/Profile &amp; obligations|Profile & obligations/);assert.match(host.innerHTML,/tax-two-pane/);assert.equal(ui.state().tab,'Client tax area');
 assert.equal(requests.find(p=>p.action==='tax_area_read').pane,'Returns');
 await ui.handle('itab','Notices');assert.equal(requests.at(-1).pane,'Notices');
});

test('wiring: read-only actions, rights, access area, page and cache keys; intake untouched',()=>{
 const idx=rd('supabase/functions/staff-workspace-v12/index.ts'),act=rd('supabase/functions/staff-workspace-v12/tax-area-actions.ts');
 assert.match(idx,/import \{taxAreaAction\} from '\.\/tax-area-actions\.ts'/);assert.match(idx,/const taxArea=await taxAreaAction\(tx,a,p\)/);
 assert.doesNotMatch(act,/\b(insert|update|delete)\s+(into|erp_private|from)/i,'the working area never writes');
 assert.match(act,/erp_private\.client_allowed/);assert.match(act,/erp_private\.project_allowed/);
 const row=ACTION_RIGHTS.find(r=>r.code==='taxarea.view');assert.ok(row);assert.deepEqual(row.routes,['tax_area_read','tax_calendar_read','tax_return_form_read','tax_report_read','tax_alerts_read','tax_instalment_plan_read']);assert.equal(row.area,'projects');
 assert.ok(!row.roles.includes('ADMIN'));assert.ok(row.roles.includes('INTERN')||row.roles.includes('ASSISTANT'));
 assert.equal(areaForStaffAction('tax_area_read'),'projects');assert.equal(areaForStaffAction('tax_calendar_read'),'projects');
 assert.equal(rd('staff-action-rights.mjs'),rd('supabase/functions/staff-workspace-v12/staff-action-rights.mjs'));
 const su=rd('staff-suite.mjs');assert.match(su,/staff-tax-area\.mjs\?v=20261217-taxarea-v\d+/);assert.match(su,/taxArea\?\.shell\(areaClient,ctx\.readTaxLocation\?\.\(\)\)/);assert.match(su,/void taxArea\.paint\(\)/);
 assert.match(rd('staff-pilot.mjs'),/staff-suite\.mjs\?v=20261119-fixes-v1[^']*&taxarea=20261217-v\d+'/);assert.match(rd('staff-pilot.html'),/taxarea=\d+/);assert.match(rd('staff-pilot-auth.js'),/taxarea=\d+/);
 for(const f of ['tax-area-actions.ts','tax-area-rules.mjs'])assert.doesNotMatch(rd('supabase/functions/staff-workspace-v12/'+f),/tax_import_core|kra_csv|crosswalk/,'no intake logic is touched or compared');
 assert.doesNotMatch(rd('staff-tax-area.mjs'),/pre-?filled|Difference/i,'no KRA pre-filled comparison anywhere');
});
