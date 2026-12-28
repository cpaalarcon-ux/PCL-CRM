import {fail,uuid,text,choice,date} from './validation.mjs';
import {assertSupportedPeriod} from './supported-period.ts';
import {digest} from './improvement-actions.ts';
import {creditAction} from './credit-actions.ts';
import {whtVatAction} from './wht-vat-actions.ts';
import {importActivity,periodImportAction} from './period-import-actions.ts';
import {PIN_RE} from './wht-vat-rules.mjs';
import {CATEGORIES,BASIS,NOTE_MIN,monthEnd,weeksOf,amount,lastFigure,coverageOf,buildEntry} from './sales-entry-rules.mjs';
// Weekly sales keyed in by the staff, and withholding certificates as evidence of sales. A typed figure is a sales summary like an uploaded one: another person reviews it,
// and the older versions stay. The rules of a certificate are in the database (20270305100000_sales_certificates.sql).
const ACTIONS=['sales_entry_read','sales_entry_save','sales_certificate_add','sales_certificate_in_sales','sales_certificate_void'];
const KINDS:any={WHT_VAT:'VAT',WHT_INCOME_TAX:'Income tax'};
const MAX_LINES=50,WAITING='The sales of this month already wait for review. The reviewer returns them, or the person who prepared them withdraws them, before a new figure is keyed in.';
const day=(v:any)=>v instanceof Date?v.toISOString().slice(0,10):String(v||'').slice(0,10);
const today=()=>new Date(Date.now()+3*3600000).toISOString().slice(0,10);
const monthOf=(v:any)=>/^\d{4}-(0[1-9]|1[0-2])$/.test(String(v||''))?String(v):fail(400,'Choose the month.');
const paid=(v:any,what:string)=>{const n=amount(v);if(n===null||Number.isNaN(n)||n<=0)fail(400,`Enter ${what} as an amount above zero.`);return n as number;};

const summaries=(tx:any,cid:string,ym:string)=>tx`select i.import_id,i.project_id,i.status,i.entry_mode,i.coverage_mode,i.starts_on,i.ends_on,i.payload,i.prepared_by,i.reviewed_by,i.review_note,i.revision,i.created_at,i.updated_at,i.activity_id,i.document_id,
  erp_private.staff_name(i.prepared_by) prepared_by_name,erp_private.staff_name(i.reviewed_by) reviewed_by_name from erp_private.period_imports i
  where i.client_id=${cid} and i.kind='Sales' and i.source_type='ETIMS' and i.starts_on<=${monthEnd(ym)}::date and i.ends_on>=${ym+'-01'}::date order by i.created_at desc limit 60`;
const certificates=(tx:any,pid:string,cid:string)=>tx`select l.line_id,l.certificate_id,l.sale_date,l.invoice_no,l.net,l.vat_category,l.tax_withheld,c.tax_kind,c.certificate_no,c.certificate_date,c.customer_pin,c.customer_name,c.document_id,c.project_id,
  erp_private.staff_name(c.entered_by) entered_by_name,k.status credit_status,s.state,s.detail,s.counted_in from erp_private.sales_certificate_lines l join erp_private.sales_certificates c using(certificate_id)
  join erp_private.tax_credit_entries k on k.credit_id=c.credit_id join erp_private.sales_certificate_states(${pid}::uuid) s on s.line_id=l.line_id where l.client_id=${cid} and c.status='Active' order by l.sale_date desc,l.line_id limit 500`;
const shown=(l:any)=>({...l,sale_date:day(l.sale_date),certificate_date:day(l.certificate_date),net:Number(l.net),tax_withheld:Number(l.tax_withheld),kind:KINDS[l.tax_kind]});
const net=(i:any,ym:string)=>Math.round((i.payload.groups||[]).filter((g:any)=>(g.month||day(i.starts_on).slice(0,7))===ym).reduce((n:number,g:any)=>n+Number(g.net||0),0)*100)/100;

