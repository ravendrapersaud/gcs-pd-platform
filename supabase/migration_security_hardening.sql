-- Applied 2026-12-24 (Supabase migration: harden_security_definer_functions)
-- Locks down SECURITY DEFINER functions flagged by the Supabase security advisor.

-- 1) Signed-out visitors (anon) and the catch-all PUBLIC role can no longer run any SECURITY DEFINER function.
do $$
declare r record;
begin
  for r in
    select p.oid::regprocedure as fn
    from pg_proc p
    where p.pronamespace = 'public'::regnamespace and p.prosecdef
  loop
    execute format('revoke execute on function %s from public, anon', r.fn);
  end loop;
end $$;

-- 2) Trigger functions should never be called directly by anyone (triggers still fire normally).
revoke execute on function public.audit_funding() from authenticated;
revoke execute on function public.audit_profiles() from authenticated;
revoke execute on function public.audit_settings() from authenticated;
revoke execute on function public.enforce_role_guardrails() from authenticated;

-- 3) Pin search_path on the six functions that were missing it.
alter function public.is_workspace_manager(uuid) set search_path = public;
alter function public.is_workspace_member(uuid) set search_path = public;
alter function public.get_user_role() set search_path = public;
alter function public.is_supervisor_of(uuid) set search_path = public;
alter function public.sync_workspace_members(uuid) set search_path = public;
alter function public.enforce_role_guardrails() set search_path = public;

-- 4) Permission check on sync_cohort_workspace (sync_workspace_members is
--    redefined in migration_additional_departments.sql).
create or replace function public.sync_cohort_workspace(c uuid)
returns integer language plpgsql security definer set search_path = public as $fn$
declare
  ws uuid;
  n  int := 0;
begin
  if not public.is_cohort_manager(c) then
    raise exception 'Not permitted to manage this cohort';
  end if;

  select workspace_id into ws from public.cohorts where id = c;
  if ws is null then
    return 0;
  end if;

  insert into public.workspace_members (workspace_id, user_id, is_manager, added_via)
  select ws, m.user_id, (m.member_role = 'facilitator'), 'rule'
  from public.cohort_members m
  where m.cohort_id = c
  on conflict (workspace_id, user_id)
  do update set is_manager = excluded.is_manager;

  delete from public.workspace_members wm
  where wm.workspace_id = ws
    and wm.added_via = 'rule'
    and not exists (
      select 1 from public.cohort_members m
      where m.cohort_id = c and m.user_id = wm.user_id
    );

  select count(*) into n from public.cohort_members where cohort_id = c;
  return n;
end;
$fn$;

revoke execute on function public.sync_cohort_workspace(uuid) from public, anon;
grant execute on function public.sync_cohort_workspace(uuid) to authenticated;
