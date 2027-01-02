import ExcelJS from 'exceljs';
import {fail,text,uuid,choice} from './validation.mjs';
import {excelValue} from './workspace-rules.mjs';
import {archiveMembers,readSourceSheet} from './source-reader.mjs';
import {isItaxFile} from './itax-workbook.mjs';
import {zipState} from './itax-zip-actions.ts';
import {assertArchiveClient,matchCredits,readArchive} from './itax-archive-rules.mjs';
import {sheetValues} from './workbook-templates.mjs';
import {detectImportProfile} from './import-profiles.mjs';
import {purchaseUploadProfile,purchaseUploadRows,purchaseUploadRates,assertTemplateClient} from './purchase-upload.mjs';
import {matchingPurchases} from './workbook-actions.ts';
import {assertSupportedPeriod} from './supported-period.ts';
import {buildPeriodTemplate} from './period-template-build.mjs';
import {purchasePairRules,purchasePairCheck} from './auto-map.ts';
import {NO_STOCK_CODE} from './no-stock-rules.mjs';
import {MODES,PREFILL_RULES,buildHistory,trackRecord,suggestCode,compareReturn,confirmReturn} from './code-prefill-rules.mjs';
import {DECISIONS,DEFAULT_DESCRIPTION,HELD,annualWarnings,classify,coverage,goesIn,monthState,oldVat,pairIdentity,readLine,sectionValues,shortMonth,suppliersToChoose,templateLines} from './etims-week-rules.mjs';
// Weekly eTIMS update: the export goes in under the client's week, Nexus says what it already has, staff decide the matches, and a template with only the missing invoices comes out.
// It never adds, posts or approves a purchase. The filled template goes through the normal purchase upload, with all its checks. The database functions
// (20270202100000_etims_week_update.sql and 20270203100000_etims_vat_and_annual.sql) hold the rules and re-check who is calling.
const ACTIONS=['etims_week_read','etims_week_check','etims_week_template','etims_week_filled','etims_week_resolve','etims_week_approve','etims_week_suggestions'];
const SHOWN=200;
async function windowOf(tx:any,task:string){
 const w=(await tx`select w.project_id,w.work_period_id,w.kind,w.week_no,w.starts::text,w.ends::text,w.month_start::text,w.month_end::text,w.open,w.why,w.alone,p.client_id,p.handling_firm_id,c.company_name,c.kra_pin,c.year_end_month,c.year_end_day,(now() at time zone 'Africa/Nairobi')::date::text today
  from erp_private.etims_window(${task}::uuid) w join erp_private.projects p using(project_id) join erp_private.clients c using(client_id)`)[0];
 if(!w)fail(403,'This task is unavailable to your account, or it is not a week, a month-end close, a VAT month or an annual tax task.');return w;
}
// The financial year the month belongs to, by the client's own year end. A VAT task shows it up to its own month; an annual task shows all of it.
async function yearOf(tx:any,w:any){
 if(!['VAT','Income tax'].includes(w.kind))return null;
 const [f]=await tx`select erp_private.client_financial_year_start(${w.starts}::date,${w.year_end_month||12}::int,${w.year_end_day||31}::int)::text s`;
 const start=w.kind==='VAT'?f.s:w.starts,d=new Date(start+'T00:00:00Z');d.setUTCFullYear(d.getUTCFullYear()+1);d.setUTCDate(d.getUTCDate()-1);
 const end=w.ends,yearEnd=w.kind==='VAT'?d.toISOString().slice(0,10):w.ends;
 const y=(await tx`select erp_private.etims_year(${w.project_id}::uuid,${start}::date,${end}::date) y`)[0].y;
 return {...y,year_end:yearEnd,last_month:w.ends.slice(0,7)===yearEnd.slice(0,7),months:y.months.map((m:any)=>({...m,label:shortMonth(m.start),state:monthState(m)}))};
}
// An annual task records what is missing in one month that is still open: the one the preparer picks, otherwise the latest that has started.
function recordIn(w:any,year:any,asked:any){
 if(w.kind!=='Income tax')return {start:w.starts,end:w.ends,month_start:w.month_start};
 // With every month closed the export is still compared, to show what an amended return would need. Nothing can be added.
 if(!w.open)return {start:year.months.at(-1).start,end:year.months.at(-1).end,month_start:w.starts};
 const open=year.months.filter((m:any)=>m.open),m=asked?open.find((x:any)=>x.start.slice(0,7)===String(asked).slice(0,7)):open.filter((x:any)=>x.start<=w.today).at(-1)||open[0];
 if(!m)fail(400,'Choose a month whose return is not submitted, locked or filed.');
 return {start:m.start,end:m.end,month_start:w.starts};
}
// Every purchase line of the export: the eTIMS or iTax export itself, or the KRA purchase sections F, G, H and I in a ZIP.
export async function readExport(bytes:Uint8Array,name:string,own:string){
 const first:any=await readSourceSheet(bytes,name,null,{preferPurchases:true}),lines:any[]=[],seen=new Set<string>();
 for(const info of first.sheets.filter((s:any)=>!s.unsupported)){
  if(seen.has(info.name))continue;seen.add(info.name);if(seen.size>30)fail(400,'This file has too many sheets. Upload the eTIMS purchase export alone.');
  const sheet=info.name===first.sheet.name?first.sheet:(await readSourceSheet(bytes,name,info.name) as any).sheet;
  if(sheet.rowCount>20000)fail(400,'Split the export at 20,000 lines.');
  const profile=purchaseUploadProfile(sheet);
  if(profile){
   if(profile.amounts!=='itax')fail(400,'This is an upload template, not the eTIMS export. Upload the export as it was downloaded from KRA. A filled template goes in at step 6.');
   for(const r of purchaseUploadRows(sheet,profile).rows)lines.push(readLine({sheet:sheet.name,source_row:r.source_row,values:r.values.map((v:any,i:number)=>i===5?'':v)}));
   continue;
  }
  const section:any=detectImportProfile(sheet);
  if(!section?.recognised||section.dataset!=='Purchases'||!String(section.id).startsWith('KRA-'))continue;
  for(let i=1;i<=sheet.rowCount;i++){const v=sheetValues(sheet,i);if(v.some((x:any)=>String(x??'').trim()))lines.push(readLine({sheet:sheet.name,source_row:i,values:sectionValues(v,section.column_map),rate:section.vat_category}));}
 }
 if(!lines.length&&isItaxFile(name)&&readArchive((await archiveMembers(bytes,name)).entries)?.sales.lines)fail(400,'This iTax file holds sales only, so there are no purchases to compare. Add the sales under Sales updates: choose Import sales update and this file.');
 if(!lines.length)fail(400,'No purchase lines were found. Upload the purchase export as it was downloaded from eTIMS or iTax: a CSV or Excel file with the columns seller_pin, invoice_no, taxable_amt and vat_amt, or the KRA purchase sections.');
 if(own)for(const l of lines)if(l.pin===own)Object.assign(l,{band:null,problem:l.rate?'The supplier is this client itself: a self-supply. It stays out of the template. Ask your reviewer how it is recorded.':'The supplier PIN is this client\'s own PIN. This may be a sales export.'});
 return lines;
}
async function compare(tx:any,w:any,documentId:string,storage:any,window:any){
 const d=(await tx`select document_id,file_name,object_key,file_removed_at from erp_private.documents where document_id=${documentId} and project_id=${w.project_id} and deleted_at is null and archived_at is null`)[0];
 if(!d)fail(403,'Upload the eTIMS export in this client\'s week first.');
 const stored=d.file_removed_at?null:await storage.download(d.object_key);if(!stored||stored.error||!stored.data)fail(404,'The stored export is unavailable. Upload it again.');
 const bytes=new Uint8Array(await stored.data.arrayBuffer()),own=String(w.kra_pin||'').trim().toUpperCase();
 // An iTax ZIP names the taxpayer. A file of another client stops here, before anything is compared.
 const members=isItaxFile(d.file_name)?await archiveMembers(bytes,d.file_name):null;if(members)assertArchiveClient(members.names,own);
 const lines=await readExport(bytes,d.file_name,own);
 const recorded=await matchingPurchases(tx,w.client_id,lines.map((l:any)=>l.invoice),true),others=new Set<number>();
 const keys=lines.map((l:any,i:number)=>({source_row:i,supplier_pin:l.pin,invoice:l.invoice})).filter((k:any)=>k.supplier_pin&&k.invoice);
 for(let i=0;i<keys.length;i+=5000)for(const hit of await tx`select source_row from erp_private.purchase_reference_conflicts(${w.project_id}::uuid,${tx.json(keys.slice(i,i+5000))}::jsonb)`)others.add(Number(hit.source_row));
 const decisions=new Map<string,any>((await tx`select decision_id,pair_key,decision,status,reason from erp_private.etims_duplicate_decisions where client_id=${w.client_id} and status<>'Refused'`).map((r:any)=>[r.pair_key,r]));
 const list=classify({lines,recorded:recorded.map((r:any)=>({...r,_period_start:r._period_start instanceof Date?r._period_start.toISOString().slice(0,10):r._period_start})),others,decisions,window});
 return {document:d,list,archive:members?readArchive(members.entries,members.kept):null};
}
// What the iTax ZIP holds, for the screen: control totals for each file, sales before VAT, and what each credit note finds in the file or in this client's records.
async function archiveView(tx:any,w:any,archive:any){
 if(!archive)return null;
 const {lines,...shown}=archive,refs=(side:string)=>[...new Set(lines.filter((l:any)=>l.side===side&&l.net<0&&l.original_ref).map((l:any)=>l.original_ref))] as string[],bought=refs('Purchases'),sold=refs('Sales'),earlier:any[]=[];
 const inFile=new Set(lines.filter((l:any)=>l.net<0).map((l:any)=>l.side+'|'+l.ref)),key=(v:any)=>String(v||'').trim().replace(/^\|/,'').toUpperCase();
 const add=(side:string,rows:any[],credits:any[])=>{for(const r of rows){const off=credits.filter((c:any)=>key(c.original)===key(r.ref)&&key(c.pin)===key(r.pin)&&c.rate===r.rate&&!inFile.has(side+'|'+key(c.ref)));earlier.push({side,ref:r.ref,date:String(r.date||'').slice(0,10),pin:r.pin,rate:r.rate,net:Number(r.net),credited:off.reduce((n:number,c:any)=>n-Number(c.net),0)});}};
 if(bought.length){
  const rows=await tx`select r.normalized->>'invoice' as ref,r.normalized->>'date' as date,r.normalized->>'party_pin' as pin,coalesce(r.normalized->>'source_vat_category',r.normalized->>'vat_category') as rate,(r.normalized->>'amount')::float8 net,r.normalized->>'original_invoice' as original from erp_private.workbook_rows r join erp_private.workbook_batches b using(batch_id)
   where r.client_id=${w.client_id} and r.dataset='Purchases' and r.parent_row_id is null and b.archived_at is null and (upper(ltrim(r.normalized->>'invoice','|'))=any(${tx.array(bought)}::text[]) or upper(ltrim(r.normalized->>'original_invoice','|'))=any(${tx.array(bought)}::text[]))`;
  add('Purchases',rows.filter((r:any)=>r.net>0),rows.filter((r:any)=>r.net<0));
 }
 // Nexus keeps sales as totals, so the only earlier sales invoices it can look at are in the KRA files kept for this client.
 if(sold.length){
  const rows=await tx`select distinct on (upper(ltrim(l.invoice_no,'|')),l.party_pin,l.vat_category) l.invoice_no as ref,l.invoice_date::text as date,l.party_pin as pin,l.vat_category as rate,l.net::float8 net,l.original_invoice as original from erp_private.kra_csv_lines l join erp_private.kra_csv_batches b using(batch_id)
   where l.client_id=${w.client_id} and b.side='Sales' and (upper(ltrim(l.invoice_no,'|'))=any(${tx.array(sold)}::text[]) or upper(ltrim(l.original_invoice,'|'))=any(${tx.array(sold)}::text[])) order by upper(ltrim(l.invoice_no,'|')),l.party_pin,l.vat_category,b.version desc`;
  add('Sales',rows.filter((r:any)=>r.net>0),rows.filter((r:any)=>r.net<0));
 }
 const credits=matchCredits(lines,earlier),open=credits.list.filter((x:any)=>x.status!=='Matched');
 const first=shown.month?shown.month+'-01':null,last=shown.month?new Date(Date.UTC(Number(shown.month.slice(0,4)),Number(shown.month.slice(5,7)),0)).toISOString().slice(0,10):null;
 const sales=first?await tx`select status,entry_mode,(select coalesce(sum((g->>'net')::numeric),0)::float8 from jsonb_array_elements(case when jsonb_typeof(payload->'groups')='array' then payload->'groups' else '[]'::jsonb end) g) net from erp_private.period_imports where client_id=${w.client_id} and kind='Sales' and source_type='ETIMS' and status not in('Superseded','Discarded') and starts_on<=${last}::date and ends_on>=${first}::date order by status`:[];
 return {...shown,starts_on:first,ends_on:last,month_over:!!last&&last<w.today,sales_recorded:sales.map((s:any)=>s.status),sales_in:!shown.sales.lines||Math.abs(sales.reduce((n:number,s:any)=>n+Number(s.net),0)-shown.sales.net)<=1,credits:{sales:credits.sales,purchases:credits.purchases,open:open.slice(0,SHOWN),open_count:open.length}};
}
async function recordRun(tx:any,task:string,documentId:string,c:any){
 return (await tx`select erp_private.etims_week_record(${task}::uuid,${documentId}::uuid,${c.file_from}::date,${c.file_to}::date,${tx.json(c.counts)}::jsonb) id`)[0].id;
}
async function weeksOf(tx:any,w:any,year:any){
 if(year)return year.months.map((m:any)=>({label:m.label,start:m.start,end:m.end,status:m.state}));
 const weeks=(await tx`select week_no,window_start::text,window_end::text,status from erp_private.work_period_weeks where work_period_id=${w.work_period_id} order by week_no`).map((x:any)=>({label:'Week '+x.week_no,start:x.window_start,end:x.window_end,status:x.status})),last=weeks.at(-1)?.end;
 if(last&&last<w.month_end){const d=new Date(last+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+1);weeks.push({label:'Month end',start:d.toISOString().slice(0,10),end:w.month_end,status:'With the month-end close'});}
 return weeks;
}
const small=(l:any)=>({index:l.index,sheet:l.sheet,source_row:l.source_row,pin:l.pin,party:l.party,date:l.date,invoice:l.invoice,net:l.net==null?null:l.net/100,vat:l.vat==null?null:l.vat/100,rate:l.rate||l.band,status:l.status,reason:l.reason||null});
async function result(tx:any,w:any,task:string,documentId:string,found:any,window:any){
 const year=await yearOf(tx,w),{list,document}=found,c=coverage(list,await weeksOf(tx,w,year)),run=await recordRun(tx,task,documentId,c),held=list.filter((l:any)=>HELD.includes(l.status)),shown=held.slice(0,SHOWN);
 const ids=shown.map((l:any)=>l.recorded?.row_id).filter(Boolean),states=ids.length?new Map((await tx`select x.id,erp_private.purchase_line_state(x.id) s from unnest(${tx.array(ids)}::uuid[]) x(id)`).map((r:any)=>[r.id,r.s])):new Map();
 const choose=suppliersToChoose(list,true),pins=choose.map((s:any)=>s.pin);
 // The category a colleague last confirmed for this supplier is offered, never applied by itself.
 const last=pins.length?new Map((await tx`select distinct on (upper(r.normalized->>'party_pin')) upper(r.normalized->>'party_pin') pin,r.normalized->>'vat_category' rate from erp_private.workbook_rows r join erp_private.workbook_batches b using(batch_id)
   where r.client_id=${w.client_id} and r.dataset='Purchases' and b.archived_at is null and r.normalized->>'vat_category' in ('0%','Exempt') and upper(r.normalized->>'party_pin')=any(${tx.array(pins)}::text[]) order by 1,b.period_start desc,r.created_at desc`).map((r:any)=>[r.pin,r.rate])):new Map();
 // What the file still has that Nexus has not. A line that cannot be read or is the client's own PIN is shown, and does not hold the ZIP.
 const archive:any=await archiveView(tx,w,found.archive),left=c.lines-['EXISTING','IGNORED','REPEATED','PROBLEM'].reduce((n,k)=>n+c.counts[k],0);
 if(archive)archive.zip=await zipState(tx,documentId).then((z:any)=>z&&{...z,purchases_left:left,all_in:!left&&archive.sales_in});
 const compared=list.filter((l:any)=>l.status!=='PROBLEM').length,elsewhere=c.counts.OTHER_CLIENT;
 return {ok:true,run_id:run,document_id:documentId,file_name:document.file_name,coverage:c,held:shown.map((l:any)=>({...small(l),recorded:l.recorded?{...l.recorded,state:states.get(l.recorded.row_id)||null}:null,decision:l.decision?{decision:l.decision.decision,status:l.decision.status,reason:l.decision.reason}:null})),held_total:held.length,
  problems:list.filter((l:any)=>l.status==='PROBLEM').slice(0,SHOWN).map(small),suppliers:choose.map((s:any)=>({...s,open:list.some((l:any)=>l.pin===s.pin&&goesIn(l)&&l.band==='No VAT'&&!l.rate),last:last.get(s.pin)||null})),
  record_month:window.start.slice(0,7),old_vat:oldVat(list,window.start,w.kind!=='Income tax'),archive,missing:w.open?[]:list.filter((l:any)=>goesIn(l)).slice(0,SHOWN).map(small),year,warnings:w.kind==='Income tax'?await noted(tx,run,year):[],
  wrong_client:elsewhere>=5&&elsewhere*2>compared};
}
// Whether a pair can be used for a line of this client: the same check as the upload itself (purchasePairCheck), so a filled pair is one the upload accepts.
// It runs when the template is made and again when the filled file comes back. Nothing is written.
const WRONG_PAIR=['CODES_INVALID','ROUTING_CODE_MISSPELT','STOCK_ADJUSTMENT_CODE','TB_CODE_UNKNOWN','TB_CODE_LEGACY','TB_CODE_INACTIVE','ROUTE_DIFFERS','CATEGORY_DIFFERS',NO_STOCK_CODE,'SUPPLIER_BLOCKED','NOT_IN_CHART'];
async function codeChecks(tx:any,w:any){
 const rules:any=await purchasePairRules(tx,w.client_id),accounts=rules.accounts.filter((x:any)=>x.status==='Active'&&!x.is_legacy&&[1,2,3].includes(Number(x.route))).sort((a:any,b:any)=>String(a.category_code).localeCompare(String(b.category_code))||String(a.code).localeCompare(String(b.code))),byCode=new Map<string,any>(accounts.map((x:any)=>[String(x.code),x]));
 const seen=new Map<string,any>(),ask=(routing:string,code:string,l:any)=>{
  const k=JSON.stringify([routing,code,l.date,l.rate,l.pin]);
  if(!seen.has(k))seen.set(k,purchasePairCheck(rules,{dataset:'Purchases',is_split_parent:false,period_start:l.date,normalized:{routing_code:routing,tb_code:code,date:l.date,party_pin:l.pin,party:l.party||l.supplier,invoice:l.invoice,vat_category:l.rate,amount:l.net/100,vat:l.vat/100,description:DEFAULT_DESCRIPTION}}));
  return seen.get(k);
 };
 // An asset passes every check of the pair, but its details are always added by staff after the upload.
 const asset=(f:any,code:string)=>f.code==='MAPPING_REFUSED'&&Number(byCode.get(code)?.route)===3;
 const suggest=(code:string,l:any)=>{const x=byCode.get(code);if(!x)return {stop:'It is not an active purchase account.'};const f=ask(x.category_code,code,l);return f.status==='mapped'?null:asset(f,code)?{note:'This is an asset: add its details after the upload.'}:{stop:f.reason};};
 const returned=(routing:string,code:string,l:any)=>{const f=ask(routing,code,l);return f.status==='mapped'?null:asset(f,code)?{note:'This is an asset: add its details after the upload.'}:WRONG_PAIR.includes(f.code)?{stop:f.reason}:{note:`${f.reason} The line waits as an exception after the upload.`};};
 const day=(v:any)=>v instanceof Date?v.toISOString().slice(0,10):String(v).slice(0,10),starts=[...new Set(rules.activities.map((x:any)=>day(x.effective_from)))].sort() as string[];
 // The first recorded activities are the starting point, not a change.
 const changedAt=(at:string)=>starts.slice(1).filter(d=>d<=at).at(-1)||null;
 return {accounts,byCode,suggest,returned,changedAt};
}
const modeOf=async(tx:any,w:any)=>(await tx`select mode,reason,set_by_name,set_at from erp_private.etims_prefill_mode(${w.project_id}::uuid)`)[0]||{mode:'Normal'};
// Suggested codes for the lines that go into the template, from this client's own supplier history.
export async function codeSuggester(tx:any,w:any,list:any[],checks:any,mode:string){
 const lines=list.filter((l:any)=>goesIn(l,true)),first=lines.map((l:any)=>l.date).sort()[0];if(!first)return ()=>null;
 const from=`${Number(first.slice(0,4))-1}${first.slice(4)}`,rows=mode==='Off'?[]:await tx`select pin,invoice,code,at::text,amount,original,state from erp_private.etims_code_history(${w.project_id}::uuid,${from}::date)`;
 const history=buildHistory(rows),track=trackRecord(history),pins=mode==='Off'?[]:[...new Set(lines.map((l:any)=>l.pin))].filter((p:any)=>!history.byPin.has(p));
 const hints=new Map<string,string>(pins.length?(await tx`select pin,code from erp_private.etims_firm_hints(${w.project_id}::uuid,${tx.array(pins)}::text[])`).map((r:any)=>[r.pin,r.code]):[]);
 return (l:any,rate:string)=>{const s:any=suggestCode({...l,rate},history,{check:checks.suggest,changedAt:checks.changedAt,track,hints,mode});return {...s,routing:s.code?checks.byCode.get(s.code).category_code:null};};
}
// The filled template as it came back, read by its headings. The reference column only points to Nexus's own copy of the line; nothing in the file is trusted.
async function readFilled(tx:any,w:any,documentId:string,storage:any){
 const d=(await tx`select file_name,object_key,file_removed_at from erp_private.documents where document_id=${documentId} and project_id=${w.project_id} and deleted_at is null and archived_at is null`)[0];
 if(!d)fail(403,'Upload the filled template in this client\'s task first.');
 const stored=d.file_removed_at?null:await storage.download(d.object_key);if(!stored||stored.error||!stored.data)fail(404,'The stored file is unavailable. Upload it again.');
 const bytes=new Uint8Array(await stored.data.arrayBuffer()),first:any=await readSourceSheet(bytes,d.file_name,null,{preferPurchases:true}),rows:any[]=[];
 for(const rate of purchaseUploadRates){
  const info=first.sheets.find((s:any)=>s.name===rate&&!s.unsupported);if(!info)continue;
  const sheet=first.sheet.name===rate?first.sheet:(await readSourceSheet(bytes,d.file_name,rate) as any).sheet,profile:any=purchaseUploadProfile(sheet);
  if(profile?.amounts!=='net-template')fail(400,`Sheet ${rate} is not the template from Nexus. Download the template again and fill in the codes there.`);
  assertTemplateClient(sheet,profile.header_row,w.kra_pin);
  let at=0;for(let c=1;c<=Math.min(sheet.columnCount,30);c++)if(String(excelValue(sheet.getRow(profile.header_row).getCell(c).value)??'').trim().toUpperCase()==='NEXUS REF')at=c;
  for(const r of purchaseUploadRows(sheet,profile).rows){
   const l:any=readLine({sheet:rate,source_row:r.source_row,values:r.values,rate}),code=(i:number)=>String(r.values[i]??'').trim().toUpperCase();
   rows.push({ref:at?String(excelValue(sheet.getRow(r.source_row).getCell(at).value)??'').trim().toUpperCase():'',rate,pin:l.pin,invoice:l.invoice,date:l.date,net:l.net,vat:l.vat,original:l.original_invoice,routing:code(12),code:code(13)});
  }
 }
 if(!rows.length)fail(400,'No purchase lines were found in this file. Upload the template from Nexus with the codes filled in.');
 return rows;
}
// The kept copy the file belongs to: the one its references name, otherwise the last template of this task. null for a template made before copies were kept.
async function keptTemplate(tx:any,task:string,rows:any[]){
 const refs=[...new Set(rows.map((r:any)=>r.ref.split('-')[0]).filter((x:string)=>/^[0-9A-F]{10}$/.test(x)))];
 if(refs.length>1)fail(400,'This file mixes lines of different templates. Upload each template on its own.');
 const named=refs.length?(await tx`select t.*,r.task_id from erp_private.etims_templates t join erp_private.etims_week_runs r using(run_id) where t.ref=${refs[0]}`)[0]:null;
 if(refs.length&&(!named||named.task_id!==task))fail(400,'This template was made for another task. Upload it in the task it was downloaded from.');
 const t=named||(await tx`select t.*,r.task_id from erp_private.etims_templates t join erp_private.etims_week_runs r using(run_id) where r.task_id=${task} order by t.created_at desc limit 1`)[0];
 if(!t)return null;
 const cents=(v:any)=>Math.round(Number(v)*100),lines=(await tx`select line_no,supplier_pin,supplier,invoice_ref,vat_rate,invoice_date::text,net,vat,original_invoice,account_code,level,basis,reason from erp_private.etims_template_lines where template_id=${t.template_id} order by line_no`)
  .map((l:any)=>({line_no:l.line_no,pin:l.supplier_pin,supplier:l.supplier,invoice:l.invoice_ref,rate:l.vat_rate,date:l.invoice_date,net:cents(l.net),vat:cents(l.vat),original:l.original_invoice,code:l.account_code,level:l.level,basis:l.basis,reason:l.reason}));
 return {...t,lines};
}
async function filled(tx:any,w:any,task:string,p:any,storage:any){
 const documentId=uuid(p.document_id),rows=await readFilled(tx,w,documentId,storage),t=await keptTemplate(tx,task,rows),checked=p.codes_checked===true;
 if(!t){
  if(!checked)return {ok:true,done:false,review:null};
  await tx`select erp_private.etims_week_log(${uuid(p.run_id)}::uuid,'FILLED_TEMPLATE_UPLOADED',${tx.json({document_id:documentId,codes_checked:true})}::jsonb)`;return {ok:true,done:true};
 }
 const checks=await codeChecks(tx,w),r:any=compareReturn(t.ref,t.lines,rows,{check:checks.returned});
 if(!checked)return {ok:true,done:false,review:{counts:r.counts,problems:r.problems.slice(0,SHOWN),problem_count:r.problems.length,notes:r.notes.slice(0,SHOWN),suppliers:r.suppliers.map((g:any)=>({...g,net:g.net/100})),
  check:r.check.map((l:any)=>({line_no:l.line_no,supplier:l.supplier,invoice:l.invoice,date:l.date,net:l.net/100,code:l.code,reason:l.reason})),empty:r.lines.filter((l:any)=>['Empty','Left out'].includes(l.outcome)).slice(0,SHOWN).map((l:any)=>({supplier:l.supplier,invoice:l.invoice,outcome:l.outcome,reason:l.reason}))}};
 if(r.problems.length)fail(400,`Correct the file first. ${r.problems[0]}${r.problems.length>1?` And ${r.problems.length-1} more.`:''}`);
 const answers=confirmReturn(r,Array.isArray(p.suppliers)?p.suppliers.map(String):[],Array.isArray(p.lines)?p.lines:[]);
 if(!answers)fail(400,'Confirm every yellow code that was kept: once for each supplier with strong history, and line by line for the rest.');
 await tx`select erp_private.etims_template_return(${t.template_id}::uuid,${documentId}::uuid,${tx.json(answers)}::jsonb)`;
 await tx`select erp_private.etims_week_log(${t.run_id}::uuid,'FILLED_TEMPLATE_UPLOADED',${tx.json({document_id:documentId,codes_checked:true,template:t.ref,kept:r.counts.Kept,changed:r.counts.Changed,filled:r.counts.Filled,empty:r.counts.Empty,left_out:r.counts['Left out']})}::jsonb)`;
 return {ok:true,done:true,counts:r.counts};
}
async function noted(tx:any,run:string,year:any){const list=annualWarnings(year);await tx`select erp_private.etims_annual_checked(${run}::uuid,null,${tx.json(list.map((x:any)=>x.text))}::jsonb)`;return list;}
// The same check for the annual return itself: read when it is previewed, written down when it is submitted. It never holds the return.
export async function annualReturnWarnings(tx:any,c:any,submitted=false){
 if(!['Company','Partnership','Individual'].includes(c.kind))return [];
 const day=(v:any)=>v instanceof Date?v.toISOString().slice(0,10):String(v).slice(0,10),from=day(c.starts_on),to=day(c.ends_on);
 // A first return can cover more than a year. It is never held up by a check made for one year.
 if((Date.parse(to)-Date.parse(from))/864e5>400)return [];
 const list=annualWarnings((await tx`select erp_private.etims_year(${c.project_id}::uuid,${from}::date,${to}::date) y`)[0].y);
 if(submitted)await tx`select erp_private.etims_annual_checked(null,${c.case_id}::uuid,${tx.json(list.map((x:any)=>x.text))}::jsonb)`;
 return list;
}
export async function etimsWeekAction(tx:any,a:any,p:any,storage:any):Promise<any>{
 if(!ACTIONS.includes(p.action))return undefined;
 if(p.action==='etims_week_approve'){
  if(typeof p.approve!=='boolean')fail(400,'Choose approve or refuse.');
  const [r]=await tx`select erp_private.etims_duplicate_review(${uuid(p.decision_id)}::uuid,${p.approve},${text(p.note||'',1000,false)}) s`;
  return {ok:true,status:r.s};
 }
 const task=uuid(p.task_id),w=await windowOf(tx,task);
 if(p.action==='etims_week_read'){
  const run=(await tx`select r.run_id,r.document_id,d.file_name,r.uploaded_at from erp_private.etims_week_runs r join erp_private.documents d using(document_id) where r.task_id=${task} and d.deleted_at is null and d.archived_at is null order by r.uploaded_at desc limit 1`)[0]||null;
  const waiting=await tx`select d.decision_id,d.decision,d.reason,d.line,d.recorded,d.decided_at,d.decided_by=${a.staff_id} mine,erp_private.staff_name(d.decided_by) decided_by_name from erp_private.etims_duplicate_decisions d where d.project_id=${w.project_id} and d.status='Waiting' order by d.decided_at limit 200`;
  const events=await tx`select e.event,e.details,e.reason,e.at,erp_private.staff_name(e.actor_id) actor from erp_private.etims_week_events e join erp_private.etims_week_runs r using(run_id) where r.task_id=${task} order by e.event_id desc limit 50`;
  const year=await yearOf(tx,w),window=w.open?recordIn(w,year,null):null;
  const [used]=await tx`select kept,changed from erp_private.etims_suggestion_outcome(${task}::uuid)`;
  return {ok:true,codes_used:used,prefill:await modeOf(tx,w),leader:['PARTNER','MANAGER'].includes(a.category_code),year,warnings:w.kind==='Income tax'?annualWarnings(year):[],record_month:window?.start.slice(0,7)||null,task_id:task,project_id:w.project_id,client_id:w.client_id,firm_id:w.handling_firm_id,client_name:w.company_name,client_pin:w.kra_pin,kind:w.kind,week_no:w.week_no,starts:w.starts,ends:w.ends,month_start:w.month_start,open:w.open,why:w.why,run,waiting,events,kra_files:!['INTERN','ADMIN'].includes(a.category_code),reviewer:['PARTNER','MANAGER','SUPERVISOR'].includes(a.category_code),alone:w.alone};
 }
 if(p.action==='etims_week_suggestions'){
  await tx`select erp_private.etims_prefill_set(${w.project_id}::uuid,${choice(p.mode,MODES)},${text(p.reason,500)})`;
  return {ok:true};
 }
 if(!w.open&&!(w.kind==='Income tax'&&p.action==='etims_week_check'))fail(400,w.why||'This week is closed.');
 if(p.action==='etims_week_filled')return filled(tx,w,task,p,storage);
 const window=recordIn(w,w.kind==='Income tax'?await yearOf(tx,w):null,p.record_month);
 await assertSupportedPeriod(tx,w.client_id,window.start);
 const documentId=uuid(p.document_id),found:any=await compare(tx,w,documentId,storage,window);
 if(p.action==='etims_week_check'){
  if(p.confirmed_client_id!==w.client_id)fail(400,'Confirm that this export belongs to this client. The file does not name the buyer.');
  return result(tx,w,task,documentId,found,window);
 }
 const run=await recordRun(tx,task,documentId,coverage(found.list,[]));
 if(p.action==='etims_week_resolve'){
  const l=found.list.find((x:any)=>x.index===Number(p.index)),decision=choice(p.decision,DECISIONS);
  if(!l||!['CHANGED','SAME_NUMBER'].includes(l.status)||l.recorded?.row_id!==p.row_id)fail(409,'This line changed since you opened it. Check the file again.');
  if(l.decision)fail(409,'This line is already waiting for a reviewer.');
  const {pin,party,date,invoice,net,vat,band}=l,line={pin,party,date,invoice,net:net/100,vat:vat/100,rate:l.rate||band};
  const [r]=await tx`select erp_private.etims_duplicate_decide(${run}::uuid,${uuid(p.row_id)}::uuid,${pairIdentity(l,l.recorded.row_id)},${tx.json(line)}::jsonb,${tx.json(l.recorded)}::jsonb,${decision},${text(p.reason,1000)}) s`;
  return {...await result(tx,w,task,documentId,await compare(tx,w,documentId,storage,window),window),decided:r.s};
 }
 const early=p.include_earlier===true&&w.kind!=='Income tax',given=p.choices&&typeof p.choices==='object'?p.choices:{},checks=await codeChecks(tx,w),{mode}=await modeOf(tx,w),accounts=checks.accounts,t=templateLines(found.list,given,early,await codeSuggester(tx,w,found.list,checks,mode));
 if(t.missing.length)fail(400,`Choose 0% or Exempt for ${t.missing.length} supplier${t.missing.length===1?'':'s'} first: ${t.missing.slice(0,5).join(', ')}${t.missing.length>5?' and others':''}.`);
 if(!t.lines)fail(400,'There is nothing to add: Nexus already has every line of this file up to the end of the period, or the rest is waiting for a decision.');
 const all:any[]=Object.values(t.sheets).flat(),level=(x:string)=>all.filter((l:any)=>l._suggestion.level===x).length,codes={high:level('High'),strong:level('Strong'),check:level('Check'),none:level('None')};
 const copy=all.map((l:any,i:number)=>{const {line,rate,code,level,basis,reason,evidence,reviewed}=l._suggestion;return {line_no:i+1,pin:line.pin,supplier:line.party,invoice:line.invoice,rate,date:line.date,net:line.net/100,vat:line.vat/100,original:line.original_invoice,code,level,basis,reason,evidence,reviewed};});
 const [saved]=await tx`select erp_private.etims_template_save(${run}::uuid,${mode},${PREFILL_RULES},${tx.json(copy)}::jsonb) ref`;all.forEach((l:any,i:number)=>{l['NEXUS REF']=`${saved.ref}-${i+1}`;});
 const name=w.kind==='Week'?`Week_${w.week_no}`:w.kind==='Close'?'Month_end':w.kind==='VAT'?'VAT':'Income_tax',month=window.start.slice(0,7),bytes=await buildPeriodTemplate(ExcelJS,{kind:'purchases',months:[month],client:{name:w.company_name,pin:w.kra_pin},accounts,filled:{label:w.kind==='Income tax'?`${w.starts} TO ${w.ends}, RECORDED IN ${shortMonth(window.start).toUpperCase()}`:`${w.starts} TO ${w.ends}`,sheets:t.sheets}});
 let s='';for(let i=0;i<bytes.length;i+=16384)s+=String.fromCharCode(...bytes.subarray(i,i+16384));
 await tx`select erp_private.etims_week_log(${run}::uuid,'UNUPDATED_TEMPLATE_DOWNLOADED',${tx.json({lines:t.lines,from:w.starts,to:w.ends,earlier_months:early,recorded_in:month,codes,template:saved.ref})}::jsonb)`;
 return {ok:true,run_id:run,lines:t.lines,codes,file_name:`${String(w.company_name).replace(/[^A-Za-z0-9]+/g,'_').replace(/^_|_$/g,'').slice(0,50)}_Purchases_to_code_${month}_${name}.xlsx`,mime_type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',base64:btoa(s)};
}
