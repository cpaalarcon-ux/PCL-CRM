import {fail,text,date,choice} from './validation.mjs';
const costTypes=['Purchases','Expenditure','Non-eTIMS'];
export const isCost=r=>costTypes.includes(r.dataset);
export const cents=v=>{const n=Number(v);if(v===''||v==null||!Number.isFinite(n)||Math.abs(n)>1e12||Math.abs(n*100-Math.round(n*100))>.0001)fail(400,'Use an amount with at most two decimals.');return Math.round(n*100);};
export const money=v=>Math.round(Number(v||0)*100)/100;
// Raw materials need a construction job only for a construction business. With no activity to go by, the job is still asked for.
export const isConstruction=activity=>!activity||['construction','con'].includes(String(activity.activity_code||'').toLowerCase())||activity.pack_code==='Construction';
export function inventoryDetails(row,p,activity){
 const old=row.review_details||{},details={...old};
 if(Number(p.route)!==1){delete details.inventory_use;delete details.construction_job;delete details.stock_class;return details;}
 const rawMaterials=['10200','50010'].includes(String(p.account_code)),plain=rawMaterials&&!isConstruction(activity);
 const inferred=rawMaterials?(plain?'Other inventory':'Construction raw materials'):['10190','50000'].includes(String(p.account_code))?'Goods for resale':'Other inventory';
 const use=choice(p.inventory_use||!plain&&old.inventory_use||inferred,['Goods for resale','Construction raw materials','Other inventory']);
 if(use==='Construction raw materials'&&!['10200','50010'].includes(String(p.account_code)))fail(400,'Use the raw-material purchases or raw-material inventory account for construction materials.');
 if(use==='Other inventory'&&['10190','50000'].includes(String(p.account_code)))fail(400,'Classify the merchandise account as Goods for resale.');
 if(use!=='Construction raw materials'&&rawMaterials&&!plain)fail(400,'Classify this raw-material account as Construction raw materials.');
 if(use==='Goods for resale'&&!['10190','10240','50000','50020','50030','50040','50050','50060','50090'].includes(String(p.account_code)))fail(400,'Choose a goods-for-resale purchase, merchandise, goods-in-transit or supported landed-cost account.');
 details.inventory_use=use;
 details.stock_class=text(p.stock_class??old.stock_class??'',100,false);
 const wip=String(p.account_code)==='10210';
 if(wip&&!activity)fail(400,'Choose the activity that the work in progress belongs to.');
 if(use==='Construction raw materials'||wip&&activity?.activity_code==='construction'){
  const ref=p.construction_job??old.construction_job??'';
  if(wip&&typeof ref==='string'&&!ref.trim())fail(400,'Enter the job reference for construction work in progress.');
  details.construction_job=text(ref,200);
  if(use==='Construction raw materials'&&!details.stock_class)fail(400,'Enter the material category for construction raw materials.');
 }else delete details.construction_job;
 return details;
}
// valuation: 'pending' classifies a stock line before the stock method is set. Such a line is marked and cannot be posted until the method is set.
export function mapValue(row,p,accounts,policy,activity,{valuation='required'}={}){
 if(!isCost(row)||row.is_split_parent)fail(400,'Choose active purchase or expenditure rows.');
 const account=accounts.find(a=>a.code===String(p.account_code)&&a.status==='Active'&&!a.is_legacy);
 if(!account||account.route!==Number(p.route))fail(400,'Choose an active detailed account for this route.');
 if(row.dataset==='Non-eTIMS'&&(Number(p.route)!==2||Number(account.code)<51000||Number(account.code)>=67000||Number(account.code)>=60000&&Number(account.code)<=60170))fail(400,'Use a specific operating, administrative or finance expense category for non-eTIMS expenditure. Stock, PPE and payroll belong in their own schedules.');
 if(Number(p.route)===1){const set=['Periodic','Perpetual'].includes(policy?.inventory_method);if(!set&&valuation!=='pending')fail(400,'A Manager must configure the client inventory method first.');const asset=account.statement==='Statement of financial position';if(set&&(policy.inventory_method==='Perpetual'&&!asset||policy.inventory_method==='Periodic'&&asset))fail(400,'The inventory account does not match the configured accounting method.');if(['50100','50110','50120','50130','50140','50150'].includes(account.code))fail(400,'Cost-of-sales and stock adjustments are not purchase-entry accounts.');}
 inventoryDetails(row,p,activity);
 const asset=Number(p.route)===3?text(p.asset_details||'',1000):null;
 const use=Number(p.route)===3?choice(p.first_use_status,['In use','Not yet in use','Not confirmed yet']):null;
 const first=use==='In use'?date(p.first_use_date):null;if(use==='In use'&&(!first||first>new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Nairobi'}).format(new Date())))fail(400,'Confirm an actual first-use date, not a future date.');
 return {route:account.route,category_code:account.category_code,account_code:account.code,account_name:account.name,catalog_version:account.catalog_version,narration:text(p.narration||row.narration||row.normalized.description||`${row.normalized.party||'Purchase'} · ${row.normalized.invoice||''}`,1000),asset_details:asset,first_use_status:use,first_use_date:first};
}
export function splitValues(row,parts){
 if(!isCost(row)||row.parent_row_id||row.is_split_parent)fail(400,'Split an original unsplit purchase row.');
 if(!Array.isArray(parts)||parts.length<2||parts.length>20)fail(400,'Enter 2–20 allocation lines.');
 const parsed=parts.map(p=>({...p,amount:cents(p.amount),vat:cents(p.vat??0)}));
 if(parsed.some(p=>p.amount===0||Math.sign(p.amount)!==Math.sign(Number(row.normalized.amount))||p.vat!==0&&Math.sign(p.vat)!==Math.sign(Number(row.normalized.vat))))fail(400,'Allocation signs must match the original transaction.');
 if(parsed.reduce((s,p)=>s+p.amount,0)!==cents(row.normalized.amount)||parsed.reduce((s,p)=>s+p.vat,0)!==cents(row.normalized.vat||0))fail(400,'Allocation net and VAT totals must equal the original transaction exactly.');
 return parsed.map(p=>({...p,amount:p.amount/100,vat:row.normalized.vat==null?null:p.vat/100,narration:text(p.narration,1000)}));
}
export function reconciliation(rows,inputs={},controls={}){
 const total=kind=>rows.filter(r=>r.dataset===kind&&!r.is_split_parent).reduce((a,r)=>({net:money(a.net+Number(r.normalized.amount||0)),vat:money(a.vat+Number(r.normalized.vat||0)),gross:money(a.gross+Number(r.normalized.amount||0)+Number(r.normalized.vat||0))}),{net:0,vat:0,gross:0});
 const etims=total('Sales'),pos=total('POS'),bank=rows.filter(r=>r.dataset==='Bank').reduce((a,r)=>money(a+Number(r.normalized.credit||0)),0),allocations=Array.isArray(inputs.allocations)?inputs.allocations:[];
 if(allocations.length>500)fail(400,'Split the reconciliation into fewer than 500 adjustments.');
 const allowed=['Non-sales receipt','Prior debtor collection','Current credit sales','Cash not banked','Settlement fee','Timing into bank','Timing out of bank','Other supported adjustment'];
 const parsed=allocations.map(x=>{const category=choice(x.category,allowed),value=cents(x.amount);if(value<=0)fail(400,'Use positive adjustment amounts.');return {category,amount:value/100,reference:text(x.reference,200),note:text(x.note,2000),evidence_id:x.evidence_id||null};});
 const keys=parsed.map(x=>x.reference.toUpperCase());if(new Set(keys).size!==keys.length)fail(400,'An adjustment reference is repeated. Record each adjustment once.');
 const sum=cat=>money(parsed.filter(x=>x.category===cat).reduce((s,x)=>s+x.amount,0));
 // Bank and sales are compared on a consistent gross basis. Nothing here posts revenue or VAT.
 const adjusted_receipts=money(bank-sum('Non-sales receipt')-sum('Prior debtor collection')+sum('Current credit sales')+sum('Cash not banked')+sum('Settlement fee')+sum('Timing into bank')-sum('Timing out of bank'));
 const pending=!rows.some(r=>r.dataset==='Bank')&&controls.bankPendingApproved===true;
 const issues=[];if(pending&&parsed.length)issues.push('Do not enter a bank bridge without bank data. Retain alternative sales evidence in the deferral.');if(!rows.some(r=>r.dataset==='Sales'))issues.push('Upload the supported sales register.');if(!rows.some(r=>r.dataset==='Bank')&&!pending)issues.push('Upload the bank control source.');
 if(sum('Non-sales receipt')+sum('Prior debtor collection')>bank+.01)issues.push('Receipt exclusions exceed the imported bank deposits.');
 const source_explanation=String(inputs.source_explanation||'').trim();if(rows.some(r=>r.dataset==='POS')&&Math.abs(etims.gross-pos.gross)>.01&&!source_explanation)issues.push('Explain the eTIMS/POS difference and identify corrective source rows.');
 if(!rows.some(r=>r.dataset==='POS')&&!inputs.pos_not_applicable_reason)issues.push('Upload POS/Z-report data or explain why POS is not applicable.');
 const benchmark=pos.gross>etims.gross?pos:etims,benchmark_gross=benchmark.gross,benchmark_source=etims.gross===pos.gross?'eTIMS and Z / POS report tie':pos.gross>etims.gross?'Z / POS report':'eTIMS';
 const residual=money(adjusted_receipts-benchmark_gross);if(!pending&&Math.abs(residual)>.01&&!parsed.some(x=>x.category==='Other supported adjustment'))issues.push('The banking bridge has an unexplained residual against the higher-gross source benchmark.');
 const other=money(parsed.filter(x=>x.category==='Other supported adjustment').reduce((s,x)=>s+x.amount,0));if(other&&Math.abs(Math.abs(residual)-other)>.01)issues.push('Other supported adjustments must explain the residual exactly.');
 if(!String(inputs.conclusion||'').trim())issues.push('Record the reconciliation conclusion.');
 return {bank_status:pending?'Bank pending':'Imported',etims,pos,bank_deposits:pending?null:bank,benchmark_net:benchmark.net,benchmark_gross,benchmark_source,source_difference_gross:money(pos.gross-etims.gross),adjusted_gross_receipts:pending?null:adjusted_receipts,residual_gross:pending?null:residual,allocations:parsed,issues,source_explanation,pos_not_applicable_reason:String(inputs.pos_not_applicable_reason||''),conclusion:String(inputs.conclusion||''),statement:'The higher of eTIMS and Z / POS gross sales is used as the bank-comparison benchmark only. VAT and ledger amounts come from supported eTIMS data and approved corrections; the ERP never selects the higher amount automatically.'};
}
