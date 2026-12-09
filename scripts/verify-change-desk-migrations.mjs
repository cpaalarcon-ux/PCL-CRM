import {execFileSync} from 'node:child_process';
import {readFile,writeFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';

// Already applied by Lovable. The source remains in the Change Desk project.
// These hashes cover the exact statement text recorded in production.
const changeDeskHistory = [
 ['20261209122241','f9e5b75f-7843-451d-8222-edc28e7534e2','3019ecad80c377f11eb2936716e537540b9bea5148dccea308590a00af8676a9'],
 ['20261209122340','03ebda82-0d68-4d19-a47b-272991a1d330','44e5a9ca2f20a2d90aa76762eec89ec2e9251444f20618e733748ad859a2a0b7'],
 ['20261209122418','cf9dbb9a-fe6c-4eb4-811d-1a90ffd599c3','c49e457e273e124718e0a8e0e56d587d89950d8297d5b553ebb485c0976ff30b'],
 ['20261209131929','d5826ecf-9e49-4b6f-892e-3be40c4bd562','50a6b9a3d95d9cb9312b74563e79427420f5d221867524fb81d09909cd3da96e'],
];

export async function verifyChangeDeskMigrations({
 projectRef, readHistory, migrationDir=new URL('../supabase/migrations/',import.meta.url),
}){
 if(projectRef!=='tafrrmcxrsorffkonrxq')throw Error('These recorded migrations belong to the PCL production project.');
 const versions=changeDeskHistory.map(([version])=>version);
 const query=`select coalesce(json_agg(history order by version),'[]'::json) from (
  select version, name, cardinality(statements) as statement_count,
   encode(sha256(convert_to(statements[1],'UTF8')),'hex') as sha256
  from supabase_migrations.schema_migrations where version in (${versions.map(version=>`'${version}'`).join(',')})
 ) history`;
 const rows=await readHistory(query);
 if(!Array.isArray(rows)||rows.length!==changeDeskHistory.length)throw Error('The four Change Desk migrations are not all recorded in production.');
 for(const [index,[version,name,sha256]] of changeDeskHistory.entries()){
  const row=rows[index];
  if(row?.version!==version||row.name!==name||row.statement_count!==1||row.sha256!==sha256)
   throw Error(`Change Desk migration ${version} does not match the production history record.`);
 }
 // The CLI compares version numbers. These temporary files let it match records that
 // have already run, and their statements stop a push if a record disappears after verification.
 for(const [version] of changeDeskHistory){
  const file=new URL(`${version}_external_change_desk.sql`,migrationDir);
  await writeFile(file,`DO $$ BEGIN RAISE EXCEPTION 'Change Desk migration ${version} must already be applied'; END $$;\n`,{flag:'wx'});
 }
 return versions;
}

export function readLinkedMigrationHistory({projectRef,password,poolerUrl,query,run=execFileSync}){
 if(!password)throw Error('The production database password is required.');
 const uri=new URL(poolerUrl||`postgresql://postgres@db.${projectRef}.supabase.co:5432/postgres`);
 const pooled=uri.hostname.endsWith('.pooler.supabase.com')&&uri.username===`postgres.${projectRef}`;
 const direct=uri.hostname===`db.${projectRef}.supabase.co`&&uri.username==='postgres';
 if(!['postgres:','postgresql:'].includes(uri.protocol)||uri.pathname!=='/postgres'||(!pooled&&!direct))
  throw Error('The linked database connection does not match the production project.');
 let raw;
 try{
  const readOnlyQuery=`BEGIN READ ONLY; SET LOCAL statement_timeout='30s'; ${query}; COMMIT;`;
  raw=run('psql',['--no-psqlrc','--no-password','--quiet','--tuples-only','--no-align','--set','ON_ERROR_STOP=1','--command',readOnlyQuery],{
   encoding:'utf8',timeout:45000,stdio:['ignore','pipe','pipe'],
   env:{...process.env,PGHOST:uri.hostname,PGPORT:uri.port||'5432',PGDATABASE:'postgres',PGUSER:uri.username,
    PGPASSWORD:password,PGSSLMODE:'require',PGCONNECT_TIMEOUT:'15'},
  });
 }catch{
  throw Error('Could not read the production migration history over the linked database connection.');
 }
 return JSON.parse(raw);
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const projectRef=process.env.PROJECT_REF;
 const poolerUrl=await readFile(new URL('../supabase/.temp/pooler-url',import.meta.url),'utf8').catch(error=>{
  if(error.code==='ENOENT')return '';
  throw error;
 });
 const versions=await verifyChangeDeskMigrations({
  projectRef,readHistory:query=>readLinkedMigrationHistory({projectRef,password:process.env.SUPABASE_DB_PASSWORD,poolerUrl:poolerUrl.trim(),query}),
 });
 console.log(`Matched existing Change Desk migrations: ${versions.join(', ')}`);
}
