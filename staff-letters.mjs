// Official letters (Communications, Letters): the register, one letter's steps, the third-party directory and letter permissions.
// The server and database decide what each person may see and do; this screen shows the step that comes next.
import qrcode from './vendor/qrcode-generator-2.0.4.mjs';

export const LETTER_VIEWS=[['all','All letters'],['drafts','Drafts'],['review','Awaiting review'],['signature','Awaiting signature'],['unsent','Issued, not sent'],['sent','Sent this month'],['failed','Failed or uncertain'],['waiting','Awaiting a response'],['overdue','Overdue follow-ups'],['closed','Withdrawn and replaced']];
const KINDS=['Client','Third party for a client','Third party for the firm','Prospective client'];
const CATEGORIES=['Government or regulator','Bank','Legal practitioner','Supplier or customer','Professional adviser','Other'];
const BASES=['Consent','Contract','Legal obligation','Vital interests','Public interest task','Public authority task','Legitimate interests','Historical, statistical or research purpose'];
const STATUS={'In review':'In Review',Reviewed:'Reviewed, awaiting signed PDF',Issued:'Issued',Superseded:'Replaced',Revoked:'Withdrawn'};
export const letterStatusLabel=s=>STATUS[s]||s;
const DAY=v=>String(v||'').slice(0,10);
export function letterQrSvg(url){const qr=qrcode(0,'M');qr.addData(url);qr.make();return qr.createSvgTag({cellSize:4,margin:16,scalable:true});}

