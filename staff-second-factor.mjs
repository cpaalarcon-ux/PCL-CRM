// Two-step sign-in screens: the step after the password, and the panel under Staff & access → Access & rights.
// The server and database decide who needs the step; nothing here grants access.
import {numberOf} from './staff-numbers.mjs';
import qrcode from './vendor/qrcode-generator-2.0.4.mjs';

const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const ROLE={PARTNER:'Partner',MANAGER:'Manager'};
const day=value=>new Intl.DateTimeFormat('en-GB',{timeZone:'Africa/Nairobi',day:'numeric',month:'short',year:'numeric'}).format(new Date(value));
const spaced=secret=>String(secret).replace(/(.{4})(?=.)/g,'$1 ');
const codeInput='<label>6-digit code<input name="code" required inputmode="numeric" autocomplete="one-time-code" pattern="[0-9 ]{6,7}" maxlength="7"></label>';

function qr(uri){const code=qrcode(0,'M');code.addData(uri);code.make();return code.createSvgTag({cellSize:4,margin:16,scalable:true});}
const setupHtml=setup=>`<ol class="second-factor-steps"><li>Open an authenticator app on your phone, such as Google Authenticator or Microsoft Authenticator.</li><li>Scan this square, or type the key into the app.</li><li>Enter the 6-digit code the app shows.</li></ol>
 <div class="second-factor-qr" role="img" aria-label="Setup code for your authenticator app">${qr(setup.uri)}</div><p>Key: <code class="second-factor-key">${esc(spaced(setup.secret))}</code></p>`;
const codesHtml=codes=>`<p><b>Save these recovery codes now.</b> They are shown only once. If you lose your phone, one code lets you set up a new one. Each works once.</p>
 <ol class="second-factor-codes">${codes.map(code=>`<li><code>${esc(code)}</code></li>`).join('')}</ol>
 <div class="actions"><button type="button" data-copy-codes>Copy codes</button></div>
 <label class="second-factor-check"><input type="checkbox" data-codes-saved> I have saved these codes somewhere other than my phone</label>
 <button type="button" class="primary wide" data-codes-done disabled>Continue</button>`;
function bindCodes(host,codes,done){
 host.querySelector('[data-codes-saved]').onchange=e=>{host.querySelector('[data-codes-done]').disabled=!e.target.checked;};
 host.querySelector('[data-copy-codes]').onclick=async e=>{
  try{await navigator.clipboard.writeText('PCL Nexus recovery codes\n'+codes.join('\n'));e.target.textContent='Copied';}
  catch{e.target.textContent='Copy failed. Write the codes down.';}
 };
 host.querySelector('[data-codes-done]').onclick=done;
}
// Submits a small form once at a time and shows any refusal without losing what is on screen.
function onSubmit(form,notice,work){
 form.onsubmit=async event=>{
  event.preventDefault();const button=form.querySelector('button[type="submit"]');if(button.disabled)return;
  button.disabled=true;notice('Checking…');
  try{await work(new FormData(form));}
  catch(error){notice(error.message,true);if(form.isConnected){form.reset();form.querySelector('input')?.focus();}}
  finally{button.disabled=false;}
 };
}