export async function salesEntryAction(tx:any,a:any,p:any):Promise<any>{
 if(!ACTIONS.includes(p.action))return undefined;
 if(!['PARTNER','MANAGER','SUPERVISOR','ASSISTANT'].includes(a.category_code))fail(403,'Accounting staff record the sales.');
 const project=(await tx`select j.project_id,j.client_id,j.status,c.company_name,c.kra_pin from erp_private.projects j join erp_private.clients c on c.client_id=j.client_id where j.project_id=${uuid(p.project_id)} and j.deleted_at is null and erp_private.project_allowed(j.project_id)`)[0];
 if(!project)fail(403,'This engagement is unavailable to your account.');
 const pid=project.project_id,cid=project.client_id;
 if(p.action==='sales_entry_read')return await view(tx,a,project,monthOf(p.month));
 if(project.status==='Archived')fail(400,'Archived projects retain read-only accounting history.');
 await tx`select pg_advisory_xact_lock(hashtextextended(${cid+':period-import'},0))`;
 if(p.action==='sales_certificate_add')return await addCertificate(tx,a,p,project);
 if(p.action==='sales_certificate_in_sales'){
  const why=text(p.reason||'',1000,false);if(why.length<10)fail(400,'Say where this income is in the sales already (at least 10 characters).');
  const done=await tx`update erp_private.sales_certificate_lines set in_sales_reason=${why} where line_id=${uuid(p.line_id)} and project_id=${pid} returning line_id`;
  if(!done.length)fail(403,'This certificate is unavailable to your account.');return {ok:true};
 }
 if(p.action==='sales_certificate_void'){
  if(!['PARTNER','MANAGER'].includes(a.category_code))fail(403,'A Manager or Partner cancels a certificate.');
  const why=text(p.reason||'',1000,false);if(why.length<10)fail(400,'Say why the certificate is cancelled (at least 10 characters).');
  const c=(await tx`select c.certificate_id,k.credit_id,k.status,k.revision from erp_private.sales_certificates c join erp_private.tax_credit_entries k using(credit_id) where c.certificate_id=${uuid(p.certificate_id)} and c.project_id=${pid} and c.status='Active'`)[0];
  if(!c)fail(403,'This certificate is unavailable to your account.');
  if(!['PENDING','DISPUTED','REJECTED'].includes(c.status))fail(409,'The tax credit of this certificate was already agreed with iTax, so the certificate stays.');
  if(c.status!=='REJECTED')await creditAction(tx,a,{action:'tax_credit_reject',credit_id:c.credit_id,revision:String(c.revision),reason:why});
  await tx`update erp_private.sales_certificates set status='Void',void_reason=${why},voided_by=${a.staff_id},voided_at=now() where certificate_id=${c.certificate_id}`;return {ok:true};
 }
 return await save(tx,a,p,project,monthOf(p.month));
}

// The month's summaries that a new figure would replace, and what stands in the way of one.
function standing(rows:any[],pid:string,ym:string){
 const live=rows.filter(i=>!['Superseded','Discarded'].includes(i.status)),out=live.find(i=>i.project_id!==pid||day(i.starts_on)<ym+'-01'||day(i.ends_on)>monthEnd(ym));
 if(out)return {live,problem:out.project_id!==pid?'The sales of this month are recorded in another engagement of this client. Key them in there.':'The sales of this month are part of a summary that covers more than one month. Correct them through “Amend this period” on that summary.'};
 if(live.some(i=>i.status==='Submitted'))return {live,problem:WAITING};
 return {live,problem:''};
}
const oldSales=async(tx:any,cid:string,ym:string)=>(await tx`select 1 from erp_private.workbook_batches b join erp_private.projects q using(project_id) where q.client_id=${cid} and b.dataset='Sales' and b.archived_at is null and b.period_start<=${monthEnd(ym)}::date and b.period_end>=${ym+'-01'}::date and exists(select 1 from erp_private.workbook_rows r where r.batch_id=b.batch_id) limit 1`).length>0;
const OLD='This month has old invoice-based sales. Use “Replace old sales” on the sales import page first.';
// A figure for the whole month that was already approved is corrected through an amendment, because it can be in the ledger and in a return.
const FINAL='The sales of the whole month are already approved. Open that summary and choose “Amend this period” first.';
async function amendment(tx:any,final:any[]){return final.length?await tx`select amendment_id,import_id from erp_private.import_amendments where import_id=any(${tx.array(final.map(i=>i.import_id))}::uuid[]) and status='Ready' and outcome='Replace'`:[];}
const isFinal=(i:any)=>i.status==='Confirmed'&&!['WEEKLY','MONTH_TO_DATE'].includes(i.coverage_mode);

