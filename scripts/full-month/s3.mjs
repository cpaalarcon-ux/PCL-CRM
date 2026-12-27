import {S,call,rec,refuse,results} from './lib.mjs';import {setup} from './s1.mjs';import {month,postJournal} from './s2.mjs';import fs from 'node:fs';
const START='2026-11-01',END='2026-11-30';
export async function rest(ctx){
 const L=(r,a,p={})=>call(r,a,{project_id:ctx.pid,period_id:ctx.period,...p});
 // VAT return
 for(const [kind,due] of [['VAT','2026-12-20'],['PAYE','2026-12-09']])await call('MANAGER','due_date_confirm',{project_id:ctx.pid,kind,starts_on:START,ends_on:END,kra_due_date:due,itax_confirmed:true});
 // bank lines to accounts
 const chart={'Sales':'10060','Payment':'20000','Net sal':'21610','Bank ch':'62510'};
 const bank=(await call('ASSISTANT','workbook_rows',{project_id:ctx.pid,dataset:'Bank'})).rows;
 for(const [k,code] of Object.entries(chart)){const it=bank.filter(r=>String(r.normalized.description).startsWith(k)).map(r=>({row_id:r.row_id,revision:r.revision}));if(it.length)await L('ASSISTANT','ledger_bank_lines_map',{items:it,account_code:code});}
 for(const r of (await call('MANAGER','workbook_rows',{project_id:ctx.pid,dataset:'Bank'})).rows)await call('MANAGER','tax_row_review',{row_id:r.row_id,revision:r.revision,decision:'Confirmed',reason:'Agreed to the fictional bank statement'});
 for(const [id,n] of [[ctx.sales,'Sales'],[ctx.payroll,'Payroll']]){const x=await ctx.ir('MANAGER',id);await call('MANAGER','period_import_review',{project_id:ctx.pid,import_id:id,revision:x.revision,status:'Confirmed',review_note:'Fictional '+n+' summary agreed to source'});rec(n+' summary confirmed by the Manager',(await ctx.ir('MANAGER',id)).status==='Confirmed');}
 // monthly sales and bank reconciliation
 const rcid=(await call('ASSISTANT','sales_recon_create',{project_id:ctx.pid,review_type:'Monthly',starts_on:START,ends_on:END})).reconciliation_id;
 const rr=async(r='ASSISTANT')=>(await call(r,'sales_recon_read',{project_id:ctx.pid,reconciliation_id:rcid}));
 const Q=async(r,a,p={})=>call(r,a,{project_id:ctx.pid,reconciliation_id:rcid,revision:(await rr(r)).record.revision,...p});
 await Q('ASSISTANT','sales_recon_save',{inputs:{allocations:[],pos_not_applicable_reason:'The shop has no POS machine; sales are invoiced on eTIMS',conclusion:'Bank deposits agree with gross eTIMS sales of 1,960,000'}});
 console.log('recon',JSON.stringify((await rr()).result).slice(0,500));
 await Q('ASSISTANT','sales_recon_submit');await Q('MANAGER','sales_recon_review',{status:'Locked',review_note:'Deposits agree with eTIMS gross sales'});
 rec('Monthly sales and bank reconciliation prepared and independently locked',(await rr()).record.status==='Locked');
 // stock rolls per VAT category
 ctx.rolls=[];
 for(const [vat,op,cogs,count] of [['16%',120000,560000,140000],['0%',50000,220000,80000],['Exempt',30000,120000,60000]]){
  const id=(await call('ASSISTANT','v3_stock_create',{project_id:ctx.pid,activity_id:ctx.activity,vat_category:vat,starts_on:START,ends_on:END})).control_id;ctx.rolls.push(id);
  const rd=async r=>call(r,'v3_stock_read',{project_id:ctx.pid,control_id:id}),K=async(r,a,p={})=>call(r,a,{project_id:ctx.pid,control_id:id,revision:(await rd(r)).record.revision,...p});
  await K('ASSISTANT','v3_stock_save',{inputs:{opening_value:op,cost_of_sales:cogs,count_value:count,cost_basis:'Supported actual cost',evidence_reference:'Fictional count sheet 30 Nov 2026',reconciliation_note:'Opening, purchases and count agreed to the fictional stock sheets'}});
  await K('ASSISTANT','v3_stock_submit');await K('MANAGER','v3_stock_review',{status:'Approved',review_note:'Count sheet and cost of sales checked'});
  const z=await rd('MANAGER');rec(`Stock roll ${vat} counted, submitted and approved`,z.record.status==='Approved'&&Number(z.result.closing_value)===count&&Number(z.result.count_variance)===0,`closing ${z.result.closing_value}`);}
 const vc=(await call('ASSISTANT','tax_create',{project_id:ctx.pid,kind:'VAT',starts_on:START,ends_on:END})).case_id;
 const tr=async(r,id)=>await call(r,'tax_read',{case_id:id});
 let t=await tr('ASSISTANT',vc);
 const inputs={opening_credit:0,opening_credit_basis:'No credit brought forward (first return)',withholding_credit:0,reverse_charge:0,adjustments:0,adjustment_basis:'VAT statutory review: NONE\nNo adjustments',bank_reconciliation:'Bank deposits 1,960,000 agree with gross eTIMS sales; no differences',return_tied:true,apportionment_basis:'Taxable supplies 1,500,000 over total supplies 1,800,000 from the November sales'};
 const c0=t.case;
 const pv=await call('ASSISTANT','tax_preview',{case_id:vc,revision:c0.revision,inputs});
 console.log('VAT issues',pv.issues);console.log(JSON.stringify(pv.result).slice(0,2500));
 const doCase=async(id,inp,name,note,doc)=>{
  await call('ASSISTANT','purchase_accounts_summary',{project_id:ctx.pid});
  let c=(await tr('ASSISTANT',id)).case;await call('ASSISTANT','tax_save',{case_id:id,revision:c.revision,inputs:inp,source_document_id:doc});c=(await tr('ASSISTANT',id)).case;
  await call('ASSISTANT','tax_submit',{case_id:id,revision:c.revision,return_note:note});c=(await tr('MANAGER',id)).case;
  await call('MANAGER','tax_review',{case_id:id,revision:c.revision,status:'Locked',review_note:'Independent review: sales, purchases and the apportionment ratio agreed'});
  c=(await tr('MANAGER',id)).case;rec(name+' prepared by the Assistant and approved by the Manager',c.status==='Locked');return c;};
 const v=await doCase(vc,inputs,'VAT return','Fictional November VAT return, agreed to the uploads');
 const pc=(await call('ASSISTANT','period_import_payroll_tax',{project_id:ctx.pid,import_id:ctx.payroll,revision:(await ctx.ir('ASSISTANT',ctx.payroll)).revision})).case_id;
 await doCase(pc,{...(await tr('ASSISTANT',pc)).case.inputs,return_tied:true},'PAYE return','Fictional November PAYE return, agreed to payroll',ctx.ydoc);
 // journals
 const sj=await L('ASSISTANT','ledger_period_import_create',{import_id:ctx.sales});await postJournal(ctx,sj.journal_id,'Sales journal');
 const pr=(await call('ASSISTANT','workbook_rows',{project_id:ctx.pid,dataset:'Purchases'})).rows;
 const pj=await L('ASSISTANT','ledger_generate_sources',{kind:'Purchases',row_ids:pr.map(r=>r.row_id),reference:'PUR-2026-11',journal_date:END,evidence:'Fictional November purchases',description:'Purchases November 2026'});await postJournal(ctx,pj.journal_id,'Purchases journal');
 const yj=await L('ASSISTANT','ledger_payroll_journal_create',{import_id:ctx.payroll});await postJournal(ctx,yj.journal_id,'Payroll journal');
 // bank journal from the bank lines
 const jl=[],tot={};let inn=0,outt=0;for(const l of ctx.bl){inn+=l[3];outt+=l[2];tot[l[4]]=(tot[l[4]]||0)+l[2]-l[3];}
 jl.push({account_code:'10020',debit:Math.round((inn-outt)*100)/100,credit:0,description:'November bank movement'});
 for(const [k,v] of Object.entries(tot))jl.push({account_code:k,debit:v>0?Math.round(v*100)/100:0,credit:v<0?Math.round(-v*100)/100:0,description:'November bank lines'});
 const bj=await L('ASSISTANT','ledger_journal_save',{kind:'Adjustment',lines:jl,reference:'BANK-2026-11',journal_date:END,evidence:'Fictional bank statement November 2026',description:'Bank receipts and payments November 2026'});await postJournal(ctx,bj.journal_id,'Bank journal');
 for(const [i,id] of ctx.rolls.entries()){const x=await L('ASSISTANT','ledger_stock_propose',{control_id:id});await postJournal(ctx,x.journal_id,'Closing stock journal '+['16%','0%','Exempt'][i]);}
 // asset and depreciation
 const led=async(r='ASSISTANT')=>L(r,'ledger_read',{as_of:END});
 const l1=await led(),rate=l1.rates.find(r=>r.class_code==='COMPUTER'&&String(r.effective_from)<='2026-11-16'),src=pr.find(r=>r.account_code==='15006');
 const as=await L('ASSISTANT','ledger_asset_save',{asset_name:'Fictional office computer',asset_account:'15006',rate_id:rate.rate_id,source_row_id:src.row_id,first_use_date:'2026-11-16',cost:90000,business_percentage:100,opening_book_value:0,opening_tax_value:0,evidence:'Fictional invoice L-77'});
 const ar=async r=>(await L(r,'ledger_asset_read',{asset_id:as.asset_id})).asset;
 await L('ASSISTANT','ledger_asset_submit',{asset_id:as.asset_id,revision:(await ar('ASSISTANT')).revision});
 await L('MANAGER','ledger_asset_review',{asset_id:as.asset_id,revision:(await ar('MANAGER')).revision,status:'Approved',review_note:'Class and first-use date agreed to the invoice'});
 const dj=await L('ASSISTANT','ledger_depreciation_create',{asset_id:as.asset_id,starts_on:'2026-11-16',ends_on:END,reference:'DEP-2026-11',evidence:'Fictional asset register',description:'Depreciation November 2026'});await postJournal(ctx,dj.journal_id,'Depreciation journal');
 const l2=await led('PARTNER');ctx.led=l2;console.log(Object.keys(l2));console.log('TB',l2.tb.filter(x=>Number(x.debit)||Number(x.credit)).map(x=>`${x.code} ${x.name} ${Number(x.debit)||-Number(x.credit)}`).join('\n'));console.log('PROFIT',JSON.stringify(l2.profit));
 const val=c=>{const x=l2.tb.find(t=>t.code===c)||{};return Math.round((Number(x.debit||0)-Number(x.credit||0))*100)/100;};
 const want={'10020':1145741.7,'10060':0,'10160':111466.67,'10190':280000,'15006':92400,'15940':-7532.61,'20000':0,'21020':-160000,'21600':-11691.7,'21610':0,'61000':51333.33,'67050':7532.61};
 const bad=Object.entries(want).filter(([k,v])=>Math.abs(val(k)-v)>.005).map(([k,v])=>`${k} ${val(k)} not ${v}`);
 rec('Trial balance agrees with the figures worked out by hand',!bad.length&&Math.abs(l2.tb.reduce((s,x)=>s+Number(x.debit||0)-Number(x.credit||0),0))<.005,bad.join('; ')||'bank 1,145,741.70, debtors 0, suppliers 0, stock 280,000');
 rec('Profit agrees with the figures worked out by hand',l2.profit.gross_profit===900000&&l2.profit.profit_after_tax===732534.06,JSON.stringify(l2.profit).slice(0,250));
 rec('VAT agrees with the VAT accounts',v.result.payable===48533.33&&Math.abs(-val('21020')-val('10160')-48533.33)<.005,`output 160,000 less input 111,466.67 = ${v.result.payable}`);
 // month-end close
 const close=(await ctx.month()).close,all=k=>Object.fromEntries(['setup','coverage','sources','exceptions','balances','stock_assets','journals','tax','figures'].filter(x=>x!==k).map(x=>[x,true]));
 await refuse('The close cannot be submitted with an unticked item','ASSISTANT','month_work_close_submit',{task_id:close.task_id,checklist:all('tax'),note:'Incomplete on purpose'},/./);
 await call('ASSISTANT','month_work_close_submit',{task_id:close.task_id,checklist:all(),note:'Fictional November is complete'});
 await refuse('The preparer cannot approve their own close','ASSISTANT','month_work_close_decide',{task_id:close.task_id,approve:true,note:'x'},/./);
 await call('SUPERVISOR','month_work_close_decide',{task_id:close.task_id,approve:true,note:'Checked to the ledger'});
 await call('PARTNER','month_work_close_decide',{task_id:close.task_id,approve:true,note:'Approved'});
 const cm=await ctx.month();rec('Month-end close submitted, checked and approved by three people',cm.close.status==='Closed',cm.close.status);
 // client report
 const R=(r,a,p={})=>L(r,a,{report_kind:'Month',as_of:END,...p});
 await refuse('The final report is refused before sign-off','MANAGER','ledger_report_export',{project_id:ctx.pid,period_id:ctx.period,report_kind:'Month',as_of:END,final:true},/blocked/);
 const rv=await R('ASSISTANT','ledger_report_submit',{prepared_note:'Fictional November report agreed to the ledger'});
 const rrv=(await led('PARTNER')).report_reviews.find(x=>x.review_id===rv.review_id);
 await L('PARTNER','ledger_report_review',{review_id:rv.review_id,revision:rrv.revision,status:'Approved',review_note:'Report agreed to the trial balance'});
 const g=await R('MANAGER','ledger_report_gate');rec('Every check on the client report passes',g.gate.ready,g.gate.failing.join(', '));
 const ex=await R('PARTNER','ledger_report_export',{final:true});ctx.ex=ex;
 rec('Final signed-off November report produced',/FINAL/.test(ex.mark||ex.status_word||'')||!/DRAFT/i.test(ex.file_name),ex.file_name);
 const cc=await call('MANAGER','month_work_control',{client_id:ctx.cid,month:'2026-11'});
 const open=cc.sections.filter(x=>!['Complete','Not applicable'].includes(x.state));
 rec('Control Centre shows everything complete except filing the two returns',open.length===2&&open.every(x=>x.key.startsWith('return-')),`${cc.progress.percent}%: `+open.map(x=>`${x.label}: ${x.detail}`).join('; '));
 console.log(`TOTAL ${results.filter(x=>x.ok??x[1]).length} passed of ${results.length}`);
 return ctx;
}
if(process.argv[1].endsWith('s3.mjs')){const c={};try{await setup(c);await month(c);await rest(c);}catch(e){console.log('STOPPED '+e.message);console.log('CTX '+JSON.stringify({cid:c.cid,pid:c.pid,period:c.period,activity:c.activity,sales:c.sales,payroll:c.payroll}));process.exitCode=1;}if(results.some(r=>!r.ok))process.exitCode=1;}
