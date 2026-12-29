// Sending an issued letter by email or WhatsApp: the message texts, the provider calls and what each answer means.
// Nothing here touches the database. A sending is reported as Sent only when the provider said so; no answer means Unknown, never Sent.
import {graphVersion,readSendResult,whatsappUserId} from './social-rules.mjs';

const enc=new TextEncoder();
const hex=async v=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(v)))].map(b=>b.toString(16).padStart(2,'0')).join('');
export const tokenHash=token=>hex('letter-link:'+token);
// The code is hashed together with the secret link, so the stored value cannot be worked back to the code.
export const codeHash=(token,code)=>hex(`letter-code:${token}:${code}`);
export function newLink(){
 const token=[...crypto.getRandomValues(new Uint8Array(24))].map(b=>b.toString(16).padStart(2,'0')).join('');
 let n;do n=crypto.getRandomValues(new Uint32Array(1))[0];while(n>=4200000000);
 return {token,code:String(n%100000000).padStart(8,'0')};
}
export const linkUrl=(site,token)=>`${site}/letter#${token}`;

// The person on WhatsApp: a number with its country code, or the ID Meta gives someone who hides their number.
export const waRecipient=v=>{const t=String(v||'').trim();if(whatsappUserId(t))return t;const d=t.replace(/[^0-9]/g,'');return /^0[17]\d{8}$/.test(d)?'254'+d.slice(1):d;};
export const waValid=v=>!!whatsappUserId(v)||/^[1-9]\d{7,14}$/.test(v);
// WhatsApp's policy bars full account, card and ID numbers. This finds the usual shapes; the sender confirms the rest.
const PHONES=/(?:\b(?:tel|telephone|phone|mobile|cell|call|whatsapp|sms)\b[^\d+]{0,20}|\+)\+?\d(?:[ -]?\d){7,13}/gi;
export const longNumbers=v=>/\b[AP]\d{9}[A-Z]\b/i.test(String(v||''))||/\d(?:[ -]?\d){7,}/.test(String(v||'').replace(PHONES,' ').replace(/\b\d{1,2}[\/.-]\d{1,2}[\/.-]\d{4}\b|\b\d{4}-\d{2}-\d{2}\b/g,' ').replace(/\d{1,3}(?:,\d{3})+(?:\.\d+)?/g,' '));

const until=v=>new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'long',year:'numeric',timeZone:'Africa/Nairobi'}).format(new Date(v));
// The subject line of the letter is never in a message, because it can show on a locked phone.
export function emailMessage(j,url){
 const lines=[`Dear ${j.recipient},`,'',j.as_link?`${j.firm_name} has issued letter ${j.reference} to you. Open it here until ${until(j.expires_at)}:`:`Please find attached letter ${j.reference} from ${j.firm_name}.`];
 if(j.as_link)lines.push('',url,'','You also need an access code. We give it to you separately, by phone.');
 lines.push('','To check that the letter is genuine, scan the QR printed on it.',`Questions? Reply to this email${j.help_phone?` or call ${j.help_phone}`:''}.`,'',j.firm_name);
 return {subject:`Letter ${j.reference} from ${j.firm_name}`,text:lines.join('\n')};
}
// These are the exact texts a Partner submits to Meta. {{1}} and so on are filled in when a letter is sent.
export const TEMPLATES={
 document:'Dear {{1}}, {{2}} has issued letter {{3}} to you. The signed PDF is attached, and the QR on it shows whether it is genuine. Questions? Call {{4}}. Reply STOP to stop WhatsApp messages from our firms.',
 link:'Dear {{1}}, {{2}} has issued letter {{3}} to you. Open it here: {{4}} until {{5}}. We give you the access code by phone. Questions? Call {{6}}. Reply STOP to stop WhatsApp messages from our firms.',
};
const values=(j,url)=>[j.recipient,j.firm_name,j.reference,...(j.as_link?[url,until(j.expires_at)]:[]),j.help_phone].map(v=>String(v||'').replace(/\s+/g,' ').trim().slice(0,300));
export function whatsappMessage(j,url,mediaId,fileName){
 const v=values(j,url),to=whatsappUserId(j.destination)?{recipient:j.destination}:{to:j.destination},base={messaging_product:'whatsapp',recipient_type:'individual',...to};
 const text=(j.as_link?TEMPLATES.link:TEMPLATES.document).replace(/\{\{(\d)\}\}/g,(_,n)=>v[n-1]),document=mediaId?{id:mediaId,filename:fileName}:null;
 // A free message only while the person's own message is less than 24 hours old. Otherwise the template Meta approved.
 if(j.window_open)return document?{...base,type:'document',document:{...document,caption:text}}:{...base,type:'text',text:{preview_url:false,body:text}};
 const components=[...(document?[{type:'header',parameters:[{type:'document',document}]}]:[]),{type:'body',parameters:v.map(t=>({type:'text',text:t}))}];
 return {...base,type:'template',template:{name:j.as_link?j.link_template:j.document_template,language:{code:j.template_language},components}};
}

