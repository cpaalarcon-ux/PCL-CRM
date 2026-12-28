// Turnover tax and VAT acceptance check on shared staging, with ONE made-up client. Run it with MODE=check first (saves nothing).
// It continues with the same client if a run stops part-way; it never makes a second one. Nothing here touches production.
import {createRequire} from 'node:module';
import {S,call,post,rec,refuse,signIn,results} from './lib.mjs';
const X=createRequire(process.cwd()+'/package.json')('exceljs');
const NAME='UAT Fictional Kilele Turnover Tax Shop Limited',PIN='P051234599T',today=new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Nairobi'}).format(new Date());
if(!/yfjiculexbzpkvtapudk/.test(process.env.M_API||''))throw Error('Staging only: stop');
await signIn(['PARTNER','MANAGER','SUPERVISOR','ASSISTANT']);
for(const [r,x] of Object.entries(S))if(x.me.category_code!==r)throw Error('An account has another role: stop');
let w=await call('PARTNER','workspace');
const found=()=>w.clients.find(c=>c.company_name===NAME);
console.log('firms',w.firms.map(f=>f.firm_code).join(','),'client already there:',!!found());
if(process.env.MODE!=='run'){console.log('CHECK ONLY: nothing saved');process.exit(0);}
const firm=(w.firms.find(f=>f.firm_code==='PCL')||w.firms[0]).firm_id;
const cid=found()?.client_id||(await call('MANAGER','client_save',{company_name:NAME,kra_pin:PIN,primary_sector:'Wholesale & Retail',branch_location:'Nairobi',legal_structure:'Limited Company',legal_subtype:'Private Limited Company',year_end_month:12,firm_ids:[firm]})).client_id;
const L=(r,a,p={})=>call(r,a,{client_id:cid,...p}),ws=r=>call(r,'workspace'),cl=async()=>(await ws('MANAGER')).clients.find(x=>x.client_id===cid);
rec('One made-up client is on the test system',!!(await cl()),cid);
const comp=async r=>((await ws(r)).suite?.compliance||[]).find(x=>x.client_id===cid);
if(!(await comp('PARTNER'))?.verified_by){
 await L('MANAGER','v3_identity_save',{revision:(await cl()).revision,legal_entity_type:'Limited company',entity_evidence:'Fictional certificate KT-001',year_end_month:12,year_end_day:31});
 await L('MANAGER','contact_save',{full_name:'Fictional Contact',email_address:'contact@kilele.invalid',phone_number:'0700000000',role_title:'Director'});
 await L('MANAGER','compliance_save',{risk_rating:'Low',pep_status:'Not a PEP',sanctions_date:today,sanctions_result:'No match (fictional check)',conflict_checked:true,review_due:'2027-12-26',incorporation_date:'2020-01-15',notes:'Fictional client'});
 await L('MANAGER','owner_add',{full_name:'Fictional Owner',identity_reference:'ID on file',ownership_percentage:100,control_basis:'Direct shareholding in the fictional register',kra_pin:'A001234599T'});
 for(const t of ['REGISTRATION_IDENTITY','KRA_PIN','DIRECTORS_CR12','REGISTER_MEMBERS','BENEFICIAL_OWNERSHIP'])await L('MANAGER','compliance_evidence_save',{document_type:t,evidence_form:'physical',document_reference:'KT-'+t,physical_location:'Fictional cabinet 1',copy_type:'Original',evidence_date:today,change_reason:'Fictional evidence for the test client'});
 await L('PARTNER','compliance_verify',{revision:(await comp('PARTNER')).revision,review_note:'Fictional independent KYC review'});
 await L('MANAGER','year_end_confirm',{year_end_month:12,source:'KRA',source_reference:'Fictional iTax profile page'});
 const lt=await L('MANAGER','letter_ref_add',{reference:'EL-2026-KILELE',signed_on:'2026-01-05',expires_on:'2027-12-31',physical_location:'Fictional cabinet 1'});
 await call('PARTNER','letter_ref_confirm',{record_ids:[lt.record_id]});
}
// Tax profiles: what must be refused, then four dated versions of the same client.
const on=ob=>Object.fromEntries(ob.map(o=>[o,{registered:'YES',applicable:'YES',client_status:'ACTIVE',evidence_reference:'Fictional iTax profile'}]));
const profile=(ob,from,to,supplies,turnover=6000000)=>({entity_type:'Company',residency:'Resident',regime:'TOT',obligations:ob,obligation_statuses:on(ob),annual_turnover:turnover,...(supplies===null?{vat_taxable_supplies_status:'UNKNOWN'}:{vat_taxable_supplies_status:'CONFIRMED',vat_taxable_supplies_12m:supplies,vat_threshold_checked_on:'2026-10-31',vat_threshold_evidence_reference:'Fictional 12-month sales schedule'}),effective_from:from,effective_to:to,notes:'Fictional turnover tax test profile'});
const no=(name,p,re)=>refuse(name,'MANAGER','tax_profile_save',{client_id:cid,...p},re);
await no('Turnover of exactly 1,000,000 is refused',profile(['TOT'],'2026-08-01','2026-08-31',900000,1000000),/above KES 1 million/);
await no('Turnover of 25,000,001 is refused',profile(['TOT'],'2026-08-01','2026-08-31',900000,25000001),/at most KES 25 million/);
await no('Turnover tax together with ordinary company tax is refused',profile(['TOT','Company'],'2026-08-01','2026-08-31',900000),/final on the covered income/);
await no('A VAT threshold figure without evidence is refused',{...profile(['TOT'],'2026-08-01','2026-08-31',900000),vat_threshold_evidence_reference:''},/evidence reference/);
const day=v=>String(v||'').slice(0,10),profs=async r=>(await ws(r)).suite.tax_profiles.filter(x=>x.client_id===cid);
for(const p of [profile(['TOT'],'2026-08-01','2026-08-31',null),profile(['TOT'],'2026-09-01','2026-09-30',4999999),profile(['TOT'],'2026-10-01','2026-10-31',5000000),profile(['TOT','VAT'],'2026-11-01','2026-12-31',5000000)]){
 let x=(await profs('MANAGER')).find(y=>day(y.effective_from)===p.effective_from);
 if(!x){await L('MANAGER','tax_profile_save',p);x=(await profs('MANAGER')).find(y=>day(y.effective_from)===p.effective_from);}
 if(x.status!=='Verified')await call('PARTNER','tax_profile_verify',{profile_id:x.profile_id,revision:x.revision,confirm_obligations:true});
}
rec('Four dated profiles prepared by the Manager and verified by the Partner',(await profs('PARTNER')).filter(x=>x.status==='Verified').length===4);
const ob=async(from,to)=>Object.fromEntries((await call('MANAGER','obligation_check',{client_id:cid,obligations:['TOT','VAT'],starts_on:from,ends_on:to,frequency:'Monthly'})).rows.map(r=>[r.code,r]));
const is=(name,r,state,re)=>rec(name,r.state===state&&(!re||re.test(r.reason)),`${r.state}${r.reason?': '+r.reason:''}`);
let o=await ob('2026-08-01','2026-08-31');is('12-month sales not checked: no turnover tax work is made',o.TOT,'Needs verification',/12-month/);
o=await ob('2026-09-01','2026-09-30');is('Sales of 4,999,999: turnover tax goes ahead without VAT',o.TOT,'Confirmed');is('Sales of 4,999,999: VAT is not registered',o.VAT,'Not registered');
o=await ob('2026-10-01','2026-10-31');is('Sales of 5,000,000 without VAT registration: turnover tax is held',o.TOT,'Needs verification',/KES 5 million/);
o=await ob('2026-11-01','2026-11-30');is('Sales of 5,000,000 with VAT registration: turnover tax goes ahead',o.TOT,'Confirmed');is('Sales of 5,000,000 with VAT registration: VAT goes ahead beside it',o.VAT,'Confirmed');
// Project
// A project needs an approved activity and chart of accounts first.
let cr=await call('PARTNER','v3_client_read',{client_id:cid});
if(!cr.activities?.length){
 const pv=await L('MANAGER','v3_activities_preview',{activities:[{activity_code:'wholesale',effective_from:'2026-01-01',turnover_share:100,evidence:'Fictional business permit'}]});
 await L('MANAGER','v3_activities_submit',{change_id:pv.change_id,revision:pv.revision,confirm_preview:true});
 cr=await call('PARTNER','v3_client_read',{client_id:cid});const pend=(cr.setup_changes||cr.changes||[]).find(x=>x.change_id===pv.change_id);
 await L('PARTNER','v3_activities_review',{change_id:pv.change_id,revision:pend?.revision??2,status:'Approved',review_note:'Reviewed against the fictional permit',confirm_apply:true});
 cr=await call('PARTNER','v3_client_read',{client_id:cid});
}
const charts=async()=>(await L('PARTNER','v3_client_chart_read',{})).versions||[];
if(!(await charts()).some(x=>x.status==='Approved')){
 await L('MANAGER','v3_stock_policy_add',{activity_id:cr.activities[0].activity_id,inventory_method:'Periodic',valuation_basis:'Cost, first in first out',effective_from:'2026-01-01',count_frequency:'Monthly',variance_threshold:100,stock_categories:'Shop goods',inventory_use:'Goods for resale'}).catch(e=>console.log(e.message));
 await L('MANAGER','v3_vat_categories_save',{revision:(await cl()).revision,vat_categories_sold:['16%']});
 const cv=await L('MANAGER','v3_client_chart_propose',{effective_from:'2026-01-01',note:'Fictional chart'});
 await call('PARTNER','v3_client_chart_review',{version_id:cv.version_id,revision:(await charts()).find(x=>x.version_id===cv.version_id).revision,status:'Approved',review_note:'Approved for the fictional client',books_pack_reviewed:true});
}
let pr=(await ws('MANAGER')).projects?.find(p=>p.client_id===cid);
if(!pr){const id=r=>S[r].me.staff_id;pr=await L('MANAGER','project_save',{firm_id:firm,service_code:'TAX-COMP',project_name:'UAT Fictional Kilele - Turnover tax and VAT test 2026',frequency:'Once-off',pack:'Tax Compilation',starts_on:'2026-11-01',ends_on:'2026-12-31',enabled:true,obligations:[],assigned_to:id('ASSISTANT'),reviewer_id:id('SUPERVISOR')});
 for(const r of ['MANAGER','PARTNER','SUPERVISOR','ASSISTANT'])await call('MANAGER','project_team_add',{project_id:pr.project_id,staff_id:id(r)}).catch(e=>console.log(e.message));}
