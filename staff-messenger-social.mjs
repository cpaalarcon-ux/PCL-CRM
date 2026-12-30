// Client Inbox: the firm's WhatsApp Business number, Facebook Page and Instagram DMs in one inbox, separate from internal staff chat.
// Messages arrive from Meta by webhook on the server. Staff answer here; Meta only allows a free reply within 24 hours of the person's
// last message, so the composer closes after that. A conversation can be linked to a client so it sits on the client's record.
// Partners connect accounts under Settings > Connections. Tokens are sealed on the server and never returned to browsers.
import {nameAndNumber} from './staff-numbers.mjs';
const CHANNEL_ICON = {WhatsApp: '🟢', Facebook: '🔵', Instagram: '🟣'};
const SOCIAL_FILTERS = ['All', 'Unread', 'WhatsApp', 'Facebook', 'Instagram'];
const nairobi = 'Africa/Nairobi';
const timeFormat = new Intl.DateTimeFormat('en-GB', {timeZone: nairobi, day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit'});
const stamp = v => v ? timeFormat.format(new Date(v)) : '';

export const socialAllowed = role => ['PARTNER', 'MANAGER', 'SUPERVISOR', 'ASSISTANT'].includes(role);
export const contactLabel = c => String(c?.contact_name || '').trim() || (c?.channel === 'WhatsApp' && /^\d+$/.test(c.contact_id || '') ? '+' + c.contact_id : `${c?.channel || 'Social'} user …${String(c?.contact_id || '').slice(-4)}`);
export function windowNote(w, now = Date.now()) {
 if (!w?.closes_at) return 'This person has not written yet, so a reply cannot be sent.';
 const left = new Date(w.closes_at).getTime() - now;
 if (left <= 0) return 'More than 24 hours have passed since this person last wrote, so Meta does not allow a normal reply.';
 const h = Math.floor(left / 3600000), m = Math.max(1, Math.floor(left % 3600000 / 60000));
 return `Reply window closes in ${h ? h + ' h ' : ''}${m} min.`;
}
// The text of a template with what staff have typed so far; a blank not filled in yet shows as a line.
export const templatePreview = (t, values = []) => [t.header, t.body.replace(/\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g, (_, k) => String(values[t.variables.indexOf(k)] || '').replace(/\s+/g, ' ').trim() || '____'), t.footer].filter(Boolean).join('\n\n');
const today = () => new Intl.DateTimeFormat('en-CA', {timeZone: nairobi}).format(new Date());
const FILE_WORD = {image: 'Show photo', audio: 'Play voice note', video: 'Play video', document: 'Download'};
export function filterConversations(list, filter, query) {
 const q = String(query || '').trim().toLowerCase();
 return (list || []).filter(c => (filter === 'All' || filter === 'Unread' && Number(c.unread) || c.channel === filter)
  && (!q || contactLabel(c).toLowerCase().includes(q) || String(c.client_name || '').toLowerCase().includes(q) || String(c.last_body || '').toLowerCase().includes(q)));
}

export function createSocial({esc, request, notice, data, onBack, onInbound = () => {}, onChange = () => {}}) {
 const state = {view: 'list', list: [], selected: null, thread: null, filter: 'All', query: '', accounts: null, editing: null, access: null, accessAccount: null, accessStaff: null, setup: null, hasAccess: false, canManage: false, sending: false, savingAccount: false, error: '', loaded: false,
  template: {id: '', values: []}, optIn: {}, restarting: false, media: new Map(), opening: new Set(), templates: null, templatesAccount: null, sample: null, busy: false};
 let layoutRef = null, painted = null;
 function clearThread() {for (const m of state.media.values()) URL.revokeObjectURL(m.url);state.media.clear();state.opening.clear();state.template = {id: '', values: []};state.optIn = {};state.restarting = false;}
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
   : !state.hasAccess && !state.canManage ? 'A Partner has not granted you access to a connected account yet.'
   : state.setup && !state.setup.webhook ? 'The Meta connection is not switched on for this ERP yet. A Partner can see the setup under Apps & Channels.'
   : 'No WhatsApp, Facebook or Instagram messages yet.';
  return `<div class="messenger-manage"><button type="button" data-social="back-chats">Back to Communications</button></div>
   <div class="messenger-actions"><input type="search" id="socialSearch" placeholder="Search client messages" aria-label="Search client messages" value="${esc(state.query)}"></div>
   <div class="messenger-tabs" role="group" aria-label="Filter client messages">${SOCIAL_FILTERS.map(f => `<button type="button" data-social="filter" data-id="${f}" aria-pressed="${state.filter === f}">${f}</button>`).join('')}</div>
   <div class="messenger-scroll" id="socialBody">${items.map(row).join('') || `<p class="messenger-empty">${esc(empty)}</p>`}</div>`;
 }
 function bubble(m) {
  const own = m.direction === 'Outbound', trouble = ['Failed', 'Unknown'].includes(m.status);
  const status = own ? ` · ${esc(m.status === 'Unknown' ? 'Not confirmed' : m.status)}${trouble && m.error ? ': ' + esc(m.error) : ''}` : '';
  const author = !own ? '' : m.sent_from === 'Meta app' ? 'Firm, sent outside Nexus' : m.sent_by_name ? m.sent_by_name + (m.kind === 'template' ? ' · template' : '') : '';
  return `<div class="messenger-bubble ${own ? 'own' : ''}${trouble ? ' social-failed' : ''}">${author ? `<span class="messenger-author">${esc(author)}</span>` : ''}<p class="social-text">${esc(m.body)}</p>${m.file ? fileBlock(m) : ''}<small>${esc(stamp(m.sent_at))}${status}</small></div>`;
 }
 function fileBlock(m) {
  const f = m.file, seen = state.media.get(m.message_id), boss = ['PARTNER', 'MANAGER'].includes(me().category_code), keep = ['image', 'document'].includes(m.kind);
  const name = f.name && m.kind === 'document' ? `<b>${esc(f.name)}</b>` : '';
  const saved = f.imported ? '<small>Saved in Incoming review.</small>' : '';
  if (seen) return `<div class="social-file">${m.kind === 'image' ? `<img src="${esc(seen.url)}" alt="Photo from the client">` : m.kind === 'audio' ? `<audio controls src="${esc(seen.url)}"></audio>` : `<video controls playsinline src="${esc(seen.url)}"></video>`}${saved}</div>`;
  if (!f.may_open) return `<div class="social-file">${name}<small>A Manager or Partner opens photos and documents.</small>${saved}</div>`;
  const gone = new Date(f.available_until).getTime() <= Date.now();
  if (gone) return `<div class="social-file">${name}<small>${f.imported ? '' : 'WhatsApp no longer keeps this file. Ask the person to send it again.'}</small>${saved}</div>`;
  const busy = state.opening.has(m.message_id) ? ' disabled' : '';
  return `<div class="social-file">${name}<div class="messenger-actions"><button type="button" data-social="file-open" data-id="${esc(m.message_id)}"${busy}>${busy ? 'Opening…' : FILE_WORD[m.kind] || 'Download'}</button>${keep && boss && !f.imported ? `<button type="button" data-social="file-keep" data-id="${esc(m.message_id)}"${busy}>Save to Incoming review</button>` : ''}</div>
   ${saved || `<small>WhatsApp keeps it until ${esc(stamp(f.available_until))}.</small>`}${m.kind === 'document' ? '<small>Nexus refuses macros and scripts, but this is not a virus scan. Open it only if you expected it. A file with a password cannot be checked.</small>' : ''}</div>`;
 }
 // Outside Meta's 24 hours: restart the chat with an approved template, for a person who agreed to WhatsApp messages.
 function restartPane(c, r) {
  const start = label => `<div class="messenger-actions"><button type="button" class="messenger-primary" data-social="restart">${label}</button></div>`, close = '<button type="button" data-social="restart">Close</button>';
  const note = `<p class="messenger-note">${esc(windowNote(c.window))}</p>`, error = `<p class="messenger-error" role="alert">${esc(state.error)}</p>`;
  if (!r) return note + '<p class="messenger-note">Ask the person to message the firm again.</p>';
  if (r.opt_in === 'Opted out') return note + '<p class="messenger-note">This person asked to stop WhatsApp messages from the firms. Use another way to reach them.</p>';
  if (r.opt_in !== 'Opted in') return note + (r.may_record ? !state.restarting ? '<p class="messenger-note">A template can restart the chat once this person’s WhatsApp opt-in is recorded.</p>' + start('Record WhatsApp opt-in') : `<form id="socialOptIn" class="social-account-form social-restart"><b>Record this person’s WhatsApp opt-in first</b>
    <p class="messenger-note">Meta allows a template only for a person who agreed to WhatsApp messages from the firm. Record it only if they did.</p>
    <label>How they agreed <input name="method" required minlength="3" maxlength="200" value="${esc(state.optIn.method || '')}" placeholder="For example: signed engagement form"></label>
    <label>Date <input type="date" name="given_on" required max="${esc(today())}" value="${esc(state.optIn.given_on || today())}"></label>
    <label>Where it is recorded <input name="evidence" required minlength="3" maxlength="500" value="${esc(state.optIn.evidence || '')}" placeholder="For example: page 4, filed in Documents"></label>
    <div class="messenger-actions"><button type="submit" class="messenger-primary"${state.busy ? ' disabled' : ''}>Save opt-in</button>${close}</div>${error}</form>`
   : '<p class="messenger-note">No WhatsApp opt-in is recorded for this person. A Supervisor, Manager or Partner records it before a template can be sent.</p>');
  if (!r.templates.length) return note + '<p class="messenger-note">No template is switched on for this account. A Partner does this under Apps & Channels, Message templates.</p>';
  if (!state.restarting) return note + start('Restart the chat with a template');
  const t = r.templates.find(x => x.template_id === state.template.id) || r.templates[0], values = state.template.id === t.template_id ? state.template.values : [];
  return `<form id="socialTemplate" class="social-account-form social-restart" data-template="${esc(t.template_id)}"><label>Restart the chat with <select name="template" data-social-template>${r.templates.map(x => `<option value="${esc(x.template_id)}"${x === t ? ' selected' : ''}>${esc(x.name.replaceAll('_', ' ') + ' (' + x.language + ')')}</option>`).join('')}</select></label>
   <div><small>The person receives</small><p class="social-text social-preview" id="socialPreview" aria-live="polite">${esc(templatePreview(t, values))}</p></div>
   <div class="social-blanks">${t.variables.map((v, i) => `<label>${esc(/^\d+$/.test(v) ? 'Blank ' + v : v.replaceAll('_', ' '))} <input data-social-blank="${i}" required maxlength="200" value="${esc(values[i] || '')}"></label>`).join('')}</div>
   <p class="messenger-note">Meta charges the firm for this message. When the person answers, you can write normally for 24 hours.</p>
   <div class="messenger-actions"><button type="submit" class="messenger-primary"${state.busy ? ' disabled' : ''}>Send template</button>${close}</div>${error}</form>`;
 }
 function threadPane() {
  const t = state.thread;
  if (!t) return head('Opening conversation', '', 'back') + '<p class="messenger-empty" role="status">Loading messages…</p>';
  const c = t.conversation, open = c.window?.open && c.account_active;
  const options = [`<option value="">Not linked to a client</option>`, ...clients().map(x => `<option value="${esc(x.client_id)}"${x.client_id === c.client_id ? ' selected' : ''}>${esc(x.company_name)}</option>`)].join('');
  return `${head(contactLabel(c), `${c.channel} · ${c.account_name}`, 'back')}
   ${c.can_reply ? `<form id="socialLink" class="social-link"><label>Name <input name="contact_name" maxlength="120" value="${esc(c.contact_name || '')}" placeholder="Who is this?"></label>
    <label>Client <select name="client_id">${options}</select></label><button type="submit">Save</button></form>` : '<p class="messenger-note">Read-only access. A Partner must grant reply access before you can change the client link or respond.</p>'}
   <div class="messenger-thread-frame"><div class="messenger-messages" id="socialMessages" tabindex="0" aria-label="Client conversation messages">${t.messages.map(bubble).join('') || '<p class="messenger-empty">No messages yet.</p>'}</div></div>
   ${open && c.can_reply ? `<form id="socialSend" class="messenger-composer"><p class="messenger-note">${esc(windowNote(c.window))}</p><div class="messenger-compose-row">
    <textarea name="body" rows="2" maxlength="4096" placeholder="Reply on ${esc(c.channel)}" aria-label="Reply"></textarea><button type="submit" class="messenger-primary"${state.sending ? ' disabled' : ''}>Send</button></div>
    <p class="messenger-error" role="alert">${esc(state.error)}</p></form>`
   : !c.can_reply || !c.account_active ? `<p class="messenger-note">${esc(!c.can_reply ? 'Reply access has not been granted for this account.' : 'This account is switched off. A Partner can switch it on under Apps & Channels.')}</p>` : restartPane(c, t.restart)}`;
 }
 function accountsPane() {
  const list = state.accounts || [];
  const setup = state.setup || {};
  const warn = [!setup.webhook ? 'The server does not have the Meta app secret and webhook verify token yet, so messages cannot arrive.' : '',
   !setup.vault ? 'The credential vault key is not configured, so tokens cannot be saved.' : ''].filter(Boolean);
  const rows = list.map(a => `<article class="messenger-group"><div class="messenger-row-top"><b>${CHANNEL_ICON[a.channel] || ''} ${esc(a.display_name)}</b>${state.canManage ? `<span>${a.channel === 'WhatsApp' ? `<button type="button" data-social="templates" data-id="${esc(a.account_id)}">Message templates</button> ` : ''}<button type="button" data-social="account-edit" data-id="${esc(a.account_id)}">Edit</button></span>` : ''}</div>
   <small>${esc(a.channel)} · ${esc(a.firm_code)} · ID ${esc(a.external_id)} · ${a.is_active ? 'On' : 'Off'} · ${a.has_token ? 'Token saved ' + esc(stamp(a.token_set_at)) + (a.token_set_by_name ? ' by ' + esc(a.token_set_by_name) : '') : 'No token'}</small></article>`).join('');
  return head('Apps & Channels', 'Manage client communication connections', 'back') + `<div class="messenger-scroll">
   ${warn.map(w => `<p class="messenger-note" role="status">${esc(w)}</p>`).join('')}
   ${rows || '<p class="messenger-empty">No accounts connected yet.</p>'}
   ${state.canManage ? `<div class="messenger-actions"><button type="button" class="messenger-primary" data-social="account-new">Connect an account</button>
    <button type="button" data-social="access-manage">Manage staff access</button></div>
    <article class="messenger-group"><b>X</b><small>Not connected. A Partner must configure X account authorization before direct messages can be enabled. Public posting is unavailable here.</small></article>
    <article class="messenger-group"><b>Email · Google Workspace / Gmail</b><small>Not connected. Gmail connection is planned for a later step.</small></article>` : '<p class="messenger-note">Only a Partner can manage Apps & Channels.</p>'}
   ${state.editing ? accountForm(state.editing) : ''}</div>`;
 }
 function accessPane() {
  const accounts = state.accounts || [], selectedAccount = state.accessAccount || accounts[0]?.account_id || '';
  const staff = state.access?.staff || [], selected = staff.find(s => s.staff_id === state.accessStaff) || staff[0];
  const choices = staff.map(s => `<option value="${esc(s.staff_id)}"${s.staff_id === selected?.staff_id ? ' selected' : ''}>${esc(nameAndNumber(s))}${s.can_read ? s.expired ? ' · Expired' : s.can_reply ? ' · Reply access' : ' · Read only' : ' · No access'}</option>`).join('');
  const grants = staff.filter(s => s.access_id).map(s => `<article class="messenger-group"><div class="messenger-row-top"><b>${esc(s.full_name)}</b><small>${s.expired ? 'Expired' : s.can_reply ? 'Can read and reply' : s.can_read ? 'Read only' : 'Access not active'} · ends ${esc(s.expires_on || '')}</small></div>
   <small>${esc(s.reason || '')}</small><div class="messenger-actions"><button type="button" data-social="access-revoke" data-id="${esc(s.access_id)}">${s.expired ? 'Remove expired grant' : 'Revoke access'}</button></div></article>`).join('');
  return head('Manage Client Inbox access', 'Grant access to a specific account and staff member', 'back') + `<div class="messenger-scroll">
   <form id="socialAccess" class="social-account-form"><label>Account <select name="account_id" data-social-access-account required>${accounts.map(a => `<option value="${esc(a.account_id)}"${a.account_id === selectedAccount ? ' selected' : ''}>${esc(a.channel + ' · ' + a.display_name)}</option>`).join('')}</select></label>
    ${state.access ? `<label>Staff member <select name="staff_id" data-social-access-staff required>${choices || '<option value="">No eligible assigned staff</option>'}</select></label>
    ${selected ? `<label><input type="checkbox" name="can_read"${selected.can_read && !selected.expired ? ' checked' : ''}> Can read messages</label>
     <label><input type="checkbox" name="can_reply"${selected.can_reply && !selected.expired ? ' checked' : ''}> Can reply to clients</label>
     <label>Access ends <input type="date" name="expires_on" required min="${esc(state.access.today || '')}" max="${esc(selected.contract_end_date || '')}" value="${esc(selected.expires_on && !selected.expired ? selected.expires_on : '')}"></label>
     <label>Reason <input name="reason" maxlength="1000" minlength="10" required placeholder="Why this person needs client-message access" value="${esc(selected.reason || '')}"></label>` : ''}` : '<p class="messenger-note">Choose a connected account to load its eligible staff list.</p>'}
    <p class="messenger-note">Only active Managers, Supervisors and Assistants assigned to the account’s firm can receive a grant. Access expires within 12 months or at the staff contract end date. Partners retain oversight.</p>
    <div class="messenger-actions"><button type="submit" class="messenger-primary"${selected ? '' : ' disabled'}>Save staff access</button><button type="button" data-social="back">Back</button></div><p class="messenger-error" role="alert">${esc(state.error)}</p></form>
   <h3>Current and expired grants</h3>${grants || '<p class="messenger-empty">No staff grants for this account.</p>'}
   ${staff.some(s => s.access_id) ? '<label>Reason for revoking <input id="socialRevokeReason" minlength="3" maxlength="1000" placeholder="Why access is being removed"></label>' : ''}</div>`;
 }
 function templatesPane() {
  const account = (state.accounts || []).find(a => a.account_id === state.templatesAccount), list = state.templates || [];
  const rows = list.map(t => `<article class="messenger-group"><div class="messenger-row-top"><b>${esc(t.name)}</b>${t.is_on || !t.problem && t.meta_status === 'APPROVED' ? `<button type="button" data-social="template-switch" data-id="${esc(t.template_id)}" aria-pressed="${t.is_on}"${state.busy ? ' disabled' : ''}>${t.is_on ? 'Switch off' : 'Switch on'}</button>` : ''}</div>
   <small>${t.is_on ? 'On' : 'Off'} · ${esc(t.language)} · Meta: ${esc(t.meta_status.toLowerCase())}${t.problem ? ' · Not usable here. ' + esc(t.problem) : ''}</small><p class="social-text social-preview">${esc([t.header, t.body, t.footer].filter(Boolean).join('\n\n'))}</p></article>`).join('');
  const s = state.sample;
  return head('Message templates', account ? account.display_name : '', 'accounts') + `<div class="messenger-scroll">
   <p class="messenger-note">Staff use a template to restart a WhatsApp chat after 24 hours. Meta approves each text first, then you switch it on here.</p>
   <div class="messenger-actions"><button type="button" class="messenger-primary" data-social="templates-refresh"${state.busy ? ' disabled' : ''}>${state.busy ? 'Working…' : 'Get templates from Meta'}</button></div>
   <p class="messenger-error" role="alert">${esc(state.error)}</p>
   ${rows || `<p class="messenger-empty">${state.templates ? 'No templates yet. Press Get templates from Meta.' : 'Loading…'}</p>`}
   ${s ? `<details class="messenger-group"><summary>A first template you can submit to Meta</summary><p>In WhatsApp Manager, open Message templates and create one with these details.</p><p>Name: <b>${esc(s.name)}</b><br>Category: ${esc(s.category)}<br>Language: ${esc(s.language)}</p><p class="social-text social-preview">${esc(s.body)}</p><p>Blank 1 is the person’s name, 2 is the firm, 3 is the subject. Meta decides whether to approve it.</p></details>` : ''}</div>`;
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
 function captureAccountDraft(form) {
  if (!form || !state.editing) return;
  const fields = form.elements;
  state.editing = {...state.editing,
   firm_id: fields.firm_id?.value ?? state.editing.firm_id ?? '',
   channel: fields.channel?.value || state.editing.channel || 'WhatsApp',
   display_name: fields.display_name?.value ?? '',
   external_id: fields.external_id?.value ?? '',
   business_account_id: fields.business_account_id?.value ?? '',
   access_token: fields.access_token?.value ?? '',
   is_active: !!fields.is_active?.checked};
 }
 function paint(layout = layoutRef, {force = false, captureDraft = true} = {}) {
  layoutRef = layout || layoutRef;
  const host = layoutRef;
  if (!host) return;
  const accountFormElement = host.querySelector('#socialAccount');
  // Timer refreshes must not replace an account form while someone is typing. Replacing the
  // node also steals focus, which makes the fields appear to jump.
  if (!force && state.view === 'accounts' && state.editing && accountFormElement) {onChange();return;}
  // A recording that is playing is not cut off by the timer.
  if (!force && state.view === 'thread' && [...(host.querySelectorAll?.('#socialMessages audio,#socialMessages video') || [])].some(x => !x.paused && !x.ended)) {onChange();return;}
  if (captureDraft && accountFormElement && state.editing) captureAccountDraft(accountFormElement);
  const accessTokenDraft = state.editing?.access_token || '';
  host.classList.toggle('messenger-show-detail', state.view !== 'list');
  const detail = state.view === 'thread' ? threadPane() : state.view === 'accounts' ? accountsPane() : state.view === 'access' ? accessPane() : state.view === 'templates' ? templatesPane()
   : '<div class="messenger-placeholder"><h3>Select a WhatsApp, Facebook or Instagram conversation</h3></div>';
  const draft = host.querySelector('#socialSend textarea')?.value || '';
  const html = `<aside class="messenger-list" aria-label="Client conversations">${listPane()}</aside><section class="messenger-detail" aria-label="Client conversation">${detail}</section>`;
  // Nothing new in an open chat: leave the page alone, so typing in a template or reading an earlier message is not disturbed.
  if (!force && state.view === 'thread' && painted?.host === host && painted.html === html && host.querySelector('#socialMessages')) {onChange();return;}
  const focus = state.view === 'thread' && globalThis.document?.activeElement?.closest?.('#socialTemplate,#socialOptIn,#socialSend') ? document.activeElement : null;
  const focusAt = focus && host.contains(focus) ? {pick: focus.dataset.socialBlank !== undefined ? `[data-social-blank="${focus.dataset.socialBlank}"]` : `#${focus.form?.id} [name="${focus.name}"]`, at: ['text', 'textarea'].includes(focus.type) ? focus.selectionStart : null} : null;
  host.innerHTML = html;painted = {host, html};
  const accessTokenField = host.querySelector('#socialAccount [name=access_token]');
  if (accessTokenField && accessTokenDraft) accessTokenField.value = accessTokenDraft;
  // Keep a typed token in the password input only; do not retain it in module state after repaint.
  if (state.editing && Object.hasOwn(state.editing, 'access_token')) delete state.editing.access_token;
  const ta = host.querySelector('#socialSend textarea');
  if (ta && draft) ta.value = draft;
  if (focusAt) {const again = host.querySelector(focusAt.pick);again?.focus();if (focusAt.at !== null) again?.setSelectionRange?.(focusAt.at, focusAt.at);}
  const box = host.querySelector('#socialMessages');
  if (box) box.scrollTop = box.scrollHeight;
  onChange();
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
   const next = r.conversations || [], before = new Map(state.list.map(c => [c.conversation_id, c]));
   const incoming = state.loaded ? next.filter(c => c.last_direction === 'Inbound' && Number(c.unread) > Number(before.get(c.conversation_id)?.unread || 0)
    && !(state.view === 'thread' && state.selected === c.conversation_id)) : [];
   state.list = next;state.setup = r.setup || null;state.canManage = !!r.can_manage;state.hasAccess = !!r.has_access;state.loaded = true;
   if (incoming.length) onInbound(incoming);
  } catch (e) { state.loaded = true;notice(e.message, true); }
  if (state.view === 'thread' && state.selected) await loadThread(state.selected, true);
  else paint();
  onChange();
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
  onChange();
 }
 async function open(id) {
  clearThread();state.view = 'thread';state.selected = id;state.thread = null;state.error = '';paint();
  await loadThread(id);
  layoutRef?.querySelector('#socialSend textarea')?.focus();
 }
 async function openInbox() {
  state.view = 'list';state.selected = null;state.thread = null;state.editing = null;state.error = '';
  await refresh();
 }
 async function showAccounts() {
  state.view = 'accounts';state.selected = null;state.editing = null;state.error = '';paint();
  try {
   const r = await request({action: 'social_accounts_read'});
   state.accounts = r.accounts || [];state.canManage = !!r.can_manage;state.setup = r.setup || state.setup;
  } catch (e) { notice(e.message, true); }
  paint();
 }
 async function loadAccess(account) {
  state.accessAccount = account;state.access = null;state.accessStaff = null;paint();
  if (!account) return;
  try { state.access = await request({action: 'social_access_read', account_id: account});state.accessStaff = state.access.staff?.[0]?.staff_id || null; }
  catch (e) { notice(e.message, true); }
  paint();
 }
 async function showTemplates(id, refresh = false) {
  state.view = 'templates';state.templatesAccount = id;state.error = '';state.busy = true;if (!refresh) state.templates = null;paint();
  try {const r = await request({action: refresh ? 'social_templates_refresh' : 'social_templates_read', account_id: id});if (state.templatesAccount !== id) return;state.templates = r.templates || [];state.sample = r.sample || null;if (refresh) notice('The templates are up to date.');}
  catch (e) {state.error = e.message;state.templates ||= [];}
  finally {state.busy = false;}
  if (state.view === 'templates') paint();
 }
 async function openFile(id) {
  const m = state.thread?.messages.find(x => x.message_id === id), chat = state.selected;
  if (!m?.file || state.opening.has(id)) return;
  state.opening.add(id);paint();
  try {
   const blob = await request({action: 'social_media_open', message_id: id}, {blob: true}), url = URL.createObjectURL(blob);
   if (m.kind === 'document') {
    const a = document.createElement('a');a.href = url;a.download = m.file.name || 'WhatsApp file';a.click();setTimeout(() => URL.revokeObjectURL(url), 60000);
   } else if (state.selected === chat) state.media.set(id, {url}); else URL.revokeObjectURL(url);
  } catch (e) {notice(e.message, true);}
  state.opening.delete(id);paint();
 }
 async function keepFile(id) {
  if (state.opening.has(id)) return;
  state.opening.add(id);paint();
  try {await request({action: 'incoming_whatsapp_import', message_id: id});notice('Saved to Incoming review as a restricted file. Review it there before filing.');}
  catch (e) {notice(e.message, true);}
  state.opening.delete(id);await loadThread(state.selected, true);
 }
 async function sendTemplate(form) {
  if (state.busy) return;
  const id = state.selected, template_id = form.dataset.template, values = [...form.querySelectorAll('[data-social-blank]')].map(x => x.value);
  state.template = {id: template_id, values};state.busy = true;state.error = '';paint();
  try {
   const r = await request({action: 'social_template_send', conversation_id: id, template_id, values});
   if (state.selected === id) {if (r.ok) {state.template = {id: '', values: []};state.restarting = false;notice('Template sent.');} else state.error = r.error || 'The template was not sent.';}
  } catch (e) {if (state.selected === id) state.error = e.message;}
  state.busy = false;await loadThread(state.selected, true);await refreshListOnly();
 }
 async function saveOptIn(form) {
  if (state.busy) return;
  const id = state.selected;state.optIn = Object.fromEntries(new FormData(form));state.busy = true;state.error = '';paint();
  try {await request({action: 'social_opt_in_add', conversation_id: id, ...state.optIn});state.optIn = {};notice('WhatsApp opt-in saved.');}
  catch (e) {if (state.selected === id) state.error = e.message;}
  state.busy = false;await loadThread(state.selected, true);
 }
 async function click(b) {
  const a = b.dataset.social, id = b.dataset.id;
  if (a === 'back-chats') return onBack();
  if (a === 'back') {clearThread();state.view = 'list';state.selected = null;state.thread = null;state.editing = null;state.error = '';paint();return;}
  if (a === 'filter') {state.filter = id;for (const t of layoutRef.querySelectorAll('[data-social="filter"]')) t.setAttribute('aria-pressed', String(t.dataset.id === id));paintList();return;}
  if (a === 'open') return open(id);
  if (a === 'accounts') return showAccounts();
  if (a === 'templates') return showTemplates(id);
  if (a === 'templates-refresh') return showTemplates(state.templatesAccount, true);
  if (a === 'template-switch') {
   if (state.busy) return;
   const t = state.templates.find(x => x.template_id === id);state.busy = true;state.error = '';paint();
   try {state.templates = (await request({action: 'social_template_switch', account_id: state.templatesAccount, template_id: id, is_on: !t.is_on})).templates || [];}
   catch (e) {state.error = e.message;}
   state.busy = false;return paint();
  }
  if (a === 'restart') {state.restarting = !state.restarting;state.error = '';paint();if (state.restarting) layoutRef.querySelector('.social-restart input')?.focus();return;}
  if (a === 'file-open') return openFile(id);
  if (a === 'file-keep') return keepFile(id);
  if (a === 'access-manage') {state.view = 'access';state.error = '';if (!state.accounts) await showAccounts();return loadAccess(state.accounts?.[0]?.account_id || '');}
  if (a === 'access-revoke') {
   const reason = layoutRef?.querySelector('#socialRevokeReason')?.value || '';
   if (reason.trim().length < 3) {state.error = 'Record why access is being removed.';paint();return;}
   await request({action: 'social_access_revoke', access_id: id, reason});notice('Client Inbox access revoked.');return loadAccess(state.accessAccount);
  }
  if (a === 'account-new') {state.editing = {channel: 'WhatsApp', firm_id: data()?.firms?.[0]?.firm_id, is_active: true};state.error = '';paint();layoutRef.querySelector('#socialAccount [name=display_name]')?.focus();return;}
  if (a === 'account-edit') {state.editing = {...(state.accounts || []).find(x => x.account_id === id)};state.error = '';paint();return;}
  if (a === 'account-cancel') {state.editing = null;state.error = '';state.savingAccount = false;paint();return;}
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
  if (state.savingAccount) return;
  state.savingAccount = true;
  const saveButton = form.querySelector('button[type="submit"]');
  const cancelButton = form.querySelector('[data-social="account-cancel"]');
  if (saveButton) {saveButton.disabled = true;saveButton.textContent = 'Saving…';}
  if (cancelButton) cancelButton.disabled = true;
  try {
   const f = new FormData(form), e = state.editing || {};
   const payload = {action: 'social_account_save', account_id: e.account_id || null, revision: e.revision, firm_id: f.get('firm_id'), channel: f.get('channel'),
    display_name: f.get('display_name'), external_id: f.get('external_id'), business_account_id: f.get('business_account_id'), access_token: f.get('access_token') || '',
    is_active: f.get('is_active') === 'on'};
   await request(payload);
   state.savingAccount = false;
   form.elements.access_token.value = '';
   notice('Account saved. The token is stored encrypted.');
   await showAccounts();
  } catch (err) {
   state.savingAccount = false;state.error = err.message;form.elements.access_token.value = '';
   const visibleToken = layoutRef?.querySelector('#socialAccount [name=access_token]');if (visibleToken) visibleToken.value = '';
   if (state.editing) state.editing = {...state.editing, access_token: ''};
   paint(layoutRef,{force:true});
  }
 }
 async function saveAccess(form) {
  const f = new FormData(form), canRead = f.get('can_read') === 'on', canReply = f.get('can_reply') === 'on';
  if (!canRead) {state.error = 'Select read access. Use Revoke access to remove an existing grant.';paint();return;}
  try {
   await request({action: 'social_access_set', account_id: f.get('account_id'), staff_id: f.get('staff_id'), can_read: canRead, can_reply: canReply,
    expires_on: f.get('expires_on'), reason: f.get('reason')});
   notice('Client Inbox access saved.');return loadAccess(state.accessAccount);
  } catch (e) {state.error = e.message;paint();}
 }
 let badgeUnread=0,badgeEpoch=0,badgePending=null;
 const unread = () => state.loaded?state.list.reduce((n, c) => n + Number(c.unread || 0), 0):badgeUnread;
 async function refreshBadge(){
  if(!socialAllowed(me().category_code)||badgePending)return badgePending;
  const actor=me().staff_id,epoch=badgeEpoch;
  const pending=(async()=>{
   try{const r=await request({action:'social_badge'});if(actor===me().staff_id&&epoch===badgeEpoch&&Number.isInteger(r?.unread)&&r.unread>=0){badgeUnread=r.unread;onChange();}}catch{/* Denied rights or transport failure must not open the Inbox. */}
  })().finally(()=>{if(badgePending===pending)badgePending=null;});
  badgePending=pending;return pending;
 }
 function bind(doc = document) {
  doc.addEventListener('click', e => {
   const b = e.target.closest?.('[data-social]');
   if (b && layoutRef?.contains(b)) {e.preventDefault();void click(b).catch(err => notice(err.message, true));}
  });
  doc.addEventListener('submit', e => {
   if (!layoutRef?.contains(e.target)) return;
   if (e.target.id === 'socialSend') {e.preventDefault();void send(e.target);}
   if (e.target.id === 'socialTemplate') {e.preventDefault();void sendTemplate(e.target);}
   if (e.target.id === 'socialOptIn') {e.preventDefault();void saveOptIn(e.target);}
   if (e.target.id === 'socialLink') {e.preventDefault();void saveLink(e.target);}
   if (e.target.id === 'socialAccount') {e.preventDefault();void saveAccount(e.target);}
   if (e.target.id === 'socialAccess') {e.preventDefault();void saveAccess(e.target);}
  });
  doc.addEventListener('input', e => {if (e.target.id === 'socialSearch' && layoutRef?.contains(e.target)) {state.query = e.target.value;paintList();return;}
   const form = e.target.form;
   if (!form || !layoutRef?.contains(form)) return;
   // What is typed is kept, so a refresh of the chat does not lose it.
   if (form.id === 'socialOptIn') state.optIn = Object.fromEntries(new FormData(form));
   if (form.id === 'socialTemplate' && e.target.dataset.socialBlank !== undefined) {
    const t = state.thread?.restart?.templates.find(x => x.template_id === form.dataset.template);if (!t) return;
    state.template = {id: t.template_id, values: [...form.querySelectorAll('[data-social-blank]')].map(x => x.value)};
    form.querySelector('#socialPreview').textContent = templatePreview(t, state.template.values);
   }});
  doc.addEventListener('change', e => {
   if (e.target.matches?.('[data-social-template]')) {state.template = {id: e.target.value, values: []};state.error = '';paint(layoutRef, {force: true});return;}
   if (e.target.matches?.('[data-social-access-account]')) {void loadAccess(e.target.value);return;}
   if (e.target.matches?.('[data-social-access-staff]')) {state.accessStaff = e.target.value;paint();return;}
   if (e.target.matches?.('#socialAccess [name=can_reply]') && e.target.checked) {const read=layoutRef?.querySelector('#socialAccess [name=can_read]');if(read)read.checked=true;}
   if (e.target.matches?.('[data-social-channel]') && state.editing) {
    const previousChannel = state.editing.channel;
    captureAccountDraft(e.target.form);
    if (previousChannel !== e.target.value) state.editing = {...state.editing, channel: e.target.value, display_name: '', external_id: '', business_account_id: '', access_token: ''};
    paint(layoutRef,{force:true,captureDraft:false});
   }
  });
  doc.addEventListener('keydown', e => {if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.target.matches?.('#socialSend textarea')) {e.preventDefault();e.target.form.requestSubmit();}});
 }
 function reset() {clearThread();painted=null;badgeEpoch++;badgePending=null;badgeUnread=0;Object.assign(state, {view: 'list', list: [], selected: null, thread: null, filter: 'All', query: '', accounts: null, editing: null, access: null, accessAccount: null, accessStaff: null, setup: null, hasAccess: false, canManage: false, sending: false, savingAccount: false, error: '', loaded: false, templates: null, templatesAccount: null, sample: null, busy: false});layoutRef = null;}
 return {paint, refresh, refreshBadge, open, openInbox, openAccounts: showAccounts, bind, reset, unread, allowed: () => socialAllowed(me().category_code), state};
}


