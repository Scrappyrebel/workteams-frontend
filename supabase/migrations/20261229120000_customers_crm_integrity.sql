-- Customers (CRM) v1 integrity (review corrections, 2026-12-29) —
-- HELD FOR REVIEW: not applied to production until reviewed.
--
-- The v1 policies check that the writer belongs to the company named
-- on the row being written. They do not, by themselves, prove the
-- OTHER side of a relationship lives in that same company: a manager
-- who knew a foreign location's id could have named it on a link row
-- for their own company. These triggers close that in the database,
-- where it belongs:
--
-- * customer_notes / customer_followups: the customer named on the
--   row must belong to the row's company.
-- * customer_locations: BOTH the customer and the location must
--   belong to the row's company.
--
-- A mismatch raises an exception and the write rolls back. Existing
-- rows are untouched (v1 shipped with no cross-company rows — the
-- tables were created empty the same morning); the triggers guard
-- every insert and update from here on.

create or replace function public.enforce_customer_company()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  owner_company uuid;
begin
  select company_id into owner_company from public.customers where id = new.customer_id;
  if owner_company is null then
    raise exception 'customer % does not exist', new.customer_id;
  end if;
  if owner_company <> new.company_id then
    raise exception 'customer % belongs to a different company', new.customer_id;
  end if;
  return new;
end;
$$;

create or replace function public.enforce_customer_location_company()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  customer_company uuid;
  location_company uuid;
begin
  select company_id into customer_company from public.customers where id = new.customer_id;
  if customer_company is null then
    raise exception 'customer % does not exist', new.customer_id;
  end if;
  if customer_company <> new.company_id then
    raise exception 'customer % belongs to a different company', new.customer_id;
  end if;
  select company_id into location_company from public.locations where id = new.location_id;
  if location_company is null then
    raise exception 'location % does not exist', new.location_id;
  end if;
  if location_company <> new.company_id then
    raise exception 'location % belongs to a different company', new.location_id;
  end if;
  return new;
end;
$$;

grant execute on function public.enforce_customer_company() to authenticated;
grant execute on function public.enforce_customer_company() to service_role;
grant execute on function public.enforce_customer_location_company() to authenticated;
grant execute on function public.enforce_customer_location_company() to service_role;

create trigger customer_notes_company_guard
  before insert or update on public.customer_notes
  for each row execute function public.enforce_customer_company();

create trigger customer_followups_company_guard
  before insert or update on public.customer_followups
  for each row execute function public.enforce_customer_company();

create trigger customer_locations_company_guard
  before insert or update on public.customer_locations
  for each row execute function public.enforce_customer_location_company();

-- The invariant must also hold when the PARENT side moves. The child
-- guards above fire on writes to the child rows; they cannot see a
-- customer or a location being moved to another company afterwards,
-- which would strand saved relationships pointing across companies.
-- These guards refuse such a move while relationships exist that the
-- move would make inconsistent. They change no data and no behavior
-- beyond refusing the inconsistent move itself.
create or replace function public.enforce_customer_company_stable()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.company_id is distinct from old.company_id and (
    exists (select 1 from public.customer_locations l
            where l.customer_id = old.id and l.company_id <> new.company_id)
    or exists (select 1 from public.customer_notes n
               where n.customer_id = old.id and n.company_id <> new.company_id)
    or exists (select 1 from public.customer_followups f
               where f.customer_id = old.id and f.company_id <> new.company_id)
  ) then
    raise exception 'customer % has saved relationships that a company move would strand across companies', old.id;
  end if;
  return new;
end;
$$;

create or replace function public.enforce_location_company_stable()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.company_id is distinct from old.company_id and exists (
    select 1 from public.customer_locations l
    where l.location_id = old.id and l.company_id <> new.company_id
  ) then
    raise exception 'location % is linked to a customer in another company; unlink it before moving it', old.id;
  end if;
  return new;
end;
$$;

grant execute on function public.enforce_customer_company_stable() to authenticated, service_role;
grant execute on function public.enforce_location_company_stable() to authenticated, service_role;

create trigger customers_company_move_guard
  before update of company_id on public.customers
  for each row execute function public.enforce_customer_company_stable();

create trigger locations_company_move_guard
  before update of company_id on public.locations
  for each row execute function public.enforce_location_company_stable();
