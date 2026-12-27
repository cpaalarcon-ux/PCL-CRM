// Read-only bootstrap of the one authorized previous staged CI observation.
// Never print raw CI logs. Fail closed and don't recreate a saved year.
import fs from 'node:fs';
import path from 'node:path';
const text=fs.readFileSync(0,'utf8');
const lines=text.split('\n').filter(x=>x.includes('UAT YEAR SAVE EVIDENCE '));
if(!lines.length){console.log('No previous 2030 evidence found; current staging fixture guard remains authoritative.');process.exit(0);}
if(lines.length!==1)throw Error('Ambiguous previous financial-year evidence');
const marker='UAT YEAR SAVE EVIDENCE ';
const e=JSON.parse(lines[0].slice(lines[0].indexOf(marker)+marker.length));
const fields=['staff-client-year-save-flow.mjs','staff-ledger.mjs','supabase/functions/staff-workspace-v12/ledger-actions.ts'];
if(e.commit!=='aba89f02fb635f66bc2f0a415d4bf92bb6ca087b'||e.writes!==1||e.readback!==true||!Number.isFinite(e.ms)||e.ms<0||e.ms>=3000||!(/^[a-f0-9]{64}$/.test(e.modalSha256))||fields.some(f=>!(/^[a-f0-9]{40}$/.test(e.blobs?.[f]||'')))||!text.includes('PERF PASS PARTNER save fictional client financial year'))throw Error('Previous 2030 observation does not satisfy the exact independent proof requirements');
if(process.env.GITHUB_ACTIONS!=='true'||!process.env.RUNNER_TEMP)throw Error('Run only in the exact staging workflow');
const proof={...e,run:'51074775579',job:157710915304};
fs.writeFileSync(path.join(process.env.RUNNER_TEMP,'pcl-upstream-year-proof','pcl-uat-year-evidence.json'),JSON.stringify(proof),{mode:0o600,flag:'wx'});
console.log('Imported a recorded one-time 2030 save and read-back; source hashes will be checked again.');
