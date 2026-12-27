import {createRequire} from 'node:module';import fs from 'node:fs';
import {S,call,post,rec,refuse} from './lib.mjs';import {setup} from './s1.mjs';
const R=process.env.M_REPO||process.cwd(),X=createRequire(R+'/package.json')('exceljs');
const T={opening:R+'/Opening_TB_Upload_Template.xlsx',purchases:R+'/templates/Purchases_Monthly_Four_Sheet_Template.xlsx',sales:R+'/templates/Sales_Category_Totals_Template.xlsx',bank:R+'/templates/Bank_Statement_Template.xlsx',payroll:R+'/templates/Payroll_Monthly_Template.xlsx'};
export async function fill(file,fn){const w=new X.Workbook();await w.xlsx.readFile(file);fn(w);return Buffer.from(await w.xlsx.writeBuffer());}
const put=(ws,row,vals)=>vals.forEach((v,i)=>{if(v!==null&&v!==undefined)ws.getRow(row).getCell(i+1).value=v;});
const D=d=>new Date(d+'T00:00:00Z'),r2=n=>Math.round((n+1e-9)*100)/100;
const M='2026-11',START='2026-11-01',END='2026-11-30';
async function up(ctx,role,bytes,name,{project=true,category='Import Sources',purpose='General',mime='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}={}){
 const f=new FormData();f.set('file',new File([bytes],name,{type:mime}));f.set('client_id',ctx.cid);f.set('firm_id',ctx.firm);if(project)f.set('project_id',ctx.pid);if(project&&ctx.task)f.set('task_id',ctx.task);f.set('category',category);if(category==='Import Sources')f.set('import_purpose',purpose);
 const r=await post(role,f);if(r.status!==200)throw Error(`upload ${name}: ${r.status} ${r.body.error}`);return r.body.document_id;}
const L=(ctx,r,a,p={})=>call(r,a,{project_id:ctx.pid,period_id:ctx.period,...p});
const jr=async(ctx,r,id)=>(await L(ctx,r,'ledger_journal_read',{journal_id:id}));
export async function postJournal(ctx,id,name,prep='ASSISTANT'){
 let j=await jr(ctx,prep,id);
 await L(ctx,prep,'ledger_journal_submit',{journal_id:id,revision:j.journal.revision});j=await jr(ctx,prep,id);
 if(j.check.needed){await L(ctx,'SUPERVISOR','ledger_journal_check',{journal_id:id,revision:j.journal.revision,outcome:'Checked',check_note:'Agreed to the fictional source schedule'});j=await jr(ctx,prep,id);}
 await L(ctx,'PARTNER','ledger_journal_review',{journal_id:id,revision:j.journal.revision,status:'Posted',review_note:'Independent review of '+name});
 j=await jr(ctx,'PARTNER',id);rec(name+' prepared, checked and posted by three people',j.journal.status==='Posted',j.lines.map(l=>`${l.account_code} ${Number(l.debit)||-Number(l.credit)}`).join('; '));return j;}
export async function month(ctx){
 // opening TB
 const ob=[['1000','Bank account','10020',500000,0],['1200','Stock of building materials','10190',200000,0],['3000','Share capital','30000',0,500000],['3100','Retained profit brought forward','31000',0,200000]];
 const od=await up(ctx,'MANAGER',await fill(T.opening,w=>{const s=w.getWorksheet('Opening TB');const acc=new Map();w.getWorksheet('ERP account codes').eachRow(r=>acc.set(String(r.getCell(1).value),[r.getCell(2).value,r.getCell(3).value]));ob.forEach((o,i)=>{if(!acc.has(o[2]))throw Error('no account '+o[2]);const row=i+2;put(s,row,[o[0],o[1]]);s.getRow(row).getCell(3).value={formula:s.getRow(row).getCell(3).formula,result:acc.get(o[2])[1]};put(s,row,[null,null,null,o[2],o[3],o[4]]);});}),'Mlima opening TB.xlsx',{project:false,purpose:'Opening TB'});
 const pv=await L(ctx,'MANAGER','ledger_import_preview',{document_id:od,kind:'Opening',sheet_name:'Opening TB',header_row:1});
 const oi=await L(ctx,'MANAGER','ledger_import_commit',{document_id:od,kind:'Opening',sheet_name:'Opening TB',header_row:1,opening_draft:true,column_map:{legacy_code:1,source_name:2,routing_code:3,tb_item_code:4,debit:5,credit:6},confirm_opening_source:true,evidence:'Fictional approved 2025 trial balance',reference:'OPEN-2026',journal_date:'2026-01-01'});
 await postJournal(ctx,oi.journal_id,'Opening balances','MANAGER');
 // month opened
 const mo=await call('MANAGER','month_work_open',{project_id:ctx.pid,month:M,preparer_id:S.ASSISTANT.me.staff_id});
 ctx.month=async(r='MANAGER')=>(await call(r,'month_work_read',{project_id:ctx.pid})).months.find(m=>m.work_period_id===mo.work_period_id);
 const m0=await ctx.month();rec('November 2026 opened with four weeks and a month-end close',m0.weeks.length===4&&!!m0.close,`due ${m0.due_on}`);
 ctx.task=m0.weeks[0].task_id;console.log(JSON.stringify(m0).slice(0,900));
 // sales
 const sd=await up(ctx,'ASSISTANT',await fill(T.sales,w=>{const s=w.getWorksheet('Sales Update');[['16%',1000000,160000],['8%',0,0],['0%',500000,0],['Exempt',300000,0]].forEach((g,i)=>put(s,i+2,[M,g[0],g[1],g[2],g[1]+g[2],0,0,0]));}),'Mlima sales November 2026.xlsx');
 const sp={kind:'Sales',source_type:'ETIMS',starts_on:START,ends_on:END,document_id:sd,sheet_name:'Sales Update',credit_basis:'After credit notes'};
 const spv=await call('ASSISTANT','period_import_preview',{project_id:ctx.pid,...sp});console.log('sales issues',spv.payload.issues,spv.payload.groups?.map(g=>[g.vat_category,g.net,g.vat].join(' ')));
 const sv=await call('ASSISTANT','period_import_save',{project_id:ctx.pid,...sp,confirmed_client_id:ctx.cid,preview_hash:spv.source_hash,notes:'Fictional November sales agreed to the eTIMS summary'});ctx.sales=sv.import_id;
 const ir=async(r,id)=>(await call(r,'period_import_read',{project_id:ctx.pid,import_id:id})).record;ctx.ir=ir;
 let i=await ir('ASSISTANT',sv.import_id);await call('ASSISTANT','period_import_submit',{project_id:ctx.pid,import_id:sv.import_id,revision:i.revision});
 rec('Sales file uploaded with the Nexus template and submitted',(await ir('ASSISTANT',sv.import_id)).status==='Submitted');
 // purchases, four sheets
 for(const [code,name] of [['50000','Goods for resale'],['61000','Shop rent'],['15006','Computers']])await call('MANAGER','v3_client_account_mapping_add',{client_id:ctx.cid,source_account_code:'MH-'+code,source_account_name:name,erp_account_code:code,effective_from:'2026-01-01'});
 const P1='P051111111A',P2='P051111112B',P3='P051111113C',P4='P051111114D',buy=(pin,n,d,inv,desc,net,vat,o,od,rc,tb)=>['LOCAL',pin,n,D(d),inv,desc,null,net,vat,o||null,od?D(od):null,rc,tb];
 const pur={'16%':[buy(P1,'Fictional Cement Ltd','2026-11-03','C-1001','Cement for resale',500000,80000,0,0,'STOCK','50000'),buy(P2,'Fictional Steel Ltd','2026-11-10','S-2001','Steel bars for resale',100000,16000,0,0,'STOCK','50000'),buy(P1,'Fictional Cement Ltd','2026-11-12','CN-1001','Cement returned',-20000,-3200,'C-1001','2026-11-03','STOCK','50000'),buy(P3,'Fictional Properties Ltd','2026-11-02','R-11','Shop rent November',50000,8000,0,0,'EXP01','61000'),buy(P4,'Fictional Computers Ltd','2026-11-16','L-77','Office computer',90000,14400,0,0,'PPE25C','15006')],
  '0%':[buy(P2,'Fictional Steel Ltd','2026-11-18','S-2002','Zero-rated goods for resale',250000,0,0,0,'STOCK','50000')],'Exempt':[buy(P1,'Fictional Cement Ltd','2026-11-24','C-1002','Exempt goods for resale',150000,0,0,0,'STOCK','50000')]};
 const pd=await up(ctx,'ASSISTANT',await fill(T.purchases,w=>{for(const [k,rows] of Object.entries(pur)){const s=w.getWorksheet(k),z=k==='0%'||k==='Exempt';s.getCell('A1').value='NOVEMBER 2026';rows.forEach((r,i)=>put(s,i+3,z?[...r.slice(0,6),r[7],...r.slice(9)]:r));}}),'Mlima purchases November 2026.xlsx');
 for(const k of Object.keys(pur)){const b=await call('ASSISTANT','workbook_commit',{document_id:pd,sheet_name:k,vat_category:k,period_start:START,period_end:END,confirmed_client_id:ctx.cid});rec(`Purchases sheet ${k} imported`,b.new_count===pur[k].length&&!b.rejected_count,`${b.new_count} lines, ${b.auto_mapped_count} mapped from the codes in the file${b.rejections?.length?' '+JSON.stringify(b.rejections.map(x=>x.reason)):''}`);}
 const rows=async(r='MANAGER')=>(await call(r,'workbook_rows',{project_id:ctx.pid,dataset:'Purchases'})).rows;
 // map
 const by=async()=>{const g={};for(const x of await rows('ASSISTANT'))(g[x.normalized.tb_code]??=[]).push({row_id:x.row_id,revision:x.revision});return g;};
 const g=await by(),mp=(code,route,cat,x)=>call('ASSISTANT','workbook_map_bulk',{project_id:ctx.pid,rows:g[code],route,category_code:cat,account_code:code,mapping_options_version:1,activity_id:ctx.activity,narration:x.narration,...x});
 await mp('50000',1,'STOCK',{narration:'Building materials bought for resale',stock_class:'Building materials',inventory_use:'Goods for resale'});
 await mp('61000',2,'EXP01',{narration:'Shop rent for November'});
 await mp('15006',3,'PPE25C',{narration:'Office computer',asset_details:'Fictional laptop for the office',first_use_status:'In use',first_use_date:'2026-11-16'});
 rec('Seven purchase lines mapped to stock, rent and computers',(await rows()).every(r=>r.account_code));
 const VK={'16%':'KE_VAT_STANDARD','0%':'KE_VAT_ZERO','Exempt':'KE_VAT_EXEMPT'};
 for(const r of await rows()){const c=r.normalized.vat_category,cost=r.account_code;await call('MANAGER','tax_row_review',{row_id:r.row_id,revision:r.revision,decision:c==='Exempt'?'Excluded':'Eligible',deductible_percentage:c==='Exempt'?0:100,input_attribution:cost==='50000'?(c==='Exempt'?'Exempt':'Taxable'):'Mixed',vat_rate_key:VK[c],income_treatment:cost==='50000'?'Inventory':cost==='15006'?'Capital':'Allowable',reason:'Reviewed against the fictional invoice'});}
 rec('A different person confirmed the VAT treatment of every purchase line',(await rows()).every(r=>['Eligible','Excluded'].includes(r.decision)));
 // bank
 const ba=await L(ctx,'MANAGER','ledger_bank_save',{bank_name:'Fictional Bank',account_label:'Main account',account_last4:'0001',kind:'Bank current',gl_code:'10020',currency:'KES',opened_on:'2026-01-01'});
 const bl=[['2026-11-06','Sales banked week 1',0,400000,'10060'],['2026-11-12','Sales banked week 2',0,500000,'10060'],['2026-11-13','Payment Fictional Cement Ltd',556800,0,'20000'],['2026-11-15','Payment Fictional Steel Ltd',116000,0,'20000'],['2026-11-19','Sales banked week 3',0,500000,'10060'],['2026-11-20','Payment Fictional Properties Ltd',58000,0,'20000'],['2026-11-21','Payment Fictional Computers Ltd',104400,0,'20000'],['2026-11-25','Payment Fictional Steel Ltd zero-rated',250000,0,'20000'],['2026-11-26','Payment Fictional Cement Ltd exempt',150000,0,'20000'],['2026-11-27','Sales banked week 4',0,560000,'10060'],['2026-11-28','Net salaries November',78058.30,0,'21610'],['2026-11-30','Bank charges',1000,0,ctx.charges||'62510']];
 let bal=500000;const bb=bl.map((l,i)=>{bal=r2(bal-l[2]+l[3]);return [D(l[0]),'BK-'+(i+1),l[1],l[2]||null,l[3]||null,bal];});
 const bd=await up(ctx,'ASSISTANT',await fill(T.bank,w=>bb.forEach((l,i)=>put(w.getWorksheet('Bank Statement'),i+2,l))),'Mlima bank November 2026.xlsx');
 const bpv=await call('ASSISTANT','workbook_preview',{document_id:bd,sheet_name:'Bank Statement'});
 const bc=await call('ASSISTANT','workbook_commit',{document_id:bd,sheet_name:'Bank Statement',header_row:1,dataset:'Bank',column_map:{date:1,reference:2,description:3,debit:4,credit:5,balance:6},period_start:START,period_end:END,bank_account_id:ba.bank_account_id,statement_opening:500000,statement_closing:bal,confirmed_client_id:ctx.cid});
 ctx.bl=bl;rec('Bank statement uploaded and proved from opening to closing balance',bc.new_count===12&&!bc.rejected_count,`closing ${bal}`);
 // payroll
 const emp=[['Fictional Staff One','A001111111A','10000001',60000,8538.35,3600,1650,900],['Fictional Staff Two','A002222222B','10000002',40000,3153.35,2400,1100,600]];
 const yd=await up(ctx,'ASSISTANT',await fill(T.payroll,w=>emp.forEach((e,i)=>{const net=r2(e[3]-e[4]-e[5]-e[6]-e[7]);put(w.getWorksheet('Payroll'),i+2,[e[0],e[1],e[2],'Resident','Permanent','0700000001',D('2026-11-28'),e[3],0,0,e[3],r2(e[3]-e[5]-e[6]-e[7]),e[4],e[5],e[5],e[6],e[7],e[7],50,0,net]);})),'Mlima payroll November 2026.xlsx');
 const yp={kind:'Payroll',starts_on:START,ends_on:END,document_id:yd,sheet_name:'Payroll'};
 const ypv=await call('ASSISTANT','period_import_preview',{project_id:ctx.pid,...yp});
 rec('Payroll file agrees with the Nexus calculation',!ypv.payload.issues.length&&!ypv.payload.differences.filter(d=>d.source!=null).length,JSON.stringify({issues:ypv.payload.issues,diff:ypv.payload.differences,totals:ypv.payload.totals}));
 const ys=await call('ASSISTANT','period_import_save',{project_id:ctx.pid,...yp,confirmed_client_id:ctx.cid,preview_hash:ypv.source_hash,use_calculated:true,notes:'Fictional November payroll agreed to the calculation'});
 i=await ir('ASSISTANT',ys.import_id);await call('ASSISTANT','period_import_submit',{project_id:ctx.pid,import_id:ys.import_id,revision:i.revision});ctx.payroll=ys.import_id;ctx.ydoc=yd;
 const A={GROSS_SALARY:'60000',NSSF_EMPLOYER:'60050',AHL_EMPLOYER:'60060',NITA_EMPLOYER:'60070',PAYE:'21600',NSSF_EMPLOYEE:'21603',SHIF:'21601',AHL_EMPLOYEE:'21602',NITA_PAYABLE:'21604',NET_PAY_PAYABLE:'21610'};
 await call('MANAGER','routing_map_propose',{client_id:ctx.cid,rows:Object.entries(A).map(([routing_code,erp_account_code])=>({module:'Payroll',routing_code,erp_account_code,effective_from:'2026-01-01'}))});
 for(const d of (await call('PARTNER','routing_map_read',{client_id:ctx.cid,module:'Payroll'})).maps)await call('PARTNER','routing_map_approve',{client_id:ctx.cid,routing_id:d.routing_id,revision:d.revision});
 // weeks
 const items=k=>Object.fromEntries(k.map(x=>[x,true]));
 for(const [n,w] of (await ctx.month()).weeks.entries()){
  if(n===0){await refuse('A week cannot be submitted with an unticked item','ASSISTANT','month_work_submit',{task_id:w.task_id,checklist:{sales:true}},/Tick every/);}
  await call('ASSISTANT','month_work_submit',{task_id:w.task_id,checklist:items(['sales','purchases','bank','mapping','review','reporting'])});
  if(n===0){await call('SUPERVISOR','month_work_clear',{task_id:w.task_id,clear:false,note:'Fictional return: attach the bank reference'});await call('ASSISTANT','month_work_submit',{task_id:w.task_id,checklist:items(['sales','purchases','bank','mapping','review','reporting'])});}
  await call('SUPERVISOR','month_work_clear',{task_id:w.task_id,clear:true});}
 rec('Four weeks submitted, one returned and corrected, all cleared by the Supervisor',(await ctx.month()).cleared===4);
 return ctx;
}
if(process.argv[1].endsWith('s2.mjs')){const c=await setup({});await month(c);}
