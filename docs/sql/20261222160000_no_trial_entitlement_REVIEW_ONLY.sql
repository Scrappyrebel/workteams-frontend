-- REVIEW ONLY. Apply alongside the app correction after authorization.
-- Preserve all existing roles, membership predicates, complimentary exemption and default Starter access.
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
                 and c.subscription_status = 'active'))
    )
    when required = 'pro' then exists (
      select 1 from public.companies c
      where c.id = cid
        and (c.is_complimentary
             or (c.tier = 'pro'
                 and c.subscription_status = 'active'))
    )
    else false
  end;
$$;

revoke all on function public.company_tier_meets(uuid, text) from public;
grant execute on function public.company_tier_meets(uuid, text) to authenticated;

commit;
