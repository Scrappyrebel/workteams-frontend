// Guard for the temp client service agreement build (A1, 2026-12-01).
// Pins the load-bearing facts:
//  - the clause text stays behind the attorney gate (DRAFT banner on
//    every render until ATTORNEY_REVIEWED flips on written clearance);
//  - signing is recorded honestly (recorded_by_manager, never dressed
//    up as a client self-sign);
//  - the migration freezes signed agreements (guard trigger, void-only
//    exit, signed deletes rejected) and carries its grants in-block;
//  - the Clients tab mounts the panel; the API route is manager-gated.
import { readFileSync } from "node:fs";

let failures = 0;
function check(cond, msg) {
  if (!cond) {
    console.error("FAIL: " + msg);
    failures += 1;
  }
}

const lib = readFileSync("lib/temp-agreement.js", "utf8");
check(lib.includes("export const ATTORNEY_REVIEWED = false"), "agreements: attorney gate still closed");
check(lib.includes("DRAFT — PENDING ATTORNEY REVIEW"), "agreements: draft banner renders while the gate is closed");
check(lib.includes("buildAgreementText"), "agreements: text builder present");
for (const clause of ["Employer of record", "Division of duties", "rate confirmation",
  "Temp-to-hire conversion", "No direct engagement", "Non-discrimination",
  "Electronic signatures", "same day"]) {
  check(lib.includes(clause), "agreements: clause present — " + clause);
}

const mig = readFileSync("supabase/105_temp_client_agreements.sql", "utf8");
check(mig.includes("create table if not exists public.temp_client_agreements"), "agreements: table created");
check(mig.includes("grant select, insert, update, delete on public.temp_client_agreements to authenticated"),
  "agreements: authenticated grant in the same block");
check(mig.includes("grant all on public.temp_client_agreements to service_role"),
  "agreements: service_role grant in the same block");
check(mig.includes("workteams_guard_temp_agreement"), "agreements: freeze guard present");
check(mig.includes("A signed agreement is frozen"), "agreements: signed rows frozen");
check(mig.includes("is_company_manager(temp_client_agreements.company_id)"), "agreements: manager RLS");

const route = readFileSync("app/api/temp/agreements/route.js", "utf8");
check(route.includes("is_company_manager"), "agreements: route is manager-gated");
check(route.includes('signed_via: "recorded_by_manager"'), "agreements: signing recorded honestly");
check(route.includes('row.status !== "draft"'), "agreements: deletes limited to drafts at the route too");

const intake = readFileSync("app/app/[companyId]/temp/Intake.js", "utf8");
check(intake.includes("AgreementsPanel"), "agreements: panel mounted in the Clients tab");
const panel = readFileSync("app/app/[companyId]/temp/Agreements.js", "utf8");
check(panel.includes("draft pending attorney review"), "agreements: panel shows the attorney-review notice");
check(panel.includes("frozen — it can be voided, never edited"), "agreements: panel states the freeze plainly");

if (failures > 0) {
  console.error("check-temp-agreements: " + failures + " failure(s)");
  process.exit(1);
}
console.log("check-temp-agreements: OK");
