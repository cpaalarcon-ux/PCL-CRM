// Shared library, for Managers and Partners: prepare a version, draw its pages, choose the readers, publish and look after it.
import {nameAndNumber} from './staff-numbers.mjs';
const CATEGORIES=['Firm policies and procedures','Technical and professional guidance','Restricted internal publications'],CLASSES=[['General','General: any member of staff may see it'],['Internal','Internal: for the people chosen below'],['Confidential','Confidential: a Partner publishes it']];
const ROLES=[['PARTNER','Partners'],['MANAGER','Managers'],['SUPERVISOR','Supervisors'],['ASSISTANT','Assistants'],['INTERN','Interns']];
const WIDTH=1190,TALL=2600,PIXELS=4e6;

// Each page is drawn here, in the publisher's browser, so what the reviewer approves is what readers will see. Scripts in a PDF never run.
export async function drawPages(bytes,each,{load=()=>import('./vendor/pdfjs-4.10.38/pdf.min.mjs'),doc=globalThis.document,base=import.meta.url}={}){
 const lib=await load();lib.GlobalWorkerOptions.workerSrc=new URL('./vendor/pdfjs-4.10.38/pdf.worker.min.mjs',base).href;
 const task=lib.getDocument({data:bytes,isEvalSupported:false,enableXfa:false,useSystemFonts:false,standardFontDataUrl:new URL('./vendor/pdfjs-4.10.38/standard_fonts/',base).href});
 try{
  const pdf=await task.promise;
  for(let n=1;n<=pdf.numPages;n++){
   const p=await pdf.getPage(n),one=p.getViewport({scale:1}),scale=Math.min(WIDTH/one.width,TALL/one.height,Math.sqrt(PIXELS/(one.width*one.height))),view=p.getViewport({scale}),c=doc.createElement('canvas');
   c.width=Math.floor(view.width);c.height=Math.floor(view.height);await p.render({canvasContext:c.getContext('2d'),viewport:view,background:'#ffffff'}).promise;
   const blob=await new Promise((ok,no)=>c.toBlob(b=>b?ok(b):no(Error('A page could not be drawn.')),'image/png'));await each(n,blob,pdf.numPages);p.cleanup();c.width=c.height=0;
  }
 }finally{await task.destroy();}
}

