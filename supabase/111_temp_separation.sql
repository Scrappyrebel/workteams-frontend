-- 111: Temp staffing — separation facts on the worker's application.
--
-- Group D of the temp-agency completeness build (2026-12-01 gap list).
-- The final-pay clock needs to know WHEN a temp separated and HOW:
-- Missouri (RSMo 290.110) makes a discharged worker's final pay due
-- on the day of discharge; a worker who resigned is due by the next
-- regular payday. Without these two facts recorded, the clock in
-- lib/temp-clocks.js has nothing to run on. Columns only — the
-- onboarding API (108) maintains them alongside the hiring facts.

alter table public.temp_applications
  add column if not exists separated_at date,
  add column if not exists separation_type text not null default ''
    check (separation_type in ('', 'discharged', 'resigned', 'assignment_ended'));
