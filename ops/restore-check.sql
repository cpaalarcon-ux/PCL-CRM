-- Restore check: read-only. Run on the live project BEFORE the drill and on the restored copy AFTER it, then compare the two result sets line by line.
-- Counts of live records can differ by what was written after the backup point; the checks in section 2 must be clean on both.
-- 1. Size of each thing that matters
select 'clients' as item, count(*)::bigint as n from erp_private.clients
union all select 'staff', count(*) from erp_private.staff_members
union all select 'documents', count(*) from erp_private.documents
union all select 'official letters', count(*) from erp_private.letters
union all select 'audit_events', count(*) from erp_private.audit_events
union all select 'stored files (storage.objects)', count(*) from storage.objects
union all select 'stored file bytes', coalesce(sum((metadata->>'size')::bigint),0) from storage.objects
union all select 'migrations applied', count(*) from supabase_migrations.schema_migrations
order by 1;
-- 2. Things that must be zero on both sides
select 'documents with no stored file' as check_name, count(*)::bigint as problems
from erp_private.documents d
where d.deleted_at is null and d.object_key is not null
  and not exists (select 1 from storage.objects o where o.name=d.object_key)
union all
select 'letter files with no stored file', count(*)
from (select object_key,sha256 from erp_private.letter_files union all select object_key,sha256 from erp_private.letter_dispatch_files
  union all select object_key,sha256 from erp_private.letter_history where object_key is not null) f
where not exists (select 1 from storage.objects o where o.name=f.object_key)
union all
select 'tables without row level security in erp_private', count(*)
from pg_class c join pg_namespace n on n.oid=c.relnamespace
where n.nspname='erp_private' and c.relkind='r' and not c.relrowsecurity;
-- 3. Latest migration and newest audit event: shows how far the restored copy is behind the live one
select (select max(version) from supabase_migrations.schema_migrations) as latest_migration,
       (select max(occurred_at) from erp_private.audit_events) as newest_audit_event;