const pid=pr.project_id;console.log('project',pid);
if((pr.project_status||'')!=='Active'){const er=await call('MANAGER','engagement_read',{project_id:pid});console.log('open engagement checks',JSON.stringify(er.checks.filter(c=>!c.ok)));
 const ac=await post('MANAGER',{action:'engagement_save_activate',project_id:pid,stage:'Accepted',notes:'Fictional engagement'});console.log('activation',ac.status,ac.body.project_status||ac.body.error);}
// Daily registers, uploaded by the Assistant on their own November task
const months=async()=>(await call('MANAGER','month_work_read',{project_id:pid})).months.find(m=>m.weeks?.length&&JSON.stringify(m).includes('2026-11-01'));
let mo=await months();if(!mo){await call('MANAGER','month_work_open',{project_id:pid,month:'2026-11',preparer_id:S.ASSISTANT.me.staff_id});mo=await months();}
const task=mo.weeks[0].task_id;
const file=async(name,rows)=>{const b=new X.Workbook(),s=b.addWorksheet('Daily register');rows.forEach(r=>s.addRow(r));const f=new FormData();f.set('file',new File([Buffer.from(await b.xlsx.writeBuffer())],name,{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));
 for(const [k,v] of Object.entries({client_id:cid,firm_id:firm,project_id:pid,task_id:task,category:'Import Sources',import_purpose:'General'}))f.set(k,v);const r=await post('ASSISTANT',f);if(r.status!==200)throw Error('upload '+r.status+' '+r.body.error);return r.body.document_id;};
const days=Array.from({length:25},(_,i)=>`2026-11-${String(i+1).padStart(2,'0')}`);
const sales=await file('Kilele daily sales November 2026.xlsx',[['Date','Gross sales'],...days.map(d=>[d,20000])]),buys=await file('Kilele daily purchases November 2026.xlsx',[['Date','Purchases'],...days.map(d=>[d,12000])]);
// Turnover tax case, November: 25 days x 20,000 = 500,000; 1.5% = 7,500
const START='2026-11-01',END='2026-11-30',make=async kind=>(process.env['R_'+kind])||(await call('ASSISTANT','tax_create',{project_id:pid,kind,starts_on:START,ends_on:END})).case_id;
for(const kind of ['TOT','VAT'])await call('MANAGER','due_date_confirm',{project_id:pid,kind,starts_on:START,ends_on:END,kra_due_date:'2026-12-20',itax_confirmed:true}).catch(e=>console.log(e.message));
const tot=await make('TOT'),vat=await make('VAT');console.log('cases',tot,vat);rec('Turnover tax and VAT returns open side by side for the same month',tot!==vat);
const read=async(r,id)=>(await call(r,'tax_read',{case_id:id})).case,look=async(id,inputs,doc)=>call('ASSISTANT','tax_preview',{case_id:id,revision:(await read('ASSISTANT',id)).revision,inputs,source_document_id:doc});
const has=(p,re)=>p.issues.some(i=>re.test(i)),LEGAL=/pending Tax Lead legal confirmation/;
let v=await look(tot,{});
rec('Without the daily sales register the return is held',has(v,/daily gross-sales register/));rec('Without the daily purchases register the return is held',has(v,/daily purchases register/));rec('A missing sales figure is not read as zero',has(v,/missing amount is not zero/));
const full={gross_receipts:500000,eligibility_confirmed:true,evidence_reference:'Fictional eligibility review 30 Nov 2026',daily_sales_register_document_id:sales,daily_purchases_register_document_id:buys,return_tied:true};
v=await look(tot,full,sales);console.log('TOT issues',JSON.stringify(v.issues));console.log('TOT result',JSON.stringify(v.result));
rec('Turnover tax on 500,000 is 7,500, final, with no expenses deducted',v.result.gross_tax===7500&&v.result.payable===7500&&v.result.final_tax===true&&v.result.expense_deductions_allowed===false,`payable ${v.result.payable}`);
const other=v.issues.filter(i=>!LEGAL.test(i));rec('With both registers linked, only the Tax Lead confirmation of the rate is left',has(v,LEGAL)&&!other.length,other.join(' | '));
rec('Daily registers are enough: turnover tax does not ask for eTIMS coverage',!has(v,/eTIMS/i));
await call('ASSISTANT','tax_save',{case_id:tot,revision:(await read('ASSISTANT',tot)).revision,inputs:full,source_document_id:sales});
await refuse('The return cannot be submitted on a rate the Tax Lead has not confirmed','ASSISTANT','tax_submit',{case_id:tot,revision:(await read('ASSISTANT',tot)).revision,return_note:'Fictional turnover tax return for November'},LEGAL);
v=await look(vat,{});console.log('VAT issues',JSON.stringify(v.issues));rec('The VAT return asks for eTIMS sales separately; the daily registers do not satisfy it',has(v,/eTIMS coverage/));
const bad=results.filter(r=>!r.ok);console.log(`TOTAL ${results.length-bad.length} of ${results.length} passed`);process.exit(bad.length?1:0);
