-- 20261209_complimentary_owner_exemption.sql
--
-- Owner exemption: a complimentary company meets every tier.
--
-- Defect (found 2026-12-09, Wendy's own phone): company_tier_meets()
-- keyed its 'plus' and 'pro' branches on the companies.tier column
-- and used is_complimentary only to waive the subscription-status
-- check. The product owner's own company (Lilly B's Janitorial)
-- carries tier = 'starter' with is_complimentary = true, so the
-- database denied it every Plus/Pro feature — the app showed the
-- padlocks while the header said "Pro Plus". The app-side mirror of
-- this rule (lib/tiers.js entitledTier) carried the same defect and
-- is fixed in the same pass.
--
-- Owner rule (Wendy, 2026-11-16): the owner is never tier-locked in
-- her own companies — a complimentary company holds the top plan
-- outright, whatever its tier column or subscription status says.
--
-- This file replaces ONLY the company_tier_meets definition from
-- 024_audit_repair.sql; the revoke/grant are restated so the file
-- is self-contained. Paying companies keep the tier conditions from
-- 024, with one change (Wendy, 2026-12-22: no free trials): only an
-- 'active' subscription status counts — 'trialing' no longer grants
-- paid-tier access, matching lib/tiers.js PAID_SUBSCRIPTION_STATUSES.
--
-- One transaction: paste the whole file into one fresh query tab
-- and press Run once.

begin;

create or replace function public.company_tier_meets(cid uuid, required text)
returns boolean
language sql
security definer
set search_path = public
as $$
  select case
    when required = 'starter' then true
    when required = 'plus' then exists (
      select 1 from public.companies c
      where c.id = cid
        and (c.is_complimentary
             or (c.tier in ('plus', 'pro')
                 and c.subscription_status in ('active')))
    )
    when required = 'pro' then exists (
      select 1 from public.companies c
      where c.id = cid
        and (c.is_complimentary
             or (c.tier = 'pro'
                 and c.subscription_status in ('active')))
    )
    else false
  end;
$$;

revoke all on function public.company_tier_meets(uuid, text) from public;
grant execute on function public.company_tier_meets(uuid, text) to authenticated;

commit;