const unsure={status:'Unknown',problem:'The service did not answer, so the letter may or may not have gone. Check with the recipient before you send it again.'};
export async function sendLetterEmail(config,j,url,file,fetcher=fetch){
 if(!config)return {status:'Failed',problem:'Email from Nexus is not switched on for this server. Nothing was sent.'};
 const m=emailMessage(j,url);let response;
 const body={to:[j.destination],from:j.email_from,reply_to:j.email_reply_to,subject:m.subject,text:m.text,...(file?{attachments:[{content:file.base64,filename:file.name,type:'application/pdf',disposition:'attachment'}]}:{})};
 try{response=await fetcher(`https://api.cloudflare.com/client/v4/accounts/${config.accountId}/email/sending/send`,{method:'POST',headers:{Authorization:`Bearer ${config.token}`,'Content-Type':'application/json'},body:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(30000)});}
 catch{return unsure;}
 const out=await response.json().catch(()=>null),r=out?.result||{},has=k=>Array.isArray(r[k])&&r[k].some(x=>String(x?.email||x).toLowerCase()===j.destination.toLowerCase()),id=typeof r.message_id==='string'?r.message_id.slice(0,300):null;
 if(response.ok&&out?.success===true){
  if(has('permanent_bounces')||has('suppressed_recipients'))return {status:'Failed',provider_id:id,problem:'The email address does not accept mail. Check it with the recipient.'};
  if(has('delivered'))return {status:'Sent',provider_id:id};
  if(has('queued'))return {status:'Accepted',provider_id:id};
  return {...unsure,provider_id:id};
 }
 if(response.status>=500||!out)return unsure;
 const code=Number(out?.errors?.[0]?.code);
 return {status:'Failed',problem:response.status===429?'The daily email limit was reached. Nothing was sent. Try again later.':code===10204?'The firm’s sending address is not set up with the email service. Nothing was sent.':code===10208?'The email plan does not allow this recipient yet. Nothing was sent.':`The email service refused the letter${code?` (code ${code})`:''}. Nothing was sent.`};
}
export async function sendLetterWhatsApp(token,j,url,file,version,fetcher=fetch){
 const root=`https://graph.facebook.com/${graphVersion(version)}/${j.external_id}`,auth={Authorization:'Bearer '+token};let media=null;
 if(file){
  const form=new FormData();form.set('messaging_product','whatsapp');form.set('type','application/pdf');form.set('file',new Blob([file.bytes],{type:'application/pdf'}),file.name);
  try{const r=await fetcher(root+'/media',{method:'POST',headers:auth,body:form,signal:AbortSignal.timeout(30000)}),x=await r.json().catch(()=>null);media=r.ok&&typeof x?.id==='string'?x.id:null;if(!media)return {status:'Failed',problem:readSendResult(r.status||400,x).error||'WhatsApp did not accept the PDF. Nothing was sent.'};}
  catch{return {status:'Failed',problem:'WhatsApp could not take the PDF. Nothing was sent. Try again.'};}
 }
 let r,x;
 try{r=await fetcher(root+'/messages',{method:'POST',headers:{...auth,'Content-Type':'application/json'},body:JSON.stringify(whatsappMessage(j,url,media,file?.name)),signal:AbortSignal.timeout(20000)});x=await r.json().catch(()=>null);}
 catch{return unsure;}
 const out=readSendResult(r.status,x);
 if(out.ok)return {status:'Accepted',provider_id:out.meta_id};
 if(r.status>=500||(r.ok&&!x))return unsure;
 const code=Number(x?.error?.code);
 return {status:'Failed',problem:[132000,132001,132005,132007,132012,132015,132016].includes(code)?'WhatsApp refused the message template. A Partner checks its name, language and approval in Meta. Nothing was sent.':String(out.error).slice(0,300)};
}
// "STOP", alone in a message, in the words people use here.
export const isStop=v=>/^\s*["'“]?(stop|stop all|stopall|unsubscribe|opt ?out|acha|sitisha|simamisha|komesha)["'”]?[\s.!]*$/i.test(String(v||''));
