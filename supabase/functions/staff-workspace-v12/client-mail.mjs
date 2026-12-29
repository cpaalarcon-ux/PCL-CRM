// Email from the server to clients, through the Cloudflare account that already sends Partner password recovery.
// Off until PCL_CLIENT_EMAIL_FROM is set, so sending to clients is always a decision of its own. Never on in staging.
const address=/^[^\s<>,@]+@[^\s<>,@]+\.[^\s<>,@]+$/;
export function clientMailConfig(get,isStaging){
 if(isStaging)return null;
 const from=get('PCL_CLIENT_EMAIL_FROM')?.trim().toLowerCase(),accountId=get('PCL_RECOVERY_CF_ACCOUNT_ID')?.trim(),token=get('PCL_RECOVERY_CF_EMAIL_TOKEN')?.trim();
 return from&&address.test(from)&&/^[a-f0-9]{32}$/.test(accountId||'')&&token?{from,accountId,token}:null;
}
// Sent: accepted for the address. Later: the daily limit is reached, so nothing went and it can wait. Failed: a person decides what to do next.
export async function sendClientMail(config,{email,subject,body},fetcher=fetch){
 let response;
 try{response=await fetcher(`https://api.cloudflare.com/client/v4/accounts/${config.accountId}/email/sending/send`,{method:'POST',headers:{Authorization:`Bearer ${config.token}`,'Content-Type':'application/json'},body:JSON.stringify({to:email,from:config.from,subject,text:body}),redirect:'error',signal:AbortSignal.timeout(15000)});}
 catch{return {result:'Failed',problem:'The email service did not answer. The message may or may not have gone. Check with the client before you send it again.'};}
 if(response.status===429)return {result:'Later',problem:'The daily email limit was reached. It will be tried again.'};
 const out=await response.json().catch(()=>null),lists=[out?.result?.delivered,out?.result?.queued];
 if(response.ok&&out?.success===true&&lists.some(l=>Array.isArray(l)&&l.some(x=>String(x).toLowerCase()===email.toLowerCase())))return {result:'Sent',problem:''};
 const code=out?.errors?.[0]?.code;
 return {result:'Failed',problem:`The email service refused this address or message${code?` (code ${code})`:''}.`};
}
// Send what is due. take and record are database calls passed in, so this can be tested.
export async function sendDueNotices({take,record,config,fetcher=fetch,log=()=>{}}){
 const done={Sent:0,Failed:0,Later:0};if(!config)return done;
 for(const n of await take(20)){
  const r=await sendClientMail(config,n,fetcher);
  try{await record(n.notice_id,r.result,r.problem);done[r.result]++;}catch(e){log('client email result not saved',{type:e?.name||'Error'});}
 }
 return done;
}
