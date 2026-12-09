import {fail,fileType,text} from './validation.mjs';
import {readWorkbookSheet} from './workbook-reader.mjs';
import {workbook} from './workbook-file.ts';
import {checkWorkbookZip} from './workspace-rules.mjs';
import {requireAssistantEntryAuthorised} from './policy-actions.ts';
import {ACTION,AREAS,HEADERS,SHEET,currentBaseline,fingerprint,makeSnapshot,previewRows,worksheetRows} from './readiness-queue-rules.mjs';

const preparers=['ASSISTANT','SUPERVISOR'];
const staff=[...preparers,'MANAGER','PARTNER'];
const uuidPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const normalName=(v:any)=>String(v??'').trim().replace(/\s+/g,' ').toLowerCase();
const GROUP=40;
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Nairobi'}).format(new Date());
const lockClient=(tx:any,id:string)=>tx`select pg_advisory_xact_lock(hashtextextended(${id+'-readiness'},0))`;

function protectedClients(){
 const ids=(Deno.env.get('PCL_READINESS_EXCLUDED_CLIENT_IDS')||'').split(',').map(id=>id.trim().toLowerCase());
 if(!ids.every(id=>uuidPattern.test(id)))fail(503,'Client readiness requires the workspace protection list to be configured.');
 return new Set(ids);
}

