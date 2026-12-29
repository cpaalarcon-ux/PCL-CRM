// Meta webhook for the Social inbox: https://<project>.supabase.co/functions/v1/staff-workspace-v12/meta-webhook
// GET  = the one-time handshake when the Callback URL is saved in the Meta App Dashboard (hub.verify_token must match META_WEBHOOK_VERIFY_TOKEN).
// POST = incoming WhatsApp, Facebook Page and Instagram messages and WhatsApp delivery receipts, signed with META_APP_SECRET.
// Unsigned or wrongly signed posts are refused before anything is read into the database.
import {validSignature, verifyHandshake, parseWebhook, socialPushPayload} from './social-rules.mjs';
import {sendPush} from './web-push.mjs';
import {isStop} from './letter-delivery.mjs';

export const META_WEBHOOK_PATH = /\/meta-webhook\/?$/;
const MAX_BODY = 1024 * 1024;
const plain = (status, body) => new Response(body, {status, headers: {'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store'}});

// store(event) saves one parsed event and returns the new message ID for a stored incoming message (or null).
// notify(ids) sends background notifications for new messages; it runs after the answer to Meta and never delays it.
export async function handleMetaWebhook(req, {appSecret, verifyToken, store, notify = async () => {}, log = () => {}}) {
 const url = new URL(req.url);
 if (req.method === 'GET') {
  const challenge = verifyHandshake(url.searchParams, verifyToken);
  return challenge === null ? plain(403, 'Forbidden') : plain(200, challenge);
 }
 if (req.method !== 'POST') return plain(405, 'Use GET or POST.');
 if (!appSecret || appSecret.length < 16) return plain(503, 'Not configured.');
 if (Number(req.headers.get('content-length') || 0) > MAX_BODY) return plain(413, 'Too large.');
 const raw = await req.text();
 if (raw.length > MAX_BODY) return plain(413, 'Too large.');
 if (!(await validSignature(appSecret, raw, req.headers.get('x-hub-signature-256')))) return plain(401, 'Invalid signature.');
 let body;
 try { body = JSON.parse(raw); } catch { return plain(400, 'Invalid JSON.'); }
 const events = parseWebhook(body), created = [];
 // A database failure answers 500 so Meta retries the delivery; stored messages are skipped on the retry by their Meta message ID.
 for (const event of events) {
  const id = await store(event);
  if (id) created.push(id);
 }
 if (created.length) {
  const work = notify(created).catch(() => log('social push failed'));
  const rt = globalThis.EdgeRuntime;
  if (rt?.waitUntil) rt.waitUntil(work);
 }
 return plain(200, 'EVENT_RECEIVED');
}

// Database writes for the webhook, as the database owner. Kept here so index.ts stays a router.
export function socialStore(sql) {
 return async event => {
  if (event.type === 'message') {
   const save = async tx => {
   const [r] = await tx`select erp_private.social_inbound(${event.channel},${event.account},${event.contact},${event.name},${event.meta_id},
    ${event.kind},${event.body},${event.at}::timestamptz,${event.user || null}) as message_id`;
   if(event.channel==='WhatsApp'&&event.media){
    await tx`insert into erp_private.social_attachment_jobs(message_id,account_id,media_id,file_name,mime_type,expected_sha256)
      select m.message_id,a.account_id,${event.media.id},${event.media.filename||''},${event.media.mime||''},${event.media.sha256||''}
      from erp_private.social_messages m join erp_private.social_conversations c using(conversation_id)
      join erp_private.social_accounts a using(account_id)
      where a.channel='WhatsApp' and a.is_active and a.external_id=${event.account}
       and m.meta_message_id=${event.meta_id} and m.direction='Inbound' and m.kind=${event.kind}
      on conflict(message_id) do nothing`;
   }
   return r?.message_id || null;
   };
   // Store the message and queue entry atomically; the same verified Meta
   // event may be retried without adding a duplicate attachment.
   const id=await (event.media?sql.begin(save):save(sql));
   // "STOP" to one firm stops WhatsApp from all the firms. Repeated deliveries of the same message are recorded once.
   if(event.channel==='WhatsApp'&&event.kind==='text'&&isStop(event.body))await sql`select erp_private.whatsapp_stop(${event.contact||null},${event.user||null},${event.meta_id},${event.at}::timestamptz)`;
   return id;
  }
  if (event.type === 'echo') await sql`select erp_private.social_echo(${event.channel},${event.account},${event.contact||null},${event.user||null},${event.meta_id},${event.kind},${event.body},${event.at}::timestamptz)`;
  if (event.type === 'identity') await sql`select erp_private.social_user_changed(${event.account},${event.previous},${event.user})`;
  if (event.type === 'status') {
   await sql`select erp_private.social_status(${event.meta_id},${event.status},${event.error})`;
   await sql`select erp_private.letter_receipt(${event.meta_id},${event.status},${event.error})`;
  }
  return null;
 };
}

export function socialNotify(sql, vapid, fetchImpl = globalThis.fetch) {
 return async ids => {
  if (!vapid) return;
  for (const id of ids.slice(0, 50)) {
   const rows = await sql`select * from erp_private.social_push_targets(${id}::uuid)`;
   await Promise.all(rows.map(async row => {
    try {
     const r = await sendPush({endpoint: row.endpoint, p256dh: row.p256dh, auth: row.auth}, JSON.stringify(socialPushPayload(row)), vapid,
      {fetchImpl, topic: String(row.conversation_id).replace(/-/g, '')});
     await sql`select erp_private.push_result(${row.subscription_id}::uuid,${!!r.ok},${!!r.gone})`;
    } catch { /* One browser failing does not stop the others. */ }
   }));
  }
 };
}
