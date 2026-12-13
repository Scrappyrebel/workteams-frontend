import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { tempAgreementReadiness, tempClientReadiness } from "../lib/temp-client-readiness.mjs";

const client = { business_name: "Acme", contact_first: "Alex", email: "alex@example.com", site_address: "1 Main", site_city: "Town", on_site_contact_name: "Sam", on_site_contact_phone: "555-0100", task_checklist: ["Pack orders"], access_info: "North door", hazards: "None reported", payment_terms: "net 15" };
assert.equal(tempClientReadiness(client).ready, true);
assert.ok(tempClientReadiness({ business_name: "Acme" }).blockers.length >= 8);
const agreement = { client_legal_name: "Acme LLC", client_contact_name: "Alex", client_contact_email: "alex@example.com", client_billing_address: "1 Main, Town", payment_terms: "net 15", markup_percent: 45, ot_bill_multiplier: 1.5, min_hours_per_shift: 4, duties: { payroll: "agency", i9_everify: "agency", background_checks: "agency", drug_screens: "agency", generic_training: "agency", site_training: "client", ppe: "shared", timekeeping: "shared", injury_reporting: "shared" } };
assert.equal(tempAgreementReadiness(agreement).ready, true);
assert.equal(tempAgreementReadiness({ ...agreement, markup_percent: null }).ready, false);
const intake = readFileSync("app/app/[companyId]/temp/Intake.js", "utf8");
const panel = readFileSync("app/app/[companyId]/temp/Agreements.js", "utf8");
const route = readFileSync("app/api/temp/agreements/route.js", "utf8");
assert.ok(intake.includes("Client readiness:"));
assert.ok(panel.includes("Agreement readiness:"));
assert.ok(route.includes("Client intake is on hold"));
assert.ok(route.includes("Agreement is on hold"));
console.log("temp client and agreement readiness checks passed");
