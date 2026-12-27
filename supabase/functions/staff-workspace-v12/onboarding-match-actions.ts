import {fail,fileType,text,uuid,choice} from './validation.mjs';
import {readWorkbookSheet} from './workbook-reader.mjs';
import {checkWorkbookZip} from './workspace-rules.mjs';
import {cleanCell} from './suite-rules.mjs';
import {today} from './suite-actions.ts';
import {attempt} from './bulk-setup-actions.ts';
import {clientMasterAction} from './client-master-actions.ts';
import {MAX_ROWS,UPLOAD_FIELDS,NEVER_LOADED,DECISIONS,columnFor,headKey,labelOf,matchRow,nameKey,planRow,canUseFile} from './onboarding-match-rules.mjs';
import {outstandingItems} from './onboarding-register-rules.mjs';
// Bulk client onboarding (the Partner's request of 27 Dec 2026): match an uploaded workbook to the clients already in the ERP, fill only what is empty and supported,
// and keep every difference for a person to decide. The rules are in onboarding-match-rules.mjs; the records in 20270211100000_onboarding_match_and_draft_projects.sql.
// New clients are still added through the existing client import, and every filled value still waits for a different person to verify it.
const ACTIONS=['bulk_setup_match_list','bulk_setup_match_read','bulk_setup_match_confirm','bulk_setup_match_decide'];
const REGISTER='client_setup_outstanding_read';
const LEADERS=['PARTNER','MANAGER'],KINDS=['Online register','Prior record','Import','Client statement'];
const leader=(a:any)=>{if(!LEADERS.includes(a.category_code))fail(403,'A Manager or Partner uploads and decides onboarding information.');};
const audit=(tx:any,a:any,action:string,key:string,after:any)=>tx`insert into erp_private.audit_events(actor_auth_id,database_role,table_name,action,record_key,after_values) values(${a.auth_user_id},current_user,'onboarding_match_batches',${action},${key},${tx.json(after)})`;
const reference=(evidence:string,b:{file_name:string},row:number)=>`${evidence} (${b.file_name.slice(0,60)}, row ${row})`.slice(0,300);

