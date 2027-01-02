import {fail,text,uuid,choice,date} from './validation.mjs';
import {money} from './workspace-rules.mjs';
import {parseCSV} from './source-reader.mjs';
import {NO_PIN,joinParts,partOf,partOfLine,partsOf,parseKraCsv,importOf,sectionFromName,SALES_SECTIONS,PURCHASE_SECTIONS,SECTION_LABELS,SECTION_OF_SALES,SECTION_OF_PURCHASES} from './kra-csv-rules.mjs';
import {stagingRates,preferredRates} from './testing-rates.mjs';
import {CLOSED,OPEN,EVIDENCE,canAmend,caseRows,withCases} from './vat-case-rules.mjs';
import {LIMIT_KEY,OUTCOMES,buildReturn,claimHistory,claimLedger,effectiveReturn,filedDetails,findingsCsv,looseKey,monthEnd,nextMonth,purchaseFindings,repeatedClaims,salesFindings,snapshotLines,sortFindings,totals} from './vat-recon-rules.mjs';
// Post-filing VAT reconciliation. It reads the KRA files kept by kra-csv-actions.ts, the returns on record and the client's registers, and lists what each
// difference needs. The only things it writes are the record of a filed return and a second person's decision on it, both through functions of
// 20270220100000_vat_reconciliation.sql. It never files, posts, claims or changes a register, and it holds no iTax password.
const ACTIONS=['vat_recon_firm','vat_recon_read','vat_recon_export','vat_return_record','vat_return_decide'];
const SHOWN=300,MAX_CHARS=3_000_000,ALL_SECTIONS=[...SALES_SECTIONS,...PURCHASE_SECTIONS];
const day=(v:any)=>v instanceof Date?v.toISOString().slice(0,10):v?String(v).slice(0,10):null;
const nairobi=(v:Date=new Date())=>new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Nairobi'}).format(v);
const monthOf=(v:any)=>{const m=String(v||'');if(!/^20\d{2}-(0[1-9]|1[0-2])$/.test(m))fail(400,'Choose the month.');return m;};
const lineOut=(l:any)=>({...l,net:Number(l.net),vat:Number(l.vat),invoice_date:day(l.invoice_date)});
const figure=(v:any,what:string)=>{const n=v===''||v==null?null:money(v);if(n===null)fail(400,`Enter ${what}.`);return n as number;};

