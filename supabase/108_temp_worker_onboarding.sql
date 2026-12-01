-- 108: Temp staffing — worker onboarding pack (employment paperwork).
--
-- Group B1 of the temp-agency completeness build (2026-12-01 gap list).
-- The application already carried self-report flags (i9_completed,
-- drug policy acknowledgement). A real agency's worker file needs the
-- actual paperwork state and the clocks the law puts on it:
--
-- * hire_date drives every clock below.
-- * Federal W-4 and (Missouri) MO W-4 receipt dates.
-- * I-9 Section 1 / Section 2 dates (Section 2 is due within 3
--   business days of the first day of employment, 8 CFR 274a.2).
-- * Missouri's two 20-day filings: the MO W-4 copy to the Department
--   of Revenue and new-hire reporting, each within 20 days of hire.
-- * The drug TEST RESULT on the worker file (the application only had
--   the policy acknowledgement).
--
-- Documents themselves live in a new PRIVATE bucket,
-- temp-worker-documents, readable and writable by company managers
-- only — a worker's I-9 and W-4 are never member-readable the way the
-- general company library (097) is. Metadata rows live in
-- temp_worker_documents under the same manager-only rule.

alter table public.temp_applications
  add column if not exists hire_date date,
  add column if not exists w4_federal_received_at date,
  add column if not exists w4_mo_received_at date,
  add column if not exists mo_w4_sent_to_dor_at date,
  add column if not exists new_hire_reported_at date,
  add column if not exists i9_section1_date date,
  add column if not exists i9_section2_date date,
  add column if not exists i9_documents_notes text not null default '',
  add column if not exists drug_test_status text not null default 'not_required'
    check (drug_test_status in ('not_required', 'pending', 'negative', 'positive', 'refused')),
  add column if not exists drug_test_date date,
  add column if not exists drug_test_provider text not null default '';

create table if not exists public.temp_worker_documents (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  application_id uuid not null references public.temp_applications(id) on delete cascade,
  doc_type text not null default 'other'
    check (doc_type in ('i9', 'w4_federal', 'w4_mo', 'id_document', 'drug_result', 'bg_report', 'certificate', 'other')),
  title text not null default '',
  storage_key text not null,
  file_name text not null default '',
  mime_type text not null default '',
  size_bytes bigint,
  uploaded_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists temp_worker_documents_app_idx
  on public.temp_worker_documents (company_id, application_id, created_at desc);

grant select, insert, update, delete on public.temp_worker_documents to authenticated;
grant all on public.temp_worker_documents to service_role;

alter table public.temp_worker_documents enable row level security;

drop policy if exists "temp worker docs manager read" on public.temp_worker_documents;
create policy "temp worker docs manager read"
  on public.temp_worker_documents
  for select to authenticated
  using (public.is_company_manager(temp_worker_documents.company_id));

drop policy if exists "temp worker docs manager insert" on public.temp_worker_documents;
create policy "temp worker docs manager insert"
  on public.temp_worker_documents
  for insert to authenticated
  with check (public.is_company_manager(temp_worker_documents.company_id));

drop policy if exists "temp worker docs manager update" on public.temp_worker_documents;
create policy "temp worker docs manager update"
  on public.temp_worker_documents
  for update to authenticated
  using (public.is_company_manager(temp_worker_documents.company_id))
  with check (public.is_company_manager(temp_worker_documents.company_id));

drop policy if exists "temp worker docs manager delete" on public.temp_worker_documents;
create policy "temp worker docs manager delete"
  on public.temp_worker_documents
  for delete to authenticated
  using (public.is_company_manager(temp_worker_documents.company_id));

-- Private bucket + manager-only storage access. Path shape:
-- <company_id>/<application_id>/<file name> — the first folder segment
-- is the company, checked with is_company_manager.
insert into storage.buckets (id, name, public)
values ('temp-worker-documents', 'temp-worker-documents', false)
on conflict (id) do nothing;

drop policy if exists temp_worker_docs_storage_read on storage.objects;
create policy temp_worker_docs_storage_read on storage.objects
  for select to authenticated
  using (
    bucket_id = 'temp-worker-documents'
    and public.is_company_manager(((storage.foldername(name))[1])::uuid)
  );

drop policy if exists temp_worker_docs_storage_insert on storage.objects;
create policy temp_worker_docs_storage_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'temp-worker-documents'
    and public.is_company_manager(((storage.foldername(name))[1])::uuid)
  );

drop policy if exists temp_worker_docs_storage_update on storage.objects;
create policy temp_worker_docs_storage_update on storage.objects
  for update to authenticated
  using (
    bucket_id = 'temp-worker-documents'
    and public.is_company_manager(((storage.foldername(name))[1])::uuid)
  );

drop policy if exists temp_worker_docs_storage_delete on storage.objects;
create policy temp_worker_docs_storage_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'temp-worker-documents'
    and public.is_company_manager(((storage.foldername(name))[1])::uuid)
  );
