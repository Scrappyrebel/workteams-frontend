// Guard for the temp clocks + reports build (Group D, 2026-12-01).
// Pins: separation facts recorded (migration 111); Missouri's
// final-pay rule stated with its statute and NEVER borrowed for
// another state; retention periods with their citations; reports
// computed from confirmed hours and company-scoped assignments; the
// payroll honesty note in plain words.
import { readFileSync } from "node:fs";

let failures = 0;
function check(cond, msg) {
  if (!cond) {
    console.error("FAIL: " + msg);
    failures += 1;
  }
}

const mig = readFileSync("supabase/111_temp_separation.sql", "utf8");
check(mig.includes("add column if not exists separated_at"), "clocks: separation date recorded");
check(mig.includes("'discharged', 'resigned', 'assignment_ended'"), "clocks: separation kinds recorded");

const clocks = readFileSync("lib/temp-clocks.js", "utf8");
check(clocks.includes("290.110"), "clocks: Missouri final-pay statute cited");
check(clocks.includes("state_not_configured"), "clocks: unverified states refuse, never borrow");
check(clocks.includes("1904.44"), "clocks: OSHA 5-year log retention cited");
check(clocks.includes("274a.2"), "clocks: I-9 retention rule cited");
check(clocks.includes("RETENTION_RULES"), "clocks: retention rules exported");

const reports = readFileSync("app/api/temp/reports/route.js", "utf8");
check(reports.includes("is_company_manager"), "clocks: reports are manager-gated");
check(reports.includes("hours_confirmed"), "clocks: margin runs on confirmed hours only");
check(reports.includes('.in("job_request_id"'), "clocks: assignments scoped through the company's own orders");

const panel = readFileSync("app/app/[companyId]/temp/TempReports.js", "utf8");
check(panel.includes("does not calculate tax withholding"), "clocks: payroll honesty note in plain words");
check(panel.includes("Fill rate") && panel.includes("No-show rate"), "clocks: both rates shown");

const onboarding = readFileSync("app/api/temp/onboarding/route.js", "utf8");
check(onboarding.includes('"separated_at", "separation_type"'), "clocks: onboarding maintains the separation facts");
check(onboarding.includes("finalPayClock"), "clocks: worker panel shows the final-pay clock");

if (failures > 0) {
  console.error("check-temp-clocks: " + failures + " failure(s)");
  process.exit(1);
}
console.log("check-temp-clocks: OK");