export function createLettersUI({ctx,button,area,check,table,clientOptions}){
 const {$,esc,request,modal,form,field,select,notice,shortDate,badge,empty,firmName,today}=ctx,d=()=>ctx.data();
 const role=()=>d().me.category_code,contacts=()=>d().suite?.contacts||[];
 const state={view:'all',page:0,query:'',firm:undefined,result:null,error:'',pending:null,snapshot:null};
 let shown=null,directory=null;
 const reset=()=>{state.result=null;state.error='';};
 const attr=extra=>Object.entries(extra).map(([k,v])=>`data-${k}="${esc(v)}"`).join(' ');

 // Register ---------------------------------------------------------------------------------------------------------------------------
 function view(){
  const firm=ctx.firm()||null;if(state.firm!==firm||state.snapshot!==d()){Object.assign(state,{firm,snapshot:d(),page:0});reset();}
  const r=state.result,tools=`<div class="actions letter-actions">${button('olt-new','New letter','','class="primary"')}${button('olt-directory','Third-party contacts')}${role()==='ASSISTANT'?'':button('olt-monitor','Monitoring')}${role()==='PARTNER'?button('olt-channels','Sending settings')+button('olt-permissions','Letter permissions'):''}</div>`;
  const search=`<form class="filters" data-letters-search><label>Search letters<input type="search" name="query" value="${esc(state.query)}" maxlength="150"></label><button type="submit">Search</button></form>`;
  const body=state.error?`<p role="alert">${esc(state.error)}</p>${button('olt-retry','Retry')}`:!r?'<p role="status">Loading letters…</p>':
   `<div class="actions subnav" aria-label="Letter lists">${LETTER_VIEWS.map(([key,label])=>button('olt-view',key in r.counts?`${label} (${r.counts[key]})`:label,key,`aria-pressed="${key===state.view}" class="${key===state.view?'primary':''}"`)).join('')}</div>`+
   (r.rows.length?table(['Reference / date','Recipient','Subject','Sent','Follow-up','Status',''],r.rows.map(x=>[
    `<b>${esc(x.reference)}</b>${x.version>1?` v${esc(x.version)}`:''}<small>${esc(shortDate(x.letter_date))} · ${esc(firmName(x.firm_id))}</small>`,
    `${esc(x.recipient_name)}<small>${x.recipient_kind==='Client'?'Client':x.recipient_kind===KINDS[3]?'Prospective client':x.company_name?'Third party, for '+esc(x.company_name):'Third party, for the firm'}</small>`,
    `${esc(x.subject)}${x.confidentiality!=='Routine'?`<small>${esc(x.confidentiality)}</small>`:''}`,
    x.last_dispatch?`${esc(x.last_dispatch.channel)}<small>${esc(x.last_dispatch.status)} · ${esc(shortDate(x.last_dispatch.sent_on))}</small>`:'',
    x.response_on?`Answered ${esc(shortDate(x.response_on))}`:x.followup_date?`${esc(shortDate(x.followup_date))}${x.overdue?'<small class="missing">Overdue</small>':''}`:'',
    badge(letterStatusLabel(x.status))+(x.self_reviewed?'<small>No second reviewer</small>':'')+(x.legal_hold?'<small>Legal hold</small>':''),
    button('olt-open','Open',x.letter_id)]),'Status'):empty(state.query||state.view!=='all'?'No letters in this list.':'No letters yet. Select New letter to prepare one.'))+
   `<div class="actions" aria-label="Letters pages"><span>${r.rows.length?`${r.page*r.page_size+1}–${r.page*r.page_size+r.rows.length}`:0} of ${r.total} letters</span>${button('olt-page','Previous page',r.page-1,r.page?'':'disabled')}${button('olt-page','Next page',r.page+1,r.has_more?'':'disabled')}</div>`;
  return `<div data-official-letters>${tools}${search}${body}</div>`;
 }
 async function paint(){
  if(!$('[data-official-letters]')||state.result||state.error||state.pending)return;
  const key=[state.view,state.page,state.query,state.firm].join('|'),read=state.pending=request({action:'correspondence_list',view:state.view,page:state.page,query:state.query,firm_id:state.firm});
  try{const r=await read;if(key===[state.view,state.page,state.query,state.firm].join('|'))state.result=r;}
  catch(e){state.error=e.message;}
  finally{state.pending=null;if($('[data-official-letters]'))ctx.render();}
 }
 const refresh=()=>{reset();if($('[data-official-letters]'))ctx.render();};

 // One letter -------------------------------------------------------------------------------------------------------------------------
 const nameOf=id=>shown.people.find(p=>p.staff_id===id)?.full_name||d().staff?.find(s=>s.staff_id===id)?.full_name||'another person';
 const time=v=>v?new Intl.DateTimeFormat('en-GB',{dateStyle:'medium',timeStyle:'short',timeZone:'Africa/Nairobi'}).format(new Date(v)):'';
 function next(l,can){
  if(l.status==='Draft')return `<b>Draft.</b> ${l.return_note?`Returned with this note: “${esc(l.return_note)}” `:''}Complete the letter, then send it for review. The QR shows “Draft” until the letter is issued.`;
  if(l.status==='In review')return `<b>Waiting for review${l.reviewer_id?' by '+esc(nameOf(l.reviewer_id)):''}.</b> The reviewer is neither the person who prepared the letter nor its signatory.`;
  if(l.status==='Reviewed')return l.final_file_id?'<b>Signed PDF uploaded.</b> Open it, check it, then issue the letter. Issuing locks it.':'<b>Ready for signature.</b> Print it, or place the QR on the Word letterhead. Have it signed, then upload the signed PDF.';
  if(l.status==='Issued')return `<b>Issued ${esc(time(l.issued_at))} by ${esc(nameOf(l.issued_by))}.</b> The signed PDF is stored and locked. Send exactly that file.`;
  if(l.status==='Superseded')return '<b>Replaced by a later version.</b> The original stays here for the record. Do not send it.';
  if(l.status==='Revoked')return `<b>Withdrawn ${esc(time(l.closed_at))} by ${esc(nameOf(l.closed_by))}.</b> ${esc(l.closed_reason)}`;
  return `<b>Cancelled.</b> ${esc(l.closed_reason||'')} The reference is not used again.`;
 }
 async function open(id){
  shown=await request({action:'correspondence_open',letter_id:id});const {letter:l,can}=shown,step=(a,label,extra='')=>button(a,label,l.letter_id,extra),open=['Draft','In review','Reviewed'].includes(l.status);
  const steps=[can.edit&&l.status==='Draft'?step('olt-submit','Send for review','class="primary"')+step('olt-edit','Edit'):'',can.review?step('olt-review','Review','class="primary"'):'',can.waive?step('olt-waive','No second person is available'):'',
   can.upload?step('olt-upload',l.final_file_id?'Upload a different signed PDF':'Upload signed PDF',l.final_file_id?'':'class="primary"'):'',l.final_file_id?step('olt-file',l.issued_at?'Download issued PDF':'Open signed PDF'):'',can.issue?step('olt-issue','Issue letter','class="primary"'):'',
   can.send.length?step('olt-send','Send letter',shown.dispatches.length?'':'class="primary"'):'',l.status==='Issued'?step('olt-response','Follow-up and response'):'',can.replace?step('olt-replace','Prepare new version'):'',l.certificate_ready&&['PARTNER','MANAGER'].includes(role())?step('olt-certificate','Evidence certificate'):'',
   can.edit&&['In review','Reviewed'].includes(l.status)?step('olt-return','Return to draft'):'',can.withdraw?step('olt-withdraw','Withdraw','class="danger"'):'',can.hold?step('olt-hold',l.legal_hold?'Lift legal hold':'Legal hold'):'',can.edit?step('olt-cancel','Cancel letter'):''].join('');
  const row=(k,v)=>v?`<p><b>${esc(k)}:</b> ${v}</p>`:'';
  const signing=shown.files.find(f=>f.file_id===l.final_file_id)?.checks?.signing;
  const warn=shown.contact&&(shown.contact.status!=='Active'||shown.contact.next_check_on<today())?'<p class="info error" role="alert">This saved contact is archived or overdue for an accuracy check. Check the details before sending.</p>':'';
  modal(`${l.reference}${l.version>1?' · version '+l.version:''}`,`<p class="letter-facts"><b>${esc(l.reference)}</b> <span>Version ${esc(l.version)}</span> <span>${esc(firmName(l.firm_id))}</span> ${badge(letterStatusLabel(l.status))}</p><p class="info">${next(l,can)}</p>${l.review_waived_reason?`<p class="info error" role="alert"><b>No second person reviewed this letter.</b> Reason: ${esc(l.review_waived_reason)}</p>`:''}${warn}<div class="actions letter-actions">${steps}</div>
   ${row('From',esc(firmName(l.firm_id)))}${row('To',esc([l.recipient_name,l.recipient_person,l.recipient_designation].filter(Boolean).join(', ')))}${row('Kind of recipient',esc([l.recipient_kind,l.recipient_category].filter(Boolean).join(' · ')))}${row('Copy to',esc(l.cc))}${l.recipient_kind===KINDS[1]?row('Authority to act for the client',l.authority_note?esc(l.authority_note):'<span class="missing">Not recorded</span>'):''}${row('Address',esc(l.recipient_address))}${row('Email',esc(l.recipient_email))}${row('Phone',l.recipient_phone?esc(l.recipient_phone)+(shown.whatsapp?` <small>WhatsApp: ${esc(shown.whatsapp)}</small>`:''):'')}
   ${l.recipient_kind!=='Client'?row('Details checked',l.recipient_checked_on?`${esc(shortDate(l.recipient_checked_on))}${l.recipient_check_note?' · '+esc(l.recipient_check_note):''}`:'<span class="missing">Not recorded</span>'):''}
   ${row('Letter date',esc(shortDate(l.letter_date)))}${row('Confidentiality',esc(l.confidentiality))}${row('Their reference',esc(l.external_reference))}${row('Previous reference',esc(l.previous_reference))}${shown.engagement?.length?row('Signed engagement letters on file',shown.engagement.map(e=>esc(e.reference)+(e.signed_on?' ('+esc(shortDate(e.signed_on))+')':'')).join(', ')+' <small>Kept in their own register, with their own references.</small>'):''}
   <h3>${esc(l.subject)}</h3>${row('Purpose',esc(l.purpose))}${l.body?`<div class="preserve-lines letter-body">${esc(l.body)}</div>`:'<p class="muted">The text is on the Word letterhead.</p>'}
   ${open?`<section class="qr-tools section-space" aria-label="Verification QR"><div><h3>Verification QR</h3><p class="muted">Print this on the letter before it is signed, with the reference beside it. It opens the firm's public page, which never shows the recipient or the subject.</p>${l.verify_url?`<figure class="communication-qr" role="group" aria-label="Verification QR for ${esc(l.reference)}">${letterQrSvg(l.verify_url)}<figcaption>${esc(l.reference)}</figcaption></figure>`:'<p class="missing">The public web address is not set up.</p>'}</div><div class="actions">${l.verify_url?step('olt-qr','Download QR for Word (PNG)'):''}${l.body?step('olt-draft',l.status==='Reviewed'?'Print for signature (PDF)':'Preview draft (PDF)'):''}</div></section>`
    :l.issued_at?`<p class="muted">Checked on the public page ${shown.checks.total} time(s)${shown.checks.mismatches?`, <b class="missing">${shown.checks.mismatches} with a PDF that did not match</b>`:''}.</p>`:''}
   <h3>History</h3>${row('Prepared by',`${esc(nameOf(l.prepared_by))}, ${esc(time(l.created_at))}`)}${row('Reviewed by',l.reviewed_by&&!l.review_waived_reason?`${esc(nameOf(l.reviewed_by))}, ${esc(time(l.reviewed_at))}`:'')}${row('Signatory',esc(nameOf(l.signatory_id))+(l.signed_on?', signed '+esc(shortDate(l.signed_on)):'')+(signing?.method==='Digital certificate'?`<small>Digital certificate: ${esc(signing.provider)}. The signature covers the whole file.</small>`:''))}
   ${l.issued_at?row('File fingerprint (SHA-256)',`<code>${esc(l.issued_sha256)}</code>`)+row('Kept until',esc(shortDate(l.retention_until))+(l.legal_hold?' · legal hold: '+esc(l.legal_hold_reason):'')):''}
   ${l.response_on?row('Response',esc(shortDate(l.response_on))+(l.response_note?' · '+esc(l.response_note):'')):row('Follow-up',l.followup_date?esc(shortDate(l.followup_date)):'')}
   ${shown.versions.length>1?row('Versions',shown.versions.map(v=>v.letter_id===l.letter_id?`v${v.version} ${esc(letterStatusLabel(v.status))}`:button('olt-open',`v${v.version} ${letterStatusLabel(v.status)}`,v.letter_id)).join(' ')):''}
   ${shown.dispatches.length?`<h3>Sending</h3>${table(['Channel','Sent to','Date / by','Status',''],shown.dispatches.map(x=>[esc(x.channel),esc(x.destination)+`<small>${x.sent_with==='Nexus'?'Sent by Nexus':'Sent by staff'}${x.link_id?', restricted link':''}</small>`+(x.override_reason?`<small>Sent although flagged: ${esc(x.override_reason)}</small>`:''),`${esc(shortDate(x.sent_on))}<small>${esc(nameOf(x.sent_by))}</small>`,`${badge(deliveryLabel(x))}${x.problem?`<small class="missing">${esc(x.problem)}</small>`:''}${x.evidence?`<small>${esc(x.evidence)}</small>`:''}`,can.send.includes(x.channel)?button('olt-delivery','Update',x.dispatch_id):''])).replace('<table','<table data-letter-sending')}`:''}
   ${shown.links?.length?`<h3>Restricted links</h3>${table(['Made','Works until','Opened',''],shown.links.map(k=>[`${esc(time(k.created_at))}<small>${esc(nameOf(k.created_by))}</small>`,k.closed_at?'Ended by staff':k.wrong_codes>=5?'<span class="missing">Closed after five wrong codes</span>':new Date(k.expires_at)<new Date()?'Ended '+esc(time(k.expires_at)):esc(time(k.expires_at)),k.opens?`${k.opens} time(s), last ${esc(time(k.last_opened_at))}${k.acknowledged_at?`<small>Receipt confirmed ${esc(time(k.acknowledged_at))}</small>`:''}`:'Not opened',!k.closed_at&&k.wrong_codes<5&&new Date(k.expires_at)>new Date()?button('olt-link-close','End link',k.link_id):'']))}`:''}`);
 }

 // Forms ------------------------------------------------------------------------------------------------------------------------------
 // Saves without reloading the whole workspace, then shows the letter again.
 function ask(title,html,label,send,{id=shown?.letter.letter_id,success='Saved.',after}={}){
  modal(title,form(html,label),send,async r=>{refresh();if(after)await after(r);else if(id)await open(id);},{refreshWorkspace:false,successMessage:success,onBack:id?()=>open(id):null,backLabel:id?'Back to the letter':'Return to list'});
 }
 const step=(action,extra={})=>f=>request({action:'correspondence_'+action,letter_id:shown.letter.letter_id,revision:shown.letter.revision,...Object.fromEntries(f),...extra});
 const reason=(label,hint='')=>`${hint?`<p class="info full">${hint}</p>`:''}<label class="full">${esc(label)} *<textarea name="reason" required minlength="10" maxlength="1000"></textarea></label>`;
 const opts=(items,value,blank)=>`<option value="">${esc(blank)}</option>`+items.map(([k,v])=>`<option value="${esc(k)}"${k===value?' selected':''}>${esc(v)}</option>`).join('');

 async function edit(l={},replacing=false){
  // l is a letter to change, or, for a new one, only what the person chose elsewhere (a client, lead or contact).
  const fixed=!!l.letter_id,rid=crypto.randomUUID(),kept=fixed||l.reference;let leads=[];
  if(ctx.ensureWorkspaceSection)await ctx.ensureWorkspaceSection('contact_register',{persistForView:true}).catch(()=>{});
  modal(replacing?`New version of ${l.reference}`:fixed?`Edit ${l.reference}`:'New letter',form(
   `<p class="info full">${replacing?'The new version keeps the reference. The earlier one stays valid until this one is issued.':fixed?`Reference ${esc(l.reference)}. The firm, client and kind of recipient do not change.`:'Nexus gives the letter its own reference when you save, such as ACPA/COR/2026/00001.'}</p>`+
   select('firm_id','Issuing firm *',d().firms.map(f=>[f.firm_id,f.firm_code+' · '+f.legal_name]),l.firm_id||ctx.firm()||(d().firms.length===1?d().firms[0].firm_id:''))+select('recipient_kind','Who is the letter to? *',role()==='ASSISTANT'?KINDS.slice(0,2):KINDS,l.recipient_kind||'Client')+
   `<div class="full form-grid" data-part="client">${select('client_id','Client *',clientOptions(),l.client_id)}${select('project_id','Project (optional)',[],'')}</div><div class="full form-grid" data-part="contact">${select('contact_id','Client contact (optional)',[],'')}</div><div class="full form-grid" data-part="lead">${select('lead_id','Lead *',[],'')}<p class="muted full">Nexus takes the name, email and phone from the lead. No client is created.</p></div>
   <div class="full form-grid" data-part="third">${select('directory_id','Saved contact',[],'')}<div class="full form-grid" data-part="once">${select('recipient_category','Kind of organisation *',CATEGORIES,l.recipient_category||'')}${field('recipient_name','Organisation *',l.recipient_kind!=='Client'&&l.recipient_name||'','text','maxlength="200"')}${field('recipient_person','Contact name',l.recipient_kind!=='Client'&&l.recipient_person||'','text','maxlength="160"')}${field('recipient_designation','Designation',l.recipient_kind!=='Client'&&l.recipient_designation||'','text','maxlength="120"')}${field('recipient_email','Official email',l.recipient_kind!=='Client'&&l.recipient_email||'','email','maxlength="200"')}${field('recipient_phone','Phone or WhatsApp, with country code',l.recipient_kind!=='Client'&&l.recipient_phone||'','tel','maxlength="30"')}
    ${role()==='ASSISTANT'?'<p class="muted full">These details are used for this letter only. Ask a Supervisor to save a contact for reuse.</p>':select('keep_contact','Should Nexus retain this contact for future correspondence?',[['once','No, use it for this letter only'],['save','Yes, save it in this firm’s directory']],'once')}
    <div class="full form-grid" data-part="keep">${area('reuse_purpose','What will it be reused for? *')}${select('lawful_basis','Lawful basis (Data Protection Act, section 30) *',BASES,'')}${field('notice_given','How the person was told (section 29) *','','text','maxlength="500"')}${field('notice_on','Told on *','','date')}${field('next_check_on','Next accuracy check (empty: in 12 months)','','date')}${check('confirm_duplicate','Save anyway if a similar contact exists')}</div></div></div>
   <div class="full form-grid" data-part="checked">${field('recipient_checked_on','Details checked on',DAY(l.recipient_checked_on),'date')}${field('recipient_check_note','How they were checked',l.recipient_check_note||'','text','maxlength="300" placeholder="For example: the bank’s website, or a phone call"')}</div>
   <div class="full" data-part="authority"><label>Our authority to act for this client (needed before the review)<input name="authority_note" value="${esc(l.authority_note||'')}" maxlength="500" placeholder="For example: signed engagement letter, or a letter of authority and its date"></label></div>`+
   field('recipient_address','Address on the letter',l.recipient_address||'','text','maxlength="300"')+field('cc','Copy to (optional)',l.cc||'','text','maxlength="300"')+select('confidentiality','Confidentiality *',[['Routine','Routine'],['Sensitive','Sensitive: a Partner issues it'],['Legal','Legal: a Partner issues it']],l.confidentiality||'Routine')+
   field('letter_date','Letter date *',replacing?today():DAY(l.letter_date)||today(),'date','required')+select('signatory_id','Signatory *',[],'')+field('subject','Subject *',l.subject||'','text','required maxlength="200"')+field('purpose','Purpose *',l.purpose||'','text','required maxlength="1000"')+
   field('external_reference','Their reference',l.external_reference||'','text','maxlength="120"')+field('previous_reference','Previous reference',l.previous_reference||'','text','maxlength="120"')+field('followup_date','Follow-up date',DAY(l.followup_date),'date')+area('body','Letter text (leave empty if you use the Word letterhead)',l.body||''),'Save letter'),
   f=>{const p=Object.fromEntries(f);for(const [k,v] of Object.entries({firm_id:l.firm_id,recipient_kind:l.recipient_kind,client_id:l.client_id||undefined,project_id:l.project_id||undefined,lead_id:l.lead_id||undefined}))if(kept)p[k]=v;
    return request({action:'correspondence_save',...p,request_id:rid,...(replacing?{replaces_id:l.letter_id}:fixed?{letter_id:l.letter_id,revision:l.revision}:{})});},
   async r=>{refresh();await open(r.letter_id);},{refreshWorkspace:false,successMessage:'Letter saved.',onBack:fixed?()=>open(l.letter_id):null});
  const frm=$('#editForm'),el=n=>frm.elements[n],part=(n,on)=>{const x=frm.querySelector(`[data-part="${n}"]`);if(x)x.hidden=!on;};
  if(kept)for(const n of ['firm_id','recipient_kind','client_id','project_id','lead_id'])el(n).disabled=true;
  el('body').maxLength=8000;let saved={contacts:[],signatories:[]};
  const layout=()=>{
   const kind=el('recipient_kind').value,client=kind===KINDS[0],lead=kind===KINDS[3],about=client||kind===KINDS[1],third=!client&&!lead,once=third&&!el('directory_id').value,keep=once&&el('keep_contact')?.value==='save';
   part('client',about);part('contact',client);part('lead',lead);part('checked',once||lead);part('authority',kind===KINDS[1]);part('third',third);part('once',once);part('keep',keep);
   el('client_id').required=about;el('lead_id').required=lead&&!kept;el('recipient_name').required=once;el('recipient_category').required=once;for(const n of ['reuse_purpose','lawful_basis','notice_given','notice_on','recipient_checked_on','recipient_check_note'])if(el(n))el(n).required=keep;
   if(lead&&!leads.length)void byLead().catch(e=>notice(e.message,true));
  };
  const byLead=async()=>{
   const firm=kept?l.firm_id:el('firm_id').value;
   if(kept){leads=[{lead_id:l.lead_id,company_name:l.recipient_name,contact_name:l.recipient_person}];}
   else{if(!firm)return;const got=await request({action:'party_log_options',firm_id:firm});if($('#editForm')!==frm||el('firm_id').value!==firm)return;leads=got.leads;}
   el('lead_id').innerHTML=opts(leads.map(x=>[x.lead_id,[x.company_name,x.contact_name||'no contact name yet'].join(' · ')]),l.lead_id,leads.length?'Choose lead…':'No open leads in this firm');
  };
  const byClient=()=>{
   const firm=kept?l.firm_id:el('firm_id').value,cid=kept?l.client_id:el('client_id').value;
   el('project_id').innerHTML=opts(d().projects.filter(p=>p.client_id===cid&&p.handling_firm_id===firm).map(p=>[p.project_id,p.project_name]),l.project_id,'No project');
   const people=contacts().filter(c=>c.client_id===cid);if(l.contact_id&&l.recipient_person&&cid===l.client_id&&!people.some(c=>c.contact_id===l.contact_id))people.push({contact_id:l.contact_id,full_name:l.recipient_person});
   el('contact_id').innerHTML=opts(people.map(c=>[c.contact_id,c.full_name+(c.job_title?' · '+c.job_title:'')]),l.contact_id,'Address to the client');
  };
  const byFirm=async()=>{
   const firm=kept?l.firm_id:el('firm_id').value;byClient();if(!firm)return;
   const got=await request({action:'correspondence_contacts',firm_id:firm});if($('#editForm')!==frm||(kept?l.firm_id:el('firm_id').value)!==firm)return;saved=got;
   el('directory_id').innerHTML=opts(saved.contacts.map(c=>[c.directory_id,[c.organisation,c.contact_name].filter(Boolean).join(' · ')+(c.overdue?' (check overdue)':'')]),l.directory_id,'Not saved: enter the details');
   el('signatory_id').innerHTML=opts(saved.signatories.map(s=>[s.staff_id,s.full_name]),l.signatory_id||(saved.signatories.length===1?saved.signatories[0].staff_id:''),'Choose signatory…');layout();
  };
  for(const n of ['firm_id','signatory_id','recipient_kind','confidentiality'])el(n).required=true;
  el('firm_id').onchange=()=>{leads=[];void byFirm().catch(e=>notice(e.message,true));};el('client_id').onchange=byClient;for(const n of ['recipient_kind','directory_id','keep_contact'])if(el(n))el(n).onchange=layout;
  layout();await byFirm();
 }

// Sending ---------------------------------------------------------------------------------------------------------------------------
 const stale=x=>x.status==='Queued'&&Date.now()-Date.parse(x.created_at)>600000;
 const deliveryLabel=x=>stale(x)?'Unknown':x.status==='Accepted'?'Provider accepted':x.status;
 function sendForm(l){
  const rid=crypto.randomUUID(),sensitive=l.confidentiality!=='Routine',on=shown.nexus_sends||{},people=shown.whatsapp_people||[];
  ask('Send '+l.reference,`${select('channel','Channel *',shown.can.send,'')}${select('sent_with','Who sends it? *',[['Staff','I send it myself']],'')}
   <div class="full" data-part="format">${select('format','What does the recipient get? *',sensitive?[['Link','A restricted link with an access code']]:[['Attachment','The signed PDF'],['Link','A restricted link with an access code']],sensitive?'Link':'Attachment')}</div>
   <p class="info full" data-send-note role="status"></p>${people.length?`<div class="full" data-part="people">${select('person','Person on WhatsApp',people.map(x=>[x.contact_id,`${x.contact_name||'Recipient'} · ${/^\d/.test(x.contact_id)?'+'+x.contact_id:'username, number hidden'} · ${x.opt_in}`]),'')}</div>`:''}
   ${field('destination','Sent to (address, number, or person who received it) *','','text','required maxlength="300"')}<div class="full form-grid" data-part="days">${field('link_days','Link works for (days) *','7','number','min="1" max="30"')}</div>
   <div class="full form-grid" data-part="staff">${field('sent_on','Date sent *',today(),'date')}${field('evidence','Tracking, submission or delivery evidence','','text','maxlength="500"')}</div>
   <div class="full" data-part="numbers"><label class="full"><input type="checkbox" name="no_long_numbers">The letter shows no full account, card or ID number. WhatsApp does not allow them.</label></div>${area('override_reason','Why it is right to send, if Nexus warns you')}`,'Send letter',
   f=>request({action:'correspondence_dispatch',letter_id:l.letter_id,request_id:rid,...Object.fromEntries(f)}),{success:'Saved.',after:sentResult});
  const frm=$('#editForm'),el=frm.elements,part=(n,v)=>{const x=frm.querySelector(`[data-part="${n}"]`);if(x)x.hidden=!v;},submit=frm.querySelector('[type=submit]');
  const layout=()=>{
   const ch=el.channel.value,remote=['Email','WhatsApp'].includes(ch),nexus=remote&&el.sent_with.value==='Nexus',link=remote&&el.format.value==='Link',wa=ch==='WhatsApp',to=wa&&people.find(x=>x.contact_id===el.destination.value);
   part('format',remote);part('people',wa);part('days',link);part('staff',!nexus&&!link);part('numbers',wa&&!link);
   el.sent_on.required=!nexus&&!link;el.evidence.required=['Hand delivery','Courier','Regulatory portal'].includes(ch);el.no_long_numbers.required=wa&&!link;el.link_days.required=link;
   const blocked=wa&&(to?to.opt_in!=='Opted in':false),none=wa&&!people.some(x=>x.opt_in==='Opted in');
   frm.querySelector('[data-send-note]').textContent=blocked||none?`WhatsApp is not possible: ${to?.opt_in==='Opted out'?'this person opted out of WhatsApp from all the firms':'there is no recorded opt-in for this firm'}. Record an opt-in under Third-party contacts, or use another channel.`
    :nexus?`Nexus sends it now from the firm’s ${wa?'WhatsApp number':'official address'}.${link?' It then shows you the access code. Give that to the recipient by phone.':''}`
    :link?'Nexus makes the link and an access code. You send the link, and give the code by phone.':remote?'Send the issued PDF yourself from the firm’s own account first, then record it here.':ch?'Record how the signed letter was delivered.':'Choose a channel.';
   if(submit){submit.disabled=blocked||none;submit.textContent=nexus?'Send now':link?'Make the link':'Record sending';}
  };
  el.channel.required=el.sent_with.required=el.format.required=true;
  el.channel.onchange=()=>{const ch=el.channel.value;el.sent_with.innerHTML=(on[ch]?'<option value="Nexus">Nexus sends it now</option>':'')+'<option value="Staff">I send it myself</option>';el.sent_with.value=on[ch]?'Nexus':'Staff';
   const good=people.find(x=>x.opt_in==='Opted in')||people[0];if(el.person&&good)el.person.value=good.contact_id;el.destination.value=ch==='Email'?l.recipient_email||'':ch==='WhatsApp'?good?.contact_id||'':'';layout();};
  if(el.person)el.person.onchange=()=>{el.destination.value=el.person.value;layout();};for(const n of ['sent_with','format','destination'])el[n].oninput=el[n].onchange=layout;layout();
 }
 async function sentResult(r){
  const id=shown.letter.letter_id;await open(id);if(!r.access_code&&!r.problem){notice(r.status==='Accepted'?'The provider accepted the letter. Nexus shows the delivery when it is known.':'Saved.');return;}
  const failed=['Failed','Unknown'].includes(r.status);
  modal(failed?(r.status==='Failed'?'The letter was not sent':'The result is not certain'):'Give the recipient the access code',`${r.problem?`<p class="info error" role="alert">${esc(r.problem)}</p>`:''}${r.access_code&&r.status!=='Failed'?`<p class="info">Write this down now. Nexus does not keep the code${r.link_url?' or the link':''}, and cannot show ${r.link_url?'them':'it'} again. Give the code by phone, never in the same message as the link.</p>
   <p><b>Access code</b></p><p class="letter-code"><code>${esc(r.access_code.replace(/(\d{4})(\d{4})/,'$1 $2'))}</code></p>${r.link_url?`<label>Link to send<input id="letterLink" readonly value="${esc(r.link_url)}"></label><div class="actions">${button('olt-copy-link','Copy link')}</div><p class="muted">After you send it, open the letter and update the delivery status to Sent. Opening the link with the code is recorded by itself.</p>`:''}`:''}<div class="actions">${button('olt-open','Back to the letter',id,'class="primary"')}</div>`);
 }
 async function monitoring(from,to){
  const r=await request({action:'correspondence_monitor',firm_id:ctx.firm()||null,from,to}),n=v=>v?String(v):'0',late=v=>v?`<b class="missing">${v}</b>`:'0';
  modal('Letter monitoring',`<p class="info">Use this in the weekly staff review. Open, not sent, failed, awaiting and overdue show today’s position. The other columns count the dates you choose. You see only letters open to you.</p>
   <form class="filters" data-letters-monitor><label>From<input type="date" name="from" value="${esc(r.from)}" required></label><label>To<input type="date" name="to" value="${esc(r.to)}" required></label><button type="submit">Show</button></form>
   <h3>By person who prepared the letter</h3>${r.staff.length?table(['Person','Open','Issued','Not sent','Sent','Failed or uncertain','Awaiting a response','Overdue','Answered'],r.staff.map(x=>[esc(x.name||'Not recorded'),n(x.open_),n(x.issued),late(x.unsent),n(x.sent),late(x.failed),n(x.waiting),late(x.overdue),n(x.answered)])):empty('No letters in this period.')}
   <h3>By client</h3>${r.clients.length?table(['Client','Sent','Not sent','Failed or uncertain','Awaiting a response','Overdue','Answered','Average days to answer'],r.clients.map(x=>[esc(x.name),n(x.sent),late(x.unsent),late(x.failed),n(x.waiting),late(x.overdue),n(x.answered),esc(x.days??'')])):empty('No client letters in this period.')}`);
  const f=$('[data-letters-monitor]');if(f)f.onsubmit=e=>{e.preventDefault();e.stopPropagation();const v=new FormData(f);void monitoring(v.get('from'),v.get('to')).catch(x=>notice(x.message,true));};
 }
 // Sending settings, per firm ------------------------------------------------------------------------------------------------------------
 let sending=null;
 async function channels(){
  sending=await request({action:'correspondence_channels'});
  modal('Sending settings',`<p class="info">Nexus sends letters for a firm only after a Partner switches a channel on here. Until then staff send the letter themselves and record it.</p>${table(['Firm','Email','WhatsApp',''],d().firms.map(f=>{const c=sending.channels.find(x=>x.firm_id===f.firm_id)||{};return [esc(f.firm_code+' · '+f.legal_name),c.email_on?`On<small>${esc(c.email_from)}</small>`:'Off',c.whatsapp_on?`On<small>Templates approved ${esc(shortDate(c.templates_approved_on))}</small>`:'Off',button('olt-channel','Change',f.firm_id)];}))}
   <h3>WhatsApp message templates</h3><p>WhatsApp needs approved texts to start a conversation. In Meta’s WhatsApp Manager, create two templates in the Utility category, with these exact texts. Give the first one a document header.</p>
   <p><b>Letter as a document</b></p><p class="preserve-lines">${esc(sending.templates.document)}</p><p><b>Letter as a restricted link</b></p><p class="preserve-lines">${esc(sending.templates.link)}</p>`);
 }
 function channelForm(firm){
  const c=sending.channels.find(x=>x.firm_id===firm)||{},tick=(n,l,v)=>`<label class="full"><input type="checkbox" name="${n}"${v?' checked':''}>${esc(l)}</label>`;
  modal('Sending settings, '+firmName(firm),form(`<h3 class="full">Email</h3>${tick('email_on','Nexus may email this firm’s letters',c.email_on)}${field('email_from','Sending address',c.email_from||'','email','maxlength="200"')}${field('email_reply_to','Replies and bounced mail go to',c.email_reply_to||'','email','maxlength="200"')}
   <p class="muted full">The sending address must be set up with the email service, with SPF, DKIM and DMARC on its domain. Otherwise sending fails and Nexus says so.</p>
   <h3 class="full">WhatsApp</h3><p class="muted full">Every line below must be complete before WhatsApp can be switched on. Nexus also checks each recipient’s opt-in, and a reply of STOP is an opt-out for all the firms.</p>${tick('whatsapp_on','Nexus may send this firm’s letters by WhatsApp',c.whatsapp_on)}
   ${select('whatsapp_account_id','The firm’s WhatsApp account',sending.accounts.filter(x=>x.firm_id===firm).map(x=>[x.account_id,x.display_name]),c.whatsapp_account_id)}${field('help_phone','Phone number people can call with questions',c.help_phone||'','tel','maxlength="30"')}${field('document_template','Name of the document template',c.document_template||'','text','maxlength="512"')}${field('link_template','Name of the link template',c.link_template||'','text','maxlength="512"')}${field('template_language','Template language, as Meta shows it',c.template_language||'en','text','maxlength="10"')}${field('templates_approved_on','Meta approved them on',DAY(c.templates_approved_on),'date')}${field('template_purpose','Purpose of the templates',c.template_purpose||'','text','maxlength="300" placeholder="For example: tell clients that a letter was issued"')}${tick('confirm_texts','The texts at Meta are exactly the ones shown in Sending settings',c.whatsapp_on)}`,'Save'),
   f=>request({action:'correspondence_channel_save',firm_id:firm,...(c.revision?{revision:c.revision}:{}),...Object.fromEntries(f)}),()=>channels(),{refreshWorkspace:false,onBack:()=>channels(),backLabel:'Back to sending settings'});
 }

 // Directory --------------------------------------------------------------------------------------------------------------------------
 async function showDirectory(firm=ctx.firm()||directory?.firm||d().firms[0]?.firm_id){
  if(!firm)throw Error('Choose a firm first.');directory={firm,...await request({action:'correspondence_contacts',firm_id:firm})};
  modal('Third-party contacts',`<p class="info">Each firm keeps its own directory. A contact can be reused for another client's work, but that gives no access to other clients' letters. Letters already prepared keep the details they were written with.</p>
   <div class="actions letter-actions">${d().firms.length>1?d().firms.map(f=>button('olt-directory',f.firm_code,f.firm_id,f.firm_id===firm?'class="primary"':'')).join(''):''}${directory.can_edit?button('olt-contact','Add contact','','class="primary"')+button('olt-consent','WhatsApp opt-in or opt-out'):''}</div>
   ${directory.contacts.length?table(['Organisation','Contact','Reuse purpose / basis','Checked','WhatsApp',''],directory.contacts.map(c=>[`<b>${esc(c.organisation)}</b><small>${esc(c.category)}</small>`,`${esc(c.contact_name||'')}<small>${esc([c.designation,c.email,c.phone].filter(Boolean).join(' · '))}</small>`,`${esc(c.reuse_purpose)}<small>${esc(c.lawful_basis)}</small>`,`${esc(shortDate(c.verified_on))}<small class="${c.overdue?'missing':''}">${c.overdue?'Check overdue since':'Next check'} ${esc(shortDate(c.next_check_on))}</small>`,esc(c.whatsapp||''),directory.can_edit?button('olt-contact','Edit',c.directory_id)+button('olt-contact-check','Record check',c.directory_id)+button('olt-contact-archive','Archive',c.directory_id):''])):empty('No saved contacts for this firm.')}`);
 }
 const back=()=>showDirectory(directory.firm);
 function askDirectory(title,html,label,send){modal(title,form(html,label),send,back,{refreshWorkspace:false,onBack:back,backLabel:'Back to contacts'});}
 const saved=id=>{const c=directory?.contacts.find(x=>x.directory_id===id);if(!c)throw Error('Open the directory again.');return c;};
 function editContact(id){
  const c=id?saved(id):{};
  askDirectory(id?'Edit contact':'Add contact',select('category','Kind of organisation *',CATEGORIES,c.category)+field('organisation','Organisation *',c.organisation||'','text','required maxlength="200"')+field('contact_name','Contact name',c.contact_name||'','text','maxlength="160"')+field('designation','Designation',c.designation||'','text','maxlength="120"')+field('email','Official email',c.email||'','email','maxlength="200"')+field('phone','Phone or WhatsApp, with country code',c.phone||'','tel','maxlength="30"')+field('postal_address','Address',c.postal_address||'','text','maxlength="300"')+
   (id?'':select('client_id','Associated client (optional)',clientOptions(),''))+field('source','Where the details come from *',c.source||'','text','required maxlength="300"')+field('verified_on','Checked on *',DAY(c.verified_on)||today(),'date','required')+field('next_check_on','Next accuracy check (empty: in 12 months)',DAY(c.next_check_on),'date')+area('reuse_purpose','What will it be reused for? *',c.reuse_purpose||'',true)+select('lawful_basis','Lawful basis (Data Protection Act, section 30) *',BASES,c.lawful_basis)+field('notice_given','How the person was told (section 29) *',c.notice_given||'','text','required maxlength="500"')+field('notice_on','Told on *',DAY(c.notice_on),'date','required')+check('confirm_duplicate','Save anyway if a similar contact exists'),'Save contact',
   f=>request({action:'correspondence_contact_save',firm_id:directory.firm,...Object.fromEntries(f),...(id?{directory_id:id,revision:c.revision}:{})}));
  for(const n of ['category','lawful_basis'])$('#editForm').elements[n].required=true;
 }

 // Permissions ------------------------------------------------------------------------------------------------------------------------
 async function permissions(){
  const r=await request({action:'correspondence_permissions'}),again=()=>permissions();
  modal('Letter permissions',`<p class="info">Partners can already do everything here. Managers issue routine letters, and Supervisors review routine letters that a Partner does not sign. Give a named person anything more, for one firm.</p>
   ${r.permissions.length?table(['Person','Firm','May','Until','Reason',''],r.permissions.map(p=>[esc(p.full_name),esc(firmName(p.firm_id)),esc(p.permission),p.expires_on?esc(shortDate(p.expires_on))+(p.expired?'<small class="missing">Ended</small>':''):'No end date',esc(p.reason),button('olt-permission-end','End',p.permission_id)])):empty('No extra permissions have been given.')}
   <div class="actions letter-actions">${button('olt-permission-add','Give a permission','','class="primary"')}</div><h3>Evidence certificates</h3><p>${r.settings?.certificate_signatory_id?`<b>${esc(r.signatories.find(s=>s.staff_id===r.settings.certificate_signatory_id)?.full_name||'A person who is no longer active')}</b> is responsible for Nexus and signs certificates.`:'<span class="missing">Nobody is named yet, so certificates cannot be exported.</span>'}</p><div class="actions">${button('olt-signatory','Name the responsible person')}</div>`);
  return {r,again};
 }
 const askPermission=(title,html,label,send)=>modal(title,form(html,label),send,()=>permissions(),{refreshWorkspace:false,onBack:()=>permissions(),backLabel:'Back to permissions'});

 function download(x){const bytes=Uint8Array.from(atob(x.base64),ch=>ch.charCodeAt(0)),url=URL.createObjectURL(new Blob([bytes],{type:x.mime_type})),a=document.createElement('a');a.href=url;a.download=x.file_name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);}
 // The PNG carries the reference and the page address below the code, because Word users place the picture on the letterhead themselves.
 function downloadQr(l){
  const qr=qrcode(0,'M');qr.addData(l.verify_url);qr.make();const n=qr.getModuleCount(),cell=10,edge=4*cell,size=n*cell+2*edge,c=document.createElement('canvas');c.width=size;c.height=size+80;const g=c.getContext('2d');
  g.fillStyle='#fff';g.fillRect(0,0,c.width,c.height);g.fillStyle='#000';for(let y=0;y<n;y++)for(let x=0;x<n;x++)if(qr.isDark(y,x))g.fillRect(edge+x*cell,edge+y*cell,cell,cell);
  g.font='bold 26px Arial';g.textAlign='center';g.fillText(l.reference,size/2,size+15);g.font='18px Arial';g.fillText(l.verify_url.replace(/^https:\/\/|#.*$/g,''),size/2,size+45);
  const a=document.createElement('a');a.href=c.toDataURL('image/png');a.download=l.reference.replaceAll('/','_')+'_v'+l.version+'_QR.png';a.click();
 }

 async function handle(action,id){
  if(!String(action||'').startsWith('olt-'))return false;
  const l=shown?.letter;
  switch(action){
  case 'olt-view':state.view=id;state.page=0;refresh();break;
  case 'olt-page':{const n=Number(id);if(Number.isInteger(n)&&n>=0){state.page=n;refresh();}break;}
  case 'olt-retry':refresh();break;
  case 'olt-new':await edit();break;
  case 'olt-open':await open(id);break;
  case 'olt-edit':await edit(l);break;
  case 'olt-replace':await edit(l,true);break;
  case 'olt-qr':downloadQr(l);break;
  case 'olt-draft':download(await request({action:'correspondence_draft_pdf',letter_id:id}));break;
  case 'olt-file':download(await request({action:'correspondence_file',letter_id:id}));break;
  case 'olt-submit':
   if(!shown.reviewers.length)throw Error('Nobody else is available to review this letter. A Partner may proceed with a written reason.');
   ask('Send for review',`<p class="info full">The reviewer checks the recipient, the figures and the wording before the letter is signed.</p>${select('reviewer_id','Reviewer',shown.reviewers.map(r=>[r.staff_id,r.full_name]),'','Any authorised reviewer')}`,'Send for review',step('submit'),{success:'Sent for review.'});break;
  case 'olt-review':
   ask('Review '+l.reference,`<p class="info full"><b>${esc(l.subject)}</b> to ${esc(l.recipient_name)}. Check the recipient, the figures, the wording and the confidentiality class.</p><div class="preserve-lines full letter-body">${esc(l.body||'The text is on the Word letterhead. Ask for the draft before you approve.')}</div>${select('decision','Decision *',[['Approve','Approve for signature'],['Return','Return with a note']],'')}${area('note','Note (needed to return it)')}`,'Record review',step('review'),{success:'Review recorded.'});
   $('#editForm').elements.decision.required=true;$('#editForm').elements.decision.onchange=e=>{$('#editForm').elements.note.required=e.target.value==='Return';};break;
  case 'olt-waive':ask('Proceed without a second person',reason('Why is nobody else available?','Use this only when no Manager can review the letter. The register shows that no second person reviewed it, with your reason.'),'Proceed with this reason',step('waive_review'));break;
  case 'olt-return':ask('Return to draft',`<p class="info full">The letter can then be changed. It needs a new review and a new signed PDF.</p>${area('note','Note')}`,'Return to draft',step('return'));break;
  case 'olt-cancel':ask('Cancel '+l.reference,reason('Reason','The reference is not used again.'),'Cancel letter',step('cancel'));break;
  case 'olt-upload':
   ask('Upload signed PDF',`<p class="info full">Upload the exact PDF that will be sent, after signing. Nexus refuses files with scripts, attachments or a password. It does not run an antivirus, so upload only a file you made or scanned yourself.</p><label class="full">Signed PDF (up to 10 MB) *<input type="file" name="file" accept="application/pdf,.pdf" required></label>${field('signed_on','Signed on *',today(),'date','required')}${select('signing_method','How was it signed? *',[['Signed on paper','On paper, then scanned'],['Digital certificate','With a digital certificate']],'Signed on paper')}<div class="full" data-part="provider" hidden>${field('signature_provider','Certificate provider *','','text','maxlength="160"')}<p class="muted">Nexus checks that the signature covers the whole file. It does not check the certificate itself: open the PDF in a PDF reader for that.</p></div><label class="full"><input type="checkbox" name="check_reference" required>The reference and date on the PDF are ${esc(l.reference)} and ${esc(shortDate(l.letter_date))}</label><label class="full"><input type="checkbox" name="check_signature" required>${esc(nameOf(l.signatory_id))} signed it</label><label class="full"><input type="checkbox" name="check_qr" required>I scanned the QR, and the page showed this reference and “Draft”</label>`,'Upload',
    f=>{f.set('letter_id',l.letter_id);f.set('revision',l.revision);return request(f,{file:true,uploadKind:'official_letter'});},{success:'Signed PDF stored.'});
   {const el=$('#editForm').elements;el.signing_method.onchange=()=>{const yes=el.signing_method.value==='Digital certificate';$('#editForm [data-part="provider"]').hidden=!yes;el.signature_provider.required=yes;};}break;
  case 'olt-issue':ask('Issue '+l.reference,`<p class="info full">Issuing locks the stored PDF and makes the QR show “Issued”. A later change needs a new version. Nexus also prepares the evidence certificate.</p><label class="full"><input type="checkbox" name="confirm" required>I opened the signed PDF. It is complete, signed and addressed to the right recipient.</label>`,'Issue letter',step('issue'),{success:'Letter issued.'});break;
  case 'olt-withdraw':ask('Withdraw '+l.reference,reason('Reason','The public page will show that the firm withdrew this letter. The original stays stored. Tell the recipient yourself.'),'Withdraw letter',step('withdraw'),{success:'Letter withdrawn.'});break;
  case 'olt-hold':ask(l.legal_hold?'Lift legal hold':'Legal hold',`<label class="full">Reason *<textarea name="reason" required minlength="5" maxlength="500"></textarea></label>`,l.legal_hold?'Lift hold':'Set hold',step('hold',{hold:l.legal_hold?'off':'on'}));break;
  case 'olt-send':sendForm(l);break;
  case 'olt-link-close':ask('End restricted link','<p class="info full">The link stops working now. A copy the recipient already downloaded is not affected.</p>','End link',()=>request({action:'correspondence_link_close',letter_id:l.letter_id,link_id:id}),{success:'Link ended.'});break;
  case 'olt-copy-link':{const x=$('#letterLink');x.select();await navigator.clipboard.writeText(x.value);notice('Link copied.');break;}
  case 'olt-monitor':await monitoring();break;
  case 'olt-channels':await channels();break;
  case 'olt-channel':channelForm(id);break;
  case 'olt-delivery':{
   const x=shown.dispatches.find(y=>y.dispatch_id===id);if(!x)break;ask('Delivery status',`<p class="info full">Sending is not proof of delivery. Choose Delivered, Read or Acknowledged only with evidence.</p>${select('status','Status *',['Sent','Delivered','Read','Acknowledged','Failed','Unknown'],x.status)}${field('evidence','Evidence',x.evidence||'','text','maxlength="500" placeholder="For example: stamped copy, delivery note, reply"')}`,'Save',f=>request({action:'correspondence_dispatch_status',letter_id:l.letter_id,dispatch_id:id,revision:x.revision,...Object.fromEntries(f)}));$('#editForm').elements.status.required=true;break;}
  case 'olt-response':ask('Follow-up and response',field('followup_date','Follow-up date',DAY(l.followup_date),'date')+field('response_on','Response received on',DAY(l.response_on),'date')+area('response_note','Note',l.response_note||''),'Save',step('response'));break;
  case 'olt-certificate':
   ask('Evidence certificate',`<p class="info full">Nexus filled in this certificate when the letter was issued (Evidence Act, section 106B). It has no effect until the person responsible for Nexus has read it and signed it.</p>${select('fault','Was there a recorded fault in Nexus that affected this letter or its period? *',['None known','Recorded fault'],'')}${area('fault_note','Describe the fault, if any')}`,'Download certificate',async f=>{const x=await step('certificate')(f);download(x);return {};},{success:'Certificate downloaded.'});
   $('#editForm').elements.fault.required=true;break;
  case 'olt-directory':await showDirectory(id||undefined);break;
  case 'olt-contact':editContact(id);break;
  case 'olt-contact-check':{const c=saved(id);askDirectory('Record accuracy check',`<p class="info full">${esc([c.organisation,c.contact_name,c.email,c.phone].filter(Boolean).join(' · '))}</p>${field('verified_on','Checked on *',today(),'date','required')}${field('source','How it was checked *','','text','required maxlength="300"')}${field('next_check_on','Next check (empty: in 12 months)','','date')}`,'Record check',f=>request({action:'correspondence_contact_check',directory_id:id,revision:c.revision,...Object.fromEntries(f)}));break;}
  case 'olt-contact-archive':{const c=saved(id);askDirectory('Archive contact',`<p class="info full">${esc(c.organisation)} will no longer be offered for new letters. Existing letters do not change.</p>`,'Archive',()=>request({action:'correspondence_contact_archive',directory_id:id,revision:c.revision}));break;}
  case 'olt-consent':
   askDirectory('WhatsApp opt-in or opt-out',`<p class="info full">An opt-in names one firm. An opt-out, however it was received, stops WhatsApp from all the firms.</p>${field('phone','WhatsApp number with country code *','','tel','required maxlength="30" placeholder="254712345678"')}<p class="muted full">For a person whose number is hidden behind a username, use the ID shown when you send the letter, such as KE.1349.</p>${select('kind','Record *',[['Opt-in',`Opt-in for ${firmName(directory.firm)}`],['Opt-out','Opt-out, all firms']],'')}${field('method','How it was given *','','text','required maxlength="200"')}${field('given_on','Date *',today(),'date','required')}${field('evidence','Evidence *','','text','required maxlength="500" placeholder="For example: signed form, email of 3 May"')}`,'Save',f=>request({action:'correspondence_consent',firm_id:directory.firm,...Object.fromEntries(f)}));
   $('#editForm').elements.kind.required=true;break;
  case 'olt-permissions':await permissions();break;
  case 'olt-permission-add':{
   const r=await request({action:'correspondence_permissions'});askPermission('Give a permission',select('staff_id','Person *',r.staff.map(s=>[s.staff_id,s.full_name]),'')+select('firm_id','Firm *',d().firms.map(f=>[f.firm_id,f.firm_code+' · '+f.legal_name]),'')+select('permission','May *',r.options,'')+field('expires_on','Until (optional)','','date')+field('reason','Reason *','','text','required minlength="5" maxlength="500"'),'Give permission',f=>request({action:'correspondence_permission_add',...Object.fromEntries(f)}));
   for(const n of ['staff_id','firm_id','permission'])$('#editForm').elements[n].required=true;break;}
  case 'olt-permission-end':askPermission('End permission','<p class="info full">The person loses this permission now. Letters already issued or sent do not change.</p>','End permission',()=>request({action:'correspondence_permission_end',permission_id:id}));break;
  case 'olt-signatory':{
   const r=await request({action:'correspondence_permissions'});askPermission('Person responsible for Nexus',`<p class="info full">This Partner or Manager signs evidence certificates and must be able to say, truthfully, how Nexus is run.</p>${select('certificate_signatory_id','Person *',r.signatories.map(s=>[s.staff_id,s.full_name]),r.settings?.certificate_signatory_id)}`,'Save',f=>request({action:'correspondence_settings_save',revision:r.settings.revision,...Object.fromEntries(f)}));
   $('#editForm').elements.certificate_signatory_id.required=true;break;}
  default:return false;
  }
  return true;
 }
 function search(formElement){state.query=String(new FormData(formElement).get('query')||'').trim();state.page=0;refresh();}
 // A new letter to somebody chosen on another page.
 const compose=to=>edit({firm_id:to.firm_id||'',recipient_kind:KINDS.includes(to.recipient_kind)?to.recipient_kind:'Client',client_id:to.client_id||null,contact_id:to.contact_id||null,lead_id:to.lead_id||null,directory_id:to.directory_id||null,recipient_person:to.person||''});
 return {view,paint,handle,search,open,compose};
}
