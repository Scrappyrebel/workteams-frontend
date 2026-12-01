// Guard for the temp worker onboarding pack (B1, 2026-12-01).
// Pins: hire-date-driven legal clocks (I-9 Section 2 in 3 business
// days; Missouri's two 20-day filings ONLY for Missouri companies —
// never borrowed for another state); drug test RESULT on the worker
// file; worker documents in a manager-only private bucket (never the
// member-readable company library); manager-gated API; Temp Pool mount.
import { readFileSync } from "node:fs";

let failures = 0;
function check(cond, msg) {
  if (!cond) {
    console.error("FAIL: " + msg);
    failures += 1;
  }
}

const mig = readFileSync("supabase/108_temp_worker_onboarding.sql", "utf8");
for (const col of ["hire_date", "w4_federal_received_at", "w4_mo_received_at",
  "mo_w4_sent_to_dor_at", "new_hire_reported_at", "i9_section1_date",
  "i9_section2_date", "drug_test_status", "drug_test_date"]) {
  check(mig.includes(col), "onboarding: column present — " + col);
}
check(mig.includes("create table if not exists public.temp_worker_documents"), "onboarding: documents table");
check(mig.includes("'temp-worker-documents', 'temp-worker-documents', false"), "onboarding: bucket is PRIVATE");
check(mig.includes("grant select, insert, update, delete on public.temp_worker_documents to authenticated"),
  "onboarding: authenticated grant in the same block");
check(mig.includes("is_company_manager(temp_worker_documents.company_id)"), "onboarding: manager-only RLS");
check(mig.includes("is_company_manager(((storage.foldername(name))[1])::uuid)"),
  "onboarding: storage is manager-only too");

const lib = readFileSync("lib/temp-onboarding.js", "utf8");
check(lib.includes("addBusinessDays(app.hire_date, 3)"), "onboarding: I-9 clock is 3 business days");
check(lib.includes('companyState === "MO"'), "onboarding: Missouri clocks only for Missouri");
check(lib.includes("addCalendarDays(app.hire_date, 20)"), "onboarding: Missouri filings at 20 days");
check(lib.includes("not configured"), "onboarding: other states told plainly, never borrowed");

const route = readFileSync("app/api/temp/onboarding/route.js", "utf8");
check(route.includes("is_company_manager"), "onboarding: route is manager-gated");
check(route.includes("createSignedUrl"), "onboarding: document views are signed, short-lived");
check(route.includes("startsWith(`${companyId}/${applicationId}/`)"), "onboarding: file path must belong to the worker");

const page = readFileSync("app/app/[companyId]/temp/page.js", "utf8");
check(page.includes("WorkerOnboarding"), "onboarding: panel mounted on the Temp Pool card");
const panel = readFileSync("app/app/[companyId]/temp/WorkerOnboarding.js", "utf8");
check(panel.includes("only this company's managers can see them"), "onboarding: privacy stated on the panel");

if (failures > 0) {
  console.error("check-temp-onboarding: " + failures + " failure(s)");
  process.exit(1);
}
console.log("check-temp-onboarding: OK");
