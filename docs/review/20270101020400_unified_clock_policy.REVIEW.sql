-- REVIEW ONLY — not a deployable migration. Default ROLLBACK deliberately.
-- This is additive, does not backfill/alter historical payroll, schedules,
-- clock stamps, proof, or RLS. Applying requires a separately reviewed and
-- explicitly owner-authorized migration, current schema/readiness checks,
-- zero pending/offline taps, and paired safe client/server rollout.
begin;

alter table public.time_entries
  add column if not exists assigned_clock_policy boolean not null default false,
  add column if not exists scheduled_start_snapshot timestamptz,
  add column if not exists scheduled_end_snapshot timestamptz,
  add column if not exists late_reason_required boolean not null default false,
  add column if not exists late_reason text,
  add column if not exists late_alert_id uuid;

grant select(assigned_clock_policy,scheduled_start_snapshot,scheduled_end_snapshot,
  late_reason_required,late_reason,late_alert_id) on public.time_entries to authenticated;

-- Preserve historical duplicate rows. The new policy also locks the shift
-- row and rejects ANY already-linked time entry (including old rows).
-- Review the existing one-open-per-member index before enabling this code.
create unique index if not exists time_entries_one_new_clock_per_assignment
  on public.time_entries(company_id,member_id,shift_id)
  where assigned_clock_policy is true and shift_id is not null;

create or replace function public.guard_unified_assigned_clock()
returns trigger language plpgsql security invoker set search_path=public,pg_temp as $$
declare
  scheduled record;
  zone text;
begin
  if tg_op = 'INSERT' then
    -- Old writes, audited manager exceptions, manual additions and
    -- historical rows retain their current behavior. New ordinary
    -- employee POSTs opt into this protected server-owned policy.
    if new.assigned_clock_policy is not true then
      new.scheduled_start_snapshot := null;
      new.scheduled_end_snapshot := null;
      new.late_reason_required := false;
      new.late_reason := null;
      new.late_alert_id := null;
      return new;
    end if;
    if new.clock_out is not null then
      raise exception 'New employee clock-in must be an open entry' using errcode='23514';
    end if;
    select s.shift_date,s.start_time,s.end_time,c.timezone
      into scheduled
      from public.shifts s join public.companies c on c.id=s.company_id
      where s.id=new.shift_id and s.company_id=new.company_id
        and s.member_id=new.member_id and s.location_id=new.location_id
      for update of s;
    if not found then
      raise exception 'Assigned shift is missing or does not belong to this company/member/location' using errcode='23514';
    end if;
    zone := coalesce(nullif(scheduled.timezone,''),'America/Chicago');
    if scheduled.shift_date > (new.clock_in at time zone zone)::date then
      raise exception 'Future workday is not authorized' using errcode='23514';
    end if;
    if exists(select 1 from public.time_entries e
      where e.company_id=new.company_id and e.member_id=new.member_id and e.shift_id=new.shift_id) then
      raise exception 'Assigned shift already has a punch' using errcode='23505';
    end if;
    new.scheduled_start_snapshot := (scheduled.shift_date + scheduled.start_time) at time zone zone;
    new.scheduled_end_snapshot := ((scheduled.shift_date +
      case when scheduled.end_time <= scheduled.start_time then 1 else 0 end) + scheduled.end_time) at time zone zone;
    new.late_reason_required := new.clock_in > new.scheduled_start_snapshot;
    new.late_reason := null;
    new.late_alert_id := case when new.late_reason_required then gen_random_uuid() else null end;
    return new;
  end if;

  -- Permanent clock-in snapshot; later schedule edits do not change the
  -- late reason obligation. Do not alter any existing timestamp/audit
  -- trigger or restrict manager/watchdog recovery that is not an employee
  -- clock-out. The normal employee close endpoint verifies the reason
  -- before stamping. Existing direct browser time-entry writes remain
  -- denied by 023 RLS; inspect this in the actual schema before release.
  if new.assigned_clock_policy is distinct from old.assigned_clock_policy
    or new.scheduled_start_snapshot is distinct from old.scheduled_start_snapshot
    or new.scheduled_end_snapshot is distinct from old.scheduled_end_snapshot
    or new.late_reason_required is distinct from old.late_reason_required
    or new.late_alert_id is distinct from old.late_alert_id then
    raise exception 'Clock-in attendance snapshot is immutable' using errcode='23514';
  end if;
  if new.late_reason is distinct from old.late_reason then
    if old.late_reason is not null or not old.late_reason_required
      or old.clock_out is not null or new.clock_out is null
      or new.late_reason is null or length(btrim(new.late_reason)) not between 1 and 500 then
      raise exception 'A late reason is written once during employee clock-out' using errcode='23514';
    end if;
  end if;
  return new;
end $$;
revoke all on function public.guard_unified_assigned_clock() from public,anon,authenticated;

drop trigger if exists guard_unified_assigned_clock on public.time_entries;
create trigger guard_unified_assigned_clock
  before insert or update on public.time_entries
  for each row execute function public.guard_unified_assigned_clock();

-- Durable in-app manager notification in the SAME transaction as the
-- accepted punch. The generated alert ID is not caller-controlled.
create or replace function public.record_assigned_late_arrival_alert()
returns trigger language plpgsql security invoker set search_path=public,pg_temp as $$
declare
  employee_name text;
  site_name text;
begin
  if new.assigned_clock_policy is true and new.late_reason_required then
    select m.display_name into employee_name from public.company_members m
      where m.id=new.member_id and m.company_id=new.company_id;
    select l.name into site_name from public.locations l
      where l.id=new.location_id and l.company_id=new.company_id;
    insert into public.emergency_alerts
      (id,company_id,sender_member_id,audience,category,message,location_name,dedupe_key)
      values(new.late_alert_id,new.company_id,new.member_id,'leaders','schedule_coverage',
        left(coalesce(employee_name,'Employee') || ' arrived late at ' || coalesce(site_name,'the assigned location') ||
          '. Original clock-in was accepted; a late reason is required before employee clock-out. Reference: ' || new.id::text,500),
        left(site_name,120),'late-arrival:' || new.late_alert_id::text);
  end if;
  return new;
end $$;
revoke all on function public.record_assigned_late_arrival_alert() from public,anon,authenticated;
drop trigger if exists record_assigned_late_arrival_alert on public.time_entries;
create trigger record_assigned_late_arrival_alert
  after insert on public.time_entries
  for each row execute function public.record_assigned_late_arrival_alert();

rollback;
