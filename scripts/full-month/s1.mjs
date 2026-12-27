import {S,call,rec,signIn,refuse} from './lib.mjs';
const NAME='UAT Fictional Mlima Hardware One Month Limited',PIN='P051234567M',today=new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Nairobi'}).format(new Date());
export async function setup(ctx){
 await signIn(['PARTNER','MANAGER','SUPERVISOR','ASSISTANT']);
 let w=await call('PARTNER','workspace');
 if(w.clients.some(c=>c.company_name===NAME))throw Error('Mlima Hardware already exists: stop');
 const firm=process.env.M_FIRM||(w.firms.find(f=>f.firm_code==='PCL')||w.firms[0]).firm_id;ctx.firm=firm;
 console.log('firm',w.firms.map(f=>f.firm_code).join(','),Object.entries(S).map(([r,x])=>r+' is '+x.me.category_code).join(', '));if(Object.entries(S).some(([r,x])=>x.me.category_code!==r))throw Error('An account has another role: stop');
 if(process.env.M_CHECK==='1'){console.log('CHECK ONLY: nothing saved');process.exit(0);}
 const c=await call('MANAGER','client_save',{company_name:NAME,kra_pin:PIN,primary_sector:'Wholesale & Retail',branch_location:'Nairobi',legal_structure:'Limited Company',legal_subtype:'Private Limited Company',year_end_month:12,firm_ids:[firm]});const cid=ctx.cid=c.client_id;
 const cl=async()=>(await call('MANAGER','workspace')).clients.find(x=>x.client_id===cid);
 rec('Client created with a December year end',(await cl()).year_end_month===12);
 await call('MANAGER','v3_identity_save',{client_id:cid,revision:(await cl()).revision,legal_entity_type:'Limited company',entity_evidence:'Fictional certificate of incorporation MH-001',year_end_month:12,year_end_day:31});

 const day=d=>d,L=(r,a,p)=>call(r,a,{client_id:cid,...p});
 // KYC
 await L('MANAGER','contact_save',{full_name:'Fictional Contact',email_address:'contact@mlima.invalid',phone_number:'0700000000',role_title:'Director'});
 await L('MANAGER','compliance_save',{risk_rating:'Low',pep_status:'Not a PEP',sanctions_date:today,sanctions_result:'No match (fictional check)',conflict_checked:true,review_due:'2027-12-26',incorporation_date:'2020-01-15',notes:'Fictional client'});
 await L('MANAGER','owner_add',{full_name:'Fictional Owner',identity_reference:'ID on file',ownership_percentage:100,control_basis:'Direct shareholding in the fictional register',kra_pin:'A001234567B'});
 for(const t of ['REGISTRATION_IDENTITY','KRA_PIN','DIRECTORS_CR12','REGISTER_MEMBERS','BENEFICIAL_OWNERSHIP'])await L('MANAGER','compliance_evidence_save',{document_type:t,evidence_form:'physical',document_reference:'MH-'+t,physical_location:'Fictional cabinet 1',copy_type:'Original',evidence_date:today,change_reason:'Fictional evidence for the test client'});
 const comp=async r=>((await call(r,'workspace')).suite?.compliance||[]).find(x=>x.client_id===cid);
 await refuse('KYC cannot be verified by the person who prepared it','MANAGER','compliance_verify',{client_id:cid,revision:(await comp('MANAGER')).revision,review_note:'self'},/different Manager or Partner/);
 await L('PARTNER','compliance_verify',{revision:(await comp('PARTNER')).revision,review_note:'Fictional independent KYC review'});
 await L('MANAGER','year_end_confirm',{year_end_month:12,source:'KRA',source_reference:'Fictional iTax profile page'});
 const lt=await L('MANAGER','letter_ref_add',{reference:'EL-2026-MLIMA',signed_on:'2026-01-05',expires_on:'2027-12-31',physical_location:'Fictional cabinet 1'});
 await call('PARTNER','letter_ref_confirm',{record_ids:[lt.record_id]});
 rec('KYC, year end and engagement letter prepared and independently confirmed',!!(await comp('PARTNER')).verified_by);
 // activity
 const pv=await L('MANAGER','v3_activities_preview',{activities:[{activity_code:'wholesale',effective_from:'2026-01-01',turnover_share:100,evidence:'Fictional business permit'}]});
 await L('MANAGER','v3_activities_submit',{change_id:pv.change_id,revision:pv.revision,confirm_preview:true});
 const ch=()=>call('PARTNER','v3_client_read',{client_id:cid});
 let cr=await ch();const pend=(cr.setup_changes||cr.changes||[]).find(x=>x.change_id===pv.change_id);if(!pend)console.log('keys',Object.keys(cr));
 await L('PARTNER','v3_activities_review',{change_id:pv.change_id,revision:pend?.revision??2,status:'Approved',review_note:'Reviewed against the fictional permit',confirm_apply:true});
 cr=await ch();const act=ctx.activity=cr.activities[0].activity_id;
 // tax profile
 const ob=['VAT','PAYE','Housing levy','SHIF','NSSF','NITA','Company'],st=Object.fromEntries(ob.map(o=>[o,{registered:'YES',applicable:'YES',client_status:'ACTIVE',evidence_reference:'Fictional iTax profile'}]));
 const tp=await L('MANAGER','tax_profile_save',{entity_type:'Company',residency:'Resident',regime:'Standard',obligations:ob,obligation_statuses:st,effective_from:'2026-01-01',effective_to:'2026-12-31',notes:'Fictional verified profile'});
 const prof=(await call('PARTNER','workspace')).suite.tax_profiles.find(x=>x.profile_id===tp.profile_id);
 await call('PARTNER','tax_profile_verify',{profile_id:tp.profile_id,revision:prof.revision,confirm_obligations:true});
 rec('Tax profile verified for VAT, payroll taxes and company tax',true);
 await L('MANAGER','v3_stock_policy_add',{activity_id:act,inventory_method:'Periodic',valuation_basis:'Cost, first in first out',effective_from:'2026-01-01',count_frequency:'Monthly',variance_threshold:100,stock_categories:'Building materials',inventory_use:'Goods for resale'});
 await L('MANAGER','v3_vat_categories_save',{revision:(await cl()).revision,vat_categories_sold:['16%','0%','Exempt']});
 const cv=await L('MANAGER','v3_client_chart_propose',{effective_from:'2026-01-01',note:'Fictional chart'});
 const cvr=async r=>(await L(r,'v3_client_chart_read',{})).versions.find(v=>v.version_id===cv.version_id);
 await call('PARTNER','v3_client_chart_review',{version_id:cv.version_id,revision:(await cvr('PARTNER')).revision,status:'Approved',review_note:'Approved for the fictional client',books_pack_reviewed:true});
 rec('Chart of accounts prepared by the Manager and approved by the Partner',(await cvr('PARTNER')).status==='Approved');
 // engagement
 const id=r=>S[r].me.staff_id;
 const pr=await L('MANAGER','project_save',{firm_id:firm,service_code:'TAX-COMP',project_name:'UAT Fictional Mlima Hardware One Month - Accounting and tax 2026',frequency:'Once-off',pack:'Tax Compilation',starts_on:'2026-11-01',ends_on:'2026-12-31',enabled:true,obligations:[],assigned_to:id('ASSISTANT'),reviewer_id:id('SUPERVISOR')});const pid=ctx.pid=pr.project_id;
 for(const r of ['MANAGER','PARTNER','SUPERVISOR','ASSISTANT'])await call('MANAGER','project_team_add',{project_id:pid,staff_id:id(r)}).catch(e=>console.log(e.message));
 const er=await call('MANAGER','engagement_read',{project_id:pid});console.log(er.checks.filter(c=>!c.ok));
 const ac=await call('MANAGER','engagement_save_activate',{project_id:pid,stage:'Accepted',notes:'Fictional engagement'});
 rec('Engagement activated',ac.project_status==='Active');
 const lp=await call('MANAGER','ledger_period_create',{project_id:pid,starts_on:'2026-01-01',ends_on:'2026-12-31'});ctx.period=lp.period_id;
 rec('Financial year 2026 opened',!!lp.period_id);
 return ctx;
}
if(process.argv[1].endsWith('s1.mjs'))await setup({});
