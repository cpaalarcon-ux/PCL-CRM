// The tax review window in five tabs, so a reviewer opens one part at a time instead of scrolling one long page.
// Every part stays in the window: a tab only shows or hides it, and nothing is loaded again when a tab is opened.
import {pageTabs} from './staff-page-frame.mjs?v=20261227-r3';
export const REVIEW_TABS=Object.freeze([['summary','Summary'],['position','Calculated position'],['schedules','Schedules & credits'],['rows','Source rows'],['findings','Findings']]);
export const normaliseReviewTab=tab=>REVIEW_TABS.some(([code])=>code===tab)?tab:'summary';
// panels: {summary:html,…} · counts: {rows:n,findings:n}
export function reviewTabsHtml({panels={},counts={},active='summary',esc}){
 const on=normaliseReviewTab(active);
 return pageTabs({label:'Review sections',tabs:REVIEW_TABS.map(([code,label])=>({code,label,count:counts[code]})),active:on,attribute:'data-review-tab',panel:'reviewPanels',esc})
  +`<div id="reviewPanels">${REVIEW_TABS.map(([code,label])=>`<section class="review-panel" role="tabpanel" aria-label="${esc(label)}" data-review-panel="${code}"${code===on?'':' hidden'}>${panels[code]||'<p class="muted">Nothing to show here for this period.</p>'}</section>`).join('')}</div>`;
}
export function bindReviewTabs(root,onChange=()=>{}){
 const tabs=[...root.querySelectorAll('[data-review-tab]')],panels=[...root.querySelectorAll('[data-review-panel]')];
 const show=tab=>{
  for(const b of tabs){const on=b.dataset.reviewTab===tab;b.classList.toggle('on',on);b.setAttribute('aria-selected',String(on));b.tabIndex=on?0:-1;}
  for(const p of panels)p.hidden=p.dataset.reviewPanel!==tab;
  onChange(tab);
 };
 tabs.forEach((b,i)=>{
  b.onclick=()=>show(b.dataset.reviewTab);
  b.onkeydown=e=>{
   const to=e.key==='ArrowRight'?(i+1)%tabs.length:e.key==='ArrowLeft'?(i-1+tabs.length)%tabs.length:e.key==='Home'?0:e.key==='End'?tabs.length-1:-1;
   if(to<0)return;e.preventDefault();tabs[to].focus();tabs[to].click();
  };
 });
}
// The bar belongs to the rows it acts on. It is drawn only when at least one row on the page can be ticked.
export const rowBarHtml=(count,action)=>count?`<div class="actions import-bulk-actions"><label class="inline"><input type="checkbox" id="taxPickAll"> Select all ${count} row${count===1?'':'s'} on this page</label><span id="taxPickCount" role="status">0 selected</span>${action}</div>`:'';
