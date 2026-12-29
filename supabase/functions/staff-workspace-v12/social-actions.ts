// Client Inbox: staff read and answer the firm's WhatsApp, Facebook Page and Instagram messages.
// Accounts are the firm's own (one Meta app for the firm); a conversation can be linked to a client so it sits on that client's record.
// Tokens are sealed with the client credential vault key before they reach the database and are never sent back to a browser.
import {fail, text, uuid, choice, date} from './validation.mjs';
import {validVaultKeyVersion, sealClientPassword, openClientPassword} from './credential-vault-crypto.mjs';
import {SAMPLE_TEMPLATE, templatesUrl, readTemplate, checkValues, renderTemplate, templateRequest, readTemplateResult} from './social-templates.mjs';
import {SOCIAL_CHANNELS, checkReplyText, sendRequest, readSendResult, replyWindow, graphVersion} from './social-rules.mjs';

type Env = (name: string) => string | undefined;
const defaultEnv: Env = name => (globalThis as any).Deno?.env.get(name);
const activeVersion = (env: Env) => env('PCL_CLIENT_VAULT_ACTIVE_KEY') || '';
const versionKey = (env: Env, version: string) => validVaultKeyVersion(version) ? env('PCL_CLIENT_VAULT_KEY_' + version) : undefined;
// What the token is sealed to: the firm, the channel and the account ID. A token cannot be moved to another account row.
const tokenPurpose = (channel: string, external: string) => `META_TOKEN:${channel}:${external}`;
const SOCIAL_ACTIONS = ['social_list', 'social_messages', 'social_send', 'social_conversation_update', 'social_accounts_read', 'social_account_save',
 'social_access_read', 'social_access_set', 'social_access_revoke',
 'social_template_send', 'social_opt_in_add', 'social_templates_read', 'social_templates_refresh', 'social_template_switch'];
const iso = (v: any) => v ? (v instanceof Date ? v.toISOString() : String(v)) : null;

export function socialConfig(env: Env = defaultEnv) {
 const key = versionKey(env, activeVersion(env));
 return {
  vault: /^[0-9a-f]{64}$/i.test(key || ''),
  webhook: (env('META_APP_SECRET') || '').length >= 16 && (env('META_WEBHOOK_VERIFY_TOKEN') || '').length >= 16,
  version: graphVersion(env('META_GRAPH_VERSION')),
 };
}

const openToken = (env: Env, row: any) => openClientPassword(versionKey(env, row.token_key_version), row.firm_id,
 tokenPurpose(row.channel, row.external_id), row.token_key_version, {nonce: row.token_nonce, ciphertext: row.token_ciphertext});
// Send one recorded message and record what Meta answered. No answer is kept as Unknown: it may have gone.
async function deliver(tx: any, row: any, req: {url: string, body: any}, read: (status: number, json: any) => any, env: Env, fetchImpl: typeof fetch) {
 let token = '';
 try { token = await openToken(env, row); } catch {
  await tx`select erp_private.social_outbound_result(${row.message_id}::uuid,null,false,${'The saved Meta token could not be opened. Check the vault keys.'})`;
  return {ok: false, message_id: row.message_id, error: 'The saved Meta token could not be opened. Ask your administrator to check the vault keys.'};
 }
 let result: {ok: boolean, meta_id?: string, error?: string};
 try {
  const res = await fetchImpl(req.url, {method: 'POST', headers: {'Content-Type': 'application/json', Authorization: 'Bearer ' + token},
   body: JSON.stringify(req.body), signal: AbortSignal.timeout(15000)});
  result = read(res.status, await res.json().catch(() => null));
 } catch {
  await tx`select erp_private.social_outbound_unknown(${row.message_id}::uuid)`;
  return {ok: false, message_id: row.message_id, error: 'Meta did not answer, so this may or may not have gone. Check with the person before sending it again.'};
 } finally { token = ''; }
 await tx`select erp_private.social_outbound_result(${row.message_id}::uuid,${result.ok ? result.meta_id! : null},${result.ok},${result.ok ? null : result.error!})`;
 return result.ok ? {ok: true, message_id: row.message_id} : {ok: false, message_id: row.message_id, error: result.error};
}

