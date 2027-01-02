// The top menu (30 Dec 2026): Home and the four headings of SIDEBAR_SECTIONS across the top, each opening the list of its pages, as on the KRA portal.
// The left menu then shows only the heading that is open. Under 769px the top menu is hidden and the drawer holds every heading, as before.
// This file only draws and opens lists; each link is a button or address the workspace already handles.
// The staff number (the PCL number used to sign in) is the only thing the pages show about who is signed in; no name or category.
export const staffNumber=me=>String(me?.login_id||'').toUpperCase();
export const staffNumberHtml=(me,esc)=>staffNumber(me)?`<span class="staff-number"><span class="sr-only">Signed in with staff number </span>${esc(staffNumber(me))}</span>`:'';
// One account menu: installing Nexus, signing out, and how long a session lasts. `signOut` is the attribute of the sign-out button.
export const accountMenuHtml=signOut=>`<details class="page-more account-menu"><summary>Account</summary><div class="page-more-body"><button type="button" data-install-app hidden>Install Nexus on this device</button><button type="button" ${signOut}>Sign out</button><p class="muted">Times are in East Africa Time. A session ends after 30 minutes without activity.</p></div></details>`;
export function topMenuHtml(home,sections,{esc,me}){
 const link=x=>`<li${x.under?' class="top-nested"':''}>${x.html}</li>`;
 return `<span class="top-brand"><img src="assets/pcl-nexus-icon-128.png" width="30" height="30" alt=""><b>PCL Nexus</b></span>${home}${sections.filter(s=>s.links.length).map((s,i)=>
  `<div class="top-group"><button type="button" class="top-item" data-top-menu="${i}" aria-expanded="false" aria-controls="top-list-${i}"${s.current?' aria-current="true"':''}>${esc(s.title)}${s.badge||''}<span class="top-caret" aria-hidden="true">▾</span></button><ul class="top-list" id="top-list-${i}" aria-label="${esc(s.title)}" hidden>${s.links.map(link).join('')}</ul></div>`).join('')}${staffNumberHtml(me,esc)}`;
}
const buttons=nav=>[...nav.querySelectorAll('[data-top-menu]')],listOf=(nav,b)=>nav.querySelector('#'+b.getAttribute('aria-controls'));
export function closeTopMenu(nav,except=null){
 for(const b of nav?buttons(nav):[])if(b!==except){b.setAttribute('aria-expanded','false');listOf(nav,b).hidden=true;}
}
function open(nav,b){closeTopMenu(nav,b);b.setAttribute('aria-expanded','true');listOf(nav,b).hidden=false;}
// Drawing the menu again leaves an open list open, so a count that arrives late does not close it under the pointer.
export function paintTopMenu(nav,html){
 if(!nav||nav.dataset.drawn===html)return;
 const was=buttons(nav).find(b=>b.getAttribute('aria-expanded')==='true')?.dataset.topMenu,focused=nav.contains(nav.ownerDocument.activeElement)?nav.ownerDocument.activeElement.dataset.topMenu:undefined;
 nav.innerHTML=html;nav.dataset.drawn=html;
 const same=k=>buttons(nav).find(b=>b.dataset.topMenu===k);
 if(was!==undefined&&same(was))open(nav,same(was));
 if(focused!==undefined)same(focused)?.focus();
}
export function bindTopMenu(nav){
 if(!nav||nav.dataset.bound)return;
 nav.dataset.bound='1';
 const doc=nav.ownerDocument;let slid=null;
 doc.addEventListener('click',e=>{
  const b=e.target.closest?.('[data-top-menu]');
  if(!b||!nav.contains(b)){closeTopMenu(nav);return;}
  if(b.getAttribute('aria-expanded')==='true'&&slid!==b)closeTopMenu(nav);else open(nav,b);
  slid=null;
 });
 // With one list open, moving along the headings opens the next, without another press. A press on a heading just opened that way keeps it open.
 nav.addEventListener('pointerover',e=>{
  const b=e.target.closest('[data-top-menu]');
  if(b&&e.pointerType==='mouse'&&buttons(nav).some(x=>x!==b&&x.getAttribute('aria-expanded')==='true')){open(nav,b);slid=b;}
 });
 nav.addEventListener('focusout',e=>{if(e.relatedTarget&&!nav.contains(e.relatedTarget))closeTopMenu(nav);});
 nav.addEventListener('keydown',e=>{
  const heads=[...nav.querySelectorAll('.top-item')],head=e.target.closest('.top-item'),group=e.target.closest('.top-group'),b=group?.querySelector('[data-top-menu]');
  const items=group?[...group.querySelectorAll('.top-list a,.top-list button')]:[],at=items.indexOf(e.target);
  if(e.key==='Escape'&&b&&b.getAttribute('aria-expanded')==='true'){e.stopPropagation();closeTopMenu(nav);b.focus();}
  else if(e.key==='ArrowDown'&&b){e.preventDefault();if(at<0)open(nav,b);items[(at+1)%items.length]?.focus();}
  else if(e.key==='ArrowUp'&&at>=0){e.preventDefault();(at?items[at-1]:b).focus();}
  else if((e.key==='ArrowRight'||e.key==='ArrowLeft')&&(head||group)){
   e.preventDefault();const from=heads.indexOf(head||b),to=heads[(from+(e.key==='ArrowRight'?1:heads.length-1))%heads.length];closeTopMenu(nav);to.focus();
  }
 });
}
// The left menu can be folded to a strip of icons, so a list gets the full width. The choice stays in this browser, for this person. Until they choose, a narrow window (`narrow`) starts folded.
const RAIL_KEY='pcl-staff-nav-rail-v1:';
export function readRail(storage,staffId,narrow=false){try{const kept=storage?.getItem(RAIL_KEY+staffId);return kept==='1'||(!kept&&narrow);}catch{return narrow;}}
export function writeRail(storage,staffId,on){try{storage?.setItem(RAIL_KEY+staffId,on?'1':'0');}catch{/* The choice then lasts until the page closes. */}}
export const railButtonHtml=on=>`<button type="button" class="side-fold" data-nav-rail aria-expanded="${!on}" aria-controls="sideNav" aria-label="${on?'Open':'Fold'} the left menu" title="${on?'Open':'Fold'} the left menu"><span aria-hidden="true">${on?'»':'«'}</span></button>`;
// The strip under the tools that names the client whose record is open. A part that is not recorded, or that this person may not see, is left out.
const MONTHS=['January','February','March','April','May','June','July','August','September','October','November','December'];
export function clientStripHtml(c,{esc,structure=''}){
 if(!c)return '';
 const year=c.year_end_month&&c.year_end_day?`${c.year_end_day} ${MONTHS[c.year_end_month-1]}`:'';
 return [['Client',c.company_name],['KRA PIN',c.kra_pin],['Type',structure],['Year end',year]].filter(([,v])=>v).map(([k,v])=>`<span><b>${k}:</b> ${esc(v)}</span>`).join('');
}
