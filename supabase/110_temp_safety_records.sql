-- 110: Temp staffing — safety records: comp class codes, the OSHA
-- training split per assignment, and the injury/incident log.
--
-- Group C1 of the temp-agency completeness build (2026-12-01 gap list).
--
-- * workers_comp_class_code rides the job order (research: the class
--   code belongs on the job order — it prices the risk of THAT work,
--   and the agency's comp premium follows it).
-- * temp_training_splits records, per assignment, who owed which
--   training — agency or host — and when it happened. OSHA treats
--   staffing agency and host as joint employers; the split has to be
--   agreed and recorded BEFORE the assignment starts, not argued
--   after an injury.
-- * temp_incidents is the agency's own injury/illness/near-miss log
--   (and the complaint log): what happened, whether it is OSHA
--   recordable, when the client was told, and what was done. OSHA
--   injury logs are kept 5 years (retention clocks land in Group D).

alter table public.temp_job_requests
  add column if not exists workers_comp_class_code text not null default '';

create table if not exists public.temp_training_splits (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  assignment_id uuid not null references public.temp_assignments(id) on delete cascade,
  topic text not null,
  responsible text not null check (responsible in ('agency', 'client', 'shared')),
  completed_at date,
  completed_by_name text not null default '',
  notes text not null default '',
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (assignment_id, topic)
);

create index if not exists temp_training_splits_company_idx
  on public.temp_training_splits (company_id, assignment_id);

grant select, insert, update, delete on public.temp_training_splits to authenticated;
grant all on public.temp_training_splits to service_role;

alter table public.temp_training_splits enable row level security;

drop policy if exists "temp splits manager read" on public.temp_training_splits;
create policy "temp splits manager read"
  on public.temp_training_splits
  for select to authenticated
  using (public.is_company_manager(temp_training_splits.company_id));

drop policy if exists "temp splits manager insert" on public.temp_training_splits;
create policy "temp splits manager insert"
  on public.temp_training_splits
  for insert to authenticated
  with check (public.is_company_manager(temp_training_splits.company_id));

drop policy if exists "temp splits manager update" on public.temp_training_splits;
create policy "temp splits manager update"
  on public.temp_training_splits
  for update to authenticated
  using (public.is_company_manager(temp_training_splits.company_id))
  with check (public.is_company_manager(temp_training_splits.company_id));

drop policy if exists "temp splits manager delete" on public.temp_training_splits;
create policy "temp splits manager delete"
  on public.temp_training_splits
  for delete to authenticated
  using (public.is_company_manager(temp_training_splits.company_id));

create table if not exists public.temp_incidents (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  assignment_id uuid references public.temp_assignments(id) on delete set null,
  job_request_id uuid references public.temp_job_requests(id) on delete set null,
  member_id uuid references public.company_members(id) on delete set null,
  client_profile_id uuid references public.temp_client_profiles(id) on delete set null,
  incident_date date not null,
  incident_type text not null default 'injury'
    check (incident_type in ('injury', 'illness', 'near_miss', 'property_damage', 'complaint')),
  description text not null default '',
  osha_recordable boolean not null default false,
  reported_to_client_at date,
  action_taken text not null default '',
  status text not null default 'open' check (status in ('open', 'closed')),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists temp_incidents_company_idx
  on public.temp_incidents (company_id, incident_date desc);

grant select, insert, update, delete on public.temp_incidents to authenticated;
grant all on public.temp_incidents to service_role;

alter table public.temp_incidents enable row level security;

drop policy if exists "temp incidents manager read" on public.temp_incidents;
create policy "temp incidents manager read"
  on public.temp_incidents
  for select to authenticated
  using (public.is_company_manager(temp_incidents.company_id));

drop policy if exists "temp incidents manager insert" on public.temp_incidents;
create policy "temp incidents manager insert"
  on public.temp_incidents
  for insert to authenticated
  with check (public.is_company_manager(temp_incidents.company_id));

drop policy if exists "temp incidents manager update" on public.temp_incidents;
create policy "temp incidents manager update"
  on public.temp_incidents
  for update to authenticated
  using (public.is_company_manager(temp_incidents.company_id))
  with check (public.is_company_manager(temp_incidents.company_id));

drop policy if exists "temp incidents manager delete" on public.temp_incidents;
create policy "temp incidents manager delete"
  on public.temp_incidents
  for delete to authenticated
  using (public.is_company_manager(temp_incidents.company_id));