async function loadSnapshots(tx:any,a:any,ids:string[]|null=null,names:string[]=[]){
 const excluded=protectedClients();
 if(ids && !ids.length && !names.length)return [];
 const day=today();
 const data=await tx`select c.client_id id,c.company_name name,c.service_status state,c.revision,c.vat_categories_sold vat,c.opening_balance_status "openingStatus",
 erp_private.client_readiness_stamps(c.client_id) stamps,
  jsonb_build_object('identity',concat_ws(' · ',c.company_name,c.legal_entity_type),
  'registration',concat_ws(' · ',c.incorporation_date::text,(select f.value from erp_private.client_field_facts f where f.client_id=c.client_id and f.field_key='registration_number' and f.status<>'Superseded' limit 1)),
  'year_end',case when c.year_end_month is not null then concat(c.year_end_day,'/',c.year_end_month) end,
  'contacts',(select concat(count(*),' contacts recorded') from erp_private.client_contacts d where d.client_id=c.client_id and d.deleted_at is null),
  'activities',(select string_agg(a.activity_name,', ' order by a.activity_id) from erp_private.client_activities a where a.client_id=c.client_id and a.effective_to is null)) facts,
 (select jsonb_object_agg(k.code,jsonb_build_object('status',s.status,'revision',s.revision,'approved',s.approved_digest,
   'current',erp_private.client_setup_section_digest(c.client_id,k.code)))
  from unnest(array['identity','registration','ownership','contacts','activities','year_end','permanent_file','engagement','tax']) k(code)
  left join erp_private.client_setup_sections s on s.client_id=c.client_id and s.section_code=k.code) sections,
 (select jsonb_agg(e.document_reference order by e.evidence_id) from erp_private.client_kyc_evidence e where e.client_id=c.client_id and e.deleted_at is null and e.document_reference is not null) refs,
 (select jsonb_agg(jsonb_build_object('status',t.status,'obligations',t.obligations,'from',t.effective_from,'to',t.effective_to,'revision',t.revision) order by t.profile_id) from erp_private.client_tax_profiles t where t.client_id=c.client_id and t.deleted_at is null) tax,
 (select jsonb_agg(distinct o.evidence_reference order by o.evidence_reference) from erp_private.client_tax_obligations o where o.client_id=c.client_id and nullif(o.evidence_reference,'') is not null and o.is_selected) "taxRefs",
 (select jsonb_build_object('verified',k.verified_at,'due',k.review_due,'edd',k.is_pep or k.risk_rating='High','eddOk',k.edd_approved_at is not null) from erp_private.client_compliance k where k.client_id=c.client_id and k.deleted_at is null) kyc,
 (select jsonb_build_object('stage',a.stage,'decision',a.decision,'screening',a.screening_status,'edd',a.edd_required,'due',a.next_review,'revision',a.revision) from erp_private.client_aml_profiles a where a.client_id=c.client_id) aml,
 (select jsonb_build_object('id',v.version_id,'status',v.status,'effective',v.effective_from,'revision',v.revision) from erp_private.client_chart_versions v where v.client_id=c.client_id and v.effective_from<=${day}::date order by (v.status='Approved') desc,v.effective_from desc,v.created_at desc limit 1) chart,
 (select jsonb_agg(jsonb_build_object('ref',l.reference,'signed',l.signed_on,'expires',l.expires_on,'confirmed',l.confirmed_at is not null) order by l.record_id) from erp_private.client_letter_records l where l.client_id=c.client_id and l.superseded_at is null) letters,
 (select jsonb_agg(jsonb_build_object('name',a.activity_name,'pack',a.pack_code,
  'policy',(select jsonb_build_array(s.inventory_method,s.count_frequency,s.effective_from,s.valuation_basis) from erp_private.stock_policy_versions s where s.client_id=c.client_id and s.activity_id=a.activity_id and s.effective_from<=${day}::date order by s.effective_from desc limit 1),
  'categories',(select jsonb_agg(s.stock_class order by s.category_id) from erp_private.stock_categories s where s.client_id=c.client_id and (s.activity_id=a.activity_id or s.activity_id is null))) order by a.activity_id)
  from erp_private.client_activities a where a.client_id=c.client_id and a.effective_from<=${day}::date and (a.effective_to is null or a.effective_to>=${day}::date)) stock,
 (select jsonb_agg(jsonb_build_object('id',p.project_id,'status',p.status,'service',p.service_code,'owner',p.owner_staff_id,'enabled',sc.enabled,'from',sc.starts_on,'to',sc.ends_on,'preparer',sc.assigned_to,'reviewer',sc.reviewer_id,
  'hasTasks',exists(select 1 from erp_private.tasks t where t.project_id=p.project_id and t.deleted_at is null)) order by p.project_id)
  from erp_private.projects p left join erp_private.project_schedules sc on sc.project_id=p.project_id and sc.deleted_at is null
  where p.client_id=c.client_id and p.deleted_at is null and p.status in ('Draft','Active')) projects,
 (select jsonb_agg(jsonb_build_object('service',s.service_code,'from',s.period_start,'to',s.period_end,'revision',s.revision) order by s.setup_id) from erp_private.engagement_setups s where s.client_id=c.client_id and s.status='Waiting') setup,
 (select jsonb_agg(jsonb_build_object('status',j.status,'ref',j.reference,'on',j.journal_date,'revision',j.revision) order by j.journal_id) from erp_private.ledger_journals j join erp_private.ledger_periods p on p.period_id=j.period_id where p.client_id=c.client_id and j.kind='Opening' and p.starts_on<=${day}::date and p.ends_on>=${day}::date) openings,
 (select jsonb_agg(d.doc_ref order by d.document_id) from erp_private.documents d where d.client_id=c.client_id and d.import_purpose='Opening TB' and d.deleted_at is null and d.archived_at is null and d.doc_ref is not null) "openingRefs"
 from erp_private.clients c
 where c.deleted_at is null and not c.is_uat_fixture and c.record_status='Existing'
  and erp_private.client_allowed(c.client_id)
  and (${ids===null} or c.client_id=any(${ids||[]}::uuid[])
   or lower(regexp_replace(btrim(c.company_name),'[[:space:]]+',' ','g'))=any(${names}::text[]))
 order by c.company_name,c.client_id limit 500`;
 return Promise.all(data.map((c:any)=>makeSnapshot({
  ...c,held:excluded.has(c.id)||c.stamps?.held!==false,visibility:preparers.includes(a.category_code)?'preparer':'reviewer',
 },day)));
}

function workbookBytes(bytes:Uint8Array){
 let binary='';for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));
 return {base64:btoa(binary),filename:'PCL Nexus - Client Readiness.xlsx'};
}

