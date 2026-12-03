-- REVIEW ONLY. Never apply automatically or from this development session.
-- Subscription reconciliation only; staffing payments keep their existing path.
create table public.workteams_subscription_reconciliations(
 event_id text primary key, company_id uuid not null, customer_id text not null,
 subscription_id text not null, price_id text not null, subscription_status text not null,
 recorded_at timestamptz not null default clock_timestamp()
);
alter table public.workteams_subscription_reconciliations enable row level security;
revoke all on public.workteams_subscription_reconciliations from public,anon,authenticated,service_role;
create function public.workteams_reconcile_subscription_event(
 p_event_id text,p_event_type text,p_company_id uuid,
 p_expected_customer text,p_expected_subscription text,p_expected_status text,p_expected_tier text,
 p_subscription_id text,p_subscription_status text,p_price_id text
) returns text language plpgsql security definer set search_path='' as $fn$
declare e record; c record; receipt record; mapped_tier text; matches integer; terminal boolean;
begin
 if p_event_id is null or p_event_id !~ '^evt_[a-zA-Z0-9_]{1,200}$'
  or p_event_type is null or p_event_type not in ('checkout.session.completed',
   'customer.subscription.updated','customer.subscription.deleted','invoice.payment_failed','invoice.payment_succeeded')
  or p_company_id is null or p_expected_customer is null or p_expected_customer !~ '^cus_[a-zA-Z0-9_]{1,200}$'
  or p_subscription_id is null or p_subscription_id !~ '^sub_[a-zA-Z0-9_]{1,200}$'
  or p_price_id is null or p_price_id !~ '^price_[a-zA-Z0-9_]{1,200}$'
  or p_subscription_status is null or p_subscription_status !~ '^[a-z_]{1,64}$' then
  raise exception using errcode='22023',message='Invalid subscription reconciliation input';
 end if;
 -- One event lock serializes duplicate deliveries. Every mutation below,
 -- including company state, immutable receipt and completion, is atomic.
 insert into public.stripe_webhook_events(event_id,type,processed_at)
 values(p_event_id,p_event_type,null) on conflict(event_id) do nothing;
 select type,processed_at into strict e from public.stripe_webhook_events where event_id=p_event_id for update;
 if e.type is distinct from p_event_type then
  raise exception using errcode='22023',message='Event identity conflict';
 end if;
 select * into receipt from public.workteams_subscription_reconciliations where event_id=p_event_id;
 if found and (receipt.company_id is distinct from p_company_id
  or receipt.customer_id is distinct from p_expected_customer
  or receipt.subscription_id is distinct from p_subscription_id) then
  raise exception using errcode='22023',message='Event company binding conflict';
 end if;
 if e.processed_at is not null then return 'duplicate';end if;
 if receipt.event_id is not null then
  raise exception using errcode='40001',message='Incomplete reconciliation evidence';
 end if;
 -- Different events serialize on the company; stale snapshots must retry.
 select id,stripe_customer_id,stripe_subscription_id,subscription_status,tier,is_complimentary
 into c from public.companies where id=p_company_id for update;
 if not found or c.is_complimentary is distinct from false
  or c.stripe_customer_id is distinct from p_expected_customer
  or c.stripe_subscription_id is distinct from p_expected_subscription
  or c.subscription_status is distinct from p_expected_status
  or c.tier is distinct from p_expected_tier then
  raise exception using errcode='40001',message='Company billing snapshot changed';
 end if;
 if (p_event_type='checkout.session.completed' and c.stripe_subscription_id is not null and c.stripe_subscription_id<>p_subscription_id)
  or (p_event_type<>'checkout.session.completed' and c.stripe_subscription_id is distinct from p_subscription_id) then
  raise exception using errcode='22023',message='Subscription binding conflict';
 end if;
 select count(*),min(tier) into matches,mapped_tier from public.product_tiers where stripe_price_id=p_price_id;
 terminal:=p_subscription_status in ('canceled','incomplete_expired');
 if matches>1 or (not terminal and (matches<>1 or mapped_tier is null)) then
  raise exception using errcode='22023',message='App-owned price is ambiguous or unavailable';
 end if;
 if terminal and c.stripe_subscription_id is null then
  raise exception using errcode='22023',message='Terminal checkout cannot bind a subscription';
 end if;
 -- Preserve existing access rules, including deny-paid for future statuses.
 update public.companies
 set tier=case when p_subscription_status in ('active','trialing') then mapped_tier else 'starter' end,
  stripe_subscription_id=case when terminal then null else p_subscription_id end,
  subscription_status=p_subscription_status where id=p_company_id;
 insert into public.workteams_subscription_reconciliations(
  event_id,company_id,customer_id,subscription_id,price_id,subscription_status)
 values(p_event_id,p_company_id,p_expected_customer,p_subscription_id,p_price_id,p_subscription_status);
 update public.stripe_webhook_events set processed_at=clock_timestamp() where event_id=p_event_id;
 return 'recorded';
end
$fn$;
revoke all on function public.workteams_reconcile_subscription_event(text,text,uuid,text,text,text,text,text,text,text)
 from public,anon,authenticated,service_role;
grant execute on function public.workteams_reconcile_subscription_event(text,text,uuid,text,text,text,text,text,text,text)
 to service_role;
