import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { validatedJanitorialPlan, janitorialEstimate, janitorialAccountReview, janitorialPeriodicServicePlan } from "../lib/janitorial-operations.mjs";
const src=fs.readFileSync("app/app/[companyId]/janitorial/page.js","utf8");
const defaults={};
for(const m of src.matchAll(/const \[(\w+), set\w+\] = useState\((\{[^\n]*\})\);/g)){
 if(m[1]!=="checked")defaults[m[1]]=new Function("return "+m[2])();
}
const run=(kind,changes={})=>validatedJanitorialPlan(kind,{...defaults[kind],...changes});
const valid=(kind,changes)=>{const r=run(kind,changes);assert.equal(r.error,null);return r.value};
const invalid=(kind,changes)=>{const r=run(kind,changes);assert.ok(r.error);assert.equal(r.value,null)};
for(const kind of ["estimate","production","supply","review","periodic","capacity"]){
 test(kind+" actual default fields and guarded UI output",()=>{
   assert.ok(defaults[kind]);assert.ok(valid(kind));
   assert.ok(src.includes('validatedJanitorialPlan("'+kind+'", '+kind+')'));
   assert.ok(src.includes(kind+"Plan.error ? planError("+kind+"Plan) : <>"));
 });
 const field=Object.keys(defaults[kind])[0];
 for(const value of ["",null,"1junk","-1","1e309"])
   test(kind+" rejects invalid first field "+JSON.stringify(value),()=>invalid(kind,{[field]:value}));
}
test("high but valid margins produce a positive price rather than zero",()=>{
 for(const margin of [99.9,99.99]){
  const estimate=valid("estimate",{targetMarginPct:margin}),review=valid("review",{targetMarginPct:margin}),periodic=valid("periodic",{targetMarginPct:margin});
  assert.ok(Math.abs((estimate.recommendedPrice-estimate.totalCost)/estimate.recommendedPrice*100-margin)<0.000001);
  assert.ok(Math.abs((review.renewalPrice-review.actualCost)/review.renewalPrice*100-margin)<0.000001);
  assert.ok(Math.abs((periodic.pricePerJob-periodic.costPerJob)/periodic.pricePerJob*100-margin)<0.000001);
  assert.ok(janitorialEstimate({...defaults.estimate,targetMarginPct:margin}).recommendedPrice>0);
  assert.ok(janitorialAccountReview({...defaults.review,targetMarginPct:margin}).renewalPrice>0);
  assert.ok(janitorialPeriodicServicePlan({...defaults.periodic,targetMarginPct:margin}).pricePerJob>0);
 }
});
for(const kind of ["estimate","review","periodic"])test(kind+" rejects impossible margin",()=>invalid(kind,{targetMarginPct:100}));
test("zero denominator isn't zero profit or utilization",()=>{
 const estimate=valid("estimate",{visitsPerMonth:0});assert.equal(estimate.pricePerVisit,null);assert.equal(estimate.effectiveHourlyPrice,null);assert.ok(estimate.totalCost>0);
 const review=valid("review",{plannedHours:0,monthlyPrice:0});assert.equal(review.hourVariancePct,null);assert.equal(review.actualMarginPct,null);assert.ok(review.actualProfit<0);
 const capacity=valid("capacity",{workers:0});assert.equal(capacity.utilizationPct,null);assert.ok(capacity.remainingHours<0);
 assert.equal(valid("production",{cleanableSqFt:0,setupMinutes:0}).squareFeetPerLaborHour,null);
});
test("fractional positive rates and package sizes are not rounded up",()=>{
 assert.equal(valid("production",{cleanableSqFt:5,productionRate:0.5,setupMinutes:0}).laborHoursPerVisit,10);
 assert.equal(valid("supply",{occupants:10,workdays:1,unitsPerPersonPerDay:0.25,packageSize:0.5,onHand:0}).packages,5);
});
test("positive denominators and whole people",()=>{
 invalid("production",{productionRate:0});invalid("production",{workers:0});invalid("production",{workers:1.5});
 invalid("capacity",{workers:1.5});invalid("supply",{occupants:0.5});invalid("supply",{packageSize:0});
 invalid("capacity",{nonServicePct:101});
});
test("extreme overflow, intentional zero and valid fractional visits",()=>{
 invalid("estimate",{visitsPerMonth:1e15,crewHoursPerVisit:1e15});assert.equal(valid("estimate",{visitsPerMonth:2.5,crewHoursPerVisit:0.5}).monthlyHours,1.25);
 assert.equal(valid("supply",{onHand:10000}).packages,0);
 assert.equal(valid("capacity",{nonServicePct:100}).availableServiceHours,0);
});
test("undefined display uses 'Not applicable'; worksheets remain manager-only and local",()=>{
 assert.match(src,/value === null \? "Not applicable"/);assert.match(src,/percent\(capacityResult.utilizationPct\)/);
 assert.match(src,/percent\(reviewResult.actualMarginPct\)/);assert.match(src,/\["owner", "admin"\].includes\(member.role\)/);
 assert.doesNotMatch(src,/supabase\(|fetch\(|\.insert\(|\.update\(/);
});

test("consumable packages round up only for an exact decimal remainder",()=>{
 const cases=[
  [{occupants:12,workdays:1,unitsPerPersonPerDay:"0.1",packageSize:"1",onHand:"0.2"},1],
  [{occupants:3,workdays:1,unitsPerPersonPerDay:"0.1",packageSize:"0.3",onHand:0},1],
  [{occupants:19,workdays:1,unitsPerPersonPerDay:"0.1",packageSize:"1.9",onHand:0},1],
  [{occupants:12,workdays:1,unitsPerPersonPerDay:"0.1",packageSize:"1",onHand:"0.1999999999999999"},2],
  [{occupants:12,workdays:1,unitsPerPersonPerDay:"0.1",packageSize:"1",onHand:"0.2000000000000001"},1],
  [{occupants:1,workdays:1,unitsPerPersonPerDay:"1.00000000000000001",packageSize:"1",onHand:0},2],
  [{occupants:1,workdays:1,unitsPerPersonPerDay:"0.99999999999999999",packageSize:"1",onHand:0},1],
  [{occupants:12,workdays:1,unitsPerPersonPerDay:"0.1",packageSize:"1",onHand:"1.2"},0],
  [{occupants:50,workdays:22,unitsPerPersonPerDay:"0.12",packageSize:80,onHand:40},2],
  [{occupants:0,workdays:22,unitsPerPersonPerDay:"0.12",packageSize:80,onHand:40},0]
 ];
 for(const [input,expected] of cases){
  assert.equal(valid("supply",input).packages,expected,JSON.stringify(input));
 }
 invalid("supply",{occupants:1,workdays:1,unitsPerPersonPerDay:1,packageSize:"0.00000000000000001",onHand:0});
 invalid("supply",{occupants:1,workdays:1,unitsPerPersonPerDay:"0."+"0".repeat(100)+"1",packageSize:1,onHand:0});
});

test("crew capacity counts only full five-hour visits and preserves shortfalls",()=>{
 const cases=[
  [1,25,80,0,5,1],
  [1,50,80,5,5,1],
  [1,10,0,"5.00000000000000001",4.99999999999999999,0],
  [1,10,0,"4.99999999999999999",5.00000000000000001,1],
  [1,5,0,"5.00000000000000001",-1e-17,0],
  [3,25,80,5,10,2],
  [4,30,20,76,20,4],
  [1,20,50,10,0,0],
  [1,20,50,11,-1,0],
  [0,20,50,1,-1,0]
 ];
 for(const [workers,paidHoursPerWorkerWeek,nonServicePct,contractedHoursPerWeek,remaining,visits] of cases) {
  const input={workers,paidHoursPerWorkerWeek,nonServicePct,contractedHoursPerWeek};
  const value=valid("capacity",input);
  assert.equal(value.additionalFiveHourVisits,visits,JSON.stringify(input));
  assert.equal(value.remainingHours,remaining,JSON.stringify(input));
 }
 invalid("capacity",{workers:"1.00000000000000001"});
 invalid("capacity",{nonServicePct:"100.00000000000000001"});
 invalid("capacity",{workers:1000000000,paidHoursPerWorkerWeek:1000000000,nonServicePct:0});
 assert.match(src,/Additional visits use full entered precision/);
});
