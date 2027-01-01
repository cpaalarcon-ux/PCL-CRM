import {workList} from './work-list-rules.mjs';
import {fail,uuid,text,revision,choice} from './validation.mjs';
import {logPayrollRead} from './payroll-access-log.ts';
import {buildP9,p9Csv,p9FileName,p9PdfName,P9_COLUMNS,P9_LAYOUT,p9DueOn} from './p9-rules.mjs';
import {p9Pdf} from './p9-pdf.mjs';
// P9 tax deduction cards for a calendar year, from the confirmed payroll months only and kept for five years.
// Checking never changes anything. Submitting keeps the whole set for a second person; a different Manager or Partner releases it as a numbered version after the
// server has built it again from the payroll and found it the same. Downloads name who the card is for. Rules for the tables: 20270401100000_p9_cards_kept.sql.
const ACTIONS=['statutory_file_payroll_overview','statutory_file_p9_read','statutory_file_p9_get','statutory_file_p9_prepare','statutory_file_p9_submit','statutory_file_p9_release','statutory_file_p9_return','statutory_file_p9_download','statutory_file_p9_clear'];
const LEADERS=['PARTNER','MANAGER'],MAX_FILES=20;
const day=(v:any)=>v instanceof Date?v.toISOString().slice(0,10):String(v||'').slice(0,10);
const one=(r:any[])=>{if(!r.length)fail(403,'This is unavailable to your account.');return r[0];};
const hex=async(s:string|Uint8Array)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',(typeof s==='string'?new TextEncoder().encode(s):s) as BufferSource))).map(n=>n.toString(16).padStart(2,'0')).join('');
const base64=(b:Uint8Array)=>{let s='';for(let i=0;i<b.length;i+=0x8000)s+=String.fromCharCode(...b.subarray(i,i+0x8000));return btoa(s);};
const money=(c:number)=>Math.round(c)/100;
const yearOf=(v:any)=>{const y=Number(v);if(!Number.isInteger(y)||y<2015||y>2100)fail(400,'Choose the year of the cards.');return y;};
const columns=P9_COLUMNS.map(([l,t])=>({letter:l,label:t}));
const lead=(a:any)=>{if(!LEADERS.includes(a.category_code))fail(403,'A Manager or Partner checks and releases P9 cards.');};

// The months the cards rest on. A month that is amended gets another import or other figures, so its fingerprint changes and the released cards are out of date.
const sourcesOf=(tx:any,clientId:string,year:number)=>tx`select to_char(starts_on,'YYYY-MM') as month,import_id,md5(coalesce(payload->'employees','[]'::jsonb)::text||coalesce(payload->'calculated','[]'::jsonb)::text) as hash
 from erp_private.period_imports where client_id=${clientId} and kind='Payroll' and status='Confirmed' and starts_on between ${year+'-01-01'}::date and ${year+'-12-31'}::date order by starts_on,import_id`;
const sameSources=(a:any[],b:any[])=>JSON.stringify((a||[]).map(x=>[x.month,x.import_id,x.hash]))===JSON.stringify((b||[]).map(x=>[x.month,x.import_id,x.hash]));

async function confirmedMonths(tx:any,clientId:string,year:number){
 const rows=await tx`select import_id,starts_on,payload from erp_private.period_imports where client_id=${clientId} and kind='Payroll' and status='Confirmed' and starts_on>=${year+'-01-01'}::date and starts_on<=${year+'-12-31'}::date order by starts_on,revision desc`;
 const seen=new Map<string,any>(),dup:string[]=[];
 for(const r of rows){const m=day(r.starts_on).slice(0,7);if(seen.has(m)){dup.push(m);continue;}seen.set(m,{month:m,import_id:r.import_id,employees:r.payload?.employees||[],calculated:r.payload?.calculated||[],rules:r.payload?.rules||[]});}
 return {months:[...seen.values()],dup};
}
const emptyMonths=(v:any,year:number)=>(Array.isArray(v)?v:[]).slice(0,12).map((m:any)=>({month:String(m?.month||''),reason:String(m?.reason||'').replace(/\s+/g,' ').trim().slice(0,300)})).filter((m:any)=>/^\d{4}-(0[1-9]|1[0-2])$/.test(m.month)&&m.month.startsWith(String(year)));

