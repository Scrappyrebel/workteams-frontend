import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { tempOrderReadiness } from "../lib/temp-order-readiness.mjs";

const ready = tempOrderReadiness({ customer_name: "Acme", customer_email: "ops@example.com", site_address: "1 Main", cleaners_needed: 4, hours_requested: 8, job_date: "2026-12-15", shift_start: "08:00", shift_end: "16:00", bill_rate_confirmed: 32, on_site_contact_name: "Alex", job_details: "Warehouse support", engagement_type: "temp" });
assert.equal(ready.ready, true);
assert.equal(ready.pricingBasis, "confirmed hourly rate");
assert.deepEqual(ready.blockers, []);

const held = tempOrderReadiness({ customer_name: "", site_address: "", cleaners_needed: 0, hours_requested: 0, engagement_type: "temp" });
assert.equal(held.ready, false);
assert.deepEqual(held.blockers, ["client name is missing", "work-site address is missing", "required worker count is missing", "requested hours are missing", "work date or recurring days are missing", "shift start and end times are missing", "client pricing is not confirmed"]);

const directHire = tempOrderReadiness({ customer_name: "Acme", site_address: "1 Main", cleaners_needed: 1, quoted_cents: 1200000, engagement_type: "direct_hire" });
assert.equal(directHire.ready, true);
assert.equal(directHire.pricingBasis, "quoted price");

const page = readFileSync("app/app/[companyId]/temp/page.js", "utf8");
assert.ok(page.includes("tempOrderReadiness(request)"));
assert.ok(page.includes("Complete the client request and pricing before dispatch"));
assert.ok(page.includes("Order readiness:"));
assert.ok(page.includes("!assigning[r.id] || !orderReadiness.ready"));
assert.ok(page.includes("!replacing[r.id] || !orderReadiness.ready"));
assert.match(page, /import \{ TEMP_AGENCY_OPEN \} from .*temp-agency-release\.mjs/);
assert.match(readFileSync("lib/temp-agency-release.mjs", "utf8"), /export const TEMP_AGENCY_OPEN = false;/);
console.log("temp order readiness checks passed");
