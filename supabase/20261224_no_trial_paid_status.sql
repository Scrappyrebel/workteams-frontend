-- 20261224_no_trial_paid_status.sql
--
-- Forward migration (Wendy's direct order, 2026-12-24: no free
-- trials on any app, ever). Applies the company_tier_meets()
-- definition from 20261209_complimentary_owner_exemption.sql as
-- edited on 2026-12-22/24 to the live database: for paying
-- companies only an 'active' subscription status counts toward
-- paid tiers — 'trialing' no longer grants paid-tier access.
-- Complimentary (owner) companies are unchanged: they meet every
-- tier outright. The function body below is identical to the
-- Dec 9 file as edited; this file exists so the live database
-- receives the change as a new forward migration instead of
-- re-running an already-applied one.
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