async function view(tx:any,a:any,project:any,ym:string){
 const pid=project.project_id,cid=project.client_id,rows=await summaries(tx,cid,ym),{live,problem}=standing(rows,pid,ym),last=lastFigure(live,ym),final=live.filter(isFinal);
 const why=problem||(await oldSales(tx,cid,ym)?OLD:'')||(final.length&&!(await amendment(tx,final)).length?FINAL:'')||(ym+'-01'>today()?'This month has not started yet.':'');
 const own=live.find((i:any)=>['Draft','Returned'].includes(i.status)&&i.entry_mode==='Manual'&&i.prepared_by===a.staff_id)||null;
 return {client_name:project.company_name,month:ym,month_end:monthEnd(ym),today:today(),weeks:weeksOf(ym),categories:CATEGORIES,basis:BASIS,note_min:NOTE_MIN,problem:why,last,
  draft:own&&{import_id:own.import_id,status:own.status,ends_on:day(own.ends_on),review_note:own.review_note,entry:own.payload.entry,document_id:own.document_id,certificates:(own.payload.certificates||[]).map((x:any)=>x.line_id),activity_id:own.activity_id},
  history:rows.map((i:any)=>({import_id:i.import_id,starts_on:day(i.starts_on),ends_on:day(i.ends_on),status:i.status,typed:i.entry_mode==='Manual',net:net(i,ym),prepared_by_name:i.prepared_by_name,created_at:i.created_at,reviewed_by_name:i.reviewed_by_name,review_note:i.review_note,basis:i.payload.entry?.basis||[],note:i.payload.entry?.note||''})),
  certificates:(await certificates(tx,pid,cid)).map(shown),
  documents:await tx`select document_id,file_name from erp_private.documents where project_id=${pid} and deleted_at is null and archived_at is null order by uploaded_at desc limit 200`,
  activities:await tx`select activity_id,activity_name from erp_private.client_activities where client_id=${cid} and effective_from<=${monthEnd(ym)}::date and (effective_to is null or effective_to>=${ym+'-01'}::date) order by activity_name`,
  me:{staff_id:a.staff_id,category_code:a.category_code}};
}