export async function returnsOf(tx:any,clientId:string){
 const recorded=await tx`select r.return_id,to_char(r.period_month,'YYYY-MM') as month,r.amendment_no,r.filed_on::text,r.itax_reference,r.output_vat::float8,r.input_vat::float8,r.claim_percentage::float8,r.credit_brought_forward::float8,r.vat_withheld::float8,r.sections,r.note,r.status,r.prepared_by,erp_private.staff_name(r.prepared_by) prepared_by_name,r.prepared_at,erp_private.staff_name(r.decided_by) decided_by_name,r.decided_at,r.decision_note,r.withdrawn_reason
  from erp_private.vat_filed_returns r where r.client_id=${clientId} order by r.period_month,r.amendment_no,r.prepared_at`;
 const live=recorded.filter((r:any)=>['Recorded','Confirmed'].includes(r.status)),ids=live.map((r:any)=>r.return_id);
 const lines=ids.length?await tx`select return_id,section,invoice_no,original_invoice,invoice_date,party_pin,party_name,net,vat,vat_category,document_type from erp_private.vat_filed_lines where return_id=any(${tx.array(ids)}::uuid[]) order by return_id,section,line_no`:[];
 const byReturn=new Map<string,any[]>();for(const l of lines){const k=l.return_id;if(!byReturn.has(k))byReturn.set(k,[]);byReturn.get(k)!.push(lineOut(l));}
 const list:any[]=live.map((r:any)=>{const mine=byReturn.get(r.return_id)||[];return {...r,source:'Recorded',confirmed:r.status==='Confirmed',label:r.amendment_no?`Amendment ${r.amendment_no}`:'Original return',sales:mine.filter(l=>SALES_SECTIONS.includes(l.section)),purchases:mine.filter(l=>PURCHASE_SECTIONS.includes(l.section))};});
 const credits=new Map((await tx`select to_char(period_month,'YYYY-MM') as month,amendment_no,brought_forward::float8 credit_brought_forward,withheld::float8 vat_withheld from erp_private.vat_nexus_credits(${clientId}::uuid)`).map(({month,amendment_no,...c}:any)=>[month+':'+amendment_no,c]));
 for(const r of await tx`select to_char(period_month,'YYYY-MM') as month,amendment_no,filed_on::text,itax_reference,sales,purchases from erp_private.vat_nexus_returns(${clientId}::uuid,true)`){
  const sections:any={},add=(s:string,x:any)=>{if(!s)return;sections[s]??={net:0,vat:0,lump_net:0,lump_vat:0};sections[s].net+=Number(x.net||0);sections[s].vat+=Number(x.vat||0);};
  for(const x of r.sales)add((SECTION_OF_SALES as any)[x.category],x);for(const x of r.purchases)add((SECTION_OF_PURCHASES as any)[x.category],x);
  // Nexus keeps sales as category totals, so a return filed here has no sales invoice lines (sales:null). Its purchase lines are known.
  list.push({...r,...(credits.get(r.month+':'+r.amendment_no) as any),source:'Nexus',confirmed:true,status:'Filed in Nexus',label:r.amendment_no?`Amendment ${r.amendment_no}`:'Original return',claim_percentage:100,sections,sales:null,
   purchases:r.purchases.filter((x:any)=>x.invoice).map((x:any)=>({invoice_no:x.invoice,party_pin:x.pin,party_name:x.party,invoice_date:x.date,net:Number(x.net||0),vat:Number(x.vat||0),vat_category:x.category,document_type:Number(x.net)<0?'Credit note':'Invoice',claimed:x.claimed==null?undefined:Number(x.claimed)}))});
 }
 const months=new Map<string,any[]>();for(const r of list)months.set(r.month,[...(months.get(r.month)||[]),r]);
 const effective=new Map<string,any>();for(const [m,l] of [...months].sort((a,b)=>a[0].localeCompare(b[0])))effective.set(m,effectiveReturn(l));
 return {recorded,effective};
}
async function kraFiles(tx:any,clientId:string,from:string,to:string){
 const batches=await tx`select batch_id,section,to_char(period_month,'YYYY-MM') as month,version,file_name,line_count,totals,uploaded_at from erp_private.kra_csv_batches where client_id=${clientId} and period_month between ${from+'-01'}::date and ${to+'-01'}::date order by period_month,section,version`;
 const ids=batches.map((b:any)=>b.batch_id),lines=ids.length?await tx`select batch_id,line_no,invoice_no,original_invoice,invoice_date,party_pin,party_name,net,vat,vat_category,document_type,raw->>0 as purchase_type,raw->>6 as customs_entry from erp_private.kra_csv_lines where batch_id=any(${tx.array(ids)}::uuid[]) order by batch_id,line_no`:[];
 const by=new Map<string,any[]>();for(const l of lines){if(!by.has(l.batch_id))by.set(l.batch_id,[]);by.get(l.batch_id)!.push(lineOut(l));}
 return batches.map(({totals,...b}:any)=>{const parts=partsOf({...b,totals});return {...b,parts:parts.map((x:any)=>x.part),uploaded_on:nairobi(new Date(b.uploaded_at)),lines:(by.get(b.batch_id)||[]).map(({purchase_type,customs_entry,line_no,...l}:any)=>{const part=partOfLine(parts,Number(line_no));return {...l,part,no_pin:part===NO_PIN&&SALES_SECTIONS.includes(b.section),...importOf(b.section,[purchase_type,,,,,,customs_entry])};})};});
}
export async function reconcile(tx:any,client:any,year:number){
 const cid=client.client_id,today=nairobi(),first=`${year}-01`,last=[`${year}-12`,today.slice(0,7)].sort()[0];
 const {recorded,effective}=await returnsOf(tx,cid),files=first<=last?await kraFiles(tx,cid,first,last):[];
 const claims=claimLedger(effective),details=filedDetails(effective);
 const rates=stagingRates(await tx`select rate_id,rate_key,label,parameters,effective_from,effective_to,status,is_test,legal_review_status from erp_private.tax_rates where rate_key=${LIMIT_KEY} and status in('Approved','Testing') and deleted_at is null`,Deno.env.get('SUPABASE_URL')||'');
 const ruleFor=(d:string)=>preferredRates(rates,LIMIT_KEY,d,d)[0]?.parameters||null;
 const rows=(await tx`select r.normalized,v.decision,v.deductible_percentage::float8,v.source_revision=r.revision as current from erp_private.workbook_rows r join erp_private.workbook_batches b using(batch_id) left join erp_private.tax_row_reviews v on v.row_id=r.row_id
   where r.client_id=${cid} and r.dataset in('Purchases','Expenditure') and b.archived_at is null and not r.is_split_parent and r.normalized->>'date' between ${first+'-01'} and ${monthEnd(last)}`).map((r:any)=>({invoice_no:r.normalized.invoice,party_pin:r.normalized.party_pin,party_name:r.normalized.party,invoice_date:r.normalized.date,net:Number(r.normalized.amount||0),vat:Number(r.normalized.vat||0),vat_category:r.normalized.vat_category,purchase_type:r.normalized.purchase_type,customs_entry:r.normalized.customs_entry,document_type:Number(r.normalized.amount)<0?'Credit note':'Invoice',decision:r.current?r.decision:null,deductible_percentage:r.deductible_percentage}));
 const books=new Map<string,any[]>();for(const r of rows){const k=looseKey(r);books.set(k,[...(books.get(k)||[]),r]);}
 const imports=await tx`select starts_on::text,payload from erp_private.period_imports where client_id=${cid} and kind='Sales' and source_type='ETIMS' and status='Confirmed' and starts_on<=${monthEnd(last)}::date and ends_on>=${first+'-01'}::date`;
 const register=new Map<string,any>();for(const i of imports)for(const g of i.payload?.groups||[]){const m=g.month||i.starts_on.slice(0,7),x=register.get(m)||{};x[g.vat_category]={net:(x[g.vat_category]?.net||0)+Number(g.net||0),vat:(x[g.vat_category]?.vat||0)+Number(g.vat||0)};register.set(m,x);}
 const histories=new Map<string,any>(),historyFor=(m:string)=>{if(!histories.has(m))histories.set(m,claimHistory(effective,m,today));return histories.get(m);};
 const months:any[]=[],all:any[]=[],known=new Set<string>(),settled:any[]=[];
 for(let m=first;m<=last;m=nextMonth(m)){
  const mine=files.filter((f:any)=>f.month===m),seen=[...new Set(mine.map((f:any)=>f.section))] as string[],filed=effective.get(m)||null;
  const linesOf=(list:string[])=>list.flatMap(s=>snapshotLines(mine.filter((f:any)=>f.section===s)));
  const purchaseLines=linesOf(PURCHASE_SECTIONS);for(const l of purchaseLines)known.add(l.key);
  const s=salesFindings({month:m,lines:linesOf(SALES_SECTIONS),filed,books:register.get(m)||null,sectionsSeen:seen});
  const p=purchaseFindings({month:m,lines:purchaseLines,claims,books,historyFor,ruleFor,today,clientPin:client.kra_pin||'',sectionsSeen:seen,recorded:rows.filter((r:any)=>String(r.invoice_date).slice(0,7)===m)});
  all.push(...s.findings,...p.findings);
  for(const [side,x] of [['Sales',s],['Purchases',p]] as any)for(const k of x.matched.keys)settled.push({key:`${side}:${m}:${k.key}`,month:k.month?k.month+'-01':null});
  const sections=ALL_SECTIONS.map(x=>{const v=mine.filter((f:any)=>f.section===x),latest=v.at(-1);return {section:x,label:SECTION_LABELS[x as keyof typeof SECTION_LABELS],versions:v.length,lines:latest?.line_count??null,uploaded_on:latest?.uploaded_on||null,after_filing:!!(latest&&filed&&latest.uploaded_on>filed.filed_on)};});
  const after=sections.filter(x=>x.after_filing).length;
  months.push({month:m,ended:monthEnd(m)<today,filed:filed?{source:filed.source,status:filed.status,confirmed:filed.confirmed,label:filed.label,filed_on:filed.filed_on,itax_reference:filed.itax_reference,sales_lines:filed.sales?filed.sales.length:null}:null,sections,last_file:mine.map((f:any)=>f.uploaded_on).sort().at(-1)||null,
   coverage:!filed?'No filed return on record':!filed.confirmed?'Return waits for confirmation':!after?'No KRA file after filing':after<ALL_SECTIONS.length?`${after} of ${ALL_SECTIONS.length} sections checked after filing`:'All sections checked after filing',covered:!!filed?.confirmed&&after===ALL_SECTIONS.length,
   matched_sales:s.matched,matched_purchases:p.matched,no_input_vat:p.none.lines});
 }
 all.push(...repeatedClaims(claims,known,details).filter((f:any)=>f.month>=first&&f.month<=last));
 return {today,months,findings:sortFindings(all),recorded,effective,settled,rule:rates.length>0};
}
// The cases behind the differences, and whether the kept cases are behind what the records now show.
export async function caseState(tx:any,clientId:string,x:any){
 const cases=await tx`select case_id,case_key,status,facts,state,treatment,amendment_id,erp_private.staff_name(owner_staff_id) owner_name from erp_private.vat_recon_cases where client_id=${clientId}`;
 const reservations=await tx`select case_id,invoice_key,amount,to_char(target_month,'YYYY-MM') target_month from erp_private.vat_claim_reservations where client_id=${clientId} and status='Active'`;
 // A return that is recorded but not confirmed yet does not undo an approved claim for its month.
 const held=new Set<string>(reservations.filter((r:any)=>{const f=x.effective.get(r.target_month);return f&&!f.confirmed;}).map((r:any)=>r.invoice_key));
 const rows=caseRows(x.findings,{held}),by=new Map<string,any>(cases.map((c:any)=>[c.case_key,c]));
 const behind=rows.some((r:any)=>{const c=by.get(r.key);return !c||c.status==='Verified closed'||(CLOSED.includes(c.status)?c.facts!==r.facts:c.status!=='Submitted'&&!r.hold&&c.state!==r.state&&(OPEN.includes(c.status)||!c.amendment_id||c.facts!==r.facts));})
  ||x.settled.some((s:any)=>{const c=by.get(s.key);return c&&!CLOSED.includes(c.status)&&!c.amendment_id;});
 return {cases,reservations,rows,behind,...withCases(x.findings,cases,reservations)};
}
export const settledFor=(x:any,cases:any[])=>{const live=new Set(cases.filter((c:any)=>!CLOSED.includes(c.status)).map((c:any)=>c.case_key));return x.settled.filter((s:any)=>live.has(s.key));};
export async function clientOf(tx:any,v:any){
 const c=(await tx`select client_id,company_name,kra_pin from erp_private.clients where client_id=${uuid(v)} and deleted_at is null and erp_private.client_allowed(client_id)`)[0];
 if(!c)fail(403,'This client is unavailable to your account.');return c;
}
export async function vatReconAction(tx:any,a:any,p:any):Promise<any>{
 if(!ACTIONS.includes(p.action))return undefined;
 if(['INTERN','ADMIN'].includes(a.category_code))fail(403,'VAT reconciliation is handled by staff with client access.');
 if(p.action==='vat_return_decide'){
  const [r]=await tx`select erp_private.vat_return_decide(${uuid(p.return_id)}::uuid,${choice(p.decision,['Confirmed','Rejected','Withdrawn'])},${text(p.note||'',1000,false)}) s`;
  return {ok:true,status:r.s};
 }
 if(p.action==='vat_recon_firm'){
  // The firm view counts what is on record. It never says a client is clear: that needs the client's own reconciliation.
  const page=Math.max(0,Math.min(10000,Number.isInteger(p.page)?p.page:0)),size=25,q=text(p.query||'',120,false),today=nairobi(),to=nextMonth(today.slice(0,7),-1),from=nextMonth(to,-11);
  const list=await tx`select c.client_id,c.company_name,c.kra_pin,erp_private.staff_name(c.owner_staff_id) owner_name,count(*) over()::int total from erp_private.clients c where c.deleted_at is null and erp_private.client_allowed(c.client_id)
    and (exists(select 1 from erp_private.client_tax_profiles t where t.client_id=c.client_id and t.deleted_at is null and 'VAT'=any(t.obligations)) or exists(select 1 from erp_private.vat_filed_returns r where r.client_id=c.client_id)) and (${q}='' or c.company_name ilike '%'||${q}||'%' or c.kra_pin ilike '%'||${q}||'%') order by c.company_name,c.client_id limit ${size} offset ${page*size}`;
  const ids=list.map((c:any)=>c.client_id),stats=ids.length?await tx`with f as(
     select r.client_id,r.period_month,max(r.filed_on) filed_on,bool_or(r.status='Confirmed') confirmed from erp_private.vat_filed_returns r where r.client_id=any(${tx.array(ids)}::uuid[]) and r.status in('Recorded','Confirmed') group by 1,2
     union all select x.id,n.period_month,max(n.filed_on),true from unnest(${tx.array(ids)}::uuid[]) x(id) cross join lateral erp_private.vat_nexus_returns(x.id,false) n group by 1,2),
    m as(select client_id,period_month,max(filed_on) filed_on,bool_or(confirmed) confirmed from f where period_month between ${from+'-01'}::date and ${to+'-01'}::date group by 1,2)
    select x.id client_id,(select count(*)::int from m where m.client_id=x.id) returns,(select count(*)::int from m where m.client_id=x.id and m.confirmed) confirmed,
     (select count(*)::int from m where m.client_id=x.id and m.confirmed and exists(select 1 from erp_private.kra_csv_batches b where b.client_id=x.id and b.period_month=m.period_month and (b.uploaded_at at time zone 'Africa/Nairobi')::date>m.filed_on)) checked,
     (select max((b.uploaded_at at time zone 'Africa/Nairobi')::date)::text from erp_private.kra_csv_batches b where b.client_id=x.id) last_file,
     k.open_cases,k.urgent,k.with_reviewer,k.next_deadline,k.unclaimed::float8,k.missing_sales::float8 from unnest(${tx.array(ids)}::uuid[]) x(id) cross join lateral(select count(*)::int open_cases,count(*) filter(where severity='High')::int urgent,count(*) filter(where status in('Ready for approval','Waiting for tax agent'))::int with_reviewer,min(checkpoint_on) filter(where amount>0)::text next_deadline,
      coalesce(sum(amount) filter(where side='Purchases' and checkpoint_on is not null),0) unclaimed,coalesce(sum((finding->>'output_vat')::numeric) filter(where side='Sales' and finding->>'total' is null),0) missing_sales from erp_private.vat_recon_cases c where c.client_id=x.id and c.status not in('Verified closed','No action','Expired')) k`:[];
  const by=new Map(stats.map((s:any)=>[s.client_id,s]));
  return {ok:true,from,to,months:12,page,page_size:size,total:list[0]?.total||0,rows:list.map(({total:_,...c}:any)=>({...c,...(by.get(c.client_id) as any)}))};
 }
 const client=await clientOf(tx,p.client_id);
 if(p.action==='vat_return_record'){
  const month=monthOf(p.month),project=(await tx`select project_id from erp_private.projects where project_id=${uuid(p.project_id)} and client_id=${client.client_id} and deleted_at is null and status<>'Archived'`)[0];
  if(!project)fail(403,'Choose an open engagement of this client.');
  const amendment=Number(p.amendment_no||0);if(!Number.isInteger(amendment)||amendment<0||amendment>50)fail(400,'Enter the amendment number: 0 for the original return, 1 for the first amendment.');
  const share=p.claim_percentage===''||p.claim_percentage==null?100:Number(p.claim_percentage);if(!(share>=0&&share<=100))fail(400,'The claimed share of input VAT is between 0 and 100.');
  const given=Array.isArray(p.files)?p.files:[],parsed:any={},files:any[]=[];if(given.length>24)fail(400,'A return has at most eight sections.');const bySection=new Map<string,any[]>();
  for(const f of given){
   const name=String(f?.file_name||'').trim().slice(0,200),content=String(f?.csv_text??''),section=f?.section?choice(f.section,ALL_SECTIONS):sectionFromName(name);
   if(!section)fail(400,`${name||'A file'}: the section could not be read from the file name. Keep the name KRA gave it, for example SEC_B.`);
   if(content.length>MAX_CHARS)fail(400,`${name} is larger than 3 MB.`);
   let rows:string[][]=[];try{rows=parseCSV(new TextEncoder().encode(content));}catch(e){fail(400,`${name}: ${(e as Error).message||'the file could not be read.'}`);}
   if(SALES_SECTIONS.includes(section)&&partOf(name)===NO_PIN){const t=parseKraCsv({rows,section,month}).totals;fail(400,`${name} holds the sales without a customer PIN. The return shows them as one lump sum, so they would count twice. Leave this file out and type their total as the lump sum of section ${section}. KRA lists net ${t.net.toFixed(2)} and VAT ${t.vat.toFixed(2)}.`);}
   const mine=bySection.get(section)||[];if(mine.some((m:any)=>partOf(m.file_name)===partOf(name)))fail(400,`Section ${section} was added twice.`);
   bySection.set(section,[...mine,{file_name:name,csv_text:content,rows}]);}
  for(const [section,list] of bySection){const x=joinParts({files:list,section,month}) as any;if(x.parsed.blocking.length)fail(400,`${list.length===1?list[0].file_name+': ':''}${x.parsed.blocking.slice(0,3).join(' ')}`);
   parsed[section]=x.parsed;files.push({section,file_name:x.file_name,content_text:x.text});}
  const lumps:any={};for(const s of SALES_SECTIONS){const l=p.lumps?.[s];if(!l)continue;const net=l.net===''||l.net==null?0:figure(l.net,`the lump sum of section ${s}`),vat=l.vat===''||l.vat==null?0:figure(l.vat,`the lump sum VAT of section ${s}`);if(net||vat)lumps[s]={net,vat};}
  const output_vat=figure(p.output_vat,'the output VAT shown on the return'),input_vat=figure(p.input_vat,'the input VAT claimed on the return'),built=buildReturn({parsed,lumps,output_vat,input_vat,claim_percentage:share});
  if(built.issues.length)fail(400,built.issues.join(' '));
  const credit=(v:any,what:string)=>{if(v===''||v==null)return null;const n=figure(v,`the ${what}`);if(n<0)fail(400,`The ${what} cannot be negative.`);return n;};
  const lines=files.flatMap(f=>parsed[f.section].lines.map(({raw:_r,description:_d,vat_derived:_v,...l}:any)=>({...l,section:f.section})));
  const head={period_month:month+'-01',amendment_no:amendment,filed_on:date(p.filed_on)||fail(400,'Enter the filing date.'),itax_reference:text(p.itax_reference,100),output_vat,input_vat,claim_percentage:share,credit_brought_forward:credit(p.credit_brought_forward,'credit brought forward'),vat_withheld:credit(p.vat_withheld,'VAT withheld'),sections:built.sections,note:text(p.note||'',1000,false)};
  const [r]=await tx`select erp_private.vat_return_record(${project.project_id}::uuid,${tx.json(head)}::jsonb,${tx.json(files)}::jsonb,${tx.json(lines)}::jsonb) id`;
  return {ok:true,return_id:r.id,lines:lines.length};
 }
 const year=Number(p.year||nairobi().slice(0,4));if(!Number.isInteger(year)||year<2020||year>2100)fail(400,'Choose the year.');
 const month=p.month?monthOf(p.month):null,outcome=p.outcome?choice(p.outcome,[...OUTCOMES,'Closed cases']):null,x=await reconcile(tx,client,year),state=await caseState(tx,client.client_id,x),shown=outcome==='Closed cases'?state.closed:state.open;
 for(const m of x.months){const f=state.open.filter((y:any)=>y.month===m.month);m.findings=f.length;m.totals={...totals(f),reserved:f.reduce((n:number,y:any)=>n+(y.reserved||0),0)};}
 const chosen=shown.filter((f:any)=>(!month||f.month===month)&&(!outcome||outcome==='Closed cases'||f.outcome===outcome));
 if(p.action==='vat_recon_export'){
  await tx`select erp_private.vat_recon_exported(${client.client_id}::uuid,${tx.json({year,month,outcome,lines:chosen.length})}::jsonb)`;
  return {ok:true,lines:chosen.length,file_name:`${String(client.company_name).replace(/[^A-Za-z0-9]+/g,'_').slice(0,50)}_VAT_reconciliation_${month||year}.csv`,csv:findingsCsv(client,chosen)};
 }
 const projects=await tx`select project_id,project_name,service_code from erp_private.projects where client_id=${client.client_id} and deleted_at is null and status<>'Archived' and erp_private.project_allowed(project_id) order by (service_code='TAX-COMP') desc,project_name`;
 const [scope]=await tx`select erp_private.vat_recon_partial(${client.client_id}::uuid) partial`;
 const [agent]=await tx`select erp_private.tax_rules_approver_for('VAT') ok`;
 const amendments=await tx`select amendment_id,to_char(period_month,'YYYY-MM') as month,status,reason,comparison,extra_vat::float8,prepared_by=${a.staff_id} mine,erp_private.staff_name(prepared_by) prepared_by_name,prepared_at,erp_private.staff_name(checked_by) checked_by_name,erp_private.staff_name(agent_by) agent_by_name,client_authorization,submitted_on::text,submission_reference,outcome_on::text,outcome_note,assessment_reference,payment_status,payment_reference,closed_reason from erp_private.vat_amendments where client_id=${client.client_id} and period_month between ${year+'-01-01'}::date and ${year+'-12-31'}::date and (${month}::text is null or to_char(period_month,'YYYY-MM')=${month}::text) order by period_month,prepared_at desc`;
 // Open cases that can go on an amended return of the open month, from any year's invoices.
 const amendable=month&&x.effective.get(month)?.confirmed?(await tx`select case_id,finding from erp_private.vat_recon_cases where client_id=${client.client_id} and period_month=${month+'-01'}::date and amendment_id is null and status=any(${tx.array(OPEN)}::text[]) order by severity='High' desc,case_key limit 500`).filter((c:any)=>canAmend(c.finding)).map((c:any)=>({case_id:c.case_id,...c.finding,facts:undefined})):[];
 const evidence=await tx`select e.evidence_id,e.return_id,e.kind,e.reference,d.file_name from erp_private.vat_recon_evidence e left join erp_private.documents d on d.document_id=e.document_id where e.client_id=${client.client_id} and e.return_id is not null order by e.added_at`;
 const documents=month?await tx`select document_id,file_name,category from erp_private.kra_client_documents(${client.client_id}::uuid)`:[];
 return {ok:true,client,year,partial:scope.partial,today:x.today,months:x.months,totals:{...totals(state.open),reserved:state.reservations.reduce((n:number,r:any)=>n+Number(r.amount),0)},closed_count:state.closed.length,behind:state.behind,amendments,amendable,documents,evidence_kinds:EVIDENCE,tax_agent:agent.ok,findings:chosen.slice(0,SHOWN),finding_count:chosen.length,month,outcome,projects,rule_approved:x.rule,limit_key:LIMIT_KEY,
  returns:x.recorded.filter((r:any)=>r.month.startsWith(String(year))&&(!month||r.month===month)).map(({prepared_by,...r}:any)=>({...r,mine:prepared_by===a.staff_id,evidence:evidence.filter((e:any)=>e.return_id===r.return_id)})),reviewer:['PARTNER','MANAGER','SUPERVISOR'].includes(a.category_code),leader:['PARTNER','MANAGER'].includes(a.category_code)};
}
