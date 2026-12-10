#!/usr/bin/env node
// Makes one VAPID key pair for PCL Messenger push notifications and prints the command that stores it as Edge Function secrets.
//   node scripts/generate-vapid-keys.mjs [project-ref] [mailto:address]
// Run it once per Supabase project (staging and production each get their own pair). Do not commit the output.
// Changing the keys later makes every browser subscribe again the next time its user signs in.
const ref = process.argv[2] || 'yfjiculexbzpkvtapudk';
const subject = process.argv[3] || 'mailto:admin@example.com';
const b64url = bytes => Buffer.from(bytes).toString('base64url');
const pair = await crypto.subtle.generateKey({name: 'ECDSA', namedCurve: 'P-256'}, true, ['sign', 'verify']);
const publicKey = b64url(new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey)));
const privateKey = (await crypto.subtle.exportKey('jwk', pair.privateKey)).d;
console.log(`supabase secrets set --project-ref ${ref} VAPID_PUBLIC_KEY=${publicKey} VAPID_PRIVATE_KEY=${privateKey} VAPID_SUBJECT=${subject}`);
