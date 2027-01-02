import {logPayrollRead} from './payroll-access-log.ts';
import {fail,uuid,text,choice,date,revision} from './validation.mjs';
import {assertTemplateClient,assertReadFirstClient} from './purchase-upload.mjs';
import {periodTemplateAction} from './period-template-actions.ts';
import {assertSupportedPeriod} from './supported-period.ts';
import {archiveMembers,readSourceSheet} from './source-reader.mjs';
import {isItaxFile} from './itax-workbook.mjs';
import {assertArchiveClient,readArchive} from './itax-archive-rules.mjs';
import {templateInForce} from './template-library-actions.ts';
import {payrollConfirmationGate} from './payroll-confirmation-actions.ts';
import {detectImportProfile,salesTotals,payrollRows,rateKeys} from './import-profiles.mjs';
import {recordedCreditBasis,creditBasisIssue} from './legacy-sales-lock.ts';
import {bankDepositCheck} from './sales-bank-check.mjs';
import {casualWarnings,casualStatus,casualSchemes,CONVERTED,TRUE_CASUAL} from './prefiling-rules.mjs';
import {paperFile,paperFiles} from './paper-evidence.ts';
import {keys,pickRate,payrollFromRules} from './tax-registry.mjs';
import {ownerPayrollIssues} from './owner-payments.mjs';
import {manualPayrollRows,relationshipIssues,MANUAL_BASIS_MIN} from './payroll-lines.mjs';
import {preferredRates,stagingRates} from './testing-rates.mjs';
import {digest} from './improvement-actions.ts';
import {overrideRequested,recordSelfApproval,solePractice} from './self-approval.ts';
const one=(r:any[])=>{if(!r.length)fail(403,'This import is unavailable to your account.');return r[0];};
const day=(v:any)=>v instanceof Date?v.toISOString().slice(0,10):String(v).slice(0,10);
const round=(n:number)=>Math.round((n+Number.EPSILON)*100)/100;
const monthEnd=(ym:string)=>new Date(Date.UTC(Number(ym.slice(0,4)),Number(ym.slice(5,7)),0)).toISOString().slice(0,10);
const nairobiToday=()=>{const p=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Nairobi',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()).map(x=>[x.type,x.value]));return `${p.year}-${p.month}-${p.day}`;};
const reviewer=(a:any)=>['PARTNER','MANAGER','SUPERVISOR'].includes(a.category_code);
// Option A: a tax case may use a submitted sales/payroll summary; approving the case confirms it.
// A submitted replacement hides the confirmed import it replaces so nothing is counted twice.
export function effectiveImports(rows:any[]){const replaced=new Set(rows.filter((r:any)=>r.status==='Submitted').flatMap((r:any)=>r.replaces_ids||[]));return rows.filter((r:any)=>!replaced.has(r.import_id));}
export async function summarySalesRows(tx:any,pid:string,start:string,end:string,{includeSubmitted=false,sourceTypes=['ETIMS','Z_REPORT'],reviewType='Monthly'}:{includeSubmitted?:boolean;sourceTypes?:string[];reviewType?:string}={}){
 // Include submitted replacements while resolving supersession so the older
 // confirmed figures disappear as soon as a replacement is in review. A
 // pending replacement is returned only to a caller that explicitly accepts
 // submitted sources; monthly reconciliation otherwise sees a source gap.
 const resolved=effectiveImports(await tx`select * from erp_private.period_imports where project_id=${pid} and kind='Sales' and status in ('Confirmed','Submitted') and starts_on<=${end} and ends_on>=${start} order by starts_on,import_id`);
 const imports=resolved.filter((s:any)=>(includeSubmitted||s.status==='Confirmed')&&sourceTypes.includes(s.source_type||'ETIMS')&&(reviewType!=='Weekly'||s.coverage_mode==='WEEKLY'&&day(s.starts_on)>=start&&day(s.ends_on)<=end));
 return imports.flatMap((s:any)=>s.payload.groups.filter((g:any)=>{const ym=g.month||day(s.starts_on).slice(0,7);return `${ym}-01`<=end&&monthEnd(ym)>=start;}).map((g:any,i:number)=>{const ym=g.month||day(s.starts_on).slice(0,7),first=`${ym}-01`,last=monthEnd(ym);return {row_id:s.import_id+':'+ym+':'+g.vat_category,import_id:s.import_id,revision:s.revision,source_revision:s.revision,dataset:s.source_type==='Z_REPORT'?'POS':'Sales',source_type:s.source_type||'ETIMS',coverage_mode:s.coverage_mode||'LEGACY',source_row:i+1,normalized:{date:day(s.ends_on),invoice:`${s.source_type==='Z_REPORT'?'Z report':'eTIMS'} summary ${ym} ${g.vat_category}`,amount:g.net,vat:g.vat,vat_category:g.vat_category},decision:'Confirmed',review_details:{activity_id:s.activity_id||null},vat_rate_key:(rateKeys as any)[g.vat_category],reviewed_by:s.reviewed_by,uploaded_by:s.prepared_by,period_start:first,period_end:last,coverage_start:day(s.starts_on),coverage_end:day(s.ends_on),is_period_summary:true};}));
}
async function coverage(tx:any,cid:string,kind:string,sourceType:string,start:string,end:string){
 return await tx`select import_id,project_id,starts_on,ends_on,status,source_type,coverage_mode from erp_private.period_imports where client_id=${cid} and kind=${kind} and source_type=${sourceType} and status not in ('Superseded','Discarded') and starts_on<=${end} and ends_on>=${start} order by starts_on,import_id`;
}
export async function salesSourceCoverage(tx:any,pid:string,start:string,end:string,sourceType:string){
 const dataset=sourceType==='Z_REPORT'?'POS':'Sales',expected=Math.round((Date.parse(end)-Date.parse(start))/86400000)+1;
 const days=Number((await tx`select count(distinct d.day)::int n from erp_private.period_imports i cross join lateral pg_catalog.generate_series(i.starts_on::timestamp,i.ends_on::timestamp,'1 day'::interval) d(day) where i.project_id=${pid} and i.kind='Sales' and i.source_type=${sourceType} and i.status in ('Confirmed','Submitted') and d.day::date between ${start} and ${end} and not exists(select 1 from erp_private.period_imports x where x.status='Submitted' and x.import_id<>i.import_id and x.replaces_ids @> array[i.import_id])`)[0]?.n||0);
 const batch=(await tx`select 1 from erp_private.workbook_batches where project_id=${pid} and dataset=${dataset} and archived_at is null and period_start<=${start} and period_end>=${end} limit 1`).length>0;
 return {complete:days===expected||batch,covered_days:days,required_days:expected,detailed_source:batch};
}
async function replacementSafe(tx:any,ids:string[]){
 if(!ids.length)return;
 const linked=await tx`select j.journal_id,j.status from erp_private.ledger_sources s join erp_private.ledger_journals j using(journal_id) where s.source_kind='Period import' and exists(select 1 from unnest(${tx.array(ids)}::text[]) x(id) where s.source_key=x.id or s.source_key like x.id||':%') and not exists(select 1 from erp_private.ledger_journals v where v.reversal_of=j.journal_id and v.status='Posted')`;
 if(linked.length)fail(409,'A covered summary already has an accounting entry. Complete its reviewed reversal before replacing it; open drafts must be resolved first.');
}
export function classifySalesCoverage(start:string,end:string,today:string,financialPeriods:string[]=[]){
 if(!start||!end||end<start)fail(400,'Choose the reporting period.');
 if(end>today)fail(400,'Sales imports cannot include future dates.');
 const currentMonth=today.slice(0,7),monthStart=`${currentMonth}-01`;
 if(start.slice(0,7)===currentMonth&&end.slice(0,7)===currentMonth){
  if(start===monthStart)return end===monthEnd(currentMonth)?'MONTH_FINAL':'MONTH_TO_DATE';
  const days=Math.round((Date.parse(end)-Date.parse(start))/86400000)+1;
  if(days<=7)return 'WEEKLY';
  fail(400,'For the current month, upload one week at a time or a month-to-date update starting on day 1.');
 }
 if(end<monthStart){
  const fullMonths=start.slice(8,10)==='01'&&end===monthEnd(end.slice(0,7));
  if(fullMonths||financialPeriods.includes(`${start}|${end}`))return 'HISTORICAL';
 }
 fail(400,'Prior-period sales must fully cover complete calendar month(s) or exactly match a client financial year.');
}
async function salesCoverageMode(tx:any,project:any,start:string,end:string){
 const periods=await tx`select starts_on,ends_on from erp_private.ledger_periods where project_id=${project.project_id}`;
 return classifySalesCoverage(start,end,nairobiToday(),periods.map((x:any)=>`${day(x.starts_on)}|${day(x.ends_on)}`));
}
// One import belongs to one business activity. When exactly one activity covers the period it is
// used automatically. With several, a sales import must say which one, or explicitly choose
// "split_later" (Unallocated); leaving it blank is refused so sales are not silently left out of every activity.
export async function importActivity(tx:any,clientId:string,start:string,end:string,requested:any,kind:string='Sales'){
 const acts=await tx`select activity_id,activity_name from erp_private.client_activities where client_id=${clientId} and effective_from<=${end} and (effective_to is null or effective_to>=${start})`;
 if(requested==='split_later')return null;
 if(requested){const id=uuid(requested);if(!acts.some((x:any)=>x.activity_id===id))fail(400,'Choose a business activity of this client that covers the import period.');return id;}
 if(acts.length>1&&kind==='Sales')fail(400,'This client has more than one business activity in this period. Choose the activity these sales belong to, or choose “Split later (Unallocated)”.');
 return acts.length===1?acts[0].activity_id:null;
}
async function prepare(tx:any,a:any,project:any,p:any,storage:any){
 const kind=choice(p.kind,['Sales','Payroll']),start=date(p.starts_on),end=date(p.ends_on);
 if(!start||!end||end<start||Date.parse(end)-Date.parse(start)>366*86400000)fail(400,'Choose the reporting period.');
 await assertSupportedPeriod(tx,project.client_id,start);
 if(kind==='Payroll'&&(start.slice(8)!=='01'||new Date(Date.parse(end)+86400000).toISOString().slice(8,10)!=='01'||start.slice(0,7)!==end.slice(0,7)))fail(400,'Payroll must cover one complete calendar month.');
 const manual=kind==='Payroll'&&p.entry_mode==='Manual';
 const sourceType=kind==='Sales'?choice(p.source_type||'ETIMS',['ETIMS','Z_REPORT']):'PAYROLL';
 const coverageMode=kind==='Sales'?await salesCoverageMode(tx,project,start,end):'PAYROLL_MONTHLY';
 let doc:any=null,control:any=null;const sheets:any[]=[];const available:any[]=[];
 if(manual){doc={document_id:null,sha256:'manual',file_name:'Manual payroll lines'};sheets.push({sheet:{name:'Manual payroll lines'},profile:{id:'MANUAL-v1'}});}
 else{
 doc=one(await tx`select * from erp_private.documents where document_id=${uuid(p.document_id)} and project_id=${project.project_id} and deleted_at is null and archived_at is null for share`);
 if(!['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','text/csv','application/zip'].includes(doc.mime_type))fail(400,'Choose CSV, Excel or ZIP import data.');
 const downloaded=await storage.download(doc.object_key);if(downloaded.error||!downloaded.data)fail(404,'The import source is unavailable.');
 const bytes=new Uint8Array(await downloaded.data.arrayBuffer()),first=await readSourceSheet(bytes,doc.file_name,p.sheet_name||null) ;
 // An iTax ZIP names the taxpayer and has its own control totals: the sales that are saved must add up to them.
 if(kind==='Sales'&&isItaxFile(doc.file_name)){const m=await archiveMembers(bytes,doc.file_name);assertArchiveClient(m.names,(await tx`select kra_pin from erp_private.clients where client_id=${project.client_id}`)[0]?.kra_pin);control=readArchive(m.entries,m.kept);}
 const selection=Array.isArray(p.members)?p.members:p.sheet_name?[p.sheet_name]:null;
 for(const item of first.sheets.filter((s:any)=>!s.unsupported)){
  // Read each selected sheet once. The bounded reader rejects macros and unsafe archives.
  const out=item.name===first.sheet.name?first:await readSourceSheet(bytes,doc.file_name,item.name),profile:any=detectImportProfile(out.sheet);
  if(profile?.id==='INVOICE-HEADERS-v1'&&kind==='Sales')profile.dataset='Sales';
  available.push({name:out.sheet.name,profile:profile?.name||'Review format',kind:profile?.dataset||null,recognised:!!profile?.recognised});
  if(selection&&!selection.includes(out.sheet.name))continue;
  if(profile?.recognised&&profile.dataset===kind&&!(kind==='Sales'&&sourceType==='Z_REPORT'&&!profile.summary))sheets.push({sheet:out.sheet,profile});
  else if(selection?.includes(out.sheet.name)||kind==='Sales'&&/SEC_(B|C|D|D1|E)_/i.test(out.sheet.name))fail(400,'Review the source layout for '+out.sheet.name+'. It cannot be recognised safely.');
 }
 if(!sheets.length){const candidates=available.filter(x=>x.kind===kind&&x.recognised).map(x=>x.name);fail(400,candidates.length?`No ${kind.toLowerCase()} worksheet was selected. Choose: ${candidates.join(', ')}.`:`No recognised ${kind.toLowerCase()} worksheet was found. Check that the approved template and employee worksheet were uploaded.`);}
 if(kind==='Payroll')await assertReadFirstClient(first.sheets,async(name:string)=>(await readSourceSheet(bytes,doc.file_name,name)).sheet,(await tx`select kra_pin from erp_private.clients where client_id=${project.client_id}`)[0]?.kra_pin);
 if(kind==='Payroll'&&sheets.length!==1)fail(400,`More than one payroll worksheet was recognised (${sheets.map(s=>s.sheet.name).join(', ')}). Choose one worksheet and preview again.`);
 }
 let payload:any;
 if(kind==='Sales'){
  if(sheets.some(s=>s.profile.summary)){const pin=(await tx`select kra_pin from erp_private.clients where client_id=${project.client_id}`)[0]?.kra_pin;for(const x of sheets)if(x.profile.summary)assertTemplateClient(x.sheet,x.profile.header_row,pin);}
  payload=salesTotals(sheets,start,end);
  if(control?.sales.lines&&!sheets.some(s=>s.profile.summary)){
   const s=control.sales,net=round(payload.groups.reduce((n:number,g:any)=>n+g.net,0));
   payload.source_control={lines:s.lines,positive:s.positive,credit_lines:s.credit_lines,credits:s.credits,net:s.net,difference:round(net-s.net)};
   if(payload.source_control.difference&&!payload.issues.length)payload.issues.push(`The recognised sales are ${net.toFixed(2)} before VAT, but the iTax file adds up to ${s.net.toFixed(2)}. Check the chosen period and the files in the ZIP.`);
  }
  const recordedBasis=await recordedCreditBasis(tx,project.project_id,start,end),basisIssue=creditBasisIssue(recordedBasis,p.credit_basis);
  if(basisIssue)payload.issues.push(basisIssue);
  if(sheets.some(s=>s.profile.summary)&&!p.credit_basis&&recordedBasis)payload.issues.push('Answer the credit-note question first. It was recorded as “'+recordedBasis+'” when the old sales were replaced.');
  if(sheets.some(s=>s.profile.summary)){
   if(!['After credit notes','Before credit notes'].includes(p.credit_basis))payload.issues.push('Confirm whether the sales totals already include credit notes.');
   const fileNet=sheets.some(s=>s.profile.column_map.credit_net),fileVat=sheets.some(s=>s.profile.column_map.credit_vat),explicitCredits=fileNet||fileVat;
   if(explicitCredits&&(!fileNet||!fileVat))payload.issues.push('Provide both Credit notes net and Credit notes VAT columns, or use the separate credit reductions.');
   const multipleMonths=new Set(payload.groups.map((g:any)=>g.month)).size>1;
   if(p.credit_basis==='Before credit notes'&&multipleMonths&&!explicitCredits)payload.issues.push('For multiple months, put Credit notes net and Credit notes VAT on each month/category row. A single manual reduction cannot be allocated across months.');
   for(const g of payload.groups){
    const monthStart=`${g.month}-01`,monthLast=monthEnd(g.month);
    if(coverageMode==='HISTORICAL'&&(monthStart<start||monthLast>end))payload.issues.push(`Category totals for ${g.month} cover a partial month. Use detailed dated eTIMS lines for a partial financial year.`);
    if(g.generic_credits&&Math.abs(g.generic_credits-g.file_credit_net-g.file_credit_vat)>.01)payload.issues.push(`Credits do not equal Credit notes net plus Credit notes VAT for ${g.month} / ${g.vat_category}.`);
    if(p.credit_basis==='Before credit notes'){
     if(multipleMonths&&!explicitCredits)continue;
     const entry=(p.credits||{})[g.vat_category],net=fileNet?g.file_credit_net:entry?.net,vat=fileVat?g.file_credit_vat:entry?.vat;
     if(net==null||vat==null||![net,vat].every(v=>Number.isFinite(Number(v))&&Number(v)>=0)){payload.issues.push(`Enter credit-note net and VAT for ${g.month} / ${g.vat_category}.`);continue;}
     if(fileNet&&Number(entry?.net||0)!==0||fileVat&&Number(entry?.vat||0)!==0)payload.issues.push('Do not enter a second manual reduction when credit notes are supplied in the template.');
     g.credit_net=round(Number(net));g.credit_vat=round(Number(vat));
     if(['0%','Exempt'].includes(g.vat_category)&&g.credit_vat)payload.issues.push('Zero-rated / exempt credits cannot reduce VAT.');
     if(g.credit_net>g.net||g.credit_vat>g.vat){payload.issues.push(`Credit-note reductions exceed the sales totals for ${g.month} / ${g.vat_category}.`);continue;}
     g.net=round(g.net-g.credit_net);g.vat=round(g.vat-g.credit_vat);g.gross=round(g.net+g.vat);
   }
   }
   payload.original_credit_basis=p.credit_basis;
  }
  if(sourceType==='Z_REPORT'&&sheets.some(s=>!s.profile.summary))payload.issues.push('Z report imports must use the sales category totals template, not invoice detail.');
  payload.source_type=sourceType;payload.coverage_mode=coverageMode;
 }else{
  const source:any=manual?manualPayrollRows(p.manual_lines):payrollRows(sheets[0].sheet,sheets[0].profile),availableRules=stagingRates(await tx`select * from erp_private.tax_rates where status in('Approved','Testing') and deleted_at is null`,typeof Deno==='undefined'?'https://yfjiculexbzpkvtapudk.supabase.co':Deno.env.get('SUPABASE_URL')||''),rules:any={};
  payload={...source,employees:[],calculated:[],differences:[],rules:[],totals:{}};
  // Owners and partners are paid through Drawings, never payroll (sole proprietor and partnership clients).
  const owner=(await tx`select legal_entity_type,kra_pin from erp_private.clients where client_id=${project.client_id}`)[0],partners=owner?.legal_entity_type==='Partnership'?await tx`select partner_name,partner_pin from erp_private.partner_interests where client_id=${project.client_id} and effective_from<=${end}::date and effective_to>=${start}::date`:[];
  payload.issues.push(...ownerPayrollIssues({entityType:owner?.legal_entity_type||'',clientPin:owner?.kra_pin||'',partners,rows:source.rows}));
  if(manual){
   const basis=String(p.manual_basis||'').trim();
   if(basis.length<MANUAL_BASIS_MIN)payload.issues.push('Say why the payroll is typed in instead of imported from a file (at least 10 characters).');
   payload.issues.push(...relationshipIssues({entityType:owner?.legal_entity_type||'',lines:source.rows}));
   payload.manual={basis:basis.slice(0,1000),line_count:source.rows.length};
  }
  for(const key of keys.PAYE){try{rules[key]=pickRate(preferredRates(availableRules,key,start,end),key,start,end);payload.rules.push(rules[key]);}catch(e){payload.issues.push((e as Error).message);}}
  // A casual worker's status decides the deductions: from the days worked, the expected length of the work, the earlier months and the staff's own choice.
  if(source.rows.some((r:any)=>r.employment_type==='Casual')){
   const month=start.slice(0,7),history=new Map<string,any>();
   for(const x of await tx`select e->>'employee_id' id,to_char(i.starts_on,'YYYY-MM') m,max(e->>'work_from') wf,max(e->>'work_to') wt,(date_trunc('month',i.starts_on)=(${start}::date-interval '1 month')) prev,max(i.ends_on)::text ends,bool_or(e->>'casual_status'=${CONVERTED}) converted from erp_private.period_imports i,jsonb_array_elements(coalesce(i.payload->'employees','[]'::jsonb)) e where i.client_id=${project.client_id} and i.kind='Payroll' and i.status in('Submitted','Confirmed') and i.starts_on<${start}::date and i.starts_on>=${start}::date-interval '12 months' and e->>'employment_type'='Casual' and coalesce(e->>'employee_id','')<>'' group by 1,2,i.starts_on order by 2`){const h=history.get(x.id)||{months:[],converted:null,from:null};if(x.prev&&x.wf&&(!x.wt||x.wt>=x.ends))h.from=x.wf;h.months.push(x.m);if(x.converted&&!h.converted)h.converted=x.m;history.set(x.id,h);}
   for(const r of source.rows)if(r.employment_type==='Casual')r.casual=casualStatus(r,month,history);
   const decisions=await casualDecisions(tx,project.client_id),open:any[]=[];
   for(const r of source.rows)if(r.employment_type==='Casual'){r.casual.schemes=casualSchemes(r,start,decisions);if(r.casual.schemes.needed.length)open.push(r);}
   if(open.length){payload.issues.push(`${open.length} casual worker${open.length===1?' needs':'s need'} a Manager's decision on ${[...new Set(open.flatMap((r:any)=>r.casual.schemes.needed))].join(' and ')} first. A Manager or Partner opens Casual workers: NSSF and SHIF on this page. One decision can cover every casual worker of the client.`);payload.casual_open=open.map((r:any)=>({employee_id:r.employee_id,name:r.name,schemes:r.casual.schemes.needed}));}
  }
  for(const r of source.rows){
   // Residence: the file's own column wins; then the staff member's choice for the row; a Kenyan national ID (7 or 8 digits) is assumed Resident
   // once the preparer confirms the assumption; anything else (passport, alien ID, no ID) has to be chosen by hand.
   const chosen=p.residency_choices?.[String(r.source_row)],nationalId=/^\d{7,8}$/.test(String(r.employee_id||'').replace(/\s+/g,''));
   let resident:boolean|null,basis:string;
   if(r.resident!=null){resident=r.resident;basis='Stated in the file';}
   else if(chosen==='Resident'||chosen==='Non-resident'){resident=chosen==='Resident';basis='Chosen by staff';}
   else if(nationalId){resident=true;basis='Assumed Resident from national ID';if(p.residents_confirmed!==true)payload.issues.push(`Row ${r.source_row}: ${r.name} is assumed Resident from the national ID. Tick the residence confirmation to accept, or choose Non-resident for this employee.`);}
   else{resident=null;basis='Needs choice';payload.issues.push(`Row ${r.source_row}: choose Resident or Non-resident for ${r.name}. The ID is not a Kenyan national ID (a passport, alien ID or blank), so the ERP does not assume.`);}
   if(r.insurance_relief>0)payload.issues.push(`Row ${r.source_row}: insurance relief needs a supported premium in the payroll tax computation.`);
   const e:any={name:r.name,pin:r.pin,employee_id:r.employee_id,gross:r.gross,taxable_benefits:r.benefits||0,...(r.quarters?{quarters:r.quarters,quarters_type:r.quarters_type||''}:{}),resident:resident===true,residency_basis:basis,source_row:r.source_row,employment_type:r.employment_type,phone:r.phone,date_paid:r.date_paid,...(r.employment_type==='Casual'?{days_worked:r.days_worked??null,daily_rate:r.daily_rate??null,expected_days:r.expected_days??null,work_from:r.casual.from,work_to:r.work_to||null,casual_status:r.casual.status,casual_reason:r.casual.reason,casual_review:r.casual.review?r.casual.risk:null,nssf_applies:r.casual.schemes.nssf,shif_applies:r.casual.schemes.shif}:{}),other_pension:r.other_pension||0,postretirement_medical:r.postretirement_medical||0,mortgage_interest:r.mortgage_interest||0,source_paye:r.paye??0,evidence_reference:r.manual?r.evidence_reference:doc.file_name,...(r.manual?{relationship:r.relationship,approval_reference:r.approval_reference,related_basis:r.related_basis,manual:true}:{})};
   payload.employees.push(e);
   if(r.issues.length||resident===null||Object.keys(rules).length!==keys.PAYE.length)continue;
   try{const c:any=payrollFromRules({employees:[e]},rules).employees[0];c.net_pay=round(c.net_before_other_deductions-(r.other_deductions||0));c.other_deductions=r.other_deductions||0;c.source_row=r.source_row;payload.calculated.push(c);
    if(!r.manual)for(const [s,k] of [['gross','gross'],['taxable','taxable'],['gross_tax','gross_tax'],['personal_relief','personal_relief'],['paye','paye'],['employee_nssf','employee_nssf'],['employee_ahl','employee_ahl'],['shif','shif'],['net','net_pay']].filter(([s])=>r.employment_type!=='Casual'||['gross','employee_ahl','paye','net'].includes(s)||(s==='employee_nssf'?r.casual.schemes.nssf:s==='shif'?r.casual.schemes.shif:r.casual.status===CONVERTED)))if(r[s]==null){if(r.employment_type!=='Casual'||r.casual.status===CONVERTED||['gross','employee_ahl'].includes(s))payload.differences.push({row:r.source_row,field:s,source:null,calculated:c[k],difference:null});}else if(Math.abs(Number(r[s])-c[k])>.011)payload.differences.push({row:r.source_row,field:s,source:r[s],calculated:c[k],difference:round(c[k]-r[s])});
   }catch(e){payload.issues.push(`Row ${r.source_row}: ${(e as Error).message}`);}
  }
  // Casuals: the signed sheets are already signed, so the ERP links the scan, or the paper file the preparer has seen, and checks the register details are present.
  const casuals=source.rows.filter((r:any)=>r.employment_type==='Casual');
  if(casuals.length){
   for(const r of casuals)if(r.date_paid&&(r.date_paid<start||r.date_paid>end))payload.issues.push(`Row ${r.source_row}: the date paid ${r.date_paid} is outside the payroll month.`);
   const signed=p.signed_document_id?(await tx`select document_id,file_name,sha256 from erp_private.documents where document_id=${uuid(p.signed_document_id)} and project_id=${project.project_id} and deleted_at is null and archived_at is null`)[0]:null;
   const paper=await paperFile(tx,a,p,project.client_id);
   if(!signed&&!paper)payload.issues.push(`${casuals.length} casual${casuals.length===1?'':'s'} in this file. Choose the signed casual wage sheet (the scanned, signed document) that supports them, or the paper file that holds it.`);
   payload.casual={count:casuals.length,document_id:signed?.document_id||null,file_name:signed?.file_name||null,sha256:signed?.sha256||null,...(paper?{paper}:{}),warnings:casualWarnings(casuals),reclassified:casuals.filter((r:any)=>r.casual?.isNew&&r.casual.status===CONVERTED).map((r:any)=>({employee_id:r.employee_id,name:r.name,basis:r.casual.reason})),statutory:'Housing levy (worker and employer) and the NITA levy (employer) for every casual worker; PAYE when the pay is taxable; NSSF and SHIF once the work has become a term contract, and for a true casual as the Manager decided'};
  }
  // Rounding: a tax or deduction amount within KES 1 of the file is a rounding difference, not a mistake, while the month's rounding on amounts
  // payable to KRA, NSSF, SHA and the housing levy stays within the Partner-set cap. Gross pay is never tolerated.
  const cap=Number((await tx`select monthly_cap_kes from erp_private.payroll_tolerance`)[0]?.monthly_cap_kes??50),perEmployee=1,payable=['paye','employee_nssf','employee_ahl','shif'];
  const small=(d:any)=>d.source!=null&&d.field!=='gross'&&Math.abs(d.difference)<=perEmployee+.0001,rounding=payload.differences.filter(small);
  const used=round(rounding.filter((d:any)=>payable.includes(d.field)).reduce((n:number,d:any)=>n+Math.abs(d.difference),0)),within=used<=cap+.0001;
  payload.tolerance={per_employee:perEmployee,monthly_cap:cap,used,within,small:rounding.length,applied:within?rounding.length:0};
  if(within&&rounding.length){payload.rounding=rounding;payload.differences=payload.differences.filter((d:any)=>!small(d));}else payload.rounding=[];
  payload.residency={stated:payload.employees.filter((e:any)=>e.residency_basis==='Stated in the file').length,assumed:payload.employees.filter((e:any)=>e.residency_basis==='Assumed Resident from national ID').length,chosen:payload.employees.filter((e:any)=>e.residency_basis==='Chosen by staff').length,needs_choice:payload.employees.filter((e:any)=>e.residency_basis==='Needs choice').length};
  payload.testing=payload.rules.some((r:any)=>r.approval_scope==='Testing');
  for(const key of ['gross','taxable','gross_tax','paye','shif','employee_nssf','employee_ahl','employer_nssf','employer_ahl','nita','net_pay','other_deductions'])payload.totals[key]=round(payload.calculated.reduce((n:number,c:any)=>n+Number(c[key]||0),0));
  payload.totals.employee_pension=round(payload.employees.reduce((n:number,e:any)=>n+Number(e.other_pension||0),0));
  payload.source_count=source.rows.length;
 }
 const members=sheets.map(s=>({name:s.sheet.name,profile:s.profile.id})),hash=await digest({sha:doc.sha256,entry:manual?'Manual':'File',manual_basis:manual?String(p.manual_basis||'').trim():null,kind,sourceType,coverageMode,start,end,members,credit_basis:p.credit_basis,credits:p.credits,residents_confirmed:p.residents_confirmed,residency_choices:p.residency_choices||null,signed_document_id:p.signed_document_id||null,...(p.paper_file_id?{paper_file_id:p.paper_file_id}:{}),payload});
 if(doc.document_id)await tx`insert into erp_private.document_access_events(document_id,actor_auth_id,action) values(${doc.document_id},${a.auth_user_id},'DOWNLOAD')`;
 let bank_check:any=null;
 if(kind==='Sales'){
  const gross=payload.groups.reduce((n:number,g:any)=>n+(Number(g.net)||0)+(Number(g.vat)||0),0);
  const dep=(await tx`select count(*)::int n,coalesce(sum(case when r.normalized->>'credit' ~ '^-?[0-9]+(\\.[0-9]+)?$' then (r.normalized->>'credit')::numeric else 0 end),0) total from erp_private.workbook_rows r join erp_private.workbook_batches b using(batch_id) where r.client_id=${project.client_id} and r.dataset='Bank' and b.archived_at is null and not r.is_split_parent and r.normalized->>'date'>=${start} and r.normalized->>'date'<=${end}`)[0];
  bank_check=bankDepositCheck({salesGross:gross,deposits:Number(dep.total),depositRows:dep.n>0});
 }
 return {kind,entry_mode:manual?'Manual':'File',source_type:sourceType,coverage_mode:coverageMode,starts_on:start,ends_on:end,document_id:doc.document_id,payload,source_hash:hash,source_members:members,available,bank_check,overlaps:await coverage(tx,project.client_id,kind,sourceType,start,end)};
}
const casualDecisions=(tx:any,clientId:string)=>tx`select d.decision_id,d.scheme,d.decision,d.worker_ids,d.left_out,d.covers_new,d.scope,d.effective_from::text,d.effective_to::text,d.confirmation_ref,d.confirmation_date::text,d.note,d.decided_at,erp_private.staff_name(d.decided_by) decided_by_name from erp_private.casual_statutory_decisions d where d.client_id=${clientId}::uuid order by d.decided_at desc limit 500`;
const yearStart=(v:any)=>{const y=String(v||new Date(Date.now()+3*3600000).getUTCFullYear());if(!/^20\d\d$/.test(y))fail(400,'Choose the year.');return y+'-01-01';};
// The casual workers of a client in one year, from its payroll summaries and its payroll register, each with the state of NSSF and SHIF.
async function casualRegister(tx:any,clientId:string,from:string){
 const to=from.slice(0,4)+'-12-31',decisions=await casualDecisions(tx,clientId);
 const paid=await tx`select e->>'employee_id' employee_id,max(e->>'name') "name",count(distinct i.starts_on)::int months,max(to_char(i.starts_on,'YYYY-MM')) last_month,(array_agg(e->>'casual_status' order by i.starts_on desc))[1] status,(array_agg(e->>'casual_review' order by i.starts_on desc))[1] review from erp_private.period_imports i,jsonb_array_elements(coalesce(i.payload->'employees','[]'::jsonb)) e where i.client_id=${clientId}::uuid and i.kind='Payroll' and i.status not in('Discarded','Superseded') and i.starts_on between ${from}::date and ${to}::date and e->>'employment_type'='Casual' and coalesce(e->>'employee_id','')<>'' group by 1`;
 const listed=await tx`select national_id employee_id,name,0 months,null::text last_month,null::text status,null::text review from erp_private.client_payroll_people where client_id=${clientId}::uuid and employment_type='Casual' and coalesce(national_id,'')<>''`;
 const by=new Map<string,any>();for(const w of [...listed,...paid])by.set(String(w.employee_id).trim(),{...w,employee_id:String(w.employee_id).trim()});
 return [...by.values()].map((w:any)=>{const status=w.status||TRUE_CASUAL,s:any=casualSchemes({...w,casual:{status}},w.last_month?w.last_month+'-01':from,decisions);return {...w,status,nssf:s.nssf===null?'Decision required':s.nssf?'Applied':'Exempt, confirmed',shif:s.shif===null?'Decision required':s.shif?'Applied':'Exempt, confirmed'};}).sort((x:any,y:any)=>String(x.name).localeCompare(String(y.name)));
}
function cleanNote(v:any){return String(v||'').trim();}
// Confirms a submitted period import. Used by the stand-alone review (tax-only use) and by
// Gate B: posting the journal built from a submitted import confirms that import in the same action.
export async function confirmPeriodImport(tx:any,a:any,project:any,r:any,note:any,{exceptCaseId=null,selfReason=''}:{exceptCaseId?:string|null,selfReason?:string}={}){
 const pid=project.project_id;
 if(r.status!=='Submitted')fail(409,'Only a submitted import can be confirmed.');
 // Before 29 December 2026 casual workers were charged housing levy only. Such a summary is calculated again before it is confirmed.
 if(r.kind==='Payroll'&&(r.payload?.employees||[]).some((e:any)=>e.employment_type==='Casual'&&(!e.casual_status||e.nssf_applies==null||e.shif_applies==null)))fail(409,'This payroll was calculated before the rule for casual workers changed. Return it, record the NSSF and SHIF decision, and import it again.');
 const own=r.prepared_by===a.staff_id;
 if((own&&!selfReason)||!reviewer(a))fail(403,'A different Supervisor, Manager or Partner must review the source summary.');
 await tx`select pg_advisory_xact_lock(hashtextextended(${pid+':tax'},0))`;
 const open=exceptCaseId
  ?!(await tx`select 1 from erp_private.tax_cases c where c.project_id=${pid} and c.case_id<>${exceptCaseId} and c.status in ('Submitted','Locked','Filed') and c.starts_on<=${r.ends_on} and c.ends_on>=${r.starts_on} union all select 1 from erp_private.sales_reconciliations x where x.project_id=${pid} and x.review_type='Monthly' and x.status in ('Submitted','Locked') and x.starts_on<=${r.ends_on} and x.ends_on>=${r.starts_on} limit 1`).length
  :(await tx`select erp_private.tax_period_open(${pid}::uuid,${r.starts_on}::date,${r.ends_on}::date) open`)[0].open;
 if(!open)fail(409,'The tax period is submitted or locked.');
 const overlaps=(await coverage(tx,project.client_id,r.kind,r.source_type||'PAYROLL',day(r.starts_on),day(r.ends_on))).filter((o:any)=>o.import_id!==r.import_id);
 if(overlaps.length!==r.replaces_ids.length||overlaps.some((o:any)=>!r.replaces_ids.includes(o.import_id)))fail(409,'Period coverage changed. Create a fresh replacement.');
 await replacementSafe(tx,r.replaces_ids);
 await tx`select set_config('erp.period_import_replacement','confirmed',true)`;
 if(r.replaces_ids.length)await tx`update erp_private.period_imports set status='Superseded' where import_id=any(${tx.array(r.replaces_ids)}::uuid[])`;
 // Only the Partner of a declared sole practice confirms their own summary; the database refuses anyone else.
 const selfOverride:string|null=own?await recordSelfApproval(tx,a,'period_imports',r.import_id,selfReason):null;
 await tx`update erp_private.period_imports set status='Confirmed',reviewed_by=${a.staff_id},review_note=${text(note,4000)},self_approval_override_id=${selfOverride} where import_id=${r.import_id}`;
 await tx`update erp_private.import_amendments set status='Complete',completed_by=${a.staff_id},completed_at=now() where replacement_import_id=${r.import_id} and status='Replacement saved'`;
}
export async function periodImportAction(tx:any,a:any,p:any,storage:any){
 if(!String(p.action).startsWith('period_import_'))return undefined;
 if(a.category_code==='INTERN')fail(403,'Assigned accounting staff are required.');
 const pid=uuid(p.project_id),project=one(await tx`select * from erp_private.projects where project_id=${pid} and deleted_at is null`);
 if(p.action==='period_import_list')return {payroll_cap:Number((await tx`select monthly_cap_kes from erp_private.payroll_tolerance`)[0]?.monthly_cap_kes??50),activities:await tx`select activity_id,activity_name,pack_code,effective_from,effective_to from erp_private.client_activities where client_id=${project.client_id} order by activity_name`,imports:await tx`select i.import_id,i.kind,i.entry_mode,i.source_type,i.coverage_mode,i.starts_on,i.ends_on,i.status,i.prepared_by,i.reviewed_by,i.revision,i.created_at,i.activity_id,a.activity_name from erp_private.period_imports i left join erp_private.client_activities a using(activity_id) where i.project_id=${pid} order by i.created_at desc limit 500`,signed_documents:await tx`select document_id,file_name from erp_private.documents where project_id=${pid} and deleted_at is null and archived_at is null and mime_type in ('application/pdf','image/jpeg','image/png') order by uploaded_at desc limit 200`,paper_files:await paperFiles(tx,project.client_id),documents:await tx`select document_id,file_name from erp_private.documents where project_id=${pid} and deleted_at is null and archived_at is null and mime_type in ('text/csv','application/zip','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet') order by uploaded_at desc`,periods:await tx`select period_id,starts_on,ends_on from erp_private.ledger_periods where project_id=${pid} and status='Open'`};
 if(p.action==='period_import_casual_read')return {workers:await casualRegister(tx,project.client_id,yearStart(p.year)),decisions:await casualDecisions(tx,project.client_id),can_decide:['PARTNER','MANAGER'].includes(a.category_code),year:yearStart(p.year).slice(0,4),documents:await tx`select document_id,file_name from erp_private.documents where project_id=${pid} and deleted_at is null and archived_at is null and mime_type='application/pdf' order by uploaded_at desc limit 200`};
 if(p.action==='period_import_casual_decide'){
  // One decision for many casual workers of the client, for one calendar year. The database checks the same rules again.
  if(!['PARTNER','MANAGER'].includes(a.category_code))fail(403,'A Manager or Partner decides NSSF and SHIF for casual workers.');
  const scheme=choice(p.scheme,['NSSF','SHIF','Both']),decision=choice(p.decision,['Apply','Exempt']),from=yearStart(p.year),to=from.slice(0,4)+'-12-31',note=text(p.note||'',1000,false).trim(),coversNew=p.covers_new===true;
  const ids=[...new Set((Array.isArray(p.worker_ids)?p.worker_ids:[]).map((x:any)=>String(x).trim()).filter(Boolean))] as string[],ref=text(p.confirmation_ref||'',300,false).trim()||null,scope=text(p.scope||'',300,false).trim()||null,on=p.confirmation_date?date(p.confirmation_date):null,doc=p.document_id?uuid(p.document_id):null;
  if(ids.length>500)fail(400,'Decide for up to 500 workers at a time.');if(!ids.length&&!coversNew)fail(400,'Tick the casual workers this decision covers.');if(note.length<10)fail(400,'Write the reason for the decision (at least 10 characters).');
  if(decision==='Exempt'&&(!ref||ref.length<5||!on||!doc||!scope||scope.length<5))fail(400,'An exemption needs the written confirmation from NSSF or the Social Health Authority: its reference, date, scope and the PDF file.');
  const left=(await casualRegister(tx,project.client_id,from)).map((w:any)=>w.employee_id).filter((x:string)=>!ids.includes(x)),pay=decision==='Exempt';
  for(const s of scheme==='Both'?['NSSF','SHIF']:[scheme]){
   const [d]=await tx`insert into erp_private.casual_statutory_decisions(client_id,project_id,scheme,decision,worker_ids,left_out,covers_new,scope,effective_from,effective_to,confirmation_ref,confirmation_date,document_id,note,decided_by) values(${project.client_id},${pid},${s},${decision},${tx.array(ids)}::text[],${tx.array(left)}::text[],${coversNew},${pay?scope:null},${from},${to},${pay?ref:null},${pay?on:null},${pay?doc:null},${note},${a.staff_id}) returning decision_id`;
   await tx`insert into erp_private.audit_events(actor_auth_id,database_role,table_name,action,record_key,after_values) values(${a.auth_user_id},current_user,'casual_statutory_decisions','CASUAL_BULK_DECISION_RECORDED',${d.decision_id},${tx.json({client_id:project.client_id,year:from.slice(0,4),scheme:s,decision,count:ids.length,covers_new:coversNew,reason:note})})`;
   if(ids.length)await tx`insert into erp_private.audit_events(actor_auth_id,database_role,table_name,action,record_key,after_values) select ${a.auth_user_id},current_user,'casual_statutory_decisions','CASUAL_DECISION_APPLIED',${d.decision_id},jsonb_build_object('worker',x,'scheme',${s}::text,'decision',${decision}::text) from unnest(${tx.array(ids)}::text[]) x`;
  }
  return {ok:true};
 }
 if(p.action==='period_import_template')return await periodTemplateAction(tx,a,project,p);
 if(p.action==='period_import_tolerance'){
  if(a.category_code!=='PARTNER')fail(403,'Only a Partner can change the payroll rounding cap.');
  const cap=Number(p.monthly_cap_kes),why=text(p.reason||'',500,false).trim();
  if(!Number.isFinite(cap)||cap<0||cap>1000)fail(400,'The cap must be between KES 0 and KES 1,000.');if(why.length<10)fail(400,'Give the reason for the change (at least 10 characters).');
  const before=(await tx`select monthly_cap_kes from erp_private.payroll_tolerance`)[0];
  const done=await tx`update erp_private.payroll_tolerance set monthly_cap_kes=${Math.round(cap*100)/100},reason=${why},updated_by=${a.staff_id},updated_at=now() where singleton returning monthly_cap_kes`;
  if(!done.length)fail(403,'The cap could not be changed.');
  await tx`insert into erp_private.audit_events(actor_auth_id,database_role,table_name,action,record_key,before_values,after_values) values(${a.auth_user_id},current_user,'payroll_tolerance','PAYROLL_ROUNDING_CAP_CHANGED',${pid},${tx.json({monthly_cap_kes:before?.monthly_cap_kes})},${tx.json({monthly_cap_kes:cap,reason:why})})`;
  return {ok:true,monthly_cap_kes:Number(done[0].monthly_cap_kes)};
 }
 if(p.action==='period_import_read'){const record=one(await tx`select * from erp_private.period_imports where import_id=${uuid(p.import_id)} and project_id=${pid}`);if(record.kind==='Payroll')await logPayrollRead(tx,a,{client_id:project.client_id,project_id:pid,import_id:record.import_id,surface:'Payroll run'});return {record,sole_practice:await solePractice(tx,pid)};}
 if(project.status==='Archived')fail(400,'Archived projects retain read-only accounting history.');
 if(p.action==='period_import_preview')return await prepare(tx,a,project,p,storage);
 if(p.action==='period_import_save'){
  if(p.confirmed_client_id!==project.client_id)fail(400,'Confirm the legal client before importing.');
  await tx`select pg_advisory_xact_lock(hashtextextended(${project.client_id+':period-import'},0))`;
  const x=await prepare(tx,a,project,p,storage);
  const existing=(await tx`select import_id from erp_private.period_imports where project_id=${pid} and source_hash=${x.source_hash} and status<>'Discarded'`)[0];if(existing)return {...existing,reused:true};
  if(x.source_hash!==p.preview_hash)fail(409,'The source or calculations changed. Preview and confirm again.');
  if(x.payload.issues.length)fail(400,'Resolve the displayed import exceptions before confirming.');
  if(x.kind==='Payroll'&&p.use_calculated!==true)fail(400,'Review the source and ERP calculations, then confirm the displayed ERP calculations before saving.');
  const reasons:any={};
  if(x.kind==='Payroll'){
   for(const [k,v] of Object.entries(p.difference_reasons||{}))if(typeof v==='string'&&v.trim().length>=5)reasons[String(k).slice(0,40)]=v.trim().slice(0,500);
   const uncovered=x.payload.differences.filter((d:any)=>d.source==null||!reasons[d.row+':'+d.field]);
   if(uncovered.length&&cleanNote(p.notes).length<10)fail(400,uncovered.some((d:any)=>d.source==null)?'The file has missing amounts. Add a short note explaining them before saving.':'Give a reason for each payroll difference (at least 5 characters), or add a short note covering them, before saving.');
   x.payload.review_attestations={use_calculated_confirmed:true,source_comparison_reviewed:true,difference_reasons:reasons,
    ...(x.payload.residency.assumed?{residency_assumed:{confirmed:true,employees:x.payload.residency.assumed,confirmed_by:a.staff_id,confirmed_at:new Date().toISOString()}}:{})};
  }
  if(!(await tx`select erp_private.tax_period_open(${pid}::uuid,${x.starts_on}::date,${x.ends_on}::date) open`)[0].open)fail(409,'Return submitted tax work before replacing its inputs. Locked tax periods require a controlled amendment.');
  const sourceDataset=x.source_type==='Z_REPORT'?'POS':'Sales';
  if(x.kind==='Sales'&&(await tx`select r.row_id from erp_private.workbook_rows r join erp_private.workbook_batches b using(batch_id) where r.client_id=${project.client_id} and r.dataset=${sourceDataset} and b.archived_at is null and b.period_start<=${x.ends_on} and b.period_end>=${x.starts_on} limit 1`).length)fail(409,'This period already has old invoice-based sales from the same source. Use “Replace old sales” on the sales import screen to reverse and archive them first, then add the category totals.');
  const ids=Array.isArray(p.replaces_ids)?p.replaces_ids.map(uuid):[];
  if(x.kind==='Payroll'&&x.payload.residency.assumed)await tx`insert into erp_private.audit_events(actor_auth_id,database_role,table_name,action,record_key,after_values) values(${a.auth_user_id},current_user,'period_imports','PAYROLL_RESIDENCY_ASSUMED',${pid},${tx.json({employees:x.payload.residency.assumed,period:x.starts_on})})`;
  if(x.overlaps.some((o:any)=>o.project_id!==pid||day(o.starts_on)<x.starts_on||day(o.ends_on)>x.ends_on))fail(409,'The new summary must fully cover the periods it replaces in this project. Partial overlaps are not added.');
  if(ids.length!==x.overlaps.length||x.overlaps.some((o:any)=>!ids.includes(o.import_id)))fail(409,'Explicitly confirm replacement of every overlapping summary.');
  await replacementSafe(tx,ids);
  // A confirmed summary is only replaced through an approved amendment whose reversals are posted.
  const confirmedIds=ids.length?(await tx`select import_id from erp_private.period_imports where import_id=any(${tx.array(ids)}::uuid[]) and status='Confirmed'`).map((r:any)=>r.import_id):[];
  const amendments=confirmedIds.length?await tx`select amendment_id,import_id,status,outcome from erp_private.import_amendments where import_id=any(${tx.array(confirmedIds)}::uuid[]) and status in ('Ready','Replacement saved')`:[];
  for(const cid of confirmedIds){const am=amendments.find((m:any)=>m.import_id===cid&&m.status==='Ready'&&m.outcome==='Replace');if(!am)fail(409,'A confirmed summary can only be replaced after an approved amendment. Open the confirmed summary and choose “Amend this period”.');}
  const activityId=await importActivity(tx,project.client_id,x.starts_on,x.ends_on,p.activity_id,x.kind);
  const saved=one(await tx`insert into erp_private.period_imports(project_id,client_id,document_id,entry_mode,kind,source_type,coverage_mode,starts_on,ends_on,payload,source_hash,source_members,replaces_ids,prepared_by,activity_id,notes,template_id) values(${pid},${project.client_id},${x.document_id},${x.entry_mode},${x.kind},${x.source_type},${x.coverage_mode},${x.starts_on},${x.ends_on},${tx.json(x.payload)},${x.source_hash},${tx.json(x.source_members)},${tx.array(ids)}::uuid[],${a.staff_id},${activityId},${text(p.notes||'',4000,false)},${await templateInForce(tx,x.kind==='Sales'?'SALES':x.kind==='Payroll'?'PAYROLL':null,x.starts_on)}) returning import_id`);
  // Version 3.0: a month loaded with housing levy only and imported again under the rule of 29 December 2026 is written down.
  if(x.kind==='Payroll'&&x.payload.casual){const old=await tx`select i.import_id,i.status from erp_private.period_imports i where i.client_id=${project.client_id} and i.kind='Payroll' and i.starts_on=${x.starts_on}::date and i.import_id<>${saved.import_id} and exists(select 1 from jsonb_array_elements(coalesce(i.payload->'employees','[]'::jsonb)) e where e->>'employment_type'='Casual' and e->>'casual_status' is null)`;
   if(old.length)await tx`insert into erp_private.audit_events(actor_auth_id,database_role,table_name,action,record_key,after_values) values(${a.auth_user_id},current_user,'period_imports','PAYROLL_REIMPORTED_UNDER_NEW_CASUAL_RULE',${saved.import_id},${tx.json({period:x.starts_on,earlier:old})})`;}
  if(x.payload.casual?.reclassified?.length)await tx`insert into erp_private.audit_events(actor_auth_id,database_role,table_name,action,record_key,after_values) values(${a.auth_user_id},current_user,'period_imports','CASUAL_STATUTORY_RECLASSIFIED',${saved.import_id},${tx.json({period:x.starts_on,workers:x.payload.casual.reclassified})})`;
  for(const am of amendments.filter((m:any)=>m.status==='Ready'))await tx`update erp_private.import_amendments set status='Replacement saved',replacement_import_id=${saved.import_id} where amendment_id=${am.amendment_id} and status='Ready'`;
  return saved;
 }
 await tx`select pg_advisory_xact_lock(hashtextextended(${project.client_id+':period-import'},0))`;
 const r=one(await tx`select * from erp_private.period_imports where import_id=${uuid(p.import_id)} and project_id=${pid} for update`);
 if(String(r.revision)!==revision(p.revision))fail(409,'The import changed. Refresh first.');
 if(p.action==='period_import_discard'){
  // A mistaken summary can be dropped while nobody has relied on it. The record stays (status Discarded) with who, when and why.
  const mayDiscard=r.prepared_by===a.staff_id||['PARTNER','MANAGER'].includes(a.category_code);
  if(!mayDiscard)fail(403,'Only the person who prepared this summary, a Manager or a Partner can discard it.');
  if(!['Draft','Returned'].includes(r.status))fail(409,r.status==='Discarded'?'This summary was already discarded.':r.status==='Submitted'?'Withdraw this summary from review first, then discard it.':'A confirmed summary cannot be discarded. A Partner or Manager corrects it with a replacement.');
  const why=text(p.reason||'',1000,false).trim();if(why.length<5)fail(400,'Say why this summary is being discarded (at least 5 characters).');
  if((await tx`select 1 from erp_private.ledger_sources where source_kind='Period import' and source_key=${r.import_id}::text limit 1`).length)fail(409,'An accounting entry was prepared from this summary. Return or reverse that entry first.');
  if((await tx`select 1 from erp_private.tax_cases where project_id=${pid} and inputs->>'period_import_id'=${r.import_id}::text limit 1`).length)fail(409,'A tax computation uses this summary. Remove it from the computation first.');
  await tx`update erp_private.period_imports set status='Discarded',discarded_at=now(),discarded_by=${a.staff_id},discard_reason=${why} where import_id=${r.import_id}`;
  await tx`update erp_private.import_amendments set status='Ready',replacement_import_id=null where replacement_import_id=${r.import_id} and status='Replacement saved'`;
  await tx`insert into erp_private.audit_events(actor_auth_id,database_role,table_name,action,record_key,before_values,after_values) values(${a.auth_user_id},current_user,'period_imports','PERIOD_IMPORT_DISCARDED',${r.import_id},${tx.json({status:r.status,kind:r.kind,starts_on:r.starts_on,ends_on:r.ends_on,document_id:r.document_id})},${tx.json({status:'Discarded',reason:why})})`;
  return {ok:true,document_id:r.document_id};
 }
 if(p.action==='period_import_submit'){
  if(r.prepared_by!==a.staff_id||!['Draft','Returned'].includes(r.status))fail(403,'The preparer must submit this draft.');
  // Once a client confirmation report has been issued for a payroll run, the run goes for review only when the client has confirmed the figures as they now stand.
  const gate=await payrollConfirmationGate(tx,project,r);if(gate.blocks)fail(409,'Client confirmation is not complete. '+gate.message);
  await tx`update erp_private.period_imports set status='Submitted' where import_id=${r.import_id}`;return {ok:true};
 }
 if(p.action==='period_import_review'){
  const status=choice(p.status,['Confirmed','Returned']),own=r.prepared_by===a.staff_id,selfReason=own&&status==='Confirmed'?overrideRequested(p):'';
  if(!reviewer(a)||(own&&!selfReason)||r.status!=='Submitted')fail(403,'A different Supervisor, Manager or Partner must review.');
  if(status==='Confirmed'){await confirmPeriodImport(tx,a,project,r,p.review_note,{selfReason});return {ok:true};}
  if(!(await tx`select erp_private.tax_period_open(${pid}::uuid,${r.starts_on}::date,${r.ends_on}::date) open`)[0].open)fail(409,'This summary is in submitted or locked tax work. Return the tax case first.');
  await tx`update erp_private.period_imports set status=${status},reviewed_by=${a.staff_id},review_note=${text(p.review_note,4000)} where import_id=${r.import_id}`;return {ok:true};
 }
 if(p.action==='period_import_payroll_tax'){
  if(r.kind!=='Payroll'||!['Submitted','Confirmed'].includes(r.status))fail(400,'Submit the payroll summary first. It is confirmed when the PAYE computation is approved.');
  await tx`select pg_advisory_xact_lock(hashtextextended(${pid+':tax'},0))`;
  const cases=await tx`select * from erp_private.tax_cases where project_id=${pid} and kind='PAYE' and starts_on<=${r.ends_on} and ends_on>=${r.starts_on} order by amendment_no desc`;
  let c=cases[0];if(c&&(day(c.starts_on)!==day(r.starts_on)||day(c.ends_on)!==day(r.ends_on)||!['Draft','Returned'].includes(c.status)||c.prepared_by!==a.staff_id))fail(409,'Use the assigned preparer and matching open PAYE period.');
  if(!c)c=one(await tx`insert into erp_private.tax_cases(project_id,kind,starts_on,ends_on,prepared_by) values(${pid},'PAYE',${r.starts_on},${r.ends_on},${a.staff_id}) returning *`);
  const employees=r.payload.employees.map((e:any,i:number)=>({...e,source_paye:r.payload.calculated[i].paye}));
  if(c.inputs?.period_import_id&&c.inputs.period_import_id!==r.import_id&&!r.replaces_ids.includes(c.inputs.period_import_id))fail(409,'This PAYE case already uses another payroll import. Review its replacement first.');
  await tx`update erp_private.tax_cases set inputs=${tx.json({...c.inputs,employees,period_import_id:r.import_id})} where case_id=${c.case_id}`;return {case_id:c.case_id};
 }
 fail(404,'Unknown period import action.');
}
