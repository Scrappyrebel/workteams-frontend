-- REVIEW ONLY. Not an applied migration. Coordinate with the plan-change route.
begin;
create table public.workteams_plan_changes (
 id uuid primary key default gen_random_uuid(),
 company_id uuid not null references public.companies(id) on delete restrict,
 customer_id text not null,
 subscription_id text not null,
 item_id text not null,
 previous_price_id text not null,
 target_price_id text not null,
 target_tier text not null check (target_tier in ('starter','plus','pro')),
 created_at timestamptz not null default now(),
 completed_at timestamptz,
 check (previous_price_id <> target_price_id)
);
create unique index workteams_plan_change_one_pending
 on public.workteams_plan_changes(company_id) where completed_at is null;
alter table public.workteams_plan_changes enable row level security;
revoke all on public.workteams_plan_changes from public,anon,authenticated,service_role;
grant select,insert,update on public.workteams_plan_changes to service_role;
commit;
-- Do not automatically expire an ambiguous attempt. Reconcile the exact
-- provider attempt metadata, customer, subscription and target price.
-- Existing proration behavior is preserved; no production execution authorized.
