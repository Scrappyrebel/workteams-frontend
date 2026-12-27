export const JANITORIAL_WORKFLOWS = [
  { key: "lead", title: "Lead and walkthrough", description: "Qualify the customer, measure the site, document surfaces, service windows, access limits and requested frequencies.", links: ["walkthroughs", "documents"] },
  { key: "estimate", title: "Estimate and bid", description: "Build labor, supply, equipment, overhead and margin into the price before sending the bid.", links: ["bids", "profitability"] },
  { key: "agreement", title: "Agreement and launch", description: "Confirm scope, exclusions, price, start date, contacts, service schedule and customer signature before launch.", links: ["contracts", "locations"] },
  { key: "crew", title: "Crew and training", description: "Assign trained workers, verify site instructions and give the crew a clear task and quality standard.", links: ["team", "training"] },
  { key: "service", title: "Service delivery", description: "Run the schedule, work orders, inventory and site communication without mixing one customer's information with another's.", links: ["schedule", "work-orders", "supplies"] },
  { key: "quality", title: "Quality control", description: "Inspect the work, document corrections, follow up with the customer and close the loop with the crew.", links: ["inspections", "client-portal"] },
  { key: "billing", title: "Billing and profit", description: "Invoice the agreed service, watch location profitability and review labor or supply drift before renewal.", links: ["invoices", "location-money"] },
  { key: "renewal", title: "Review and renewal", description: "Review scope changes, service results, price assumptions and renewal dates with the customer.", links: ["contracts", "profitability"] },
];

export const JANITORIAL_SITE_TYPES = [
  "Office", "School or childcare", "Bank or secure office", "Retail", "Church or community building",
  "Medical office — non-clinical areas", "Industrial office and common areas", "Multi-tenant common areas", "Other commercial facility",
];

const number = (value) => Number.isFinite(Number(value)) ? Number(value) : 0;
export function janitorialEstimate(input = {}) {
  const visits = Math.max(0, number(input.visitsPerMonth));
  const hours = Math.max(0, number(input.crewHoursPerVisit));
  const wage = Math.max(0, number(input.hourlyWage));
  const burdenPct = Math.max(0, number(input.laborBurdenPct));
  const supplies = Math.max(0, number(input.monthlySupplies));
  const equipment = Math.max(0, number(input.monthlyEquipment));
  const other = Math.max(0, number(input.monthlyOther));
  const overheadPct = Math.max(0, number(input.overheadPct));
  const targetMarginPct = Math.min(99.99, Math.max(0, number(input.targetMarginPct)));
  const monthlyHours = visits * hours;
  const directLabor = monthlyHours * wage;
  const laborBurden = directLabor * burdenPct / 100;
  const directCost = directLabor + laborBurden + supplies + equipment + other;
  const overhead = directCost * overheadPct / 100;
  const totalCost = directCost + overhead;
  const recommendedPrice = totalCost / (1 - targetMarginPct / 100);
  return {
    monthlyHours, directLabor, laborBurden, directCost, overhead, totalCost, recommendedPrice,
    pricePerVisit: visits ? recommendedPrice / visits : 0,
    effectiveHourlyPrice: monthlyHours ? recommendedPrice / monthlyHours : 0,
    grossProfit: recommendedPrice - totalCost,
  };
}

// Package counts round UP only for a real remainder. Binary floating point
// can otherwise add a package at an exact decimal boundary (e.g. 1.2-.2).
// Keep this worksheet calculation local, and use bounded decimal inputs.
function boundedDecimal(raw) {
  const s=String(raw);
  if(s.length>100||!/^\d+(?:\.\d+)?$|^\.\d+$/.test(s))return null;
  const [whole,fraction=""]=s.split(".");
  return {digits:BigInt((whole||"0")+fraction),scale:fraction.length};
}
function decimalNumber(digits,scale) {
  const negative=digits<0n;
  const s=(negative?-digits:digits).toString().padStart(scale+1,"0");
  return Number((negative?"-":"")+(scale?s.slice(0,-scale)+"."+s.slice(-scale):s));
}
function exactSupplyPlan(input) {
  const [people,days,rate,size,stock]=["occupants","workdays","unitsPerPersonPerDay","packageSize","onHand"].map(k=>boundedDecimal(input[k]));
  if(!people||!days||!rate||!size||!stock||size.digits===0n)return null;
  const requiredScale=people.scale+days.scale+rate.scale;
  const scale=Math.max(requiredScale,size.scale,stock.scale);
  const scaled=(digits,from)=>digits*10n**BigInt(scale-from);
  const needed=scaled(people.digits*days.digits*rate.digits,requiredScale);
  const onHand=scaled(stock.digits,stock.scale);
  const packageUnits=scaled(size.digits,size.scale);
  const netNeeded=needed>onHand?needed-onHand:0n;
  const packages=(netNeeded+packageUnits-1n)/packageUnits;
  if(packages>BigInt(Number.MAX_SAFE_INTEGER))return null;
  return {needed:decimalNumber(needed,scale),netNeeded:decimalNumber(netNeeded,scale),packages:Number(packages)};
}

