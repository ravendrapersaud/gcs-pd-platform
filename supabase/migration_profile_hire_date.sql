-- ── Profiles: month and year hired (idempotent) ─────────────────────
-- profiles.hire_date — the month a person was hired, stored as the first
-- of that month (only the month and year are meaningful). Edited on the
-- Roster and loaded through the roster CSV's hire_month column (YYYY-MM).
-- Covered by the existing profiles policies. Safe to run multiple times.

alter table public.profiles
  add column if not exists hire_date date;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'profiles_hire_date_first_of_month') then
    alter table public.profiles
      add constraint profiles_hire_date_first_of_month check (hire_date is null or extract(day from hire_date) = 1);
  end if;
end $$;
