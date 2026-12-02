-- Prepared incident repair; applying this does not change existing punches.
create table public.time_punch_reviews (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  entry_id uuid not null references public.time_entries(id),
  actor_member_id uuid not null references public.company_members(id),
  actor_user_id uuid not null,
  reviewed_at timestamptz not null default clock_timestamp(),
  reason text not null check (length(trim(reason)) between 3 and 1000),
  original_device_timestamp text not null,
  punch_id text not null,
  previous_clock_out timestamptz,
  approved_clock_out timestamptz not null,
  previous_revision integer not null
);
alter table public.time_punch_reviews enable row level security;
revoke all on public.time_punch_reviews from public,anon,authenticated;
grant select on public.time_punch_reviews to authenticated;
create policy manager_read on public.time_punch_reviews for select to authenticated
using (exists(select 1 from public.company_members m where m.company_id=time_punch_reviews.company_id
  and m.user_id=auth.uid() and m.role in ('owner','admin','manager')));

-- The logged-in manager, locked entry, audit insert and correction share one
-- transaction. Failed audit writes roll back the correction. No proof writes.
create or replace function public.review_clock_out_timestamp(
  p_company_id uuid,p_entry_id uuid,p_expected_revision integer,
  p_original_device_timestamp text,p_punch_id text,p_approved_clock_out timestamptz,p_reason text
) returns public.time_entries
language plpgsql security definer set search_path=public,pg_temp as $$
declare actor public.company_members; target public.time_entries;
begin
  select * into actor from public.company_members where company_id=p_company_id
    and user_id=auth.uid() and role in ('owner','admin','manager');
  if actor.id is null then raise exception 'Verified company manager required' using errcode='42501'; end if;
  if p_reason is null or length(trim(p_reason)) not between 3 and 1000
    or nullif(trim(p_original_device_timestamp),'') is null
    or nullif(trim(p_punch_id),'') is null or length(p_punch_id)>200 then
    raise exception 'Original device timestamp, punch identity and review reason required';
  end if;
  select * into target from public.time_entries where id=p_entry_id and company_id=p_company_id for update;
  if target.id is null then raise exception 'Entry not found'; end if;
  -- A duplicate request can only acknowledge the same previously audited action.
  if target.clock_out is not null then
    if exists(select 1 from public.time_punch_reviews r where r.entry_id=target.id
      and r.punch_id=p_punch_id and r.approved_clock_out=p_approved_clock_out
      and target.clock_out=r.approved_clock_out) then return target; end if;
    raise exception 'Entry already closed; refresh before reviewing';
  end if;
  if p_expected_revision is null or p_expected_revision<>target.punch_revision then
    raise exception 'Entry changed; refresh before reviewing';
  end if;
  if p_approved_clock_out is null or p_approved_clock_out<target.clock_in or p_approved_clock_out>clock_timestamp() then
    raise exception 'Approved finishing time must follow clock-in and cannot be in the future';
  end if;
  insert into public.time_punch_reviews(company_id,entry_id,actor_member_id,actor_user_id,reason,
    original_device_timestamp,punch_id,previous_clock_out,approved_clock_out,previous_revision)
  values(p_company_id,target.id,actor.id,auth.uid(),trim(p_reason),p_original_device_timestamp,
    p_punch_id,target.clock_out,p_approved_clock_out,target.punch_revision);
  update public.time_entries set clock_out=p_approved_clock_out where id=target.id returning * into target;
  return target;
end $$;
revoke all on function public.review_clock_out_timestamp(uuid,uuid,integer,text,text,timestamptz,text) from public,anon;
grant execute on function public.review_clock_out_timestamp(uuid,uuid,integer,text,text,timestamptz,text) to authenticated;
