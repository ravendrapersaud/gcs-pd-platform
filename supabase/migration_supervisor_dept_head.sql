-- ── supervisor_assignments: mark the department-head relationship ──
-- A department head acts as a co-supervisor for a faculty member (same
-- visibility/approval as any assignment) but is labelled distinctly in the
-- roster. Separate flag from is_primary; a given assignment is at most one of
-- primary / department head / plain additional.
-- Safe to run multiple times.
alter table public.supervisor_assignments
  add column if not exists is_department_head boolean not null default false;
