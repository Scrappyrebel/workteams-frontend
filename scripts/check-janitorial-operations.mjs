import assert from "node:assert/strict";
import { JANITORIAL_LAUNCH_CHECKLIST, JANITORIAL_SITE_TYPES, JANITORIAL_WORKFLOWS, janitorialEstimate, janitorialSupplyPlan } from "../lib/janitorial-operations.mjs";

assert.equal(JANITORIAL_WORKFLOWS.length, 8);
assert.ok(JANITORIAL_SITE_TYPES.length >= 8);
assert.ok(JANITORIAL_LAUNCH_CHECKLIST.length >= 12);
const estimate = janitorialEstimate({ visitsPerMonth: 20, crewHoursPerVisit: 3, hourlyWage: 18, laborBurdenPct: 20, monthlySupplies: 100, monthlyEquipment: 50, overheadPct: 10, targetMarginPct: 25 });
assert.equal(estimate.monthlyHours, 60);
assert.equal(estimate.directLabor, 1080);
assert.ok(Math.abs(estimate.totalCost - 1590.6) < 0.001);
assert.ok(Math.abs(estimate.recommendedPrice - 2120.8) < 0.001);
assert.deepEqual(janitorialSupplyPlan({ occupants: 10, workdays: 20, unitsPerPersonPerDay: 0.5, packageSize: 24, onHand: 10 }), { needed: 100, netNeeded: 90, packages: 4 });
assert.equal(janitorialSupplyPlan({ occupants: -1, packageSize: 0 }).packages, 0);
console.log("janitorial operations checks passed");
