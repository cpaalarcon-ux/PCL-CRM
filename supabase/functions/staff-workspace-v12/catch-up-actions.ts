import {fail,uuid,text,choice} from './validation.mjs';
import {periodImportAction} from './period-import-actions.ts';
import {canUseAction} from './staff-action-rights.mjs';
import {logPayrollRead} from './payroll-access-log.ts';
import {yearMonths,heldReasons,worthKnowing,figures,sourceCell,journalCell,MAX_DECIDE,MIN_NOTE} from './catch-up-rules.mjs';
// Bringing a year up to date for many clients from one page. Nothing here is a new way to approve: each summary goes through the ordinary submit or review, in its own
// savepoint, so the maker-checker, tax period and replacement rules are the same as when it is opened alone, and one refusal is named without stopping the others.
const ACTIONS=['catch_up_read','catch_up_imports','catch_up_imports_submit','catch_up_imports_decide','catch_up_mappings'];
const day=(v:any)=>v instanceof Date?v.toISOString().slice(0,10):String(v||'').slice(0,10);
const today=()=>new Date(Date.now()+3*3600000).toISOString().slice(0,10);
const reviewer=(a:any)=>['PARTNER','MANAGER','SUPERVISOR'].includes(a.category_code);
const SOURCES=['sales','purchases','payroll','bank'];
export async function catchUpAction(tx:any,a:any,p:any,off:string[]=[]):Promise<any>{
 if(!ACTIONS.includes(p.action))return undefined;
 if(!['PARTNER','MANAGER','SUPERVISOR','ASSISTANT'].includes(a.category_code))fail(403,'Accounting staff work on the year of a client.');
 if(p.action==='catch_up_imports_submit'||p.action==='catch_up_imports_decide'){
  // Someone whose right to submit or review one summary was taken away cannot do it to many here.
  if(!canUseAction(off,{action:p.action==='catch_up_imports_submit'?'period_import_submit':'period_import_review'},'projects'))fail(403,'This action is not available to your account.');
  return await decide(tx,a,p);
 }
 const now=today(),year=/^20\d\d$/.test(String(p.year||''))&&String(p.year)>='2025'&&String(p.year)<=now.slice(0,4)?String(p.year):fail(400,'Choose the year.');
 const from=year+'-01-01',to=year+'-12-31',me={staff_id:a.staff_id,category_code:a.category_code};
 if(p.action==='catch_up_imports'){
  const rows=await tx`select i.import_id,i.project_id,i.client_id,c.company_name client_name,i.kind,i.source_type,i.starts_on::text,i.ends_on::text,i.status,i.revision,i.payload,i.replaces_ids,i.notes,i.prepared_by,erp_private.staff_name(i.prepared_by) prepared_by_name,erp_private.tax_period_open(i.project_id,i.starts_on,i.ends_on) period_open
   from erp_private.period_imports i join erp_private.clients c using(client_id) join erp_private.projects j on j.project_id=i.project_id
   where i.kind in('Sales','Payroll') and i.starts_on<=${to}::date and i.ends_on>=${from}::date and j.deleted_at is null and j.status<>'Archived' and c.deleted_at is null and erp_private.project_allowed(i.project_id)
    and (i.status='Submitted' and ${reviewer(a)}::boolean or i.prepared_by=${a.staff_id}::uuid and i.status in('Draft','Returned','Submitted'))
   order by c.company_name,i.kind,i.starts_on,i.import_id limit 501`;
  const out=[];
  for(const r of rows.slice(0,500)){
   if(r.kind==='Payroll')await logPayrollRead(tx,a,{client_id:r.client_id,project_id:r.project_id,import_id:r.import_id,surface:'Payroll review',detail:'Totals on the catch-up page'});
   const mine=r.prepared_by===a.staff_id,waiting=r.status==='Submitted';
   out.push({import_id:r.import_id,project_id:r.project_id,client_name:r.client_name,kind:r.kind,source_type:r.source_type,starts_on:day(r.starts_on),ends_on:day(r.ends_on),status:r.status,revision:String(r.revision),prepared_by_name:r.prepared_by_name,mine,
    figures:figures(r),notes:r.notes||'',held:heldReasons(r),know:worthKnowing(r),can_decide:waiting&&!mine&&reviewer(a),can_submit:!waiting&&mine});
  }
  return {ok:true,year,imports:out,more:rows.length>500,max:MAX_DECIDE,min_note:MIN_NOTE,me};
 }
 if(p.action==='catch_up_mappings'){
  if(!['PARTNER','MANAGER'].includes(a.category_code))fail(403,'A Manager or Partner prepares the payroll mapping.');
  // Clients with a payroll in the year, and clients whose approved payroll mapping can be copied.
  const rows=await tx`select c.client_id,c.company_name client_name,exists(select 1 from erp_private.period_imports i where i.client_id=c.client_id and i.kind='Payroll' and i.status in('Draft','Returned','Submitted','Confirmed') and i.starts_on<=${to}::date and i.ends_on>=${from}::date) payroll,
    (select coalesce(jsonb_agg(jsonb_build_object('routing_id',m.routing_id,'code',m.routing_code,'account',m.erp_account_code,'account_name',x.name,'status',m.status,'mine',m.created_by=${a.staff_id}::uuid,'by',erp_private.staff_name(m.created_by),'from',m.effective_from,'to',m.effective_to) order by m.routing_code),'[]'::jsonb) from erp_private.client_routing_map m left join erp_private.account_catalog x on x.code=m.erp_account_code
      where m.client_id=c.client_id and m.module='Payroll' and m.status in('Draft','Active') and m.effective_from<=${to}::date and coalesce(m.effective_to,'9999-12-31'::date)>=${from}::date) maps
   from erp_private.clients c where c.deleted_at is null and erp_private.client_allowed(c.client_id) order by c.company_name`;
  return {ok:true,year,me,clients:rows.map((r:any)=>({client_id:r.client_id,client_name:r.client_name,payroll:r.payroll,active:r.maps.filter((m:any)=>m.status==='Active'),drafts:r.maps.filter((m:any)=>m.status==='Draft')})).filter((r:any)=>r.payroll||r.active.length||r.drafts.length)};
 }
 return {ok:true,year,today:now,me,...await grid(tx,year,from,to,now)};
}

