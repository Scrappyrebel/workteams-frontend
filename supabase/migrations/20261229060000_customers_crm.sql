-- Customers (CRM) v1 (Wendy's decision, 2026-12-29) — additive only.
--
-- Wendy ruled: no standalone CRM program. Each operating app carries a
-- Customers module, and every company inside the app gets its OWN
-- customer book, walled off from every other company. This migration
-- adds that book to WorkTeams:
--
-- * public.customers          — one row per customer of ONE company.
-- * public.customer_notes     — the dated notes timeline on a customer.
-- * public.customer_followups — follow-ups with due dates.
-- * public.customer_locations — the link between a customer and its
--   sites. A JOIN TABLE on purpose: no existing table gains a column,
--   so locations (and its geofence fields) stay byte-for-byte as they
--   are. Locations keep working exactly as they do today, linked or
--   not; invoicing keeps snapshotting the location's client fields
--   (the locations-are-the-clients invoicing concept is unchanged).
--
-- Nothing existing is altered: no table dropped, no column changed, no
-- policy on an existing table touched. Protected core (time entries,
-- Communication Book, videos, GPS/geofence logic) is not referenced.
--
-- Roles follow lib/roles.js: owner (3) > admin/manager (2) >
-- supervisor (1) > employee (0). Supervisors and up can READ a
-- company's customers (they work the sites); managers and up write;
-- only owner/admin delete a customer (its notes and follow-ups go
-- with it; its locations are unlinked, never deleted).

create table public.customers (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  name text not null check (length(trim(name)) between 1 and 200),
  contact_name text,
  phone text,
  email text,
  address text,
  notes text,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index customers_company_name_idx on public.customers (company_id, name);

create table public.customer_notes (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  customer_id uuid not null references public.customers(id) on delete cascade,
  author_user_id uuid,
  author_name text,
  body text not null check (length(trim(body)) between 1 and 4000),
  created_at timestamptz not null default now()
);
create index customer_notes_customer_idx on public.customer_notes (customer_id, created_at desc);

create table public.customer_followups (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  customer_id uuid not null references public.customers(id) on delete cascade,
  title text not null check (length(trim(title)) between 1 and 300),
  due_date date not null,
  done_at timestamptz,
  created_by uuid,
  created_at timestamptz not null default now()
);
create index customer_followups_customer_idx on public.customer_followups (customer_id, due_date);

create table public.customer_locations (
  company_id uuid not null references public.companies(id),
  customer_id uuid not null references public.customers(id) on delete cascade,
  location_id uuid not null references public.locations(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (customer_id, location_id)
);
create index customer_locations_location_idx on public.customer_locations (location_id);

alter table public.customers enable row level security;
alter table public.customer_notes enable row level security;
alter table public.customer_followups enable row level security;
alter table public.customer_locations enable row level security;

grant select, insert, update, delete on public.customers to authenticated;
grant select, insert, update, delete on public.customer_notes to authenticated;
grant select, insert, update, delete on public.customer_followups to authenticated;
grant select, insert, update, delete on public.customer_locations to authenticated;
grant all on public.customers to service_role;
grant all on public.customer_notes to service_role;
grant all on public.customer_followups to service_role;
grant all on public.customer_locations to service_role;

create policy customers_read on public.customers for select to authenticated
using (exists(select 1 from public.company_members m
  where m.company_id = customers.company_id and m.user_id = auth.uid()
    and m.role in ('owner','admin','manager','supervisor')));
create policy customers_write on public.customers for insert to authenticated
with check (exists(select 1 from public.company_members m
  where m.company_id = customers.company_id and m.user_id = auth.uid()
    and m.role in ('owner','admin','manager')));
create policy customers_update on public.customers for update to authenticated
using (exists(select 1 from public.company_members m
  where m.company_id = customers.company_id and m.user_id = auth.uid()
    and m.role in ('owner','admin','manager')))
with check (exists(select 1 from public.company_members m
  where m.company_id = customers.company_id and m.user_id = auth.uid()
    and m.role in ('owner','admin','manager')));
create policy customers_delete on public.customers for delete to authenticated
using (exists(select 1 from public.company_members m
  where m.company_id = customers.company_id and m.user_id = auth.uid()
    and m.role in ('owner','admin')));

create policy customer_notes_read on public.customer_notes for select to authenticated
using (exists(select 1 from public.company_members m
  where m.company_id = customer_notes.company_id and m.user_id = auth.uid()
    and m.role in ('owner','admin','manager','supervisor')));
create policy customer_notes_write on public.customer_notes for insert to authenticated
with check (exists(select 1 from public.company_members m
  where m.company_id = customer_notes.company_id and m.user_id = auth.uid()
    and m.role in ('owner','admin','manager','supervisor')));
create policy customer_notes_delete on public.customer_notes for delete to authenticated
using (exists(select 1 from public.company_members m
  where m.company_id = customer_notes.company_id and m.user_id = auth.uid()
    and m.role in ('owner','admin','manager')));

create policy customer_followups_read on public.customer_followups for select to authenticated
using (exists(select 1 from public.company_members m
  where m.company_id = customer_followups.company_id and m.user_id = auth.uid()
    and m.role in ('owner','admin','manager','supervisor')));
create policy customer_followups_write on public.customer_followups for insert to authenticated
with check (exists(select 1 from public.company_members m
  where m.company_id = customer_followups.company_id and m.user_id = auth.uid()
    and m.role in ('owner','admin','manager','supervisor')));
create policy customer_followups_update on public.customer_followups for update to authenticated
using (exists(select 1 from public.company_members m
  where m.company_id = customer_followups.company_id and m.user_id = auth.uid()
    and m.role in ('owner','admin','manager','supervisor')))
with check (exists(select 1 from public.company_members m
  where m.company_id = customer_followups.company_id and m.user_id = auth.uid()
    and m.role in ('owner','admin','manager','supervisor')));
create policy customer_followups_delete on public.customer_followups for delete to authenticated
using (exists(select 1 from public.company_members m
  where m.company_id = customer_followups.company_id and m.user_id = auth.uid()
    and m.role in ('owner','admin','manager')));

create policy customer_locations_read on public.customer_locations for select to authenticated
using (exists(select 1 from public.company_members m
  where m.company_id = customer_locations.company_id and m.user_id = auth.uid()
    and m.role in ('owner','admin','manager','supervisor')));
create policy customer_locations_write on public.customer_locations for insert to authenticated
with check (exists(select 1 from public.company_members m
  where m.company_id = customer_locations.company_id and m.user_id = auth.uid()
    and m.role in ('owner','admin','manager')));
create policy customer_locations_delete on public.customer_locations for delete to authenticated
using (exists(select 1 from public.company_members m
  where m.company_id = customer_locations.company_id and m.user_id = auth.uid()
    and m.role in ('owner','admin','manager')));
