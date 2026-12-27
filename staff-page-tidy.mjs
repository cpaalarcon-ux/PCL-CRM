// Clean pages (release 3): long instructions sit behind the same "?" icon beside a section's title, so the work comes first. Nothing is deleted.
// Only fixed guidance directly under a title is folded. Anything that reports a state (overdue, blocked, missing, an error, a count) or holds a control stays in view.
const STATE=/overdue|blocked|held|hold|missing|failed|error|could not|not available|unavailable|waiting|expire|no longer|draft:|nothing|not yet|loading|staging|do not file|warning|deleted?|permanent|\d/i;
export function isGuidance(p){
 return p.matches('p.muted,p.info')&&!p.matches('[id],[role],[aria-live],.missing,.warn,.bad,.error,.warning')&&![...p.attributes].some(a=>a.name.startsWith('data-'))
  &&!p.querySelector('button,a,input,select,output,strong,.badge')&&p.textContent.trim().length>=90&&!STATE.test(p.textContent);
}
export function foldInstructions(root){
 let folded=0;
 for(const head of root.querySelectorAll('.section-head')){
  const title=head.querySelector('h1,h2,h3');if(!title||head.closest('.page-help,dialog'))continue;
  const found=[...head.querySelectorAll('p')].filter(p=>!p.closest('.page-help')&&isGuidance(p));
  for(let n=head.nextElementSibling;n&&n.tagName==='P';n=n.nextElementSibling)if(isGuidance(n))found.push(n);
  if(!found.length)continue;
  const doc=root.ownerDocument,box=doc.createElement('details'),sum=doc.createElement('summary'),body=doc.createElement('div'),mark=doc.createElement('span');
  box.className='page-help section-help';sum.setAttribute('aria-label','Instructions for '+title.textContent.trim());sum.title='Instructions';mark.setAttribute('aria-hidden','true');mark.textContent='?';sum.append(mark);
  body.className='page-help-body';body.append(...found);box.append(sum,body);const row=doc.createElement('div');row.className='section-title';title.replaceWith(row);row.append(title,box);folded+=found.length;
 }
 return folded;
}
// One open help or More panel at a time; Escape or a click elsewhere closes it.
export function bindPanels(doc){
 const open=()=>doc.querySelectorAll('.page-help[open],.page-more[open]');
 doc.addEventListener('click',e=>{for(const d of open())if(!d.contains(e.target)||e.target.closest('.page-more-body button'))d.open=false;});
 doc.addEventListener('keydown',e=>{if(e.key!=='Escape')return;const d=[...open()].pop();if(d){d.open=false;d.querySelector('summary')?.focus();}});
}
