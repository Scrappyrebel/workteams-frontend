-- 109: Temp staffing — FCRA file: disclosure snapshot + adverse-action log.
--
-- Group B2 of the temp-agency completeness build (2026-12-01 gap list).
--
-- * bg_check_disclosure_text snapshots the exact standalone disclosure
--   (lib/temp-fcra.js) onto the application at consent time, so the
--   worker's file can prove what was shown. Until now the file held
--   only a timestamp claiming a paragraph inside the form was shown —
--   and a disclosure buried in a form is not the standalone document
--   15 USC 1681b(b)(2) requires.
-- * temp_adverse_actions records the two-step adverse-action process
--   1681b(b)(3) requires: (1) pre-adverse notice with a copy of the
--   report and the CFPB summary of rights, (2) a reasonable waiting
--   period, (3) the final notice. A database guard refuses a final
--   record with no pre-adverse record before it for the same worker.

alter table public.temp_applications
  add column if not exists bg_check_disclosure_text text;

create table if not exists public.temp_adverse_actions (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  application_id uuid not null references public.temp_applications(id) on delete cascade,
  stage text not null check (stage in ('pre_adverse', 'final')),
  reason text not null default '',
  report_provider text not null default '',
  report_ref text not null default '',
  notice_sent_at date,
  report_copy_enclosed boolean not null default false,
  summary_of_rights_enclosed boolean not null default false,
  waiting_period_days int check (waiting_period_days is null or waiting_period_days >= 0),
  final_decision text check (final_decision is null or final_decision in ('declined', 'proceeded_anyway')),
  decided_by uuid references auth.users(id) on delete set null,
  notes text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists temp_adverse_actions_app_idx
  on public.temp_adverse_actions (company_id, application_id, created_at);

grant select, insert, update, delete on public.temp_adverse_actions to authenticated;
grant all on public.temp_adverse_actions to service_role;

alter table public.temp_adverse_actions enable row level security;

drop policy if exists "temp adverse manager read" on public.temp_adverse_actions;
create policy "temp adverse manager read"
  on public.temp_adverse_actions
  for select to authenticated
  using (public.is_company_manager(temp_adverse_actions.company_id));

drop policy if exists "temp adverse manager insert" on public.temp_adverse_actions;
create policy "temp adverse manager insert"
  on public.temp_adverse_actions
  for insert to authenticated
  with check (public.is_company_manager(temp_adverse_actions.company_id));

drop policy if exists "temp adverse manager update" on public.temp_adverse_actions;
create policy "temp adverse manager update"
  on public.temp_adverse_actions
  for update to authenticated
  using (public.is_company_manager(temp_adverse_actions.company_id))
  with check (public.is_company_manager(temp_adverse_actions.company_id));

drop policy if exists "temp adverse manager delete" on public.temp_adverse_actions;
create policy "temp adverse manager delete"
  on public.temp_adverse_actions
  for delete to authenticated
  using (public.is_company_manager(temp_adverse_actions.company_id));

-- FCRA order is law, not workflow preference: no final adverse-action
-- record may exist for a worker with no pre-adverse record first.
create or replace function public.workteams_guard_temp_adverse_action()
returns trigger
language plpgsql
as $$
begin
  if new.stage = 'final' then
    if not exists (
      select 1 from public.temp_adverse_actions a
      where a.application_id = new.application_id
        and a.stage = 'pre_adverse'
        and (tg_op = 'INSERT' or a.id <> new.id)
    ) then
      raise exception 'FCRA: a pre-adverse-action notice must be recorded before a final adverse action.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists temp_adverse_actions_guard on public.temp_adverse_actions;
create trigger temp_adverse_actions_guard
  before insert or update on public.temp_adverse_actions
  for each row execute function public.workteams_guard_temp_adverse_action();

grant execute on function public.workteams_guard_temp_adverse_action() to authenticated;
grant execute on function public.workteams_guard_temp_adverse_action() to service_role;
