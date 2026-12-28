import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Dashboard operational counts (Depth D-WT-11) invariants:
// * The company home used to show Quick Access cards, today's
//   no-clock-in alerts, and manager proof settings — but no
//   operational counts at all. A manager could not see the day's
//   numbers at a glance.
// * Every count added is display-only and comes straight from
//   stored records, with the app's existing definitions:
//   - Shifts today = shifts rows for today in the company timezone.
//   - Clocked in now = distinct people with an open time entry
//     (clock_out is null — the clock-in gate's own definition).
//   - Hours completed today = clocked-out entries that started
//     today, summed as stored clock-out minus stored clock-in,
//     exactly as the Hour report sums them. An entry still on the
//     clock has no end, so it is NEVER estimated into hours.
//   - Pending requests = schedule_requests with status 'pending'.
//   - Open work orders = work orders in 'open' or 'in_progress'.
// * Managers see company-wide figures; everyone else sees their
//   own (the Today's Alerts scoping). Failed requests/work-order
//   reads show "—", never a made-up zero.
// * No pay rate is read and no pay is computed on this page.
// * Everything that was already on the page stays: Quick Access,
//   Today's Alerts, the proof settings and the feature toggles.

const page = readFileSync("app/app/[companyId]/page.js", "utf8");

assert.ok(
  page.includes("TODAY AT A GLANCE") && page.includes("YOUR DAY AT A GLANCE"),
  "the counts section must render for managers and for employees"
);
assert.ok(
  page.includes('.eq("shift_date", today)') && page.includes("counts.shiftsToday"),
  "shifts today must count today's stored shifts"
);
assert.ok(
  page.includes('.is("clock_out", null)') && page.includes("counts.clockedInNow"),
  "clocked in now must count people with an open time entry"
);
assert.ok(
  page.includes("(new Date(e.clock_out) - new Date(e.clock_in)) / 3600000") &&
    page.includes("if (e.clock_out)"),
  "completed hours must sum only clocked-out entries, as the Hour report does"
);
assert.ok(
  page.includes("Shifts still on the clock are not counted in hours until they clock out"),
  "the page must say plainly that open shifts are not counted in hours"
);
assert.ok(
  page.includes('.eq("status", "pending")') && page.includes("counts.pendingRequests"),
  "pending requests must count schedule_requests waiting for a decision"
);
assert.ok(
  page.includes('.in("status", ["open", "in_progress"])') && page.includes("counts.openWorkOrders"),
  "open work orders must count work orders not yet completed or cancelled"
);
assert.ok(
  page.includes('pendingRequests === null ? "—"') && page.includes('openWorkOrders === null ? "—"'),
  "a failed read must show a dash, never a made-up zero"
);
assert.ok(
  !/pay_rate|estPay|hourly_rate|payRate/i.test(page),
  "no pay or rate calculation may appear on the Dashboard"
);
assert.ok(
  !/\.insert\(|\.update\(|\.delete\(|\.upsert\(/.test(page),
  "the Dashboard counts section is read-only: it must never write"
);
// Everything already on the page stays, in place.
for (const kept of [
  "Quick Access · Shift Essentials",
  "TODAY'S ALERTS",
  "CompanyShiftProofSettings",
  "CompanyFeatureToggles",
  "EmergencyButton",
]) {
  assert.ok(page.includes(kept), `existing dashboard element must stay: ${kept}`);
}

console.log("Dashboard operational counts guards passed.");

// Execute the actual ordinary work-order count block, with a fake read-only
// query builder. All previous dashboard and timekeeping source pins remain.
const workOrderStart = page.indexOf("      let openWorkOrders = null;");
const workOrderEnd = page.indexOf("\n      setCounts({", workOrderStart);
assert.ok(workOrderStart >= 0 && workOrderEnd > workOrderStart);
const countWorkOrders = new Function("sb", "company", "member", "mgr", `return (async () => {${page.slice(workOrderStart, workOrderEnd)}; return openWorkOrders;})()`);
const cases = [
  [{ count: 2501, data: null, error: null }, 2501],
  [{ count: 0, data: null, error: null }, 0],
  [{ count: null, data: [{id:"partial"}], error: null }, null],
  [{ count: 1000, data: null, error: { message:"read failed" } }, null],
  [{ count: -1, data: null, error: null }, null],
  [{ count: 2.5, data: null, error: null }, null],
  [{ count: "9", data: null, error: null }, null],
  [{ data: [], error: null }, null],
];
const failures = [];
for (const [response, expected] of cases) {
  for (const manager of [true, false]) {
    const calls = [];
    const q = { select(...args) { calls.push(["select",...args]); return this; }, eq(...args) { calls.push(["eq",...args]); return this; }, in(...args) { calls.push(["in",...args]); return this; }, then(resolve) { resolve(response); } };
    const sb = { from(table) { calls.push(["from",table]); return q; } };
    const actual = await countWorkOrders(sb, {id:"fixture-company"}, {id:"fixture-member"}, manager);
    try {
      assert.equal(actual, expected);
      assert.deepEqual(calls, [["from","work_orders"],["select","id",{count:"exact",head:true}],["eq","company_id","fixture-company"],["in","status",["open","in_progress"]],...(manager?[]:[["eq","assigned_to","fixture-member"]])]);
    } catch(error) { failures.push(JSON.stringify({response,manager,actual,expected,reason:error.message})); }
  }
}
assert.deepEqual(failures, [], "ordinary work-order totals must be verified and preserve existing scope");
assert.ok(page.includes('isManager ? "Manage team shifts and recurring schedules →" : "Monday–Sunday calendar →"'), "both manager and owner get the same scheduler guidance; employee wording remains unchanged");
console.log("16 exact work-order count and scope cases passed; scheduler guidance pinned.");
