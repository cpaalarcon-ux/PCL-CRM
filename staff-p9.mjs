// P9 tax deduction cards: the KRA Appendix 2A columns A to O, one card per employee, from the confirmed payroll months of a year.
// Three views: the years, the check before sending, and one kept set (checking, release, downloads). The server (p9-actions.ts, p9-rules.mjs) owns every rule.
const defaultEsc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const kes=v=>v==null||v===''?'':Number(v).toLocaleString('en-KE',{minimumFractionDigits:2,maximumFractionDigits:2});
const MONTHS=['January','February','March','April','May','June','July','August','September','October','November','December'];
const monthName=k=>`${MONTHS[Number(String(k).slice(5,7))-1]||''} ${String(k).slice(0,4)}`;
const when=v=>v?new Intl.DateTimeFormat('en-GB',{day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23',timeZone:'Africa/Nairobi'}).format(new Date(v)):'';
const dueText=d=>d?new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(d+'T00:00:00Z')):'';
const TONE={'In review':'warn',Returned:'bad',Released:'good',Superseded:''};
export const statusText=s=>s.status==='In review'?'Waiting for a check':s.status==='Released'||s.status==='Superseded'?`${s.status}, version ${s.version}`:s.status;
export const P9_INTRO='A P9 card copies the KRA tax deduction card (Appendix 2A), columns A to O. It is built only from confirmed payroll months. A different Manager or Partner checks the cards before they are given out, and each released version is kept for five years.';
const table=(heads,rows,cls='')=>`<div class="scroll"><table${cls?` class="${cls}"`:''}><thead><tr>${heads.map(h=>`<th${h.startsWith('#')?' class="num"':''}>${h.replace(/^#/,'')}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`;
const btn=(act,label,data='',cls='')=>`<button type="button" data-p9="${act}"${cls?` class="${cls}"`:''} ${data}>${label}</button>`;

export function cardTable(card,columns,esc=defaultEsc){
 return table(['Month',...columns.map(c=>`#<span title="${esc(c.label)}">${esc(c.letter)}</span>`)],[...MONTHS.map((m,i)=>{const r=card.rows[i];return `<tr><td>${m}</td>${columns.map(c=>`<td class="num">${r?kes(r[c.letter]):''}</td>`).join('')}</tr>`;}),
  `<tr><th>Total</th>${columns.map(c=>`<th class="num">${['E1','E3'].includes(c.letter)?'':kes(card.totals[c.letter])}</th>`).join('')}</tr>`],'p9')
  +`<details class="p9-key"><summary>What the letters mean</summary><ul>${columns.map(c=>`<li><b>${esc(c.letter)}</b> ${esc(c.label)}</li>`).join('')}</ul></details><p><b>Total chargeable pay (Col. K):</b> ${kes(card.totals.K)} &nbsp; <b>Total tax (Col. O):</b> ${kes(card.totals.O)}</p>`;
}
const cardsTable=(rows,{esc,actions,changed})=>table(['Employee','KRA PIN','#Months','#Chargeable pay (K)','#Tax (O)',...(changed?['Since the last version']:[]),''],rows.map(e=>`<tr><td>${esc(e.name)}</td><td>${esc(e.pin)}</td><td class="num">${esc(e.months)}</td><td class="num">${kes(e.K)}</td><td class="num">${kes(e.O)}</td>${changed?`<td>${e.changed?'<span class="badge warn">Changed</span>':'Same'}</td>`:''}<td>${actions(e)}</td></tr>`));
const reconcile=(cards,noPin,payroll)=>`<p class="p9-sum">PAYE on the cards <b>${kes(cards)}</b> + PAYE of people with no PIN <b>${kes(noPin)}</b> = PAYE in the confirmed payrolls <b>${kes(payroll)}</b></p>`;
const p10Cell=(c,esc)=>c.p10?`<span class="badge ${c.p10==='Agrees'?'good':c.p10==='Differs'?'bad':''}">${esc(c.p10)}</span>`:'';
const noPinTable=(list,esc)=>table(['Person','Months','#Pay','#PAYE'],list.map(n=>`<tr><td>${esc(n.name)}${n.id_ending?`<small>ID ending ${esc(n.id_ending)}</small>`:''}${n.known_pin?'<small class="error">Has a PIN in the register or in another month. Their card leaves these months out: correct those payrolls.</small>':''}</td><td>${esc(n.months.map(m=>MONTHS[Number(m.slice(5,7))-1].slice(0,3)).join(', '))}</td><td class="num">${kes(n.gross)}</td><td class="num">${kes(n.paye)}</td></tr>`));

export function homeHtml(r,{esc=defaultEsc,can=()=>true}={}){
 const latest=y=>(r.sets||[]).find(s=>Number(s.tax_year)===y&&s.status==='In review')||(r.sets||[]).find(s=>Number(s.tax_year)===y&&s.status==='Released');
 const years=(r.years||[]).map(y=>{const s=latest(y.year);return `<tr><td>${esc(y.year)}</td><td class="num">${esc(y.confirmed_months)} of 12</td><td>${s?`<span class="badge ${TONE[s.status]}">${esc(statusText(s))}</span>`:'Not prepared'}</td><td>${!r.archived&&can('statutory_file_p9_prepare')?btn('check',`Check the ${esc(y.year)} cards`,`data-year="${esc(y.year)}"`,s?'':'primary'):''}</td></tr>`;});
 const sets=(r.sets||[]).map(s=>`<tr><td>${esc(s.tax_year)}</td><td><span class="badge ${TONE[s.status]||''}">${esc(statusText(s))}</span>${s.up_to_date===false?'<small class="error">The payroll changed since. A new version is needed.</small>':''}</td><td class="num">${esc(s.employee_count)}</td><td class="num">${kes(s.total_paye)}</td><td>${esc(s.prepared_by_name||'')}<small>${esc(when(s.prepared_at))}</small></td><td>${esc(s.reviewed_by_name||'')}<small>${esc(when(s.reviewed_at))}</small></td><td>${btn('open','Open',`data-id="${esc(s.set_id)}"`)}</td></tr>`);
 return `<p class="muted">${esc(P9_INTRO)}</p>${r.client_pin?'':'<p class="info" role="alert">This client has no KRA PIN on its record. The cards need it.</p>'}<h3>Years</h3>${years.length?table(['Year','#Confirmed months','Cards',''],years):'<p class="muted">No payroll month is confirmed for this client yet.</p>'}`
  +(sets.length?`<h3>Kept cards</h3>${table(['Year','Status','#Employees','#PAYE','Prepared by','Checked by',''],sets)}`:'')
  +((r.earlier||[]).length?`<p class="muted">Released before cards were kept: ${r.earlier.map(x=>`${esc(x.cards)} for ${esc(x.tax_year)}, last on ${esc(x.generated_at)}`).join('; ')}. Nexus has only their totals.</p>`:'');
}
export function checkHtml(x,{esc=defaultEsc,can=()=>true,reasons={},note='',why='',pin=''}={}){
 const one=(x.employees||[]).find(e=>e.pin===pin);
 if(one)return `<p>${btn('unshow','Back to all cards')}</p><h3>${esc(one.name)} · ${esc(one.pin)} · ${esc(x.year)}</h3>${cardTable(one,x.columns,esc)}${one.issues.length?`<ul class="error">${one.issues.map(i=>`<li>${esc(i)}</li>`).join('')}</ul>`:''}`;
 const missing=x.coverage.filter(c=>!/^Confirmed payroll/.test(c.status));
 const months=table(['Month','Payroll','#PAYE','P10 released in Nexus'],x.coverage.map(c=>`<tr><td>${esc(monthName(c.month))}</td><td>${/^Confirmed payroll/.test(c.status)?`Confirmed, ${esc(c.employees)} people`:`<label>No confirmed payroll. If none ran, say why<input type="text" data-p9-reason="${esc(c.month)}" maxlength="300" value="${esc(reasons[c.month]||'')}" placeholder="For example, the business opened in April"></label>`}</td><td class="num">${kes(c.paye)}</td><td>${p10Cell(c,esc)}</td></tr>`));
 const state=x.issues.length?`<div class="info error" role="alert"><b>Not ready. ${x.issues.length===1?'One thing needs':x.issues.length+' things need'} correcting:</b><ul>${x.issues.slice(0,40).map(i=>`<li>${esc(i)}</li>`).join('')}${x.issues.length>40?`<li>and ${x.issues.length-40} more</li>`:''}</ul></div>`:x.same_as_released?`<p class="info">These cards are the same as version ${esc(x.released_version)}, which is already released.</p>`:'<p><span class="badge good">Complete, and agrees with the payroll</span></p>';
 const send=x.ready&&!x.same_as_released&&!x.open_set_id&&can('statutory_file_p9_submit');
 return `<p>${btn('home','Back to the years')}</p><h3>Cards for ${esc(x.year)} · ${esc(x.client.name)}</h3>${x.open_set_id?`<p class="info">Cards for this year are already waiting for a check. ${btn('open','Open them',`data-id="${esc(x.open_set_id)}"`)}</p>`:''}${state}${reconcile(x.totals.paye,x.totals.paye_without_pin,x.totals.payroll_paye)}
  ${x.due_on?`<p>Each employee must have their ${esc(x.year)} card by <b>${esc(dueText(x.due_on))}</b>.</p>`:''}${x.look?.length?`<div class="info"><b>Look at these before you send the cards:</b><ul>${x.look.slice(0,40).map(i=>`<li>${esc(i)}</li>`).join('')}${x.look.length>40?`<li>and ${x.look.length-40} more</li>`:''}</ul></div>`:''}
  <h4>Months</h4>${months}${missing.length>1?`<p>${btn('same','Use the first reason for every blank month')}</p>`:''}
  ${x.no_pin.length?`<h4>People with no KRA PIN (${x.no_pin.length})</h4><p class="muted">KRA expects a card for every employee whose pay is taxed. These people cannot have one until their PIN is recorded.</p>${noPinTable(x.no_pin,esc)}<label class="full">Why they have no PIN, and what is being done *<textarea data-p9-field="note" maxlength="1000">${esc(note)}</textarea></label>`:''}
  ${x.employees.length?`<h4>Cards (${x.employees.length})</h4>${x.left_out?`<p class="info">${esc(x.left_out)} ${x.left_out===1?'person':'people'} in version ${esc(x.released_version)} ${x.left_out===1?'has':'have'} no card now.</p>`:''}${cardsTable(x.employees.map(e=>({name:e.name,pin:e.pin,months:e.months_on_payroll,K:e.totals.K,O:e.totals.O,changed:e.changed})),{esc,changed:!!x.released_version,actions:e=>btn('show','View card',`data-pin="${esc(e.pin)}"`)})}`:''}
  <details><summary>How the figures are read</summary><ul>${x.notes.map(n=>`<li>${esc(n)}</li>`).join('')}</ul></details>
  ${send&&x.released_version?`<label class="full">Why a new version is needed *<textarea data-p9-field="why" maxlength="500" placeholder="For example, the March payroll was amended">${esc(why)}</textarea></label>`:''}
  <div class="actions">${btn('recheck','Check again')}${send?btn('submit','Send for checking','','primary'):''}</div>`;
}
export function setHtml(s,{esc=defaultEsc,can=()=>true,pin='',progress='',typed={}}={}){
 const one=s.cards.find(c=>c.employee_pin===pin);
 if(one?.detail)return `<p>${btn('unshow','Back to all cards')}</p><h3>${esc(one.employee_name)} · ${esc(one.employee_pin)} · ${esc(s.tax_year)}</h3>${cardTable(one.detail,s.columns,esc)}`;
 const give=s.can_download&&s.status==='Released'&&s.up_to_date&&can('statutory_file_p9_download'),archive=['Released','Superseded'].includes(s.status)&&s.can_archive&&can('statutory_file_p9_download');
 const facts=[['Prepared by',`${esc(s.prepared_by_name||'')}, ${esc(when(s.prepared_at))}`],...(s.due_on?[['Employees must have them by',esc(dueText(s.due_on))]]:[]),...(s.reviewed_at?[[s.status==='Returned'?'Returned by':'Checked by',`${esc(s.reviewed_by_name||'')}, ${esc(when(s.reviewed_at))}`],['Note',esc(s.review_note||'')]]:[]),...(s.change_reason?[['Why a new version',esc(s.change_reason)]]:[]),...(s.keep_until?[['Kept until',esc(s.keep_until)]]:[])];
 const blank=(s.empty_months||[]);
 const review=s.can_review&&can('statutory_file_p9_release')?`<section class="card section-space" data-p9-review><h4>Check these cards</h4><p>Compare the cards with the payroll summaries and the P10s. When you release them, Nexus builds them again from the payroll and stops if anything changed.</p><label class="full">What you checked, or what must be corrected *<textarea data-p9-field="review" maxlength="1000">${esc(typed.review||'')}</textarea></label><label><input type="checkbox" data-p9-field="checked" ${typed.checked?'checked':''}> I compared the cards with the confirmed payroll and the P10.</label><div class="actions">${btn('release','Release the cards','','primary')}${btn('return','Return for correction')}</div></section>`
  :s.status==='In review'?`<p class="info">${s.mine?'You prepared these cards. A different Manager or Partner checks and releases them.':'A Manager or Partner who did not prepare these cards checks and releases them.'}</p>`:'';
 return `<p>${btn('home','Back to the years')}</p><h3>Cards for ${esc(s.tax_year)} · ${esc(s.client_name)} <span class="badge ${TONE[s.status]||''}">${esc(statusText(s))}</span></h3>
  ${s.up_to_date===false&&['Released','In review'].includes(s.status)?`<p class="info error" role="alert">The payroll changed after these cards were prepared. ${s.status==='Released'?'They can no longer be given out. Check the year again and release a new version.':'Return them, so they are prepared again.'}</p>`:''}
  <dl class="facts">${facts.map(([k,v])=>`<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>${reconcile(s.total_paye,s.paye_without_pin,s.payroll_paye)}${s.version_before?`<p class="muted">Version ${esc(s.version_before.version)} has ${esc(s.version_before.employee_count)} cards, PAYE ${kes(s.version_before.total_paye)}. Releasing this set replaces it.</p>`:''}${review}
  <h4>Cards (${s.cards.length})</h4>${cardsTable(s.cards.map(c=>({name:c.employee_name,pin:c.employee_pin,months:c.months_on_payroll,K:c.total_chargeable_pay,O:c.total_paye,changed:c.changed,id:c.card_id,cleared:c.cleared_at})),{esc,changed:s.version>1||!!s.version_before,actions:e=>e.cleared?'<span class="muted">Card cleared, totals kept</span>':btn('show','View card',`data-pin="${esc(e.pin)}"`)+(give?btn('employee','PDF for this employee',`data-id="${esc(e.id)}"`):'')})}
  ${give?`<section class="card section-space"><h4>File for the employer</h4><p>A ZIP with a PDF and a CSV for each employee. It holds every employee's pay, so give it only to the person at the client who handles payroll. Never send it to an employee.</p><label>Who at the client receives it *<input type="text" data-p9-field="given" maxlength="160" value="${esc(typed.given||'')}"></label><div class="actions">${btn('pack','Download the employer file','','primary')}</div></section>`:''}
  ${archive&&!give&&s.cards.some(c=>!c.cleared_at)?`<section class="card section-space"><h4>Archive copy</h4><p>These are not the current cards. An archive copy is for the firm's own evidence and is recorded.</p><label>Why it is needed *<input type="text" data-p9-field="given" maxlength="160" value="${esc(typed.given||'')}"></label><div class="actions">${btn('archive','Download the archive copy')}</div></section>`:''}
  <p role="status" data-p9-progress>${esc(progress)}</p>
  <details><summary>Months and people with no PIN</summary>${table(['Month','Payroll','#PAYE','P10 when prepared'],(s.coverage||[]).map(c=>`<tr><td>${esc(monthName(c.month))}</td><td>${esc(c.status)}${c.reason?`<small>${esc(c.reason)}</small>`:''}</td><td class="num">${kes(c.paye)}</td><td>${p10Cell(c,esc)}</td></tr>`))}${s.no_pin?.length?`${noPinTable(s.no_pin,esc)}<p>${esc(s.no_pin_note||'')}</p>`:'<p class="muted">Everyone paid has a KRA PIN.</p>'}</details>
  ${s.downloads?.length?`<details><summary>Who received them</summary>${table(['When','For','Given to','#Cards','By'],s.downloads.map(d=>`<tr><td>${esc(when(d.downloaded_at))}</td><td>${esc(d.purpose)}</td><td>${esc(d.given_to)}</td><td class="num">${esc(d.cards)}</td><td>${esc(d.by_name||'')}</td></tr>`))}</details>`:''}
  ${s.can_clear&&can('statutory_file_p9_clear')?`<section class="card section-space"><h4>Five years are over</h4><p>Clearing removes the pay on these cards for good. The totals, the version and the record of who released them stay.</p><label><input type="checkbox" data-p9-field="clear" ${typed.clear?'checked':''}> Clear the kept cards. This cannot be undone.</label><div class="actions">${btn('clear','Clear the cards')}</div></section>`:''}`;
}
// A ZIP with stored (uncompressed) entries: text or bytes. The files are small, so no compression keeps the module free of libraries.
const CRC=(()=>{const t=new Uint32Array(256);for(let n=0;n<256;n++){let c=n;for(let k=0;k<8;k++)c=c&1?0xEDB88320^(c>>>1):c>>>1;t[n]=c>>>0;}return t;})();
export const crc32=b=>{let c=0xFFFFFFFF;for(let i=0;i<b.length;i++)c=CRC[(c^b[i])&255]^(c>>>8);return (c^0xFFFFFFFF)>>>0;};
export function zipStore(files){
 const enc=new TextEncoder(),parts=[],central=[];let offset=0;
 const u16=n=>[n&255,(n>>>8)&255],u32=n=>[n&255,(n>>>8)&255,(n>>>16)&255,(n>>>24)&255];
 for(const f of files){
  const name=enc.encode(f.name),data=f.bytes||enc.encode(f.text),crc=crc32(data);
  const local=Uint8Array.from([0x50,0x4b,3,4,...u16(20),...u16(0x0800),...u16(0),...u16(0),...u16(0x21),...u32(crc),...u32(data.length),...u32(data.length),...u16(name.length),...u16(0)]);
  parts.push(local,name,data);
  central.push(Uint8Array.from([0x50,0x4b,1,2,...u16(20),...u16(20),...u16(0x0800),...u16(0),...u16(0),...u16(0x21),...u32(crc),...u32(data.length),...u32(data.length),...u16(name.length),...u16(0),...u16(0),...u16(0),...u16(0),...u32(0),...u32(offset)]),name);
  offset+=local.length+name.length+data.length;
 }
 const cdSize=central.reduce((n,p)=>n+p.length,0);
 const end=Uint8Array.from([0x50,0x4b,5,6,...u16(0),...u16(0),...u16(files.length),...u16(files.length),...u32(cdSize),...u32(offset),...u16(0)]);
 const all=[...parts,...central,end],out=new Uint8Array(all.reduce((n,p)=>n+p.length,0));let o=0;for(const p of all){out.set(p,o);o+=p.length;}
 return out;
}
const bytesOf=b64=>Uint8Array.from(atob(b64),c=>c.charCodeAt(0));
export function saveBlob(name,data,type,doc=globalThis.document){
 const url=URL.createObjectURL(new Blob([data],{type})),a=doc.createElement('a');a.href=url;a.download=name;doc.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
export function createP9UI({request,esc=defaultEsc,can=()=>true,notice=()=>{},save=saveBlob}={}){
 let el=null,pid='',view='home',home=null,check=null,set=null,year=0,pin='',busy=false,error='',progress='',reasons={},typed={};
 const opts=()=>({esc,can,pin,progress,typed,reasons,note:typed.note||'',why:typed.why||''});
 function draw(){
  if(!el)return;
  const body=view==='check'&&check?checkHtml(check,opts()):view==='set'&&set?setHtml(set,opts()):view==='home'&&home?homeHtml(home,{esc,can}):error?'':'<p class="muted" role="status">Loading…</p>';
  el.innerHTML=`${error?`<p class="error" role="alert">${esc(error)}</p>`:''}${body}`;
  if(busy)for(const b of el.querySelectorAll('button'))b.disabled=true;
 }
 const goHome=async()=>{view='home';home=null;check=null;set=null;pin='';typed={};progress='';draw();home=await request({action:'statutory_file_p9_read',project_id:pid});};
 const empty=()=>Object.entries(reasons).filter(([m,r])=>m.startsWith(String(year))&&String(r).trim()).map(([month,reason])=>({month,reason:String(reason).trim()}));
 const recheck=async()=>{check=await request({action:'statutory_file_p9_prepare',project_id:pid,year,empty_months:empty()});view='check';pin='';};
 const open=async id=>{set=await request({action:'statutory_file_p9_get',set_id:id});view='set';pin='';progress='';};
 async function fetchCards(ids,purpose,given,extra={}){
  const out=[];
  for(let i=0;i<ids.length;i+=20){if(ids.length>20){progress=`Preparing cards ${i+1} to ${Math.min(i+20,ids.length)} of ${ids.length}…`;const p=el?.querySelector('[data-p9-progress]');if(p)p.textContent=progress;}
   out.push(...(await request({action:'statutory_file_p9_download',set_id:set.set_id,card_ids:ids.slice(i,i+20),purpose,given_to:given,...extra})).files);}
  progress='';return out;
 }
 async function pack(purpose){
  const given=String(typed.given||'').trim();if(given.length<3)throw Error(purpose==='Archive copy'?'Say why the archive copy is needed.':'Name the person at the client who receives the file.');
  const files=await fetchCards(set.cards.filter(c=>!c.cleared_at).map(c=>c.card_id),purpose,given);
  save(`P9_${set.tax_year}_v${set.version}${purpose==='Archive copy'?'_archive':''}.zip`,zipStore(files.map(f=>({name:f.name,...(f.base64?{bytes:bytesOf(f.base64)}:{text:f.text})}))),'application/zip');
  typed={};await open(set.set_id);notice('Downloaded. The download is recorded.');
 }
 const acts={
  home:goHome,
  async check(b){year=Number(b.dataset.year);reasons={};typed={};await recheck();},
  recheck,async open(b){typed={};await open(b.dataset.id);},
  show(b){pin=b.dataset.pin;},unshow(){pin='';},
  async same(){const first=check.coverage.find(c=>String(reasons[c.month]||'').trim()&&!/^Confirmed payroll/.test(c.status));if(!first)throw Error('Write the reason for one blank month first.');for(const c of check.coverage)if(!/^Confirmed payroll/.test(c.status))reasons[c.month]=reasons[first.month];await recheck();},
  async submit(){const r=await request({action:'statutory_file_p9_submit',project_id:pid,year,empty_months:empty(),no_pin_note:typed.note||'',change_reason:typed.why||''});typed={};await open(r.set_id);notice('Sent for checking. A different Manager or Partner releases the cards.');},
  async release(){const r=await request({action:'statutory_file_p9_release',set_id:set.set_id,revision:String(set.revision),note:typed.review||'',checked:!!typed.checked});typed={};await open(set.set_id);notice(`Version ${r.version} released. It is kept until ${r.keep_until}.`);},
  async return(){await request({action:'statutory_file_p9_return',set_id:set.set_id,revision:String(set.revision),note:typed.review||''});typed={};await open(set.set_id);notice('Returned for correction.');},
  async employee(b){const [f]=await fetchCards([b.dataset.id],'One employee','',{pdf_only:true});save(f.name,bytesOf(f.base64),'application/pdf');await open(set.set_id);notice('Downloaded this employee\'s card. The download is recorded.');},
  pack:()=>pack('Employer file'),archive:()=>pack('Archive copy'),
  async clear(){const r=await request({action:'statutory_file_p9_clear',set_id:set.set_id,revision:String(set.revision),confirm:!!typed.clear});typed={};await open(set.set_id);notice(`${r.cleared} kept cards cleared.`);}
 };
 async function run(fn){if(busy)return;busy=true;error='';for(const b of el?.querySelectorAll('button')||[])b.disabled=true;try{await fn();}catch(e){error=e?.message||'That did not work.';}finally{busy=false;progress='';draw();if(error)el?.querySelector('[role=alert]')?.scrollIntoView?.({block:'nearest'});}}
 function mount(node,projectId,start=null){
  if(node!==el){el=node;
   node.addEventListener('click',e=>{const b=e.target.closest('[data-p9]');if(!b||!node.contains(b))return;e.stopPropagation();void run(()=>acts[b.dataset.p9]?.(b));});
   node.addEventListener('input',e=>{const t=e.target;if(t.dataset.p9Reason)reasons[t.dataset.p9Reason]=t.value;else if(t.dataset.p9Field)typed[t.dataset.p9Field]=t.type==='checkbox'?t.checked:t.value;});}
  if(projectId!==pid||start){pid=projectId;reasons={};typed={};void run(()=>start?.set_id?open(start.set_id):goHome());draw();}
  else draw();
 }
 return {mount,state:()=>({view,pid,busy})};
}