async function refreshTemplates(tx: any, account: string, env: Env, fetchImpl: typeof fetch) {
 const [row] = await tx`select * from erp_private.social_template_source(${account}::uuid)`;
 if (!row) fail(400, 'This WhatsApp account is switched off or has no access token.');
 if (!row.business_account_id) fail(400, 'Add the WhatsApp Business Account ID to this account first. Meta keeps templates under that ID.');
 let token = '';
 try { token = await openToken(env, {...row, channel: 'WhatsApp'}); } catch { fail(503, 'The saved Meta token could not be opened. Ask your administrator to check the vault keys.'); }
 const found = new Map<string, any>();
 let url = templatesUrl(row.business_account_id, env('META_GRAPH_VERSION'));
 for (let page = 0; page < 10; page++) {
  let status = 0, json: any = null;
  try { const res = await fetchImpl(url, {headers: {Authorization: 'Bearer ' + token}, redirect: 'error', signal: AbortSignal.timeout(15000)});status = res.status;json = await res.json(); }
  catch { fail(502, 'Meta could not be reached. Nothing was changed. Try again in a moment.'); }
  if (status !== 200 || !Array.isArray(json?.data)) {
   const code = Number(json?.error?.code);
   fail(502, code === 190 ? 'The Meta access token has expired or was revoked. Save a new token for this account.'
    : [10, 200].includes(code) ? 'The Meta token may not read templates. It needs the whatsapp_business_management permission.' : 'Meta did not return the templates. Check the WhatsApp Business Account ID.');
  }
  for (const t of json.data) {const r = readTemplate(t);if (r) found.set(r.name + ' ' + r.language, r);}
  const after = json.paging?.next && json.paging?.cursors?.after;
  if (!after) break;
  // A list that was cut short would switch off templates that still exist.
  if (page === 9) fail(400, 'This account has more templates than Nexus can read. Remove old ones in WhatsApp Manager.');
  url = templatesUrl(row.business_account_id, env('META_GRAPH_VERSION')) + '&after=' + encodeURIComponent(String(after));
 }
 await tx`select erp_private.social_templates_store(${account}::uuid,${tx.json ? tx.json([...found.values()]) : JSON.stringify([...found.values()])}::jsonb)`;
}

