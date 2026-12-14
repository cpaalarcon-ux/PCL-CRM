// PCL Messenger "Social" tab: the firm's WhatsApp Business number, Facebook Page and Instagram DMs in one inbox.
// Messages arrive from Meta by webhook on the server. Staff answer here; Meta only allows a free reply within 24 hours of the person's
// last message, so the composer closes after that. A conversation can be linked to a client so it sits on the client's record.
// Partners connect accounts under "Connected accounts". The access token is sent once, sealed on the server, and never shown again.
const CHANNEL_ICON = {WhatsApp: '🟢', Facebook: '🔵', Instagram: '🟣'};
const SOCIAL_FILTERS = ['All', 'Unread', 'WhatsApp', 'Facebook', 'Instagram'];
const nairobi = 'Africa/Nairobi';
const timeFormat = new Intl.DateTimeFormat('en-GB', {timeZone: nairobi, day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit'});
const stamp = v => v ? timeFormat.format(new Date(v)) : '';

export const socialAllowed = role => ['PARTNER', 'MANAGER', 'SUPERVISOR', 'ASSISTANT'].includes(role);
export const contactLabel = c => String(c?.contact_name || '').trim() || (c?.channel === 'WhatsApp' ? '+' + c.contact_id : `${c?.channel || 'Social'} user …${String(c?.contact_id || '').slice(-4)}`);
export function windowNote(w, now = Date.now()) {
 if (!w?.closes_at) return 'This person has not written yet, so a reply cannot be sent.';
 const left = new Date(w.closes_at).getTime() - now;
 if (left <= 0) return 'More than 24 hours have passed since this person last wrote. Meta only allows a reply within 24 hours; ask them to message the firm again.';
 const h = Math.floor(left / 3600000), m = Math.max(1, Math.floor(left % 3600000 / 60000));
 return `Reply window closes in ${h ? h + ' h ' : ''}${m} min.`;
}
export function filterConversations(list, filter, query) {
 const q = String(query || '').trim().toLowerCase();
 return (list || []).filter(c => (filter === 'All' || filter === 'Unread' && Number(c.unread) || c.channel === filter)
  && (!q || contactLabel(c).toLowerCase().includes(q) || String(c.client_name || '').toLowerCase().includes(q) || String(c.last_body || '').toLowerCase().includes(q)));
}

export function createSocial({esc, request, notice, data, onBack}) {
 const state = {view: 'list', list: [], selected: null, thread: null, filter: 'All', query: '', accounts: null, editing: null, setup: null, canManage: false, sending: false, error: '', loaded: false};
 let layoutRef = null;
 const me = () => data()?.me || {};
 const clients = () => (data()?.clients || []).filter(c => !c.deleted_at && c.details_visible !== false);

 function head(title, sub, back) {
  return `<header class="messenger-head">${back ? `<button type="button" class="messenger-icon" data-social="${back}" aria-label="Back">←</button>` : ''}<div class="messenger-title"><b>${esc(title)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</div></header>`;
 }
 function row(c) {
  const sel = state.selected === c.conversation_id;
  return `<button type="button" class="messenger-row ${sel ? 'selected' : ''}" data-social="open" data-id="${esc(c.conversation_id)}"${sel ? ' aria-current="true"' : ''}>
   <span class="messenger-avatar" aria-hidden="true">${CHANNEL_ICON[c.channel] || '💬'}</span>
   <span class="messenger-row-main"><span class="messenger-row-top"><b>${esc(contactLabel(c))}</b><small>${esc(stamp(c.last_message_at))}</small></span>
   <span class="messenger-row-bottom"><span class="messenger-preview">${c.last_direction === 'Outbound' ? '<b class="messenger-who">Firm:</b> ' : ''}${esc(c.last_body || '')}</span>${Number(c.unread) ? `<span class="messenger-unread" aria-label="${Number(c.unread)} unread">${Number(c.unread)}</span>` : ''}</span>
   <small class="social-row-meta">${esc(c.channel)} · ${esc(c.account_name)}${c.client_name ? ' · ' + esc(c.client_name) : ''}</small></span></button>`;
 }
 function listPane() {
  const items = filterConversations(state.list, state.filter, state.query);
  const empty = !state.loaded ? 'Loading…' : state.list.length ? 'No conversations match this filter.'
   : state.setup && !state.setup.webhook ? 'The Meta connection is not switched on for this ERP yet. A Partner can see the steps under Connected accounts.'
   : 'No WhatsApp, Facebook or Instagram messages yet.';
  return `<div class="messenger-manage"><button type="button" data-social="back-chats">Back to conversations</button> <button type="button" data-social="accounts">Connected accounts</button></div>
   <div class="messenger-actions"><input type="search" id="socialSearch" placeholder="Search social messages" aria-label="Search social messages" value="${esc(state.query)}"></div>
   <div class="messenger-tabs" role="group" aria-label="Filter social messages">${SOCIAL_FILTERS.map(f => `<button type="button" data-social="filter" data-id="${f}" aria-pressed="${state.filter === f}">${f}</button>`).join('')}</div>
   <div class="messenger-scroll" id="socialBody">${items.map(row).join('') || `<p class="messenger-empty">${esc(empty)}</p>`}</div>`;
 }
 function bubble(m) {
  const own = m.direction === 'Outbound';
  const status = own ? ` · ${esc(m.status)}${m.status === 'Failed' && m.error ? ': ' + esc(m.error) : ''}` : '';
  return `<div class="messenger-bubble ${own ? 'own' : ''}${m.status === 'Failed' ? ' social-failed' : ''}">${own && m.sent_by_name ? `<span class="messenger-author">${esc(m.sent_by_name)}</span>` : ''}<p>${esc(m.body)}</p><small>${esc(stamp(m.sent_at))}${status}</small></div>`;
 }
 function threadPane() {
  const t = state.thread;
  if (!t) return head('Opening conversation', '', 'back') + '<p class="messenger-empty" role="status">Loading messages…</p>';
  const c = t.conversation, open = c.window?.open && c.account_active;
  const options = [`<option value="">Not linked to a client</option>`, ...clients().map(x => `<option value="${esc(x.client_id)}"${x.client_id === c.client_id ? ' selected' : ''}>${esc(x.company_name)}</option>`)].join('');
  return `${head(contactLabel(c), `${c.channel} · ${c.account_name}`, 'back')}
   <form id="socialLink" class="social-link"><label>Name <input name="contact_name" maxlength="120" value="${esc(c.contact_name || '')}" placeholder="Who is this?"></label>
    <label>Client <select name="client_id">${options}</select></label><button type="submit">Save</button></form>
   <div class="messenger-thread-frame"><div class="messenger-messages" id="socialMessages" tabindex="0" aria-label="Social conversation messages">${t.messages.map(bubble).join('') || '<p class="messenger-empty">No messages yet.</p>'}</div></div>
   ${open ? `<form id="socialSend" class="messenger-composer"><p class="messenger-note">${esc(windowNote(c.window))}</p><div class="messenger-compose-row">
    <textarea name="body" rows="2" maxlength="4096" placeholder="Reply on ${esc(c.channel)}" aria-label="Reply"></textarea><button type="submit" class="messenger-primary"${state.sending ? ' disabled' : ''}>Send</button></div>
    <p class="messenger-error" role="alert">${esc(state.error)}</p></form>`
   : `<p class="messenger-note">${esc(c.account_active ? windowNote(c.window) : 'This account is switched off. A Partner can switch it on under Connected accounts.')}</p>`}`;
 }
 function accountsPane() {
  const list = state.accounts || [];
  const setup = state.setup || {};
  const warn = [!setup.webhook ? 'The server does not have the Meta app secret and webhook verify token yet, so messages cannot arrive.' : '',
   !setup.vault ? 'The credential vault key is not configured, so tokens cannot be saved.' : ''].filter(Boolean);
  const rows = list.map(a => `<article class="messenger-group"><div class="messenger-row-top"><b>${CHANNEL_ICON[a.channel] || ''} ${esc(a.display_name)}</b>${state.canManage ? `<button type="button" data-social="account-edit" data-id="${esc(a.account_id)}">Edit</button>` : ''}</div>
   <small>${esc(a.channel)} · ${esc(a.firm_code)} · ID ${esc(a.external_id)} · ${a.is_active ? 'On' : 'Off'} · ${a.has_token ? 'Token saved ' + esc(stamp(a.token_set_at)) + (a.token_set_by_name ? ' by ' + esc(a.token_set_by_name) : '') : 'No token'}</small></article>`).join('');
  return head('Connected accounts', 'WhatsApp, Facebook and Instagram', 'back') + `<div class="messenger-scroll">
   ${warn.map(w => `<p class="messenger-note" role="status">${esc(w)}</p>`).join('')}
   ${rows || '<p class="messenger-empty">No accounts connected yet.</p>'}
   ${state.canManage ? '<div class="messenger-actions"><button type="button" class="messenger-primary" data-social="account-new">Connect an account</button></div>' : '<p class="messenger-note">Only a Partner can connect or change accounts.</p>'}
   ${state.editing ? accountForm(state.editing) : ''}</div>`;
 }
 function accountForm(a) {
  const firms = data()?.firms || [];
  const ch = a.channel || 'WhatsApp';
  const idLabel = ch === 'WhatsApp' ? 'Phone number ID (from WhatsApp Manager / API Setup)' : ch === 'Facebook' ? 'Facebook Page ID' : 'Instagram professional account ID';
  return `<form id="socialAccount" class="social-account-form"><h3>${a.account_id ? 'Edit account' : 'Connect an account'}</h3>
   <label>Firm <select name="firm_id" required>${firms.map(f => `<option value="${esc(f.firm_id)}"${f.firm_id === a.firm_id ? ' selected' : ''}>${esc(f.firm_code + ' · ' + f.legal_name)}</option>`).join('')}</select></label>
   <label>Channel <select name="channel" data-social-channel>${['WhatsApp', 'Facebook', 'Instagram'].map(c => `<option${c === ch ? ' selected' : ''}>${c}</option>`).join('')}</select></label>
   <label>Name staff will see <input name="display_name" required maxlength="120" value="${esc(a.display_name || '')}" placeholder="${ch === 'WhatsApp' ? 'PCL WhatsApp +254…' : 'PCL page name'}"></label>
   <label>${esc(idLabel)} <input name="external_id" required inputmode="numeric" pattern="[0-9]{5,30}" value="${esc(a.external_id || '')}"></label>
   <label>${ch === 'WhatsApp' ? 'WhatsApp Business Account ID' : ch === 'Instagram' ? 'Linked Facebook Page ID' : 'Business portfolio ID'} (optional) <input name="business_account_id" inputmode="numeric" pattern="[0-9]{5,30}" value="${esc(a.business_account_id || '')}"></label>
   <label>${ch === 'WhatsApp' ? 'Permanent system-user access token' : 'Page access token (from the system user)'} <input name="access_token" type="password" autocomplete="off" spellcheck="false" placeholder="${a.account_id ? 'Leave blank to keep the saved token' : 'Paste the token'}"></label>
   <label><input type="checkbox" name="is_active"${a.is_active === false ? '' : ' checked'}> Account is on</label>
   <p class="messenger-note">The token is encrypted on the server and never shown again.</p>
   <div class="messenger-actions"><button type="submit" class="messenger-primary">Save</button><button type="button" data-social="account-cancel">Cancel</button></div>
   <p class="messenger-error" role="alert">${esc(state.error)}</p></form>`;
 }
 function paint(layout = layoutRef) {
  layoutRef = layout || layoutRef;
  const host = layoutRef;
  if (!host) return;
  host.classList.toggle('messenger-show-detail', state.view !== 'list');
  const detail = state.view === 'thread' ? threadPane() : state.view === 'accounts' ? accountsPane()
   : '<div class="messenger-placeholder"><h3>Select a WhatsApp, Facebook or Instagram conversation</h3></div>';
  const draft = host.querySelector('#socialSend textarea')?.value || '';
  host.innerHTML = `<aside class="messenger-list" aria-label="Social conversations">${listPane()}</aside><section class="messenger-detail" aria-label="Social conversation">${detail}</section>`;
  const ta = host.querySelector('#socialSend textarea');
  if (ta && draft) ta.value = draft;
  const box = host.querySelector('#socialMessages');
  if (box) box.scrollTop = box.scrollHeight;
 }
 function paintList() {
  const body = layoutRef?.querySelector('#socialBody');
  if (!body) return;
  const items = filterConversations(state.list, state.filter, state.query);
  body.innerHTML = items.map(row).join('') || `<p class="messenger-empty">${state.list.length ? 'No conversations match this filter.' : 'No WhatsApp, Facebook or Instagram messages yet.'}</p>`;
 }
 async function refresh() {
  if (!socialAllowed(me().category_code)) return;
  try {
   const r = await request({action: 'social_list'});
   state.list = r.conversations || [];state.setup = r.setup || null;state.canManage = !!r.can_manage;state.loaded = true;
  } catch (e) { state.loaded = true;notice(e.message, true); }
  if (state.view === 'thread' && state.selected) await loadThread(state.selected, true);
  else paint();
 }
 async function loadThread(id, quiet = false) {
  try {
   const r = await request({action: 'social_messages', conversation_id: id});
   if (state.selected !== id) return;
   state.thread = r;
   const listed = state.list.find(c => c.conversation_id === id);
   if (listed) listed.unread = 0;
  } catch (e) { if (!quiet) notice(e.message, true); }
  paint();
 }
 async function open(id) {
  state.view = 'thread';state.selected = id;state.thread = null;state.error = '';paint();
  await loadThread(id);
  layoutRef?.querySelector('#socialSend textarea')?.focus();
 }
 async function showAccounts() {
  state.view = 'accounts';state.selected = null;state.editing = null;state.error = '';paint();
  try {
   const r = await request({action: 'social_accounts_read'});
   state.accounts = r.accounts || [];state.canManage = !!r.can_manage;state.setup = r.setup || state.setup;
  } catch (e) { notice(e.message, true); }
  paint();
 }
 async function click(b) {
  const a = b.dataset.social, id = b.dataset.id;
  if (a === 'back-chats') return onBack();
  if (a === 'back') {state.view = 'list';state.selected = null;state.thread = null;state.editing = null;state.error = '';paint();return;}
  if (a === 'filter') {state.filter = id;for (const t of layoutRef.querySelectorAll('[data-social="filter"]')) t.setAttribute('aria-pressed', String(t.dataset.id === id));paintList();return;}
  if (a === 'open') return open(id);
  if (a === 'accounts') return showAccounts();
  if (a === 'account-new') {state.editing = {channel: 'WhatsApp', firm_id: data()?.firms?.[0]?.firm_id, is_active: true};state.error = '';paint();layoutRef.querySelector('#socialAccount [name=display_name]')?.focus();return;}
  if (a === 'account-edit') {state.editing = {...(state.accounts || []).find(x => x.account_id === id)};state.error = '';paint();return;}
  if (a === 'account-cancel') {state.editing = null;state.error = '';paint();return;}
 }
 async function send(form) {
  const body = form.elements.body.value, id = state.selected;
  if (!body.trim() || state.sending) return;
  state.sending = true;state.error = '';
  try {
   const r = await request({action: 'social_send', conversation_id: id, body});
   form.elements.body.value = '';
   if (!r.ok) state.error = r.error || 'The reply was not sent.';
  } catch (e) { state.error = e.message; }
  state.sending = false;
  await loadThread(id, true);
  await refreshListOnly();
 }
 async function refreshListOnly() {try {state.list = (await request({action: 'social_list'})).conversations || [];paintList();} catch { /* next poll */ }}
 async function saveLink(form) {
  try {
   await request({action: 'social_conversation_update', conversation_id: state.selected, client_id: form.elements.client_id.value || null, contact_name: form.elements.contact_name.value});
   notice('Conversation details saved.');
   await loadThread(state.selected, true);await refreshListOnly();
  } catch (e) { notice(e.message, true); }
 }
 async function saveAccount(form) {
  const f = new FormData(form), e = state.editing || {};
  const payload = {action: 'social_account_save', account_id: e.account_id || null, revision: e.revision, firm_id: f.get('firm_id'), channel: f.get('channel'),
   display_name: f.get('display_name'), external_id: f.get('external_id'), business_account_id: f.get('business_account_id'), access_token: f.get('access_token') || '',
   is_active: f.get('is_active') === 'on'};
  try {
   await request(payload);
   form.elements.access_token.value = '';
   notice('Account saved. The token is stored encrypted.');
   await showAccounts();
  } catch (err) { state.error = err.message;form.elements.access_token.value = '';paint(); }
 }
 const unread = () => state.list.reduce((n, c) => n + Number(c.unread || 0), 0);
 function bind(doc = document) {
  doc.addEventListener('click', e => {
   const b = e.target.closest?.('[data-social]');
   if (b && layoutRef?.contains(b)) {e.preventDefault();void click(b).catch(err => notice(err.message, true));}
  });
  doc.addEventListener('submit', e => {
   if (!layoutRef?.contains(e.target)) return;
   if (e.target.id === 'socialSend') {e.preventDefault();void send(e.target);}
   if (e.target.id === 'socialLink') {e.preventDefault();void saveLink(e.target);}
   if (e.target.id === 'socialAccount') {e.preventDefault();void saveAccount(e.target);}
  });
  doc.addEventListener('input', e => {if (e.target.id === 'socialSearch' && layoutRef?.contains(e.target)) {state.query = e.target.value;paintList();}});
  doc.addEventListener('change', e => {
   if (e.target.matches?.('[data-social-channel]') && state.editing) {
    const f = new FormData(e.target.form);
    state.editing = {...state.editing, channel: e.target.value, firm_id: f.get('firm_id'), display_name: f.get('display_name'), external_id: f.get('external_id'), business_account_id: f.get('business_account_id')};
    paint();
   }
  });
  doc.addEventListener('keydown', e => {if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.target.matches?.('#socialSend textarea')) {e.preventDefault();e.target.form.requestSubmit();}});
 }
 function reset() {Object.assign(state, {view: 'list', list: [], selected: null, thread: null, filter: 'All', query: '', accounts: null, editing: null, setup: null, canManage: false, sending: false, error: '', loaded: false});layoutRef = null;}
 return {paint, refresh, open, bind, reset, unread, allowed: () => socialAllowed(me().category_code), state};
}
