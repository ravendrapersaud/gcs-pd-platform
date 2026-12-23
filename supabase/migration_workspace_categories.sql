-- ── Groups: categories + the 2026–27 group list (idempotent) ────────
-- Adds workspaces.category — how a group is listed for people
-- (Departments, Instructional & Support Groups, Administrative Teams,
-- Division Faculty). Separate from workspaces.kind on purpose: the automatic
-- department spaces (ensure_department_workspace / provision_department_
-- workspaces) key on kind = 'department' and keep working unchanged.
--
-- Then: categorizes the existing groups, creates the rest of the list
-- (matched by name, so nothing is duplicated on a re-run), fills the four
-- Division Faculty groups by rule (division + faculty), and adds the
-- Technology faculty to Technology Faculty. New groups start empty otherwise;
-- people are tagged into them when the roster is loaded. "Technology Team"
-- is left as it is. Safe to run multiple times.

alter table public.workspaces add column if not exists category text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'workspaces_category_check') then
    alter table public.workspaces add constraint workspaces_category_check
      check (category is null or category in ('department', 'support_group', 'admin_team', 'division'));
  end if;
end $$;

-- Existing groups
update public.workspaces set category = 'department' where kind <> 'cohort' and name in ('MS Math', 'HS Science') and category is null;
update public.workspaces set category = 'admin_team' where kind <> 'cohort' and name in ('Academic Administration', 'Technology') and category is null;
update public.workspaces set category = 'division'   where kind <> 'cohort' and name = 'High School Faculty' and category is null;

-- Create the rest of the list (skips any name that already exists)
insert into public.workspaces (name, description, kind, category, rule_division, rule_employee_type, created_by)
select v.name, v.description, 'team', v.category, v.rule_division, v.rule_employee_type, null
from (values
  ('EC/LS Social Studies', 'EC/LS Social Studies department', 'department', null::text, null::text),
  ('MS History', 'MS History department', 'department', null::text, null::text),
  ('HS History', 'HS History department', 'department', null::text, null::text),
  ('EC/LS/MS Languages', 'EC/LS/MS Languages department', 'department', null::text, null::text),
  ('HS Languages', 'HS Languages department', 'department', null::text, null::text),
  ('EC/LS Literacy', 'EC/LS Literacy department', 'department', null::text, null::text),
  ('MS Literature', 'MS Literature department', 'department', null::text, null::text),
  ('HS Literature', 'HS Literature department', 'department', null::text, null::text),
  ('EC/LS Math', 'EC/LS Math department', 'department', null::text, null::text),
  ('MS Math', 'MS Math department', 'department', null::text, null::text),
  ('HS Math', 'HS Math department', 'department', null::text, null::text),
  ('EC/LS/MS Physical Education/Athletics', 'EC/LS/MS Physical Education/Athletics department', 'department', null::text, null::text),
  ('HS Physical Education/Athletics', 'HS Physical Education/Athletics department', 'department', null::text, null::text),
  ('EC/LS/MS Science', 'EC/LS/MS Science department', 'department', null::text, null::text),
  ('HS Science', 'HS Science department', 'department', null::text, null::text),
  ('Technology Faculty', 'Technology Faculty department', 'department', null::text, null::text),
  ('EC/LS/MS Visual Arts', 'EC/LS/MS Visual Arts department', 'department', null::text, null::text),
  ('HS Visual Arts', 'HS Visual Arts department', 'department', null::text, null::text),
  ('EC/LS/MS Performing Arts', 'EC/LS/MS Performing Arts department', 'department', null::text, null::text),
  ('HS Performing Arts', 'HS Performing Arts department', 'department', null::text, null::text),
  ('HS Philosophy and Religion', 'HS Philosophy and Religion department', 'department', null::text, null::text),
  ('EC/LS Student Support and Counseling', 'EC/LS Student Support and Counseling', 'support_group', null, null),
  ('MS Student Support and Counseling', 'MS Student Support and Counseling', 'support_group', null, null),
  ('HS Student Support and Counseling', 'HS Student Support and Counseling', 'support_group', null, null),
  ('EC/LS/MS Librarians', 'EC/LS/MS Librarians', 'support_group', null, null),
  ('HS Librarians', 'HS Librarians', 'support_group', null, null),
  ('Academic Administration', 'Academic Administration team', 'admin_team', null, null),
  ('Senior Administration', 'Senior Administration team', 'admin_team', null, null),
  ('Operations', 'Operations team', 'admin_team', null, null),
  ('Office of Community Engagement', 'Office of Community Engagement team', 'admin_team', null, null),
  ('Admissions', 'Admissions team', 'admin_team', null, null),
  ('Advancement', 'Advancement team', 'admin_team', null, null),
  ('Facilities', 'Facilities team', 'admin_team', null, null),
  ('Athletics', 'Athletics team', 'admin_team', null, null),
  ('Communications', 'Communications team', 'admin_team', null, null),
  ('Business Office', 'Business Office team', 'admin_team', null, null),
  ('Technology', 'Technology team', 'admin_team', null, null),
  ('College Office', 'College Office team', 'admin_team', null, null),
  ('High School Faculty', 'All High School faculty', 'division', 'High School', 'faculty'),
  ('Middle School Faculty', 'All Middle School faculty', 'division', 'Middle School', 'faculty'),
  ('Lower School Faculty', 'All Lower School faculty', 'division', 'Lower School', 'faculty'),
  ('Early Childhood Faculty', 'All Early Childhood faculty', 'division', 'Early Childhood', 'faculty')
) as v(name, description, category, rule_division, rule_employee_type)
where not exists (
  select 1 from public.workspaces w where w.kind <> 'cohort' and lower(w.name) = lower(v.name)
);

-- Division Faculty groups fill themselves by rule
select public.sync_workspace_members(id)
from public.workspaces
where category = 'division' and rule_division is not null;

-- Technology faculty → Technology Faculty (they also stay in Technology)
insert into public.workspace_members (workspace_id, user_id, added_via)
select w.id, p.id, 'manual'
from public.workspaces w
join public.profiles p on lower(p.department) = 'technology' and p.employee_type = 'faculty'
where w.name = 'Technology Faculty' and w.category = 'department'
on conflict (workspace_id, user_id) do nothing;
