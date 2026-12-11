// Client file step 5b: the KRA account and TCC cards on the Overview, and the "Record iTax check" form.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
import {createItaxCheckUI} from '../staff-itax-check.mjs';
import {itaxCheckState,parseAmount,balanceTotals} from '../supabase/functions/staff-workspace-v12/itax-check-rules.mjs';
const esc=s=>String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const field=(n,l,v='',t='text',x='')=>`<label>${l}<input name="${n}" type="${t}" value="${esc(v)}" ${x}></label>`;
const select=(n,l,opts,v)=>`<label>${l}<select name="${n}">${opts.map(([k,t])=>`<option value="${esc(k)}"${k===v?' selected':''}>${esc(t)}</option>`).join('')}</select></label>`;
const base={client_id:'c1',upload_firm_id:'f1',today:'2026-12-11',stale_after_days:30,tcc_alert_days:30,tax_heads:['Income Tax Company','PAYE','VAT','Other'],tcc_statuses:['Valid','Expired','None held','Application in process','Not checked'],
 latest:{itax_check_id:'k1',checked_on:'2026-12-01',checked_by_name:'Fictional Assistant',evidence_reference:'LEDGER <b>',document_id:null,document_name:null,refund_payable:null,refund_application:null,payment_plan:5000,legacy_balance:0,
  tcc_status:'Valid',tcc_serial:'KRATCC0001',tcc_issued_on:'2026-01-10',tcc_expires_on:'2026-12-31',note:'',balances:[{tax_head:'VAT',main_balance:1200.5,penalty_interest:300,advance_payment:0}]},
 history:[],state:{checked:true,stale:false,age_days:10,tcc:{status:'Valid',days_left:20,alert:true}},totals:{main_balance:1200.5,penalty_interest:300,advance_payment:0},earlier_tcc_count:0};

test('iTax rules: stale after 30 days, TCC alert 30 days before expiry, amounts in KES',()=>{
 assert.deepEqual(itaxCheckState(null,'2026-12-11'),{checked:false,stale:true,age_days:null,tcc:{status:'Not checked',days_left:null,alert:false}});
 assert.equal(itaxCheckState({checked_on:'2026-11-11',tcc_status:'Not checked'},'2026-12-11').stale,false,'30 days old is not yet stale');
 assert.equal(itaxCheckState({checked_on:'2026-11-10',tcc_status:'Not checked'},'2026-12-11').stale,true);
 assert.deepEqual(itaxCheckState({checked_on:'2026-12-11',tcc_status:'Valid',tcc_expires_on:'2027-02-01'},'2026-12-11').tcc,{status:'Valid',days_left:52,alert:false});
 assert.deepEqual(itaxCheckState({checked_on:'2026-12-01',tcc_status:'Valid',tcc_expires_on:'2026-12-05'},'2026-12-11').tcc,{status:'Expired',days_left:-6,alert:true},'a TCC past its expiry reads as expired');
 assert.equal(parseAmount('1,200.50'),1200.5);assert.equal(parseAmount(''),0);assert.equal(parseAmount('',{blank:null}),null);assert.equal(parseAmount('-50'),-50);
 assert.ok(Number.isNaN(parseAmount('12.345')));assert.ok(Number.isNaN(parseAmount('abc')));
 assert.deepEqual(balanceTotals([{main_balance:0.1,penalty_interest:0,advance_payment:0},{main_balance:0.2}]),{main_balance:0.3,penalty_interest:0,advance_payment:0});
});

test('KRA account and TCC cards: figures, source line, alerts, escaping',()=>{
 const ui=createItaxCheckUI({esc,field,select,form:x=>x,modal:()=>{},request:async()=>({}),notice:()=>{},shortDate:d=>String(d).slice(0,10)});
 const h=ui.html(base);
 assert.match(h,/id="clientKraAccountCard"/);assert.match(h,/id="clientTccCard"/);
 assert.match(h,/<td>VAT<\/td><td class="num">1,200.50<\/td><td class="num">300.00<\/td>/);
 assert.match(h,/Payment plan 5,000.00/);assert.doesNotMatch(h,/Legacy/,'a nil other balance is not shown');
 assert.match(h,/Checked on iTax 2026-12-01 by Fictional Assistant · iTax reference LEDGER &lt;b&gt;/);assert.doesNotMatch(h,/LEDGER <b>/);
 assert.match(h,/<span class="badge warn">Valid<\/span>/);assert.match(h,/20 days left/);assert.match(h,/expires within 30 days/);
 assert.doesNotMatch(h,/itax-stale/);
 const stale=ui.html({...base,state:{...base.state,stale:true,age_days:45}});assert.match(stale,/itax-stale/);assert.match(stale,/Last checked 45 days ago/);
 const pdf=ui.html({...base,latest:{...base.latest,evidence_reference:null,document_id:'d1',document_name:'ledger.pdf'}});assert.match(pdf,/PDF ledger.pdf/);
 const none=ui.html({...base,latest:null,state:{checked:false,stale:true,age_days:null,tcc:{status:'Not checked',days_left:null,alert:false}}});
 assert.match(none,/No iTax check is recorded yet/);assert.match(none,/A reference number is enough; the PDF is optional/);assert.match(none,/data-itax-record/);
});

