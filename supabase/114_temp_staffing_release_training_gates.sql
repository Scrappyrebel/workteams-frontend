-- 114: Staffing stays closed until fresh owner release approval, and an
-- accepted offer requires the current, manager-approved worker orientation.
-- Applying this migration does not enable staffing for any company.

alter table public.temp_agency_config
  alter column enabled set default false;

-- Retire every pre-hold activation. Each company must receive a fresh,
-- explicit post-hold owner approval before enabled may be set true again.
update public.temp_agency_config set enabled = false where enabled = true;

create or replace function public.accept_temp_shift_offer(
  p_offer_id uuid,
  p_company_id uuid,
  p_user_id uuid
) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  o public.temp_shift_offers%rowtype;
  assignment_id uuid;
begin
  select * into o
  from public.temp_shift_offers
  where id=p_offer_id and company_id=p_company_id
  for update;

  if o.id is null then
    return jsonb_build_object('ok',false,'error','Offer not found.');
  end if;
  if not exists(
    select 1 from public.company_members m
    where m.id=o.temp_member_id and m.company_id=p_company_id and m.user_id=p_user_id
  ) then
    return jsonb_build_object('ok',false,'error','This offer is not yours.');
  end if;
  if o.status<>'offered' then
    return jsonb_build_object('ok',false,'error','This offer was already handled.');
  end if;
  if o.respond_by is not null and o.respond_by<now() then
    update public.temp_shift_offers
    set status='expired',responded_at=now()
    where id=o.id;
    return jsonb_build_object('ok',false,'error','Offer response deadline passed.');
  end if;
  if o.request_id is null or not exists(
    select 1 from public.temp_job_requests r
    where r.id=o.request_id and r.company_id=p_company_id
  ) then
    return jsonb_build_object('ok',false,'error','This offer is not linked to a staffing order.');
  end if;

  -- Re-check inside the same locked transaction. A route-level readiness
  -- result cannot authorize acceptance after training is removed or replaced.
  if not exists(
    select 1
    from public.temp_staffing_training_completions t
    where t.company_id=p_company_id
      and t.member_id=o.temp_member_id
      and t.role='worker'
      and t.course_version='2026-12-13-v1'
      and t.approved_at is not null
  ) then
    return jsonb_build_object(
      'ok',false,
      'error','Current staffing orientation and manager sign-off are required.'
    );
  end if;

  insert into public.temp_assignments(
    job_request_id,member_id,status,pay_rate_cents
  ) values(
    o.request_id,o.temp_member_id,'accepted',round(o.pay_rate*100)::integer
  )
  on conflict(job_request_id,member_id) do update
    set status='accepted',
        pay_rate_cents=excluded.pay_rate_cents,
        updated_at=now()
  returning id into assignment_id;

  update public.temp_shift_offers
  set status='accepted',responded_at=now()
  where id=o.id;

  return jsonb_build_object('ok',true,'assignment_id',assignment_id);
end $$;

revoke all on function public.accept_temp_shift_offer(uuid,uuid,uuid)
  from public,anon,authenticated;
grant execute on function public.accept_temp_shift_offer(uuid,uuid,uuid)
  to service_role;
