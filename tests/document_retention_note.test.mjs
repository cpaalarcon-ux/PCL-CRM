import test from 'node:test';import assert from 'node:assert/strict';
import {retentionNote} from '../document-retention-view.mjs';
test('row notes explain retention in plain words',()=>{
 assert.match(retentionNote({retention_class:'PERMANENT',keep_until:'2033-12-03T00:00:00Z'}),/Kept until 2033-12-03 · cannot be deleted/);
 assert.match(retentionNote({retention_class:'TRANSIENT',category:'Import Sources',import_purpose:'General'}),/Temporary storage/);
 assert.equal(retentionNote({retention_class:'TRANSIENT',category:'Import Sources',import_purpose:'Opening TB'}),'');
 assert.match(retentionNote({file_removed_at:'2026-12-03T00:00:00Z',retention_class:'TRANSIENT'}),/Stored copy removed 2026-12-03/);
 assert.equal(retentionNote({retention_class:'STANDARD',category:'Tax Returns'}),'');
});
