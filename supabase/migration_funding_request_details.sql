-- ── Funding requests: application questions (idempotent) ────────────
-- The New Funding Request form now asks for the details below. `title` is
-- the Activity Title and `description` the Description, as before; `amount`
-- stays the total requested (registration + travel), so allotment math is
-- unchanged. All nullable: requests made before this change have none.
-- Covered by the existing funding_requests policies. Safe to run twice.

alter table public.funding_requests
  add column if not exists pd_type            text,           -- Type of PD (workshop, conference, course, …)
  add column if not exists provider           text,           -- Provider / Organization
  add column if not exists link_url           text,           -- Link or website
  add column if not exists event_dates        text,           -- Dates, as written (start and finish)
  add column if not exists cost_registration  numeric(10,2),  -- Estimated cost of registration
  add column if not exists cost_travel        numeric(10,2),  -- Estimated travel & accommodations (0 if none)
  add column if not exists goal_connection    text,           -- How this relates to yearly or school goals
  add column if not exists role_impact        text,           -- How it improves the person's role at Grace (100+ words)
  add column if not exists self_study_notes   text,           -- Self-guided / independent study (optional)
  add column if not exists international_answers text,        -- International PD questions (required when overseas)
  add column if not exists additional_notes   text,           -- Anything else (optional)
  add column if not exists conflict_cleared   boolean;        -- Contacted division director/supervisor about conflicts?