async function build(tx:any,cid:string,year:number,empty:any[]){
 const client=one(await tx`select company_name,kra_pin from erp_private.clients where client_id=${cid}`),{months,dup}=await confirmedMonths(tx,cid,year);
 const people=await tx`select person_id,name,kra_pin,national_id,surname,other_names from erp_private.client_payroll_people where client_id=${cid} order by created_at`;
 // The last P10 released for each month, whichever payroll it was made from: after an amendment it must be released again.
 const p10=Object.fromEntries((await tx`select distinct on(month) month,import_id,(totals->'section_e'->>'total_paye_payable')::numeric as paye from erp_private.statutory_file_exports where client_id=${cid} and file_kind='PAYE_P10' and month between ${year+'-01-01'}::date and ${year+'-12-31'}::date order by month,generated_at desc`).filter((x:any)=>x.paye!=null).map((x:any)=>[day(x.month).slice(0,7),{paye:Number(x.paye),import_id:x.import_id}]));
 const built:any=buildP9({year,months,people,client:{name:client.company_name,pin:client.kra_pin},emptyMonths:empty,p10});
 for(const m of dup)built.issues.push(`${m}: more than one confirmed payroll exists for this month. Withdraw the extra one first.`);
 if(!client.kra_pin)built.issues.push('The client has no KRA PIN on its record, so the employer PIN on the card is blank. Add it to the client first.');
 built.ready=built.issues.length===0&&built.employees.length>0;
 for(const e of built.employees){e.card={year,name:e.name,surname:e.surname,other_names:e.other_names,pin:e.pin,months_on_payroll:e.months_on_payroll,rows:e.rows.map((r:any)=>r&&Object.fromEntries(P9_COLUMNS.map(([l])=>[l,r[l]]))),totals:e.totals,employer:built.client};e.csv=p9Csv(e.card,built.client);e.sha=await hex(e.csv);}
 built.sha=await hex(built.employees.map((e:any)=>e.pin+e.sha).join('')+JSON.stringify(built.no_pin.map((n:any)=>[n.name,n.paye])));
 return built;
}
const shown=(card:any)=>({pin:card.pin,name:card.name,surname:card.surname,other_names:card.other_names,months_on_payroll:card.months_on_payroll,totals:Object.fromEntries(Object.entries(card.totals).map(([k,v])=>[k,money(v as number)])),rows:card.rows.map((r:any)=>r&&Object.fromEntries(P9_COLUMNS.map(([l])=>[l,r[l]===null?null:money(r[l])])))});

