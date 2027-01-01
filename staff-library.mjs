// Documents, Shared library (30 Dec 2026): find and read firm policies, guidance and restricted publications.
// A reader gets pictures of the pages, marked with the reader's staff number and the time. The PDF itself stays on the server
// unless a Partner gave this person permission to download it. The server checks access again for every page.
import {createListKit} from './staff-list-controls.mjs?v=1';
import {windowPages} from './staff-tool-pages.mjs?v=1&tp=1';
const VIEWS=[['read','Published'],['work','Being prepared'],['archived','Archived']],CATEGORIES=['Firm policies and procedures','Technical and professional guidance','Restricted internal publications'];
export const PAGE_SHAPE=[1190,1684];

export function createLibraryUI({ctx,button,table,area,check}){
 const {$,esc,request,modal,form,field,select,notice,shortDate,badge,empty,firmName}=ctx,page=ctx.page||windowPages(modal),d=()=>ctx.data();
 const leader=()=>['PARTNER','MANAGER'].includes(d().me.category_code),state={view:'read',sort:'category',size:25,page:0,query:'',category:''};let result=null,item=null,shown='',turn=0,stop=()=>{},desk=null;
 const time=v=>new Intl.DateTimeFormat('en-GB',{dateStyle:'medium',timeStyle:'short',timeZone:'Africa/Nairobi'}).format(new Date(v));
 // Preparing and publishing is its own file, read only when a Manager or Partner needs it.
 const publisher=async()=>desk??=(await import('./staff-library-publish.mjs?v=1')).createLibraryPublishUI({ctx,button,table,area,check,time,again,go,current:()=>item,version});

 function row(x){
  const notes=[x.upcoming&&x.status==='Published'?`Takes effect ${shortDate(x.effective_on)}`:'',x.review_overdue&&leader()&&x.status==='Published'?'Review overdue':'',x.legal_hold?'Legal hold':'',x.status==='Draft'&&x.return_note?'Returned with a note':''].filter(Boolean);
  return [`<b>${esc(x.title)}</b><small>${esc(x.description||'')}</small>${notes.map(n=>`<small class="missing">${esc(n)}</small>`).join('')}`,`${esc(x.category)}<small>${esc(x.classification)}</small>`,`${esc(x.version_label)}<small>From ${esc(shortDate(x.effective_on))}</small>`,
   `${esc(firmName(x.firm_id))}<small>${esc(x.owner||'')}</small>`,...(state.view==='read'?[]:[badge(state.view==='archived'?'Archived':x.status)]),button('slib-item',x.status==='In review'&&!x.mine?'Review':x.status==='Published'||x.status==='Superseded'?'Read':'Open',x.item_id)];
 }
 const kit=createListKit({list:'library',esc,person:()=>d().me.staff_id,modal,form,notice,canExport:leader,get:()=>state,set:change=>{Object.assign(state,change,{page:0});if(!leader())state.view='read';void list().catch(x=>notice(x.message,true));},move:to=>{state.page=Math.floor(to/state.size);void list().catch(x=>notice(x.message,true));},exportFile:()=>request({action:'library_list',...state,firm_id:ctx.firm()||null,export:true})});
 function draw(){
  const r=result;
  const body=page.draw('library','','Shared library',`<div data-library-list>${leader()?`<div class="actions subnav" aria-label="Library lists">${VIEWS.map(([k,l])=>button('slib-view',l+(k==='work'&&r.waiting?` (${r.waiting} to review)`:''),k,`aria-pressed="${k===r.view}" class="${k===r.view?'primary':''}"`)).join('')}</div>`:''}
   <form class="filters" data-library-search><label>Search the library<input type="search" name="query" value="${esc(r.query)}" maxlength="150" placeholder="Title or words in the description"></label>${select('category','Category',CATEGORIES,r.category,'All categories')}<button type="submit">Search</button></form>${kit.tools()}
   ${r.rows.length?table(['Document','Category','Version','Issued by',...(r.view==='read'?[]:['Status']),''],r.rows.map(row)):empty(r.query||r.category?'Nothing in the library matches.':r.view==='work'?'Nothing is being prepared.':r.view==='archived'?'Nothing is archived.':'Nothing has been published to you yet.')}
   ${kit.pages({offset:r.page*r.page_size,total:r.total,shown:r.rows.length})}</div>`,{
   primaryHtml:leader()?button('slib-new','Add document','','class="primary"'):'',
   help:{steps:['Open a document to read it here. Every page carries your staff number and the time.','A Manager or Partner adds a PDF and chooses who may read it. Another Manager or a Partner checks the pages and the readers, then publishes.','Client files and personal staff records do not belong here. Keep those in the client file and in People & Time.'],note:'Reading here and marking pages discourages copying. It cannot stop someone taking a photograph of the screen.'}});
  const f=body?.querySelector('[data-library-search]');if(f)f.onsubmit=e=>{e.preventDefault();e.stopPropagation();const v=new FormData(f);Object.assign(state,{query:String(v.get('query')||'').trim(),category:String(v.get('category')||''),page:0});void list().catch(x=>notice(x.message,true));};
 }
 async function list(){const mine=++turn,r=await request({action:'library_list',...state,firm_id:ctx.firm()||null});if(mine===turn){result=r;draw();}}
 function version(id=shown){const v=item?.versions.find(x=>x.version_id===id);if(!v)throw Error('Refresh the page and try again.');return v;}

 // One publication: what it is, its pages, and for the people who look after it, its versions and permissions.
 async function read(id){
  const mine=++turn,r=await request({action:'library_open',item_id:id});if(mine!==turn)return;
  const open=r.versions.find(v=>['Draft','In review'].includes(v.status));item=r;
  if(!r.versions.some(v=>v.version_id===shown))shown=r.current_version_id||open?.version_id||r.versions[0]?.version_id||'';
  if(!shown)throw Error('This publication has nothing to read.');
  const v=version(),i=r.item,me=d().me.staff_id,draft=v.status==='Draft'&&v.uploaded_by===me,ready=v.page_count&&v.pages_ready===v.page_count,partner=d().me.category_code==='PARTNER',live=v.status==='Published';
  const fact=(k,t)=>t?`<div><small>${esc(k)}</small><b>${t}</b></div>`:'';
  const steps=draft?button('slib-edit','Edit details',v.version_id)+button('slib-file',v.page_count?'Choose another PDF':'Choose the PDF',v.version_id,ready?'':'class="primary"')+(ready?button('slib-submit','Send for review',v.version_id,'class="primary"'):'')+button('slib-cancel','Cancel this version',v.version_id):
   v.status==='In review'?(leader()&&(v.uploaded_by!==me||partner)?button('slib-publish','Check readers and publish',v.version_id,'class="primary"')+button('slib-return','Return for changes',v.version_id):'')+(partner||v.uploaded_by===me?button('slib-cancel','Cancel this version',v.version_id):''):'';
  const says=draft?(v.return_note?`Returned: ${v.return_note}`:!v.page_count?'Next: choose the PDF.':!ready?`${v.pages_ready} of ${v.page_count} pages are ready. Choose the same PDF again to finish.`:'Check the pages below, then send for review.'):
   v.status==='In review'?(v.uploaded_by===me&&!partner?'Waiting for another Manager or a Partner.':'Read the pages below. Readers will see exactly these.'):v.status==='Superseded'&&v.version_id!==r.current_version_id?'This version has been replaced.':v.status==='Withdrawn'||v.status==='Cancelled'?`${v.status}: ${v.closed_reason||''}`:i.state==='Archived'?`Archived: ${i.state_reason||''}`:'';
  const more=r.manages?(!open&&i.state==='Active'?button('slib-next','Prepare a new version',i.item_id):'')+button('slib-history','Access record',i.item_id)+button('slib-owner','Change owner',i.item_id)+(partner&&live?button('slib-readers','Change readers',v.version_id):'')+(partner?button('slib-hold',i.legal_hold?'Lift legal hold':'Place legal hold',i.item_id):'')+
   (i.legal_hold?'':(live?button('slib-withdraw','Withdraw this version',v.version_id):'')+button('slib-archive',i.state==='Active'?'Archive':'Restore',i.item_id)):'';
  const body=page.draw('library-item',id,v.title,`<div data-library-item="${esc(id)}">${says?`<p class="info">${esc(says)}</p>`:''}${steps?`<div class="actions">${steps}</div>`:''}
   <div class="slib-facts">${fact('Category',esc(v.category))}${fact('Classification',esc(v.classification))}${fact('Version',esc(v.version_label)+' '+badge(v.status))}${fact('In effect from',esc(shortDate(v.effective_on)))}${fact('Review by',esc(shortDate(v.review_on)))}${fact('Issued by',esc(firmName(i.firm_id)))}${fact('Owner',esc(i.owner||''))}${v.approver?fact('Published by',esc(v.approver)+', '+esc(shortDate(v.published_at))):''}${i.legal_hold?fact('Legal hold',esc(i.legal_hold_reason||'')):''}</div>
   ${v.description?`<p>${esc(v.description)}</p>`:''}${v.change_note?`<p><b>What changed:</b> ${esc(v.change_note)}</p>`:''}${v.self_approved_reason?`<p class="muted">Published by the person who uploaded it: ${esc(v.self_approved_reason)}</p>`:''}
   ${ready?`<div class="slib-pages" data-library-pages aria-label="Pages of ${esc(v.title)}"></div>`:''}
   ${r.versions.length>1?`<h3>Versions</h3>${table(['Version','From','Status','Prepared by',''],r.versions.map(x=>[esc(x.version_label),esc(shortDate(x.effective_on)),badge(x.status),esc(x.uploader||''),x.version_id===v.version_id?'Shown above':button('slib-version','Show',x.version_id)]))}`:''}
   ${partner?`<h3>Permission to download or print</h3>${r.grants.length?table(['Person','May','Until','Reason',''],r.grants.map(g=>[esc(g.person),esc(g.permission),g.ended_at?`Ended ${esc(shortDate(g.ended_at))}`:g.expires_on?esc(shortDate(g.expires_on)):'No end date',`${esc(g.reason)}<small>${esc(g.granted_by_name||'')}</small>`,g.ended_at?'':button('slib-grant-end','End',g.grant_id)])):'<p class="muted">Nobody may download or print this.</p>'}<div class="actions">${button('slib-grant','Give permission',i.item_id)}</div>`:''}</div>`,{
   primaryHtml:(ready&&r.may.print?button('slib-print','Print',v.version_id):'')+(ready&&r.may.download?button('slib-download','Download PDF',v.version_id):''),moreHtml:more});
  if(body&&ready)pages(body.querySelector('[data-library-pages]'),v);
 }
 async function again(){if(item)await read(item.item.item_id);}

 const go=(id,ver)=>{if(item?.item.item_id===id)shown=ver;return handle('slib-item',id);};

 // Pages are asked for as they come near the screen, two at a time, and drawn on a canvas.
 async function picture(v,n,action='library_page'){return request({action,version_id:v.version_id,page_no:n},{blob:true});}
 async function paint(canvas,blob){const img=await createImageBitmap(blob);canvas.width=img.width;canvas.height=img.height;canvas.getContext('2d').drawImage(img,0,0);img.close?.();}
 function pages(host,v){
  stop();let live=true,busy=0;const wait=[],doc=host.ownerDocument;
  const figures=Array.from({length:v.page_count},(_,k)=>{const f=doc.createElement('figure'),c=doc.createElement('canvas'),t=doc.createElement('figcaption');[c.width,c.height]=PAGE_SHAPE;c.setAttribute('role','img');c.setAttribute('aria-label',`Page ${k+1} of ${v.page_count}`);t.textContent=`Page ${k+1} of ${v.page_count}`;f.dataset.page=k+1;f.append(c,t);return f;});
  host.replaceChildren(...figures);host.oncontextmenu=host.ondragstart=e=>e.preventDefault();
  const next=()=>{
   while(live&&busy<2&&wait.length){
    const f=wait.shift(),label=f.querySelector('figcaption'),n=Number(f.dataset.page);busy++;label.textContent=`Page ${n} of ${v.page_count}, loading…`;
    picture(v,n).then(b=>live&&host.isConnected?paint(f.querySelector('canvas'),b):null).then(()=>{f.dataset.state='ready';label.textContent=`Page ${n} of ${v.page_count}`;}).catch(e=>{
     f.dataset.state='failed';label.textContent=`Page ${n}: ${e.message||'could not be loaded.'} `;const b=doc.createElement('button');b.type='button';b.textContent='Try again';b.onclick=()=>ask(f);label.append(b);
    }).finally(()=>{busy--;next();});
   }
  };
  const ask=f=>{f.dataset.state='asked';wait.push(f);next();};
  const Watch=doc.defaultView?.IntersectionObserver;
  if(Watch){const w=new Watch(list=>{for(const x of list)if(x.isIntersecting){w.unobserve(x.target);ask(x.target);}},{rootMargin:'500px'});figures.forEach(f=>w.observe(f));stop=()=>{live=false;w.disconnect();};}
  else{figures.forEach(ask);stop=()=>{live=false;};}
 }
 async function print(v){
  modal('Print · '+v.title,`<div class="actions"><button type="button" class="primary" data-library-print disabled>Print</button></div><p role="status">Preparing ${v.page_count} pages…</p><div class="print-report slib-print"></div>`);
  const host=$('.slib-print'),doc=host.ownerDocument,go=doc.querySelector('[data-library-print]'),says=go.parentElement.nextElementSibling;
  for(let n=1;n<=v.page_count;n++){const c=doc.createElement('canvas');await paint(c,await picture(v,n,'library_print'));if(!host.isConnected)return;host.append(c);says.textContent=`${n} of ${v.page_count} pages ready.`;}
  go.disabled=false;go.onclick=()=>doc.defaultView.print();
 }
 async function handle(action,id){
  switch(action){
  case 'slib-open':if(await page.open('library'))await list();break;
  case 'slib-item':if(item?.item.item_id!==id)shown='';if(await page.open('library-item',id))await read(id);break;
  case 'slib-view':Object.assign(state,{view:VIEWS.some(([k])=>k===id)?id:'read',page:0});await list();break;
  case 'slib-version':shown=id;await again();break;
  case 'slib-print':await print(version(id));break;
  case 'slib-download':{const v=version(id),url=URL.createObjectURL(await request({action:'library_download',version_id:id},{blob:true})),a=document.createElement('a');a.href=url;a.download=v.file_name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);break;}
  default:await (await publisher()).handle(action,id);
  }
 }
 return {handle};
}
