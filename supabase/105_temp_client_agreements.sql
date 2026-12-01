-- 105: Temp staffing — client service agreements (MSA).
--
-- Group A1 of the temp-agency completeness build (2026-12-01 gap list).
-- The agreement is the anchor document between the agency (employer of
-- record) and the client: duty split, rates/markup, overtime billing,
-- temp-to-hire conversion terms, scope limits, injury notice.
--
-- Shape follows 081 (temp_payments): explicit grants in the same block,
-- manager-only RLS via public.is_company_manager, and a guard trigger —
-- here the guard freezes a signed agreement: once status = 'signed',
-- the text and the signature facts can never be edited (voiding is the
-- only way out, and voiding keeps the row).
--
-- The clause text rendered by lib/temp-agreement.js is a DRAFT pending
-- attorney review (see that file). This migration is data only.

create table if not exists public.temp_client_agreements (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  client_profile_id uuid references public.temp_client_profiles(id) on delete set null,
  -- Snapshots: the agreement must read correctly even if the client
  -- profile is later edited or deleted.
  client_business_name text not null,
  client_legal_name text not null default '',
  client_billing_address text not null default '',
  client_contact_name text not null default '',
  client_contact_email text not null default '',
  status text not null default 'draft'
    check (status in ('draft', 'sent', 'signed', 'void')),
  -- Duty split (OSHA joint-employer paper trail): each value is
  -- 'agency', 'client', or 'shared'.
  duties jsonb not null default '{}'::jsonb,
  -- Commercial terms snapshot (defaults seeded from temp_agency_config
  -- and the client profile at creation; frozen at signing).
  markup_percent numeric(6,2),
  ot_bill_multiplier numeric(4,2) not null default 1.50,
  min_hours_per_shift numeric(5,2) not null default 4,
  payment_terms text not null default '',
  conversion_fee_percent numeric(5,2),
  conversion_stepdown jsonb not null default '[]'::jsonb,
  conversion_waive_hours int,
  hire_track_options int[] not null default '{90,180}',
  -- The rendered agreement. Regenerated freely while draft; the guard
  -- freezes it (and the signature facts) at signing.
  agreement_text text not null default '',
  text_version text not null default 'msa-v1-draft',
  sent_at timestamptz,
  signer_name text not null default '',
  signer_title text not null default '',
  signer_email text not null default '',
  signed_at timestamptz,
  signed_via text not null default ''
    check (signed_via in ('', 'recorded_by_manager', 'client_link')),
  voided_at timestamptz,
  void_reason text not null default '',
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists temp_client_agreements_company_idx
  on public.temp_client_agreements (company_id, status);
create index if not exists temp_client_agreements_client_idx
  on public.temp_client_agreements (client_profile_id);

grant select, insert, update, delete on public.temp_client_agreements to authenticated;
grant all on public.temp_client_agreements to service_role;

alter table public.temp_client_agreements enable row level security;

drop policy if exists "temp agreements manager read" on public.temp_client_agreements;
create policy "temp agreements manager read"
  on public.temp_client_agreements
  for select to authenticated
  using (public.is_company_manager(temp_client_agreements.company_id));

drop policy if exists "temp agreements manager insert" on public.temp_client_agreements;
create policy "temp agreements manager insert"
  on public.temp_client_agreements
  for insert to authenticated
  with check (public.is_company_manager(temp_client_agreements.company_id));

drop policy if exists "temp agreements manager update" on public.temp_client_agreements;
create policy "temp agreements manager update"
  on public.temp_client_agreements
  for update to authenticated
  using (public.is_company_manager(temp_client_agreements.company_id))
  with check (public.is_company_manager(temp_client_agreements.company_id));

drop policy if exists "temp agreements manager delete" on public.temp_client_agreements;
create policy "temp agreements manager delete"
  on public.temp_client_agreements
  for delete to authenticated
  using (public.is_company_manager(temp_client_agreements.company_id));

-- Guard: a signed agreement is a legal record. Its text, terms, and
-- signature facts never change after signing; the only permitted
-- transition out of 'signed' is to 'void' (which keeps the row).
-- Deletes of signed rows are rejected outright.
create or replace function public.workteams_guard_temp_agreement()
returns trigger
language plpgsql
as $$
begin
  if tg_op = 'DELETE' then
    if old.status = 'signed' then
      raise exception 'A signed agreement cannot be deleted. Void it instead.';
    end if;
    return old;
  end if;
  if old.status = 'signed' then
    if new.status not in ('signed', 'void') then
      raise exception 'A signed agreement can only be voided.';
    end if;
    if new.agreement_text is distinct from old.agreement_text
       or new.duties is distinct from old.duties
       or new.markup_percent is distinct from old.markup_percent
       or new.conversion_fee_percent is distinct from old.conversion_fee_percent
       or new.conversion_stepdown is distinct from old.conversion_stepdown
       or new.signer_name is distinct from old.signer_name
       or new.signer_email is distinct from old.signer_email
       or new.signed_at is distinct from old.signed_at then
      raise exception 'A signed agreement is frozen. Void it and issue a new one.';
    end if;
  end if;
  if new.status = 'signed' and old.status <> 'signed' then
    if coalesce(new.signer_name, '') = '' or new.signed_at is null then
      raise exception 'Signing requires a signer name and a signed date.';
    end if;
    if coalesce(new.agreement_text, '') = '' then
      raise exception 'Signing requires the agreement text.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists temp_agreements_guard on public.temp_client_agreements;
create trigger temp_agreements_guard
  before update or delete on public.temp_client_agreements
  for each row execute function public.workteams_guard_temp_agreement();

grant execute on function public.workteams_guard_temp_agreement() to authenticated;
grant execute on function public.workteams_guard_temp_agreement() to service_role;
