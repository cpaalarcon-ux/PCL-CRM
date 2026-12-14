// iTax internal codes register (14 Dec 2026). One code per client, held in the existing credential vault row (KRA_ITAX), so the register,
// every compliance task and the client file all read and change the same record. Access is compliance-level (see the migration
// 20261230110000_itax_internal_codes.sql): the database decides who may see or change a code. Codes are sealed here before they reach the
// database, are never returned by the list, and are never written to any log; each reveal and change records who and when only.
import {fail, uuid} from './validation.mjs';
import {validVaultKeyVersion, sealClientPassword, openClientPassword} from './credential-vault-crypto.mjs';

const TYPE = 'KRA_ITAX';
const ACTIONS = ['internal_code_list', 'internal_code_reveal', 'internal_code_change'];
const activeVersion = () => Deno.env.get('PCL_CLIENT_VAULT_ACTIVE_KEY') || '';
const versionKey = (version: string) => validVaultKeyVersion(version) ? Deno.env.get('PCL_CLIENT_VAULT_KEY_' + version) : undefined;
const configured = () => /^[0-9a-f]{64}$/i.test(versionKey(activeVersion()) || '');
const MAX_BYTES = 1024;

// Shared with the browser check: the code must be typed twice, the same both times, with no control characters and at most 1,024 bytes.
export function internalCodeProblem(code: unknown, confirm: unknown): string {
 if (typeof code !== 'string' || !code) return 'Enter the new internal code.';
 if (new TextEncoder().encode(code).length > MAX_BYTES) return 'The internal code is too long (1,024 bytes at most).';
 if (/[\u0000-\u001f\u007f]/.test(code)) return 'The internal code cannot contain line breaks or control characters.';
 if (code !== confirm) return 'The two codes do not match. Type the same code in both boxes.';
 return '';
}

export async function internalCodeAction(tx: any, actor: any, p: any) {
 if (!ACTIONS.includes(p?.action)) return;
 if (p.action === 'internal_code_list') {
  const q = typeof p.search === 'string' ? p.search.trim().slice(0, 100) : '';
  const only = p.client_id ? uuid(p.client_id).toLowerCase() : null;
  const rows = await tx`select * from erp_private.internal_code_register(${q},${only})`;
  if (only && !rows.length) fail(403, 'Internal codes are open to staff with compliance access for clients on a Tax Compliance project.');
  return {
   configured: configured(),
   clients: rows.map((r: any) => ({client_id: r.client_id, company_name: r.company_name, trading_name: r.trading_name, kra_pin: r.kra_pin,
    has_code: r.has_code, revision: r.revision, updated_at: r.updated_at, updated_by: r.updated_by_name, can_edit: !!r.can_edit})),
  };
 }
 const client = uuid(p.client_id).toLowerCase(), editing = p.action === 'internal_code_change';
 const [access] = await tx`select erp_private.internal_code_scope(${client}) as can_view, erp_private.internal_code_scope(${client},true) as can_edit`;
 if (!access?.can_view || (editing && !access.can_edit)) fail(403, 'Internal codes are open to staff with compliance access for clients on a Tax Compliance project.');
 if (!configured()) fail(503, 'The internal code store has not been set up yet. Ask your administrator to add the vault key.');
 const log = async (action: string, revision: number) => {
  await tx`insert into erp_private.client_credential_events(client_id,credential_type,actor_id,actor_auth_id,credential_revision,action)
   values (${client},${TYPE},${actor.staff_id},${actor.auth_user_id},${revision},${action})`;
 };
 await tx`select pg_advisory_xact_lock(hashtextextended(${client + ':' + TYPE + ':credential'},0))`;
 if (!editing) {
  const [entry] = await tx`select nonce,ciphertext,key_version,revision from erp_private.client_credentials
   where client_id=${client} and credential_type=${TYPE}`;
  if (!entry) fail(404, 'No internal code has been saved for this client yet.');
  let code: string;
  try {
   code = await openClientPassword(versionKey(entry.key_version), client, TYPE, entry.key_version, entry);
  } catch {
   fail(503, 'This internal code is temporarily unavailable. Ask your administrator to check the vault keys.');
  }
  await log('REVEAL', entry.revision);
  return {code: code!};
 }
 const problem = internalCodeProblem(p.code, p.confirm);
 if (problem) fail(400, problem);
 if (!Number.isSafeInteger(p.revision) || p.revision < 0) fail(400, 'Refresh the list before saving.');
 const [c] = await tx`select kra_pin from erp_private.internal_code_register('',${client})`;
 if (!c?.kra_pin) fail(409, 'Record the client\'s KRA PIN before saving an internal code.');
 const version = activeVersion();
 const {nonce, ciphertext} = await sealClientPassword(versionKey(version), client, TYPE, version, p.code);
 const saved = p.revision === 0
  ? await tx`insert into erp_private.client_credentials(client_id,credential_type,username,nonce,ciphertext,key_version,updated_by)
     values (${client},${TYPE},${c.kra_pin},${nonce},${ciphertext},${version},${actor.staff_id})
     on conflict do nothing returning revision,updated_at`
  : await tx`update erp_private.client_credentials
     set username=${c.kra_pin},nonce=${nonce},ciphertext=${ciphertext},key_version=${version},updated_by=${actor.staff_id},
      updated_at=now(),revision=revision+1 where client_id=${client} and credential_type=${TYPE} and revision=${p.revision}
     returning revision,updated_at`;
 if (!saved.length) fail(409, 'Someone else changed this internal code a moment ago. Close the window and open it again.');
 await log('UPDATE', saved[0].revision);
 return {client_id: client, revision: saved[0].revision, updated_at: saved[0].updated_at, updated_by: actor.full_name || null};
}
