// Bulk client onboarding (27 Dec 2026). Pure rules, no database: which client a workbook row belongs to, and what each of its values would do.
// The PIN decides. A name alone never does: it only suggests clients for a person to choose from. An empty field is filled when the row names its evidence;
// a value that differs from the one on file is a difference for a person to decide. Nothing is overwritten.
import {FIELDS,cleanValue,fieldFor} from './client-master-rules.mjs';
import {normaliseDate,normaliseYearEnd,suggestSector,BRANCHES} from './client-import-check.mjs';
export const MAX_ROWS=200;
// The firm prefers not to hold ID and passport numbers, so an upload never loads them, even when the workbook has the column.
export const NEVER_LOADED=['national_id','deceased_id'];
// Kept on the client record itself. Everything else is a recorded fact.
export const RECORD_FIELDS={kra_pin:'KRA PIN',primary_sector:'Sector',branch_location:'Branch'};
export const FACT_FIELDS=FIELDS.map(f=>f.key).filter(k=>!['company_name','kra_pin',...NEVER_LOADED].includes(k));
export const UPLOAD_FIELDS=['primary_sector','branch_location',...FACT_FIELDS];
export const labelOf=k=>RECORD_FIELDS[k]||fieldFor(k)?.label||k;
export const DECISIONS=['Keep current','Use the file','Corrected by hand'];
const PIN=/^[A-Z][0-9]{9}[A-Z]$/;
export const headKey=h=>String(h??'').replace(/\([^)]*\)/g,'').replace(/\*/g,'').trim().toLowerCase().replace(/&/g,'and').replace(/[^a-z0-9]+/g,'_').replace(/^_|_$/g,'');
const ALIASES={client_name:'company_name',client:'company_name',name:'company_name',registered_name:'company_name',pin:'kra_pin',client_kra_pin:'kra_pin',sector:'primary_sector',branch:'branch_location',source:'evidence',evidence_reference:'evidence'};
export const columnFor=h=>{const k=headKey(h);if(ALIASES[k])return ALIASES[k];if(['company_name','kra_pin','evidence'].includes(k)||UPLOAD_FIELDS.includes(k))return k;
 if(k.endsWith('_evidence')&&UPLOAD_FIELDS.includes(k.slice(0,-9)))return k;const f=FIELDS.find(x=>headKey(x.label)===k);return f?f.key==='company_name'||f.key==='kra_pin'||UPLOAD_FIELDS.includes(f.key)?f.key:null:null;};

