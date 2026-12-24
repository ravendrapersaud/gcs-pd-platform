-- Applied 2026-12-24 (Supabase migration: additional_departments_and_profile_self_edit_guard)

-- Additional (secondary) departments. profiles.department stays the PRIMARY
-- department (reports, supervision, funding); additional_departments add
-- membership in other departments (department workspaces, roster, profile).
alter table public.profiles
  add column if not exists additional_departments text[] not null default '{}';
create index if not exists profiles_additional_departments_gin
  on public.profiles using gin (additional_departments);

-- Never let a person's primary department also appear in their additional list.
create or replace function public.normalize_additional_departments()
returns trigger language plpgsql set search_path = public as $fn$
begin
  new.additional_departments := coalesce((
    select array_agg(distinct d order by d)
    from unnest(coalesce(new.additional_departments, '{}')) as d
    where nullif(btrim(d), '') is not null
      and lower(btrim(d)) <> lower(coalesce(btrim(new.department), ''))
  ), '{}');
  return new;
end;
$fn$;
drop trigger if exists trg_normalize_additional_departments on public.profiles;
create trigger trg_normalize_additional_departments
  before insert or update of department, additional_departments on public.profiles
  for each row execute function public.normalize_additional_departments();
revoke execute on function public.normalize_additional_departments() from public, anon, authenticated;

-- All of the signed-in user's departments (primary first).
create or replace function public.get_user_departments()
returns text[] language sql stable security definer set search_path = public as $fn$
  select array_remove(array[nullif(btrim(p.department), '')], null) || p.additional_departments
  from public.profiles p where p.id = auth.uid();
$fn$;
revoke execute on function public.get_user_departments() from public, anon;
grant execute on function public.get_user_departments() to authenticated;

-- Workspace rules now match primary OR additional departments.
-- Only admins, the workspace's managers, or members of its department may run it.
create or replace function public.sync_workspace_members(ws_id uuid)
returns integer language plpgsql security definer set search_path = public as $fn$
declare
  ws    public.workspaces%rowtype;
  added int := 0;
begin
  select * into ws from public.workspaces where id = ws_id;
  if not found then
    return 0;
  end if;

  if not (
    coalesce(public.get_user_role() = 'admin', false)
    or public.is_workspace_manager(ws_id)
    or (ws.rule_department is not null and exists (
          select 1 from unnest(coalesce(public.get_user_departments(), '{}')) d
          where lower(d) = lower(ws.rule_department)))
  ) then
    raise exception 'Not permitted to sync this workspace';
  end if;

  if ws.rule_division is null and ws.rule_department is null and ws.rule_employee_type is null then
    return 0;
  end if;

  with ins as (
    insert into public.workspace_members (workspace_id, user_id, added_via)
    select ws_id, p.id, 'rule'
    from public.profiles p
    where (ws.rule_division is null or p.division = ws.rule_division)
      and (ws.rule_department is null
           or lower(p.department) = lower(ws.rule_department)
           or exists (select 1 from unnest(p.additional_departments) d where lower(d) = lower(ws.rule_department)))
      and (ws.rule_employee_type is null or p.employee_type = ws.rule_employee_type)
    on conflict (workspace_id, user_id) do nothing
    returning 1
  )
  select count(*) into added from ins;

  return added;
end;
$fn$;
revoke execute on function public.sync_workspace_members(uuid) from public, anon;
grant execute on function public.sync_workspace_members(uuid) to authenticated;

-- Close the self-edit gap: people who aren't admins or supervisors may only
-- change their own display settings (name, photo, favorites visibility).
create or replace function public.enforce_role_guardrails()
returns trigger language plpgsql security definer set search_path = public as $fn$
declare
  acting_role role_type;
  acting_sysadmin boolean;
  admin_count int;
  self_editable constant text[] := array['first_name', 'last_name', 'avatar_url', 'favorites_public'];
begin
  -- Resolve the acting user (null = service role / SQL editor: allowed)
  if auth.uid() is not null then
    select role, is_system_admin into acting_role, acting_sysadmin
    from public.profiles where id = auth.uid();

    if acting_role is distinct from 'admin' and acting_role is distinct from 'supervisor'
       and (to_jsonb(new) - self_editable) is distinct from (to_jsonb(old) - self_editable) then
      raise exception 'Only admins and supervisors can change these profile details.';
    end if;
  end if;

  -- Changes touching a system admin's role or flag require a system admin
  if (old.is_system_admin and (new.role is distinct from old.role))
     or (new.is_system_admin is distinct from old.is_system_admin) then
    if auth.uid() is not null and coalesce(acting_sysadmin, false) = false then
      raise exception 'Only a system admin can modify a system admin''s access.';
    end if;
  end if;

  -- Role changes in general require admin
  if new.role is distinct from old.role then
    if auth.uid() is not null and acting_role is distinct from 'admin' then
      raise exception 'Only admins can change access roles.';
    end if;

    -- Never allow demoting the last admin
    if old.role = 'admin' and new.role <> 'admin' then
      select count(*) into admin_count from public.profiles where role = 'admin';
      if admin_count <= 1 then
        raise exception 'Cannot demote the last remaining admin.';
      end if;
    end if;
  end if;

  return new;
end;
$fn$;
revoke execute on function public.enforce_role_guardrails() from public, anon, authenticated;

-- Data changes made the same day (one-time):
--   Technology split into 'Academic Tech' and 'Tech Operations' (profiles,
--   academic_departments / operational_departments settings);
--   'Technology' department workspace -> 'Tech Operations';
--   'Technology Faculty' team -> rule-based 'Academic Tech' department workspace;
--   Akbar Herndon: primary Tech Operations + Academic Tech; Karen Zhang: + Mathematics.
