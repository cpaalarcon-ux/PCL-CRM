// The public page behind a restricted link. The secret part sits after "#", so it is not sent with the page request or kept in web logs.
const API='https://yfjiculexbzpkvtapudk.supabase.co/functions/v1/staff-workspace-v12';
const KEY='sb_publishable_ibWMisivJ2reyfJl1eHP9A_HFuFY3Hc';

export const ANSWERS={
 Unavailable:'This link is not available. It may have ended, or been closed after too many wrong codes. Ask the firm for a new one.',
 'Wrong code':'That code is not right. Check it and try again. After five wrong codes the link closes.',
 'Not current':'The firm has replaced or withdrawn this letter. Ask the firm for the current one.',
};
export const tokenFrom=hash=>{const t=String(hash||'').replace(/^#/,'').trim().toLowerCase();return /^[0-9a-f]{48}$/.test(t)?t:'';};
export const codeOf=v=>String(v||'').replace(/[^0-9]/g,'');

async function ask(body){
 const res=await fetch(API,{method:'POST',headers:{'Content-Type':'application/json',apikey:KEY,'x-region':'ap-south-1'},body:JSON.stringify({action:'letter_link_open',...body}),cache:'no-store',referrerPolicy:'no-referrer'});
 const out=await res.json().catch(()=>({}));if(!res.ok)throw Error(out.error||'The letter could not be opened. Try again, or call the firm.');return out;
}
export function start(doc=document,place=location){
 const $=id=>doc.getElementById(id),token=tokenFrom(place.hash),say=(text,cls='')=>{$('message').textContent=text;$('message').className=cls;};let file=null,code='';
 if(!token){$('open').hidden=true;say(ANSWERS.Unavailable,'bad');return;}
 const save=()=>{const url=URL.createObjectURL(file.blob),a=doc.createElement('a');a.href=url;a.download=file.name;doc.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);};
 $('open').onsubmit=async e=>{
  e.preventDefault();code=codeOf($('code').value);if(code.length!==8){say('The code has 8 digits.','bad');return;}
  const button=$('open').querySelector('button');button.disabled=true;say('Opening…');
  try{
   const r=await ask({token,code});if(r.state!=='Open'){say(ANSWERS[r.state]||ANSWERS.Unavailable,'bad');if(r.state!=='Wrong code')$('open').hidden=true;return;}
   file={name:r.file_name,blob:new Blob([Uint8Array.from(atob(r.base64),c=>c.charCodeAt(0))],{type:'application/pdf'})};
   $('open').hidden=true;$('done').hidden=false;$('check').href='verify#'+r.verify_code;say(`Letter ${r.reference} from ${r.firm}.`,'good');$('save').focus();
  }catch(x){say(x.message,'bad');}finally{button.disabled=false;}
 };
 $('save').onclick=save;
 $('receipt').onclick=async()=>{$('receipt').disabled=true;try{const r=await ask({token,code,acknowledge:true});if(r.acknowledged){$('receipt').hidden=true;say('Thank you. The firm can see that you received the letter.','good');}else say(ANSWERS[r.state]||ANSWERS.Unavailable,'bad');}catch(x){$('receipt').disabled=false;say(x.message,'bad');}};
}
if(typeof document!=='undefined'&&document.getElementById('open')){start();addEventListener('hashchange',()=>location.reload());}
