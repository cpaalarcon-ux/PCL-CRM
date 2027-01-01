// Communications, Leads and third parties (30 Dec 2026): calls, meetings and messages with leads, banks, regulators and others.
// Client entries stay in Client correspondence. An official letter is named by its own reference and never gets a second one.
import {createListKit} from './staff-list-controls.mjs?v=1';
const CHANNELS=['Call','Email','WhatsApp','Meeting','Visit','Letter','Internal note'],NO_DIRECTION=['Meeting','Visit','Internal note'];
const eat=v=>{const p=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Nairobi',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(v?new Date(v):new Date()).map(x=>[x.type,x.value]));return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;};
export const localTime=eat;

export function createPartyLogUI({ctx,button,area,table}){
 const {$,esc,request,modal,form,field,select,shortDate,badge,empty,firmName}=ctx,d=()=>ctx.data();
 const state={page:0,query:'',look:{view:'all',sort:'newest',size:25,channel:'',party_kind:''},firm:undefined,result:null,error:'',pending:null,snapshot:null};let rows=[],back=null,shown=null;
 const time=v=>new Intl.DateTimeFormat('en-GB',{dateStyle:'medium',timeStyle:'short',timeZone:'Africa/Nairobi'}).format(new Date(v)),here=()=>$('[data-party-log]');
 const how=x=>esc(x.channel)+(x.direction?' ('+esc(x.direction.toLowerCase())+')':'');
 const reset=()=>{state.result=null;state.error='';};
 const ask=()=>({action:'party_log_list',query:state.query,firm_id:state.firm,...Object.fromEntries(Object.entries(state.look).filter(([,v])=>v!==''))});
 const turn=n=>{state.page=n;refresh();};
 const kit=createListKit({list:'log',esc,person:()=>d().me.staff_id,modal,form,notice:ctx.notice,canExport:()=>['PARTNER','MANAGER'].includes(d().me.category_code),get:()=>state.look,set:change=>{state.look={...state.look,...change};turn(0);},move:to=>turn(Math.floor(to/state.look.size)),exportFile:()=>request({...ask(),export:true})});
 const list=(items,party=true)=>table(['Date / reference',...(party?['With']:[]),'Subject','Follow-up','Status',''],items.map(x=>[`${esc(time(x.happened_at))}<small>${esc(x.reference)} · ${how(x)}</small>`,...(party?[`${esc(x.party)}<small>${esc([x.party_kind,x.contact_name,firmName(x.firm_id)].filter(Boolean).join(' · '))}</small>`]:[]),
  `${esc(x.subject)}${x.letter_reference?`<small>Letter ${esc(x.letter_reference)}</small>`:''}`,x.followup_date?esc(shortDate(x.followup_date)):'',badge(x.status),button('plg-open','Open',x.entry_id)]),'Status');
 function view(){
  const firm=ctx.firm()||null;if(state.firm!==firm||state.snapshot!==d()){Object.assign(state,{firm,snapshot:d(),page:0});reset();}
  const r=state.result;
  return `<div data-party-log><p class="muted">Calls, meetings, emails and messages with leads, banks, regulators and others. Recording an entry sends nothing. Entries about a client go under Client correspondence.</p>
   <form class="filters" data-party-log-search><label>Search the log<input type="search" name="query" value="${esc(state.query)}" maxlength="150"></label>${select('channel','Channel',CHANNELS,state.look.channel,'All channels')}${select('party_kind','With',[['Lead','Leads'],['Third party','Third parties']],state.look.party_kind,'Everyone')}<button type="submit">Search</button></form>${kit.views(r?.views)}${kit.tools()}
   ${state.error?`<p role="alert">${esc(state.error)}</p>${button('plg-retry','Retry')}`:!r?'<p role="status">Loading the log…</p>':(r.rows.length?list(r.rows)+kit.pages({offset:r.page*r.page_size,total:r.total,shown:r.rows.length}):empty(state.query||state.look.view!=='all'||state.look.channel||state.look.party_kind?'Nothing in the log matches.':'Nothing recorded yet. Select Record a call or message.'))}</div>`;
 }
 async function paint(){
  if(!here()||state.result||state.error||state.pending)return;
  const key=()=>[state.page,state.query,state.firm,...Object.values(state.look)].join('|'),mine=key(),read=state.pending=request({...ask(),page:state.page});
  try{const r=await read;if(mine===key()){state.result=r;rows=r.rows;}}catch(e){state.error=e.message;}finally{state.pending=null;if(here())ctx.render();}
 }
 const refresh=()=>{reset();if(here())ctx.render();};
 // One lead: its letters and its log, from the Leads page or Contacts.
 async function lead(id){
  const r=await request({action:'party_log_list',lead_id:id});if(!r.lead)throw Error('This lead is not available to your account.');rows=r.rows;shown=r.lead;back=()=>lead(id);
  const live=!['Converted','Lost'].includes(shown.stage);
  modal('Letters and calls · '+shown.company_name,`${live?`<div class="actions">${button('plg-new','Record a call or message',id,'class="primary"')}${d().me.category_code==='ASSISTANT'?'':button('plg-letter','Write letter',id)}</div>`:`<p class="info">${shown.stage==='Converted'?'This lead became a client. Record new letters and calls under the client.':'This lead is closed.'}</p>`}
   <h3>Official letters</h3>${r.letters.length?table(['Reference','Subject','Date','Status',''],r.letters.map(l=>[esc(l.reference)+(l.version>1?' v'+esc(l.version):''),esc(l.subject),esc(shortDate(l.letter_date)),badge(l.status),button('olt-open','Open',l.letter_id)])):empty('No letters to this lead yet.')}
   <h3>Calls, meetings and messages</h3>${r.rows.length?list(r.rows,false):empty('Nothing recorded yet.')}${r.has_more?`<p class="muted">The latest ${r.rows.length} of ${r.total} are shown. The full log is under Communications.</p>`:''}`);
 }
 const found=id=>rows.find(x=>x.entry_id===id);
 async function open(id){
  let x=found(id);if(!x){const r=await request({action:'party_log_list',entry_id:id});x=r.rows[0];if(!x)throw Error('This entry is not available to your account.');rows=r.rows;}
  const line=(k,v)=>v?`<p><b>${esc(k)}:</b> ${v}</p>`:'';
  modal(x.reference,`<div class="actions">${x.owner_id===d().me.staff_id||['PARTNER','MANAGER'].includes(d().me.category_code)?button('plg-edit','Edit',id,'class="primary"'):''}${x.letter_id?button('olt-open','Open letter',x.letter_id):''}</div><h2>${esc(x.subject)}</h2>
   ${line('With',esc([x.party,x.contact_name].filter(Boolean).join(', '))+` <small>${esc(x.party_kind)}</small>`)}${line('Firm',esc(firmName(x.firm_id)))}${line('When',esc(time(x.happened_at)))}${line('How',how(x))}${line('Letter',esc(x.letter_reference||''))}<div class="preserve-lines">${esc(x.summary)}</div>
   ${line('Status',badge(x.status))}${line('Follow-up',x.followup_date?esc(shortDate(x.followup_date)):'')}${line('Outcome',esc(x.resolution||''))}${line('Recorded by',esc(x.owner||''))}`);
 }
 async function edit(x={},leadId=''){
  const fixed=!!x.entry_id,rid=crypto.randomUUID(),again=back;let got={leads:[],contacts:[]},firm=x.firm_id||ctx.firm()||(d().firms.length===1?d().firms[0].firm_id:'');
  const about=!fixed&&leadId===shown?.lead_id?shown:null;if(about){firm=about.firm_id;got=await request({action:'party_log_options',firm_id:firm});}
  modal(fixed?'Edit '+x.reference:'Record a call or message',form((fixed?`<p class="info full">${esc(x.party)}. The reference, firm and party do not change.</p>`:select('firm_id','Handling firm *',d().firms.map(f=>[f.firm_id,f.firm_code+' · '+f.legal_name]),firm)+select('party_kind','With *',[['Lead','A lead'],['Third party','A saved third-party contact']],'Lead')+`<div class="full" data-part="Lead">${select('lead_id','Lead *',[],'')}</div><div class="full" data-part="Third party">${select('directory_id','Third-party contact *',[],'')}<p class="muted">Not in the list? Save the contact first under Letters, Third-party contacts.</p></div>`)+
   select('channel','How *',CHANNELS,x.channel||'Call')+`<div data-part="direction">${select('direction','Direction *',['Incoming','Outgoing'],x.direction||'')}</div>`+field('happened_at','When (East Africa Time) *',eat(x.happened_at),'datetime-local','required')+field('contact_name','Person spoken to',x.contact_name||'','text','maxlength="160"')+field('subject','Subject *',x.subject||'','text','required maxlength="200"')+area('summary','What was said or agreed *',x.summary||'',true)+
   field('letter_reference','About an official letter (its reference)',x.letter_reference||'','text','maxlength="60" placeholder="For example: ACPA/COR/2026/00001"')+field('followup_date','Follow-up date',String(x.followup_date||'').slice(0,10),'date')+select('status','Status',['Open','Waiting','Closed'],x.status||'Open')+`<div class="full" data-part="resolution">${area('resolution','How was it resolved? *',x.resolution||'')}</div>`,'Save entry'),
   f=>request({action:'party_log_save',...Object.fromEntries(f),request_id:rid,...(fixed?{entry_id:x.entry_id,revision:String(x.revision)}:{})}),async()=>{refresh();if(again&&(leadId||x.lead_id))await again();},{refreshWorkspace:false,successMessage:'Entry saved.'});
  const frm=$('#editForm'),el=n=>frm.elements[n],part=(n,on)=>{const p=frm.querySelector(`[data-part="${n}"]`);if(p)p.hidden=!on;},opts=(items,blank,value)=>`<option value="">${esc(blank)}</option>`+items.map(([k,v])=>`<option value="${esc(k)}"${k===value?' selected':''}>${esc(v)}</option>`).join('');
  const layout=()=>{
   const way=!NO_DIRECTION.includes(el('channel').value),closed=el('status').value==='Closed';part('direction',way);el('direction').required=way;part('resolution',closed);el('resolution').required=closed;
   if(!fixed)for(const [k,n] of [['Lead','lead_id'],['Third party','directory_id']]){const on=el('party_kind').value===k;part(k,on);el(n).required=on;}
  };
  const fill=()=>{el('lead_id').innerHTML=opts(got.leads.map(l=>[l.lead_id,[l.company_name,l.contact_name].filter(Boolean).join(' · ')]),!el('firm_id').value?'Choose the firm first':got.leads.length?'Choose lead…':'No open leads in this firm',about?leadId:'');el('directory_id').innerHTML=opts(got.contacts.map(c=>[c.directory_id,[c.organisation,c.contact_name].filter(Boolean).join(' · ')]),!el('firm_id').value?'Choose the firm first':got.contacts.length?'Choose contact…':'No saved contacts in this firm','');};
  el('channel').onchange=el('status').onchange=layout;el('channel').required=true;
  if(!fixed){
   el('firm_id').required=el('party_kind').required=true;el('party_kind').onchange=layout;
   const read=async()=>{const f=el('firm_id').value;if(!f)return;const o=await request({action:'party_log_options',firm_id:f});if($('#editForm')===frm&&el('firm_id').value===f){got=o;fill();}};
   el('firm_id').onchange=()=>void read().catch(e=>ctx.notice(e.message,true));fill();layout();if(!about)await read();return;
  }
  layout();
 }
 async function handle(action,id,{compose}={}){
  switch(action){
  case 'plg-retry':refresh();break;
  case 'plg-new':if(!id)back=null;await edit({},id);break;
  case 'plg-open':await open(id);break;
  case 'plg-edit':await edit(found(id));break;
  case 'plg-lead':await lead(id);break;
  case 'plg-letter':if(shown?.lead_id===id)await compose({recipient_kind:'Prospective client',lead_id:id,firm_id:shown.firm_id});break;
  default:return false;
  }
  return true;
 }
 return {view,paint,handle,search(f){const v=new FormData(f);state.query=String(v.get('query')||'').trim();state.look={...state.look,channel:String(v.get('channel')||''),party_kind:String(v.get('party_kind')||'')};state.page=0;refresh();}};
}
