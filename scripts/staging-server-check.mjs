// Checks what depends on the server's own key on shared staging, with fictional accounts and made-up files:
//   files: upload, send, open, refuse, delete;
//   logins: create a login, set its first password, reset it, and switch the login off again.
// Run it after a change to the server's keys or storage. Credentials, setup links and passwords are never printed.
import fs from 'node:fs';
import {pathToFileURL} from 'node:url';

const STAGING_REF='yfjiculexbzpkvtapudk';

export async function checkServer({api,key,origin,credentials,fetcher=fetch,log=console.log}){
 let failed=false;
 const record=(name,ok,detail='')=>{if(!ok)failed=true;log(`${ok?'PASS':'FAIL'} ${name}${detail?' — '+detail:''}`);};
 const headers=token=>({apikey:key,Origin:origin,...(token?{Authorization:'Bearer '+token,'x-erp-activity-age-ms':'0'}:{})});
 const post=(payload,token)=>fetcher(api,{method:'POST',headers:{...headers(token),'Content-Type':'application/json'},body:JSON.stringify(payload)});
 const read=async(name,response)=>{const r=await response,body=await r.json().catch(()=>({}));if(!r.ok)throw Error(`${name}: HTTP ${r.status} ${body.error||''}`);return body;};
 const signIn=async role=>{
  const session=await read(role+' sign-in',post({action:'login',login_id:credentials[role].login,password:credentials[role].password}));
  const actor=await read(role+' context',post({action:'workspace_context'},session.access_token));
  if(actor.category_code!==role)throw Error(`${role} account has another role`);
  return {token:session.access_token,staff_id:actor.staff_id};
 };
 const sessions=[];
 try{for(const role of ['PARTNER','SUPERVISOR','MANAGER'])sessions.push(await signIn(role));record('Partner, Supervisor and Manager sign in',true);}
 catch(e){record('Partner, Supervisor and Manager sign in',false,e.message);}
 const [partner,supervisor,manager]=sessions;

 const files=async()=>{
  const {channel}=await read('Open conversation',post({action:'discussion_open',kind:'Direct',staff_id:supervisor.staff_id},partner.token));
  const upload=async text=>{
   const id=crypto.randomUUID(),form=new FormData();
   form.set('file',new Blob([text],{type:'text/csv'}),'staging-file-check.csv');form.set('attachment_id',id);form.set('channel_id',channel.channel_id);
   await read('Upload',fetcher(api,{method:'POST',headers:{...headers(partner.token),'x-erp-upload-kind':'messenger'},body:form}));
   return id;
  };
  const text=`reference,note\n${crypto.randomUUID()},Fictional staging file check\n`;
  const sent=await upload(text);record('A file uploads',true);
  await read('Send',post({action:'discussion_send',channel_id:channel.channel_id,body:'Staging file check (fictional)',request_id:crypto.randomUUID(),attachment_ids:[sent]},partner.token));
  const opened=await post({action:'discussion_attachment_download',attachment_id:sent},supervisor.token);
  record('The recipient opens the same file',opened.ok&&await opened.text()===text,`HTTP ${opened.status}`);
  const refused=await post({action:'discussion_attachment_download',attachment_id:sent},manager.token);
  record('Someone outside the conversation is refused',[403,404].includes(refused.status),`HTTP ${refused.status}`);
  const draft=await upload(text);
  await read('Delete',post({action:'discussion_attachment_discard',attachment_id:draft},partner.token));
  record('An unsent file is deleted from storage',true);
 };

 // Leaves one switched-off fictional Intern on staging for each run.
 const logins=async()=>{
  const login_id='uat-key-'+crypto.randomUUID().slice(0,8),password=()=>'Aa1-'+crypto.randomUUID();
  const {firms}=await read('Firms',post({action:'workspace_landing'},partner.token));
  const {staff_id}=await read('Create staff member',post({action:'staff_save',staff_identifier:login_id,login_id,full_name:'Fictional Server Check',
   category_code:'INTERN',employment_type:'Internship',billing_status:'Non-billable',contract_end_date:new Date(Date.now()+2*864e5).toISOString().slice(0,10),
   firm_ids:[firms[0].firm_id]},partner.token));
  const setPassword=async value=>{
   const link=await read('Setup link',post({action:'account_link',staff_id},partner.token));
   await read('Save password',post({action:'setup',token:link.setup_url.split('#setup=')[1],password:value}));
  };
  const canSignIn=async value=>{
   const r=await post({action:'login',login_id,password:value}),body=await r.json().catch(()=>({}));
   if(r.ok)await post({action:'logout'},body.access_token);
   return r.status;
  };
  try{
   const first=password(),second=password();
   await setPassword(first);let status=await canSignIn(first);
   record('A new staff login is created and signs in',status===200,`HTTP ${status}`);
   await setPassword(second);status=await canSignIn(second);
   record('A reset password signs in',status===200,`HTTP ${status}`);
   status=await canSignIn(first);
   record('The old password is refused after the reset',status===401,`HTTP ${status}`);
  }finally{await read('Switch off the fictional login',post({action:'staff_disable',staff_id},partner.token));}
 };

 try{
  if(manager)for(const [name,check] of [['File check',files],['Login check',logins]]){
   try{await check();}catch(e){record(name+' completed',false,e.message);}
  }
 }finally{for(const s of sessions)await post({action:'logout'},s.token).catch(()=>{});}
 return !failed;
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const target=JSON.parse(fs.readFileSync(new URL('../environments/staging.json',import.meta.url),'utf8'));
 if(target.project_ref!==STAGING_REF)throw Error('This check runs on shared staging only');
 const credentials=Object.fromEntries(['PARTNER','SUPERVISOR','MANAGER'].map(role=>{
  const login=process.env[`UAT_${role}_LOGIN`],password=process.env[`UAT_${role}_PASSWORD`];
  if(!login||!password)throw Error(`Missing the fictional ${role} staging account`);
  return [role,{login,password}];
 }));
 const ok=await checkServer({api:`https://${STAGING_REF}.supabase.co/functions/v1/staff-workspace-v12`,key:target.publishable_key,
  origin:'https://uat-staging-candidate.pcl-crm.pages.dev',credentials});
 process.exitCode=ok?0:1;
}
