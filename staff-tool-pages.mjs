// Tool pages: screens that used to open as pop-up windows, drawn in the page area with their own address (see TOOL_PAGES in staff-nav.mjs).
// A module asks open(key) before it reads. True means "draw it here"; otherwise the address has changed and the page itself asks again.
// What a module drew stays in place while the workspace refreshes around it, so nothing is read (or logged as opened) a second time.
import {pageFrame} from './staff-page-frame.mjs?v=20261227-r3';
import {TOOL_PAGES,toolPageHash} from './staff-nav.mjs?v=20261211-people-v1&codes=1&tp=1';
import {safeReturnHash} from './staff-return-state.mjs?v=20261119-nav-v1&tp=1';
// The same place without the Back address it carried, and only when it is a place Back may lead to.
export function plainPlace(hash){
 const params=new URLSearchParams(String(hash||'').replace(/^#/,''));params.delete('returnTo');
 if(!params.has('view'))for(const key of [...params.keys()].slice(1))params.delete(key);
 return safeReturnHash(String(params));
}
// For a module used without pages (a test, or a person whose sections do not hold the page): the screen is a window, as before.
export const windowPages=modal=>({open:()=>true,draw:(key,item,title,html,{primaryHtml='',moreHtml='',note=''}={})=>{modal(title,`${note?`<p class="info full">${note}</p>`:''}${primaryHtml||moreHtml?`<div class="actions full">${primaryHtml}${moreHtml}</div>`:''}${html}`,null,null,{refreshWorkspace:false});return globalThis.document?.querySelector('#editorBody')||null;}});
export function createToolPages({esc,modal,role,route,hash,canOpen,move,run,onTitle=()=>{},doc=globalThis.document}){
 const host=()=>doc.querySelector('#toolPage'),fallback=windowPages(modal);
 const showing=(key,item)=>{const r=route(),el=host();return !!el&&r.page===key&&(r.item||'')===item&&el.dataset.toolPage===address(r);};
 const address=r=>`${r.page}|${r.item||''}`;
 const allowed=key=>!!toolPageHash(key,{role:role(),canOpen,item:'x'});
 let title='';
 async function open(key,item=''){
  item=String(item||'');
  if(!allowed(key)||showing(key,item))return true;
  const from=route(),parent=TOOL_PAGES[key].parent;
  const deeper=['clientfile','task'].includes(from.view)||from.view==='projects'&&from.id||from.page&&from.page!==parent&&TOOL_PAGES[from.page].item;
  await move(toolPageHash(key,{role:role(),canOpen,item,from:from.view,returnTo:deeper?plainPlace(hash()):''}));
  return false;
 }
 // help: {steps,note} goes behind the page's instructions icon. note: a line that must stay in view.
 function draw(key,item,name,html,{primaryHtml='',moreHtml='',help=null,note='',countHtml=''}={}){
  item=String(item||'');
  if(!allowed(key))return fallback.draw(key,item,name,html,{primaryHtml,moreHtml,note});
  if(!showing(key,item))return null;
  const el=host();
  el.dataset.state='ready';title=name;
  el.innerHTML=pageFrame({title:name,titleId:'toolPageTitle',primaryHtml,moreHtml,help,countHtml,esc})+`<div class="tool-page-body">${note?`<p class="info">${note}</p>`:''}${html}</div>`;
  onTitle();
  return el.querySelector('.tool-page-body');
 }
 function fail(el,message){
  el.dataset.state='failed';
  el.innerHTML=pageFrame({title:TOOL_PAGES[route().page].title,esc,alerts:[{tone:'bad',text:message}]})+'<div class="actions"><button type="button" data-tool-retry>Try again</button></div>';
  el.querySelector('[data-tool-retry]').onclick=()=>{delete el.dataset.state;paint();};
 }
 function paint(){
  const el=host(),r=route();
  if(!el||el.dataset.state||!r.page)return;
  el.dataset.state='loading';title='';
  if(!allowed(r.page)){fail(el,'This page is not available to your account.');return;}
  const spec=TOOL_PAGES[r.page];
  void Promise.resolve().then(()=>run(spec.open[0],spec.open[1],r.item||'')).catch(error=>{if(el.isConnected&&el.dataset.state==='loading')fail(el,error?.message||'This page could not be loaded.');});
 }
 const shell=r=>`<section class="card tool-page" id="toolPage" data-unfolded data-tool-page="${esc(address(r))}">${pageFrame({title:TOOL_PAGES[r.page].title,esc})}<p role="status" class="muted">Loading…</p></section>`;
 return {open,draw,paint,shell,title:()=>title||TOOL_PAGES[route().page]?.title||''};
}