export async function grid(tx:any,year:string,from:string,to:string,now:string,only:string[]|null=null){
 // One engagement per client: the one that holds the ledger of the year, otherwise the one that carries its monthly work or its tax.
 // Most clients loaded for the year still have a Draft engagement, so a Draft one counts here as well.
 const clients=await tx`select * from (select distinct on(j.client_id) j.project_id,j.client_id,c.company_name client_name,l.period_id is not null has_year,l.status year_status
   from erp_private.projects j join erp_private.clients c using(client_id) left join lateral (select period_id,status from erp_private.ledger_periods l where l.project_id=j.project_id and l.starts_on<=${to}::date and l.ends_on>=${from}::date order by l.starts_on desc limit 1) l on true
   where j.status<>'Archived' and j.deleted_at is null and c.deleted_at is null and (${only===null}::boolean or j.client_id=any(${tx.array(only||[])}::uuid[])) and erp_private.project_allowed(j.project_id) and (l.period_id is not null or j.tax_master or j.service_code in('TAX-COMP','ACC-BOOK') or exists(select 1 from erp_private.project_work_periods w where w.project_id=j.project_id))
   order by j.client_id,l.period_id is not null desc,(j.status='Active') desc,exists(select 1 from erp_private.project_work_periods w where w.project_id=j.project_id) desc,(j.service_code='TAX-COMP') desc,j.created_at,j.project_id) x order by x.client_name`;
 const months=yearMonths(year).filter(m=>m<=now.slice(0,7)),ids=clients.map((c:any)=>c.client_id),projects=clients.map((c:any)=>c.project_id),at=new Map<string,any>();
 if(!ids.length)return {months,clients:[]};
 const cell=(cid:string,m:string,k:string)=>{const key=cid+'|'+m+'|'+k;if(!at.has(key))at.set(key,{imports:{}});return at.get(key);};
 for(const r of await tx`select client_id,kind,status,starts_on::text,ends_on::text from erp_private.period_imports where client_id=any(${tx.array(ids)}::uuid[]) and kind in('Sales','Payroll') and status in('Draft','Returned','Submitted','Confirmed') and starts_on<=${to}::date and ends_on>=${from}::date`)
  for(const m of months)if(m>=day(r.starts_on).slice(0,7)&&m<=day(r.ends_on).slice(0,7)){const x=cell(r.client_id,m,r.kind.toLowerCase()).imports;x[r.status]=(x[r.status]||0)+1;}
 // A line belongs to the month it was recorded in, the same rule as the month's journals.
 const lines=await tx`select x.client_id,x.source,x.m,count(*)::int lines,count(*) filter(where x.unmapped)::int unmapped,count(*) filter(where not x.claimed)::int open from (
   select r.client_id,case r.dataset when 'Sales' then 'sales' when 'Bank' then 'bank' else 'purchases' end source,left(case when r.dataset='Bank' then coalesce(nullif(r.normalized->>'date',''),b.period_start::text) else greatest(coalesce(nullif(r.normalized->>'date',''),b.period_start::text),b.period_start::text) end,7) m,
    r.account_code is null and r.dataset<>'Sales' and not erp_private.prior_year_settled(r.row_id) unmapped,
    exists(select 1 from erp_private.ledger_sources s where s.source_kind='Workbook row' and s.source_key=r.row_id::text) claimed
   from erp_private.workbook_rows r join erp_private.workbook_batches b using(batch_id) where r.client_id=any(${tx.array(ids)}::uuid[]) and b.archived_at is null and not r.is_split_parent and r.dataset in('Sales','Purchases','Expenditure','Non-eTIMS','Bank') and b.period_end>=${from}::date and b.period_start<=${to}::date) x
  where x.m between ${year+'-01'} and ${year+'-12'} group by 1,2,3`;
 for(const r of lines)Object.assign(cell(r.client_id,r.m,r.source),{lines:r.lines,unmapped:r.unmapped,open:r.open});
 for(const r of await tx`select distinct client_id,source_key,to_char(period_month,'YYYY-MM') m from erp_private.source_declarations where client_id=any(${tx.array(ids)}::uuid[]) and status='Active' and period_month between ${from}::date and ${to}::date`)cell(r.client_id,r.m,r.source_key).none=true;
 const journals=new Map<string,any>();
 for(const r of await tx`select j.project_id,to_char(j.journal_date,'YYYY-MM') m,j.status,count(*)::int n from erp_private.ledger_journals j join erp_private.ledger_periods l using(period_id) where l.project_id=any(${tx.array(projects)}::uuid[]) and j.kind not in('Opening','Year close') and j.journal_date between ${from}::date and ${to}::date group by 1,2,3`){const k=r.project_id+'|'+r.m,x=journals.get(k)||{};x[r.status]=r.n;journals.set(k,x);}
 return {months,clients:clients.map((c:any)=>({project_id:c.project_id,client_id:c.client_id,client_name:c.client_name,has_year:c.has_year,year_open:c.year_status==='Open',
  months:months.map(m=>({month:m,...Object.fromEntries(SOURCES.map(k=>[k,sourceCell(at.get(c.client_id+'|'+m+'|'+k))])),journals:journalCell(journals.get(c.project_id+'|'+m))}))}))};
}

