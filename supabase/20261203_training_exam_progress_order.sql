-- Review candidate. Not applied to production.
-- Preserve the existing trigger, permissions, exam-pass check and step ordering.
BEGIN;
CREATE OR REPLACE FUNCTION public.training_step_progress_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_company uuid;
  v_is_manager boolean;
  v_step_number int;
  v_step_key text;
  v_kind text;
  v_prev_completed boolean;
  v_passed_score numeric;
  v_forward boolean;
begin
  if coalesce(auth.jwt() ->> 'role', '') = 'service_role' then
    if TG_OP = 'DELETE' then return OLD; else return NEW; end if;
  end if;

  if TG_OP = 'INSERT' then
    select e.company_id into v_company
      from public.training_enrollments e
      where e.id = NEW.enrollment_id;
    if v_company is null then
      raise exception 'Training progress must belong to an enrollment.';
    end if;
    select public.is_company_owner_admin(v_company) into v_is_manager;
    if not coalesce(v_is_manager, false)
       and (NEW.status not in ('locked', 'available')
            or NEW.score is not null
            or NEW.completed_at is not null) then
      raise exception 'Training progress rows are created by enrollment.';
    end if;
    return NEW;
  end if;

  if NEW.enrollment_id is distinct from OLD.enrollment_id
     or NEW.step_id is distinct from OLD.step_id then
    raise exception 'Training progress cannot be moved between enrollments or steps.';
  end if;

  select e.company_id into v_company
    from public.training_enrollments e
    where e.id = NEW.enrollment_id;
  if v_company is null then
    raise exception 'Training progress must belong to an enrollment.';
  end if;
  select public.is_company_owner_admin(v_company) into v_is_manager;
  if coalesce(v_is_manager, false) then
    return NEW;
  end if;

  v_forward := (OLD.status = 'locked' and NEW.status = 'available')
            or (OLD.status = 'available' and NEW.status in ('in_progress', 'completed'))
            or (OLD.status = 'in_progress' and NEW.status = 'completed');
  if OLD.status is distinct from NEW.status then
    if not v_forward then
      raise exception 'Training steps must be completed in order.';
    end if;
    select s.step_number, s.step_key into v_step_number, v_step_key
      from public.training_steps s where s.id = NEW.step_id;
    if v_step_number is null then
      raise exception 'Training step not found.';
    end if;
    if v_step_number > 1 then
      select exists (
        select 1
        from public.training_step_progress p
        join public.training_steps s2 on s2.id = p.step_id
        where p.enrollment_id = NEW.enrollment_id
          and s2.step_number = v_step_number - 1
          and p.status = 'completed'
      ) into v_prev_completed;
      if not coalesce(v_prev_completed, false) then
        raise exception 'Complete the previous step first.';
      end if;
    end if;
  end if;

  if NEW.status = 'completed' and OLD.status is distinct from NEW.status then
    if v_step_key is null then
      select s.step_key into v_step_key
        from public.training_steps s where s.id = NEW.step_id;
    end if;
    if v_step_key in ('written_exam', 'scenario_exam') then
      v_kind := case when v_step_key = 'written_exam' then 'written' else 'scenario' end;
      select a.score into v_passed_score
        from public.training_exam_attempts a
        where a.enrollment_id = NEW.enrollment_id
          and a.kind = v_kind
          and a.passed = true
        order by a.completed_at desc nulls last, a.started_at desc
        limit 1;
      if v_passed_score is null then
        raise exception 'Pass the % exam before completing this step.', v_kind;
      end if;
      NEW.score := v_passed_score;
    end if;
    if NEW.completed_at is null then
      NEW.completed_at := now();
    end if;
    if NEW.attempts is not distinct from OLD.attempts then
      NEW.attempts := coalesce(OLD.attempts, 0) + 1;
    end if;
  else
    if NEW.score is distinct from OLD.score
       or NEW.attempts is distinct from OLD.attempts
       or NEW.completed_at is distinct from OLD.completed_at then
      raise exception 'Only step completion updates scoring fields.';
    end if;
  end if;

  return NEW;
end;
$function$
;
COMMIT;

