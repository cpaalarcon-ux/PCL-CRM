import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';
import {mapAllAccounts,readyForLedger,checkJournal} from './helpers/client-mappings.mjs';
const require=createRequire(import.meta.url),{PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
const {ledgerAction}=await import('../supabase/functions/staff-workspace-v12/ledger-actions.ts');
const {presenceAction}=await import('../supabase/functions/staff-workspace-v12/presence-actions.ts');
const {recordCommentAction}=await import('../supabase/functions/staff-workspace-v12/record-comment-actions.ts');
const {discussionAction}=await import('../supabase/functions/staff-workspace-v12/discussion-actions.ts');
const {closingEntry,proposeOpening,openingVariance,closeBlockers}=await import('../supabase/functions/staff-workspace-v12/year-close-rules.mjs');
const root=path.resolve(import.meta.dirname,'..'),db=new PGlite(),id=()=>crypto.randomUUID(),F=id(),C=id(),P=id(),actors={};
const tx=async(parts,...v)=>{const sql=parts.reduce((s,p,i)=>s+p+(i<v.length?'$'+(i+1):''),'');return (await db.query(sql,v)).rows;};tx.json=x=>JSON.stringify(x);tx.array=x=>'{'+x.join(',')+'}';
async function as(role,fn){const a=actors[role];await db.exec('begin');try{await db.query(`select set_config('request.jwt.claims',$1,true)`,[JSON.stringify({sub:a.auth_user_id,session_id:a.session})]);await db.exec('set local role erp_api');const r=await fn(a);await db.exec('commit');return r;}catch(e){await db.exec('rollback');throw e;}}
const rc=(role,p)=>as(role,a=>recordCommentAction(tx,a,p));
const chat=(role,p)=>as(role,a=>discussionAction(tx,a,p));
const ledger=(role,p)=>as(role,a=>ledgerAction(tx,a,p,{download:async()=>({data:null})}));

test('year close rules: company closes to retained earnings, partnership is not guessed, variance names differences',()=>{
 const rows=[{code:'10000',name:'Cash',net:1700},{code:'30000',name:'Share capital',net:-1000},{code:'40000',name:'Sales',net:-900},{code:'50000',name:'Cost of sales',net:200}];
 const c=closingEntry(rows,'Limited company');assert.equal(c.ok,true);assert.equal(c.profit,700);
 assert.deepEqual(c.lines.map(l=>[l.account_code,l.debit,l.credit]),[['40000',900,0],['50000',0,200],['31000',0,700]]);
 assert.equal(c.lines.reduce((s,l)=>s+l.debit-l.credit,0),0);
 const loss=closingEntry([{code:'40000',net:-100},{code:'60000',net:300}],'Limited company');assert.equal(loss.profit,-200);assert.deepEqual(loss.lines.at(-1),{account_code:'31000',source_name:'',debit:200,credit:0,description:'Net loss for the year to retained earnings'});
 assert.equal(closingEntry(rows,'Sole proprietor').lines.at(-1).account_code,'35000');
 const pt=closingEntry(rows,'Partnership');assert.equal(pt.ok,false);assert.match(pt.reason,/signed deed/);
 assert.equal(closingEntry([{code:'10000',net:5}],'Limited company').ok,false);
 const o=proposeOpening(rows,'Limited company');assert.equal(o.ok,true);assert.equal(o.balanced,true);
 assert.deepEqual(o.lines.map(l=>[l.account_code,l.debit,l.credit]),[['10000',1700,0],['30000',0,1000],['31000',0,700]]);
 // After the close is posted the P&L is zero and retained earnings already holds the profit: the same proposal, nothing counted twice.
 const after=proposeOpening([{code:'10000',net:1700},{code:'30000',net:-1000},{code:'31000',net:-700}],'Limited company');assert.deepEqual(after.lines,o.lines.map(l=>({...l,source_name:l.source_name==='Cash'?'':l.source_name})).map((l,i)=>({...l,source_name:''})));
 assert.equal(openingVariance(o.lines,null).state,'Not loaded');
 assert.equal(openingVariance(o.lines,[{account_code:'10000',debit:1700,credit:0},{account_code:'30000',debit:0,credit:1000},{account_code:'31000',debit:0,credit:700}],'Posted').state,'Agrees');
 const v=openingVariance(o.lines,[{account_code:'10000',debit:1650,credit:0},{account_code:'30000',debit:0,credit:1000},{account_code:'31000',debit:0,credit:650}],'Draft');
 assert.equal(v.state,'Differs');assert.equal(v.differences,2);assert.equal(v.rows[0].difference,-50);
 assert.deepEqual(closeBlockers({journals:[{kind:'Adjustment',status:'Draft'}],hasPosted:true,ledgerClosed:false}).length,2);
});

test('the year close is prepared as a draft, reviewed by another person, and the next year opening is compared',async t=>{
 t.after(()=>db.close());
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create table auth.sessions(id uuid primary key,user_id uuid references auth.users);create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;`);
 for(const f of fs.readdirSync(root+'/supabase/migrations').sort()){const q=fs.readFileSync(root+'/supabase/migrations/'+f,'utf8').replace('CREATE EXTENSION IF NOT EXISTS pg_cron;','').replace(/SELECT cron.schedule[^\n]+/g,'');await db.exec(q);}
 await tx`insert into erp_private.firms(firm_id,firm_code,legal_name) values(${F},'ACTQA','Fictional activity firm')`;
 for(const role of ['PARTNER','MANAGER','ASSISTANT']){const a=actors[role]={staff_id:id(),auth_user_id:id(),session:id(),category_code:role};await tx`insert into auth.users(id) values(${a.auth_user_id})`;await tx`insert into auth.sessions(id,user_id) values(${a.session},${a.auth_user_id})`;await tx`insert into erp_private.staff_members(staff_id,auth_user_id,staff_identifier,login_id,full_name,category_code,employment_type,contract_end_date,access_status,sessions_invalid_before) values(${a.staff_id},${a.auth_user_id},${role},${role.toLowerCase()},${'Fictional '+role},${role},'Permanent','2027-12-31','Active',now()-interval '1 day')`;await tx`insert into erp_private.pilot_sessions(session_id,staff_id,expires_at) values(${a.session},${a.staff_id},now()+interval '1 hour')`;await tx`insert into erp_private.staff_firm_access(staff_id,firm_id,scope) values(${a.staff_id},${F},'Assigned')`;}
 await tx`insert into erp_private.clients(client_id,company_name,owner_staff_id) values(${C},'Fictional activity client',${actors.MANAGER.staff_id})`;await tx`insert into erp_private.client_firm_links(client_id,firm_id) values(${C},${F})`;
 await tx`insert into erp_private.projects(project_id,client_id,handling_firm_id,project_name,service_code,owner_staff_id) values(${P},${C},${F},'Fictional activity project','TAX-COMP',${actors.MANAGER.staff_id})`;
 for(const role of Object.keys(actors))await tx`insert into erp_private.project_assignments(project_id,staff_id,handling_firm_id,role_on_job) values(${P},${actors[role].staff_id},${F},${role})`;
 await mapAllAccounts(tx,as,C);
 await tx`update erp_private.clients set legal_entity_type='Limited company',entity_evidence='Fictional verified incorporation',year_end_month=12,year_end_day=31 where client_id=${C}`;
 await readyForLedger(tx,C);
 const period=await ledger('MANAGER',{action:'ledger_period_create',project_id:P,starts_on:'2026-01-01',ends_on:'2026-12-31'}),base={project_id:P,period_id:period.period_id};
 const jr=async jid=>ledger('ASSISTANT',{...base,action:'ledger_journal_read',journal_id:jid});
 const post=async(jid,pb=base,reviewer='MANAGER')=>{let x=await ledger('ASSISTANT',{...pb,action:'ledger_journal_read',journal_id:jid});await ledger(reviewer==='MANAGER'?'ASSISTANT':'MANAGER',{...pb,action:'ledger_journal_submit',journal_id:jid,revision:x.journal.revision});await checkJournal(tx,jid);x=await ledger('ASSISTANT',{...pb,action:'ledger_journal_read',journal_id:jid});await ledger(reviewer,{...pb,action:'ledger_journal_review',journal_id:jid,revision:x.journal.revision,status:'Posted',review_note:'Fictional independent review.'});};
 const line=(code,debit,credit)=>({account_code:code,debit,credit,source_status:'Confirmed',source_reference:'Fictional source'});
 const save=(pb,kind,ref,date,lines)=>ledger('ASSISTANT',{...pb,action:'ledger_journal_save',kind,reference:ref,journal_date:date,evidence:'Fictional approved source',lines});
 const op=await save(base,'Opening','OPEN-2026','2026-01-01',[line('10000',1000,0),line('30000',0,1000)]);await post(op.journal_id);
 const sales=await save(base,'Adjustment','SALES-2026','2026-06-30',[line('10000',900,0),line('40000',0,900)]);await post(sales.journal_id);
 const cost=await save(base,'Adjustment','COST-2026','2026-07-31',[line('50000',200,0),line('10000',0,200)]);
 let r=await ledger('ASSISTANT',{...base,action:'ledger_year_close_read'});
 assert.match(r.close.blockers[0],/await preparation or review/,'an unposted journal blocks the close');
 await post(cost.journal_id);
 r=await ledger('ASSISTANT',{...base,action:'ledger_year_close_read'});
 assert.equal(r.close.blockers.length,0);assert.equal(r.close.profit,700);assert.equal(r.variance.state,'No next year');
 assert.deepEqual(r.opening_proposal.lines.map(l=>[l.account_code,l.debit,l.credit]),[['10000',1700,0],['30000',0,1000],['31000',0,700]]);
 await assert.rejects(()=>ledger('ASSISTANT',{...base,action:'ledger_year_close_prepare'}),/Manager or Partner/);
 const yc=await ledger('MANAGER',{...base,action:'ledger_year_close_prepare'});assert.equal(yc.prepared,true);
 assert.equal((await ledger('MANAGER',{...base,action:'ledger_year_close_prepare'})).reused,true,'preparing twice returns the same draft');
 assert.equal((await tx`select count(*)::int n from erp_private.ledger_journals where period_id=${period.period_id} and kind='Year close'`)[0].n,1);
 assert.equal((await tx`select status from erp_private.ledger_journals where journal_id=${yc.journal_id}`)[0].status,'Draft');
 await post(yc.journal_id,base,'PARTNER');
 r=await ledger('ASSISTANT',{...base,action:'ledger_year_close_read'});
 assert.equal(r.close.posted,true);assert.deepEqual(r.opening_proposal.lines.map(l=>[l.account_code,l.debit,l.credit]),[['10000',1700,0],['30000',0,1000],['31000',0,700]],'same proposal once the close is posted');
 const next=await ledger('MANAGER',{action:'ledger_period_create',project_id:P,starts_on:'2027-01-01',ends_on:'2027-12-31'}),nb={project_id:P,period_id:next.period_id};
 r=await ledger('ASSISTANT',{...base,action:'ledger_year_close_read'});assert.equal(r.variance.state,'Not loaded');
 const o2=await save(nb,'Opening','OPEN-2027','2027-01-01',[line('10000',1650,0),line('30000',0,1000),line('31000',0,650)]);
 r=await ledger('ASSISTANT',{...base,action:'ledger_year_close_read'});assert.equal(r.variance.state,'Differs');assert.equal(r.variance.differences,2);assert.equal(r.variance.status,'Draft');

 // Journal cards in the project conversation: the preparer asks for review, a different leader approves from the card.
 await post(o2.journal_id,nb);
 const rj=await save(nb,'Adjustment','CARD-2027','2027-03-31',[line('10000',50,0),line('40000',0,50)]);
 await assert.rejects(()=>chat('ASSISTANT',{action:'discussion_request_review',journal_id:rj.journal_id}),/submitted/i,'a draft cannot be put up for review');
 let x=await ledger('ASSISTANT',{...nb,action:'ledger_journal_read',journal_id:rj.journal_id});
 await ledger('ASSISTANT',{...nb,action:'ledger_journal_submit',journal_id:rj.journal_id,revision:x.journal.revision});await checkJournal(tx,rj.journal_id);
 x=await ledger('ASSISTANT',{...nb,action:'ledger_journal_read',journal_id:rj.journal_id});
 const rq=await chat('ASSISTANT',{action:'discussion_request_review',journal_id:rj.journal_id});assert.ok(rq.message_id);
 assert.equal((await chat('ASSISTANT',{action:'discussion_request_review',journal_id:rj.journal_id})).duplicate,true,'asking twice posts once');
 const view=async role=>(await chat(role,{action:'discussion_messages',channel_id:rq.channel_id})).messages.find(m=>m.message_id===rq.message_id);
 let card=(await view('MANAGER')).journal_card;assert.equal(card.status,'Submitted');assert.equal(card.can_review,true);
 assert.equal((await view('ASSISTANT')).journal_card.can_review,false,'the preparer cannot review their own journal');
 assert.equal((await view('MANAGER')).is_review_request,true);
 // Morning digest: what is waiting on each person, one notification a day, switchable by the person.
 const wed='2026-12-09',sat='2026-12-12',mgr=actors.MANAGER.staff_id;
 assert.equal((await tx`select erp_private.waiting_digest_text(${mgr}::uuid,${wed}::date) t`)[0].t,'Waiting on you: 1 journal to review.');
 assert.equal((await tx`select erp_private.waiting_digest_text(${actors.ASSISTANT.staff_id}::uuid,${wed}::date) t`)[0].t,null,'the preparer has nothing to review');
 const n1=(await tx`select erp_private.waiting_digest_scan(${wed}::date) n`)[0].n;assert.ok(n1>=2,'the Manager and the Partner are told');
 assert.equal((await tx`select erp_private.waiting_digest_scan(${wed}::date) n`)[0].n,0,'one digest per person per day');
 assert.equal((await tx`select erp_private.waiting_digest_scan(${sat}::date) n`)[0].n,0,'no digest at weekends');
 assert.match((await tx`select message from erp_private.notifications where recipient_id=${mgr}::uuid and event_key like 'digest:%'`)[0].message,/1 journal to review/);
 await as('MANAGER',a=>presenceAction(tx,a,{action:'notification_digest_save',digest_enabled:false},{}));
 assert.equal((await as('MANAGER',a=>presenceAction(tx,a,{action:'notification_digest_read'},{}))).digest_enabled,false);
 assert.equal((await tx`select erp_private.waiting_digest_scan('2026-12-10'::date) n`)[0].n,1,'only the Partner is told once the Manager switches it off');
 await ledger('PARTNER',{...nb,action:'ledger_journal_review',journal_id:rj.journal_id,revision:x.journal.revision,status:'Posted',review_note:'Approved from the card.'});
 card=(await view('MANAGER')).journal_card;assert.equal(card.status,'Posted');assert.equal(card.can_review,false,'the card follows the journal, so a posted journal offers no buttons');
 const link=await chat('MANAGER',{action:'discussion_shared_link',channel_id:rq.channel_id,message_id:rq.message_id});assert.equal(link.project_id,P);
 // Project conversation exists as soon as an engagement is active, and a journal has its own comment thread.
 const ch1=(await as('MANAGER',()=>tx`select erp_private.ensure_project_channel(${P}::uuid) c`))[0].c,ch2=(await as('ASSISTANT',()=>tx`select erp_private.ensure_project_channel(${P}::uuid) c`))[0].c;
 assert.equal(ch1,ch2);assert.equal(ch1,rq.channel_id,'one project conversation, never a second');
 const rid=id(),c1=await rc('MANAGER',{action:'record_comment_add',record_kind:'journal',record_id:rj.journal_id,body:'Please attach the supplier invoice.',request_id:rid});assert.ok(c1.comment_id);
 assert.equal((await rc('MANAGER',{action:'record_comment_add',record_kind:'journal',record_id:rj.journal_id,body:'Please attach the supplier invoice.',request_id:rid})).duplicate,true,'sending twice stores one comment');
 let th=await rc('ASSISTANT',{action:'record_comment_list',record_kind:'journal',record_id:rj.journal_id});assert.equal(th.comments.length,1);assert.equal(th.comments[0].mine,false);assert.match(th.comments[0].body,/supplier invoice/);
 assert.equal((await rc('MANAGER',{action:'record_comment_list',record_kind:'journal',record_id:rj.journal_id})).comments[0].mine,true);
 assert.equal((await tx`select count(*)::int n from erp_private.notifications where recipient_id=${actors.ASSISTANT.staff_id}::uuid and event_key like 'comment:%'`)[0].n,1,'the preparer is told');
 assert.equal((await tx`select count(*)::int n from erp_private.notifications where recipient_id=${actors.MANAGER.staff_id}::uuid and event_key like 'comment:%'`)[0].n,0,'the author is not told about their own comment');
 await assert.rejects(()=>rc('MANAGER',{action:'record_comment_add',record_kind:'journal',record_id:id(),body:'x',request_id:id()}),/access/);
 await assert.rejects(()=>rc('MANAGER',{action:'record_comment_add',record_kind:'invoice',record_id:rj.journal_id,body:'x',request_id:id()}),/not available/);
 await assert.rejects(()=>as('MANAGER',()=>tx`update erp_private.record_comments set body='changed'`),/permission denied/i,'comments cannot be edited');
 // Item 8: Monday filing deadlines in the digest, and the client tax report confirmation reminder.
 await tx`insert into erp_private.period_due_dates(client_id,starts_on,ends_on,filing_class,suggested_due_date,status,confirmed_by,fallback_reason) values(${C}::uuid,'2026-11-01','2026-11-30','VAT','2026-12-20','TASK_DATE_FALLBACK',${actors.MANAGER.staff_id}::uuid,'Fictional fallback for the test')`;
 assert.equal((await tx`select erp_private.waiting_digest_text(${mgr}::uuid,'2026-12-14'::date) t`)[0].t.includes('1 filing deadline this week'),true,'Monday digest names the week\'s deadlines');
 assert.equal(((await tx`select erp_private.waiting_digest_text(${mgr}::uuid,'2026-12-15'::date) t`)[0].t||'').includes('filing deadline'),false,'only on Mondays');
 assert.equal(((await tx`select erp_private.waiting_digest_text(${actors.ASSISTANT.staff_id}::uuid,'2026-12-14'::date) t`)[0].t||'').includes('filing deadline'),false,'Assistants do not get the deadline line');
 const pack=id();
 await tx`insert into erp_private.ledger_report_packs(pack_id,period_id,project_id,client_id,pack_kind,report_kind,as_of,file_format,file_name,status_word,fingerprint,is_final,report_reference,generated_by,generated_at,report_window) values(${pack}::uuid,${period.period_id}::uuid,${P}::uuid,${C}::uuid,'Client tax report','Month','2026-10-31','pdf','client-tax-report.pdf','Final',${'a'.repeat(64)},true,'CTR-FICTIONAL1-20261031-01',${actors.ASSISTANT.staff_id}::uuid,'2026-12-04T07:00:00Z',${tx.json({basis:'month',starts_on:'2026-10-01',ends_on:'2026-10-31',as_of:'2026-10-31'})})`;
 assert.equal((await tx`select erp_private.taxlead_reminder_scan('2026-12-09'::date) n`)[0].n>=2,true,'the Manager and the Partner are reminded after two days');
 assert.equal((await tx`select count(*)::int n from erp_private.notifications where recipient_id=${actors.ASSISTANT.staff_id}::uuid and event_key like 'taxlead:%'`)[0].n,0,'the person who generated it is not reminded');
 assert.equal((await tx`select erp_private.taxlead_reminder_scan('2026-12-10'::date) n`)[0].n,0,'once a week');
 assert.equal((await tx`select erp_private.taxlead_reminder_scan('2026-12-12'::date) n`)[0].n,0,'no reminders at weekends');
 assert.equal((await tx`select erp_private.taxlead_reminder_scan('2026-12-16'::date) n`)[0].n>=2,true,'again the next week');
 assert.match((await tx`select message from erp_private.notifications where event_key like 'taxlead:%' limit 1`)[0].message,/Client tax report for .* has waited \d+ days for a Manager or Partner to confirm it/);
 await tx`insert into erp_private.ledger_report_pack_events(pack_id,project_id,event,actor_id) values(${pack}::uuid,${P}::uuid,'Confirmed',${actors.MANAGER.staff_id}::uuid)`;
 assert.equal((await tx`select erp_private.taxlead_reminder_scan('2026-12-23'::date) n`)[0].n,0,'nothing once it is confirmed');
});
