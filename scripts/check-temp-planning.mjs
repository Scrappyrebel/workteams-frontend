import assert from "node:assert/strict";
import { tempBillRateForMargin, tempFillPlan, tempOrderQuote } from "../lib/temp-planning.mjs";

const quote = tempOrderQuote({ workers: 5, hoursPerWorker: 8, shifts: 10, payRate: 18, payrollBurdenPct: 20, billRate: 28, otherCost: 250 });
assert.equal(quote.totalHours, 400);
assert.equal(quote.wages, 7200);
assert.equal(quote.cost, 8890);
assert.equal(quote.revenue, 11200);
assert.equal(quote.profit, 2310);
const rate = tempBillRateForMargin({ payRate: 18, payrollBurdenPct: 20, otherCostPerHour: 1.5, targetMarginPct: 25 });
assert.equal(rate.costPerHour, 23.1);
assert.ok(Math.abs(rate.billRate - 30.8) < 0.001);
const fill = tempFillPlan({ workersRequested: 10, qualifiedAvailable: 16, acceptancePct: 80, showUpPct: 90 });
assert.equal(fill.offersNeeded, 14);
assert.equal(fill.shortfall, 0);
assert.equal(fill.coverageReady, true);
assert.equal(tempFillPlan({ workersRequested: 3, qualifiedAvailable: 2, acceptancePct: 0, showUpPct: 90 }).coverageReady, false);
console.log("temp agency planning checks passed");
