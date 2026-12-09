create type public.app_role as enum ('erp_approver', 'erp_editor');

create table public.user_roles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade not null,
  role public.app_role not null,
  created_at timestamptz not null default now(),
  unique (user_id, role)
);
grant select on public.user_roles to authenticated;
grant all on public.user_roles to service_role;
alter table public.user_roles enable row level security;
create policy "Users see their own roles" on public.user_roles for select to authenticated using (user_id = auth.uid());

create or replace function public.has_role(_user_id uuid, _role public.app_role)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.user_roles where user_id = _user_id and role = _role)
$$;
revoke execute on function public.has_role(uuid, public.app_role) from public, anon;
grant execute on function public.has_role(uuid, public.app_role) to authenticated, service_role;

create or replace function public.is_erp_staff(_user_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.user_roles where user_id = _user_id and role in ('erp_approver','erp_editor'))
$$;
revoke execute on function public.is_erp_staff(uuid) from public, anon;
grant execute on function public.is_erp_staff(uuid) to authenticated, service_role;

create table public.erp_editable_tables (
  table_name text primary key,
  label_column text not null,
  created_at timestamptz not null default now()
);
create table public.erp_editable_columns (
  table_name text not null references public.erp_editable_tables(table_name) on delete cascade,
  column_name text not null,
  created_at timestamptz not null default now(),
  primary key (table_name, column_name)
);
grant select on public.erp_editable_tables, public.erp_editable_columns to authenticated;
grant all on public.erp_editable_tables, public.erp_editable_columns to service_role;
alter table public.erp_editable_tables enable row level security;
alter table public.erp_editable_columns enable row level security;
create policy "ERP staff read editable tables" on public.erp_editable_tables for select to authenticated using (public.is_erp_staff(auth.uid()));
create policy "ERP staff read editable columns" on public.erp_editable_columns for select to authenticated using (public.is_erp_staff(auth.uid()));

insert into public.erp_editable_tables (table_name, label_column) values ('clients', 'company_name');
insert into public.erp_editable_columns (table_name, column_name) values
  ('clients','company_name'),('clients','trading_name'),('clients','kra_pin'),('clients','primary_sector'),
  ('clients','branch_location'),('clients','year_end_month'),('clients','year_end_day'),
  ('clients','audit_requested'),('clients','sme_audit_exempt'),('clients','accepts_new_engagements');

