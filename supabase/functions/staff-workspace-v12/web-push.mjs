// Web Push sender with no outside library: VAPID sign-in (RFC 8292) and message encryption (RFC 8291, aes128gcm).
// Only Web Crypto is used, so the same file runs in the Supabase Edge Function (Deno) and in the Node tests.
// The push service (Google, Mozilla, Apple) only ever sees the encrypted bytes; only the staff member's browser can read them.
const enc=new TextEncoder();
const subtle=()=>globalThis.crypto.subtle;

export function b64urlEncode(bytes){
 const u=bytes instanceof Uint8Array?bytes:new Uint8Array(bytes);let s='';
 for(let i=0;i<u.length;i+=0x8000)s+=String.fromCharCode(...u.subarray(i,i+0x8000));
 return btoa(s).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
}
export function b64urlDecode(text){
 const s=String(text||'').replace(/-/g,'+').replace(/_/g,'/'),pad=s+'='.repeat((4-s.length%4)%4);
 const bin=atob(pad),out=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)out[i]=bin.charCodeAt(i);return out;
}
const concat=(...parts)=>{const out=new Uint8Array(parts.reduce((n,p)=>n+p.length,0));let at=0;for(const p of parts){out.set(p,at);at+=p.length;}return out;};

// The VAPID keys are kept as Edge Function secrets: the public key is the 65-byte uncompressed P-256 point and the private key the
// 32-byte scalar, both base64url (the format `npx web-push generate-vapid-keys` and scripts/generate-vapid-keys.mjs print).
export function checkVapidKeys(publicKey,privateKey){
 const pub=b64urlDecode(publicKey),priv=b64urlDecode(privateKey);
 if(pub.length!==65||pub[0]!==4)throw new Error('VAPID_PUBLIC_KEY must be a 65-byte uncompressed P-256 public key in base64url.');
 if(priv.length!==32)throw new Error('VAPID_PRIVATE_KEY must be a 32-byte P-256 private key in base64url.');
 return {pub,priv};
}
async function signingKey(publicKey,privateKey){
 const {pub}=checkVapidKeys(publicKey,privateKey);
 return subtle().importKey('jwk',{kty:'EC',crv:'P-256',x:b64urlEncode(pub.slice(1,33)),y:b64urlEncode(pub.slice(33,65)),d:privateKey,ext:true},{name:'ECDSA',namedCurve:'P-256'},false,['sign']);
}
// Authorization header for one push service. The token is valid for 12 hours (the limit is 24) and names the push service's origin.
export async function vapidHeader(endpoint,{publicKey,privateKey,subject},now=Date.now()){
 if(!/^(mailto:|https:\/\/)/.test(String(subject||'')))throw new Error('VAPID_SUBJECT must be a mailto: or https: address.');
 const head=b64urlEncode(enc.encode(JSON.stringify({typ:'JWT',alg:'ES256'})));
 const body=b64urlEncode(enc.encode(JSON.stringify({aud:new URL(endpoint).origin,exp:Math.floor(now/1000)+12*3600,sub:subject})));
 const sig=new Uint8Array(await subtle().sign({name:'ECDSA',hash:'SHA-256'},await signingKey(publicKey,privateKey),enc.encode(head+'.'+body)));
 return `vapid t=${head}.${body}.${b64urlEncode(sig)}, k=${publicKey}`;
}
async function hkdf(salt,ikm,info,length){
 const key=await subtle().importKey('raw',ikm,'HKDF',false,['deriveBits']);
 return new Uint8Array(await subtle().deriveBits({name:'HKDF',hash:'SHA-256',salt,info},key,length*8));
}
// Keys shared by sender and browser (RFC 8291 section 3.4 and RFC 8188 section 2.2).
export async function contentKeys({ecdhSecret,authSecret,uaPublic,asPublic,salt}){
 const ikm=await hkdf(authSecret,ecdhSecret,concat(enc.encode('WebPush: info\0'),uaPublic,asPublic),32);
 return {cek:await hkdf(salt,ikm,enc.encode('Content-Encoding: aes128gcm\0'),16),nonce:await hkdf(salt,ikm,enc.encode('Content-Encoding: nonce\0'),12)};
}
// Encrypts one message for one browser subscription. `p256dh` and `auth` are the keys the browser gave when it subscribed.
export async function encryptPayload(payload,{p256dh,auth},{salt=crypto.getRandomValues(new Uint8Array(16)),serverKeys=null}={}){
 const uaPublic=b64urlDecode(p256dh),authSecret=b64urlDecode(auth);
 if(uaPublic.length!==65||uaPublic[0]!==4)throw new Error('The subscription key is not a P-256 public key.');
 if(authSecret.length<16)throw new Error('The subscription auth secret is too short.');
 const pair=serverKeys||await subtle().generateKey({name:'ECDH',namedCurve:'P-256'},true,['deriveBits']);
 const asPublic=new Uint8Array(await subtle().exportKey('raw',pair.publicKey));
 const peer=await subtle().importKey('raw',uaPublic,{name:'ECDH',namedCurve:'P-256'},false,[]);
 const ecdhSecret=new Uint8Array(await subtle().deriveBits({name:'ECDH',public:peer},pair.privateKey,256));
 const {cek,nonce}=await contentKeys({ecdhSecret,authSecret,uaPublic,asPublic,salt});
 const text=typeof payload==='string'?enc.encode(payload):payload;
 // One record: the message, then the 0x02 delimiter that marks the last record.
 if(text.length>3000)throw new Error('The push message is too long.');
 const key=await subtle().importKey('raw',cek,'AES-GCM',false,['encrypt']);
 const sealed=new Uint8Array(await subtle().encrypt({name:'AES-GCM',iv:nonce},key,concat(text,new Uint8Array([2]))));
 const rs=new Uint8Array(4);new DataView(rs.buffer).setUint32(0,4096);
 return concat(salt,rs,new Uint8Array([asPublic.length]),asPublic,sealed);
}
// Sends one push. Returns {ok, status, gone}; `gone` means the browser has dropped this subscription and the row should be removed.
export async function sendPush(subscription,payload,vapid,{fetchImpl=globalThis.fetch,ttl=86400,topic='',urgency='high'}={}){
 const body=await encryptPayload(payload,subscription);
 const headers={'Content-Encoding':'aes128gcm','Content-Type':'application/octet-stream',TTL:String(ttl),Urgency:urgency,Authorization:await vapidHeader(subscription.endpoint,vapid)};
 // A topic lets the push service keep only the newest waiting message per chat when the browser is offline.
 if(topic&&/^[A-Za-z0-9_-]{1,32}$/.test(topic))headers.Topic=topic;
 const res=await fetchImpl(subscription.endpoint,{method:'POST',headers,body});
 try{await res.body?.cancel?.();}catch{ /* The reply body is not needed. */ }
 return {ok:res.status>=200&&res.status<300,status:res.status,gone:res.status===404||res.status===410};
}
// Only the browsers' own push services are accepted, so the server never posts to an address a page made up.
// Chrome and Android: fcm.googleapis.com. Firefox: push.services.mozilla.com. Safari (Mac and installed iPhone app): push.apple.com.
// Edge: notify.windows.com.
export const PUSH_HOSTS=['fcm.googleapis.com','push.services.mozilla.com','push.apple.com','notify.windows.com'];
export function validEndpoint(value){
 if(typeof value!=='string'||value.length>1000)return false;
 let u;try{u=new URL(value);}catch{return false;}
 if(u.protocol!=='https:'||u.username||u.password||u.port&&u.port!=='443')return false;
 const host=u.hostname.toLowerCase();
 return PUSH_HOSTS.some(h=>host===h||host.endsWith('.'+h));
}
