-- 103_shift_department_visibility.sql
-- W27: Wendy's department rule for shifts (the F9 rule, Workforce
-- parity). Until now the shifts SELECT policy let ANY company member
-- read EVERY shift in the company. This replaces ONLY that SELECT
-- policy: a member reads a shift when any of these holds —
--   * their role is owner, admin or manager (unrestricted, as the
--     database's own manager helper already recognises);
--   * the shift has no department recorded (null/empty) — visible to
--     everyone until assigned (Wendy's ruling, 2026-11-29);
--   * the shift's department is the plain default
--     "Cleaning / Field Work" — the general pool, visible to all;
--   * the shift is assigned to them — a member always sees their own
--     assigned shifts, any department (Wendy's ruling, 2026-11-29;
--     this is also what keeps Time-page clock-in eligibility intact,
--     since the Time page reads this same table);
--   * their company_members.departments list is null/empty (= all
--     departments, the standing 045 convention); or
--   * the shift's department label matches one of their department
--     keys under the key-to-label map below — the same map the app
--     carries in WORK_DEPARTMENTS (045 keys, 079 labels). A check
--     script (scripts/check-schedule-department-visibility.mjs) pins
--     this map against the app's list so the two cannot drift.
-- Write policies are untouched. Cross-company reads stay impossible:
-- the membership EXISTS still gates everything.

begin;

drop policy if exists "shifts select if member" on shifts;

create policy "shifts select if member"
  on shifts for select
  using (
    exists (
      select 1 from company_members m
      where m.company_id = shifts.company_id
        and m.user_id = auth.uid()
        and (
          m.role in ('owner', 'admin', 'manager')
          or shifts.department is null
          or btrim(shifts.department) = ''
          or shifts.department = 'Cleaning / Field Work'
          or shifts.member_id = m.id
          or m.departments is null
          or cardinality(m.departments) = 0
          or exists (
            select 1
            from (values
              ('hr', 'HR'),
              ('sales', 'Sales'),
              ('service', 'Customer Service'),
              ('accounting', 'Accounting'),
              ('field', 'Field Ops'),
              ('compliance', 'Compliance')
            ) as d(key, label)
            where d.label = shifts.department
              and d.key = any (m.departments)
          )
        )
    )
  );

commit;
