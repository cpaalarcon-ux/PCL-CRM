// Client file step 5c: the 12-month returns strip (Card 2 "Obligations and returns").
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
import {stripMonths,suggestedDue,monthCell,annualDue,returnsStrip} from '../supabase/functions/staff-workspace-v12/returns-strip-rules.mjs';
import {createReturnsStripUI} from '../staff-returns-strip.mjs';
const esc=s=>String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));

test('returns strip rules: months, due dates, cell states',()=>{
 const m=stripMonths('2026-12-11');
 assert.equal(m.length,12);assert.equal(m[0].key,'2025-12');assert.equal(m[11].key,'2026-11');assert.equal(m[1].ends_on,'2026-01-31');assert.equal(stripMonths('2026-03-01')[11].ends_on,'2026-02-28');
 assert.equal(suggestedDue('PAYE','2026-11-30'),'2026-12-09');assert.equal(suggestedDue('VAT','2026-12-31'),'2027-01-20');
 const nov={key:'2026-11',starts_on:'2026-11-01',ends_on:'2026-11-30'},oct={key:'2026-10',starts_on:'2026-10-01',ends_on:'2026-10-31'};
 assert.equal(monthCell('VAT',nov,[],[],'2026-12-11').state,'not_due','VAT for November is due on 20 December');
 assert.equal(monthCell('PAYE',nov,[],[],'2026-12-11').state,'not_filed','PAYE for November was due on 9 December');
 assert.equal(monthCell('VAT',oct,[{kind:'VAT',starts_on:'2026-10-01',ends_on:'2026-10-31',filed_on:'2026-11-18',itax_reference:'KRA1'}],[],'2026-12-11').state,'on_time');
 assert.equal(monthCell('VAT',oct,[{kind:'VAT',starts_on:'2026-10-01',ends_on:'2026-10-31',filed_on:'2026-11-21'}],[],'2026-12-11').state,'late');
 const confirmed=[{filing_class:'VAT',starts_on:'2026-10-01',ends_on:'2026-10-31',kra_due_date:'2026-11-23'}];
 const c=monthCell('VAT',oct,[{kind:'VAT',starts_on:'2026-10-01',ends_on:'2026-10-31',filed_on:'2026-11-21'}],confirmed,'2026-12-11');
 assert.equal(c.state,'on_time','a confirmed KRA due date (for example after a public holiday) replaces the suggestion');assert.equal(c.due_confirmed,true);
 const am=monthCell('VAT',oct,[{kind:'VAT',starts_on:'2026-10-01',ends_on:'2026-10-31',filed_on:'2026-11-18'},{kind:'VAT',starts_on:'2026-10-01',ends_on:'2026-10-31',filed_on:'2026-12-02',amendment:true}],[],'2026-12-11');
 assert.equal(am.state,'on_time');assert.equal(am.amended,true);assert.equal(am.amended_on,'2026-12-02');
 assert.equal(annualDue(12,'2026-12-11'),'2027-06-30');assert.equal(annualDue(6,'2026-12-11'),'2026-12-31');assert.equal(annualDue(3,'2026-12-11'),'2027-09-30');
});

