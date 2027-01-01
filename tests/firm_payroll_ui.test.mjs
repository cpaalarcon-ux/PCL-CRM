// Pay and payroll screens: what each person is offered, what is sent, and that a person without permission sees only their own pay.
import test from 'node:test';import assert from 'node:assert/strict';import {createRequire} from 'node:module';import {readFileSync} from 'node:fs';
import {createFirmPayUI,tabsFor} from '../staff-firm-pay.mjs';import {ACTION_RIGHTS} from '../staff-action-rights.mjs';
import {areaForStaffAction} from '../supabase/functions/staff-workspace-v12/staff-access-control.mjs';import {reachable} from '../scripts/build-site.mjs';import {CLASSIFICATION,PERMISSIONS,WHT_TREATMENTS} from '../supabase/functions/staff-workspace-v12/firm-pay-rules.mjs';
const require=createRequire(import.meta.url),{JSDOM}=require(require.resolve('jsdom',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
const read=f=>readFileSync(new URL('../'+f,import.meta.url),'utf8'),esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const NONE={slips:[],p9:[],fees:[]},FIRM=(may,x={})=>({firm_id:'f',name:'Fictional Firm',may,partner:false,...x});
function setup(replies){
 const doc=new JSDOM('<main></main><div id="editorBody"></div>').window.document,calls=[],saved=[];let submit=null,after=null;globalThis.document=doc;globalThis.FormData=doc.defaultView.FormData;
 const field=(n,l,v='',t='text',x='')=>`<label>${l}<input name="${n}" type="${t}" value="${esc(v)}" ${x}></label>`,select=(n,l,items,v,blank='Choose…')=>`<label>${l}<select name="${n}"><option value="">${esc(blank)}</option>${items.map(i=>Array.isArray(i)?i:[i,i]).map(([k,t])=>`<option value="${esc(k)}"${k===v?' selected':''}>${esc(t)}</option>`).join('')}</select></label>`;
 const ctx={$:s=>doc.querySelector(s),esc,data:()=>({me:{staff_id:'m'}}),firm:()=>'',today:()=>'2026-12-30',shortDate:v=>String(v||'').slice(0,10),empty:t=>`<p>${esc(t)}</p>`,notice(m){calls.push({notice:m});},field,select,
  modal:(title,html,send,then)=>{doc.querySelector('#editorBody').innerHTML=`<h2>${esc(title)}</h2>${html}`;submit=send;after=then;},request:async p=>{const plain=p instanceof doc.defaultView.FormData?{upload:Object.fromEntries(p)}:p;calls.push(plain);const r=replies[p.action];if(r instanceof Error)throw r;return typeof r==='function'?r(p):r||{};},
  page:{open:async()=>true,draw:(k,i,t,html)=>{doc.querySelector('main').innerHTML=html;return doc.querySelector('main');}}};
 const ui=createFirmPayUI({ctx,files:l=>saved.push(...l),button:(a,l,id='',x='')=>`<button data-suite="${a}" data-id="${esc(id)}" ${x}>${esc(l)}</button>`,table:(h,rows)=>`<table>${rows.map(r=>`<tr>${r.map(c=>`<td>${c??''}</td>`).join('')}</tr>`).join('')}</table>`,area:(n,l,v='')=>`<label>${esc(l)}<textarea name="${n}">${esc(v)}</textarea></label>`,check:(n,l,y)=>`<label><input type="checkbox" name="${n}"${y?' checked':''}>${esc(l)}</label>`});
 const main=()=>doc.querySelector('main'),wait=()=>new Promise(r=>setTimeout(r,15));
 return {doc,ui,calls,saved,main,wait,text:()=>main().textContent,offers:()=>[...main().querySelectorAll('[data-suite]')].map(b=>b.dataset.suite),tabs:()=>[...main().querySelectorAll('[data-fpay-tab]')].map(b=>b.dataset.fpayTab),tab:async k=>{main().querySelector(`[data-fpay-tab="${k}"]`).click();await new Promise(r=>setTimeout(r,60));},
  set:(n,v)=>{doc.querySelector(`#editForm [name="${n}"]`).value=v;},send:async()=>{const r=await submit(new FormData(doc.querySelector('#editForm')));await after?.(r);return r;},last:a=>calls.filter(c=>c.action===a).at(-1)};
}
const slip={name:'Fictional <b>One</b>',payroll_number:'P1',gross:100,benefits:0,taxable:90,relief:5,net:80,paid_to:'Fictional Bank, account ending 1234',earnings:[{name:'Basic pay',amount:100}],deductions:[{name:'PAYE',amount:15},{name:'Staff loan',amount:5}],employer:[{name:'NSSF',amount:6}]};
const RUN=x=>({run_id:'r1',firm_id:'f',month:'2026-11',revision:'4',revision_no:1,status:'Draft',prepared_by_name:'Mia',may:['Prepare'],rules:[],issues:[],warnings:[],inputs:{},people:[{person_id:'p1',surname:'One',other_names:'Fictional'}],lines:[{person_id:'p1',net:80,slip}],totals:{employees:1,gross:100,net:80},journal:[],returns:[],replaced:[],can:{edit:true},...x});

test('every action has an area, a right and a button right; the screens are published; lists agree with the server',()=>{
 const covered=new Set(ACTION_RIGHTS.flatMap(r=>r.routes)),src=read('supabase/functions/staff-workspace-v12/firm-pay-actions.ts'),suite=read('staff-suite.mjs');
 const names=new Set([...src.matchAll(/act==='([a-z0-9_]+)'/g)].map(m=>'firm_pay_'+m[1]));assert.ok(names.size>30);for(const a of names){assert.ok(covered.has(a),a);assert.equal(areaForStaffAction(a),'time_hr',a);}
 const drawn=new Set(['staff-firm-pay.mjs','staff-firm-pay-work.mjs','staff-firm-pay-fees.mjs'].flatMap(f=>[...read(f).matchAll(/'(fpay-[a-z0-9-]+)'/g)].map(m=>m[1])));
 for(const a of drawn)if(!['fpay-back','fpay-show'].includes(a)){const m=suite.match(new RegExp(`'${a}':'(firm_pay_[a-z0-9_]+)'`));assert.ok(m,a);assert.ok(covered.has(m[1]),m[1]);}
 for(const f of ['staff-firm-pay.mjs','staff-firm-pay-work.mjs','staff-firm-pay-fees.mjs'])assert.ok(reachable().includes(f),f);
 const fees=read('staff-firm-pay-fees.mjs');for(const [k,l] of CLASSIFICATION)assert.ok(fees.includes(`['${k}','${l}']`),k);for(const w of WHT_TREATMENTS)assert.ok(fees.includes(`'${w}'`));for(const p of PERMISSIONS)assert.ok(read('staff-firm-pay-work.mjs').includes(`['${p}',`),p);
});
test('a person without permission sees only My pay; the tabs follow the permissions, not the role',async()=>{
 const s=setup({firm_pay_home:{firms:[],own:{...NONE,slips:[{line_id:'l1',firm_id:'f',month:'2026-11',payment_date:'2026-11-30',net:'80',revision_no:2}]}},firm_pay_own_slip:p=>p.pdf?{files:[{name:'Payslip.pdf'}]}:{month:'2026-11',employer:'Fictional Firm',payment_date:'2026-11-30',slip}});
 await s.ui.handle('fpay-open');assert.deepEqual(s.tabs(),[]);assert.match(s.text(),/November 2026.*version 2/);assert.deepEqual(s.offers(),['fpay-my-slip','fpay-my-slip-pdf']);assert.deepEqual(s.calls.map(c=>c.action),['firm_pay_home']);
 await s.ui.handle('fpay-my-slip','l1');assert.equal(s.doc.querySelector('#editorBody b b'),null);assert.match(s.doc.querySelector('#editorBody').textContent,/Net pay80\.00/);await s.ui.handle('fpay-my-slip-pdf','l1');assert.equal(s.saved[0].name,'Payslip.pdf');
 const t=(may,x)=>tabsFor(FIRM(may,x)).map(([k])=>k);
 assert.deepEqual(t([],{partner:true}),['mine','grants','events']);assert.deepEqual(t(['Journal']),['mine','runs','fees']);assert.deepEqual(t(['Records']),['mine','people','fees']);assert.deepEqual(t(['Approve']),['mine','runs','people','p9','fees','events']);
});
test('a Partner named to view sees every tab and is offered no step',async()=>{
 assert.deepEqual(tabsFor(FIRM(['View'],{partner:true})).map(([k])=>k),['mine','runs','people','p9','fees','grants','events']);
 const s=setup({firm_pay_home:{firms:[FIRM(['View'],{partner:true})],own:NONE},firm_pay_runs:{rows:[{run_id:'r1',month:'2026-11',revision_no:1,status:'Draft',totals:null}]},firm_pay_run:RUN({can:{edit:false},may:['View']}),firm_pay_people:{people:[{person_id:'p1',surname:'One',other_names:'Fictional',payroll_number:'P1',state:'To approve',rates:[{rate_id:'q1',status:'Proposed',effective_from:'2026-11-01',basic:'1',allowances:[],reason:'Start',evidence_reference:'Clause'}]}],staff:[]}});
 await s.ui.handle('fpay-open');await s.tab('runs');assert.deepEqual(s.offers(),['fpay-show']);await s.ui.handle('fpay-show','r1');assert.deepEqual(s.offers(),['fpay-back','fpay-line']);
 await s.ui.handle('fpay-back');await s.tab('people');assert.deepEqual(s.offers(),['fpay-show']);await s.ui.handle('fpay-show','p1');assert.deepEqual(s.offers(),['fpay-back']);
});
test('a draft month: items are typed for one person, problems stop the sending, and the checker is told what to look at',async()=>{
 let run=RUN({issues:['One, Fictional: no approved pay starts on or before this month.'],lines:[]});const s=setup({firm_pay_home:{firms:[FIRM(['Prepare'])],own:NONE},firm_pay_runs:{rows:[{run_id:'r1',month:'2026-11',revision_no:1,status:'Draft',totals:null}]},firm_pay_run:()=>run,firm_pay_run_start:{run_id:'r1'}});
 await s.ui.handle('fpay-open');await s.tab('runs');assert.ok(s.offers().includes('fpay-run-new'));await s.ui.handle('fpay-show','r1');assert.match(s.text(),/To put right/);assert.ok(s.main().querySelector('[data-suite="fpay-run-send"]').disabled);assert.ok(s.offers().includes('fpay-line-edit'),'a person with a problem can still be changed');
 run=RUN({warnings:['One, Fictional: takes home less than one third']});await s.ui.handle('fpay-show','r1');await s.ui.handle('fpay-line-edit','p1');
 const [n]=s.doc.querySelectorAll('[name="earning_name"]'),[a]=s.doc.querySelectorAll('[name="earning_amount"]');n.value='Overtime';a.value='5,000';s.set('unpaid','100');s.set('unpaid_reason','One day off');await s.send();
 assert.deepEqual(s.last('firm_pay_run_save').inputs,{p1:{earnings:[{name:'Overtime',amount:'5,000'}],deductions:[],unpaid:'100',unpaid_reason:'One day off'}});assert.equal(s.last('firm_pay_run_save').revision,'4');
 await s.ui.handle('fpay-run-send');assert.ok(s.doc.querySelector('#editForm [name="note"]').required);s.set('payment_date','2026-11-30');s.set('note','Loan agreed in writing');await s.send();assert.equal(s.last('firm_pay_run_submit').payment_date,'2026-11-30');
});
test('each step is offered only to the person who may take it; totals only for a person who posts',async()=>{
 const at=async(can,x={})=>{const s=setup({firm_pay_home:{firms:[FIRM(['Check'])],own:NONE},firm_pay_runs:{rows:[]},firm_pay_run:RUN({can,...x}),firm_pay_return_file:{files:[{name:'P10.csv'}]}});await s.ui.handle('fpay-open');await s.tab('runs');await s.ui.handle('fpay-show','r1');return s;};
 let s=await at({check:true,return:true},{status:'In review'});assert.deepEqual(s.offers().filter(x=>/^fpay-run/.test(x)),['fpay-run-check','fpay-run-return']);
 s=await at({approve:true,return:true},{status:'Checked'});assert.deepEqual(s.offers().filter(x=>/^fpay-run/.test(x)),['fpay-run-approve','fpay-run-return']);
 s=await at({journal:true},{status:'Approved',lines:[]});assert.deepEqual(s.offers().filter(x=>x!=='fpay-back'),['fpay-run-journal']);assert.match(s.text(),/not each person’s pay/);
 s=await at({files:true,filed:true,taxpaid:true},{status:'Approved',returns:[{return_id:'t1',kind:'PAYE',amount:'15',due_on:'2026-12-09',revision:'1'}]});assert.ok(['fpay-filed','fpay-taxpaid'].every(x=>s.offers().includes(x)));assert.ok(s.main().querySelector('.missing'),'overdue is marked');
 await s.ui.handle('fpay-return-file','PAYE_P10');assert.deepEqual(s.last('firm_pay_return_file'),{action:'firm_pay_return_file',run_id:'r1',kind:'PAYE_P10'});assert.equal(s.saved[0].name,'P10.csv');
 await s.ui.handle('fpay-taxpaid','t1');s.set('reference','PRN 1');await s.send();assert.deepEqual([s.last('firm_pay_return_record').what,s.last('firm_pay_return_record').amount],['Paid','15']);
});
test('employees: own record is not offered for change; pay is proposed with its allowances',async()=>{
 const q=x=>({person_id:'p1',surname:'One',other_names:'Fictional',payroll_number:'P1',state:'To approve',revision:'2',rates:[],resident:true,pay_method:'Bank',...x}),at=async(may,x)=>{const s=setup({firm_pay_home:{firms:[FIRM(may)],own:NONE},firm_pay_people:{people:[q(x)],staff:[]}});await s.ui.handle('fpay-open');await s.tab('people');await s.ui.handle('fpay-show','p1');return s;};
 let s=await at(['Records','Approve'],{self:true});assert.deepEqual(s.offers(),['fpay-back']);s=await at(['Approve'],{mine:true});assert.deepEqual(s.offers(),['fpay-back']);s=await at(['Approve'],{});assert.deepEqual(s.offers(),['fpay-back','fpay-person-approve']);
 s=await at(['Records'],{state:'Approved'});await s.ui.handle('fpay-rate-new','p1');s.set('basic','100000');s.doc.querySelector('[name="allowance_name"]').value='House allowance';s.doc.querySelector('[name="allowance_amount"]').value='20000';await s.send();
 const p=s.last('firm_pay_rate_propose');assert.deepEqual(p.allowances,[{name:'House allowance',amount:'20000'}]);assert.equal(p.allowance_name,undefined);assert.equal(p.effective_month,'2026-12');
 await s.ui.handle('fpay-person-edit','p1');await s.send();assert.equal(s.last('firm_pay_person_save').disability,false);assert.equal(s.last('firm_pay_person_save').revision,'2');
});
test('P9 cards: blank months need a reason, which can be copied; then they are sent',async()=>{
 const cov=['01','02'].map(m=>({month:'2026-'+m,status:'No confirmed payroll'}));let ready=false;
 const s=setup({firm_pay_home:{firms:[FIRM(['Prepare'])],own:NONE},firm_pay_p9:{years:[2026],sets:[]},firm_pay_p9_prepare:()=>({year:2026,due_on:'2027-02-28',look:['One: small <benefits>'],ready,issues:ready?[]:['January 2026: say why'],coverage:ready?[]:cov,cards:[{name:'One',pin:'A1',months:10,chargeable_pay:1,paye:1}]})});
 await s.ui.handle('fpay-open');await s.tab('p9');await s.ui.handle('fpay-p9-check');const inputs=[...s.main().querySelectorAll('[data-p9-month]')];assert.equal(inputs.length,2);assert.match(s.main().textContent,/must have their card by 2027-02-28/);assert.match(s.main().innerHTML,/One: small &lt;benefits&gt;/);assert.ok(!s.offers().includes('fpay-p9-send'));inputs[0].value='Not trading yet';inputs[0].oninput();s.main().querySelector('[data-p9-copy]').click();ready=true;await s.ui.handle('fpay-p9-check');
 assert.deepEqual(s.last('firm_pay_p9_prepare').empty_months,[{month:'2026-01',reason:'Not trading yet'},{month:'2026-02',reason:'Not trading yet'}]);await s.ui.handle('fpay-p9-send');await s.send();assert.equal(s.last('firm_pay_p9_submit').empty_months.length,2);
});
test('permissions name a person and each step; without a choice nothing is sent',async()=>{
 const s=setup({firm_pay_home:{firms:[FIRM([],{partner:true})],own:NONE},firm_pay_grants:{grants:[{grant_id:'g1',person:'Mia',permission:'Check',reason:'Checker',granted_at:'2026-12-01',ended_at:null}],people:[{staff_id:'x',full_name:'Max',category_code:'MANAGER'}]}});
 await s.ui.handle('fpay-open');await s.tab('grants');assert.ok(s.offers().includes('fpay-grant-end'));await s.ui.handle('fpay-grant');await assert.rejects(()=>s.send(),/Choose the person/);s.set('staff_id','x');await assert.rejects(()=>s.send(),/Tick at least one/);
 for(const v of ['Prepare','Journal'])s.doc.querySelector(`[name="permissions"][value="${v}"]`).checked=true;await s.send();assert.deepEqual(s.last('firm_pay_grant').permissions,['Prepare','Journal']);assert.equal(s.last('firm_pay_grant').firm_id,'f');
});
test('a consultant fee moves one step at a time, and proof comes before the payment is recorded',async()=>{
 const X=x=>({claim_id:'c1',consultant_id:'k1',consultant_name:'Fictional Consultant',invoice_number:'INV 1',status:'Draft',mine:true,files:[],fee:'100',vat:'0',wht:'5',net:'95',adjustment:'0',currency:'KES',wht_treatment:'Withhold',wht_rate:'5',wht_base:'100',revision:'3',description:'Training',...x}),pdf=kind=>({file_id:'d',kind,file_name:'x.pdf',uploaded_at:'2026-12-01'});
 const K={consultant_id:'k1',legal_name:'Fictional Consultant',state:'Approved',revision:'1',classification_result:'Independent',classification:{},files:[]};
 const at=async(may,x,k={})=>{const s=setup({firm_pay_home:{firms:[FIRM(may)],own:NONE},firm_pay_consultants:{consultants:[{...K,...k}],claims:[X(x)],staff:[],rates:[{rate_key:'W',label:'Professional fees',rate:5}]},firm_pay_claim_figures:{figures:{fee:100,vat:0,wht_rate:5,wht:5,adjustment:0,net:95},warnings:['Other invoice <i>']}});await s.ui.handle('fpay-open');await s.tab('fees');await s.ui.handle('fpay-show','c1');return s;},steps=s=>s.offers().filter(x=>x.startsWith('fpay-claim'));
 assert.deepEqual(steps(await at(['Prepare'],{})),['fpay-claim-invoice','fpay-claim-edit','fpay-claim-cancel']);assert.ok(steps(await at(['Prepare'],{files:[pdf('Invoice')]})).includes('fpay-claim-send'));
 const others={mine:false};assert.deepEqual(steps(await at(['Prepare','Check'],{status:'In review'})),[],'not the preparer');assert.deepEqual(steps(await at(['Check'],{...others,status:'In review'})),['fpay-claim-check','fpay-claim-return']);assert.deepEqual(steps(await at(['Approve'],{...others,status:'Checked',i_checked:true})),['fpay-claim-return']);
 assert.deepEqual(steps(await at(['Payment'],{...others,status:'Approved'})),['fpay-claim-proof']);assert.deepEqual(steps(await at(['Payment'],{...others,status:'Approved',files:[pdf('Payment evidence')]})),['fpay-claim-proof','fpay-claim-paid']);
 let s=await at(['Payment'],{...others,status:'Paid',wht_due_on:'2026-12-20'});assert.deepEqual(steps(s),['fpay-claim-tax','fpay-claim-confirm']);assert.match(s.text(),/due to KRA by 2026-12-20/);
 s=await at(['Prepare'],{});await s.ui.handle('fpay-claim-new');s.set('consultant_id','k1');s.doc.querySelector('[data-fpay-work-out]').click();await s.wait();assert.match(s.doc.querySelector('[data-fpay-figures]').textContent,/To pay95\.00.*Other invoice <i>/);await s.send();assert.equal(s.last('firm_pay_claim_save').not_duplicate,false);
 s=await at(['Approve'],{...others},{state:'To approve',classification_result:'Refer to the Tax Lead'});await s.ui.handle('fpay-show','k1');assert.match(s.text(),/point to employment/);await s.ui.handle('fpay-con-approve','k1');s.doc.querySelector('[name="tax_lead_note"]').value='Tax Lead agrees';await s.send();assert.equal(s.last('firm_pay_consultant_approve').tax_lead_note,'Tax Lead agrees');
});
test('a refused read is explained on the page',async()=>{
 const s=setup({firm_pay_home:{firms:[FIRM(['Check'])],own:NONE},firm_pay_runs:Error('A Partner <ended> it.')});await s.ui.handle('fpay-open');await s.tab('runs');assert.match(s.main().querySelector('[role=alert]').textContent,/A Partner <ended> it\./);
});
test('small non-cash benefits are pointed out to the checker, and the pay is not changed',async()=>{
 const {buildRun}=await import('../supabase/functions/staff-workspace-v12/firm-pay-rules.mjs'),P=parameters=>({parameters});
 const rules={KE_PAYE_MONTHLY:P({personal_relief:2400,bands:[{up_to:null,rate:10}]}),KE_PAYROLL_LIMITS:P({pension_monthly_cap:30000,mortgage_monthly_cap:30000,medical_monthly_cap:15000,insurance_rate:15,insurance_monthly_cap:5000}),KE_NSSF:P({upper_limit:108000,lower_limit:9000,employee_rate:6,employer_rate:6}),KE_SHIF:P({rate:2.75,minimum:300}),KE_AHL_EMPLOYEE:P({rate:1.5}),KE_AHL_EMPLOYER:P({rate:1.5}),KE_NITA:P({fixed_amount:50})};
 const run=benefits=>buildRun({month:'2026-11',rules,people:[{person_id:'p',state:'Approved',surname:'Fictional',other_names:'One',started_on:'2025-01-01',employment_type:'Permanent',resident:true,kra_pin:'A000000001Z',national_id:'1',pay_method:'Bank',pay_bank:'Bank',pay_account:'12345678'}],rates:[{person_id:'p',status:'Approved',effective_from:'2025-01-01',basic:100000,allowances:[],taxable_benefits:benefits,quarters:0,other_pension:0,mortgage_interest:0,postretirement_medical:0,insurance_premium:0}]});
 const small=run(4000);assert.deepEqual(small.issues,[]);assert.ok(small.warnings.some(w=>/KES 5,000 or less/.test(w)));assert.equal(small.lines[0].calculated.taxable_benefits,4000);
 assert.ok(!run(5001).warnings.some(w=>/KES 5,000/.test(w)));assert.ok(!run(0).warnings.some(w=>/KES 5,000/.test(w)));
});
