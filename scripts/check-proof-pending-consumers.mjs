import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

// Concern 1 (owner directive, Dec 11, 2026): a proof-pending entry
// (time_entries.upload_pending = true) is an OPEN obligation. It must
// never silently count as a completed shift in any downstream consumer:
// (a) shift-completion status, (b) payroll views/exports/totals,
// (c) manager dashboards/lists, (d) the employee's own history.
// The hours are real paid time and DO count — but the pending state
// must be flagged everywhere the entry is presented as finished work.
// upload_pending clears ONLY in app/api/time/clock-out/complete/route.js
// after server-side stored-proof verification (or an audited override
// recorded through that same route). Nothing may age it out or
// auto-clear it.
//
// Before this drill: the payroll Hour report / My hours page never
// selected upload_pending at all — pending entries were summed into
// hours, shift counts and estimated pay, and exported in both CSVs,
// indistinguishable from verified-complete shifts. The manager/employee
// Time entries list likewise showed only overrides, never pending.

const payroll = readFileSync("app/app/[companyId]/payroll/page.js", "utf8");
const timePage = readFileSync("app/app/[companyId]/time/page.js", "utf8");

// (b) Payroll: the flag is read (on the tolerant ladder, beside
// proof_override_used), tallied per member, and carried per shift.
assert.ok(
  payroll.includes("upload_pending"),
  "payroll page must read upload_pending"
);
assert.ok(
  payroll.includes("pending: !!e.upload_pending") &&
    payroll.includes("t.pendingCount += 1") &&
    payroll.includes("t.pendingHours += hrs"),
  "payroll must tally proof-pending shifts and hours separately per member"
);
// Hours still count (the stamp is real paid time) — pending entries are
// NOT dropped from totals; they are flagged alongside them.
assert.ok(
  payroll.includes("still waiting on required proof") &&
    payroll.includes("NOT complete until the proof is verified"),
  "payroll rows must visibly flag proof-pending shifts as not complete"
);
assert.ok(
  payroll.includes("proof pending — not complete"),
  "per-shift detail must tag proof-pending shifts"
);
assert.ok(
  payroll.includes("shifts still waiting on required proof (counted, but those shifts are not complete)"),
  "team total must carry the pending flag, not just the per-row warning"
);
// Both CSV exports carry the pending state — an export must never
// present a pending shift as an ordinary completed shift.
assert.ok(
  payroll.includes("proof_pending_shifts") && payroll.includes("r.pendingCount"),
  "summary CSV must include a proof_pending_shifts column with real counts"
);
assert.ok(
  payroll.includes("proof_pending") && payroll.includes('d.pending ? "yes" : "no"'),
  "shift-detail CSV must flag each proof-pending shift"
);

// (c)+(d) Time entries list (manager team view AND the employee's own
// history — same list): a closed proof-pending entry shows an explicit
// not-complete banner, distinct from the override banner.
assert.ok(
  timePage.includes("e.clock_out && e.upload_pending") &&
    timePage.includes("Proof pending — this shift is not complete"),
  "time entries list must banner closed proof-pending entries as not complete"
);
assert.ok(
  timePage.includes("it never clears on its own"),
  "the banner must state the obligation does not age out or auto-clear"
);

// (a) Completion logic invariant: across the whole app/lib tree, the
// ONLY place upload_pending is set false is the server-verified
// complete route. Any new silent clear path fails this drill.
function* walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) yield* walk(p);
    else if (/\.(js|jsx|mjs)$/.test(name)) yield p;
  }
}
const clearers = [];
for (const root of ["app", "lib", "components"]) {
  for (const file of walk(root)) {
    const src = readFileSync(file, "utf8");
    if (/upload_pending\s*:\s*false/.test(src)) clearers.push(file);
  }
}
assert.deepEqual(
  clearers,
  ["app/api/time/clock-out/complete/route.js"],
  "upload_pending may be cleared only by the server-verified complete route"
);

console.log("ok - proof-pending entries are flagged in payroll totals, both CSV exports, per-shift detail, and the time entries list; hours still count; the complete route remains the only place upload_pending clears");
