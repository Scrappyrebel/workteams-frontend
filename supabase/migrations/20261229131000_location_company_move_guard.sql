-- Customers (CRM) — location company-move guard. HELD SEPARATELY.
--
-- *** SEPARATE APPROVAL REQUIRED ***
-- This migration puts a guard on the PROTECTED locations table's
-- company_id update path. It is split out of
-- 20261229120000_customers_crm_integrity.sql on review (2026-12-29)
-- so it can be approved on its own. DO NOT APPLY without that
-- separate approval. It changes no location data and no location
-- behavior beyond refusing the one inconsistent move below.
--
-- The rule: a location may not be moved to another company while it
-- is linked (customer_locations) to a customer in a company other
-- than the destination — the move would strand a saved customer/site
-- relationship across companies. Unlink first, then move.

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

grant execute on function public.enforce_location_company_stable() to authenticated, service_role;

create trigger locations_company_move_guard
  before update of company_id on public.locations
  for each row execute function public.enforce_location_company_stable();