async function decide(tx:any,a:any,p:any){
 const submitting=p.action==='catch_up_imports_submit',status=submitting?'Submitted':choice(p.decision,['Confirmed','Returned']);
 if(!submitting&&!reviewer(a))fail(403,'A different Supervisor, Manager or Partner must review.');
 const list=new Map((Array.isArray(p.imports)?p.imports:[]).map((x:any)=>[uuid(x?.import_id),String(x?.revision||'')]));
 if(!list.size||list.size>MAX_DECIDE)fail(400,`Choose between 1 and ${MAX_DECIDE} summaries.`);
 const note=text(p.note||'',4000,false).trim();
 if(!submitting&&note.length<MIN_NOTE)fail(400,`Write ${status==='Confirmed'?'what you checked':'what must be corrected'}, in at least ${MIN_NOTE} characters.`);
 if(status==='Confirmed'&&p.confirm_reviewed!==true)fail(400,'Tick the box to confirm that you compared these summaries with their files.');
 // Ordered by client so that two people working at the same time wait for each other instead of stopping each other.
 const rows=await tx`select i.*,c.company_name client_name,to_char(i.starts_on,'YYYY-MM-DD') from_day,erp_private.tax_period_open(i.project_id,i.starts_on,i.ends_on) period_open from erp_private.period_imports i join erp_private.clients c using(client_id) where i.import_id=any(${tx.array([...list.keys()])}::uuid[]) and erp_private.project_allowed(i.project_id) order by i.client_id,i.starts_on,i.import_id`;
 if(rows.length!==list.size)fail(403,'One of these summaries is unavailable to your account. Open the page again.');
 const done:string[]=[],refused:any[]=[];
 for(const r of rows){
  const no=(reason:string)=>refused.push({import_id:r.import_id,client_name:r.client_name,kind:r.kind,starts_on:r.from_day,reason});
  if(status==='Confirmed'){const held=heldReasons(r);if(held.length){no('Open it and decide it on its own. '+held.join(' '));continue;}}
  const base={project_id:r.project_id,import_id:r.import_id,revision:list.get(r.import_id)};
  try{await tx.savepoint((t:any)=>periodImportAction(t,a,submitting?{...base,action:'period_import_submit'}:{...base,action:'period_import_review',status,review_note:note},null));done.push(r.import_id);}
  catch(e:any){if(!e?.status)console.error('Catch-up decision failed',{code:e?.code||'INTERNAL',type:e?.name||'Error'});no(e?.status?String(e.message):'It could not be saved. Open it and decide it on its own.');}
 }
 if(done.length)await tx`insert into erp_private.audit_events(actor_auth_id,database_role,table_name,action,record_key,after_values) values(${a.auth_user_id},current_user,'period_imports','CATCH_UP_BATCH_DECISION',${done[0]},${tx.json({decision:status,import_ids:done,refused:refused.map(x=>x.import_id),note})})`;
 return {ok:true,done:done.length,refused};
}