create table public.erp_change_requests (
  id uuid primary key default gen_random_uuid(),
  table_name text not null,
  key_column text not null,
  record_key text not null,
  record_label text,
  before_values jsonb not null,
  new_values jsonb not null,
  base_revision bigint,
  reason text not null,
  status text not null default 'pending',
  requested_by uuid not null,
  requested_at timestamptz not null default now(),
  reviewed_by uuid,
  reviewed_at timestamptz,
  review_note text,
  applied_at timestamptz,
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table public.erp_change_audit (
  id bigint generated always as identity primary key,
  request_id uuid not null references public.erp_change_requests(id),
  action text not null,
  actor uuid,
  details jsonb not null default '{}'::jsonb,
  occurred_at timestamptz not null default now()
);
grant select on public.erp_change_requests, public.erp_change_audit to authenticated;
grant all on public.erp_change_requests, public.erp_change_audit to service_role;
alter table public.erp_change_requests enable row level security;
alter table public.erp_change_audit enable row level security;
create policy "ERP staff read change requests" on public.erp_change_requests for select to authenticated using (public.is_erp_staff(auth.uid()));
create policy "ERP staff read change log" on public.erp_change_audit for select to authenticated using (public.is_erp_staff(auth.uid()));

create or replace function public.update_updated_at_column() returns trigger language plpgsql set search_path = public as $$
begin new.updated_at = now(); return new; end; $$;
create trigger erp_change_requests_updated_at before update on public.erp_change_requests
  for each row execute function public.update_updated_at_column();

-- Internal: resolve table config + single-column primary key
create or replace function public.erp__table_info(_table text, out key_column text, out label_column text)
language plpgsql stable security definer set search_path = public, pg_catalog as $$
begin
  select t.label_column into label_column from public.erp_editable_tables t where t.table_name = _table;
  if label_column is null then raise exception 'Table % is not editable', _table; end if;
  select a.attname into key_column
  from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any(i.indkey)
  where i.indrelid = format('erp_private.%I', _table)::regclass and i.indisprimary and array_length(i.indkey::int[],1) = 1;
  if key_column is null then raise exception 'Table % needs a single-column primary key', _table; end if;
end; $$;
revoke execute on function public.erp__table_info(text) from public, anon, authenticated;

create or replace function public.erp_search_records(_table text, _query text)
returns jsonb language plpgsql stable security definer set search_path = public, pg_catalog as $$
declare info record; result jsonb;
begin
  if not public.is_erp_staff(auth.uid()) then raise exception 'Not allowed'; end if;
  select * into info from public.erp__table_info(_table);
  execute format('select coalesce(jsonb_agg(jsonb_build_object(''key'', k, ''label'', l)), ''[]''::jsonb) from (select %I::text k, %I::text l from erp_private.%I where %I::text ilike $1 order by 2 limit 25) s',
    info.key_column, info.label_column, _table, info.label_column)
    into result using '%' || coalesce(_query, '') || '%';
  return result;
end; $$;

create or replace function public.erp_get_record(_table text, _key text)
returns jsonb language plpgsql stable security definer set search_path = public, pg_catalog as $$
declare info record; rec jsonb; cols text[];
begin
  if not public.is_erp_staff(auth.uid()) then raise exception 'Not allowed'; end if;
  select * into info from public.erp__table_info(_table);
  select array_agg(column_name order by column_name) into cols from public.erp_editable_columns where table_name = _table;
  execute format('select to_jsonb(t) from erp_private.%I t where %I::text = $1', _table, info.key_column) into rec using _key;
  if rec is null then raise exception 'Record not found'; end if;
  return jsonb_build_object(
    'key', _key, 'label', rec ->> info.label_column, 'revision', rec -> 'revision',
    'editable_columns', to_jsonb(cols),
    'values', (select coalesce(jsonb_object_agg(c, rec -> c), '{}'::jsonb) from unnest(cols) c));
end; $$;

create or replace function public.erp_request_change(_table text, _key text, _changes jsonb, _reason text)
returns uuid language plpgsql security definer set search_path = public, pg_catalog as $$
declare info record; rec jsonb; bad text; before jsonb; new_id uuid; real_changes jsonb;
begin
  if not public.is_erp_staff(auth.uid()) then raise exception 'Not allowed'; end if;
  if coalesce(length(btrim(_reason)), 0) < 5 then raise exception 'Give a reason of at least 5 characters'; end if;
  if jsonb_typeof(_changes) <> 'object' then raise exception 'Changes must be an object'; end if;
  select * into info from public.erp__table_info(_table);
  select k into bad from jsonb_object_keys(_changes) k
    where not exists (select 1 from public.erp_editable_columns c where c.table_name = _table and c.column_name = k) limit 1;
  if bad is not null then raise exception 'Field % cannot be edited', bad; end if;
  execute format('select to_jsonb(t) from erp_private.%I t where %I::text = $1', _table, info.key_column) into rec using _key;
  if rec is null then raise exception 'Record not found'; end if;
  select coalesce(jsonb_object_agg(k, v), '{}'::jsonb) into real_changes
    from jsonb_each(_changes) e(k, v) where (rec -> k) is distinct from v;
  if real_changes = '{}'::jsonb then raise exception 'No values changed'; end if;
  select jsonb_object_agg(k, rec -> k) into before from jsonb_object_keys(real_changes) k;
  insert into public.erp_change_requests (table_name, key_column, record_key, record_label, before_values, new_values, base_revision, reason, requested_by)
  values (_table, info.key_column, _key, rec ->> info.label_column, before, real_changes, (rec ->> 'revision')::bigint, btrim(_reason), auth.uid())
  returning id into new_id;
  insert into public.erp_change_audit (request_id, action, actor, details)
  values (new_id, 'requested', auth.uid(), jsonb_build_object('before', before, 'after', real_changes, 'reason', btrim(_reason)));
  return new_id;
end; $$;

create or replace function public.erp_approve_change(_id uuid, _confirmation text)
returns text language plpgsql security definer set search_path = public, pg_catalog as $$
declare req public.erp_change_requests; rec jsonb; current_vals jsonb; set_clause text;
begin
  if not public.has_role(auth.uid(), 'erp_approver') then raise exception 'Only approvers can approve changes'; end if;
  select * into req from public.erp_change_requests where id = _id for update;
  if req.id is null then raise exception 'Request not found'; end if;
  if req.status <> 'pending' then raise exception 'Request is already %', req.status; end if;
  if coalesce(upper(btrim(_confirmation)), '') <> upper(left(req.id::text, 8)) then
    raise exception 'Confirmation code does not match';
  end if;
  execute format('select to_jsonb(t) from erp_private.%I t where %I::text = $1 for update', req.table_name, req.key_column)
    into rec using req.record_key;
  if rec is null then raise exception 'Record no longer exists'; end if;
  select jsonb_object_agg(k, rec -> k) into current_vals from jsonb_object_keys(req.before_values) k;
  if current_vals is distinct from req.before_values
     or (req.base_revision is not null and (rec ->> 'revision')::bigint is distinct from req.base_revision) then
    update public.erp_change_requests set status = 'stale', reviewed_by = auth.uid(), reviewed_at = now(),
      error = 'The record changed after this request was made' where id = _id;
    insert into public.erp_change_audit (request_id, action, actor, details)
      values (_id, 'stale', auth.uid(), jsonb_build_object('current', current_vals));
    return 'stale';
  end if;
  select string_agg(format('%I = (jsonb_populate_record(null::erp_private.%I, $1)).%I', k, req.table_name, k), ', ')
    into set_clause from jsonb_object_keys(req.new_values) k;
  begin
    execute format('update erp_private.%I set %s where %I::text = $2', req.table_name, set_clause, req.key_column)
      using req.new_values, req.record_key;
  exception when others then
    update public.erp_change_requests set status = 'failed', reviewed_by = auth.uid(), reviewed_at = now(), error = sqlerrm where id = _id;
    insert into public.erp_change_audit (request_id, action, actor, details)
      values (_id, 'failed', auth.uid(), jsonb_build_object('error', sqlerrm));
    return 'failed';
  end;
  update public.erp_change_requests set status = 'applied', reviewed_by = auth.uid(), reviewed_at = now(), applied_at = now() where id = _id;
  insert into public.erp_change_audit (request_id, action, actor, details)
    values (_id, 'applied', auth.uid(), jsonb_build_object('before', req.before_values, 'after', req.new_values));
  return 'applied';
end; $$;

create or replace function public.erp_reject_change(_id uuid, _note text)
returns void language plpgsql security definer set search_path = public, pg_catalog as $$
declare st text;
begin
  if not public.has_role(auth.uid(), 'erp_approver') then raise exception 'Only approvers can reject changes'; end if;
  select status into st from public.erp_change_requests where id = _id for update;
  if st is null then raise exception 'Request not found'; end if;
  if st <> 'pending' then raise exception 'Request is already %', st; end if;
  update public.erp_change_requests set status = 'rejected', reviewed_by = auth.uid(), reviewed_at = now(), review_note = nullif(btrim(_note), '') where id = _id;
  insert into public.erp_change_audit (request_id, action, actor, details)
    values (_id, 'rejected', auth.uid(), jsonb_build_object('note', _note));
end; $$;

revoke execute on function public.erp_search_records(text, text), public.erp_get_record(text, text),
  public.erp_request_change(text, text, jsonb, text), public.erp_approve_change(uuid, text), public.erp_reject_change(uuid, text) from public, anon;
grant execute on function public.erp_search_records(text, text), public.erp_get_record(text, text),
  public.erp_request_change(text, text, jsonb, text), public.erp_approve_change(uuid, text), public.erp_reject_change(uuid, text) to authenticated;
