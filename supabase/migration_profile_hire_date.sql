-- ── Profiles: year and month hired (idempotent) ─────────────────────
-- profiles.hire_year  — e.g. 2019
-- profiles.hire_month — 1–12, optional (leave blank when only the year
--                       is known)
-- Set by admins on the Roster and on a person's Portfolio page. Covered by
-- the existing profiles policies (admins may update any profile).
-- Safe to run multiple times.

alter table public.profiles
  add column if not exists hire_year  smallint,
  add column if not exists hire_month smallint;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'profiles_hire_year_check') then
    alter table public.profiles
      add constraint profiles_hire_year_check check (hire_year is null or hire_year between 1900 and 2100);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'profiles_hire_month_check') then
    alter table public.profiles
      add constraint profiles_hire_month_check check (hire_month is null or hire_month between 1 and 12);
  end if;
end $$;
