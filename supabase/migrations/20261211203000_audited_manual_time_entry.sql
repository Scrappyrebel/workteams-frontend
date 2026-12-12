-- Audited manual time entry (owner decision, 2026-12-11) — NOT APPLIED.
-- Requires Wendy/Sebastian approval before this migration is run
-- against any database. Applying it changes no existing entries.
--
-- Closes the manual-entry gap the pre-offline restoration exposed:
-- Manager Clock can only stamp "now", and the timestamp review can
-- only correct an existing entry's clock-out. An employee who was
-- never clocked in at all (missed shift, no signal, lost tap) left no
-- entry to correct. This migration adds the audited add-entry path,
-- modeled on review_clock_out_timestamp
-- (20261202034500_timestamp_exception_review.sql): one transaction
-- verifies the manager role, validates the times, writes a PERMANENT
-- audit row, and only then inserts the entry — if the audit write
-- fails, the entry rolls back with it.

create table public.time_entry_additions (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  entry_id uuid not null references public.time_entries(id),
  actor_member_id uuid not null references public.company_members(id),
  actor_user_id uuid not null,
  target_member_id uuid not null references public.company_members(id),
  added_at timestamptz not null default clock_timestamp(),
  reason text not null check (length(trim(reason)) between 3 and 1000),
  clock_in timestamptz not null,
  clock_out timestamptz not null
);
alter table public.time_entry_additions enable row level security;
revoke all on public.time_entry_additions from public,anon,authenticated;
grant select on public.time_entry_additions to authenticated;
create policy manager_read on public.time_entry_additions for select to authenticated
using (exists(select 1 from public.company_members m where m.company_id=time_entry_additions.company_id
  and m.user_id=auth.uid() and m.role in ('owner','admin','manager')));

-- The logged-in manager, the new entry and its audit record share one
-- transaction. The entry is flagged upload_pending (proof, if any
-- exists, arrives as the employee's text/photo evidence for manager
-- review — a manual entry never silently claims proof was submitted).
create or replace function public.add_manual_time_entry(
  p_company_id uuid,p_target_member_id uuid,p_location_id uuid,
  p_clock_in timestamptz,p_clock_out timestamptz,p_reason text
) returns public.time_entries
language plpgsql security definer set search_path=public,pg_temp as $$
declare actor public.company_members; target public.company_members; created public.time_entries;
begin
  select * into actor from public.company_members where company_id=p_company_id
    and user_id=auth.uid() and role in ('owner','admin','manager');
  if actor.id is null then raise exception 'Verified company manager required' using errcode='42501'; end if;
  if p_reason is null or length(trim(p_reason)) not between 3 and 1000 then
    raise exception 'A manual-entry reason is required';
  end if;
  select * into target from public.company_members where id=p_target_member_id and company_id=p_company_id;
  if target.id is null then raise exception 'Employee is not a member of this company'; end if;
  if p_location_id is not null and not exists(
    select 1 from public.locations where id=p_location_id and company_id=p_company_id) then
    raise exception 'Location is not in this company';
  end if;
  if p_clock_in is null or p_clock_out is null or p_clock_out<=p_clock_in then
    raise exception 'Clock-out must be after clock-in';
  end if;
  if p_clock_out>clock_timestamp() or p_clock_in>clock_timestamp() then
    raise exception 'Manual entry times cannot be in the future';
  end if;
  -- One person cannot be in two places at once: the new completed
  -- shift must not overlap any existing entry for that employee,
  -- including an open one.
  if exists(select 1 from public.time_entries e where e.company_id=p_company_id
    and e.member_id=p_target_member_id
    and e.clock_in<p_clock_out and (e.clock_out is null or e.clock_out>p_clock_in)) then
    raise exception 'These times overlap an existing entry for this employee; correct that entry instead';
  end if;
  insert into public.time_entries(company_id,member_id,location_id,clock_in,clock_out,upload_pending,notes)
  values(p_company_id,p_target_member_id,p_location_id,p_clock_in,p_clock_out,true,
    'MANUAL ENTRY by '||coalesce(nullif(trim(actor.display_name),''),'manager')||' ('||actor.id||'). Reason: '||trim(p_reason))
  returning * into created;
  insert into public.time_entry_additions(company_id,entry_id,actor_member_id,actor_user_id,target_member_id,reason,clock_in,clock_out)
  values(p_company_id,created.id,actor.id,auth.uid(),p_target_member_id,trim(p_reason),p_clock_in,p_clock_out);
  return created;
end $$;
revoke all on function public.add_manual_time_entry(uuid,uuid,uuid,timestamptz,timestamptz,text) from public,anon;
grant execute on function public.add_manual_time_entry(uuid,uuid,uuid,timestamptz,timestamptz,text) to authenticated;