const NOISE=new Set(['ltd','limited','co','company','and','the','plc','llp','enterprise','enterprises','agencies','agency','services','service','kenya','k','uat','fictional','ent','group','investments','investment','traders','trading']);
const words=n=>String(n??'').toLowerCase().replace(/&/g,' and ').replace(/['’`.]/g,'').replace(/[^a-z0-9]+/g,' ').trim().split(' ').filter(Boolean);
export const nameKey=n=>words(n).filter(w=>!['ltd','limited','and','the','co','company','plc','llp'].includes(w)).join(' ');
const telling=n=>{const t=words(n).filter(x=>!NOISE.has(x));return new Set(t.length?t:nameKey(n).split(' '));};
// 1 when the names are the same apart from "Ltd" and punctuation; otherwise the share of telling words the shorter name has in common with the longer one.
export function nameLikeness(a,b){const ka=nameKey(a),kb=nameKey(b);if(!ka||!kb)return 0;if(ka===kb||ka.replaceAll(' ','')===kb.replaceAll(' ',''))return 1;const x=telling(a),y=telling(b);let n=0;for(const w of x)if(y.has(w))n++;return n/Math.max(x.size,y.size)*0.95;}

// clients: [{client_id,company_name,kra_pin}] that the caller may open. Returns {status,client_id,candidates,reason}.
export function matchRow({name,pin},clients){
 const p=String(pin??'').replace(/\s+/g,'').toUpperCase(),n=String(name??'').trim();
 const like=()=>clients.map(c=>({c,s:nameLikeness(n,c.company_name)})).filter(x=>x.s>=0.5).sort((x,y)=>y.s-x.s||x.c.company_name.localeCompare(y.c.company_name)).slice(0,5).map(x=>x.c);
 const held=(reason,cs)=>({status:'Held',client_id:null,candidates:cs.map(c=>c.client_id),reason});
 if(PIN.test(p)){
  const c=clients.find(x=>String(x.kra_pin||'').toUpperCase()===p);
  if(c){
   if(!n||nameLikeness(n,c.company_name)>0)return {status:'Matched',client_id:c.client_id,candidates:[],reason:n&&nameKey(n)!==nameKey(c.company_name)?`The file calls this client “${n}”. The PIN decides and the name was not changed.`:null};
   return held(`PIN ${p} belongs to ${c.company_name}, but the file says “${n}”. One of them is wrong.`,[c,...like().filter(x=>x!==c)].slice(0,5));
  }
  const cs=like();
  if(!cs.length)return {status:'No client',client_id:null,candidates:[],reason:`No client you can open has PIN ${p} or a similar name. Add the client first.`};
  return held(cs[0].kra_pin?`No client has PIN ${p}. ${cs[0].company_name} has a similar name but a different PIN.`:`No client has PIN ${p}. ${cs[0].company_name} has a similar name and no PIN on its record.`,cs);
 }
 const cs=like(),why=p?`“${String(pin).trim().slice(0,40)}” is not a KRA PIN.`:'The row has no KRA PIN.';
 if(!n)return {status:'No client',client_id:null,candidates:[],reason:p?why+' The row has no client name either.':'The row has no KRA PIN and no client name.'};
 return cs.length?held(why+' It matches on name only.',cs):{status:'No client',client_id:null,candidates:[],reason:why+' No client you can open has a similar name.'};
}

const same=(k,a,b)=>{const t=v=>String(v??'').replace(/\s+/g,' ').trim().toLowerCase();if(/phone|mobile/.test(k)){const d=v=>t(v).replace(/\D/g,'').slice(-9);return d(a)===d(b);}return t(a)===t(b);};
// What each value of one row would do for the client it belongs to. client: the record; facts: live facts {field_key:{value,status}}.
// Returns {fill:[],conflicts:[],left:[],same:n}. A held row that a person has matched may also bring the client's missing PIN.
export function planRow({values,pin,client,facts,sectors}){
 const fill=[],conflicts=[],left=[];let equal=0;
 const county=(()=>{const c=values.county?cleanValue('county',values.county):null;return c?.ok&&!facts.county?c.value:facts.county?.value;})();
 const judge=(k,raw)=>{
  const text=String(raw??'').replace(/\s+/g,' ').trim();if(!text)return;
  const evidence=String(values[k+'_evidence']||values.evidence||'').replace(/\s+/g,' ').trim().slice(0,250);
  let v=text,error=null;
  if(k==='primary_sector'){v=suggestSector(text,sectors);if(!v)error=`“${text}” is not one of the approved sectors.`;}
  else if(k==='branch_location'){v=BRANCHES.find(b=>b.toLowerCase()===text.toLowerCase());if(!v)error=`Use one of: ${BRANCHES.join(', ')}.`;}
  else{const pre=k==='year_end'?normaliseYearEnd(text)||text:/_date$|^date_/.test(k)?normaliseDate(text)||text:text;const c=cleanValue(k,pre,{county});if(c.ok)v=c.value;else error=c.error;}
  if(error){left.push({field_key:k,file_value:text.slice(0,500),evidence:evidence||null,outcome:'Not valid',detail:error.slice(0,600)});return;}
  const onRecord=k in RECORD_FIELDS?client[k]:k==='year_end'&&client.year_end_month?String(client.year_end_month).padStart(2,'0')+'-'+String(client.year_end_day||new Date(Date.UTC(2001,client.year_end_month,0)).getUTCDate()).padStart(2,'0'):null;
  const fact=facts[k],now=fact?.value||onRecord||null;
  if(now&&same(k,now,v)&&(fact||k in RECORD_FIELDS)){equal++;return;}
  if(now&&!same(k,now,v)){conflicts.push({field_key:k,file_value:v,evidence:evidence||null,outcome:'Conflict',current_value:String(now),current_source:fact?(fact.status==='Verified'?'Verified fact':'Recorded fact'):'Client record'});return;}
  if(evidence.length<5){left.push({field_key:k,file_value:v,evidence:null,outcome:'No evidence',detail:'The field is empty, but the row does not say what supports this value.'});return;}
  fill.push({field_key:k,file_value:v,evidence,outcome:'Filled'});
 };
 if(pin&&PIN.test(pin))judge('kra_pin',pin);
 for(const k of UPLOAD_FIELDS)judge(k,values[k]);
 return {fill,conflicts,left,same:equal};
}
// The file's value can replace a recorded fact, the sector or the branch. A PIN or a year end on the client record is corrected on the client's own screen.
export const canUseFile=i=>i.current_source!=='Client record'||['primary_sector','branch_location'].includes(i.field_key);

// What a client needs before a draft project may be made, all of it at once. d: {client, classified, pending, family, chart, firm, projects, service_name}.
export function projectNeeds(d){
 const out=[],c=d.client;
 if(!c.legal_structure)out.push('legal structure not set');
 if(d.pending)out.push('legal form waiting for a Partner to classify it');
 if(!c.legal_entity_type)out.push('legal entity type not confirmed');
 if(String(c.entity_evidence||'').trim().length<10)out.push('no evidence recorded for the legal entity');
 if(!c.year_end_month||!c.year_end_day)out.push('financial year end not set');
 if(!d.chart)out.push(d.chart_waiting?'chart of accounts waiting for approval':'no chart of accounts prepared');
 return out;
}
// Why another project would be a duplicate, or null. projects: every project of this client for the service, whoever can see it.
export function duplicateProject(projects,serviceName){
 const p=(projects||[]).find(x=>x.status!=='Archived');if(!p)return null;
 return `Already has ${/^[aeiou]/i.test(p.status)?'an':'a'} ${String(p.status).toLowerCase()} ${serviceName} project${p.project_name?` (“${p.project_name}”)`:''} at ${p.firm_name}. No second project is made.`;
}
