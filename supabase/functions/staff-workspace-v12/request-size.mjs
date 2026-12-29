// How large a JSON request may be, by action. Only an evidence register batch (up to 100 sections, each with its own
// conclusion and references) and a client's KRA general ledger (the file itself) are allowed past the ordinary limits; every other action keeps the limit it had.
const ORDINARY=30000,APPROVAL_BATCH=60000;
export const EVIDENCE_BATCH=400000,KRA_LEDGER_FILE=6000000;
const LIMITS={settings_approval_batch_approve:APPROVAL_BATCH,client_setup_evidence_preview:EVIDENCE_BATCH,client_setup_evidence_record:EVIDENCE_BATCH,kra_ledger_upload:KRA_LEDGER_FILE};
export const REQUEST_MAX=KRA_LEDGER_FILE;
export const requestTooLarge=(length,action)=>length>(Object.hasOwn(LIMITS,String(action))?LIMITS[action]:ORDINARY);
