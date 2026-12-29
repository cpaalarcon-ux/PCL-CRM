import assert from 'node:assert/strict';import test from 'node:test';import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
const sql=readFileSync(new URL('../supabase/migrations/20270319100000_correct_mistyped_staff_number.sql',import.meta.url),'utf8');
async function run(rows){
 const db=new PGlite();
 try{
  await db.exec(`create schema erp_private;create table erp_private.staff_members(staff_identifier text not null,login_id text,full_name text);
   create unique index on erp_private.staff_members(lower(staff_identifier));`);
  for(const r of rows)await db.query('insert into erp_private.staff_members values($1,$2,$3)',r);
  await db.exec(sql);await db.exec(sql);
  return (await db.query('select staff_identifier,login_id,full_name from erp_private.staff_members order by full_name')).rows.map(r=>Object.values(r));
 }finally{await db.close();}
}
test('only the mistyped staff number is corrected, and running it again changes nothing',async()=>{
 assert.deepEqual(await run([['PLC0013','pcl0013','A'],['PCL0001','pcl0001','B']]),[['PCL0013','pcl0013','A'],['PCL0001','pcl0001','B']]);
});
test('nothing changes for another login or when the right number is already taken',async()=>{
 for(const rows of [[['PLC0013','someone','A']],[['PLC0013','pcl0013','A'],['pcl0013','other','B']],[['TR001','x','A']]])assert.deepEqual(await run(rows),rows);
});
