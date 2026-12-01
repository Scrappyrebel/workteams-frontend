// Guard for the temp FCRA build (B2, 2026-12-01).
// Pins: the disclosure is a STANDALONE document (its own builder, its
// own block on the apply page, snapshotted verbatim onto the
// application at consent); the adverse-action process is two-step with
// the order enforced in the database (no final record without a
// pre-adverse record); the waiting-period warning exists; the log is
// manager-gated; the worker card mounts the panel.
import { readFileSync } from "node:fs";

let failures = 0;
function check(cond, msg) {
  if (!cond) {
    console.error("FAIL: " + msg);
    failures += 1;
  }
}

const lib = readFileSync("lib/temp-fcra.js", "utf8");
check(lib.includes("buildFcraDisclosureText"), "fcra: disclosure builder present");
check(lib.includes("DISCLOSURE REGARDING BACKGROUND INVESTIGATION"), "fcra: standalone document title");
check(lib.includes("consists") || lib.includes("standalone"), "fcra: standalone standard stated");
check(lib.includes("1681b(b)(2)"), "fcra: disclosure cites its statute");
check(lib.includes("FCRA_SUMMARY_RIGHTS_NOTE"), "fcra: summary-of-rights note present");

const mig = readFileSync("supabase/109_temp_fcra_adverse_actions.sql", "utf8");
check(mig.includes("bg_check_disclosure_text"), "fcra: disclosure snapshot column");
check(mig.includes("create table if not exists public.temp_adverse_actions"), "fcra: adverse-action log table");
check(mig.includes("'pre_adverse', 'final'"), "fcra: two stages only");
check(mig.includes("workteams_guard_temp_adverse_action"), "fcra: order guard present");
check(mig.includes("must be recorded before a final adverse action"), "fcra: guard refuses final-before-pre");
check(mig.includes("grant select, insert, update, delete on public.temp_adverse_actions to authenticated"),
  "fcra: authenticated grant in the same block");
check(mig.includes("is_company_manager(temp_adverse_actions.company_id)"), "fcra: manager RLS");

const applyRoute = readFileSync("app/api/temp/apply/route.js", "utf8");
check(applyRoute.includes("bg_check_disclosure_text: buildFcraDisclosureText"), "fcra: apply route snapshots the disclosure");
check(applyRoute.includes("Best-effort") || applyRoute.includes("best-effort"), "fcra: snapshot never breaks an application");

const applyPage = readFileSync("app/temp/apply/page.js", "utf8");
check(applyPage.includes("buildFcraDisclosureText(agencyName)"), "fcra: apply page renders the standalone document");
check(!applyPage.includes("We run background checks on all temp applicants"),
  "fcra: the old buried paragraph is gone");

const route = readFileSync("app/api/temp/adverse-actions/route.js", "utf8");
check(route.includes("is_company_manager"), "fcra: log route is manager-gated");
check(route.includes("record the pre-adverse-action notice first"), "fcra: route refuses out-of-order final");
check(route.includes("businessDaysBetween"), "fcra: waiting period is measured in business days");

const page = readFileSync("app/app/[companyId]/temp/page.js", "utf8");
check(page.includes("AdverseActions"), "fcra: panel mounted on the Temp Pool card");

if (failures > 0) {
  console.error("check-temp-fcra: " + failures + " failure(s)");
  process.exit(1);
}
console.log("check-temp-fcra: OK");
