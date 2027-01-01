// Calls, meetings, emails and messages with leads and with third parties of the firm (30 Dec 2026). Client entries stay in Client correspondence.
// An official letter is linked by its own reference; the log never gives it a second one.
import {fail,text,uuid,choice,date,revision} from './validation.mjs';
import {one} from './suite-actions.ts';
import {workList} from './work-list-rules.mjs';

export const PARTY_CHANNELS=['Call','Email','WhatsApp','Meeting','Visit','Letter','Internal note'];
const NO_DIRECTION=['Meeting','Visit','Internal note'];

export async function partyLogAction(tx:any,a:any,p:any,{can,number}:{can:(action:string)=>Promise<boolean>,number:(tx:any,firm:string,kind:string,when:string)=>Promise<string>}){
 if(typeof p.action!=='string'||!p.action.startsWith('party_log_'))return undefined;
 if(!['PARTNER','MANAGER','SUPERVISOR','ASSISTANT'].includes(a.category_code))fail(403,'This log is not part of your role.');
 const [leads,third]=await Promise.all([can('lead_intake_read'),can('correspondence_contacts')]);
 if(p.action==='party_log_list'){
  const look=workList('log',p,'all',25),size=look.size,page=!look.out&&Number.isInteger(p.page)&&p.page>=0&&p.page<4000?p.page:0,channel=p.channel?choice(p.channel,PARTY_CHANNELS):null,kind=p.party_kind?choice(p.party_kind,['Lead','Third party']):null,query=text(p.query||'',150,false),firm=p.firm_id?uuid(p.firm_id):null,lead=p.lead_id?uuid(p.lead_id):null,entry=p.entry_id?uuid(p.entry_id):null;
  if(look.out&&!['PARTNER','MANAGER'].includes(a.category_code))fail(403,'Only a Manager or a Partner exports this log.');
  const [r]=await tx`with filtered as materialized(select e.*,coalesce(l.company_name,d.organisation) party,case when e.lead_id is null then 'Third party' else 'Lead' end party_kind,o.reference letter_reference,erp_private.staff_name(e.owner_id) owner,
      array_remove(array[lower(e.status),case when e.status<>'Closed' and e.followup_date<=(now() at time zone 'Africa/Nairobi')::date then 'due' end,case when e.status<>'Closed' and e.owner_id=${a.staff_id}::uuid then 'mine' end],null) in_views
     from erp_private.party_communications e left join erp_private.leads l on l.lead_id=e.lead_id left join erp_private.letter_directory d on d.directory_id=e.directory_id left join erp_private.letters o on o.letter_id=e.letter_id
     where (${firm}::uuid is null or e.firm_id=${firm}::uuid) and (${lead}::uuid is null or e.lead_id=${lead}::uuid) and (${entry}::uuid is null or e.entry_id=${entry}::uuid) and (${channel}::text is null or e.channel=${channel}::text) and (${kind}::text is null or (e.lead_id is not null)=(${kind}::text='Lead')) and (e.lead_id is null or ${leads}) and (e.directory_id is null or ${third})
      and (${query}='' or position(lower(${query}) in lower(concat_ws(' ',e.reference,l.company_name,d.organisation,e.contact_name,e.subject)))>0)),
    shown as(select * from filtered where ${look.view}::text='all' or ${look.view}::text=any(in_views)),
    wanted as(select s.*,row_number() over(order by case when ${look.sort}::text='client' then lower(party) end,case when ${look.sort}::text='oldest' then happened_at end,case when ${look.sort}::text='due' then followup_date end nulls last,happened_at desc,entry_id) at from shown s order by at limit ${size} offset ${page*size})
   select (select count(*)::int from shown) total,(select jsonb_build_object('all',count(*),'open',count(*) filter(where 'open'=any(in_views)),'waiting',count(*) filter(where 'waiting'=any(in_views)),'due',count(*) filter(where 'due'=any(in_views)),'mine',count(*) filter(where 'mine'=any(in_views)),'closed',count(*) filter(where 'closed'=any(in_views))) from filtered) views,
    coalesce((select jsonb_agg(to_jsonb(x)-'request_id'-'in_views'-'at' order by x.at) from wanted x),'[]'::jsonb) rows`;
  if(look.out){
   const {workListFile,plainDay,kenyaDay}=await import('./work-list-export.ts'),firms=new Map((await tx`select firm_id,firm_code from erp_private.firms`).map((x:any)=>[x.firm_id,x.firm_code]));
   return {file:await workListFile(tx,a,'log',r.rows.map((x:any)=>({...x,on_day:kenyaDay(x.happened_at),followup_date:plainDay(x.followup_date),firm_code:firms.get(x.firm_id)||''})),['View: '+look.view,channel?'Channel: '+channel:'',kind?'With: '+kind:'',query?'Search: '+query:''])};
  }
  // The timeline of one lead also names its official letters.
  const letters=lead&&await can('correspondence_list')?await tx`select letter_id,reference,version,subject,status,letter_date::text from erp_private.letters where lead_id=${lead} order by letter_date desc,created_at desc limit 50`:[];
  const about=lead&&leads?(await tx`select lead_id,firm_id,company_name,stage from erp_private.leads where lead_id=${lead} and deleted_at is null`)[0]:undefined;
  return {...r,letters,lead:about,view:look.view,sort:look.sort,page,page_size:size,query,firm_id:firm,has_more:(page+1)*size<r.total};
 }
 if(p.action==='party_log_options'){
  const firm=uuid(p.firm_id);
  return {leads:leads?await tx`select lead_id,company_name,contact_name from erp_private.leads where firm_id=${firm} and deleted_at is null and stage not in('Converted','Lost') order by lower(company_name),lead_id limit 1000`:[],
   contacts:third?await tx`select directory_id,organisation,contact_name from erp_private.letter_directory where firm_id=${firm} and status='Active' order by lower(organisation),lower(contact_name),directory_id limit 1000`:[]};
 }
 if(p.action==='party_log_save'){
  const at=new Date(String(p.happened_at||'')+':00+03:00');
  if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(String(p.happened_at||''))||!Number.isFinite(at.getTime()))fail(400,'Give the date and time.');
  const channel=choice(p.channel,PARTY_CHANNELS),v={channel,direction:NO_DIRECTION.includes(channel)?null:choice(p.direction,['Incoming','Outgoing']),subject:text(p.subject,200),summary:text(p.summary,8000),contact:text(p.contact_name||'',160,false)||null,
   followup:date(p.followup_date),status:choice(p.status||'Open',['Open','Waiting','Closed']),resolution:text(p.resolution||'',1000,false)||null};
  if(at.getTime()>Date.now()+6e4&&channel!=='Meeting')fail(400,'Use the present or a past time. Only a meeting can be in the future.');
  if(v.status==='Closed'&&!v.resolution)fail(400,'Say how this was resolved before closing it.');
  const old=p.entry_id?one(await tx`select * from erp_private.party_communications where entry_id=${uuid(p.entry_id)} for update`):null;
  if(old&&String(old.revision)!==revision(p.revision))fail(409,'This entry changed. Refresh before saving.');
  const firm=old?old.firm_id:uuid(p.firm_id),lead=old?old.lead_id:p.party_kind==='Lead'?uuid(p.lead_id):null,third_=old?old.directory_id:p.party_kind==='Third party'?uuid(p.directory_id):null;
  if(!lead===!third_)fail(400,'Choose the lead or the third-party contact.');
  if(lead?!leads:!third)fail(403,'This lead or contact is not open to your account.');
  if(!old)one(lead?await tx`select 1 from erp_private.leads where lead_id=${lead} and firm_id=${firm} and stage not in('Converted','Lost')`:await tx`select 1 from erp_private.letter_directory where directory_id=${third_} and firm_id=${firm} and status='Active'`);
  const ref=text(p.letter_reference||'',60,false).toUpperCase();
  let letter=null;if(ref){[letter]=await tx`select letter_id from erp_private.letters where reference=${ref} and firm_id=${firm} and (lead_id=${lead}::uuid or directory_id=${third_}::uuid) order by version desc limit 1`;if(!letter)fail(400,'No official letter to this lead or contact has that reference.');}
  const letterId=letter?.letter_id||null;
  if(channel==='Letter'&&v.direction==='Outgoing')fail(400,'Prepare outgoing letters under Letters. Record here only a letter you received.');
  if(old){await tx`update erp_private.party_communications set contact_name=${v.contact},channel=${v.channel},direction=${v.direction},happened_at=${at.toISOString()},subject=${v.subject},summary=${v.summary},letter_id=${letterId},followup_date=${v.followup},status=${v.status},resolution=${v.resolution} where entry_id=${old.entry_id}`;return {ok:true,entry_id:old.entry_id,reference:old.reference};}
  const rid=uuid(p.request_id),done=await tx`select entry_id,reference from erp_private.party_communications where request_id=${rid}`;if(done.length)return done[0];
  const reference=await number(tx,firm,'COM',String(p.happened_at).slice(0,10));
  return one(await tx`insert into erp_private.party_communications(request_id,reference,firm_id,lead_id,directory_id,contact_name,channel,direction,happened_at,subject,summary,letter_id,owner_id,followup_date,status,resolution)
   values(${rid},${reference},${firm},${lead},${third_},${v.contact},${v.channel},${v.direction},${at.toISOString()},${v.subject},${v.summary},${letterId},${a.staff_id},${v.followup},${v.status},${v.resolution}) returning entry_id,reference`);
 }
 fail(400,'Unknown log action.');
}