const MONTH_WORDS:any={Confirmed:'Confirmed',Submitted:'Waiting for a check',Draft:'Draft',Returned:'Returned'};
async function overview(tx:any,a:any,p:any){
 const q=workList('payroll',p,'all',25),year=yearOf(p.year),size=q.size,page=!q.out&&Number.isInteger(p.page)&&p.page>=0&&p.page<400?p.page:0,query=text(p.query||'',120,false).toLowerCase(),only=p.project_id?one(await tx`select client_id from erp_private.projects where project_id=${uuid(p.project_id)} and deleted_at is null`).client_id:p.client_id?uuid(p.client_id):null,from=year+'-01-01',to=year+'-12-31';
 const [found]=await tx`with payers as(select client_id from erp_private.client_payroll_people union select client_id from erp_private.period_imports where kind='Payroll' and status not in('Discarded','Superseded') union select client_id from erp_private.client_payroll_returns),
   facts as materialized(select c.client_id,c.company_name,c.kra_pin,
    (select count(*)::int from erp_private.client_payroll_people q where q.client_id=c.client_id and q.status='Active') people,
    (select count(*)::int from erp_private.client_payroll_people q where q.client_id=c.client_id and q.status='Active' and q.kra_pin is null) people_without_pin,
    coalesce((select jsonb_object_agg(m.month,m.status) from(select distinct on(to_char(i.starts_on,'YYYY-MM')) to_char(i.starts_on,'YYYY-MM') as month,i.status from erp_private.period_imports i where i.client_id=c.client_id and i.kind='Payroll' and i.status not in('Discarded','Superseded') and i.starts_on between ${from}::date and ${to}::date order by to_char(i.starts_on,'YYYY-MM'),array_position(array['Confirmed','Submitted','Draft','Returned'],i.status)) m),'{}'::jsonb) months,
    (select jsonb_build_object('set_id',s.set_id,'status',s.status,'version',s.version) from erp_private.p9_sets s where s.client_id=c.client_id and s.tax_year=${year} order by (s.status='In review') desc,(s.status='Released') desc,s.prepared_at desc limit 1) p9
    from payers join erp_private.clients c using(client_id) where (${only}::uuid is null or c.client_id=${only}::uuid) and (${query}='' or strpos(lower(c.company_name),${query})>0)),
   marked as(select f.*,exists(select 1 from jsonb_each_text(f.months) x where x.value='Submitted') waiting,exists(select 1 from jsonb_each_text(f.months) x where x.value='Returned') returned,(f.people_without_pin>0 or f.kra_pin is null) no_pin,coalesce(f.p9->>'status','')='In review' p9_review,coalesce(f.p9->>'status','')<>'Released' p9_open from facts f),
   shown as(select * from marked where case ${q.view}::text when 'waiting' then waiting when 'returned' then returned when 'no_pin' then no_pin when 'p9_review' then p9_review when 'p9_open' then p9_open else true end),
   page as(select client_id,company_name,kra_pin,people,people_without_pin,months,p9,row_number() over(order by case ${q.sort}::text when 'people' then people when 'pins' then people_without_pin end desc,lower(company_name),client_id) at from shown order by at limit ${size} offset ${page*size})
  select (select count(*)::int from shown) total,
   (select jsonb_build_object('all',count(*),'waiting',count(*) filter(where waiting),'returned',count(*) filter(where returned),'no_pin',count(*) filter(where no_pin),'p9_review',count(*) filter(where p9_review),'p9_open',count(*) filter(where p9_open)) from marked) views,
   coalesce((select jsonb_agg(to_jsonb(x)-'at'||jsonb_build_object('project_id',pr.project_id,'project_name',pr.project_name) order by x.at) from page x left join lateral(select q.project_id,q.project_name from erp_private.projects q where q.client_id=x.client_id and q.deleted_at is null and q.status<>'Archived' order by (q.project_id=${p.project_id?uuid(p.project_id):null}::uuid) desc nulls last,(q.project_id=(select i.project_id from erp_private.period_imports i where i.client_id=x.client_id and i.kind='Payroll' order by i.starts_on desc limit 1)) desc nulls last,(q.service_code='TAX-COMP') desc,q.created_at desc limit 1) pr on true),'[]'::jsonb) rows`;
 if(q.out){const {workListFile}=await import('./work-list-export.ts');return {file:await workListFile(tx,a,'payroll',found.rows.map((r:any)=>({...r,...Object.fromEntries(Array.from({length:12},(_,i)=>['m'+(i+1),MONTH_WORDS[r.months[`${year}-${String(i+1).padStart(2,'0')}`]]||''])),p9_status:r.p9?(r.p9.status==='In review'?'Waiting for a check':r.p9.status):'Not prepared'})),['Year: '+year,'View: '+q.view.replaceAll('_',' '),query?'Search: '+p.query:''])};}
 return {year,page,page_size:size,total:found.total,views:found.views,view:q.view,sort:q.sort,rows:found.rows};
}