async function context(tx:any,ids:string[]|null){
 const clients=await tx`select client_id,company_name,kra_pin,primary_sector,branch_location,year_end_month,year_end_day from erp_private.clients
  where deleted_at is null and record_status<>'Archived' and (${ids===null} or client_id=any(${tx.array(ids||[])}::uuid[])) and erp_private.client_allowed(client_id)`;
 const facts=new Map<string,any>();
 const wanted=clients.map((c:any)=>c.client_id);
 if(wanted.length)for(const f of await tx`select client_id,field_key,value,status from erp_private.client_field_facts where status<>'Superseded' and client_id=any(${tx.array(wanted)}::uuid[])`){
  if(!facts.has(f.client_id))facts.set(f.client_id,{});facts.get(f.client_id)[f.field_key]={value:f.value,status:f.status};}
 const sectors=(await tx`select name from erp_private.sectors where deleted_at is null order by name`).map((x:any)=>x.name);
 return {clients,facts,sectors};
}
// Writes one row's plan for one client: the empty fields as recorded facts, and one record for each field that was filled, differs or was left out.
async function save(tx:any,a:any,b:any,rowId:string,rowNo:number,client:any,plan:any){
 const fresh=new Set<string>(),facts=[];
 const waiting=new Set((await tx`select field_key,file_value from erp_private.onboarding_match_items where client_id=${client.client_id} and outcome='Conflict' and decision is null`).map((x:any)=>x.field_key+'\n'+x.file_value));
 for(const i of plan.fill){
  if(i.field_key==='kra_pin'||i.field_key==='primary_sector'||i.field_key==='branch_location'){
   // The record is filled only while the field is still empty. A PIN another client already has is refused by the database.
   const done=i.field_key==='kra_pin'?await tx`update erp_private.clients set kra_pin=${i.file_value} where client_id=${client.client_id} and kra_pin is null returning client_id`
    :i.field_key==='primary_sector'?await tx`update erp_private.clients set primary_sector=${i.file_value} where client_id=${client.client_id} and primary_sector is null returning client_id`
    :await tx`update erp_private.clients set branch_location=${i.file_value} where client_id=${client.client_id} and branch_location is null returning client_id`;
   if(!done.length)fail(409,`The ${labelOf(i.field_key)} of this client changed while the file was being read. Upload the file again.`);
  }else facts.push({field_key:i.field_key,value:i.file_value,source_reference:reference(i.evidence,b,rowNo)});
  fresh.add(i.field_key);
 }
 if(facts.length){
  await tx`insert into erp_private.client_field_facts(client_id,field_key,value,source_kind,source_reference,recorded_by) select ${client.client_id}::uuid,x.field_key,x.value,${b.source_kind},x.source_reference,${a.staff_id}::uuid from jsonb_to_recordset(${tx.json(facts)}::jsonb) x(field_key text,value text,source_reference text)`;
  await tx`insert into erp_private.client_setup_milestones(client_id,milestone,reached_by,detail) values(${client.client_id},'Started',${a.staff_id},${tx.json({first_field:'onboarding upload',batch_ref:b.batch_ref})}) on conflict do nothing`;
 }
 // The same open difference is kept once, however often the file is uploaded.
 const items=[...plan.fill,...plan.conflicts.filter((i:any)=>!waiting.has(i.field_key+'\n'+i.file_value)),...plan.left].map((i:any)=>({field_key:i.field_key,file_value:i.file_value,evidence:i.evidence||null,outcome:i.outcome,detail:i.detail||null,current_value:i.current_value||null,current_source:i.current_source||null}));
 if(items.length)await tx`insert into erp_private.onboarding_match_items(row_id,client_id,field_key,file_value,evidence,outcome,detail,current_value,current_source)
  select ${rowId}::uuid,${client.client_id}::uuid,x.field_key,x.file_value,x.evidence,x.outcome,x.detail,x.current_value,x.current_source from jsonb_to_recordset(${tx.json(items)}::jsonb) x(field_key text,file_value text,evidence text,outcome text,detail text,current_value text,current_source text)`;
 return [...fresh];
}
const show=(p:any)=>({filled:p.fill.map((i:any)=>({field:labelOf(i.field_key),value:i.file_value,evidence:i.evidence})),conflicts:p.conflicts.map((i:any)=>({field:labelOf(i.field_key),file:i.file_value,current:i.current_value,source:i.current_source})),left:p.left.map((i:any)=>({field:labelOf(i.field_key),value:i.file_value,why:i.detail})),same:p.same});
const total=(rows:any[],k:string)=>rows.reduce((n,r)=>n+(r[k]||0),0);

