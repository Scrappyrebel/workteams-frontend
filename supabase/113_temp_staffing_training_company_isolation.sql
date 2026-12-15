-- Scope: staffing worker read policy only. Does not enable staffing.
alter policy "staffing training own read"
on public.temp_staffing_training_completions
using (
  exists (
    select 1 from public.company_members as member
    where member.id = temp_staffing_training_completions.member_id
      and member.user_id = (select auth.uid())
      and member.company_id = temp_staffing_training_completions.company_id
  )
);
