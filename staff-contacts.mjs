// Clients, Contacts (30 Dec 2026): client contacts, the contacts of leads and the firm's third-party contacts in one list.
// Each contact stays where it is kept. The server and the database decide which of them a person sees.
import {windowPages} from './staff-tool-pages.mjs?v=1&tp=1';
const VIEWS=[['all','All authorised'],['client','Client contacts'],['lead','Prospective clients'],['third','Third-party contacts'],['review','To review'],['archived','Archived']];
const SOURCE={client:'Client',lead:'Prospective client',third:'Third party'};
export const CONTACT_ROLES=['Decision Maker','Influencer','Billing Contact','Day-to-Day Contact'];
export const CONTACT_CHANNELS=['Email','WhatsApp','Phone call','Letter'];
const DAY=v=>String(v||'').slice(0,10);

export function createContactsUI({ctx,button,table,check,clientOptions,compose}){
 const {$,esc,request,modal,form,field,select,notice,shortDate,badge,empty,firmName,today}=ctx,page=ctx.page||windowPages(modal),d=()=>ctx.data();
 const leader=()=>['PARTNER','MANAGER'].includes(d().me.category_code),state={view:'all',page:0,query:''};let result=null,turn=0;
 const onPage=()=>!!globalThis.document?.querySelector('[data-contacts-list]');

 function row(x){
  const third=x.source==='third',firms=x.firms||[],warn=[x.opted_out?'Opted out of WhatsApp':'',x.shared&&!x.archived?'Same email or phone as another contact':''].filter(Boolean);
  const checked=x.verified_on?`${esc(shortDate(x.verified_on))}${x.check_overdue?'<small class="missing">Check overdue</small>':x.check_note?`<small>${esc(x.check_note)}</small>`:''}`:x.source==='lead'?'':'<span class="muted">Not recorded</span>';
  const write=!x.archived&&!x.review_reason&&(x.source!=='lead'||d().me.category_code!=='ASSISTANT')&&(!third||d().me.category_code!=='ASSISTANT')?button('ctc-letter','Write letter',x.id):'';
  const acts=x.review_reason?(leader()?button('ctc-decide','Decide',x.id,'class="primary"'):''):
   x.source==='client'?`<button type="button" data-client-open="${esc(x.link_id)}" data-client-tab="contacts">Open client</button>`+write+(leader()?x.archived?button('ctc-restore','Restore',x.id):button('contact-edit','Edit',x.id)+button('ctc-archive','Archive',x.id):''):
   third?write+(x.archived?'':button('olt-directory','Open directory',firms[0])):(x.archived?'':button('plg-lead','Letters and calls',x.link_id))+write;
  return [`<b>${esc(x.person||'No name yet')}</b>${x.is_primary?' '+badge('Primary'):''}<small>${esc([x.job,x.role_note].filter(Boolean).join(' · '))}</small>`,
   `${esc(x.entity)}<small>${esc(SOURCE[x.source])}${x.stage?' · '+esc(x.stage):''} · ${esc(firms.map(firmName).join(', '))}</small>`,
   `${esc(x.email||'')}<small>${esc(x.phone||'')}${x.preferred_channel?' · prefers '+esc(x.preferred_channel):''}</small>${warn.map(w=>`<small class="missing">${esc(w)}</small>`).join('')}`,
   x.review_reason?`<span class="missing">${esc(x.review_reason)}</span><small>Client: ${esc(x.match?.client||'')}</small>`:`${esc(x.purpose||'')}`,checked,`<div class="actions">${acts}</div>`];
 }
 function draw(){
  const r=result,shown=VIEWS.filter(([k])=>(k!=='lead'&&k!=='review'||r.sources.lead)&&(k!=='third'||r.sources.third)&&(k!=='review'||leader()));
  const range=r.rows.length?`${r.page*r.page_size+1}–${r.page*r.page_size+r.rows.length}`:0;
  const body=page.draw('contacts','','Contacts',`<div data-contacts-list><div class="actions subnav" aria-label="Contact lists">${shown.map(([k,label])=>button('ctc-view',`${label} (${r.counts[k]})`,k,`aria-pressed="${k===r.view}" class="${k===r.view?'primary':''}"`)).join('')}</div>
   <form class="filters" data-contacts-search><label>Search contacts<input type="search" name="query" value="${esc(r.query)}" maxlength="150" placeholder="Name, organisation, email or phone"></label><button type="submit">Search</button></form>
   ${r.rows.length?table(['Contact','Organisation','Email and phone','Used for','Checked',''],r.rows.map(row)):empty(r.query?'No contact matches. Try part of the name, email or phone.':'No contacts in this list.')}
   <div class="actions" aria-label="Contact pages"><span>${range} of ${r.total} contacts</span>${button('ctc-page','Previous page',r.page-1,r.page?'':'disabled')}${button('ctc-page','Next page',r.page+1,r.has_more?'':'disabled')}</div></div>`,{
   primaryHtml:button('contact-new',leader()?'Add client contact':'Propose client contact','','class="primary"'),moreHtml:d().me.category_code==='ASSISTANT'?'':button('olt-directory','Third-party directory'),
   help:{steps:['Search by name, organisation, email or phone. A phone is found however it is written.','A client contact is changed here or in the client file. A lead’s contact is changed on the lead, and a third party in the firm’s directory.','When a lead becomes a client and the details differ, a Manager or Partner decides under To review. Nexus never joins two people by name alone.'],note:'Archiving keeps the record. Letters keep the details they were written with.'}});
  const f=body?.querySelector('[data-contacts-search]');if(f)f.onsubmit=e=>{e.preventDefault();e.stopPropagation();state.query=String(new FormData(f).get('query')||'').trim();state.page=0;void read().catch(x=>notice(x.message,true));};
 }
 async function read(){const mine=++turn,r=await request({action:'contact_index_list',...state,firm_id:ctx.firm()||null});if(mine===turn){result=r;draw();}}
 async function open(){if(await page.open('contacts'))await read();}
 const found=id=>{const x=result?.rows.find(r=>r.id===id);if(!x)throw Error('Refresh the list and try again.');return x;};

 // The list is read again after a change on this page; elsewhere the workspace refreshes as usual.
 function ask(title,html,label,send,success='Saved.'){const here=onPage();modal(title,form(html,label),send,here?()=>read():undefined,here?{refreshWorkspace:false,successMessage:success}:{});}
 async function edit(id,client=''){
  const x=id?(await request({action:'contact_index_list',contact_id:id})).rows[0]:{};if(!x)throw Error('This contact is not available to your account.');
  const cid=id?x.link_id:client,options=[...new Set([...CONTACT_ROLES,x.role_note].filter(Boolean))];
  ask(id?'Edit contact':leader()?'Add client contact':'Propose client contact',(cid?'':select('client_id','Client *',clientOptions(),''))+field('full_name','Full name *',x.person||'','text','required maxlength="160"')+field('job_title','Position',x.job||'','text','maxlength="100"')+select('role_in_decision','Client contact role',options,x.role_note||'')+
   field('email_address','Email',x.email||'','email','maxlength="200"')+field('phone_number','Phone',x.phone||'','text','maxlength="40"')+select('preferred_channel','Prefers to be reached by',CONTACT_CHANNELS,x.preferred_channel||'','Not known')+
   field('verified_on','Details checked on',DAY(x.verified_on),'date',`max="${today()}"`)+field('verified_source','How they were checked',x.check_note||'','text','maxlength="300" placeholder="For example: phone call to the director"')+check('is_primary','Main contact for this client',x.is_primary)+(leader()?check('confirm_duplicate','Save anyway if another contact has this email or phone'):''),leader()?'Save contact':'Send for approval',
   f=>{
    const p=Object.fromEntries(f);
    return request({action:'contact_save',...p,client_id:cid||p.client_id,is_primary:f.has('is_primary'),...(leader()?{check_duplicate:true,confirm_duplicate:f.has('confirm_duplicate')}:{}),...(id?{contact_id:id,revision:x.revision}:{})});
   },'Contact saved.');
  const el=$('#editForm')?.elements;if(el?.client_id)el.client_id.required=true;
 }
 function decide(x){
  const m=x.match||{},side=(title,p)=>`<section><h3>${esc(title)}</h3><p>${esc(p.person||'No name')}<br>${esc(p.email||'No email')}<br>${esc(p.phone||'No phone')}</p></section>`,known=m.person&&!m.archived;
  ask(`Contact of ${x.entity}`,`<p class="info full">${esc(x.review_reason)}. The lead is now the client ${esc(m.client||'')}. Nothing changes on the client until you decide.</p><div class="full grid">${side('On the lead',x)}${known?side('On the client',m):''}</div>`+
   select('decision','What should Nexus do? *',[...(known?[['keep','Keep the client’s details'],['lead','Use the lead’s details, which I have checked']]:[]),['add','Add the lead’s contact as another person']],'')+`<div class="full form-grid" data-checked hidden>${field('verified_on','Details checked on *',today(),'date',`max="${today()}"`)}${field('verified_source','How they were checked *','','text','maxlength="300"')}</div>`,'Save decision',
   f=>request({action:'contact_index_decide',lead_id:x.id,...Object.fromEntries(f)}),'Decision saved.');
  const el=$('#editForm').elements,part=$('#editForm [data-checked]');el.decision.required=true;el.decision.onchange=()=>{const yes=el.decision.value==='lead';part.hidden=!yes;el.verified_on.required=el.verified_source.required=yes;};
 }
 async function handle(action,id){
  switch(action){
  case 'contacts-open':await open();break;
  case 'ctc-view':Object.assign(state,{view:VIEWS.some(([k])=>k===id)?id:'all',page:0});await read();break;
  case 'ctc-page':{const n=Number(id);if(Number.isInteger(n)&&n>=0){state.page=n;await read();}break;}
  case 'contact-new':await edit('',id);break;
  case 'contact-edit':await edit(id);break;
  case 'ctc-archive':{const x=found(id);ask('Archive contact',`<p class="info full"><b>${esc(x.person)}</b>, ${esc(x.entity)}. The contact leaves the lists for new work. Its history, and letters already written to it, stay.</p>`,'Archive contact',()=>request({action:'contact_index_archive',contact_id:id,revision:x.revision}),'Contact archived.');break;}
  case 'ctc-restore':{const x=found(id);await request({action:'contact_index_restore',contact_id:id,revision:x.revision});notice('Contact restored.');await read();break;}
  case 'ctc-decide':decide(found(id));break;
  case 'ctc-letter':{
   const x=found(id),one=x.firms?.length===1?x.firms[0]:ctx.firm()||'';
   await compose(x.source==='client'?{recipient_kind:'Client',client_id:x.link_id,contact_id:x.id,firm_id:one,person:x.person}:x.source==='lead'?{recipient_kind:'Prospective client',lead_id:x.id,firm_id:x.firms[0]}:{recipient_kind:x.link_id?'Third party for a client':'Third party for the firm',client_id:x.link_id,directory_id:x.id,firm_id:x.firms[0],person:x.person});break;}
  default:return false;
  }
  return true;
 }
 return {handle};
}
