// WhatsApp templates for the Client Inbox: reading the list from Meta, filling in the blanks and the request that sends one.
// Pure rules; nothing here touches the database.
import {graphVersion, readSendResult, whatsappUserId} from './social-rules.mjs';
import {longNumbers} from './letter-delivery.mjs';

// The text a Partner can submit to Meta for a first template. Meta wants a Utility message to be about something the person already asked for.
export const SAMPLE_TEMPLATE = {name: 'client_chat_follow_up', category: 'Utility', language: 'English (en)',
 body: 'Hello {{1}}, this is {{2}} about your earlier message on {{3}}. Reply here so that we can continue. Reply STOP to stop WhatsApp messages from our firms.'};

export const templatesUrl = (waba, version) => `https://graph.facebook.com/${graphVersion(version)}/${waba}/message_templates?fields=name,language,status,category,parameter_format,components&limit=200`;

const clip = (v, n) => typeof v === 'string' ? v.slice(0, n) : '';
// One template as Nexus keeps it. problem says why staff cannot use it here.
export function readTemplate(t) {
 const name = String(t?.name || ''), language = String(t?.language || '');
 if (!/^[a-z0-9_]{1,512}$/.test(name) || !/^[a-z]{2,3}(_[A-Za-z]{2,4})?$/.test(language)) return null;
 const parts = Array.isArray(t.components) ? t.components : [], part = type => parts.find(c => String(c?.type).toUpperCase() === type);
 const head = part('HEADER'), body = clip(part('BODY')?.text, 2000), footer = clip(part('FOOTER')?.text, 200), buttons = part('BUTTONS')?.buttons || [];
 if (!body) return null;
 const variables = [...new Set([...body.matchAll(/\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g)].map(m => m[1]))], named = String(t.parameter_format || '').toUpperCase() === 'NAMED';
 if (!named) variables.sort((a, b) => Number(a) - Number(b));
 const category = clip(String(t.category || '').toUpperCase(), 40), meta_status = clip(String(t.status || '').toUpperCase(), 40) || 'UNKNOWN';
 const text = head && String(head.format).toUpperCase() === 'TEXT' ? clip(head.text, 200) : '';
 const problem = category !== 'UTILITY' ? 'Only Utility templates are used here. Marketing and sign-in code templates are not.'
  : head && !text ? 'It needs a file or picture at the top, which the Client Inbox does not send.'
  : /\{\{/.test(text) ? 'It has a blank in its heading, which the Client Inbox does not fill in.'
  : buttons.some(b => !['QUICK_REPLY', 'PHONE_NUMBER', 'URL'].includes(String(b?.type).toUpperCase()) || /\{\{/.test(String(b?.url || ''))) ? 'It has a button that needs its own value.'
  : parts.some(c => !['HEADER', 'BODY', 'FOOTER', 'BUTTONS'].includes(String(c?.type).toUpperCase())) ? 'It has a part the Client Inbox does not support.'
  : !named && variables.some((v, i) => v !== String(i + 1)) ? 'Its blanks are not numbered 1, 2, 3.' : null;
 return {name, language, category, meta_status, header: text, body, footer, variables, named, problem};
}

// Values as Meta accepts them: one line, no long runs of spaces. Returns {values} or {error}.
export function checkValues(template, input) {
 const list = Array.isArray(input) ? input : [];
 if (list.length !== template.variables.length) return {error: 'Fill in every blank of the template.'};
 const values = list.map(v => typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '');
 if (values.some(v => !v)) return {error: 'Fill in every blank of the template.'};
 if (values.some(v => v.length > 200)) return {error: 'Keep each blank to 200 characters.'};
 if (values.some(v => longNumbers(v))) return {error: 'WhatsApp does not allow full account, ID or PIN numbers. Take the number out of the message.'};
 if (renderTemplate(template, values).length > 1024) return {error: 'The message is too long for WhatsApp. Shorten what you filled in.'};
 return {values};
}
export function renderTemplate(template, values) {
 const body = template.body.replace(/\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g, (_, k) => values[template.variables.indexOf(k)] ?? '');
 return [template.header, body, template.footer].filter(Boolean).join('\n\n');
}
export function templateRequest({external_id, contact_id, template, values, version}) {
 const parameters = values.map((text, i) => ({type: 'text', ...(template.named ? {parameter_name: template.variables[i]} : {}), text}));
 return {url: `https://graph.facebook.com/${graphVersion(version)}/${external_id}/messages`, body: {messaging_product: 'whatsapp', recipient_type: 'individual',
  ...(whatsappUserId(contact_id) ? {recipient: contact_id} : {to: contact_id}), type: 'template',
  template: {name: template.name, language: {code: template.language}, ...(parameters.length ? {components: [{type: 'body', parameters}]} : {})}}};
}
export function readTemplateResult(status, json) {
 const out = readSendResult(status, json);
 if (!out.ok && [132000, 132001, 132005, 132007, 132012, 132015, 132016].includes(Number(json?.error?.code)))
  return {ok: false, error: 'WhatsApp refused the template. A Partner gets the list from Meta again under Apps & Channels and checks its approval.'};
 return out;
}
