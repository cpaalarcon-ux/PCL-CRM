import test from 'node:test';import assert from 'node:assert/strict';import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{JSDOM}=require(require.resolve('jsdom',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
import {createClientPayrollUI,overviewHtml,payrollButtons} from '../staff-client-payroll.mjs';
import {createP9UI} from '../staff-p9.mjs';
import {draftLines,payIssues} from '../supabase/functions/staff-workspace-v12/payroll-register-rules.mjs';
import {manualPayrollRows} from '../supabase/functions/staff-workspace-v12/payroll-lines.mjs';
import {payrollRows} from '../supabase/functions/staff-workspace-v12/import-profiles.mjs';
import {payrollFromRules} from '../supabase/functions/staff-workspace-v12/tax-registry.mjs';
import {buildP10} from '../supabase/functions/staff-workspace-v12/statutory-file-rules.mjs';
const settle=()=>new Promise(r=>setTimeout(r,5)),page=()=>{const w=new JSDOM('<main></main>',{url:'https://nexus.test/'}).window;globalThis.document=w.document;return w.document.querySelector('main');};
const click=(el,sel)=>{const b=el.querySelector(sel);assert.ok(b,'missing '+sel);b.click();return settle();};
const type=(el,sel,v)=>{const i=el.querySelector(sel);assert.ok(i,'missing '+sel);if(i.type==='checkbox')i.checked=v;else i.value=v;i.dispatchEvent(new i.ownerDocument.defaultView.Event('input',{bubbles:true}));};
const rows=[{client_id:'c1',company_name:'Fictional <b>Traders</b>',kra_pin:null,project_id:'p1',people:4,people_without_pin:1,months:{'2026-01':'Confirmed','2026-02':'Submitted'},p9:{status:'Released',version:2}},{client_id:'c2',company_name:'Fictional Farm',kra_pin:'P1',project_id:null,people:0,people_without_pin:0,months:{},p9:null}];

test('the overview shows each month, what is missing, and escapes names',()=>{
 const h=overviewHtml({year:2026,page:0,page_size:25,total:2,rows},{today:'2026-03-10'});
 assert.doesNotMatch(h,/<b>Traders/);assert.match(h,/1 with no PIN/);assert.match(h,/no employer PIN/);assert.match(h,/Released, version 2/);assert.match(h,/No open project/);
 assert.match(h,/title="Mar 2026: no payroll"/);assert.doesNotMatch(h,/title="Apr 2026: no payroll"/,'a month to come is not missing');
 assert.match(payrollButtons('p"1'),/data-id="p&quot;1"/);
});
test('the page opens one client\'s cards, checks them with reasons, and sends them',async()=>{
 const el=page(),calls=[];
 const checked=ready=>({year:2026,client:{name:'C'},issues:ready?[]:['December 2026: there is no confirmed payroll.'],notes:[],coverage:[{month:'2026-11',status:'Confirmed payroll',employees:1,paye:5},{month:'2026-12',status:ready?'Confirmed as no payroll':'No confirmed payroll'}],employees:[],columns:[],no_pin:[{name:'N',months:['2026-01'],gross:1,paye:0}],totals:{paye:5,paye_without_pin:0,payroll_paye:5},ready});
 const request=async p=>{calls.push(p);switch(p.action){case 'statutory_file_payroll_overview':return {year:p.year,page:0,page_size:25,total:2,rows};
  case 'statutory_file_p9_read':return {client_pin:'P1',years:[{year:2026,confirmed_months:11}],sets:[],earlier:[]};
  case 'statutory_file_p9_prepare':return checked(p.empty_months.length>0);case 'statutory_file_p9_submit':return {set_id:'s1'};
  case 'statutory_file_p9_get':return {set_id:'s1',status:'In review',mine:true,tax_year:2026,client_name:'C',cards:[],coverage:[],columns:[],total_paye:5,paye_without_pin:0,payroll_paye:5};}};
 const ui=createClientPayrollUI({request,now:()=>new Date('2026-12-30T10:00:00Z')});ui.mount(el);await settle();
 assert.equal(calls[0].year,2026);await click(el,'[data-cpay=p9]');assert.match(el.textContent,/11 of 12/);
 await click(el,'[data-p9=check]');assert.match(el.textContent,/Not ready/);
 type(el,'[data-p9-reason="2026-12"]','Closed for the holidays');await click(el,'[data-p9=recheck]');
 assert.deepEqual(calls.at(-1).empty_months,[{month:'2026-12',reason:'Closed for the holidays'}]);assert.match(el.textContent,/Complete, and agrees/);
 type(el,'[data-p9-field=note]','PIN asked for on 3 December');ui.mount(el);assert.equal(el.querySelector('[data-p9-field=note]').value,'PIN asked for on 3 December','a refresh of the page keeps what was typed');
 await click(el,'[data-p9=submit]');const sent=calls.find(c=>c.action==='statutory_file_p9_submit');assert.equal(sent.project_id,'p1');assert.equal(sent.no_pin_note,'PIN asked for on 3 December');
 assert.match(el.textContent,/You prepared these cards/);assert.equal(el.querySelector('[data-p9=release]'),null);
 await click(el,'[data-cpay=list]');assert.match(el.textContent,/Fictional Farm/);
});
test('release needs the note and the tick; the employer file is fetched in parts of twenty and names the receiver',async()=>{
 const el=page(),calls=[],saved=[];let status='In review';
 const cards=Array.from({length:23},(_,i)=>({card_id:'k'+i,employee_name:'E'+i,employee_pin:'A00000000'+i,months_on_payroll:12,total_chargeable_pay:1,total_paye:1}));
 const request=async p=>{calls.push(p);if(p.action==='statutory_file_p9_get')return {set_id:'s1',revision:3,status,version:status==='Released'?1:null,can_review:status==='In review',can_download:status==='Released',up_to_date:true,tax_year:2026,client_name:'C',cards,coverage:[],columns:[],total_paye:5,paye_without_pin:0,payroll_paye:5};
  if(p.action==='statutory_file_p9_release'){status='Released';return {version:1,keep_until:'2031-12-31'};}
  if(p.action==='statutory_file_p9_download')return {files:p.card_ids.map(k=>({card_id:k,name:k+'.pdf',base64:btoa('%PDF-'+k)}))};};
 const ui=createP9UI({request,save:(...a)=>saved.push(a)});ui.mount(el,'p1',{set_id:'s1'});await settle();
 type(el,'[data-p9-field=review]','Compared every total');type(el,'[data-p9-field=checked]',true);await click(el,'[data-p9=release]');
 assert.deepEqual(calls.find(c=>c.action==='statutory_file_p9_release'),{action:'statutory_file_p9_release',set_id:'s1',revision:'3',note:'Compared every total',checked:true});
 await click(el,'[data-p9=pack]');assert.match(el.querySelector('[role=alert]').textContent,/Name the person at the client/);assert.equal(saved.length,0);
 type(el,'[data-p9-field=given]','Fictional officer');await click(el,'[data-p9=pack]');await settle();
 assert.deepEqual(calls.filter(c=>c.action==='statutory_file_p9_download').map(c=>[c.card_ids.length,c.given_to,c.purpose]),[[20,'Fictional officer','Employer file'],[3,'Fictional officer','Employer file']]);
 assert.equal(saved[0][0],'P9_2026_v1.zip');
 await click(el,'[data-p9=employee]');assert.deepEqual(calls.filter(c=>c.action==='statutory_file_p9_download').at(-1).card_ids,['k0']);assert.equal(saved[1][2],'application/pdf');
});
test('value of quarters runs from the register to the P10 without changing the tax',()=>{
 const pay={person_id:'x',gross:100000,taxable_benefits:30000,quarters:20000,quarters_type:"Employer's Rented House",effective_from:'2026-01-01',reason:'Contract of 1 January'};
 assert.deepEqual(payIssues(pay).issues,[]);assert.match(payIssues({...pay,quarters:40000}).issues.join(),/cannot be more/);assert.match(payIssues({...pay,quarters_type:''}).issues.join(),/type of housing/);assert.equal(payIssues({...pay,quarters:0}).values.quarters_type,null);
 const line=draftLines([{person_id:'x',name:'Fictional One',kra_pin:'A000000001Z',employment_type:'Permanent',relationship:'Employee',started_on:'2026-01-01'}],[pay],'2026-03').lines[0];
 const {rows:[row],issues}=manualPayrollRows([{...line,evidence_reference:'PS-1'}]);assert.deepEqual(issues,[]);assert.equal(row.quarters,20000);
 assert.equal('quarters' in manualPayrollRows([{...line,quarters:'',evidence_reference:'PS-1'}]).rows[0],false,'nothing is added to a payroll without housing');
 const R=p=>({parameters:p}),rules={KE_PAYE_MONTHLY:R({personal_relief:2400,bands:[{upper:null,rate:30}]}),KE_PAYROLL_LIMITS:R({pension_monthly_cap:30000,mortgage_monthly_cap:30000,medical_monthly_cap:15000,insurance_rate:15,insurance_monthly_cap:5000}),KE_NSSF:R({upper_limit:72000,employee_rate:6,employer_rate:6}),KE_SHIF:R({rate:2.75}),KE_AHL_EMPLOYEE:R({rate:1.5}),KE_AHL_EMPLOYER:R({rate:1.5}),KE_NITA:R({fixed_amount:50})};
 const e={name:row.name,pin:row.pin,gross:row.gross,taxable_benefits:row.benefits,resident:true,source_row:1,employment_type:'Permanent'},withQ={...e,quarters:row.quarters,quarters_type:row.quarters_type};
 const [a]=payrollFromRules({employees:[e]},rules).employees,[b]=payrollFromRules({employees:[withQ]},rules).employees;assert.equal(a.paye,b.paye);assert.equal(b.quarters,20000);assert.equal('quarters' in a,false);
 assert.throws(()=>payrollFromRules({employees:[{...withQ,quarters:50000}]},rules),/part of the taxable benefits/);
 const p10=buildP10({joined:[{e:withQ,c:b,p:{}}]}),r=p10.rows[0];assert.deepEqual([r[10],r[11],r[12],r[13]],["Employer's Rented House",20000,10000,130000]);
 assert.match(buildP10({joined:[{e:{...withQ,quarters_type:''},c:b,p:{}}]}).issues.join(),/choose the type of housing/);
});
