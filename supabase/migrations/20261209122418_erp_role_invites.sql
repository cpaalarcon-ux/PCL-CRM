create table public.erp_role_invites (
  email text not null,
  role public.app_role not null,
  created_at timestamptz not null default now(),
  primary key (email, role)
);
grant all on public.erp_role_invites to service_role;
alter table public.erp_role_invites enable row level security;
insert into public.erp_role_invites (email, role) values ('cpaalarcon@gmail.com', 'erp_approver');

create function public.erp_claim_roles(_actor uuid)
returns text[] language plpgsql security definer set search_path = public, pg_catalog as $$
declare mail text; roles text[];
begin
  select lower(email) into mail from auth.users where id = _actor and email_confirmed_at is not null;
  if mail is not null then
    insert into public.user_roles (user_id, role)
      select _actor, i.role from public.erp_role_invites i where lower(i.email) = mail
      on conflict do nothing;
  end if;
  select coalesce(array_agg(role::text), '{}') into roles from public.user_roles where user_id = _actor;
  return roles;
end; $$;
revoke execute on function public.erp_claim_roles(uuid) from public, anon, authenticated;
grant execute on function public.erp_claim_roles(uuid) to service_role;
