// Guard for the temp safety records build (C1, 2026-12-01).
// Pins: comp class code on the job ORDER; the training split recorded
// per assignment with the OSHA joint-employer defaults (general =
// agency, site-specific = host); the incident log carries OSHA
// recordable + client-told facts; manager RLS + grants in-block;
// manager-gated API; request-card mount.
import { readFileSync } from "node:fs";

let failures = 0;
function check(cond, msg) {
  if (!cond) {
    console.error("FAIL: " + msg);
    failures += 1;
  }
}

const mig = readFileSync("supabase/110_temp_safety_records.sql", "utf8");
check(mig.includes("add column if not exists workers_comp_class_code"), "safety: class code rides the job order");
check(mig.includes("create table if not exists public.temp_training_splits"), "safety: training split table");
check(mig.includes("unique (assignment_id, topic)"), "safety: one row per topic per assignment");
check(mig.includes("create table if not exists public.temp_incidents"), "safety: incident log table");
check(mig.includes("osha_recordable"), "safety: recordable flag on the log");
check(mig.includes("reported_to_client_at"), "safety: client-told date on the log");
check(mig.includes("'near_miss'") && mig.includes("'complaint'"), "safety: near misses and complaints are loggable");
for (const t of ["temp_training_splits", "temp_incidents"]) {
  check(mig.includes(`grant select, insert, update, delete on public.${t} to authenticated`),
    "safety: authenticated grant in-block — " + t);
  check(mig.includes(`is_company_manager(${t}.company_id)`), "safety: manager RLS — " + t);
}

const lib = readFileSync("lib/temp-safety.js", "utf8");
check(lib.includes("DEFAULT_TRAINING_SPLIT"), "safety: default split present");
check(lib.includes('"General safety orientation", responsible: "agency"'), "safety: general training is the agency's");
check(lib.includes('"Site-specific hazards and safe work procedures", responsible: "client"'), "safety: site-specific training is the host's");
check(lib.includes('"Injury and hazard reporting'), "safety: reporting duty is shared");

const route = readFileSync("app/api/temp/safety/route.js", "utf8");
check(route.includes("is_company_manager"), "safety: route is manager-gated");
check(route.includes("seed_split"), "safety: split seeds from the defaults");

const page = readFileSync("app/app/[companyId]/temp/page.js", "utf8");
check(page.includes("SafetyRecords"), "safety: panel mounted on the job request card");
const panel = readFileSync("app/app/[companyId]/temp/SafetyRecords.js", "utf8");
check(panel.includes("jointly responsible"), "safety: panel states the joint duty plainly");

if (failures > 0) {
  console.error("check-temp-safety: " + failures + " failure(s)");
  process.exit(1);
}
console.log("check-temp-safety: OK");