test('Record iTax check: a reference alone is enough; a PDF is uploaded to the client and linked',async()=>{
 let opened,sent=[];
 const request=async(p,o)=>{sent.push([p,o]);if(p instanceof FormData)return {document_id:'d9'};if(p.action==='itax_checks_read')return base;return {ok:true};};
 const ui=createItaxCheckUI({esc,field,select,form:x=>x,modal:(t,h,submit)=>{opened={t,h,submit};},request,notice:()=>{},shortDate:d=>d});
 await ui.paint({innerHTML:''},'c1');sent=[];
 ui.record('c1');
 assert.equal(opened.t,'Record iTax check');
 assert.match(opened.h,/One of the two is enough/);assert.match(opened.h,/iTax PDF \(optional\)/);
 assert.match(opened.h,/name="head_0"[\s\S]*value="VAT" selected/,'the form starts with the last check\'s tax heads');
 assert.match(opened.h,/name="tcc_serial" type="text" value="KRATCC0001"/);
 const fd=fields=>{const f=new FormData();for(const [k,v] of Object.entries(fields))f.set(k,v);return f;};
 await assert.rejects(()=>opened.submit(fd({checked_on:'2026-12-11',evidence_reference:'',tcc_status:'Not checked'})),/One of the two is enough/);
 await opened.submit(fd({checked_on:'2026-12-11',evidence_reference:'LEDGER-9',head_0:'VAT',main_0:'1,000',pen_0:'',adv_0:'',head_1:'',tcc_status:'Not checked',payment_plan:''}));
 assert.equal(sent.length,1,'no upload without a file');
 assert.equal(sent[0][0].action,'itax_check_save');assert.equal(sent[0][0].document_id,null);assert.equal(sent[0][0].evidence_reference,'LEDGER-9');
 assert.deepEqual(sent[0][0].balances,[{tax_head:'VAT',main_balance:'1,000',penalty_interest:'',advance_payment:''}]);
 sent=[];
 const f=fd({checked_on:'2026-12-11',evidence_reference:'',tcc_status:'Not checked'});f.set('file',new File(['%PDF-1.4'],'itax.pdf',{type:'application/pdf'}));
 await opened.submit(f);
 assert.equal(sent.length,2);assert.ok(sent[0][0] instanceof FormData);assert.equal(sent[0][1].file,true);
 assert.equal(sent[0][0].get('category'),'Tax Returns');assert.equal(sent[0][0].get('client_id'),'c1');assert.equal(sent[0][0].get('firm_id'),'f1');
 assert.equal(sent[1][0].document_id,'d9');
});

test('the cards are wired into the client file Overview and the server',()=>{
 const profile=fs.readFileSync(new URL('../staff-client-profile.mjs',import.meta.url),'utf8'),imp=fs.readFileSync(new URL('../staff-improvements.mjs',import.meta.url),'utf8');
 assert.match(profile,/<div id="clientItaxHost" class="itax-host" data-id="\$\{id\}">/);
 assert.match(imp,/import \{createItaxCheckUI\} from '\.\/staff-itax-check\.mjs\?v=/);assert.match(imp,/itax\.paint\(ih,id\)/);
 const index=fs.readFileSync(new URL('../supabase/functions/staff-workspace-v12/index.ts',import.meta.url),'utf8');
 assert.match(index,/const itaxCheck=await itaxCheckAction\(tx,a,p\);if\(itaxCheck!==undefined\)return itaxCheck;/);
 const rights=fs.readFileSync(new URL('../staff-action-rights.mjs',import.meta.url),'utf8');
 assert.match(rights,/\['itaxcheck','clients','iTax checks \(KRA balances and TCC\)',staff,\{view:\['itax_checks_read'\],create:\['itax_check_save'\]\}\]/);
});
