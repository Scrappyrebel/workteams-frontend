import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { tempDispatchReadiness } from "../lib/temp-dispatch-readiness.mjs";

const ready = tempDispatchReadiness({ application: { status: "approved", member_id: "m1", bg_check_consent: true, bg_check_status: "clear", drug_test_status: "negative", availability: "weekdays", emergency_contact_name: "Pat" }, request: { bg_check_required: true, drug_test_required: true }, laneGate: { assignable: true, missing: [] } });
assert.equal(ready.ready, true);
assert.deepEqual(ready.blockers, []);
const held = tempDispatchReadiness({ application: { status: "approved", member_id: "m1", bg_check_consent: false, bg_check_status: "pending", drug_test_status: "pending", reliable_transportation: false }, request: { bg_check_required: true, drug_test_required: true }, laneGate: { assignable: false, missing: [{ label: "Safety basics" }, { label: "Equipment", expired: true }] } });
assert.equal(held.ready, false);
assert.deepEqual(held.blockers, ["background-check consent is not on file", "client requires a cleared background check", "client requires a completed negative drug test", "Safety basics is not passed", "Equipment is expired"]);
assert.ok(held.warnings.includes("worker reported no reliable transportation"));
const page = readFileSync("app/app/[companyId]/temp/page.js", "utf8");
assert.ok(page.includes("tempDispatchReadiness({ application: app, request, laneGate: gate })"));
assert.ok(page.includes("Review the worker profile before dispatch"));
assert.ok(page.includes("Dispatch readiness:"));
assert.ok(page.includes('readiness.ready ? " — ready" : " — HOLD"'));
assert.match(page, /import \{ TEMP_AGENCY_OPEN \} from .*temp-agency-release\.mjs/);
assert.match(readFileSync("lib/temp-agency-release.mjs", "utf8"), /export const TEMP_AGENCY_OPEN = false;/);
console.log("temp dispatch readiness checks passed");
