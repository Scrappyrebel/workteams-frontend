-- 104_platform_owner_company_creation.sql
-- Company creation is owner-side only (Wendy's ruling, 2026-11-30).
-- Until now ANY signed-in person could create a company from the
-- picker ("companies insert as creator" checked only that the row
-- named its creator) — the door an employee once walked through to
-- create a duplicate company by accident. Subscribers pick from the
-- platforms that exist and sign their company up; a new company is
-- made on the owner's side, by the owner, and the buyer is added to
-- it. Existing companies and memberships are untouched.
--
-- This migration:
--   * creates public.platform_owners (email list; row-level
--     security on, NO policies — nobody reads it through the API);
--   * seeds it with the owner's own sign-in emails;
--   * adds public.is_platform_owner() — the one door to the list,
--     a security-definer function that answers for the signed-in
--     email only;
--   * replaces the companies INSERT policy so an insert must BOTH
--     name its creator AND come from a platform owner. The billing
--     guard trigger's insert rules are unchanged.

begin;

create table if not exists public.platform_owners (
  email text primary key,
  created_at timestamptz not null default now()
);

alter table public.platform_owners enable row level security;

revoke all on public.platform_owners from anon, authenticated;
grant all on public.platform_owners to service_role;

insert into public.platform_owners (email) values
  ('lillybsjanitorial@gmail.com'),
  ('wendymiller357@gmail.com')
on conflict (email) do nothing;

create or replace function public.is_platform_owner()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.platform_owners p
    where p.email = lower(auth.jwt() ->> 'email')
  )
$$;

grant execute on function public.is_platform_owner() to authenticated;

drop policy if exists "companies insert as creator" on companies;

create policy "companies insert as creator"
  on companies for insert
  with check (created_by = auth.uid() and public.is_platform_owner());

commit;