async function save(tx:any,a:any,p:any,project:any,ym:string){
 const pid=project.project_id,cid=project.client_id,end=date(p.ends_on),start=ym+'-01';
 if(!end||end<start||end>monthEnd(ym))fail(400,'Choose a date in this month.');if(end>today())fail(400,'Sales cannot be keyed in to a future date.');
 await assertSupportedPeriod(tx,cid,start);
 const {live,problem}=standing(await summaries(tx,cid,ym),pid,ym);if(problem)fail(409,problem);if(await oldSales(tx,cid,ym))fail(409,OLD);
 const drafts=live.filter((i:any)=>i.status!=='Confirmed'),replaced=live.filter((i:any)=>i.status==='Confirmed'),other=drafts.find((i:any)=>i.prepared_by!==a.staff_id||i.entry_mode!=='Manual');
 if(other)fail(409,`${other.entry_mode==='Manual'?'A typed figure':'An uploaded sales file'} of ${other.prepared_by_name||'another person'} for this month is not submitted yet. It is submitted or discarded first.`);
 const last=lastFigure(replaced,ym);
 if(p.seen!==last.import_ids.join(','))fail(409,'The last figure changed while this page was open. Open it again.');
 if(last.as_of&&end<last.as_of)fail(400,`Sales are already in up to ${last.as_of}. Choose that date or a later one.`);
 const final=replaced.filter(isFinal),ready=await amendment(tx,final);if(final.length&&ready.length<final.length)fail(409,FINAL);
 const basis=[...new Set((Array.isArray(p.basis)?p.basis:[]).map((x:any)=>choice(x,BASIS)))],note=text(p.note||'',2000,false);
 if(!basis.length)fail(400,'Tick what informed these sales.');if(note.length<NOTE_MIN)fail(400,`Say what informed these sales, in at least ${NOTE_MIN} characters.`);
 // A certificate is counted once: only a line with no eTIMS invoice that is dated in this month up to the chosen date.
 const all=(await certificates(tx,pid,cid)).map(shown),ids=[...new Set((Array.isArray(p.certificates)?p.certificates:[]).map(uuid))],picked=ids.map(x=>all.find((l:any)=>l.line_id===x));
 for(const l of picked){if(!l||l.sale_date<start||l.sale_date>end)fail(400,'A chosen certificate is not dated in this period.');if(l.state!=='No eTIMS invoice')fail(400,`Certificate ${l.certificate_no} cannot be counted: ${l.detail||l.state}.`);}
 const counted=replaced.flatMap((i:any)=>i.payload.certificates||[]),built=buildEntry({month:ym,last,given:p.rows,certificates:picked,before:counted});
 if(built.issues.length)fail(400,built.issues[0]);
 if(!built.groups.some((g:any)=>g.net)&&p.nil!==true)fail(400,'The sales to date are nil. Tick that there were no sales to confirm it.');
 let doc:string|null=null;if(p.document_id){doc=uuid(p.document_id);if(!(await tx`select 1 from erp_private.documents where document_id=${doc} and project_id=${pid} and deleted_at is null and archived_at is null`).length)fail(400,'Choose a document of this engagement.');}
 if(!(await tx`select erp_private.tax_period_open(${pid}::uuid,${start}::date,${end}::date) open`)[0].open)fail(409,'A return for this period is submitted or locked. It needs an amended return.');
 for(const i of drafts)await periodImportAction(tx,a,{action:'period_import_discard',project_id:pid,import_id:i.import_id,revision:String(i.revision),reason:'Replaced by a newer typed figure'},null);
 const activity=await importActivity(tx,cid,start,end,p.activity_id,'Sales'),mode=coverageOf(ym,end,today());
 const payload={groups:built.groups,issues:[],source_count:built.lines.length,duplicate_count:0,credit_basis:'After credit notes',original_credit_basis:'After credit notes',amount_basis:'Typed by staff',vat_calculated:true,vat_basis:'Worked out from the sales category unless it was typed.',source_type:'ETIMS',coverage_mode:mode,
  entry:{basis,note,last_as_of:last.as_of,lines:built.lines,nil:p.nil===true},
  certificates:picked.map((l:any)=>({line_id:l.line_id,kind:l.kind,certificate_no:l.certificate_no,customer_name:l.customer_name,sale_date:l.sale_date,net:l.net,vat_category:l.vat_category}))};
 const hash=await digest({entry:'Typed sales',pid,start,end,payload,replaces:last.import_ids,at:new Date().toISOString()});
 const saved=(await tx`insert into erp_private.period_imports(project_id,client_id,document_id,entry_mode,kind,source_type,coverage_mode,starts_on,ends_on,payload,source_hash,source_members,replaces_ids,prepared_by,activity_id,notes)
  values(${pid},${cid},${doc},'Manual','Sales','ETIMS',${mode},${start}::date,${end}::date,${tx.json(payload)},${hash},${tx.json([{name:'Typed sales',profile:'MANUAL-SALES-v1'}])},${tx.array(last.import_ids)}::uuid[],${a.staff_id},${activity},${note}) returning import_id,revision`)[0];
 for(const m of ready)await tx`update erp_private.import_amendments set status='Replacement saved',replacement_import_id=${saved.import_id} where amendment_id=${m.amendment_id} and status='Ready'`;
 if(p.submit===true)await periodImportAction(tx,a,{action:'period_import_submit',project_id:pid,import_id:saved.import_id,revision:String(saved.revision)},null);
 return {ok:true,import_id:saved.import_id,submitted:p.submit===true};
}

