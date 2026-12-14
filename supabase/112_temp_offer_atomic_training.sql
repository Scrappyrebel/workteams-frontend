-- Protected staffing repair. Applying this migration does not enable the agency.
alter table public.temp_assignments add column if not exists pay_rate_cents integer;
create or replace function public.accept_temp_shift_offer(p_offer_id uuid,p_company_id uuid,p_user_id uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare o public.temp_shift_offers%rowtype; assignment_id uuid;
begin
 select * into o from public.temp_shift_offers where id=p_offer_id and company_id=p_company_id for update;
 if o.id is null then return jsonb_build_object('ok',false,'error','Offer not found.'); end if;
 if not exists(select 1 from public.company_members m where m.id=o.temp_member_id and m.company_id=p_company_id and m.user_id=p_user_id) then return jsonb_build_object('ok',false,'error','This offer is not yours.'); end if;
 if o.status<>'offered' then return jsonb_build_object('ok',false,'error','This offer was already handled.'); end if;
 if o.respond_by is not null and o.respond_by<now() then update public.temp_shift_offers set status='expired',responded_at=now() where id=o.id; return jsonb_build_object('ok',false,'error','Offer response deadline passed.'); end if;
 if o.request_id is null or not exists(select 1 from public.temp_job_requests r where r.id=o.request_id and r.company_id=p_company_id) then return jsonb_build_object('ok',false,'error','This offer is not linked to a staffing order.'); end if;
 insert into public.temp_assignments(job_request_id,member_id,status,pay_rate_cents) values(o.request_id,o.temp_member_id,'accepted',round(o.pay_rate*100)::integer)
 on conflict(job_request_id,member_id) do update set status='accepted',pay_rate_cents=excluded.pay_rate_cents,updated_at=now() returning id into assignment_id;
 update public.temp_shift_offers set status='accepted',responded_at=now() where id=o.id;
 return jsonb_build_object('ok',true,'assignment_id',assignment_id);
end $$;
revoke all on function public.accept_temp_shift_offer(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.accept_temp_shift_offer(uuid,uuid,uuid) to service_role;
create table if not exists public.temp_staffing_training_completions(
 id uuid primary key default gen_random_uuid(), company_id uuid not null references public.companies(id) on delete cascade,
 member_id uuid not null references public.company_members(id) on delete cascade, role text not null check(role in('manager','worker')),
 course_version text not null, score integer not null, total integer not null, passed_at timestamptz not null default now(),
 approved_by uuid references public.company_members(id) on delete set null, approved_at timestamptz,
 unique(company_id,member_id,role,course_version));
alter table public.temp_staffing_training_completions enable row level security;
grant select,insert,update on public.temp_staffing_training_completions to authenticated;
grant all on public.temp_staffing_training_completions to service_role;
create policy "staffing training own read" on public.temp_staffing_training_completions for select using(exists(select 1 from public.company_members m where m.id=member_id and m.user_id=auth.uid() and m.company_id=company_id));
create policy "staffing training manager read" on public.temp_staffing_training_completions for select using(public.is_company_manager(company_id));
create policy "staffing training manager approve" on public.temp_staffing_training_completions for update using(public.is_company_manager(company_id)) with check(public.is_company_manager(company_id));
