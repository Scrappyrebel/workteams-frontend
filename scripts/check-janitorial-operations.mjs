import assert from "node:assert/strict";
import { JANITORIAL_LAUNCH_CHECKLIST, JANITORIAL_SCOPE_LIBRARY, JANITORIAL_SITE_TYPES, JANITORIAL_WORKFLOWS, janitorialAccountReview, janitorialCrewCapacity, janitorialEstimate, janitorialPeriodicServicePlan, janitorialProductionPlan, janitorialSupplyPlan } from "../lib/janitorial-operations.mjs";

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
const production = janitorialProductionPlan({ cleanableSqFt: 12000, productionRate: 3000, workers: 2, visitsPerMonth: 20, setupMinutes: 30 });
assert.equal(production.laborHoursPerVisit, 4.5);
assert.equal(production.elapsedHoursPerVisit, 2.25);
assert.equal(production.monthlyLaborHours, 90);
const review = janitorialAccountReview({ monthlyPrice: 2400, plannedHours: 60, actualHours: 66, loadedLaborRate: 22, plannedSupplies: 175, actualSupplies: 210, otherActualCost: 75, targetMarginPct: 25 });
assert.equal(review.actualCost, 1737);
assert.equal(review.actualProfit, 663);
assert.equal(review.renewalPrice, 2316);
assert.ok(JANITORIAL_SCOPE_LIBRARY.length >= 7);
const periodic = janitorialPeriodicServicePlan({ jobsPerYear: 4, laborHoursPerJob: 8, loadedLaborRate: 25, materialsPerJob: 60, equipmentPerJob: 40, targetMarginPct: 25 });
assert.equal(periodic.costPerJob, 300);
assert.equal(periodic.pricePerJob, 400);
assert.equal(periodic.annualPrice, 1600);
assert.ok(Math.abs(periodic.monthlyReserve - 133.33333333333334) < 0.001);
const capacity = janitorialCrewCapacity({ workers: 4, paidHoursPerWorkerWeek: 30, nonServicePct: 20, contractedHoursPerWeek: 76 });
assert.equal(capacity.availableServiceHours, 96);
assert.equal(capacity.remainingHours, 20);
assert.equal(capacity.additionalFiveHourVisits, 4);
console.log("janitorial operations checks passed");

assert.deepEqual(janitorialSupplyPlan({occupants:12,workdays:1,unitsPerPersonPerDay:0.1,packageSize:1,onHand:0.2}),{needed:1.2,netNeeded:1,packages:1});

assert.deepEqual(janitorialCrewCapacity({workers:1,paidHoursPerWorkerWeek:25,nonServicePct:80,contractedHoursPerWeek:0}),{availableServiceHours:5,remainingHours:5,utilizationPct:0,additionalFiveHourVisits:1});
