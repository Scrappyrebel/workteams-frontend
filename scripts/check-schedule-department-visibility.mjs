import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read = (p) => readFileSync(p, "utf8");

// W27 — department visibility on shifts (Wendy's F9 rule):
// the database policy (migration 103) and the Schedule page's
// client filter must state the SAME rule, with the SAME
// key-to-label department map, so the two cannot drift apart
// silently. These pins check both sides against each other:
// * the migration replaces only the SELECT policy, carries
//   every branch of the rule (manager roles, no-department,
//   the general pool, own assigned shifts, null/empty = all),
//   and touches no write policy;
// * its key-to-label map equals the app's WORK_DEPARTMENTS;
// * the page's shiftVisibleTo carries the same branches and
//   both week and month loads run their rows through it.

const page = read("app/app/[companyId]/schedule/page.js");
const migration = read("supabase/103_shift_department_visibility.sql");

function pairsFrom(text, pattern) {
  const out = [];
  for (const m of text.matchAll(pattern)) out.push(`${m[1]}=${m[2]}`);
  return out.sort();
}

test("w27: the migration's key-to-label map equals the app's WORK_DEPARTMENTS", () => {
  const appPairs = pairsFrom(page, /\{ key: "([a-z]+)", label: "([^"]+)" \}/g);
  const sqlPairs = pairsFrom(migration, /\('([a-z]+)', '([^']+)'\)/g);
  assert.equal(appPairs.length, 6, "the app catalog carries six departments");
  assert.deepEqual(sqlPairs, appPairs, "migration 103's map must match WORK_DEPARTMENTS pair for pair");
});

test("w27: the migration replaces only the SELECT policy, with every branch of the rule", () => {
  assert.match(migration, /drop policy if exists "shifts select if member" on shifts;/);
  assert.match(migration, /create policy "shifts select if member"\s+on shifts for select/);
  assert.ok(!/for (insert|update|delete)/.test(migration), "no write policy is touched");
  for (const needle of [
    "m.role in ('owner', 'admin', 'manager')",
    "shifts.department is null",
    "btrim(shifts.department) = ''",
    "shifts.department = 'Cleaning / Field Work'",
    "shifts.member_id = m.id",
    "m.departments is null",
    "cardinality(m.departments) = 0",
    "d.key = any (m.departments)",
    "m.user_id = auth.uid()",
  ]) {
    assert.ok(migration.includes(needle), `migration carries the branch: ${needle}`);
  }
});

test("w27: the client filter states the same rule and both loads run through it", () => {
  assert.match(page, /function shiftVisibleTo\(shift, memberRow\)/);
  for (const needle of [
    'memberRow.role === "owner" || memberRow.role === "admin" || memberRow.role === "manager"',
    "dept === DEFAULT_WORK_LABEL",
    "shift.member_id === memberRow.id",
    "WORK_DEPARTMENTS.some((d) => keys.includes(d.key) && d.label === dept)",
  ]) {
    assert.ok(page.includes(needle), `the filter carries the branch: ${needle}`);
  }
  const weekAt = page.indexOf("setWeekShifts(rows.filter((s) => shiftVisibleTo(s, member))");
  const monthAt = page.indexOf("setMonthShifts(rows.filter((s) => shiftVisibleTo(s, member))");
  assert.ok(weekAt > 0, "the week load filters through shiftVisibleTo");
  assert.ok(monthAt > 0, "the month load filters through shiftVisibleTo");
});
