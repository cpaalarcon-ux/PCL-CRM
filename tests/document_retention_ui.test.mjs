import test from 'node:test';
import assert from 'node:assert/strict';
import {retentionCardView} from '../staff-document-review.mjs';
import {documentRetentionAction} from '../supabase/functions/staff-workspace-v12/document-retention-actions.ts';
const button=(a,l,id)=>`<button data-suite="${a}" data-id="${id}">${l}</button>`;
test('the Partner card lists due files with a decision button, and is empty when nothing is due',()=>{
 assert.equal(retentionCardView({files:[],button}),'');
 const h=retentionCardView({files:[{document_id:'d1',client_name:'Fictional Ltd',file_name:'cr12.pdf',category:'Permanent File',version:2,keep_until:'2026-12-01T00:00:00.000Z'}],button});
 assert.match(h,/Nothing is deleted automatically/);assert.match(h,/Fictional Ltd/);assert.match(h,/data-suite="docret-decide" data-id="d1"/);assert.match(h,/2026-12-01/);
});
test('only a Partner may list or decide, and a decision needs a reason and, for Keep, a date',async()=>{
 await assert.rejects(()=>documentRetentionAction({},{category_code:'MANAGER'},{action:'document_retention_due'}),/Only a Partner/);
 assert.equal(await documentRetentionAction({},{category_code:'PARTNER'},{action:'other'}),undefined);
 await assert.rejects(()=>documentRetentionAction({},{category_code:'PARTNER'},{action:'document_retention_decide',decision:'Delete',document_id:crypto.randomUUID()}),/Keep or Release/);
 await assert.rejects(()=>documentRetentionAction({},{category_code:'PARTNER'},{action:'document_retention_decide',decision:'Keep',note:'short',document_id:crypto.randomUUID()}),/at least 10/);
 await assert.rejects(()=>documentRetentionAction({},{category_code:'PARTNER'},{action:'document_retention_decide',decision:'Keep',note:'A proper reason here',document_id:crypto.randomUUID()}),/date/);
});