// Resolves with the confirmed session, or null when the person goes back to sign-in.
// The unconfirmed session stays in memory only; it is never saved to this browser.
export function completeSecondFactor({host,session,step,send,notice}){
 const call=payload=>send(payload,{headers:{Authorization:'Bearer '+session.access_token},timeoutMs:20000});
 return new Promise(resolve=>{
  const finish=result=>{host.replaceChildren();host.hidden=true;resolve(result);};
  const cancel=()=>{void call({action:'logout'}).catch(()=>{});finish(null);};
  const ended=error=>{if(error.status!==401)throw error;finish(null);notice(error.message,true);};
  const verified=result=>{
   const {recovery_codes:codes,...confirmed}=result;notice('');
   if(!codes)return finish(confirmed);
   host.innerHTML=`<h2>Recovery codes</h2>${codesHtml(codes)}`;bindCodes(host,codes,()=>finish(confirmed));
  };
  const back='<button type="button" class="wide" data-second-factor-cancel>Back to sign in</button>';
  const draw=(html,work)=>{
   host.innerHTML=`<form>${html}${back}</form>`;host.hidden=false;
   host.querySelector('[data-second-factor-cancel]').onclick=cancel;
   if(work)onSubmit(host.querySelector('form'),notice,form=>work(form).catch(ended));
   host.querySelector('input')?.focus();
  };
  const verify=form=>call({action:'second_factor_verify',code:form.get('code')}).then(verified);
  function askCode(){
   draw(`<h2>Enter your sign-in code</h2><p>Open your authenticator app and enter the code for PCL Nexus.</p>${codeInput}<button type="submit" class="primary wide">Continue</button><button type="button" class="wide" data-lost-phone>I don’t have my phone</button>`,verify);
   host.querySelector('[data-lost-phone]').onclick=()=>{notice('');askRecovery();};
  }
  function askRecovery(){
   draw('<h2>Use a recovery code</h2><p>Enter one of the codes you saved when you set up two-step sign-in. You will then set up your new phone. No codes left? A Partner can reset two-step sign-in for you.</p><label>Recovery code<input name="recovery_code" required autocomplete="off" autocapitalize="characters" maxlength="24"></label><button type="submit" class="primary wide">Continue</button>',
    form=>call({action:'second_factor_recover',recovery_code:form.get('recovery_code')}).then(enrol));
  }
  async function enrol(){
   draw('<h2>Set up two-step sign-in</h2><p role="status">Preparing your setup code…</p>');
   try{
    const setup=await call({action:'second_factor_start'});notice('');
    draw(`<h2>Set up two-step sign-in</h2><p>Partners and Managers sign in with their password and a code from their phone.</p>${setupHtml(setup)}${codeInput}<button type="submit" class="primary wide">Confirm code</button>`,verify);
   }catch(error){
    if(error.status===401)return ended(error);
    notice(error.message,true);
    draw('<h2>Set up two-step sign-in</h2><button type="button" class="primary wide" data-second-factor-retry>Try again</button>');
    host.querySelector('[data-second-factor-retry]').onclick=()=>{notice('');void enrol();};
   }
  }
  notice('');
  if(step==='enrol')void enrol();else askCode();
 });
}

