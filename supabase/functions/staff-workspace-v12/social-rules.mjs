// PCL Messenger "Social" inbox: WhatsApp Business (Cloud API), Facebook Page messages and Instagram DMs through Meta's official APIs.
// Pure rules shared by the Edge Function and the tests: webhook signature, webhook parsing, the reply window and the Graph API request.
// Nothing here talks to the database or the network.

export const SOCIAL_CHANNELS = ['WhatsApp', 'Facebook', 'Instagram'];
export const DEFAULT_GRAPH_VERSION = 'v26.0';
// Meta only lets a business reply freely within 24 hours of the person's last message. Outside it, WhatsApp needs an approved template.
export const REPLY_WINDOW_HOURS = 24;
// Longest text each channel accepts (WhatsApp 4,096 characters; Messenger 2,000 characters; Instagram 1,000 bytes).
export const TEXT_LIMITS = {WhatsApp: 4096, Facebook: 2000, Instagram: 1000};
export const graphVersion = v => /^v\d{2}\.\d$/.test(String(v || '')) ? String(v) : DEFAULT_GRAPH_VERSION;

const encoder = new TextEncoder();
const hex = buf => Array.from(new Uint8Array(buf), b => b.toString(16).padStart(2, '0')).join('');
// Constant-time comparison of two hex strings of the same length.
function sameHex(a, b) {
 if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
 let diff = 0;
 for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
 return diff === 0;
}

// Meta signs every webhook POST with the app secret: header X-Hub-Signature-256: sha256=<hex HMAC of the raw body>.
export async function validSignature(appSecret, rawBody, header) {
 if (typeof appSecret !== 'string' || appSecret.length < 16) return false;
 const m = /^sha256=([0-9a-f]{64})$/i.exec(String(header || ''));
 if (!m) return false;
 const key = await crypto.subtle.importKey('raw', encoder.encode(appSecret), {name: 'HMAC', hash: 'SHA-256'}, false, ['sign']);
 const mac = hex(await crypto.subtle.sign('HMAC', key, encoder.encode(rawBody)));
 return sameHex(mac, m[1].toLowerCase());
}

// GET handshake when the Callback URL is saved in the Meta App Dashboard.
export function verifyHandshake(params, verifyToken) {
 const mode = params.get('hub.mode'), token = params.get('hub.verify_token'), challenge = params.get('hub.challenge');
 if (mode !== 'subscribe' || typeof verifyToken !== 'string' || verifyToken.length < 16 || !challenge || challenge.length > 200) return null;
 return sameHex(hex(encoder.encode(token || '')), hex(encoder.encode(verifyToken))) ? challenge : null;
}

const digits = v => typeof v === 'string' && /^[0-9]{5,30}$/.test(v) ? v : null;
// The ID Meta gives a WhatsApp user for this business, sent when their phone number is hidden behind a username: KE.13491208655302741918.
export const whatsappUserId = v => typeof v === 'string' && /^[A-Z]{2}\.(ENT\.)?[A-Za-z0-9]{1,128}$/.test(v) ? v : null;
const clip = (v, n) => typeof v === 'string' ? v.slice(0, n) : '';
const when = ts => {const n = Number(ts);return Number.isFinite(n) && n > 0 ? new Date(n < 1e12 ? n * 1000 : n).toISOString() : new Date().toISOString();};
const KINDS = ['text', 'image', 'audio', 'video', 'document', 'sticker', 'location', 'contacts', 'reaction', 'button', 'interactive'];
const kindOf = t => KINDS.includes(t) ? t : 'other';
// What staff see for a message that has no text of its own.
export function placeholder(kind) {
 return {image: '[Photo]', audio: '[Voice note or audio]', video: '[Video]', document: '[Document]', sticker: '[Sticker]', location: '[Location]',
  contacts: '[Contact card]', reaction: '[Reaction]', other: '[Message type not shown in the ERP yet]'}[kind] || '';
}

// The words of one WhatsApp message: its text, button, reaction or caption.
function messageText(m) {
 const kind = kindOf(m?.type);
 return kind === 'text' ? clip(m.text?.body, 4096) : kind === 'button' ? clip(m.button?.text, 4096)
  : kind === 'interactive' ? clip(m.interactive?.button_reply?.title || m.interactive?.list_reply?.title, 4096)
  : kind === 'reaction' ? clip(m.reaction?.emoji, 20) : clip(m?.[kind]?.caption, 4096);
}