export function janitorialSupplyPlan({ occupants = 0, workdays = 0, unitsPerPersonPerDay = 0, packageSize = 1, onHand = 0 } = {}) {
  const exact=exactSupplyPlan({occupants,workdays,unitsPerPersonPerDay,packageSize,onHand});
  if(exact)return exact;
  const needed = Math.max(0, number(occupants)) * Math.max(0, number(workdays)) * Math.max(0, number(unitsPerPersonPerDay));
  const netNeeded = Math.max(0, needed - Math.max(0, number(onHand)));
  const size = number(packageSize) > 0 ? number(packageSize) : 1;
  return { needed, netNeeded, packages: Math.ceil(netNeeded / size) };
}

export function janitorialProductionPlan({ cleanableSqFt = 0, productionRate = 1, workers = 1, visitsPerMonth = 0, setupMinutes = 0 } = {}) {
  const area = Math.max(0, number(cleanableSqFt));
  const rate = number(productionRate) > 0 ? number(productionRate) : 1;
  const crew = Math.max(1, number(workers));
  const visits = Math.max(0, number(visitsPerMonth));
  const setup = Math.max(0, number(setupMinutes)) / 60;
  const laborHoursPerVisit = area / rate + setup;
  return { laborHoursPerVisit, monthlyLaborHours: laborHoursPerVisit * visits, elapsedHoursPerVisit: laborHoursPerVisit / crew, squareFeetPerLaborHour: laborHoursPerVisit ? area / laborHoursPerVisit : 0 };
}

export function janitorialAccountReview({ monthlyPrice = 0, plannedHours = 0, actualHours = 0, loadedLaborRate = 0, plannedSupplies = 0, actualSupplies = 0, otherActualCost = 0, targetMarginPct = 25 } = {}) {
  const price = Math.max(0, number(monthlyPrice));
  const planned = Math.max(0, number(plannedHours));
  const actual = Math.max(0, number(actualHours));
  const laborRate = Math.max(0, number(loadedLaborRate));
  const supplyPlan = Math.max(0, number(plannedSupplies));
  const supplyActual = Math.max(0, number(actualSupplies));
  const other = Math.max(0, number(otherActualCost));
  const marginTarget = Math.min(99.99, Math.max(0, number(targetMarginPct)));
  const actualCost = actual * laborRate + supplyActual + other;
  const actualProfit = price - actualCost;
  return { hourVariance: actual - planned, hourVariancePct: planned ? (actual - planned) / planned * 100 : 0, supplyVariance: supplyActual - supplyPlan, actualCost, actualProfit, actualMarginPct: price ? actualProfit / price * 100 : 0, renewalPrice: actualCost / (1 - marginTarget / 100) };
}

export function janitorialPeriodicServicePlan({ jobsPerYear = 0, laborHoursPerJob = 0, loadedLaborRate = 0, materialsPerJob = 0, equipmentPerJob = 0, targetMarginPct = 25 } = {}) {
  const jobs = Math.max(0, number(jobsPerYear));
  const hours = Math.max(0, number(laborHoursPerJob));
  const laborRate = Math.max(0, number(loadedLaborRate));
  const materials = Math.max(0, number(materialsPerJob));
  const equipment = Math.max(0, number(equipmentPerJob));
  const margin = Math.min(99.99, Math.max(0, number(targetMarginPct)));
  const costPerJob = hours * laborRate + materials + equipment;
  const pricePerJob = costPerJob / (1 - margin / 100);
  return { costPerJob, pricePerJob, annualCost: costPerJob * jobs, annualPrice: pricePerJob * jobs, monthlyReserve: pricePerJob * jobs / 12 };
}

