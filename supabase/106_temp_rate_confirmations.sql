-- 106: Temp staffing — written rate confirmations per job order.
--
-- Group A2 of the temp-agency completeness build (2026-12-01 gap list).
-- Until now the only "confirmation" was a bare number captured at
-- booking (temp_job_requests.bill_rate_confirmed, 048). A real agency
-- issues a written confirmation for every order and every rate change:
-- the per-assignment paper trail under the service agreement.
--
-- Shape follows 081/105: grants in the same block, manager-only RLS via
-- public.is_company_manager, and a guard trigger freezing issued rows.
-- A partial unique index enforces one live (issued) confirmation per
-- job request; issuing a new one supersedes the old.
--
-- agreement_id is a plain uuid (no FK): the agreements table arrives
-- in 105 and the two migrations must not depend on each other's order.

create table if not exists public.temp_rate_confirmations (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  job_request_id uuid not null references public.temp_job_requests(id) on delete cascade,
  client_profile_id uuid references public.temp_client_profiles(id) on delete set null,
  agreement_id uuid,
  version int not null default 1 check (version > 0),
  status text not null default 'draft'
    check (status in ('draft', 'issued', 'superseded', 'void')),
  -- Order snapshot (the confirmation must read correctly even if the
  -- job request is later edited).
  client_name text not null default '',
  client_email text not null default '',
  service_label text not null default '',
  staffing_type text not null default 'cleaning',
  site_address text not null default '',
  job_date date,
  shift_start time,
  shift_end time,
  headcount int,
  hours_requested numeric(10,2),
  -- Rate snapshot (frozen at issue by the guard).
  pay_rate numeric(10,2),
  bill_rate numeric(10,2),
  markup_percent numeric(6,2),
  ot_bill_multiplier numeric(4,2) not null default 1.50,
  min_hours_per_shift numeric(5,2) not null default 4,
  payment_terms text not null default '',
  required_tests text[] not null default '{}',
  bg_check_required boolean not null default false,
  drug_test_required boolean not null default false,
  confirmation_text text not null default '',
  issued_at timestamptz,
  issued_by uuid references auth.users(id) on delete set null,
  supersedes_id uuid references public.temp_rate_confirmations(id) on delete set null,
  voided_at timestamptz,
  void_reason text not null default '',
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists temp_rate_confirmations_company_idx
  on public.temp_rate_confirmations (company_id, job_request_id);
create unique index if not exists temp_rate_confirmations_one_issued_idx
  on public.temp_rate_confirmations (job_request_id)
  where status = 'issued';

grant select, insert, update, delete on public.temp_rate_confirmations to authenticated;
grant all on public.temp_rate_confirmations to service_role;

alter table public.temp_rate_confirmations enable row level security;

drop policy if exists "temp confirmations manager read" on public.temp_rate_confirmations;
create policy "temp confirmations manager read"
  on public.temp_rate_confirmations
  for select to authenticated
  using (public.is_company_manager(temp_rate_confirmations.company_id));

drop policy if exists "temp confirmations manager insert" on public.temp_rate_confirmations;
create policy "temp confirmations manager insert"
  on public.temp_rate_confirmations
  for insert to authenticated
  with check (public.is_company_manager(temp_rate_confirmations.company_id));

drop policy if exists "temp confirmations manager update" on public.temp_rate_confirmations;
create policy "temp confirmations manager update"
  on public.temp_rate_confirmations
  for update to authenticated
  using (public.is_company_manager(temp_rate_confirmations.company_id))
  with check (public.is_company_manager(temp_rate_confirmations.company_id));

drop policy if exists "temp confirmations manager delete" on public.temp_rate_confirmations;
create policy "temp confirmations manager delete"
  on public.temp_rate_confirmations
  for delete to authenticated
  using (public.is_company_manager(temp_rate_confirmations.company_id));

-- Guard: an issued confirmation is the paper the client was quoted on.
-- Its text and rates never change after issue; the only exits are
-- 'superseded' (a newer confirmation took over) and 'void'.
create or replace function public.workteams_guard_temp_rate_confirmation()
returns trigger
language plpgsql
as $$
begin
  if tg_op = 'DELETE' then
    if old.status in ('issued', 'superseded') then
      raise exception 'An issued rate confirmation cannot be deleted. Void it instead.';
    end if;
    return old;
  end if;
  if old.status in ('issued', 'superseded') then
    if new.status not in ('issued', 'superseded', 'void') then
      raise exception 'An issued confirmation can only be superseded or voided.';
    end if;
    if new.confirmation_text is distinct from old.confirmation_text
       or new.pay_rate is distinct from old.pay_rate
       or new.bill_rate is distinct from old.bill_rate
       or new.markup_percent is distinct from old.markup_percent
       or new.issued_at is distinct from old.issued_at then
      raise exception 'An issued rate confirmation is frozen. Issue a new version instead.';
    end if;
  end if;
  if new.status = 'issued' and old.status <> 'issued' then
    if coalesce(new.confirmation_text, '') = '' or new.issued_at is null then
      raise exception 'Issuing requires the confirmation text and an issued date.';
    end if;
    if new.bill_rate is null then
      raise exception 'Issuing requires a bill rate.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists temp_rate_confirmations_guard on public.temp_rate_confirmations;
create trigger temp_rate_confirmations_guard
  before update or delete on public.temp_rate_confirmations
  for each row execute function public.workteams_guard_temp_rate_confirmation();

grant execute on function public.workteams_guard_temp_rate_confirmation() to authenticated;
grant execute on function public.workteams_guard_temp_rate_confirmation() to service_role;
