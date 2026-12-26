// Which Supabase keys the server uses. NEXUS_KEY is a secret key made for this server only, so it can be replaced on its own.
// Until a key with that name exists in the project, the server keeps using the built-in key.
export const NEXUS_KEY='nexus_server';
export function serverKeys(env){
 const named=name=>{try{const keys=JSON.parse(env(name)||'{}');return keys&&typeof keys==='object'?keys:{};}catch{return {};}};
 const secret=named('SUPABASE_SECRET_KEYS'),open=named('SUPABASE_PUBLISHABLE_KEYS');
 return {secret:secret[NEXUS_KEY]||env('SUPABASE_SERVICE_ROLE_KEY')||secret.default,
  publicKey:open.default||env('SUPABASE_ANON_KEY')};
}