async function exportSnapshot(snapshots:any[],previous:any[]=[]){
 const filled=new Map(previous.filter(r=>['Ready','Refresh required','Stale record'].includes(r.status)).map(r=>[r.clientId+':'+r.area,r]));
 const rows=snapshots.filter(s=>!s.held).flatMap(s=>Object.values(s.items).map((i:any)=>{
  const earlier=filled.get(s.id+':'+i.area);
  return [s.name,s.id,AREAS[i.area],i.value,i.baseline,i.evidence.join(' · '),earlier?.proposed||'',earlier?.evidence||''];
 }));
 return workbookBytes(await workbook([
  ['Instructions',['Readiness confirmations'],[
    ['Fill Staff confirmation and Evidence ref supplied. Keep the client ID, area and baseline.'],
    ['For a refreshed workbook, compare carried confirmations with the current Nexus value before uploading.'],
    ['Only a checked confirmation goes to an independent approver. Approved confirmations are evidence for the normal setup workflow.'],
  ]],
  [SHEET,HEADERS,rows],
 ]));
}

export async function readinessQueueAction(tx:any,a:any,p:any){
 if(!['client_readiness_queue','client_readiness_export'].includes(p.action))return undefined;
 if(!staff.includes(a.category_code))fail(403,'Client readiness is limited to authorised staff.');
 const snapshots=await loadSnapshots(tx,a);
 if(p.action==='client_readiness_export')return exportSnapshot(snapshots);
 const ids=snapshots.map(s=>s.id);
 const proposals=ids.length?await tx`select distinct on (client_id,payload->>'area') client_id,payload->>'area' area,status,proposal_id
  from erp_private.change_proposals where action=${ACTION} and client_id=any(${ids}::uuid[])
  order by client_id,payload->>'area',proposed_at desc,proposal_id desc`:[];
 const byItem=new Map(proposals.map((x:any)=>[`${x.client_id}:${x.area}`,x.status]));
 return {clients:snapshots.map(s=>({id:s.id,name:s.name,held:s.held,items:Object.values(s.items).map((i:any)=>({area:i.area,value:i.value,confirmation:byItem.get(`${s.id}:${i.area}`)||null}))})),can_submit:preparers.includes(a.category_code)};
}

async function eligibleRows(tx:any,a:any,rows:any[]){
 const snapshots=await loadSnapshots(tx,a,[...new Set<string>(rows.map(r=>r.id).filter(id=>uuidPattern.test(id)))],
  [...new Set<string>(rows.filter(r=>!r.id&&r.client).map(r=>normalName(r.client)))]);
 const previews=previewRows(rows,snapshots);
 const ids=[...new Set(previews.filter(r=>r.status==='Ready').map(r=>r.clientId))];
 const existing=ids.length?await tx`select client_id id,status,payload->>'area' area,payload->>'baseline' baseline,payload->>'proposed' proposed,payload->>'evidence' evidence
  from erp_private.change_proposals where client_id=any(${ids}::uuid[]) and action=${ACTION} and status in ('Proposed','Checked','Approved')`:[];
 for(const r of previews)if(r.status==='Ready'){
  const same=existing.filter((e:any)=>e.id===r.clientId&&e.area===r.area);
  if(same.some((e:any)=>e.status!=='Approved'))r.status='Already awaiting review';
  else if(same.some((e:any)=>e.baseline===r.baseline&&e.proposed===r.proposed&&e.evidence===r.evidence))r.status='Already approved';
 }
 return {snapshots,previews,ready:previews.filter(r=>r.status==='Ready')};
}

