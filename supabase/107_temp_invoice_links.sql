-- 107: Temp staffing — link the app's invoices (061) to temp records.
--
-- Group A3 of the temp-agency completeness build (2026-12-01 gap list).
-- WorkTeams already has a complete invoicing system (061: invoices,
-- line items, immutable payments, derived totals/status, per-company
-- numbering). The temp module deliberately does NOT get a second
-- invoice table — 061's header keeps the temp client table out of the
-- general system, so this migration only adds the two link columns
-- that let an invoice say which temp client and job order it bills.
-- Everything else (numbering, payments, aging) is 061's machinery.

alter table public.invoices
  add column if not exists temp_client_profile_id uuid
    references public.temp_client_profiles(id) on delete set null;
alter table public.invoices
  add column if not exists temp_job_request_id uuid
    references public.temp_job_requests(id) on delete set null;

create index if not exists invoices_temp_client_idx
  on public.invoices (company_id, temp_client_profile_id)
  where temp_client_profile_id is not null;
create index if not exists invoices_temp_request_idx
  on public.invoices (temp_job_request_id)
  where temp_job_request_id is not null;

comment on column public.invoices.temp_client_profile_id is
  'Set only for temp-agency invoices (migration 107): the temp_client_profiles row this invoice bills.';
comment on column public.invoices.temp_job_request_id is
  'Set only for temp-agency invoices (migration 107): the temp_job_requests order this invoice bills.';
