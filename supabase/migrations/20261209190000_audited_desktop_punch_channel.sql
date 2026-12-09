-- Owner-approved desktop employee clocking policy. Existing sites and
-- historical punches stay mobile_app so proof rules are never weakened.
alter table public.locations
  add column if not exists employee_clock_mode text not null default 'mobile_app'
  check (employee_clock_mode in ('mobile_app', 'desktop_web'));

alter table public.time_entries
  add column if not exists punch_channel text not null default 'mobile_app'
  check (punch_channel in ('mobile_app', 'desktop_web'));

comment on column public.locations.employee_clock_mode is
  'Employer-selected punch surface. desktop_web is time-only; mobile_app retains configured proof.';
comment on column public.time_entries.punch_channel is
  'Immutable audited channel captured at clock-in. Never infer from user agent or screen size.';

grant select(employee_clock_mode) on public.locations to authenticated;
grant select(punch_channel) on public.time_entries to authenticated;
