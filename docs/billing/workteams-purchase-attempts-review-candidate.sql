-- Review only. Not an applied migration. WorkTeams database hkmkerzjzuxwyotgkoua.
-- Never automatically release an ambiguous purchase or alter existing company access.
begin;
create table public.workteams_purchase_attempts (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete restrict,
  tier text not null check (tier in ('starter','plus','pro')),
  price_id text not null,
  customer_id text not null,
  previous_subscription_id text,
  trial_eligible boolean not null,
  stripe_subscription_id text unique,
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  check (completed_at is null or stripe_subscription_id is not null)
);
create unique index workteams_one_pending_purchase
  on public.workteams_purchase_attempts(company_id) where completed_at is null;
alter table public.workteams_purchase_attempts enable row level security;
revoke all on public.workteams_purchase_attempts from public, anon, authenticated, service_role;
grant select,insert,update on public.workteams_purchase_attempts to service_role;
commit;
-- Review existing Stripe history and bindings before release. No historical backfill here.
-- Requires actual PostgreSQL tests, recovery acceptance, and coordinated release.
