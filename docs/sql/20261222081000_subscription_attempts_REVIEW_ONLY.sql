-- REVIEW ONLY. Apply only in an approved disposable DB after confirming
-- baseline companies/product_tiers types, billing trigger, and grants.
-- Service role only, no authenticated browser access.
create table public.billing_subscription_attempts (
 company_id uuid primary key references public.companies(id) on delete cascade,
 attempt_id uuid not null unique default gen_random_uuid(),
 created_at timestamptz not null default clock_timestamp(),
 lease_token uuid,
 lease_until timestamptz,
 tier text not null,
 price_id text not null,
 customer_email text,
 customer_name text,
 initial_customer_id text,
 provider_started boolean not null default false,
 initial_subscription_id text
);
alter table public.billing_subscription_attempts enable row level security;
revoke all on public.billing_subscription_attempts from public, anon, authenticated;
grant select, insert, update, delete on public.billing_subscription_attempts to service_role;

create function public.wt_billing_claim(p_company uuid, p_tier text, p_price text, p_email text)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare c public.companies%rowtype; a public.billing_subscription_attempts%rowtype;
begin
 select * into c from public.companies where id = p_company for update;
 if not found then return jsonb_build_object('outcome','missing'); end if;
 if c.is_complimentary is true then return jsonb_build_object('outcome','complimentary'); end if;
 select * into a from public.billing_subscription_attempts where company_id = p_company for update;
 if found then
   if a.lease_until > clock_timestamp() then return jsonb_build_object('outcome','busy'); end if;
   if a.tier <> p_tier then
      if a.provider_started then return jsonb_build_object('outcome','different_plan'); end if;
      update public.billing_subscription_attempts set tier=p_tier,price_id=p_price where company_id=p_company returning * into a;
   end if;
 else
   insert into public.billing_subscription_attempts(company_id,tier,price_id,customer_email,customer_name,initial_customer_id,initial_subscription_id)
   values(p_company,p_tier,p_price,p_email,c.name,c.stripe_customer_id,c.stripe_subscription_id) returning * into a;
 end if;
 update public.billing_subscription_attempts set lease_token=gen_random_uuid(),lease_until=clock_timestamp()+interval '5 minutes'
 where company_id=p_company returning * into a;
 return jsonb_build_object('outcome','claimed','attempt',to_jsonb(a),
 'company',jsonb_build_object('stripe_customer_id',c.stripe_customer_id,'stripe_subscription_id',c.stripe_subscription_id),
 'can_create',a.created_at > clock_timestamp()-interval '20 hours');
end $$;

-- Recheck the durable lease and safe provider-key window immediately
-- before any provider write. An abandoned lease never authorizes writes.
create function public.wt_billing_authorize_create(p_company uuid,p_attempt uuid,p_lease uuid)
returns boolean language plpgsql security invoker set search_path = '' as $$
begin
 update public.billing_subscription_attempts set provider_started=true
 where company_id=p_company and attempt_id=p_attempt and lease_token=p_lease
 and lease_until > clock_timestamp()+interval '30 seconds'
 and created_at > clock_timestamp()-interval '20 hours';
 return found;
end $$;

create function public.wt_billing_save_customer(p_company uuid,p_attempt uuid,p_lease uuid,p_customer text)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare a public.billing_subscription_attempts%rowtype; c public.companies%rowtype;
begin
 select * into c from public.companies where id=p_company for update;
 select * into a from public.billing_subscription_attempts where company_id=p_company for update;
 if not found or a.attempt_id <> p_attempt or a.lease_token is distinct from p_lease or a.lease_until <= clock_timestamp() then return false; end if;
 if c.stripe_customer_id is not null and c.stripe_customer_id is distinct from p_customer then return false; end if;
 update public.companies set stripe_customer_id=p_customer where id=p_company;
 return true;
end $$;

create function public.wt_billing_finish(p_company uuid,p_attempt uuid,p_lease uuid,p_customer text,p_subscription text,p_status text,p_paid_invoice text)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare a public.billing_subscription_attempts%rowtype; c public.companies%rowtype; patch public.companies%rowtype;
begin
 select * into c from public.companies where id=p_company for update;
 select * into a from public.billing_subscription_attempts where company_id=p_company for update;
 if not found or a.attempt_id <> p_attempt or a.lease_token is distinct from p_lease or a.lease_until <= clock_timestamp() then return false; end if;
 if c.stripe_customer_id is distinct from p_customer then return false; end if;
 if c.stripe_subscription_id is not null and c.stripe_subscription_id is distinct from a.initial_subscription_id and c.stripe_subscription_id is distinct from p_subscription then return false; end if;
 -- Defense in depth: the service must supply a verified provider invoice
 -- identifier before finishing a new active subscription.
 if p_status = 'active' and (p_paid_invoice is null or p_paid_invoice !~ '^in_[A-Za-z0-9_]+$') then return false; end if;
 patch := jsonb_populate_record(null::public.companies,jsonb_build_object('tier',a.tier,'subscription_status',p_status));
 update public.companies set tier=case when p_status = 'active' then patch.tier else c.tier end,stripe_subscription_id=p_subscription,subscription_status=patch.subscription_status where id=p_company;
 delete from public.billing_subscription_attempts where company_id=p_company;
 return true;
end $$;

create function public.wt_billing_release(p_company uuid,p_attempt uuid,p_lease uuid,p_clear boolean default false)
returns boolean language plpgsql security invoker set search_path = '' as $$
begin
 if p_clear then
   delete from public.billing_subscription_attempts where company_id=p_company and attempt_id=p_attempt and lease_token=p_lease and not provider_started;
   if found then return true; end if;
 end if;
 update public.billing_subscription_attempts set lease_token=null,lease_until=null where company_id=p_company and attempt_id=p_attempt and lease_token=p_lease;
 return found;
end $$;
revoke all on function public.wt_billing_claim(uuid,text,text,text), public.wt_billing_authorize_create(uuid,uuid,uuid), public.wt_billing_save_customer(uuid,uuid,uuid,text), public.wt_billing_finish(uuid,uuid,uuid,text,text,text,text), public.wt_billing_release(uuid,uuid,uuid,boolean) from public, anon, authenticated;
grant execute on function public.wt_billing_claim(uuid,text,text,text), public.wt_billing_authorize_create(uuid,uuid,uuid), public.wt_billing_save_customer(uuid,uuid,uuid,text), public.wt_billing_finish(uuid,uuid,uuid,text,text,text,text), public.wt_billing_release(uuid,uuid,uuid,boolean) to service_role;
