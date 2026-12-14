// Clients wrongly left "closed to new engagements" are reopened; real predecessors and archived clients stay closed.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
const root=path.resolve(import.meta.dirname,'..'),db=new PGlite(),id=()=>crypto.randomUUID();
const FIX='20261230170000_reopen_wrongly_closed_engagements.sql';
test('wrongly closed clients reopen, real predecessors and archived clients stay closed',async t=>{
 t.after(()=>db.close());
 const boot=fs.readFileSync(path.join(root,'tests/client_lifecycle.test.mjs'),'utf8').split('\n').find(l=>l.includes('create role anon'));
 await eval('(async()=>{'+boot+'})()');
 const migrate=f=>db.exec(fs.readFileSync(root+'/supabase/migrations/'+f,'utf8').replace('CREATE EXTENSION IF NOT EXISTS pg_cron;','').replace(/SELECT cron.schedule[^\n]+/g,''));
 for(const f of fs.readdirSync(root+'/supabase/migrations').sort())if(f!==FIX)await migrate(f);
 const [wrong,pred,succ,archived,open]=[id(),id(),id(),id(),id()];
 await db.exec(`alter table erp_private.clients disable trigger user`);
 await db.query(`insert into erp_private.clients(client_id,company_name,record_status,accepts_new_engagements) values
  ($1,'Fictional restored client','Existing',false),($2,'Fictional old entity','Existing',false),($3,'Fictional new entity','Existing',true),
  ($4,'Fictional archived client','Archived',false),($5,'Fictional open client','Existing',true)`,[wrong,pred,succ,archived,open]);
 await db.query(`update erp_private.clients set predecessor_client_id=$1 where client_id=$2`,[pred,succ]);
 await db.exec(`alter table erp_private.clients enable trigger user`);
 await migrate(FIX);
 const flag=async c=>(await db.query(`select accepts_new_engagements v from erp_private.clients where client_id=$1`,[c])).rows[0].v;
 assert.equal(await flag(wrong),true,'a restored client with no successor is reopened');
 assert.equal(await flag(pred),false,'a predecessor replaced by a successor stays closed');
 assert.equal(await flag(archived),false,'an archived client stays closed');
 assert.equal(await flag(open),true);
 assert.equal(await flag(succ),true);
 const src=fs.readFileSync(root+'/supabase/migrations/'+FIX,'utf8');
 assert.match(src,/accepts_new_engagements=COALESCE\(c\.dormant_prior_accepts,NOT EXISTS\(SELECT 1 FROM erp_private\.clients s WHERE s\.predecessor_client_id=c\.client_id/,'a Dormant client archived before dormant_prior_accepts existed comes back open unless it has a successor');
});
