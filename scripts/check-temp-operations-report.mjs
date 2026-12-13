import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { tempOperationsSummary } from "../lib/temp-operations-report.mjs";

const summary = tempOperationsSummary([
  { id: "a", status: "assigned", cleaners_needed: 3, engagement_type: "temp" },
  { id: "b", status: "pending", cleaners_needed: 2, engagement_type: "temp_to_hire" },
  { id: "c", status: "completed", cleaners_needed: 1, engagement_type: "direct_hire", quoted_cents: 1200000 },
  { id: "d", status: "cancelled", cleaners_needed: 4, engagement_type: "temp" },
], [
  { job_request_id: "a", status: "accepted" },
  { job_request_id: "a", status: "completed" },
  { job_request_id: "b", status: "offered" },
], [
  { status: "cooling", conversion_fee_cents: 0 },
  { status: "eligible", conversion_fee_cents: 0 },
  { status: "converted", conversion_fee_cents: 250000 },
]);

assert.deepEqual(summary.orders, { total: 4, active: 2, completed: 1, cancelled: 1, unfilledActive: 1 });
assert.deepEqual(summary.staffing, { workersRequested: 5, workersCommitted: 2, workerGap: 3 });
assert.deepEqual(summary.hiring, { cooling: 1, eligible: 1, converted: 1, directHireFeesCents: 1200000, conversionFeesCents: 250000, totalHireFeesCents: 1450000 });
const route = readFileSync("app/api/temp/reports/route.js", "utf8");
const panel = readFileSync("app/app/[companyId]/temp/TempReports.js", "utf8");
assert.ok(route.includes("tempOperationsSummary(reqs, asgs, conversions || [])"));
assert.ok(panel.includes("Operations snapshot"));
assert.ok(panel.includes("not proof of collection or recognized accounting revenue"));
console.log("temp operations report checks passed");
