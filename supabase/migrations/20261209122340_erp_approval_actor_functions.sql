create index erp_change_audit_request_id_idx on public.erp_change_audit(request_id);

drop function public.erp_search_records(text, text);
drop function public.erp_get_record(text, text);
drop function public.erp_request_change(text, text, jsonb, text);
drop function public.erp_approve_change(uuid, text);
drop function public.erp_reject_change(uuid, text);

-- Act as the verified caller so auth.uid() (and the ERP's own audit triggers) see the real user.
create or replace function public.erp__act_as(_actor uuid)
returns void language plpgsql security definer set search_path = public, pg_catalog as $$
begin
  if _actor is null then raise exception 'Not signed in'; end if;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', _actor, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', _actor::text, true);
end; $$;
revoke execute on function public.erp__act_as(uuid) from public, anon, authenticated;

create function public.erp_search_records(_actor uuid, _table text, _query text)
returns jsonb language plpgsql security definer set search_path = public, pg_catalog as $$
declare info record; result jsonb;
begin
  if not public.is_erp_staff(_actor) then raise exception 'Not allowed'; end if;
  select * into info from public.erp__table_info(_table);
  execute format('select coalesce(jsonb_agg(jsonb_build_object(''key'', k, ''label'', l)), ''[]''::jsonb) from (select %I::text k, %I::text l from erp_private.%I where %I::text ilike $1 order by 2 limit 25) s',
    info.key_column, info.label_column, _table, info.label_column)
    into result using '%' || coalesce(_query, '') || '%';
  return result;
end; $$;

create function public.erp_get_record(_actor uuid, _table text, _key text)
returns jsonb language plpgsql security definer set search_path = public, pg_catalog as $$
declare info record; rec jsonb; cols text[];
begin
  if not public.is_erp_staff(_actor) then raise exception 'Not allowed'; end if;
  select * into info from public.erp__table_info(_table);
  select array_agg(column_name order by column_name) into cols from public.erp_editable_columns where table_name = _table;
  execute format('select to_jsonb(t) from erp_private.%I t where %I::text = $1', _table, info.key_column) into rec using _key;
  if rec is null then raise exception 'Record not found'; end if;
  return jsonb_build_object(
    'key', _key, 'label', rec ->> info.label_column, 'revision', rec -> 'revision',
    'editable_columns', to_jsonb(cols),
    'values', (select coalesce(jsonb_object_agg(c, rec -> c), '{}'::jsonb) from unnest(cols) c));
end; $$;

create function public.erp_request_change(_actor uuid, _table text, _key text, _changes jsonb, _reason text)
returns uuid language plpgsql security definer set search_path = public, pg_catalog as $$
declare info record; rec jsonb; bad text; before jsonb; new_id uuid; real_changes jsonb;
begin
  if not public.is_erp_staff(_actor) then raise exception 'Not allowed'; end if;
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
  values (_table, info.key_column, _key, rec ->> info.label_column, before, real_changes, (rec ->> 'revision')::bigint, btrim(_reason), _actor)
  returning id into new_id;
  insert into public.erp_change_audit (request_id, action, actor, details)
  values (new_id, 'requested', _actor, jsonb_build_object('before', before, 'after', real_changes, 'reason', btrim(_reason)));
  return new_id;
end; $$;

create function public.erp_approve_change(_actor uuid, _id uuid, _confirmation text)
returns text language plpgsql security definer set search_path = public, pg_catalog as $$
declare req public.erp_change_requests; rec jsonb; current_vals jsonb; set_clause text;
begin
  if not public.has_role(_actor, 'erp_approver') then raise exception 'Only approvers can approve changes'; end if;
  select * into req from public.erp_change_requests where id = _id for update;
  if req.id is null then raise exception 'Request not found'; end if;
  if req.status <> 'pending' then raise exception 'Request is already %', req.status; end if;
  if coalesce(upper(btrim(_confirmation)), '') <> upper(left(req.id::text, 8)) then
    raise exception 'Confirmation code does not match';
  end if;
  perform public.erp__act_as(_actor);
  execute format('select to_jsonb(t) from erp_private.%I t where %I::text = $1 for update', req.table_name, req.key_column)
    into rec using req.record_key;
  if rec is null then raise exception 'Record no longer exists'; end if;
  select jsonb_object_agg(k, rec -> k) into current_vals from jsonb_object_keys(req.before_values) k;
  if current_vals is distinct from req.before_values
     or (req.base_revision is not null and (rec ->> 'revision')::bigint is distinct from req.base_revision) then
    update public.erp_change_requests set status = 'stale', reviewed_by = _actor, reviewed_at = now(),
      error = 'The record changed after this request was made' where id = _id;
    insert into public.erp_change_audit (request_id, action, actor, details)
      values (_id, 'stale', _actor, jsonb_build_object('current', current_vals));
    return 'stale';
  end if;
  select string_agg(format('%I = (jsonb_populate_record(null::erp_private.%I, $1)).%I', k, req.table_name, k), ', ')
    into set_clause from jsonb_object_keys(req.new_values) k;
  begin
    execute format('update erp_private.%I set %s where %I::text = $2', req.table_name, set_clause, req.key_column)
      using req.new_values, req.record_key;
  exception when others then
    update public.erp_change_requests set status = 'failed', reviewed_by = _actor, reviewed_at = now(), error = sqlerrm where id = _id;
    insert into public.erp_change_audit (request_id, action, actor, details)
      values (_id, 'failed', _actor, jsonb_build_object('error', sqlerrm));
    return 'failed';
  end;
  update public.erp_change_requests set status = 'applied', reviewed_by = _actor, reviewed_at = now(), applied_at = now() where id = _id;
  insert into public.erp_change_audit (request_id, action, actor, details)
    values (_id, 'applied', _actor, jsonb_build_object('before', req.before_values, 'after', req.new_values));
  return 'applied';
end; $$;

create function public.erp_reject_change(_actor uuid, _id uuid, _note text)
returns void language plpgsql security definer set search_path = public, pg_catalog as $$
declare st text;
begin
  if not public.has_role(_actor, 'erp_approver') then raise exception 'Only approvers can reject changes'; end if;
  select status into st from public.erp_change_requests where id = _id for update;
  if st is null then raise exception 'Request not found'; end if;
  if st <> 'pending' then raise exception 'Request is already %', st; end if;
  update public.erp_change_requests set status = 'rejected', reviewed_by = _actor, reviewed_at = now(), review_note = nullif(btrim(_note), '') where id = _id;
  insert into public.erp_change_audit (request_id, action, actor, details)
    values (_id, 'rejected', _actor, jsonb_build_object('note', _note));
end; $$;

revoke execute on function public.erp_search_records(uuid, text, text), public.erp_get_record(uuid, text, text),
  public.erp_request_change(uuid, text, text, jsonb, text), public.erp_approve_change(uuid, uuid, text),
  public.erp_reject_change(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.erp_search_records(uuid, text, text), public.erp_get_record(uuid, text, text),
  public.erp_request_change(uuid, text, text, jsonb, text), public.erp_approve_change(uuid, uuid, text),
  public.erp_reject_change(uuid, uuid, text) to service_role;