async function addCertificate(tx:any,a:any,p:any,project:any){
 const pid=project.project_id,cid=project.client_id,kind=choice(p.tax_kind,Object.keys(KINDS)),no=text(p.certificate_no,60),on=date(p.certificate_date),pin=String(p.customer_pin||'').trim().toUpperCase(),name=text(p.customer_name,200);
 if(no.length<3)fail(400,'Enter the certificate number (at least 3 characters).');if(!on||on>today())fail(400,'Enter the date of the certificate. It cannot be in the future.');
 if(!PIN_RE.test(pin))fail(400,'Enter the customer’s PIN in the KRA format: a letter, nine digits and a letter.');if(pin===String(project.kra_pin||'').toUpperCase())fail(400,'The customer cannot be the client itself.');
 if(name.length<2)fail(400,'Enter the name of the customer.');
 const given=Array.isArray(p.lines)?p.lines:[];if(!given.length||given.length>MAX_LINES)fail(400,`Enter between 1 and ${MAX_LINES} sales for the certificate.`);
 const lines=given.map((l:any)=>({sale_date:date(l.sale_date)||on,invoice_no:text(l.invoice_no||'',40,false)||null,net:paid(l.net,'the amount before VAT'),vat_category:choice(l.vat_category,CATEGORIES),tax_withheld:paid(l.tax_withheld,'the tax withheld')}));
 for(const l of lines){if(l.sale_date>on)fail(400,'The sale cannot be dated after its certificate.');if(l.tax_withheld>l.net)fail(400,'The tax withheld cannot be more than the amount before VAT.');await assertSupportedPeriod(tx,cid,l.sale_date.slice(0,7)+'-01');}
 if((await tx`select 1 from erp_private.sales_certificates where client_id=${cid} and tax_kind=${kind} and lower(btrim(certificate_no))=lower(${no}) and status='Active'`).length)fail(409,'This certificate is already entered.');
 // The tax withheld becomes a tax credit of the month of the certificate. It waits there for the usual check against iTax.
 const total=Math.round(lines.reduce((n:number,l:any)=>n+l.tax_withheld*100,0))/100,credit=await creditAction(tx,a,{action:'tax_credit_add',project_id:pid,credit_type:kind,period_start:on.slice(0,7)+'-01',period_end:monthEnd(on.slice(0,7)),source_reference:no,source_document_id:p.document_id||null,erp_amount:total});
 const made=(await tx`insert into erp_private.sales_certificates(client_id,project_id,tax_kind,certificate_no,certificate_date,customer_pin,customer_name,document_id,credit_id,entered_by) values(${cid},${pid},${kind},${no},${on}::date,${pin},${name},${p.document_id?uuid(p.document_id):null},${credit.credit_id},${a.staff_id}) returning certificate_id`)[0];
 for(const l of lines){
  await tx`insert into erp_private.sales_certificate_lines(certificate_id,client_id,project_id,sale_date,invoice_no,net,vat_category,tax_withheld) values(${made.certificate_id},${cid},${pid},${l.sale_date}::date,${l.invoice_no},${l.net},${l.vat_category},${l.tax_withheld})`;
  if(kind==='WHT_VAT'&&l.invoice_no)await whtVatAction(tx,a,{action:'whtvat_certificate_line',client_id:cid,project_id:pid,credit_id:credit.credit_id,withholder_pin:pin,withholder_name:name,certificate_no:no,certificate_date:on,invoice_no:l.invoice_no,invoice_date:l.sale_date,invoice_net:l.net,vat_withheld:l.tax_withheld});
 }
 return {ok:true,certificate_id:made.certificate_id,tax_credit:total};
}