export async function socialAction(tx: any, a: any, p: any, opts: {env?: Env, fetchImpl?: typeof fetch} = {}): Promise<any> {
 if (!SOCIAL_ACTIONS.includes(p?.action)) return undefined;
 const env = opts.env || defaultEnv, fetchImpl = opts.fetchImpl || globalThis.fetch;
 if (p.action === 'social_list') {
  const rows = await tx`select c.conversation_id,c.contact_id,c.contact_name,c.client_id,cl.company_name client_name,c.last_inbound_at,c.last_message_at,
    c.last_body,c.last_direction,c.unread,a.channel,a.display_name account_name,a.is_active account_active
   ,erp_private.social_account_allowed(a.account_id,true) can_reply from erp_private.social_conversations c join erp_private.social_accounts a using(account_id)
   left join erp_private.clients cl on cl.client_id=c.client_id and erp_private.client_allowed(cl.client_id)
   order by c.last_message_at desc limit 300`;
  const accounts = await tx`select count(*)::int n,count(*) filter(where is_active)::int active from erp_private.social_accounts`;
  return {conversations: rows.map((r: any) => ({...r, can_reply: !!r.can_reply, last_inbound_at: iso(r.last_inbound_at), last_message_at: iso(r.last_message_at),
   window: replyWindow(r.last_inbound_at)})), connected_accounts: accounts[0]?.active || 0, has_access: a.category_code === 'PARTNER' || (accounts[0]?.n || 0) > 0, can_manage: a.category_code === 'PARTNER',
   setup: socialConfig(env)};
 }
 if (p.action === 'social_messages') {
  const id = uuid(p.conversation_id);
  const [c] = await tx`select c.conversation_id,c.account_id,c.contact_id,c.contact_name,c.client_id,cl.company_name client_name,c.last_inbound_at,a.channel,a.display_name account_name,a.is_active account_active,
    erp_private.social_account_allowed(a.account_id,true) can_reply
   from erp_private.social_conversations c join erp_private.social_accounts a using(account_id)
   left join erp_private.clients cl on cl.client_id=c.client_id and erp_private.client_allowed(cl.client_id)
   where c.conversation_id=${id}`;
  if (!c) fail(404, 'This conversation is not available to your account.');
  const messages = await tx`select m.message_id,m.direction,m.kind,m.body,m.status,m.error,m.sent_at,m.sent_from,s.full_name sent_by_name
   from erp_private.social_messages m left join erp_private.staff_members s on s.staff_id=m.sent_by
   where m.conversation_id=${id} order by m.sent_at desc,m.created_at desc limit 200`;
  if (p.mark_read !== false) await tx`select erp_private.social_mark_read(${id}::uuid)`;
  const window = replyWindow(c.last_inbound_at), whatsapp = c.channel === 'WhatsApp';
  const files = new Map(whatsapp ? (await tx`select * from erp_private.social_media_list(${id}::uuid)`).map((f: any) => [f.message_id, f]) : []);
  // Outside the 24 hours: the templates staff may use, and whether this person agreed to WhatsApp messages from the firm.
  const restart = whatsapp && !window.open && c.can_reply && c.account_active ? {
   opt_in: (await tx`select erp_private.social_opt_in_state(${id}::uuid) s`)[0].s,
   may_record: ['PARTNER', 'MANAGER', 'SUPERVISOR'].includes(a.category_code),
   templates: await tx`select template_id,name,language,header,body,footer,variables from erp_private.social_templates where account_id=${c.account_id} and is_on order by name,language`,
  } : null;
  return {conversation: {...c, last_inbound_at: iso(c.last_inbound_at), window}, restart,
   messages: messages.reverse().map((m: any) => {const f: any = files.get(m.message_id);
    return {...m, sent_at: iso(m.sent_at), file: f ? {name: f.file_name, available_until: iso(f.available_until), may_open: f.may_open, imported: f.imported} : null};})};
 }
 if (p.action === 'social_conversation_update') {
  const id = uuid(p.conversation_id), client = p.client_id ? uuid(p.client_id) : null;
  const name = p.contact_name === undefined ? null : text(String(p.contact_name ?? ''), 120, false);
  await tx`select erp_private.social_conversation_update(${id}::uuid,${client}::uuid,${name})`;
  return {ok: true};
 }
 if (p.action === 'social_send') {
  const id = uuid(p.conversation_id);
  const [c] = await tx`select a.channel from erp_private.social_conversations c join erp_private.social_accounts a using(account_id) where c.conversation_id=${id}`;
  if (!c) fail(404, 'This conversation is not available to your account.');
  const problem = checkReplyText(c.channel, p.body);
  if (problem) fail(400, problem);
  const body = String(p.body).trim();
  const [row] = await tx`select * from erp_private.social_outbound_begin(${id}::uuid,${body})`;
  return await deliver(tx, row, sendRequest({channel: row.channel, external_id: row.external_id, contact_id: row.contact_id, text: body, version: env('META_GRAPH_VERSION')}), readSendResult, env, fetchImpl);
 }
 if (p.action === 'social_template_send') {
  const id = uuid(p.conversation_id);
  const [t] = await tx`select t.* from erp_private.social_templates t join erp_private.social_conversations c using(account_id) where t.template_id=${uuid(p.template_id)} and c.conversation_id=${id} and t.is_on`;
  if (!t) fail(404, 'This template is not switched on for this account.');
  const checked: any = checkValues(t, p.values);
  if (checked.error) fail(400, checked.error);
  const [row] = await tx`select * from erp_private.social_template_begin(${id}::uuid,${t.template_id}::uuid,${renderTemplate(t, checked.values)})`;
  return await deliver(tx, row, templateRequest({external_id: row.external_id, contact_id: row.contact_id, template: t, values: checked.values, version: env('META_GRAPH_VERSION')}), readTemplateResult, env, fetchImpl);
 }
 if (p.action === 'social_opt_in_add') {
  const method = text(p.method, 200), evidence = text(p.evidence, 500), given = date(String(p.given_on || ''));
  if (!given) fail(400, 'Enter the date the person agreed.');
  if (method.length < 3 || evidence.length < 3) fail(400, 'Say how the person agreed and where it is recorded.');
  await tx`select erp_private.social_opt_in_add(${uuid(p.conversation_id)}::uuid,${method},${given}::date,${evidence})`;
  return {ok: true};
 }
 if (p.action === 'social_templates_read' || p.action === 'social_templates_refresh' || p.action === 'social_template_switch') {
  if (a.category_code !== 'PARTNER') fail(403, 'Only a Partner can manage WhatsApp templates.');
  const account = uuid(p.account_id);
  if (p.action === 'social_template_switch') {
   if (typeof p.is_on !== 'boolean') fail(400, 'Choose on or off.');
   await tx`select erp_private.social_template_switch(${uuid(p.template_id)}::uuid,${p.is_on})`;
  }
  if (p.action === 'social_templates_refresh') await refreshTemplates(tx, account, env, fetchImpl);
  const templates = await tx`select template_id,name,language,category,meta_status,header,body,footer,variables,problem,is_on,refreshed_at from erp_private.social_templates
   where account_id=${account} order by is_on desc,(problem is null) desc,name,language`;
  return {templates: templates.map((t: any) => ({...t, refreshed_at: iso(t.refreshed_at)})), sample: SAMPLE_TEMPLATE};
 }
 // The database returns only accounts the current staff member is allowed to see; only a Partner connects or changes one.
 if (p.action === 'social_accounts_read') {
  const accounts = await tx`select a.account_id,a.firm_id,f.firm_code,a.channel,a.external_id,a.business_account_id,a.display_name,a.is_active,a.revision,
    a.token_set_at,s.full_name token_set_by_name,a.token_set_at is not null has_token
   from erp_private.social_accounts a join erp_private.firms f using(firm_id) left join erp_private.staff_members s on s.staff_id=a.token_set_by
   order by f.firm_code,a.channel,a.display_name`;
  return {accounts: accounts.map((r: any) => ({...r, token_set_at: iso(r.token_set_at)})), can_manage: a.category_code === 'PARTNER',
   channels: SOCIAL_CHANNELS, setup: socialConfig(env)};
 }
 if (p.action === 'social_account_save') {
  if (a.category_code !== 'PARTNER') fail(403, 'Only a Partner can connect WhatsApp, Facebook or Instagram accounts.');
  const account = p.account_id ? uuid(p.account_id) : null, firm = uuid(p.firm_id).toLowerCase(), channel = choice(p.channel, SOCIAL_CHANNELS);
  const external = String(p.external_id ?? '').trim(), business = String(p.business_account_id ?? '').trim();
  if (!/^[0-9]{5,30}$/.test(external)) fail(400, channel === 'WhatsApp' ? 'Enter the phone number ID from WhatsApp Manager (digits only).'
   : channel === 'Facebook' ? 'Enter the Facebook Page ID (digits only).' : 'Enter the Instagram professional account ID (digits only).');
  if (business && !/^[0-9]{5,30}$/.test(business)) fail(400, 'The business account ID must be digits only.');
  const name = text(p.display_name, 120);
  if (name.length < 2) fail(400, 'Give the account a name staff will recognise, such as the number or page name.');
  const token = typeof p.access_token === 'string' ? p.access_token.trim() : '';
  if (token && (token.length < 20 || token.length > 1024 || !/^[A-Za-z0-9._|-]+$/.test(token))) fail(400, 'Paste the access token exactly as Meta shows it.');
  if (account) {
   const [cur] = await tx`select firm_id,channel,external_id from erp_private.social_accounts where account_id=${account}`;
   if (!cur) fail(404, 'This account is not available to your account.');
   if (!token && (cur.firm_id !== firm || cur.channel !== channel || cur.external_id !== external)) fail(400, 'Paste the access token again when you change the firm, channel or account ID.');
  } else if (!token) fail(400, 'Paste the permanent access token for this account.');
  let sealed: any = {nonce: null, ciphertext: null}, version: string | null = null;
  if (token) {
   const cfg = socialConfig(env);
   if (!cfg.vault) fail(503, 'The credential vault key is not configured on the server, so the token cannot be stored safely.');
   version = activeVersion(env);
   sealed = await sealClientPassword(versionKey(env, version), firm, tokenPurpose(channel, external), version, token);
  }
  const revision = account ? Number(p.revision) : 0;
  if (account && (!Number.isSafeInteger(revision) || revision < 1)) fail(400, 'Refresh the account before saving.');
  const active = p.is_active === undefined ? true : p.is_active === true || p.is_active === 'true' || p.is_active === 'on';
  const [saved] = await tx`select erp_private.social_account_save(${account}::uuid,${firm}::uuid,${channel},${external},${business},${name},${active},
   ${sealed.nonce},${sealed.ciphertext},${version},${revision}::integer) as account_id`;
  return {ok: true, account_id: saved.account_id};
 }
 if (p.action === 'social_access_read') {
  if (a.category_code !== 'PARTNER') fail(403, 'Only a Partner can manage Client Inbox access.');
  const [r] = await tx`select erp_private.social_access_read(${uuid(p.account_id)}::uuid) as access`;
  return r.access;
 }
 if (p.action === 'social_access_set') {
  if (a.category_code !== 'PARTNER') fail(403, 'Only a Partner can manage Client Inbox access.');
  const staff = uuid(p.staff_id).toLowerCase();
  const reason = text(p.reason, 1000, false);
  if (typeof p.can_read !== 'boolean' || typeof p.can_reply !== 'boolean') fail(400, 'Choose read and reply access explicitly.');
  const expires = /^\d{4}-\d{2}-\d{2}$/.test(String(p.expires_on || '')) ? String(p.expires_on) : fail(400, 'Choose an access end date.');
  const [r] = await tx`select erp_private.social_access_set(${uuid(p.account_id)}::uuid,${staff}::uuid,${p.can_read},${p.can_reply},${reason},${expires}::date) as access_id`;
  return {ok: true, access_id: r.access_id};
 }
 if (p.action === 'social_access_revoke') {
  if (a.category_code !== 'PARTNER') fail(403, 'Only a Partner can manage Client Inbox access.');
  const reason = text(p.reason, 1000, false);
  await tx`select erp_private.social_access_revoke(${uuid(p.access_id)}::uuid,${reason})`;
  return {ok: true};
 }
}

