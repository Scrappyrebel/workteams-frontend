import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { tempOfferReadiness, tempOfferResponseState } from "../lib/temp-offer-readiness.mjs";

const ready = { tempMemberId: "m1", clientName: "Acme", siteAddress: "1 Main", shiftDate: "2026-12-20", startTime: "08:00", endTime: "16:00", payRate: 20, respondBy: "2026-12-19T17:00", reportTo: "Alex", accessInfo: "North door" };
assert.equal(tempOfferReadiness(ready).ready, true);
assert.equal(tempOfferReadiness({ ...ready, reportTo: "", payRate: 0 }).ready, false);
assert.ok(tempOfferReadiness({ ...ready, respondBy: "2026-12-20T09:00" }).blockers.includes("response deadline must be before shift start"));
assert.equal(tempOfferResponseState({ status: "offered", respond_by: "2026-12-13T12:00:00Z" }, new Date("2026-12-13T13:00:00Z")).expired, true);
assert.equal(tempOfferResponseState({ status: "accepted" }).open, false);
const page = readFileSync("app/app/[companyId]/temp/Intake.js", "utf8");
const route = readFileSync("app/api/temp/offers/route.js", "utf8");
assert.ok(page.includes("Offer readiness:"));
assert.ok(route.includes('.eq("status", "offered")'));
assert.ok(route.includes('rpc("accept_temp_shift_offer"'));
assert.ok(route.includes("not linked to a staffing order"));
assert.ok(route.indexOf("This offer isn't yours") < route.indexOf("responseState.expired"));
assert.ok(route.includes('status: "expired"'));
console.log("temp offer lifecycle checks passed");