export async function onboardingMatchStage(tx:any,a:any,f:FormData){
 leader(a);
 const mode=choice(f.get('mode')||'preview',['preview','save']),kind=choice(f.get('source_kind'),KINDS);
 const file=f.get('file');if(!(file instanceof File))fail(400,'Choose an Excel workbook.');
 const bytes=new Uint8Array(await file.arrayBuffer());
 if(fileType(file.name,bytes)!=='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')fail(400,'Use an XLSX workbook.');checkWorkbookZip(bytes);
 const sheet=(await readWorkbookSheet(bytes,null)).sheet,cells=(r:number)=>Array.from({length:sheet.columnCount},(_,i)=>sheet.getRow(r).getCell(i+1).value);
 const plain=(v:any)=>v&&typeof v==='object'&&'formula' in v?'':v instanceof Date?v.toISOString().slice(0,10):cleanCell(v);
 let head=0,cols:(string|null)[]=[];
 for(let r=1;r<=Math.min(sheet.rowCount,15)&&!head;r++){const c=cells(r).map(v=>columnFor(plain(v)));if(c.includes('kra_pin')||c.includes('company_name')){head=r;cols=c;}}
 if(!head)fail(400,'The first sheet needs a heading row with “Client Name” or “KRA PIN”.');
 const twice=cols.find((c,i)=>c&&cols.indexOf(c)!==i);if(twice)fail(400,`Two columns mean the same thing: ${labelOf(twice)}. Keep one.`);
 if(!cols.some(c=>c&&UPLOAD_FIELDS.includes(c)))fail(400,'The sheet has no column with client information to match, for example “Registered address”, “Contact phone” or “County”.');
 const titles=cells(head).map(plain),ignored=titles.filter((t:string,i:number)=>t&&!cols[i]);
 const withheld=titles.filter((t:string)=>t&&(NEVER_LOADED.includes(headKey(t))||NEVER_LOADED.some(k=>headKey(labelOf(k))===headKey(t))||/(^|_)(id|passport)(_|$)/.test(headKey(t))));
 const rows:any[]=[];
 for(let r=head+1;r<=sheet.rowCount;r++){
  const raw=cells(r).map(plain);if(raw.every(v=>!String(v??'').trim()))continue;
  if(rows.length>=MAX_ROWS)fail(400,`Load up to ${MAX_ROWS} clients at a time. Split the workbook.`);
  const v:any={};cols.forEach((c,i)=>{if(c&&String(raw[i]??'').trim())v[c]=String(raw[i]).trim().slice(0,600);});rows.push({row:r,name:v.company_name||'',pin:String(v.kra_pin||'').replace(/\s+/g,'').toUpperCase(),values:v});
 }
 if(!rows.length)fail(400,'The workbook has no rows.');
 if(mode==='save')await tx`select pg_advisory_xact_lock(hashtextextended('onboarding-match',0))`;
 const ctx=await context(tx,null),byId=new Map(ctx.clients.map((c:any)=>[c.client_id,c])),taken=new Map<string,number>(),out:any[]=[];
 const reserved=new Set((await tx`select h.sheet_pin,h.sheet_name from erp_private.onboarding_match_rows h where h.status='Held'`).map((h:any)=>(h.sheet_pin||'')+'|'+nameKey(h.sheet_name)));
 for(const r of rows){
  let m:any=matchRow({name:r.name,pin:r.pin},ctx.clients);
  if(m.status==='Matched'&&taken.has(m.client_id))m={status:'No client',client_id:null,candidates:[],reason:`This client is already on row ${taken.get(m.client_id)} of the file. Only the first row is used.`};
  if(m.status==='Held'&&reserved.has(r.pin+'|'+nameKey(r.name)))m={status:'No client',client_id:null,candidates:[],reason:'This row is already waiting for a decision from an earlier upload.'};
  if(m.client_id)taken.set(m.client_id,r.row);
  const client:any=m.client_id?byId.get(m.client_id):null,plan=client?planRow({values:r.values,pin:null,client,facts:ctx.facts.get(m.client_id)||{},sectors:ctx.sectors}):null;
  out.push({...r,...m,client,plan,filled:plan?.fill.length||0,conflicts:plan?.conflicts.length||0,left_out:plan?.left.length||0,same:plan?.same||0});
 }
 const summary={rows:out.length,matched:out.filter(r=>r.status==='Matched').length,held:out.filter(r=>r.status==='Held').length,no_client:out.filter(r=>r.status==='No client').length,filled:total(out,'filled'),same:total(out,'same'),conflicts:total(out,'conflicts'),left_out:total(out,'left_out')};
 const sha=[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(b=>b.toString(16).padStart(2,'0')).join('');
 const earlier=(await tx`select batch_ref,uploaded_at from erp_private.onboarding_match_batches where file_sha256=${sha} order by uploaded_at desc limit 1`)[0];
 const notes=[...(earlier?[`This file was already uploaded as ${earlier.batch_ref}. Only what is still empty is filled.`]:[]),...(withheld.length?[`Not read, because ID and passport numbers are not kept in the ERP: ${withheld.join(', ')}.`]:[]),...(ignored.filter((t:string)=>!withheld.includes(t)).length?[`Columns not used: ${ignored.filter((t:string)=>!withheld.includes(t)).join(', ').slice(0,400)}.`]:[])];
 const view=out.map(r=>({row:r.row,name:r.name,pin:r.pin||null,status:r.status,reason:r.reason,client:r.client?.company_name||null,candidates:(r.candidates||[]).map((id:string)=>(byId.get(id) as any)?.company_name),...(r.plan?show(r.plan):{filled:[],conflicts:[],left:[],same:0})}));
 if(mode==='preview')return {status:'PREVIEW',file_sha256:sha,summary,notes,rows:view,message:'Nothing has been saved yet.'};
 if(String(f.get('file_sha256')||'')!==sha)fail(409,'This is not the file you previewed. Preview it again.');
 const ref='OM-'+today().replaceAll('-','')+'-'+crypto.randomUUID().slice(0,4).toUpperCase();
 const b={batch_id:crypto.randomUUID(),batch_ref:ref,file_name:String(file.name).slice(0,200),source_kind:kind};
 await tx`insert into erp_private.onboarding_match_batches(batch_id,batch_ref,file_name,file_sha256,source_kind,row_count,summary,uploaded_by) values(${b.batch_id},${ref},${b.file_name},${sha},${kind},${out.length},${tx.json(summary)},${a.staff_id})`;
 for(const r of out){
  const rowId=crypto.randomUUID(),keep=r.status==='Held'?Object.fromEntries(Object.entries(r.values).filter(([k])=>!['company_name','kra_pin'].includes(k))):{};
  await tx`insert into erp_private.onboarding_match_rows(row_id,batch_id,row_no,sheet_name,sheet_pin,status,reason,client_id,candidate_ids,file_values,filled,same,conflicts,left_out)
   values(${rowId},${b.batch_id},${r.row},${r.name.slice(0,200)||null},${r.pin.slice(0,40)||null},${r.status},${r.reason},${r.client_id},${tx.array(r.candidates||[])}::uuid[],${tx.json(keep)},${r.filled},${r.same},${r.conflicts},${r.left_out})`;
  if(r.plan)await save(tx,a,b,rowId,r.row,r.client,r.plan);
 }
 await audit(tx,a,'ONBOARDING_UPLOAD_SAVED',b.batch_id,{batch_ref:ref,...summary});
 return {status:'SAVED',batch_id:b.batch_id,batch_ref:ref,summary,notes,message:`Saved as ${ref}: ${summary.filled} empty field${summary.filled===1?'':'s'} filled, ${summary.conflicts} difference${summary.conflicts===1?'':'s'} and ${summary.held} uncertain match${summary.held===1?'':'es'} to decide. A different person still verifies the client details that were filled.`};
}

async function batchView(tx:any,a:any,id:string){
 const b=(await tx`select b.*,erp_private.staff_name(b.uploaded_by) uploaded_by_name from erp_private.onboarding_match_batches b where b.batch_id=${id}`)[0];if(!b)fail(404,'That upload was not found.');
 const rows=await tx`select r.row_id,r.row_no,r.sheet_name,r.sheet_pin,r.status,r.reason,r.client_id,c.company_name,r.filled,r.same,r.conflicts,r.left_out,r.decision_note,r.decided_at,erp_private.staff_name(r.decided_by) decided_by_name,
   coalesce((select json_agg(json_build_object('client_id',x.client_id,'company_name',x.company_name,'kra_pin',x.kra_pin) order by array_position(r.candidate_ids,x.client_id)) from erp_private.clients x where x.client_id=any(r.candidate_ids) and x.deleted_at is null),'[]'::json) candidates
  from erp_private.onboarding_match_rows r left join erp_private.clients c using(client_id) where r.batch_id=${id} order by r.row_no`;
 const items=await tx`select i.*,r.row_no,c.company_name,erp_private.staff_name(i.decided_by) decided_by_name from erp_private.onboarding_match_items i join erp_private.onboarding_match_rows r using(row_id) join erp_private.clients c on c.client_id=i.client_id where r.batch_id=${id} order by r.row_no,i.created_at,i.field_key`;
 return {batch:{batch_id:b.batch_id,batch_ref:b.batch_ref,file_name:b.file_name,source_kind:b.source_kind,uploaded_at:b.uploaded_at,uploaded_by_name:b.uploaded_by_name,row_count:b.row_count},rows,
  items:items.map((i:any)=>({item_id:i.item_id,row_no:i.row_no,client_id:i.client_id,company_name:i.company_name,field:labelOf(i.field_key),file_value:i.file_value,evidence:i.evidence,outcome:i.outcome,detail:i.detail,current_value:i.current_value,current_source:i.current_source,decision:i.decision,decision_reason:i.decision_reason,decided_by_name:i.decided_by_name,can_use_file:canUseFile(i)&&!!i.evidence}))};
}
export async function onboardingMatchAction(tx:any,a:any,p:any):Promise<any>{
 if(p.action===REGISTER)return await register(tx,a);
 if(!ACTIONS.includes(p.action))return undefined;
 leader(a);
 if(p.action==='bulk_setup_match_list')return {batches:await tx`select b.batch_id,b.batch_ref,b.file_name,b.uploaded_at,erp_private.staff_name(b.uploaded_by) uploaded_by_name,b.row_count,b.summary,
   (select count(*)::int from erp_private.onboarding_match_rows r where r.batch_id=b.batch_id and r.status='Held') held,
   (select count(*)::int from erp_private.onboarding_match_items i join erp_private.onboarding_match_rows r using(row_id) where r.batch_id=b.batch_id and i.outcome='Conflict' and i.decision is null) open_differences
  from erp_private.onboarding_match_batches b order by b.uploaded_at desc limit 50`,source_kinds:KINDS};
 if(p.action==='bulk_setup_match_read')return await batchView(tx,a,uuid(p.batch_id));
 if(p.action==='bulk_setup_match_confirm'){
  // A person says which client a held row belongs to, or that it is none of them. Only then are its values compared and the empty fields filled.
  const r=(await tx`select r.*,b.batch_ref,b.file_name,b.source_kind from erp_private.onboarding_match_rows r join erp_private.onboarding_match_batches b using(batch_id) where r.row_id=${uuid(p.row_id)} for update of r`)[0];
  if(!r)fail(404,'That row was not found.');if(r.status!=='Held')fail(409,'This row has already been decided.');
  const note=text(p.note||'',500,false).trim();if(note.length<5)fail(400,'Say how you know (at least 5 characters).');
  if(!p.client_id){await tx`update erp_private.onboarding_match_rows set status='Not this client',decided_by=${a.staff_id},decided_at=now(),decision_note=${note} where row_id=${r.row_id}`;return await batchView(tx,a,r.batch_id);}
  const cid=uuid(p.client_id),ctx=await context(tx,[cid]),client=ctx.clients[0];if(!client)fail(403,'This client is unavailable to your account.');
  const clash=r.sheet_pin?(await tx`select company_name from erp_private.clients where kra_pin=${r.sheet_pin} and client_id<>${cid} and deleted_at is null`)[0]:null;
  // The file's PIN belongs to someone else, so the row's PIN is left out and the person's note explains the choice.
  const plan=planRow({values:r.file_values,pin:clash?null:r.sheet_pin,client,facts:ctx.facts.get(cid)||{},sectors:ctx.sectors});
  await tx`update erp_private.onboarding_match_rows set status='Matched',client_id=${cid},filled=${plan.fill.length},same=${plan.same},conflicts=${plan.conflicts.length},left_out=${plan.left.length},decided_by=${a.staff_id},decided_at=now(),decision_note=${note} where row_id=${r.row_id}`;
  const done=await attempt(tx,true,t=>save(t,a,r,r.row_id,r.row_no,client,plan));if(!done.ok)fail(409,done.reason||'This row could not be saved.');
  return await batchView(tx,a,r.batch_id);
 }
 // bulk_setup_match_decide: one difference, one decision, one reason.
 const i=(await tx`select i.*,r.batch_id,r.row_no,b.file_name,b.source_kind from erp_private.onboarding_match_items i join erp_private.onboarding_match_rows r using(row_id) join erp_private.onboarding_match_batches b using(batch_id) where i.item_id=${uuid(p.item_id)} for update of i`)[0];
 if(!i)fail(404,'That difference was not found.');if(i.outcome!=='Conflict'||i.decision)fail(409,'This difference has already been decided.');
 const decision=choice(p.decision,DECISIONS),reason=text(p.reason||'',500,false).trim();if(reason.length<5)fail(400,'Say why, in at least 5 characters.');
 if(decision==='Use the file'){
  if(!i.evidence)fail(400,'The file does not say what supports this value. Correct it on the client’s own screen with its evidence, then choose “Corrected by hand”.');
  if(!canUseFile(i))fail(400,`The ${labelOf(i.field_key)} is on the client record. Correct it on the client’s own screen, then choose “Corrected by hand”.`);
  const changed=()=>fail(409,'The value on file changed after this upload. Check the client and decide again.');
  if(i.current_source==='Client record'){
   const done=i.field_key==='primary_sector'?await tx`update erp_private.clients set primary_sector=${i.file_value} where client_id=${i.client_id} and primary_sector=${i.current_value} returning client_id`
    :await tx`update erp_private.clients set branch_location=${i.file_value} where client_id=${i.client_id} and branch_location=${i.current_value} returning client_id`;
   if(!done.length)changed();
  }else{
   const live=(await tx`select value from erp_private.client_field_facts where client_id=${i.client_id} and field_key=${i.field_key} and status<>'Superseded'`)[0];if(live?.value!==i.current_value)changed();
   // The ordinary single-field action: the old value is kept as superseded and the new one waits for a different person to verify it.
   await clientMasterAction(tx,a,{action:'client_master_record',client_id:i.client_id,field_key:i.field_key,value:i.file_value,source_kind:i.source_kind,source_reference:reference(i.evidence,i,i.row_no),reason});
  }
 }
 await tx`update erp_private.onboarding_match_items set decision=${decision},decided_by=${a.staff_id},decided_at=now(),decision_reason=${reason} where item_id=${i.item_id}`;
 return await batchView(tx,a,i.batch_id);
}

// The outstanding-items register: read from the records each time it is opened, so an item leaves the list when the work is done and nobody ticks it off.
async function register(tx:any,a:any){
 if(['INTERN','ADMIN'].includes(a.category_code))fail(403,'The outstanding items are for staff who work on client set-up.');
 const now=today(),lead=LEADERS.includes(a.category_code);
 const rows=await tx`select c.client_id,c.company_name,c.legal_structure,c.legal_entity_type,c.entity_evidence,c.year_end_month,c.year_end_day,erp_private.client_classification_pending(c.client_id) pending,
   exists(select 1 from erp_private.client_firm_links l where l.client_id=c.client_id and l.deleted_at is null) linked,
   (select v.status from erp_private.client_chart_versions v where v.client_id=c.client_id order by (v.status='Approved') desc,(v.status='Draft') desc,v.prepared_at desc limit 1) chart,
   pv.follow_up_on::text follow_up_on,pv.version_id is not null provisional,
   erp_private.chart_outstanding(c.client_id,coalesce(pv.effective_from,${now}::date)) needs,
   (select count(*)::int from erp_private.client_field_facts f where f.client_id=c.client_id and f.status='Recorded') unverified,
   (select count(*)::int from erp_private.onboarding_match_items i where i.client_id=c.client_id and i.outcome='Conflict' and i.decision is null) differences,
   (select json_agg(json_build_object('status',p.status,'service_code',p.service_code,'project_name',p.project_name,'obligations',coalesce(cardinality(s.obligations),0))) from erp_private.projects p left join erp_private.project_schedules s on s.project_id=p.project_id and s.deleted_at is null where p.client_id=c.client_id and p.deleted_at is null and p.status<>'Archived') projects,
   (select string_agg(distinct erp_private.staff_name(m.staff_id),', ') from erp_private.client_team_members m where m.client_id=c.client_id and m.ended_at is null and m.role='PREPARER') preparer
  from erp_private.clients c left join lateral(select x.version_id,x.follow_up_on,v.effective_from from erp_private.client_chart_provisional x join erp_private.client_chart_versions v using(version_id) where x.client_id=c.client_id and x.status='Open' and v.status='Approved' order by v.effective_from desc,v.reviewed_at desc limit 1) pv on true
  where c.deleted_at is null and c.service_status='Active' and c.record_status<>'Archived' and erp_private.client_allowed(c.client_id) order by c.company_name limit 2000`;
 const seesProjects=lead||a.category_code==='SUPERVISOR';
 const items=rows.flatMap((c:any)=>outstandingItems(c,{seesProjects}).map((i:any)=>({client_id:c.client_id,company_name:c.company_name,preparer:c.preparer||null,follow_up_on:c.follow_up_on||null,overdue:!!c.follow_up_on&&c.follow_up_on<now,...i})));
 const held=lead?await tx`select r.row_id,r.batch_id,b.batch_ref,r.row_no,r.sheet_name,r.reason from erp_private.onboarding_match_rows r join erp_private.onboarding_match_batches b using(batch_id) where r.status='Held' order by b.uploaded_at desc,r.row_no limit 500`:[];
 return {clients:rows.length,items,held,can_decide:lead,note:'Read from the records now. An item leaves this list when the work itself is done.'};
}
