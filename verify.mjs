// The public page behind the QR on an official letter. The code sits after "#", so it is not sent with the page request or kept in web logs.
const API='https://yfjiculexbzpkvtapudk.supabase.co/functions/v1/staff-workspace-v12';
const KEY='sb_publishable_ibWMisivJ2reyfJl1eHP9A_HFuFY3Hc';

export const STATUS={
 Issued:['good','Valid issued document','The registered version is currently issued by this firm.'],
 Superseded:['warn','This document version has been superseded','The firm issued this version and then replaced it. Ask the firm for the current one.'],
 Revoked:['bad','This document is no longer valid','The firm withdrew it. Do not rely on it.'],
 Cancelled:['bad','This document was never issued','The firm registered it and then cancelled it. Do not rely on it.'],
 Draft:['bad','Registered but not officially issued','Do not rely on this document until the firm issues it.'],
 Unverified:['bad','Document could not be verified','We found no issued document for this code. Do not rely on it. Call the firm.'],
};
export const LABEL={Issued:'Issued',Superseded:'Replaced',Revoked:'Withdrawn',Cancelled:'Cancelled',Draft:'Not issued'};
export function detailRows(r){
 const date=v=>new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(v+'T00:00:00Z'));
 return [['Issuing firm',r.firm],['Reference number',r.reference],['Document type',r.reference&&'Official correspondence'],['Issue date',r.issued_on&&date(r.issued_on)],['Document status',r.reference&&LABEL[r.status]],['Version',r.version&&String(r.version)],['Signatory',r.signatory],['Designation',r.designation],['Sent to',r.recipient_category]].filter(x=>x[1]);
}
export const codeFrom=hash=>{const c=String(hash||'').replace(/^#/,'').trim().toLowerCase();return /^[0-9a-f]{48}$/.test(c)?c:'';};

async function ask(code,sha256){
 const res=await fetch(API,{method:'POST',headers:{'Content-Type':'application/json',apikey:KEY,'x-region':'ap-south-1'},body:JSON.stringify({action:'letter_verify',code,...(sha256?{sha256}:{})}),cache:'no-store',referrerPolicy:'no-referrer'});
 const body=await res.json().catch(()=>({}));if(res.ok&&!STATUS[body.status])throw Error('The answer was not complete.');if(!res.ok)throw Error(body.error||'The check could not be completed. Try again, or call the firm.');return body;
}
export async function start(doc=document,place=location){
 const $=id=>doc.getElementById(id),code=codeFrom(place.hash),line=(tag,text,cls)=>{const x=doc.createElement(tag);x.textContent=text;if(cls)x.className=cls;return x;};
 let answer;
 try{answer=code?await ask(code):{status:'Unverified'};}
 catch(e){$('result').replaceChildren(line('p','Verification temporarily unavailable','status warn'),line('p','The document has not been checked. Try again later, or call the firm.'),line('p',e.message,'note'));return;}
 const [tone,title,meaning]=STATUS[answer.status]||STATUS.Unverified,list=doc.createElement('dl');
 for(const [k,v] of detailRows(answer))list.append(line('dt',k),line('dd',v));
 $('result').replaceChildren(line('p',title,'status '+tone),line('p',meaning),...(list.children.length?[list]:[]));
 if(!answer.reference)return;
 $('compare').hidden=false;if(!answer.issued_on)return;
 $('fileCheck').hidden=false;
 $('file').onchange=async()=>{
  const file=$('file').files[0],out=$('fileResult');if(!file)return;out.className='';out.textContent='Comparing…';
  try{
   if(file.size>10*1024*1024)throw Error('This file is larger than any letter the firm stores.');
   const digest=[...new Uint8Array(await crypto.subtle.digest('SHA-256',await file.arrayBuffer()))].map(b=>b.toString(16).padStart(2,'0')).join('');
   const r=await ask(code,digest),same=r.file==='Match';out.className=same?'good':'bad';
   out.textContent=same?(r.status==='Issued'?'This PDF is exactly the file the firm issued.':'This PDF is the original file, but the letter is no longer current. See the status above.'):'Integrity mismatch: this PDF is not the file the firm issued. Do not rely on it.';
  }catch(e){out.className='bad';out.textContent=e.message;}
 };
}
if(typeof document!=='undefined'&&document.getElementById('result')){void start();addEventListener('hashchange',()=>location.reload());}
