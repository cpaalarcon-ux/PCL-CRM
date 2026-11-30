import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {createAuditUI} from '../staff-audit.mjs';
import {auditEvidenceIssue,auditLocationRef} from '../supabase/functions/staff-workspace-v12/audit-evidence-rules.mjs';

test('audit evidence references distinguish the engagement year and physical location',()=>{
 assert.equal(auditLocationRef('Example Energy','2026-06-30','4','12'),'AUD-EXAMPLE-2026-BOX04-FILE12');
 assert.equal(auditEvidenceIssue({evidence_storage:'Physical',evidence_box_ref:'Box 4'}),'Record both the box and file references for physical audit evidence.');
 assert.equal(auditEvidenceIssue({evidence_storage:'Both',evidence_box_ref:'Box 4',evidence_file_ref:'File 12'}),'Link the digital working-paper document for this audit engagement.');
 assert.equal(auditEvidenceIssue({evidence_storage:'Digital',evidence_document_id:'file'}),'');
});

test('the audit migration preserves old records and blocks incomplete physical or digital evidence on sign-off',async t=>{
 const db=new PGlite();t.after(()=>db.close());
 await db.exec("create schema erp_private;create table erp_private.audit_workpapers(id int primary key,status text,evidence_document_id uuid);insert into erp_private.audit_workpapers values(1,'Approved',null)");
 await db.exec(readFileSync(new URL('../supabase/migrations/20261219170000_audit_workpaper_evidence_locations.sql',import.meta.url),'utf8'));
 await db.exec("insert into erp_private.audit_workpapers(id,status,evidence_storage,evidence_box_ref) values(2,'Draft','Physical','04')");
 await assert.rejects(db.exec("update erp_private.audit_workpapers set status='Submitted' where id=2"),/physical_evidence_located/);
 await db.exec("update erp_private.audit_workpapers set evidence_file_ref='12',evidence_location_ref='AUD-EXAMPLE-2026-BOX04-FILE12',status='Submitted' where id=2");
 await assert.rejects(db.exec("update erp_private.audit_workpapers set evidence_storage='Both',status='Approved' where id=2"),/digital_evidence_linked/);
 await db.exec("update erp_private.audit_workpapers set evidence_storage='Both',evidence_document_id='00000000-0000-4000-8000-000000000001',status='Approved' where id=2");
 assert.deepEqual((await db.query('select id,status from erp_private.audit_workpapers order by id')).rows,[{id:1,status:'Approved'},{id:2,status:'Approved'}]);
});

test('the audit workspace repaints when engagements load',async()=>{
 const projectId='example-engagement';
 const messages=[];
 let painted='';
 const ui=createAuditUI({
  data:()=>({me:{category_code:'PARTNER'}}),
  esc:String,
  request:async()=>({projects:[{project_id:projectId,company_name:'Example client'}]}),
  render:()=>{painted=ui.render();},
  notice:message=>messages.push(message),
 });
 await ui.refresh('');
 assert.match(painted,/Open audit file|Set up audit file/);
 assert.match(painted,/Example client/);
 assert.deepEqual(messages,[]);
});