// Only count another five-hour visit when five full service hours remain.
// Calculate the available and committed hours before converting display values.
function exactCrewCapacity(input) {
  const [workers,paid,nonService,contracted]=["workers","paidHoursPerWorkerWeek","nonServicePct","contractedHoursPerWeek"].map(k=>boundedDecimal(input[k]));
  if(!workers||!paid||!nonService||!contracted)return null;
  const workerUnit=10n**BigInt(workers.scale);
  const percentUnit=10n**BigInt(nonService.scale+2);
  if(workers.digits%workerUnit!==0n||nonService.digits>percentUnit)return null;
  const availableScale=workers.scale+paid.scale+nonService.scale+2;
  const scale=Math.max(availableScale,contracted.scale);
  const unit=10n**BigInt(scale);
  const available=workers.digits*paid.digits*(percentUnit-nonService.digits)*10n**BigInt(scale-availableScale);
  const sold=contracted.digits*10n**BigInt(scale-contracted.scale);
  const remaining=available-sold;
  const visits=remaining>0n?remaining/(5n*unit):0n;
  if(visits>BigInt(Number.MAX_SAFE_INTEGER))return null;
  const availableServiceHours=decimalNumber(available,scale);
  const remainingHours=decimalNumber(remaining,scale);
  return {availableServiceHours,remainingHours,utilizationPct:available?decimalNumber(sold,scale)/availableServiceHours*100:0,additionalFiveHourVisits:Number(visits)};
}

export function janitorialCrewCapacity({ workers = 0, paidHoursPerWorkerWeek = 0, nonServicePct = 0, contractedHoursPerWeek = 0 } = {}) {
  const exact=exactCrewCapacity({workers,paidHoursPerWorkerWeek,nonServicePct,contractedHoursPerWeek});
  if(exact)return exact;
  const people = Math.max(0, number(workers));
  const paidHours = Math.max(0, number(paidHoursPerWorkerWeek));
  const nonService = Math.min(100, Math.max(0, number(nonServicePct)));
  const sold = Math.max(0, number(contractedHoursPerWeek));
  const availableServiceHours = people * paidHours * (1 - nonService / 100);
  const remainingHours = availableServiceHours - sold;
  return { availableServiceHours, remainingHours, utilizationPct: availableServiceHours ? sold / availableServiceHours * 100 : 0, additionalFiveHourVisits: Math.max(0, Math.floor(remainingHours / 5)) };
}

export const JANITORIAL_SCOPE_LIBRARY = [
  { area: "Entrances and reception", tasks: "Remove trash; dust reachable surfaces; clean entry glass; vacuum or damp mop; disinfect touchpoints.", commonFrequency: "Each service" },
  { area: "Offices and work areas", tasks: "Remove trash; dust horizontal surfaces without disturbing papers; spot clean; vacuum or damp mop.", commonFrequency: "Each service" },
  { area: "Restrooms", tasks: "Clean and disinfect fixtures; refill agreed supplies; clean mirrors; remove trash; sweep and mop.", commonFrequency: "Each service" },
  { area: "Break rooms", tasks: "Clean sinks and exterior surfaces; wipe tables and counters; remove trash; sweep and mop.", commonFrequency: "Each service" },
  { area: "Interior glass", tasks: "Remove fingerprints and spots from agreed doors, partitions and interior glass.", commonFrequency: "Weekly or as scoped" },
  { area: "Detail rotation", tasks: "High and low dusting; edges and corners; vents; baseboards; blinds and sills where included.", commonFrequency: "Monthly rotation" },
  { area: "Excluded unless quoted", tasks: "Exterior windows; carpet extraction; floor stripping or refinishing; biohazards; flood cleanup; construction cleanup.", commonFrequency: "Separate authorization" },
];

