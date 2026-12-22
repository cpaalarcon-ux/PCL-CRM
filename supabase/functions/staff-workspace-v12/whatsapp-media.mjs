import {graphVersion} from './social-rules.mjs';
import {validVaultKeyVersion,openClientPassword} from './credential-vault-crypto.mjs';
import {fileType,fail} from './validation.mjs';
export const MAX_MEDIA=10*1024*1024;
const byType={'application/pdf':'pdf','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet':'xlsx','application/vnd.openxmlformats-officedocument.wordprocessingml.document':'docx','image/png':'png','image/jpeg':'jpg','text/csv':'csv','application/zip':'zip'};
const digestHex=bytes=>Array.from(bytes,x=>x.toString(16).padStart(2,'0')).join('');
function expectedHash(value){
 const s=String(value||'');if(/^[0-9a-f]{64}$/i.test(s))return s.toLowerCase();
 if(/^[A-Za-z0-9+/]{43}=$/.test(s))try{return digestHex(Uint8Array.from(atob(s),c=>c.charCodeAt(0)));}catch{}
 return null;
}
export async function retrieveWhatsAppMedia(row,{env=name=>globalThis.Deno?.env.get(name),fetchImpl=globalThis.fetch,signal=AbortSignal.timeout(12000),token:injectedToken}={}){
 if(!/^\d{5,30}$/.test(row.media_id)||!/^\d{5,30}$/.test(row.external_id))fail(400,'Invalid WhatsApp attachment reference.');
 let token=injectedToken;
 if(!token){
  try{if(!validVaultKeyVersion(row.token_key_version))throw Error();token=await openClientPassword(env('PCL_CLIENT_VAULT_KEY_'+row.token_key_version),row.firm_id,'META_TOKEN:WhatsApp:'+row.external_id,row.token_key_version,{nonce:row.token_nonce,ciphertext:row.token_ciphertext});}
  catch{fail(503,'The saved WhatsApp token could not be opened. Ask your Partner to check the connection.');}
 }
 const options={headers:{Authorization:'Bearer '+token},redirect:'error',signal};
 const metaUrl='https://graph.facebook.com/'+graphVersion(env('META_GRAPH_VERSION'))+'/'+row.media_id+'?phone_number_id='+row.external_id;
 let meta,response;
 try{
  const r=await fetchImpl(metaUrl,options);if(!r.ok)throw Error();meta=await r.json();
 }catch{fail(502,'WhatsApp could not retrieve this attachment. Retry or ask the sender to resend it.');}
 const type=String(meta.mime_type||'').toLowerCase(),size=Number(meta.file_size),hash=expectedHash(meta.sha256);
 if(String(meta.id)!==String(row.media_id)||!byType[type]||!Number.isSafeInteger(size)||size<5||size>MAX_MEDIA||!hash)fail(400,'WhatsApp reported an unsupported or invalid file. Request a supported file up to 10 MB.');
 if(row.expected_sha256&&expectedHash(row.expected_sha256)!==hash)fail(400,'The WhatsApp file integrity reference does not match.');
 let url;try{url=new URL(meta.url);}catch{fail(502,'Invalid WhatsApp media location.');}
 if(url.protocol!=='https:'||url.hostname!=='lookaside.fbsbx.com'||url.port||url.username||url.password)fail(502,'The WhatsApp media location is not trusted.');
 try{response=await fetchImpl(url.toString(),options);if(!response.ok||!response.body)throw Error();}
 catch{fail(502,'WhatsApp could not download this file. Retry or ask the sender to resend it.');}
 const reader=response.body.getReader(),chunks=[];let length=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;length+=value.length;if(length>size||length>MAX_MEDIA)fail(400,'WhatsApp file exceeded its verified size.');chunks.push(value);}}
 finally{await reader.cancel().catch(()=>{});}
 if(length!==size)fail(400,'WhatsApp file size did not match.');
 const bytes=new Uint8Array(length);let offset=0;for(const c of chunks){bytes.set(c,offset);offset+=c.length;}
 const sha=digestHex(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)));
 if(sha!==hash)fail(400,'WhatsApp file integrity check failed.');
 const safe=String(row.file_name||'').replace(/[\x00-\x1f/\\]/g,'_').slice(0,150).trim();
 const ext=byType[type],name=safe&&safe.toLowerCase().endsWith('.'+ext)?safe:'WhatsApp-'+row.media_id+'.'+ext;
 if(fileType(name,bytes)!==type)fail(400,'WhatsApp file contents do not match its reported type.');
 return {bytes,name,mime:type,sha,ext};
}