export const secondFactorHost=role=>ROLE[role]?'<section class="pcl-section" id="secondFactorHost"><h3>Two-step sign-in</h3><p class="muted">Loading…</p></section>':'';
export async function mountSecondFactorPanel(host,{request,renewSession}){
 const heading='<h3>Two-step sign-in</h3>';
 const say=(text,error=false)=>{const p=host.querySelector('[data-second-factor-notice]');if(p){p.textContent=text;p.className=error?'error':'muted';}};
 const line='<p class="muted" role="status" data-second-factor-notice></p>';
 const act=(button,work)=>{button.onclick=async()=>{button.disabled=true;try{await work();}catch(error){say(error.message,true);button.disabled=false;}};};
 const showCodes=codes=>{host.innerHTML=heading+codesHtml(codes);bindCodes(host,codes,()=>void draw());};
 // Destructive or firm-wide changes ask once more in place.
 const confirmFirst=(button,question,label,work)=>{button.onclick=()=>{
  const box=host.querySelector('[data-second-factor-confirm]');
  box.innerHTML=`<p class="info">${esc(question)}</p><div class="actions"><button type="button" class="primary" data-yes>${esc(label)}</button><button type="button" data-no>Cancel</button></div>`;
  box.querySelector('[data-no]').onclick=()=>{box.replaceChildren();button.focus();};
  act(box.querySelector('[data-yes]'),work);box.querySelector('[data-yes]').focus();
 };};
 async function setUp(){
  const setup=await request({action:'second_factor_start'});
  host.innerHTML=`${heading}<form>${setupHtml(setup)}${codeInput}<div class="actions"><button type="submit" class="primary">Confirm code</button><button type="button" data-cancel>Cancel</button></div></form>${line}`;
  host.querySelector('[data-cancel]').onclick=()=>void draw();
  onSubmit(host.querySelector('form'),say,async form=>{
   const {recovery_codes:codes,...session}=await request({action:'second_factor_verify',code:form.get('code')});
   renewSession(session);showCodes(codes||[]);
  });
 }
 async function draw(message=''){
  let s;
  try{s=await request({action:'second_factor_status'});}
  catch(error){host.innerHTML=`${heading}<p class="error" role="alert">${esc(error.message)}</p>`;return;}
  if(!host.isConnected)return;
  const on=!!s.required_since,staff=s.staff||[],missing=staff.filter(x=>!x.enrolled);
  host.innerHTML=`${heading}<p>${s.enrolled?`<span class="badge good">On for your account</span> You enter a code from your phone when you sign in. Recovery codes left: ${esc(s.recovery_codes_left)}.`:`<span class="badge warn">Off for your account</span> ${on?'You will be asked to set it up the next time you sign in.':'Set it up to protect your account with a code from your phone.'}`}</p>
  <div class="actions">${s.enrolled?'<button type="button" data-new-codes>Get new recovery codes</button>':'<button type="button" class="primary" data-set-up>Set up now</button>'}${s.can_manage?`<button type="button" data-policy>${on?'Stop requiring it':'Require it for Partners and Managers'}</button>`:''}</div>
  <p class="muted">${on?`Required for every Partner and Manager since ${esc(day(s.required_since))}.`:'Not yet required. People who set it up are always asked for a code.'}</p>
  ${s.can_manage?`<div class="scroll"><table><thead><tr><th>Person</th><th>Staff number</th><th>Two-step sign-in</th><th></th></tr></thead><tbody>${staff.map(x=>`<tr><td>${esc(x.full_name)}</td><td>${esc(numberOf(x))}</td><td>${x.enrolled?'<span class="badge good">Set up</span>':'<span class="badge warn">Not set up</span>'}</td><td>${x.enrolled&&x.staff_id!==s.staff_id?`<button type="button" data-reset="${esc(x.staff_id)}">Reset lost phone</button>`:''}</td></tr>`).join('')}</tbody></table></div>`:''}
  <div data-second-factor-confirm></div>${line}`;
  say(message);
  const own=host.querySelector('[data-set-up]');if(own)act(own,setUp);
  const codes=host.querySelector('[data-new-codes]');
  if(codes)confirmFirst(codes,'Your earlier recovery codes will stop working.','Get new codes',async()=>showCodes((await request({action:'second_factor_codes'})).recovery_codes));
  const policy=host.querySelector('[data-policy]');
  if(policy)confirmFirst(policy,on?'Partners and Managers who have not set it up will sign in with a password only.':`Partners and Managers must set it up at their next sign-in. Anyone signed in now can finish, for up to 12 hours.${missing.length?` Not set up yet: ${missing.map(x=>x.full_name).join(', ')}.`:''}`,
   on?'Stop requiring it':'Require it',async()=>{await request({action:'second_factor_policy',required:!on});await draw(on?'No longer required.':'Now required for Partners and Managers.');});
  for(const button of host.querySelectorAll('[data-reset]')){
   const person=staff.find(x=>x.staff_id===button.dataset.reset);
   confirmFirst(button,`Confirm with ${person.full_name} in person or by phone first. This signs them out and removes their phone and recovery codes.`,'Reset',async()=>{
    await request({action:'second_factor_reset',staff_id:person.staff_id});await draw(`Two-step sign-in was reset for ${person.full_name}.`);});
  }
 }
 await draw();
}