// Turn one webhook body into a flat list of events the database understands. Unknown shapes are skipped, never thrown.
// {type:'message', channel, account, contact, name, meta_id, kind, body, at}
// {type:'status', channel, meta_id, status, error}
// {type:'identity', channel, account, previous, user}  a WhatsApp user ID was replaced after the person changed number
// {type:'echo', channel, account, contact, user, meta_id, kind, body, at}  a reply the firm sent from Meta's own apps
// A WhatsApp message has contact (the phone number), user (the user ID), or both.
export function parseWebhook(body) {
 const out = [];
 if (!body || typeof body !== 'object' || !Array.isArray(body.entry)) return out;
 if (body.object === 'whatsapp_business_account') {
  for (const entry of body.entry.slice(0, 50)) for (const change of (Array.isArray(entry?.changes) ? entry.changes : []).slice(0, 50)) {
   if (!['messages', 'smb_message_echoes'].includes(change?.field)) continue;
   const v = change.value || {}, account = digits(v.metadata?.phone_number_id);
   if (!account) continue;
   if (change.field === 'smb_message_echoes') {
    // Sent from the WhatsApp Business app on the phone. An edit or a deletion there is added as its own line; the first text is kept.
    for (const m of (Array.isArray(v.message_echoes) ? v.message_echoes : []).slice(0, 100)) {
     const contact = digits(m?.to), user = whatsappUserId(m?.to_user_id) || whatsappUserId(m?.to), id = clip(m?.id, 200);
     if (!contact && !user || !id) continue;
     const text = m.type === 'revoke' ? '[An earlier message was deleted in the WhatsApp Business app]'
      : m.type === 'edit' ? ('Edited: ' + (messageText(m.edit?.message) || placeholder(kindOf(m.edit?.message?.type)))).slice(0, 4096) : messageText(m) || placeholder(kindOf(m.type));
     out.push({type: 'echo', channel: 'WhatsApp', account, contact, user, meta_id: id, kind: kindOf(m.type), body: text, at: when(m.timestamp)});
    }
    continue;
   }
   const names = new Map();
   for (const c of Array.isArray(v.contacts) ? v.contacts : []) {
    const name = clip(c?.profile?.name, 120) || (c?.profile?.username ? '@' + clip(c.profile.username, 119) : '');
    if (c?.wa_id) names.set(c.wa_id, name);
    if (c?.user_id) names.set(c.user_id, name);
   }
   for (const m of (Array.isArray(v.messages) ? v.messages : []).slice(0, 100)) {
    const contact = digits(m?.from), user = whatsappUserId(m?.from_user_id), id = clip(m?.id, 200);
    const previous = whatsappUserId(m?.system?.previous_user_id), next = whatsappUserId(m?.system?.user_id);
    if (m?.type === 'system' && previous && next) out.push({type: 'identity', channel: 'WhatsApp', account, previous, user: next});
    if (!contact && !user || !id) continue;
    const kind = kindOf(m.type);
    const text = messageText(m);
    out.push({type: 'message', channel: 'WhatsApp', account, contact, user, name: names.get(m.from) || names.get(user) || '', meta_id: id, kind,
     body: text || placeholder(kind), at: when(m.timestamp),
     ...(['document','image','audio','video'].includes(kind)&&/^\d{5,30}$/.test(String(m[kind]?.id||''))?{media:{id:String(m[kind].id),filename:clip(m[kind].filename,180),mime:clip(m[kind].mime_type,120),sha256:clip(m[kind].sha256,100)}}:{})});
   }
   for (const s of (Array.isArray(v.statuses) ? v.statuses : []).slice(0, 100)) {
    const status = {sent: 'Sent', delivered: 'Delivered', read: 'Read', failed: 'Failed'}[s?.status];
    const id = clip(s?.id, 200);
    if (!status || !id) continue;
    const e = Array.isArray(s.errors) ? s.errors[0] : null;
    out.push({type: 'status', channel: 'WhatsApp', meta_id: id, status, error: e ? clip(String(e.title || e.message || e.code || ''), 300) : null});
   }
  }
  return out;
 }
 if (body.object === 'page' || body.object === 'instagram') {
  const channel = body.object === 'page' ? 'Facebook' : 'Instagram';
  for (const entry of body.entry.slice(0, 50)) {
   const account = digits(String(entry?.id ?? ''));
   if (!account) continue;
   for (const e of (Array.isArray(entry.messaging) ? entry.messaging : []).slice(0, 100)) {
    const m = e?.message;
    if (!m || m.is_deleted) continue;
    // An echo is the business's own message coming back: sender and recipient change places. The database skips the ones sent from Nexus.
    const echo = m.is_echo === true, contact = digits(String((echo ? e.recipient : e.sender)?.id ?? '')), id = clip(m.mid, 300);
    if (!contact || contact === account || !id) continue;
    const kind = m.text ? 'text' : kindOf(m.attachments?.[0]?.type === 'file' ? 'document' : m.attachments?.[0]?.type);
    out.push({type: echo ? 'echo' : 'message', channel, account, contact, ...(echo ? {user: null} : {name: ''}), meta_id: id, kind, body: clip(m.text, 4096) || placeholder(kind), at: when(e.timestamp)});
   }
  }
 }
 return out;
}