export async function readinessWorkbook(tx:any,a:any,form:FormData){
 if(!staff.includes(a.category_code))fail(403,'Client readiness is limited to authorised staff.');
 const file=form.get('file');
 if(!(file instanceof File)||file.size>5*1024*1024)fail(400,'Choose an Excel workbook no larger than 5 MB.');
 const bytes=new Uint8Array(await file.arrayBuffer());
 if(fileType(file.name,bytes)!=='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')fail(400,'Choose an Excel .xlsx workbook.');
 checkWorkbookZip(bytes);
 const {sheet}=await readWorkbookSheet(bytes,SHEET);
 let rows;
 try{rows=worksheetRows(sheet);}catch(error){fail(400,(error as Error).message);}
 const mode=String(form.get('mode')||'preview');
 if(!['preview','refresh','submit'].includes(mode))fail(400,'Choose a valid workbook action.');
 const {snapshots,previews,ready}=await eligibleRows(tx,a,rows);
 if(mode==='refresh')return exportSnapshot(snapshots,previews);
 const token=await fingerprint([a.staff_id,await fingerprint(bytes),ready]);
 if(mode==='preview')return {rows:previews,token,ready:ready.length,group_size:GROUP,can_submit:preparers.includes(a.category_code)};
 if(!preparers.includes(a.category_code))fail(403,'An Assistant or Supervisor submits confirmations for independent review.');
 await requireAssistantEntryAuthorised(tx,a);
 if(form.get('token')!==token)fail(409,'The workbook or current records changed. Preview it again before submitting.');
 let batch=ready.slice(0,GROUP);
 for(const id of [...new Set(batch.map(r=>r.clientId))].sort())await lockClient(tx,id);
 if(batch.length){
  const checked=await eligibleRows(tx,a,batch.map(r=>({...r,client:r.clientName,id:r.clientId,area:r.area,invalid:false})));
  if(checked.ready.length!==batch.length||checked.ready.some((r,i)=>r.currentBaseline!==batch[i].currentBaseline))fail(409,'An item changed or was submitted during this import. Preview the workbook again.');
  batch=checked.ready;
 }
 const saved=[];
 for(const r of batch){
  const payload={area:r.area,baseline:r.baseline,old_value:r.oldValue,proposed:r.proposed,evidence:r.evidence,on_file:r.onFile,row:r.row};
  const [entry]=await tx`insert into erp_private.change_proposals(client_id,action,summary,payload,reason,proposed_by,proposed_role)
   values(${r.clientId},${ACTION},${'Readiness confirmation: '+AREAS[r.area]},${tx.json(payload)},${'Excel confirmation row '+r.row},${a.staff_id},${a.category_code})
   on conflict do nothing returning proposal_id`;
  if(!entry)fail(409,'A confirmation for this client and area is already awaiting review or has been approved.');
  saved.push({row:r.row,ref:entry.proposal_id});
 }
 return {saved,remaining:ready.length-saved.length};
}

export async function requireCurrentReadiness(tx:any,a:any,row:any){
 await lockClient(tx,row.client_id);
 const [client]=await loadSnapshots(tx,a,[row.client_id]);
 if(!client||client.held)fail(409,'The client is held, excluded or unavailable. This confirmation cannot advance.');
 const item=client.items[row.payload.area];
 if(!item||!currentBaseline(row.payload.baseline,item.baseline)||
  row.result?.checked_baseline&&!currentBaseline(row.result.checked_baseline,item.baseline))
  fail(409,'The current readiness record changed. Return this confirmation and use a refreshed workbook.');
 return item;
}

export async function recordReadinessApproval(tx:any,a:any,row:any,approvalNote:string){
 const item=await requireCurrentReadiness(tx,a,row);
 const ref=row.proposal_id;
 const result={confirmation_ref:ref,area:row.payload.area,evidence_ref:row.payload.evidence,recorded_for_setup:true};
 await tx`insert into erp_private.audit_events(actor_auth_id,database_role,table_name,action,record_key,before_values,after_values)
  values(${a.auth_user_id},current_user,'change_proposals','READINESS_CONFIRMATION_APPROVED',${ref},
   ${tx.json({value:row.payload.old_value,baseline:row.payload.baseline})},
   ${tx.json({...result,client_id:row.client_id,current_value:item.value,proposed_value:row.payload.proposed,review_note:approvalNote})})`;
 await tx`update erp_private.change_proposals set status='Approved',decision_note=${text(approvalNote,1000)},result=${tx.json(result)} where proposal_id=${ref}`;
 return {ok:true,status:'Approved',applied:result,sections_approved:[]};
}
