import ExcelJS from 'exceljs';
import {fail,text,uuid,choice} from './validation.mjs';
import {readSourceSheet} from './source-reader.mjs';
import {sheetValues} from './workbook-templates.mjs';
import {detectImportProfile} from './import-profiles.mjs';
import {purchaseUploadProfile,purchaseUploadRows} from './purchase-upload.mjs';
import {matchingPurchases} from './workbook-actions.ts';
import {assertSupportedPeriod} from './supported-period.ts';
import {buildPeriodTemplate} from './period-template-build.mjs';
import {chartResolver} from './client-chart.ts';
import {loadBlocks,isBlocked} from './purchase-history.ts';
import {stockAccountClosed} from './no-stock-rules.mjs';
import {buildHistory,trackRecord,suggestCode} from './code-prefill-rules.mjs';
import {DECISIONS,HELD,annualWarnings,classify,coverage,goesIn,monthState,oldVat,pairIdentity,readLine,sectionValues,shortMonth,suppliersToChoose,templateLines} from './etims-week-rules.mjs';
// Weekly eTIMS update: the export goes in under the client's week, Nexus says what it already has, staff decide the matches, and a template with only the missing invoices comes out.
// It never adds, posts or approves a purchase. The filled template goes through the normal purchase upload, with all its checks. The database functions
// (20270202100000_etims_week_update.sql and 20270203100000_etims_vat_and_annual.sql) hold the rules and re-check who is calling.
const ACTIONS=['etims_week_read','etims_week_check','etims_week_template','etims_week_filled','etims_week_resolve','etims_week_approve'];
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
 if(!lines.length)fail(400,'No purchase lines were found. Upload the purchase export as it was downloaded from eTIMS or iTax: a CSV or Excel file with the columns seller_pin, invoice_no, taxable_amt and vat_amt, or the KRA purchase sections.');
 if(own)for(const l of lines)if(l.pin===own)Object.assign(l,{band:null,problem:'The supplier PIN is this client\'s own PIN. This may be a sales export.'});
 return lines;
}
async function compare(tx:any,w:any,documentId:string,storage:any,window:any){
 const d=(await tx`select document_id,file_name,object_key,file_removed_at from erp_private.documents where document_id=${documentId} and project_id=${w.project_id} and deleted_at is null and archived_at is null`)[0];
 if(!d)fail(403,'Upload the eTIMS export in this client\'s week first.');
 const stored=d.file_removed_at?null:await storage.download(d.object_key);if(!stored||stored.error||!stored.data)fail(404,'The stored export is unavailable. Upload it again.');
 const lines=await readExport(new Uint8Array(await stored.data.arrayBuffer()),d.file_name,String(w.kra_pin||'').trim().toUpperCase());
 const recorded=await matchingPurchases(tx,w.client_id,lines.map((l:any)=>l.invoice),true),others=new Set<number>();
 const keys=lines.map((l:any,i:number)=>({source_row:i,supplier_pin:l.pin,invoice:l.invoice})).filter((k:any)=>k.supplier_pin&&k.invoice);
 for(let i=0;i<keys.length;i+=5000)for(const hit of await tx`select source_row from erp_private.purchase_reference_conflicts(${w.project_id}::uuid,${tx.json(keys.slice(i,i+5000))}::jsonb)`)others.add(Number(hit.source_row));
 const decisions=new Map<string,any>((await tx`select decision_id,pair_key,decision,status,reason from erp_private.etims_duplicate_decisions where client_id=${w.client_id} and status<>'Refused'`).map((r:any)=>[r.pair_key,r]));
 const list=classify({lines,recorded:recorded.map((r:any)=>({...r,_period_start:r._period_start instanceof Date?r._period_start.toISOString().slice(0,10):r._period_start})),others,decisions,window});
 return {document:d,list};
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
 const compared=list.filter((l:any)=>l.status!=='PROBLEM').length,elsewhere=c.counts.OTHER_CLIENT;
 return {ok:true,run_id:run,document_id:documentId,file_name:document.file_name,coverage:c,held:shown.map((l:any)=>({...small(l),recorded:l.recorded?{...l.recorded,state:states.get(l.recorded.row_id)||null}:null,decision:l.decision?{decision:l.decision.decision,status:l.decision.status,reason:l.decision.reason}:null})),held_total:held.length,
  problems:list.filter((l:any)=>l.status==='PROBLEM').slice(0,SHOWN).map(small),suppliers:choose.map((s:any)=>({...s,open:list.some((l:any)=>l.pin===s.pin&&goesIn(l)&&l.band==='No VAT'&&!l.rate),last:last.get(s.pin)||null})),
  record_month:window.start.slice(0,7),old_vat:oldVat(list,window.start,w.kind!=='Income tax'),missing:w.open?[]:list.filter((l:any)=>goesIn(l)).slice(0,SHOWN).map(small),year,warnings:w.kind==='Income tax'?await noted(tx,run,year):[],
  wrong_client:elsewhere>=5&&elsewhere*2>compared};
}
// Suggested codes for the lines that go into the template: this client's own supplier history, limited to accounts the upload would accept on the invoice date.
export async function codeSuggester(tx:any,w:any,list:any[],accounts:any[]){
 const lines=list.filter((l:any)=>goesIn(l,true)),first=lines.map((l:any)=>l.date).sort()[0];if(!first)return ()=>null;
 const from=`${Number(first.slice(0,4))-1}${first.slice(4)}`,rows=await tx`select pin,invoice,code,at::text,amount,kept from erp_private.etims_code_history(${w.client_id}::uuid,${from}::date)`;
 const history=buildHistory(rows),track=trackRecord(history),pins=[...new Set(lines.map((l:any)=>l.pin))].filter((p:any)=>!history.byPin.has(p));
 const hints=new Map<string,string>(pins.length?(await tx`select pin,code from erp_private.etims_firm_hints(${w.project_id}::uuid,${tx.array(pins)}::text[])`).map((r:any)=>[r.pin,r.code]):[]);
 const byCode=new Map(accounts.map((x:any)=>[String(x.code),x])),chartAt=await chartResolver(tx,w.client_id),blocks=await loadBlocks(tx,w.client_id),activities=await tx`select * from erp_private.client_activities where client_id=${w.client_id} order by effective_from`;
 const refuse=(code:string,at:string,pin:string)=>{
  const x:any=byCode.get(code),chart=chartAt(at);
  return !x?'it is not an active purchase account.':chart&&!chart.codes.has(code)?'it is not in the client\'s approved chart for this date.'
   :stockAccountClosed(x,activities,at)?'the client holds no stock.':isBlocked(blocks,{normalized:{party_pin:pin}},code,at)?'a Manager or Partner stopped this code for this supplier.':null;
 };
 return (l:any)=>{const s:any=suggestCode(l,history,{refuse,track,hints});if(s.code&&!chartAt(l.date)){s.level='Check';s.reason+=' No approved chart of accounts covers this date.';}return {...s,routing:s.code?(byCode.get(s.code) as any).category_code:null};};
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
 if(p.action==='etims_week_filled'){
  if(p.codes_checked!==true)fail(400,'Confirm that you checked the routing and T.B codes.');
  await tx`select erp_private.etims_week_log(${uuid(p.run_id)}::uuid,'FILLED_TEMPLATE_UPLOADED',${tx.json({document_id:uuid(p.document_id),codes_checked:true})}::jsonb)`;
  return {ok:true};
 }
 const task=uuid(p.task_id),w=await windowOf(tx,task);
 if(p.action==='etims_week_read'){
  const run=(await tx`select r.run_id,r.document_id,d.file_name,r.uploaded_at from erp_private.etims_week_runs r join erp_private.documents d using(document_id) where r.task_id=${task} and d.deleted_at is null and d.archived_at is null order by r.uploaded_at desc limit 1`)[0]||null;
  const waiting=await tx`select d.decision_id,d.decision,d.reason,d.line,d.recorded,d.decided_at,d.decided_by=${a.staff_id} mine,erp_private.staff_name(d.decided_by) decided_by_name from erp_private.etims_duplicate_decisions d where d.project_id=${w.project_id} and d.status='Waiting' order by d.decided_at limit 200`;
  const events=await tx`select e.event,e.details,e.reason,e.at,erp_private.staff_name(e.actor_id) actor from erp_private.etims_week_events e join erp_private.etims_week_runs r using(run_id) where r.task_id=${task} order by e.event_id desc limit 50`;
  const year=await yearOf(tx,w),window=w.open?recordIn(w,year,null):null;
  const [used]=await tx`select kept,changed from erp_private.etims_suggestion_outcome(${task}::uuid)`;
  return {ok:true,codes_used:used,year,warnings:w.kind==='Income tax'?annualWarnings(year):[],record_month:window?.start.slice(0,7)||null,task_id:task,project_id:w.project_id,client_id:w.client_id,firm_id:w.handling_firm_id,client_name:w.company_name,client_pin:w.kra_pin,kind:w.kind,week_no:w.week_no,starts:w.starts,ends:w.ends,month_start:w.month_start,open:w.open,why:w.why,run,waiting,events,reviewer:['PARTNER','MANAGER','SUPERVISOR'].includes(a.category_code),alone:w.alone};
 }
 if(!w.open&&!(w.kind==='Income tax'&&p.action==='etims_week_check'))fail(400,w.why||'This week is closed.');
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
 const early=p.include_earlier===true&&w.kind!=='Income tax',given=p.choices&&typeof p.choices==='object'?p.choices:{},accounts=await tx`select code,name,route,category_code from erp_private.account_catalog where status='Active' and not is_legacy and route in (1,2,3) order by category_code,code`,t=templateLines(found.list,given,early,await codeSuggester(tx,w,found.list,accounts));
 if(t.missing.length)fail(400,`Choose 0% or Exempt for ${t.missing.length} supplier${t.missing.length===1?'':'s'} first: ${t.missing.slice(0,5).join(', ')}${t.missing.length>5?' and others':''}.`);
 if(!t.lines)fail(400,'There is nothing to add: Nexus already has every line of this file up to the end of the period, or the rest is waiting for a decision.');
 const marks=Object.values(t.sheets).flat().map((l:any)=>({pin:l['PIN OF SUPPLIER'],invoice:l['INVOICE NO.'],...l._suggestion})),codes={high:marks.filter((m:any)=>m.level==='High').length,check:marks.filter((m:any)=>m.level==='Check').length,none:marks.filter((m:any)=>m.level==='None').length};
 const name=w.kind==='Week'?`Week_${w.week_no}`:w.kind==='Close'?'Month_end':w.kind==='VAT'?'VAT':'Income_tax',month=window.start.slice(0,7),bytes=await buildPeriodTemplate(ExcelJS,{kind:'purchases',months:[month],client:{name:w.company_name,pin:w.kra_pin},accounts,filled:{label:w.kind==='Income tax'?`${w.starts} TO ${w.ends}, RECORDED IN ${shortMonth(window.start).toUpperCase()}`:`${w.starts} TO ${w.ends}`,sheets:t.sheets}});
 const kept=marks.filter((m:any)=>m.code).map(({pin,invoice,rate,code,level,reason}:any)=>({pin,invoice,rate,code,level,reason}));
 if(kept.length)await tx`select erp_private.etims_suggestions_save(${run}::uuid,${tx.json(kept)}::jsonb)`;
 let s='';for(let i=0;i<bytes.length;i+=16384)s+=String.fromCharCode(...bytes.subarray(i,i+16384));
 await tx`select erp_private.etims_week_log(${run}::uuid,'UNUPDATED_TEMPLATE_DOWNLOADED',${tx.json({lines:t.lines,from:w.starts,to:w.ends,earlier_months:early,recorded_in:month,codes})}::jsonb)`;
 return {ok:true,run_id:run,lines:t.lines,codes,file_name:`${String(w.company_name).replace(/[^A-Za-z0-9]+/g,'_').replace(/^_|_$/g,'').slice(0,50)}_Purchases_to_code_${month}_${name}.xlsx`,mime_type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',base64:btoa(s)};
}