// Can staff still send a free-text reply? Meta's customer-service window is 24 hours from the person's last message.
export function replyWindow(lastInboundAt, now = Date.now()) {
 const t = lastInboundAt ? new Date(lastInboundAt).getTime() : NaN;
 if (!Number.isFinite(t)) return {open: false, closes_at: null};
 const closes = t + REPLY_WINDOW_HOURS * 3600 * 1000;
 return {open: now < closes, closes_at: new Date(closes).toISOString()};
}

export function checkReplyText(channel, text) {
 if (typeof text !== 'string') return 'Write a reply first.';
 const t = text.trim();
 if (!t) return 'Write a reply first.';
 if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(t)) return 'Remove the hidden control characters from the reply.';
 const limit = TEXT_LIMITS[channel] || 1000;
 const size = channel === 'Instagram' ? encoder.encode(t).length : t.length;
 if (size > limit) return `${channel} accepts up to ${limit} ${channel === 'Instagram' ? 'bytes' : 'characters'} in one message. Shorten the reply.`;
 return null;
}

// The Graph API call for a text reply. WhatsApp uses the phone number ID; Facebook and Instagram use the Page token on /me/messages.
export function sendRequest({channel, external_id, contact_id, text, version}) {
 const v = graphVersion(version);
 if (channel === 'WhatsApp') return {
  url: `https://graph.facebook.com/${v}/${external_id}/messages`,
  body: {messaging_product: 'whatsapp', recipient_type: 'individual', ...(whatsappUserId(contact_id) ? {recipient: contact_id} : {to: contact_id}), type: 'text', text: {preview_url: false, body: text}},
 };
 return {url: `https://graph.facebook.com/${v}/me/messages`, body: {recipient: {id: contact_id}, messaging_type: 'RESPONSE', message: {text}}};
}

// Message ID from Meta's answer, or a short error staff can act on. Never echoes the token.
export function readSendResult(status, json) {
 const id = json?.messages?.[0]?.id || json?.message_id;
 if (status >= 200 && status < 300 && typeof id === 'string') return {ok: true, meta_id: id.slice(0, 300)};
 const e = json?.error || {};
 const code = Number(e.code);
 let message = 'Meta did not accept the reply.';
 if (code === 190) message = 'The Meta access token has expired or was revoked. A Partner must save a new token under Social > Connected accounts.';
 else if (code === 10 || code === 200) message = 'The Meta app is missing a permission for this channel (App Review may still be pending).';
 else if (code === 131047) message = 'More than 24 hours have passed since this person last wrote. WhatsApp needs an approved template to restart the chat.';
 else if (code === 551 || code === 131026) message = 'This person cannot receive messages from the business right now.';
 else if (typeof e.message === 'string' && e.message) message = 'Meta: ' + e.message.slice(0, 200);
 return {ok: false, error: message};
}

// Background notification for staff when a social message arrives. Same shape as the Messenger chat pushes.
export function socialPushPayload(row) {
 const who = clip(String(row.contact_name || '').trim(), 60) || (row.channel === 'WhatsApp' && digits(row.contact_id) ? '+' + row.contact_id : row.channel + ' user');
 const snippet = clip(String(row.body || '').replace(/\s+/g, ' ').trim(), 90) || 'New message';
 const path = /^\/([A-Za-z0-9_-][A-Za-z0-9_./-]{0,79})?$/.test(row.app_path || '') && !String(row.app_path).includes('..') ? row.app_path : '/';
 return {title: `${row.channel}: ${who}`, body: snippet, channel_id: null, social_id: row.conversation_id,
  url: `${path}?social=${encodeURIComponent(row.conversation_id)}`, tag: `pcl-social-${row.conversation_id}`, mention: false};
}
