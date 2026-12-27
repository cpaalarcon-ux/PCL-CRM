// One frame for every page: where you are, the title with its status, instructions behind one icon, one main button, a More menu, then the tabs.
// Instructions and extra actions use the browser's own disclosure element, so they work by keyboard and need no script to open.
// Overdue, blocked and error messages go in `alerts` and are always shown. They must never be put in `help`.
import {statusTone} from './staff-workspace-header.mjs';
const plain=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const attrs=(o={},esc)=>Object.entries(o).filter(([k,v])=>/^data-[a-z0-9-]+$/.test(k)&&v!=null).map(([k,v])=>` ${k}="${esc(v)}"`).join('');
const button=(b,cls,esc)=>`<button type="button"${cls?` class="${cls}"`:''}${attrs(b.data,esc)}${b.disabled?' disabled':''}>${esc(b.label)}</button>`;
export function pageTabs({label,tabs=[],active='',attribute='data-page-tab',panel='pagepane',data={},esc=plain}){
 if(tabs.length<2)return '';
 const on=tabs.some(t=>t.code===active)?active:tabs[0].code;
 return `<div class="pcl-tabs" role="tablist" aria-label="${esc(label)}">${tabs.map(t=>`<button type="button" role="tab" class="pcl-tab${t.code===on?' on':''}" aria-selected="${t.code===on}" aria-controls="${esc(panel)}" tabindex="${t.code===on?0:-1}" ${attribute}="${esc(t.code)}"${attrs(data,esc)}>${esc(t.label)}${Number(t.count)>0?` <span class="pcl-tab-count">${Number(t.count)}</span>`:''}</button>`).join('')}</div>`;
}
// moreHtml: buttons already drawn by another module.
// crumbs: [{label,data}] · status: text · help: {title,steps:[text],note} · primary: {label,data} · more: [{label,data}] · alerts: [{tone:'bad'|'wait',text}]
export function pageFrame({crumbs=[],title,status='',summary='',help=null,primary=null,more=[],moreHtml='',alerts=[],tabs=null,esc=plain}){
 const steps=help?.steps||[],trail=crumbs.map(c=>c.data?button(c,'page-crumb',esc):`<span>${esc(c.label)}</span>`).join('<span aria-hidden="true">/</span>');
 return `<section class="page-frame" aria-label="${esc(title)}">${trail?`<nav class="page-trail" aria-label="Where you are">${trail}</nav>`:''}`
  +`<div class="page-head"><h1>${esc(title)}</h1>${status?`<span class="status-badge tone-${statusTone(status)}">${esc(status)}</span>`:''}`
  +(steps.length||help?.note?`<details class="page-help"><summary aria-label="Instructions for ${esc(title)}" title="Instructions"><span aria-hidden="true">?</span></summary><div class="page-help-body"><h2>${esc(help.title||'How this page works')}</h2>${steps.length?`<ol>${steps.map(s=>`<li>${esc(s)}</li>`).join('')}</ol>`:''}${help.note?`<p>${esc(help.note)}</p>`:''}</div></details>`:'')
  +`<div class="page-actions">${primary?button(primary,'primary',esc):''}${more.length||moreHtml?`<details class="page-more"><summary>More</summary><div class="page-more-body">${more.map(b=>button(b,'',esc)).join('')}${moreHtml}</div></details>`:''}</div></div>`
  +(summary?`<p class="page-summary">${esc(summary)}</p>`:'')
  +alerts.map(a=>`<p class="page-alert ${a.tone==='bad'?'bad':'wait'}" role="${a.tone==='bad'?'alert':'status'}">${esc(a.text)}</p>`).join('')
  +(tabs?pageTabs({label:title,esc,...tabs}):'')+'</section>';
}
