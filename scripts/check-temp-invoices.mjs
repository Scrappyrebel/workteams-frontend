// Guard for the temp invoicing bridge (A3, 2026-12-01).
// Pins the honesty rules of the bridge:
//  - temp billing reuses the app's invoice ledger (061) — the only new
//    schema is the two link columns, never a second invoice table;
//  - invoices are built from client-confirmed hours ONLY;
//  - one live invoice per order (a repeat create returns the existing);
//  - the rate comes from the issued rate confirmation first;
//  - AR exposes aging + the 30-day stop-supply list;
//  - both UI mounts are in place.
import { readFileSync } from "node:fs";

let failures = 0;
function check(cond, msg) {
  if (!cond) {
    console.error("FAIL: " + msg);
    failures += 1;
  }
}

const mig = readFileSync("supabase/107_temp_invoice_links.sql", "utf8");
check(mig.includes("temp_client_profile_id"), "temp-invoices: client link column");
check(mig.includes("temp_job_request_id"), "temp-invoices: job request link column");
check(!mig.includes("create table"), "temp-invoices: NO second invoice table — 061 is reused");

const route = readFileSync("app/api/temp/invoices/route.js", "utf8");
check(route.includes("is_company_manager"), "temp-invoices: route is manager-gated");
check(route.includes("hours_confirmed == null"), "temp-invoices: unconfirmed hours are refused");
check(route.includes("Client hasn't confirmed the hours yet") || route.includes("hasn't confirmed the hours"),
  "temp-invoices: refusal says why, plainly");
check(route.includes('eq("status", "issued")') && route.includes("temp_rate_confirmations"),
  "temp-invoices: issued confirmation is the first rate source");
check(route.includes("already: true"), "temp-invoices: repeat create returns the existing invoice");
check(route.includes("stop_supply"), "temp-invoices: stop-supply computed");
check(route.includes("days_overdue") || route.includes("daysOverdue"), "temp-invoices: aging computed from due dates");

const page = readFileSync("app/app/[companyId]/temp/page.js", "utf8");
check(page.includes("InvoiceFromRequest"), "temp-invoices: create-invoice mount on the job request card");
const intake = readFileSync("app/app/[companyId]/temp/Intake.js", "utf8");
check(intake.includes("TempAR"), "temp-invoices: AR panel mounted in the Clients tab");
const btn = readFileSync("app/app/[companyId]/temp/InvoiceFromRequest.js", "utf8");
check(btn.includes("hours_confirmed == null") && btn.includes("return null"),
  "temp-invoices: the button hides until hours are confirmed");
const ar = readFileSync("app/app/[companyId]/temp/TempAR.js", "utf8");
check(ar.includes("Stop-supply (30+ days overdue)"), "temp-invoices: AR panel names stop-supply plainly");

if (failures > 0) {
  console.error("check-temp-invoices: " + failures + " failure(s)");
  process.exit(1);
}
console.log("check-temp-invoices: OK");