export const JANITORIAL_LAUNCH_CHECKLIST = [
  "Customer, billing and emergency contacts confirmed",
  "Signed agreement and final scope available to authorized managers",
  "Service days, arrival window and first-service date confirmed",
  "Room-by-room tasks, frequencies and exclusions documented",
  "Floor, countertop, glass and fixture types documented",
  "Customer-supplied and contractor-supplied items separated",
  "Approved products, labels, SDS access and required PPE confirmed",
  "Equipment, consumables and storage location ready",
  "Keys, fobs, parking and alarm procedure assigned without exposing access codes",
  "Crew assignment, backup coverage and site training completed",
  "Inspection standard and customer communication route confirmed",
  "Invoice schedule, purchase-order needs and price assumptions confirmed",
];

const PLANS = {
  estimate: [janitorialEstimate, ["visitsPerMonth","crewHoursPerVisit","hourlyWage","laborBurdenPct","monthlySupplies","monthlyEquipment","monthlyOther","overheadPct","targetMarginPct"]],
  supply: [janitorialSupplyPlan, ["occupants","workdays","unitsPerPersonPerDay","packageSize","onHand"]],
  production: [janitorialProductionPlan, ["cleanableSqFt","productionRate","workers","visitsPerMonth","setupMinutes"]],
  review: [janitorialAccountReview, ["monthlyPrice","plannedHours","actualHours","loadedLaborRate","plannedSupplies","actualSupplies","otherActualCost","targetMarginPct"]],
  periodic: [janitorialPeriodicServicePlan, ["jobsPerYear","laborHoursPerJob","loadedLaborRate","materialsPerJob","equipmentPerJob","targetMarginPct"]],
  capacity: [janitorialCrewCapacity, ["workers","paidHoursPerWorkerWeek","nonServicePct","contractedHoursPerWeek"]],
};

// Worksheets must distinguish a blank/invalid entry from an intentional 0.
// No saved records or external services are involved.
export function validatedJanitorialPlan(kind, input) {
  const fail = error => ({value:null,error});
  if (!Object.hasOwn(PLANS,kind) || !input) return fail("Invalid worksheet.");
  const [calculate,fields]=PLANS[kind];
  const values={};
  for(const field of fields){
    const raw=input[field];
    if((typeof raw!=="string"&&typeof raw!=="number")||!/^\d+(?:\.\d+)?$|^\.\d+$/.test(String(raw))||
       !Number.isFinite(Number(raw))||Number(raw)<0||Number(raw)>Number.MAX_SAFE_INTEGER)
      return fail("Enter a valid non-negative number in every field; use 0 when none applies.");
    values[field]=Number(raw);
  }
  if(values.targetMarginPct>=100 || values.targetMarginPct>99.99)return fail("Target margin must be between 0 and 99.99%.");
  if(values.nonServicePct>100)return fail("Non-service time must be between 0 and 100%.");
  if(kind==="production"&&(!(values.productionRate>0)||!(values.workers>0)))
    return fail("Production rate and workers assigned must be greater than zero.");
  if(kind==="supply"&&!(values.packageSize>0))return fail("Units per package must be greater than zero.");
  if(("workers" in values&&!Number.isSafeInteger(values.workers))||("occupants" in values&&!Number.isSafeInteger(values.occupants)))
    return fail("People and workers must be whole numbers.");
  const value=kind==="supply"?exactSupplyPlan(input):kind==="capacity"?exactCrewCapacity(input):calculate(values);
  if(!value||Object.values(value).some(n=>!Number.isFinite(n)||Math.abs(n)>Number.MAX_SAFE_INTEGER))
    return fail("The result is outside the supported range. Check the entered amounts.");
  // Undefined ratios are not zero financial results.
  if(kind==="estimate"){
    if(!values.visitsPerMonth)value.pricePerVisit=null;
    if(!value.monthlyHours)value.effectiveHourlyPrice=null;
  }
  if(kind==="production"&&!value.laborHoursPerVisit)value.squareFeetPerLaborHour=null;
  if(kind==="review"){
    if(!values.plannedHours)value.hourVariancePct=null;
    if(!values.monthlyPrice)value.actualMarginPct=null;
  }
  if(kind==="capacity"&&!value.availableServiceHours)value.utilizationPct=null;
  return {value,error:null};
}