test('returns strip: registered returns only, the not-registered line, amendments and assessments',()=>{
 const x=returnsStrip({today:'2026-12-11',yearEndMonth:12,
  obligations:[{obligation_code:'VAT',registered:'YES',applicable:'YES'},{obligation_code:'PAYE',registered:'UNKNOWN',applicable:'YES'},{obligation_code:'Company',registered:'YES',applicable:'TO_CONFIRM'},{obligation_code:'TOT',registered:'NO',applicable:'NO'},{obligation_code:'Housing levy',registered:'YES',applicable:'YES'}],
  filings:[{kind:'VAT',starts_on:'2026-10-01',ends_on:'2026-10-31',filed_on:'2026-11-18',itax_reference:'KRA1'},{kind:'Company',starts_on:'2025-01-01',ends_on:'2025-12-31',filed_on:'2026-06-20',itax_reference:'KRA-IT'},
   {kind:'VAT',starts_on:'2026-09-01',ends_on:'2026-09-30',filed_on:'2026-12-01',itax_reference:'KRA-AM',amendment:true}],
  dues:[],notices:[{notice_type:'Assessment',tax_head:'VAT',period_start:'2026-01-01',period_end:'2026-03-31',notice_date:'2026-11-01',deadline_date:'2026-12-01',status:'Open',notice_reference:'AS1'},{notice_type:'Audit notice',tax_head:'VAT',period_start:'2026-01-01',period_end:'2026-03-31',notice_date:'2026-11-01',deadline_date:'2026-12-01',status:'Open',notice_reference:'AU1'}]});
 assert.deepEqual(x.monthly.map(r=>r.code),['VAT','PAYE'],'Housing levy is filed with PAYE and is not its own row; TOT is not held');
 assert.deepEqual(x.annual.map(r=>[r.code,r.last_period_end,r.next_due]),[['Company','2025-12-31','2027-06-30']]);
 assert.deepEqual(x.not_held,['Income Tax Partnership','Income Tax Resident Individual','Turnover Tax','Rent Income (MRI)']);
 assert.equal(x.amendments.length,1);assert.equal(x.assessments.length,1,'only assessments and demands are listed');assert.equal(x.open_assessments,1);
 const vat=x.monthly[0];assert.equal(vat.cells.find(c=>c.month==='2026-10').state,'on_time');assert.equal(vat.cells.find(c=>c.month==='2026-09').amended,true);
 assert.equal(vat.next_due,'2026-12-20');assert.equal(x.monthly[1].next_due,'2027-01-09','PAYE for November is overdue; the next one is December\'s');
 assert.equal(x.overdue,x.monthly.reduce((t,r)=>t+r.cells.filter(c=>c.state==='not_filed').length,0));

 const ui=createReturnsStripUI({esc,request:async()=>x,shortDate:d=>d});
 const h=ui.html({...x,states:{on_time:'Filed on time',late:'Filed late',not_filed:'Not filed',not_due:'Not yet due',amended:'Amended'}});
 assert.match(h,/id="clientReturnsCard"/);assert.match(h,/<th scope="row">VAT<\/th>/);assert.match(h,/strip-cell strip-on_time" title="Oct 2026: Filed on time · filed 2026-11-18 · due 2026-11-20 \(suggested\) · iTax KRA1"/);
 assert.match(h,/strip-amended/);assert.match(h,/<b>Not registered:<\/b> Income Tax Partnership/);
 assert.match(h,/last year filed: year to 2025-12-31 \(filed 2026-06-20, iTax KRA-IT\) · next due 2027-06-30/);
 assert.match(h,/KRA assessment on VAT/);assert.match(h,/1 open KRA assessment</);assert.doesNotMatch(h,/nil/i,'iTax does not mark nil returns');
 const none=ui.html({...x,monthly:[],annual:[],amendments:[],assessments:[],overdue:0,open_assessments:0,states:{}});assert.match(none,/No monthly return/);
});

test('the returns card is wired into the client file Overview and the server',()=>{
 const profile=fs.readFileSync(new URL('../staff-client-profile.mjs',import.meta.url),'utf8'),imp=fs.readFileSync(new URL('../staff-improvements.mjs',import.meta.url),'utf8');
 assert.match(profile,/<div id="clientReturnsHost" class="itax-host" data-id="\$\{id\}">/);
 assert.match(imp,/returnsStrip\.paint\(rh,id\)/);
 const index=fs.readFileSync(new URL('../supabase/functions/staff-workspace-v12/index.ts',import.meta.url),'utf8');
 assert.match(index,/const returnsStrip=await clientReturnsAction\(tx,a,p\);/);
 const access=fs.readFileSync(new URL('../supabase/functions/staff-workspace-v12/staff-access-control.mjs',import.meta.url),'utf8');
 assert.match(access,/\[\/\^client_returns_read\$\/, 'clients'\]/);
});