// pdf() gives pdf-lib, so the rules can be tested without the edge runtime.
export async function p9Action(tx:any,a:any,p:any,pdf:()=>any=()=>fail(500,'The PDF writer is not available.')):Promise<any>{
 if(!ACTIONS.includes(p.action))return undefined;
 if(!['PARTNER','MANAGER','SUPERVISOR','ASSISTANT'].includes(a.category_code))fail(403,'Payroll and tax deduction cards are prepared by staff with client access.');
 if(p.action==='statutory_file_payroll_overview')return overview(tx,a,p);
 const isLead=LEADERS.includes(a.category_code);
 // Everything about one kept set starts from the set, so a set of another client can never be reached through a project of this one.
 const loadSet=async(lock=false)=>{const s=one(lock?await tx`select * from erp_private.p9_sets where set_id=${uuid(p.set_id)} for update`:await tx`select * from erp_private.p9_sets where set_id=${uuid(p.set_id)}`);if(lock&&String(s.revision)!==revision(p.revision))fail(409,'These cards changed. Refresh first.');return s;};
 const log=(s:any,detail:string)=>logPayrollRead(tx,a,{client_id:s.client_id,project_id:s.project_id,import_id:null,surface:'P9 cards',detail});
 const current=async(s:any)=>sameSources(s.sources,await sourcesOf(tx,s.client_id,s.tax_year));

 if(p.action==='statutory_file_p9_get'){
  const s=await loadSet();await log(s,`P9 set for ${s.tax_year} opened`);
  const cards=await tx`select card_id,employee_pin,employee_name,months_on_payroll,total_chargeable_pay,total_paye,changed,cleared_at,content_sha256,card from erp_private.p9_cards where set_id=${s.set_id} order by employee_name,employee_pin`;
  const names=one(await tx`select erp_private.staff_label(${s.prepared_by}::uuid) prepared_by_name,erp_private.staff_label(${s.reviewed_by}::uuid) reviewed_by_name,(select company_name from erp_private.clients where client_id=${s.client_id}) client_name`);
  const downloads=await tx`select max(d.downloaded_at) as downloaded_at,d.purpose,d.given_to,erp_private.staff_label(d.downloaded_by) by_name,count(*)::int cards,case when count(*)=1 then max(c.employee_name) end employee_name from erp_private.p9_downloads d join erp_private.p9_cards c using(card_id) where d.set_id=${s.set_id} group by d.purpose,d.given_to,d.downloaded_by,date_trunc('hour',d.downloaded_at) order by 1 desc limit 20`;
  const before=s.version===null?(await tx`select version,total_paye,total_chargeable_pay,employee_count from erp_private.p9_sets where client_id=${s.client_id} and tax_year=${s.tax_year} and status='Released'`)[0]||null:null;
  const {sources,content_sha256,...set}=s;
  return {...set,...names,due_on:p9DueOn(s.tax_year),version_before:before,keep_until:s.keep_until?day(s.keep_until):null,up_to_date:await current(s),mine:s.prepared_by===a.staff_id,columns,
   can_review:s.status==='In review'&&isLead&&s.prepared_by!==a.staff_id,can_download:s.status==='Released',can_archive:isLead,can_clear:a.category_code==='PARTNER'&&!!s.keep_until&&day(s.keep_until)<new Date(Date.now()+3*3600000).toISOString().slice(0,10)&&cards.some((c:any)=>!c.cleared_at),
   downloads,cards:cards.map(({card,...c}:any)=>({...c,...(card?{detail:shown(card)}:{})}))};
 }
 if(p.action==='statutory_file_p9_release'||p.action==='statutory_file_p9_return'){
  lead(a);const s=await loadSet(true);
  if(s.status!=='In review')fail(409,'These cards are not waiting for a check.');
  if(s.prepared_by===a.staff_id)fail(403,'A different Manager or Partner checks the P9 cards you prepared.');
  if(p.action==='statutory_file_p9_return'){
   const note=text(p.note||'',1000,false).trim();if(note.length<10)fail(400,'Say what must be corrected (at least 10 characters).');
   await tx`update erp_private.p9_sets set status='Returned',reviewed_by=${a.staff_id},reviewed_at=now(),review_note=${note} where set_id=${s.set_id}`;
   // Cards that were never released are not kept: the set, its totals and the reason stay.
   await tx`update erp_private.p9_cards set card=null,csv=null,cleared_at=now(),cleared_by=${a.staff_id} where set_id=${s.set_id}`;
   return {ok:true,status:'Returned'};
  }
  const note=text(p.note||'',1000,false).trim();if(note.length<10)fail(400,'Write what you checked (at least 10 characters).');
  if(p.checked!==true)fail(400,'Confirm that you compared the cards with the payroll and the P10.');
  const project=one(await tx`select status from erp_private.projects where project_id=${s.project_id} and deleted_at is null`);if(project.status==='Archived')fail(400,'Archived projects retain read-only history.');
  const built=await build(tx,s.client_id,s.tax_year,s.empty_months);
  if(!built.ready||built.sha!==s.content_sha256)fail(409,'The payroll, the register or the client record changed after these cards were prepared. Return them, so they are prepared again.');
  await tx`update erp_private.p9_sets set status='Superseded' where client_id=${s.client_id} and tax_year=${s.tax_year} and status='Released'`;
  const r=one(await tx`update erp_private.p9_sets set status='Released',reviewed_by=${a.staff_id},reviewed_at=now(),review_note=${note} where set_id=${s.set_id} returning version,keep_until`);
  return {ok:true,status:'Released',version:r.version,keep_until:day(r.keep_until)};
 }
 if(p.action==='statutory_file_p9_download'){
  const s=await loadSet(),purpose=choice(p.purpose,['One employee','Employer file','Archive copy']);
  if(!['Released','Superseded'].includes(s.status))fail(409,'Only released cards are given out.');
  if((s.status==='Superseded'||purpose==='Archive copy')&&!isLead)fail(403,'Only a Manager or Partner opens an earlier version or an archive copy.');
  if(purpose!=='Archive copy'){
   if(s.status==='Superseded')fail(409,'A newer version was released. Give out the newer one.');
   if(!(await current(s)))fail(409,'The payroll changed after these cards were released. Prepare and release a new version first.');
  }
  const ids=[...new Set((Array.isArray(p.card_ids)?p.card_ids:[]).map((x:any)=>uuid(x)))] as string[];
  if(!ids.length||ids.length>MAX_FILES)fail(400,`Choose 1 to ${MAX_FILES} cards at a time.`);
  // One employee receives their own card only, never the file of the whole staff.
  if(purpose==='One employee'&&ids.length!==1)fail(400,'An employee receives only their own card. Choose one card.');
  const cards=await tx`select card_id,employee_name,card,csv from erp_private.p9_cards where set_id=${s.set_id} and card_id=any(${tx.array(ids)}::uuid[]) and cleared_at is null order by employee_name`;
  if(cards.length!==ids.length)fail(404,'A card was not found, or it was cleared after its five years.');
  const given=purpose==='One employee'?cards[0].employee_name:text(p.given_to||'',160,false).trim();
  if(given.length<3)fail(400,purpose==='Archive copy'?'Say why the archive copy is needed.':'Name the person at the client who receives the file.');
  const files:any[]=[],kinds=p.pdf_only===true?['pdf']:['pdf','csv'];
  for(const c of cards){
   const page=await p9Pdf({card:c.card,version:s.version,released_at:s.reviewed_at},pdf()),old=purpose==='Archive copy'?`ARCHIVE_v${s.version}_`:'';
   files.push({card_id:c.card_id,name:old+p9PdfName(c.card,c.card.employer),mime_type:'application/pdf',base64:base64(page)});
   if(kinds.includes('csv'))files.push({card_id:c.card_id,name:old+p9FileName(c.card,c.card.employer),mime_type:'text/csv',text:c.csv});
   await tx`insert into erp_private.p9_downloads(set_id,card_id,client_id,purpose,given_to,pdf_sha256,downloaded_by) values(${s.set_id},${c.card_id},${s.client_id},${purpose},${given},${await hex(page)},${a.staff_id})`;
  }
  await log(s,`${purpose}: ${cards.length} P9 card${cards.length===1?'':'s'} for ${s.tax_year}, version ${s.version}`);
  return {files};
 }
 if(p.action==='statutory_file_p9_clear'){
  if(a.category_code!=='PARTNER')fail(403,'A Partner clears P9 cards after their five years.');
  const s=await loadSet(true);if(p.confirm!==true)fail(400,'Confirm that the kept cards are cleared. This cannot be undone.');
  if(!s.keep_until||day(s.keep_until)>=new Date(Date.now()+3*3600000).toISOString().slice(0,10))fail(409,s.keep_until?`These cards are kept until ${day(s.keep_until)}.`:'These cards were never released.');
  const n=await tx`update erp_private.p9_cards set card=null,csv=null,cleared_at=now(),cleared_by=${a.staff_id} where set_id=${s.set_id} and cleared_at is null returning card_id`;
  return {ok:true,cleared:n.length};
 }

 const project=one(await tx`select project_id,client_id,status from erp_private.projects where project_id=${uuid(p.project_id)} and deleted_at is null`),cid=project.client_id;
 if(p.action==='statutory_file_p9_read'){
  const client=one(await tx`select company_name,kra_pin from erp_private.clients where client_id=${cid}`);
  const years=await tx`select extract(year from starts_on)::int y,count(*)::int n from erp_private.period_imports where client_id=${cid} and kind='Payroll' and status='Confirmed' group by 1 order by 1 desc`;
  const sets=await tx`select set_id,tax_year,version,status,sources,employee_count,total_chargeable_pay,total_paye,change_reason,prepared_at,reviewed_at,review_note,keep_until,prepared_by,erp_private.staff_label(prepared_by) prepared_by_name,erp_private.staff_label(reviewed_by) reviewed_by_name from erp_private.p9_sets where client_id=${cid} order by tax_year desc,prepared_at desc limit 60`;
  const now=new Map<number,any[]>();for(const y of new Set<number>(sets.filter((s:any)=>['In review','Released'].includes(s.status)).map((s:any)=>Number(s.tax_year))))now.set(y,await sourcesOf(tx,cid,y));
  // Cards released before 30 Dec 2026 have totals and a hash only.
  const earlier=await tx`select tax_year,count(*)::int cards,max(generated_at) as generated_at from erp_private.p9_releases where client_id=${cid} group by tax_year order by tax_year desc`;
  return {client_name:client.company_name,client_pin:client.kra_pin,archived:project.status==='Archived',years:years.map((x:any)=>({year:Number(x.y),confirmed_months:Number(x.n)})),columns,
   sets:sets.map(({sources,prepared_by,...s}:any)=>({...s,keep_until:s.keep_until?day(s.keep_until):null,mine:prepared_by===a.staff_id,up_to_date:now.has(Number(s.tax_year))?sameSources(sources,now.get(Number(s.tax_year))!):null})),earlier:earlier.map((x:any)=>({...x,generated_at:day(x.generated_at)}))};
 }
 const year=yearOf(p.year),empty=emptyMonths(p.empty_months,year);
 // Pages opened before this change asked for the files in one step. They must not skip the second person.
 if(p.release===true)fail(409,'P9 cards are now checked by a second person before they are given out. Refresh the page and submit them for checking.');
 await logPayrollRead(tx,a,{client_id:cid,project_id:project.project_id,import_id:null,surface:'P9 cards',detail:`P9 prepared for ${year}`});
 const built=await build(tx,cid,year,empty);
 const released=(await tx`select set_id,version,content_sha256 from erp_private.p9_sets where client_id=${cid} and tax_year=${year} and status='Released'`)[0]||null,open=(await tx`select set_id from erp_private.p9_sets where client_id=${cid} and tax_year=${year} and status='In review'`)[0]||null;
 const old=new Map<string,string>(released?(await tx`select employee_pin,content_sha256 from erp_private.p9_cards where set_id=${released.set_id}`).map((c:any)=>[c.employee_pin,c.content_sha256]):[]);
 if(p.action==='statutory_file_p9_prepare')return {year,client:built.client,ready:built.ready,issues:built.issues,notes:built.notes,look:built.look,due_on:built.due_on,coverage:built.coverage,no_pin:built.no_pin,columns,open_set_id:open?.set_id||null,released_version:released?.version||null,same_as_released:!!released&&released.content_sha256===built.sha,
  totals:Object.fromEntries(Object.entries(built.totals).map(([k,v])=>[k,money(v as number)])),employees:built.employees.map((e:any)=>({...shown(e.card),issues:e.issues,changed:released?old.get(e.pin)!==e.sha:null})),left_out:[...old.keys()].filter(k=>!built.employees.some((e:any)=>e.pin===k)).length};
 // statutory_file_p9_submit
 if(project.status==='Archived')fail(400,'Archived projects retain read-only history.');
 if(!built.ready)fail(409,'The cards are not ready: '+built.issues.slice(0,3).join(' ')+(built.issues.length>3?` (and ${built.issues.length-3} more)`:''));
 if(open)fail(409,'Cards for this year are already waiting for a check. Return or release them first.');
 if(released&&released.content_sha256===built.sha)fail(409,`Version ${released.version} is already released with the same figures. Nothing has changed.`);
 const note=text(p.no_pin_note||'',1000,false).trim(),why=text(p.change_reason||'',500,false).trim();
 if(built.no_pin.length&&note.length<10)fail(400,'Say why there are people with no KRA PIN and what is being done about it (at least 10 characters).');
 if(released&&why.length<10)fail(400,'Say why a new version is needed (at least 10 characters).');
 const t=built.totals;
 const set=one(await tx`insert into erp_private.p9_sets(client_id,project_id,tax_year,layout,change_reason,sources,empty_months,no_pin,no_pin_note,coverage,employee_count,total_chargeable_pay,total_paye,paye_without_pin,payroll_paye,content_sha256,prepared_by)
  values(${cid},${project.project_id},${year},${P9_LAYOUT},${released?why:null},${tx.json(await sourcesOf(tx,cid,year))},${tx.json(empty.filter((m:any)=>built.coverage.some((c:any)=>c.month===m.month&&c.status==='Confirmed as no payroll')))},${tx.json(built.no_pin)},${built.no_pin.length?note:null},${tx.json(built.coverage)},${built.employees.length},${money(t.chargeable_pay)},${money(t.paye)},${money(t.paye_without_pin)},${money(t.payroll_paye)},${built.sha},${a.staff_id}) returning set_id`);
 const rows=built.employees.map((e:any)=>({employee_pin:e.pin,employee_name:e.name,months_on_payroll:e.months_on_payroll,total_chargeable_pay:money(e.totals.K),total_paye:money(e.totals.O),changed:old.get(e.pin)!==e.sha,card:e.card,csv:e.csv,content_sha256:e.sha}));
 await tx`insert into erp_private.p9_cards(set_id,client_id,employee_pin,employee_name,months_on_payroll,total_chargeable_pay,total_paye,changed,card,csv,content_sha256)
  select ${set.set_id}::uuid,${cid}::uuid,r.employee_pin,r.employee_name,r.months_on_payroll,r.total_chargeable_pay,r.total_paye,r.changed,r.card,r.csv,r.content_sha256 from jsonb_to_recordset(${tx.json(rows)}::jsonb) r(employee_pin text,employee_name text,months_on_payroll integer,total_chargeable_pay numeric,total_paye numeric,changed boolean,card jsonb,csv text,content_sha256 text)`;
 return {set_id:set.set_id,status:'In review'};
}