export function createLibraryPublishUI({ctx,button,table,area,check,time,again,go,current,version,draw=drawPages}){
 const {$,esc,request,modal,form,field,select,notice,shortDate,today,empty,firmName}=ctx,d=()=>ctx.data();let options=null;
 const load=async()=>options??=await request({action:'library_options'});
 const stay=(success,then=again)=>[async r=>{await then(r);},{refreshWorkspace:false,successMessage:success}];
 const plus=(day,years)=>{const x=new Date(day+'T00:00:00Z');x.setUTCFullYear(x.getUTCFullYear()+years);return x.toISOString().slice(0,10);};
 const people=list=>list.map(s=>[s.staff_id,nameAndNumber(s)]);
 const audienceOf=f=>f.getAll('aud').map(x=>{const [kind,value]=x.split('|');return value?{kind,value}:{kind};});

 function audienceHtml(chosen=[]){
  const has=new Set(chosen.map(x=>x.kind+'|'+(x.value||''))),box=(kind,value,label)=>`<label><input type="checkbox" name="aud" value="${esc(kind+(value?'|'+value:''))}"${has.has(kind+'|'+(value||''))?' checked':''}>${esc(label)}</label>`;
  const group=(kind,title,items)=>items.length?`<details${chosen.some(x=>x.kind===kind)?' open':''}><summary>${esc(title)}</summary><div class="slib-choices">${items.map(([v,l])=>box(kind,v,l)).join('')}</div></details>`:'';
  return `<fieldset class="full slib-audience"><legend>Who may read this *</legend>${box('All staff','','All staff of every firm')}${group('Firm','Everyone in a firm',options.firms.map(f=>[f.firm_id,f.firm_code+' · '+f.legal_name]))}${group('Role','A role in the issuing firm',ROLES)}${group('Team','A person and their team',people(options.people.filter(p=>p.has_team)))}${group('Person','Named people',people(options.people))}
   <div class="actions"><button type="button" data-readers>Show who can read it</button></div><div data-readers-list role="status"></div></fieldset>`;
 }
 const names=r=>r.total?`<p><b>${r.total} ${r.total===1?'person':'people'}</b> can read this: ${r.rows.map(x=>esc(nameAndNumber(x))).join(', ')}.</p>`:'<p class="missing">Nobody would be able to read this.</p>';
 function bindAudience(firm){
  const f=$('#editForm'),out=f.querySelector('[data-readers-list]');
  f.querySelector('[data-readers]').onclick=async()=>{const audience=audienceOf(new FormData(f));out.textContent='';if(!audience.length){out.textContent='Tick at least one group or person.';return;}const id=firm();if(!id){out.textContent='Choose the issuing firm first.';return;}try{out.innerHTML=names(await request({action:'library_recipients',firm_id:id,audience}));}catch(e){out.textContent=e.message;}};
  for(const x of f.querySelectorAll('[name="aud"]'))x.onchange=()=>{out.textContent='';};
 }
 // v: an existing draft; from: the version a new one follows; neither: a new publication.
 async function details({v=null,from=null}={}){
  await load();const x=v||from||{},item=v||from?current().item:null,rid=crypto.randomUUID(),me=d().me.staff_id,firm=item?.firm_id||ctx.firm()||(options.firms.length===1?options.firms[0].firm_id:'');
  modal(v?'Edit details':from?'New version of '+from.title:'Add document',form((item?'':select('firm_id','Issuing firm *',options.firms.map(f=>[f.firm_id,f.firm_code+' · '+f.legal_name]),firm))+(item?'':select('owner_id','Owner *',people(options.people.filter(p=>['PARTNER','MANAGER'].includes(p.category_code))),me))+
   field('title','Title *',x.title||'','text','required minlength="3" maxlength="200"')+select('category','Category *',CATEGORIES,x.category||'')+select('classification','Classification *',CLASSES,x.classification||'Internal')+field('version_label','Version *',v?v.version_label:from?'':'1.0','text','required maxlength="40" placeholder="For example: 1.0 or 2027"')+
   field('effective_on','In effect from *',v?v.effective_on:today(),'date','required')+field('review_on','Review by *',v?v.review_on:plus(today(),1),'date','required')+area('description','What it covers',x.description||'')+(from||x.change_note?area('change_note','What changed in this version',v?.change_note||''):'')+audienceHtml(x.audience)+
   check('no_personal_records','This is not a client record or a personal staff record',!!v),v?'Save details':'Save and choose the PDF'),
   f=>{const p=Object.fromEntries(f);delete p.aud;return request({action:'library_save',...p,no_personal_records:f.has('no_personal_records'),audience:audienceOf(f),...(v?{version_id:v.version_id,revision:v.revision}:{request_id:rid,...(from?{item_id:item.item_id}:{})})});},
   ...(v?stay('Details saved.'):[r=>{setTimeout(()=>void go(r.item_id,r.version_id).catch(e=>notice(e.message,true)),20);},// after this save has finished: a save in progress holds the page
   {refreshWorkspace:false,successMessage:'Draft saved. Now choose the PDF.'}]));
  const el=$('#editForm').elements;for(const n of ['firm_id','owner_id','category','classification'])if(el[n])el[n].required=true;el.no_personal_records.required=true;
  const restrict=()=>{if(el.category.value===CATEGORIES[2])el.classification.value='Confidential';};el.category.onchange=el.classification.onchange=restrict;bindAudience(()=>item?.firm_id||el.firm_id.value);
 }
 function choose(v){
  modal('Choose the PDF',form(`<p class="info full">Up to 10 MB and 300 pages, without a password. Nexus refuses files with scripts or attachments. This is not a virus scan, so use a PDF you trust. Keep this window open while the pages are prepared.</p>${field('file','PDF *','','file','accept="application/pdf,.pdf" required')}<p class="full" role="status" data-library-progress></p>`,'Upload and prepare pages'),
   async f=>{
    const file=f.get('file'),says=t=>{const el=$('[data-library-progress]');if(el)el.textContent=t;};if(!file?.size)throw Error('Choose a PDF.');if(file.size>10*1024*1024)throw Error('Choose a PDF of at most 10 MB.');
    const send=(fields)=>{const x=new FormData();for(const [k,val] of Object.entries({version_id:v.version_id,...fields}))x.set(k,val);return request(x,{file:true,uploadKind:'library'});};
    says('Checking the PDF…');const got=await send({file});
    await draw(new Uint8Array(await file.arrayBuffer()),async(n,blob,total)=>{
     if(total!==got.page_count)throw Error('The pages of this PDF could not be counted reliably. Print it to PDF again and upload the new file.');
     says(`Preparing page ${n} of ${total}…`);const part={part:'page',page_no:String(n),sha256:got.sha256,file:new File([blob],`page-${n}.png`,{type:'image/png'})};
     try{await send(part);}catch(e){if(e.status&&e.status<500)throw e;await send(part);}
    });return {};
   },...stay('The pages are ready. Read them, then send for review.'));
 }
 function reason(title,text,label,send,success,then,required=true){modal(title,form(`<p class="info full">${text}</p>${area('reason','Reason'+(required?' *':''),'',required)}`,label),f=>send(String(f.get('reason')||'')),...stay(success,then));}
 async function publish(v){
  const item=current().item,r=await request({action:'library_recipients',firm_id:item.firm_id,audience:v.audience}),own=v.uploaded_by===d().me.staff_id,live=current().versions.find(x=>x.status==='Published');
  modal('Publish '+v.title,form(`<div class="full">${names(r)}<p>Version ${esc(v.version_label)}, ${v.page_count} ${v.page_count===1?'page':'pages'}, in effect from ${esc(shortDate(v.effective_on))}.${live?` It replaces version ${esc(live.version_label)}.`:''} They can read it in Nexus. Nobody can download or print it until a Partner allows it.</p></div>`+
   check('checked','I read the pages and checked the readers')+(own?area('self_reason','You uploaded this yourself. Why is no other Manager or Partner publishing it? *','',true):''),'Publish'),f=>request({action:'library_publish',version_id:v.version_id,revision:v.revision,readers:r.total,...(own?{self_reason:f.get('self_reason')}:{})}),...stay('Published.'));
  const el=$('#editForm').elements;el.checked.required=true;if(!r.total)$('#editForm button[type=submit]').disabled=true;
 }
 async function history(id,page=0,pages=false){
  const r=await request({action:'library_history',item_id:id,page,pages}),say={Opened:'Opened',Page:'Read page',Downloaded:'Downloaded the PDF',Printed:'Opened for printing',Refused:'Refused'};
  modal('Access record',`<p class="muted">Who opened this publication. The record cannot be changed.</p><div class="actions"><button type="button" data-history-pages>${pages?'Hide single pages':'Show single pages'}</button></div>${r.rows.length?table(['When','Person','What','Version'],r.rows.map(x=>[esc(time(x.created_at)),esc(x.person),esc(say[x.action]+(x.action==='Page'?' '+x.page_no:'')+(x.detail?': '+x.detail:'')),esc(x.version_label)])):empty('Nobody has opened it yet.')}
   <div class="actions"><button type="button" data-history-newer${page?'':' disabled'}>Newer</button><button type="button" data-history-older${r.has_more?'':' disabled'}>Older</button></div>`);
  const go=(n,p=pages)=>()=>void history(id,n,p).catch(e=>notice(e.message,true));$('[data-history-pages]').onclick=go(0,!pages);$('[data-history-newer]').onclick=go(page-1);$('[data-history-older]').onclick=go(page+1);
 }
 async function handle(action,id){
  const i=current()?.item;
  switch(action){
  case 'slib-new':await details();break;
  case 'slib-next':{const c=current();await details({from:c.versions.find(x=>x.version_id===c.current_version_id)||c.versions[0]});break;}
  case 'slib-edit':await details({v:version(id)});break;
  case 'slib-file':choose(version(id));break;
  case 'slib-submit':{const v=version(id);await request({action:'library_submit',version_id:id,revision:v.revision});notice('Sent for review.');await again();break;}
  case 'slib-publish':await publish(version(id));break;
  case 'slib-return':{const v=version(id);reason('Return for changes','The person who uploaded it sees your note and can change the draft.','Return',note=>request({action:'library_return',version_id:id,revision:v.revision,note}),'Returned.');break;}
  case 'slib-cancel':{const v=version(id);reason('Cancel this version','The version is closed and kept in the record. Nothing is published.','Cancel version',r=>request({action:'library_cancel',version_id:id,revision:v.revision,reason:r}),'Version cancelled.');break;}
  case 'slib-withdraw':{const v=version(id);reason('Withdraw this version','Readers lose access at once. The version stays in the record.','Withdraw',r=>request({action:'library_withdraw',version_id:id,revision:v.revision,reason:r}),'Withdrawn.');break;}
  case 'slib-archive':{const back=i.state!=='Active';reason(back?'Restore':'Archive',back?'The people chosen for the published version can read it again.':'Readers lose access at once. Everything stays in the record.',back?'Restore':'Archive',r=>request({action:'library_archive',item_id:id,revision:i.revision,restore:back,reason:r}),back?'Restored.':'Archived.');break;}
  case 'slib-hold':reason(i.legal_hold?'Lift legal hold':'Place legal hold',i.legal_hold?'The publication can be archived or withdrawn again.':'Nobody can archive or withdraw the publication while the hold is in place.',i.legal_hold?'Lift hold':'Place hold',r=>request({action:'library_hold',item_id:id,revision:i.revision,hold:!i.legal_hold,reason:r}),i.legal_hold?'Hold lifted.':'Hold placed.');break;
  case 'slib-owner':await load();modal('Change owner',form(select('owner_id','Owner *',people(options.people.filter(p=>['PARTNER','MANAGER'].includes(p.category_code))),i.owner_id),'Save owner'),f=>request({action:'library_owner',item_id:id,revision:i.revision,owner_id:f.get('owner_id')}),...stay('Owner changed.'));$('#editForm').elements.owner_id.required=true;break;
  case 'slib-readers':{await load();const v=version(id);modal('Change readers',form(audienceHtml(v.audience),'Save readers'),f=>request({action:'library_readers',version_id:id,revision:v.revision,audience:audienceOf(f)}),...stay('Readers changed.'));bindAudience(()=>i.firm_id);break;}
  case 'slib-grant':await load();modal('Permission to download or print',form(`<p class="info full">Downloading gives this person the original PDF, without marks. A printed copy carries their staff number and the time.</p>`+select('staff_id','Person *',people(options.people))+select('permission','May *',['Download','Print'])+field('expires_on','Last day (leave empty for no end)','','date',`min="${today()}"`)+area('reason','Reason *','',true),'Give permission'),f=>request({action:'library_grant',item_id:id,...Object.fromEntries(f)}),...stay('Permission given.'));for(const n of ['staff_id','permission'])$('#editForm').elements[n].required=true;break;
  case 'slib-grant-end':await request({action:'library_grant_end',grant_id:id});notice('Permission ended.');await again();break;
  case 'slib-history':await history(id);break;
  }
 }
 return {handle};
}
