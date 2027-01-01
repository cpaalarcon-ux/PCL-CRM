import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
globalThis.Deno=globalThis.Deno||{env:{get:()=>''}};
const {p9Action}=await import('../supabase/functions/staff-workspace-v12/p9-actions.ts');
const {readWorkspaceTaxCasePage}=await import('../supabase/functions/staff-workspace-v12/workspace-read.ts');
const root=path.resolve(import.meta.dirname,'..'),db=new PGlite(),id=()=>crypto.randomUUID(),F=id(),C=id(),P=id(),D=id(),actors={};
const tx=async(parts,...v)=>{const sql=parts.reduce((s,p,i)=>s+p+(i<v.length?'$'+(i+1):''),'');return (await db.query(sql,v)).rows;};tx.json=x=>JSON.stringify(x);tx.array=x=>'{'+x.join(',')+'}';
async function as(role,fn){const a=actors[role];await db.exec('begin');try{await db.query(`select set_config('request.jwt.claims',$1,true)`,[JSON.stringify({sub:a.auth_user_id,session_id:a.session})]);await db.exec('set local role erp_api');const r=await fn(a);await db.exec('commit');return r;}catch(e){await db.exec('rollback');throw e;}}
const PDFLib=require(path.resolve(import.meta.dirname,'../supabase/functions/staff-workspace-v6/node_modules/pdf-lib'));
test('P9 cards: prepared from confirmed months, released by a second person, kept with every version',async t=>{
 t.after(()=>db.close());
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create table auth.sessions(id uuid primary key,user_id uuid references auth.users);create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;`);
 for(const f of fs.readdirSync(root+'/supabase/migrations').sort()){const q=fs.readFileSync(root+'/supabase/migrations/'+f,'utf8').replace('CREATE EXTENSION IF NOT EXISTS pg_cron;','').replace(/SELECT cron.schedule[^\n]+/g,'');await db.exec(q);}
 await tx`insert into erp_private.firms(firm_id,firm_code,legal_name) values(${F},'V3QA','Fictional V3 firm')`;
 for(const role of ['PARTNER','MANAGER','SUPERVISOR','ASSISTANT','INTERN']){const a=actors[role]={staff_id:id(),auth_user_id:id(),session:id(),category_code:role};await tx`insert into auth.users(id) values(${a.auth_user_id})`;await tx`insert into auth.sessions(id,user_id) values(${a.session},${a.auth_user_id})`;await tx`insert into erp_private.staff_members(staff_id,auth_user_id,staff_identifier,login_id,full_name,category_code,employment_type,contract_end_date,access_status,sessions_invalid_before) values(${a.staff_id},${a.auth_user_id},${role},${role.toLowerCase()},${'Fictional '+role},${role},'Permanent','2027-12-31','Active',now()-interval '1 day')`;await tx`insert into erp_private.pilot_sessions(session_id,staff_id,expires_at) values(${a.session},${a.staff_id},now()+interval '1 hour')`;await tx`insert into erp_private.staff_firm_access(staff_id,firm_id,scope) values(${a.staff_id},${F},'Assigned')`;}
 await tx`insert into erp_private.clients(client_id,company_name,owner_staff_id,kra_pin) values(${C},'Fictional P9 client',${actors.ASSISTANT.staff_id},'P000000001A')`;await tx`insert into erp_private.client_firm_links(client_id,firm_id) values(${C},${F})`;
 await tx`insert into erp_private.projects(project_id,client_id,handling_firm_id,project_name,service_code,owner_staff_id) values(${P},${C},${F},'Fictional P9 project','TAX-COMP',${actors.MANAGER.staff_id})`;
 for(const role of Object.keys(actors))await tx`insert into erp_private.project_assignments(project_id,staff_id,handling_firm_id,role_on_job) values(${P},${actors[role].staff_id},${F},${role})`;
 await tx`insert into erp_private.documents(document_id,client_id,handling_firm_id,project_id,category,file_name,object_key,file_size_bytes,sha256,mime_type,uploaded_by) values(${D},${C},${F},${P},'Working Papers','Fictional.xlsx',${'qa/'+D},100,${'a'.repeat(64)},'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',${actors.ASSISTANT.staff_id})`;
 const LIM={rate_key:'KE_PAYROLL_LIMITS',parameters:{pension_monthly_cap:30000,mortgage_monthly_cap:30000,medical_monthly_cap:15000}};
 const emp=(n,pin)=>({name:'Fictional Employee '+n,pin,employee_id:'2000000'+n,source_row:n,employment_type:'Permanent',other_pension:0,postretirement_medical:0,mortgage_interest:0,resident:true});
 const calc=(n,x={})=>({source_row:n,gross:100000,taxable_benefits:0,employee_nssf:2160,employer_nssf:2160,shif:2750,employee_ahl:1500,employer_ahl:1500,nita:50,other_deductions:0,allowed_deductions:6410,exemption:0,taxable:93590,gross_tax:21000,personal_relief:2400,insurance_relief:0,paye:18600,...x});
 const addImport=async(month,status,calcOver={})=>{const start=`2026-${String(month).padStart(2,'0')}-01`,end=new Date(Date.UTC(2026,month,0)).toISOString().slice(0,10);await db.exec('set session_replication_role=replica');try{await tx`insert into erp_private.period_imports(import_id,project_id,client_id,document_id,kind,source_type,coverage_mode,starts_on,ends_on,payload,source_hash,status,prepared_by) values(${id()},${P},${C},${D},'Payroll','PAYROLL','PAYROLL_MONTHLY',${start},${end},${tx.json({employees:[emp(1,'A000000001Z'),emp(2,'A000000002Z')],calculated:[calc(1,calcOver),calc(2)],rules:[LIM],issues:[],differences:[]})},${'h'+month+status},${status},${actors.ASSISTANT.staff_id})`;}finally{await db.exec('set session_replication_role=origin');}};
 const person=async(name,pin,surname,other)=>{await db.exec('set session_replication_role=replica');try{await tx`insert into erp_private.client_payroll_people(client_id,name,kra_pin,national_id,started_on,created_by,surname,other_names) values(${C},${name},${pin},${'2'+pin.slice(1,10).replace(/^0+/,'').padStart(7,'0')},'2025-01-01',${actors.MANAGER.staff_id},${surname},${other})`;}finally{await db.exec('set session_replication_role=origin');}};
 const p9=(role,p)=>as(role,a=>p9Action(tx,a,{project_id:P,...p},()=>PDFLib));
 const quiet=async fn=>{await db.exec('set session_replication_role=replica');try{return await fn();}finally{await db.exec('set session_replication_role=origin');}};
 const DEC=[{month:'2026-12',reason:'The business closed on 30 November'}],prep=(role,x={})=>p9(role,{action:'statutory_file_p9_prepare',year:2026,empty_months:DEC,...x}),submit=(role,x={})=>p9(role,{action:'statutory_file_p9_submit',year:2026,empty_months:DEC,...x});
 await person('Fictional Employee 1','A000000001Z','Fictionalone','Person A');await person('Fictional Employee 2','A000000002Z','Fictionaltwo','Person B');
 for(const action of ['statutory_file_p9_read','statutory_file_payroll_overview'])await assert.rejects(()=>p9('INTERN',{action,year:2026}),/staff with client access/);
 let r=await p9('ASSISTANT',{action:'statutory_file_p9_read'});assert.deepEqual([r.years,r.sets],[[],[]]);assert.equal(r.columns.length,18);
 for(let m=1;m<=11;m++)await addImport(m,'Confirmed');await addImport(12,'Submitted');
 // the overview: one client, its months and its people
 const o=await p9('ASSISTANT',{action:'statutory_file_payroll_overview',year:2026,project_id:undefined});
 assert.equal(o.total,1);assert.equal(o.rows[0].company_name,'Fictional P9 client');assert.equal(o.rows[0].project_id,P);assert.equal(o.rows[0].months['2026-11'],'Confirmed');assert.equal(o.rows[0].months['2026-12'],'Submitted');assert.equal(o.rows[0].people,2);assert.equal(o.rows[0].p9,null);
 assert.equal((await p9('ASSISTANT',{action:'statutory_file_payroll_overview',year:2026,query:'nothing like it'})).total,0);
 assert.deepEqual(o.views,{all:1,waiting:1,returned:0,no_pin:0,p9_review:0,p9_open:1});assert.equal((await p9('ASSISTANT',{action:'statutory_file_payroll_overview',year:2026,view:'returned'})).total,0);
 assert.equal((await p9('ASSISTANT',{action:'statutory_file_payroll_overview',year:2026,view:'waiting',sort:'people',export:true})).file.rows,1);
 // The filing packs of the same client: views, order and pages.
 await quiet(async()=>{for(const [kind,a,b,status] of [['VAT','2026-01-01','2026-01-31','Draft'],['VAT','2026-02-01','2026-02-28','Returned'],['PAYE','2026-03-01','2026-03-31','Draft']])await tx`insert into erp_private.tax_cases(project_id,kind,starts_on,ends_on,status,prepared_by) values(${P},${kind},${a},${b},${status},${actors.MANAGER.staff_id})`;});
 const packs=x=>as('MANAGER',()=>readWorkspaceTaxCasePage(tx,{page:0,query:'',firm:null,client:null,project:null,projects:null,...x}));
 let k=await packs({});assert.deepEqual([k.total,k.rows[0].kind,k.views],[3,'PAYE',{all:3,draft:2,submitted:0,returned:1,locked:0,filed:0}]);k=await packs({view:'draft',sort:'oldest'});assert.deepEqual([k.total,k.rows[0].starts_on,k.rows[0].is_latest],[2,'2026-01-01',true]);assert.deepEqual((await packs({kind:'VAT'})).views.all,2);assert.equal((await packs({projects:[]})).total,0);assert.deepEqual([(await packs({size:1,page:1})).rows[0].ends_on,(await packs({size:1,page:1})).has_more],['2026-02-28',true]);
 // only confirmed months count, and an empty month needs its reason
 let x=await prep('ASSISTANT',{empty_months:[]});assert.equal(x.ready,false);assert.ok(x.issues.some(i=>/December 2026: there is no confirmed payroll/.test(i)));
 x=await prep('ASSISTANT',{empty_months:[{month:'2026-12',reason:'none'}]});assert.ok(x.issues.some(i=>/December 2026: say why no payroll ran/.test(i)));
 await assert.rejects(()=>submit('ASSISTANT',{empty_months:[]}),/not ready/);
 x=await prep('ASSISTANT');assert.deepEqual(x.issues,[]);assert.equal(x.ready,true);assert.equal(x.employees[0].rows[11],null);assert.equal(x.employees[0].rows[0].A,100000);assert.equal(x.employees[0].rows[0].E1,30000,'E1 is worked out for older months');assert.equal(x.totals.payroll_paye,18600*22);assert.equal(x.totals.paye,18600*22);
 assert.equal((await tx`select count(*)::int n from erp_private.p9_sets`)[0].n,0,'checking keeps nothing');
 assert.ok((await tx`select count(*)::int n from erp_private.payroll_access_log where surface='P9 cards'`)[0].n>=2);
 await assert.rejects(()=>prep('ASSISTANT',{release:true}),/checked by a second person/);
 // a P10 released for another PAYE figure stops the cards
 await quiet(()=>tx`insert into erp_private.statutory_file_exports(client_id,project_id,import_id,journal_id,file_kind,layout_code,month,row_count,totals,reconciliation,notes,content_sha256,generated_by) select ${C},${P},import_id,${id()},'PAYE_P10','KRA_P10_SIMPLIFIED_V30_0_3_SECTION_B','2026-03-01',2,'{"section_e":{"total_paye_payable":30000}}','{}','[]',${'c'.repeat(64)},${actors.MANAGER.staff_id} from erp_private.period_imports where starts_on='2026-03-01'`);
 x=await prep('ASSISTANT');assert.ok(x.issues.some(i=>/March 2026: the P10 released in Nexus has PAYE of 30000\.00 and the confirmed payroll 37200\.00/.test(i)));
 await quiet(()=>tx`update erp_private.statutory_file_exports set totals='{"section_e":{"total_paye_payable":37200}}'`);
 x=await prep('ASSISTANT');assert.equal(x.ready,true);assert.equal(x.coverage[2].p10,'Agrees');assert.equal(x.coverage[3].p10,'No P10 released in Nexus');
 // missing register names stop the cards
 await quiet(()=>tx`update erp_private.client_payroll_people set other_names=null where kra_pin='A000000002Z'`);
 x=await prep('ASSISTANT');assert.ok(x.issues.some(i=>/Fictional Employee 2: surname and other names are missing/.test(i)));
 await quiet(()=>tx`update erp_private.client_payroll_people set other_names='Person B' where kra_pin='A000000002Z'`);
 // sent for checking: the preparer, a Supervisor and an Assistant cannot release
 const s1=(await submit('MANAGER')).set_id,rev=async i=>String((await tx`select revision from erp_private.p9_sets where set_id=${i}`)[0].revision),ok={note:'Agreed to the payrolls and the P10',checked:true};
 await assert.rejects(()=>submit('ASSISTANT'),/already waiting/);
 for(const [role,why] of [['MANAGER',/different Manager or Partner/],['SUPERVISOR',/Manager or Partner checks/],['ASSISTANT',/Manager or Partner checks/]])await assert.rejects(async()=>p9(role,{action:'statutory_file_p9_release',set_id:s1,revision:await rev(s1),...ok}),why);
 await assert.rejects(async()=>as('MANAGER',a=>tx`update erp_private.p9_sets set status='Released',reviewed_by=${a.staff_id},reviewed_at=now() where set_id=${s1}`),/different Manager or Partner/,'the database refuses self approval too');
 let v=await p9('PARTNER',{action:'statutory_file_p9_get',set_id:s1});assert.equal(v.can_review,true);assert.equal(v.cards.length,2);assert.equal(v.cards[0].detail.rows[0].A,100000);
 const cardIds=v.cards.map(c=>c.card_id);
 await assert.rejects(()=>p9('MANAGER',{action:'statutory_file_p9_download',set_id:s1,card_ids:cardIds,purpose:'Employer file',given_to:'Fictional payroll officer'}),/Only released cards/);
 // the payroll moves under the reviewer: the release stops; returned cards are not kept
 await quiet(()=>tx`update erp_private.period_imports set payload=jsonb_set(jsonb_set(jsonb_set(payload,'{calculated,0,gross_tax}','21100'),'{calculated,0,paye}','18700'),'{calculated,0,gross}','100000') where starts_on='2026-05-01'`);
 await assert.rejects(async()=>p9('PARTNER',{action:'statutory_file_p9_release',set_id:s1,revision:await rev(s1),...ok}),/changed after these cards were prepared/);
 await assert.rejects(async()=>p9('PARTNER',{action:'statutory_file_p9_return',set_id:s1,revision:await rev(s1),note:'no'}),/must be corrected/);
 await p9('PARTNER',{action:'statutory_file_p9_return',set_id:s1,revision:await rev(s1),note:'May was amended, prepare again'});
 assert.equal((await tx`select count(*)::int n from erp_private.p9_cards where set_id=${s1} and card is null and csv is null and cleared_at is not null`)[0].n,2);
 // version 1
 const s2=(await submit('ASSISTANT')).set_id;await assert.rejects(async()=>p9('MANAGER',{action:'statutory_file_p9_release',set_id:s2,revision:await rev(s2),note:ok.note}),/Confirm that you compared/);
 r=await p9('MANAGER',{action:'statutory_file_p9_release',set_id:s2,revision:await rev(s2),...ok});assert.equal(r.version,1);
 // Kept five years from the later of the release day (Nairobi) and the end of the tax year.
 const released=new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Nairobi'}).format(new Date()),from=released>'2026-12-31'?released:'2026-12-31',keep=`${Number(from.slice(0,4))+5}${from.slice(4).replace('-02-29','-02-28')}`;
 assert.equal(r.keep_until,keep);
 await assert.rejects(()=>submit('ASSISTANT'),/already released with the same figures/);
 v=await p9('ASSISTANT',{action:'statutory_file_p9_get',set_id:s2});assert.equal(v.can_download,true);assert.equal(v.up_to_date,true);const c1=v.cards.map(c=>c.card_id);
 const give=(role,x)=>p9(role,{action:'statutory_file_p9_download',set_id:s2,...x});
 await assert.rejects(()=>give('ASSISTANT',{card_ids:c1,purpose:'One employee'}),/only their own card/);
 await assert.rejects(()=>give('ASSISTANT',{card_ids:c1,purpose:'Employer file'}),/Name the person at the client/);
 await assert.rejects(()=>give('ASSISTANT',{card_ids:c1,purpose:'Archive copy',given_to:'evidence'}),/Only a Manager or Partner/);
 await assert.rejects(()=>give('ASSISTANT',{card_ids:cardIds,purpose:'Employer file',given_to:'Fictional officer'}),/not found/,'a card of another set is refused');
 const own=await give('ASSISTANT',{card_ids:[c1[0]],purpose:'One employee',pdf_only:true});assert.equal(own.files.length,1);assert.match(own.files[0].name,/^P9_2026_Fictional_P9_client_Fictional_Employee_1_A000000001Z\.pdf$/);assert.equal(atob(own.files[0].base64).slice(0,5),'%PDF-');
 const again=await give('MANAGER',{card_ids:[c1[0]],purpose:'One employee',pdf_only:true});assert.equal(again.files[0].base64,own.files[0].base64,'the same version always gives the same PDF');
 const pack=await give('ASSISTANT',{card_ids:c1,purpose:'Employer file',given_to:'Fictional payroll officer'});assert.equal(pack.files.length,4);assert.match(pack.files.find(f=>f.text).text,/Total tax \(Col\. O\),204700\.00/);
 const dl=await tx`select purpose,given_to,count(*)::int n from erp_private.p9_downloads group by 1,2 order by 1,2`;assert.deepEqual(dl.map(d=>[d.purpose,d.given_to,d.n]),[['Employer file','Fictional payroll officer',2],['One employee','Fictional Employee 1',2]]);
 // released cards cannot be edited, deleted, cleared early or read by an Intern
 await assert.rejects(()=>as('PARTNER',()=>tx`update erp_private.p9_cards set total_paye=1 where set_id=${s2}`),/never edited/);
 await assert.rejects(()=>as('PARTNER',a=>tx`update erp_private.p9_cards set card=null,csv=null,cleared_at=now(),cleared_by=${a.staff_id} where set_id=${s2}`),/must be kept until/);
 await assert.rejects(()=>as('PARTNER',()=>tx`delete from erp_private.p9_sets`));await assert.rejects(()=>as('PARTNER',()=>tx`update erp_private.p9_sets set total_paye=1 where set_id=${s2}`),/never edited/);
 assert.equal((await as('INTERN',()=>tx`select card_id from erp_private.p9_cards`)).length,0);
 await assert.rejects(async()=>p9('PARTNER',{action:'statutory_file_p9_clear',set_id:s2,revision:await rev(s2),confirm:true}),new RegExp('kept until '+keep));
 // an amended month: the released cards stop at once, and version 2 marks only the changed card
 await quiet(()=>tx`update erp_private.period_imports set payload=jsonb_set(jsonb_set(payload,'{calculated,0,gross_tax}','21000'),'{calculated,0,paye}','18600') where starts_on='2026-05-01'`);
 assert.equal((await p9('ASSISTANT',{action:'statutory_file_p9_read'})).sets.find(s=>s.set_id===s2).up_to_date,false);
 await assert.rejects(()=>give('PARTNER',{card_ids:[c1[0]],purpose:'One employee'}),/payroll changed after these cards were released/);
 x=await prep('ASSISTANT');assert.equal(x.released_version,1);assert.deepEqual(x.employees.map(e=>e.changed),[true,false]);
 await assert.rejects(()=>submit('ASSISTANT'),/why a new version is needed/);
 const s3=(await submit('ASSISTANT',{change_reason:'The May payroll was amended'})).set_id;
 r=await p9('PARTNER',{action:'statutory_file_p9_release',set_id:s3,revision:await rev(s3),...ok});assert.equal(r.version,2);
 assert.deepEqual((await tx`select version,status from erp_private.p9_sets where version is not null order by version`).map(q=>[q.version,q.status]),[[1,'Superseded'],[2,'Released']]);
 await assert.rejects(()=>give('PARTNER',{card_ids:c1,purpose:'Employer file',given_to:'Fictional officer'}),/newer version/);await assert.rejects(()=>give('ASSISTANT',{card_ids:c1,purpose:'Archive copy',given_to:'evidence'}),/Only a Manager or Partner/);
 assert.match((await give('PARTNER',{card_ids:[c1[0]],purpose:'Archive copy',given_to:'KRA query'})).files[0].name,/^ARCHIVE_v1_P9_2026/);
 // after five years a Partner clears the pay; the totals stay
 await quiet(()=>tx`update erp_private.p9_sets set keep_until='2020-01-01' where set_id=${s2}`);
 await assert.rejects(async()=>p9('MANAGER',{action:'statutory_file_p9_clear',set_id:s2,revision:await rev(s2),confirm:true}),/A Partner clears/);
 assert.equal((await p9('PARTNER',{action:'statutory_file_p9_clear',set_id:s2,revision:await rev(s2),confirm:true})).cleared,2);
 v=await p9('PARTNER',{action:'statutory_file_p9_get',set_id:s2});assert.equal(v.cards[0].detail,undefined);assert.equal(Number(v.cards[0].total_paye),204700);
 // people with no PIN are listed and need an explanation
 await quiet(()=>tx`update erp_private.period_imports set payload=jsonb_set(payload,'{employees,1,pin}','""') where starts_on='2026-06-01'`);
 x=await prep('ASSISTANT');assert.equal(x.no_pin.length,1);assert.equal(x.no_pin[0].known_pin,true);assert.equal(x.no_pin[0].paye,18600);assert.equal(x.totals.paye+x.totals.paye_without_pin,x.totals.payroll_paye);
 await assert.rejects(()=>submit('ASSISTANT',{change_reason:'The June payroll was amended'}),/people with no KRA PIN/);
 assert.ok((await submit('ASSISTANT',{change_reason:'The June payroll was amended',no_pin_note:'PIN asked for on 3 December'})).set_id);
 await assert.rejects(()=>p9('ASSISTANT',{action:'statutory_file_p9_prepare',year:1999}),/Choose the year/);
 assert.equal(await p9Action(tx,actors.ASSISTANT,{action:'something_else'}),undefined);
});
