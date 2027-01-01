// Comment thread on a record (journals first). Comments are kept for good: they can be added but not edited or removed.
import {createJournalEvidence} from './staff-journal-evidence.mjs';
export function commentsHtml(comments,{esc,shortDate,canAdd}){
 const list=comments.length?`<ul class="record-comments">${comments.map(c=>`<li${c.mine?' class="mine"':''}><b>${esc(c.author_name||'Staff')}</b> <small>${esc(shortDate(c.created_at))}</small><p>${esc(c.body)}</p></li>`).join('')}</ul>`:'<p class="muted">No comments yet.</p>';
 const form=canAdd?`<form id="recordCommentForm" class="record-comment-form"><label>Add a comment<textarea name="body" required minlength="1" maxlength="2000" rows="2"></textarea></label><p class="muted"><small>The preparer is told. Comments cannot be edited or removed.</small></p><p role="alert" data-comment-error class="error" hidden></p><button type="submit" class="primary">Post comment</button></form>`:'<p class="muted"><small>Interns can read comments but cannot add them.</small></p>';
 return `<h4>Discussion</h4>${list}${form}`;
}
export function createRecordComments({request,esc,shortDate,canAdd}){
 const evidence=createJournalEvidence({request,esc,shortDate});
 async function mount(host,kind,recordId){
  if(!host)return;
  // A journal shows its evidence above the action buttons, next to the debit and credit totals.
  const actions=kind==='journal'?host.parentElement?.querySelector(':scope > .actions'):null;
  if(actions){const box=host.ownerDocument.createElement('section');box.id='journalEvidence';box.setAttribute('aria-live','polite');box.innerHTML='<p class="muted">Loading the evidence…</p>';actions.before(box);void evidence.mount(box,recordId);}
  const paint=async()=>{
   try{
    const r=await request({action:'record_comment_list',record_kind:kind,record_id:recordId});
    host.innerHTML=commentsHtml(r.comments,{esc,shortDate,canAdd:canAdd()});
    const f=host.querySelector('#recordCommentForm');
    if(f)f.addEventListener('submit',async ev=>{
     ev.preventDefault();const body=f.elements.body.value.trim(),err=f.querySelector('[data-comment-error]');if(!body)return;
     const btn=f.querySelector('[type=submit]');btn.disabled=true;err.hidden=true;
     try{await request({action:'record_comment_add',record_kind:kind,record_id:recordId,body,request_id:crypto.randomUUID()});await paint();}
     catch(e){err.textContent=e.message||'The comment could not be saved.';err.hidden=false;btn.disabled=false;}
    });
   }catch(e){host.innerHTML=`<h4>Discussion</h4><p class="error" role="alert">${esc(e.message||'Comments could not be loaded.')}</p>`;}
  };
  await paint();
 }
 return {mount};
}
