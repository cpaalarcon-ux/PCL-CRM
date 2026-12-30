// Client details (30 Dec 2026): one page to see and update what is recorded about a client, in the order of the KRA iTax taxpayer profile.
// The left list moves between the parts. Part A is the iTax-style grid, typed and saved on the page. The other parts show the record and open the form
// that has always changed it, so every check, approval and right stays where it was. This file saves nothing.
export const PARTS=[['basic','A','Basic information'],['tax','B','Tax obligations'],['activities','C','Business activities'],['owners','D','Directors, partners and owners'],['contacts','E','Contact people'],['kyc','F','KYC and documents']];
const MONTHS=['January','February','March','April','May','June','July','August','September','October','November','December'];
const APPLIES={YES:'Confirmed',NO:'Does not apply'};

const table=(heads,rows,empty,esc)=>rows.length?`<div class="scroll"><table><thead><tr>${heads.map(h=>`<th scope="col">${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(r=>`<tr>${r.map(c=>`<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`:`<p class="empty">${esc(empty)}</p>`;

// g: client_glance. owners, contacts: one page of each register, or {error}. leader: the forms are for Managers and Partners.
export function partsHtml({id,g,owners,contacts,leader,esc,shortDate}){
 const text=v=>v?esc(v):'<span class="muted">Not recorded</span>';
 const update=(attrs,label)=>leader?`<button type="button" ${attrs} data-id="${esc(id)}">${esc(label)}</button>`:'';
 const people=(list,heads,row,empty)=>list.error?`<p class="page-alert wait" role="status">${esc(list.error)}</p>`:table(heads,list.rows.map(row),empty,esc)+(list.total>list.rows.length?`<p class="muted">Showing ${list.rows.length} of ${esc(list.total)}. The rest are under Know your client.</p>`:'');
 const kyc=g.kyc,ye=g.year_end;
 const body={
  tax:[update('data-suite="tax-profile"','Update tax profile'),table(['Obligation','Applies','Registered on iTax'],g.obligations.map(o=>[esc(o.obligation_code),esc(APPLIES[o.applicable]||'To confirm'),esc(o.registered===true||o.registered==='YES'?'Yes':o.registered===false||o.registered==='NO'?'No':'Not checked')]),'No tax obligation recorded yet.',esc)],
  activities:[update('data-v3="activity"','Update activities'),table(['Activity','Type of business','Income stream','From'],g.activities.map(a=>[esc(a.activity_name),esc(a.pack_code),text(a.income_stream),a.effective_from?esc(shortDate(a.effective_from)):text('')]),'No business activity recorded yet.',esc)
   +`<p>Year end: ${ye?`<b>${esc(MONTHS[ye.month-1])}</b>, confirmed on ${esc(shortDate(ye.confirmed_at))}`:g.client.year_end_month?`<b>${esc(MONTHS[g.client.year_end_month-1])}</b>, not confirmed yet`:text('')}</p>`],
  owners:[update('data-suite="compliance"','Update owners'),people(owners,['Name','KRA PIN','Association','Share'],o=>[esc(o.full_name),text(o.kra_pin),text(o.control_basis),esc(Number(o.ownership_percentage||0))+'%'],'No owner recorded yet.')],
  contacts:[update('data-suite="compliance"','Update contacts'),people(contacts,['Name','Position','Email','Phone'],c=>[esc(c.full_name),text(c.job_title),text(c.email_address),text(c.phone_number)],'No contact person recorded yet.')],
  kyc:[update('data-suite="compliance"','Update KYC'),table(['Check','Record'],[['KYC file',kyc?.verified?`Verified on ${esc(shortDate(kyc.verified_at))}`:kyc?'Started, not verified':'Not started'],['Risk rating',text(kyc?.risk_rating)],['PEP status',text(kyc?.pep_status)],['Next review',kyc?.review_due?esc(shortDate(kyc.review_due)):text('')]],'',esc)
   +'<div class="actions"><button type="button" data-cprofile-tab="documents">Open KYC documents</button></div>']
 };
 return PARTS.slice(1).map(([key,letter,label])=>`<section class="cd-part" id="cd-${key}" aria-labelledby="cd-h-${key}"><div class="cd-bar"><h3 id="cd-h-${key}" tabindex="-1">Section ${letter} : ${esc(label)}</h3>${body[key][0]}</div><div class="cd-body">${body[key][1]}</div></section>`).join('');
}

export function createClientDetailsUI(ctx,{mountGrid}){
 const {esc,request,shortDate}=ctx;
 const leader=()=>['PARTNER','MANAGER'].includes(ctx.data().me.category_code);
 // The registers check the person's rights on the server. One that cannot be read says so in its own part; the rest of the page still opens.
 const register=(client,section,name)=>request({action:'workspace_section',section,kind:'client_profile_page',register:name,client_id:client,page:0,query:'',options:false})
  .then(r=>r?.client_profile_page?.client_id===client&&Array.isArray(r.client_profile_page.rows)?r.client_profile_page:{error:'This list could not be read. Open it under Know your client.'},e=>({error:e.message||'This list could not be read.'}));
 const failed=(el,e)=>{if(el?.isConnected)el.innerHTML=`<p class="error" role="alert">${esc(e.message||'This part could not be loaded.')}</p>`;};
 async function paint(host,id){
  if(host.dataset.drawn===id)return;
  host.dataset.drawn=id;
  host.innerHTML=`<div class="cd-layout" data-unfolded><nav class="cd-list" aria-label="Parts of the client details">${PARTS.map(([key,letter,label],i)=>`<button type="button" data-cd-part="${key}"${i?'':' aria-current="true"'}><b>${letter}</b> ${esc(label)}</button>`).join('')}</nav>
   <div class="cd-main"><section class="cd-part" id="cd-basic" aria-labelledby="cd-h-basic"><h3 class="sr-only" id="cd-h-basic" tabindex="-1">Section A : Basic information</h3><div data-cd-grid><p class="muted" role="status">Loading…</p></div></section><div data-cd-rest><p class="muted" role="status">Loading…</p></div></div></div>`;
  const mark=key=>host.querySelectorAll('[data-cd-part]').forEach(x=>x.dataset.cdPart===key?x.setAttribute('aria-current','true'):x.removeAttribute('aria-current'));
  host.querySelectorAll('[data-cd-part]').forEach(b=>b.onclick=()=>{
   mark(b.dataset.cdPart);pressedAt=Date.now();
   const heading=host.querySelector('#cd-h-'+b.dataset.cdPart);if(!heading)return;
   heading.focus({preventScroll:true});host.querySelector('#cd-'+b.dataset.cdPart).scrollIntoView?.({block:'start'});
  });
  // The list follows the page as it is scrolled, except just after a part was chosen: the last part cannot always reach the top.
  let pressedAt=0;
  const follow=globalThis.IntersectionObserver&&new IntersectionObserver(seen=>{for(const x of seen)if(x.isIntersecting&&Date.now()-pressedAt>600)mark(x.target.id.slice(3));},{rootMargin:'-25% 0px -65% 0px'});
  const grid=host.querySelector('[data-cd-grid]'),rest=host.querySelector('[data-cd-rest]');
  const parts=async()=>{
   const [g,owners,contacts]=await Promise.all([request({action:'client_glance',client_id:id}),register(id,'kyc_detail_register','owners'),register(id,'contact_register','contacts')]);
   if(!rest.isConnected)return;
   rest.innerHTML=partsHtml({id,g,owners,contacts,leader:leader(),esc,shortDate});
   if(follow)host.querySelectorAll('.cd-part').forEach(part=>follow.observe(part));
  };
  await Promise.all([mountGrid(grid,id).catch(e=>failed(grid,e)),parts().catch(e=>failed(rest,e))]);
 }
 return {paint};
}
