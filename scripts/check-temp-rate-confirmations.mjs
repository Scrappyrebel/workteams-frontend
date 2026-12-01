// Guard for the temp rate confirmation build (A2, 2026-12-01).
// Pins: written numbered confirmations per job order; one live issued
// confirmation per order (partial unique index); issued rows frozen by
// the guard trigger; issuing supersedes the previous version in the
// route; the Job Requests card mounts the panel; manager-gated API.
import { readFileSync } from "node:fs";

let failures = 0;
function check(cond, msg) {
  if (!cond) {
    console.error("FAIL: " + msg);
    failures += 1;
  }
}

const lib = readFileSync("lib/temp-rate-confirmation.js", "utf8");
check(lib.includes("buildRateConfirmationText"), "confirmations: text builder present");
for (const s of ["RATE CONFIRMATION", "Bill rate:", "Shift minimum", "governs billing for this order"]) {
  check(lib.includes(s), "confirmations: text carries — " + s);
}

const mig = readFileSync("supabase/106_temp_rate_confirmations.sql", "utf8");
check(mig.includes("create table if not exists public.temp_rate_confirmations"), "confirmations: table created");
check(mig.includes("grant select, insert, update, delete on public.temp_rate_confirmations to authenticated"),
  "confirmations: authenticated grant in the same block");
check(mig.includes("grant all on public.temp_rate_confirmations to service_role"),
  "confirmations: service_role grant in the same block");
check(mig.includes("where status = 'issued'"), "confirmations: one live issued confirmation per order");
check(mig.includes("workteams_guard_temp_rate_confirmation"), "confirmations: freeze guard present");
check(mig.includes("An issued rate confirmation is frozen"), "confirmations: issued rows frozen");
check(mig.includes("is_company_manager(temp_rate_confirmations.company_id)"), "confirmations: manager RLS");

const route = readFileSync("app/api/temp/confirmations/route.js", "utf8");
check(route.includes("is_company_manager"), "confirmations: route is manager-gated");
check(route.includes('"superseded"'), "confirmations: issuing supersedes the previous version");
check(route.includes("bill_rate_confirmed"), "confirmations: draft seeds from the booked rate");

const page = readFileSync("app/app/[companyId]/temp/page.js", "utf8");
check(page.includes("RateConfirmations"), "confirmations: panel mounted on the job request card");
const panel = readFileSync("app/app/[companyId]/temp/RateConfirmations.js", "utf8");
check(panel.includes("a rate change is a new version"), "confirmations: panel states the versioning plainly");

if (failures > 0) {
  console.error("check-temp-rate-confirmations: " + failures + " failure(s)");
  process.exit(1);
}
console.log("check-temp-rate-confirmations: OK");
