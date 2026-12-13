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
  const targetMarginPct = Math.min(99.9, Math.max(0, number(input.targetMarginPct)));
  const monthlyHours = visits * hours;
  const directLabor = monthlyHours * wage;
  const laborBurden = directLabor * burdenPct / 100;
  const directCost = directLabor + laborBurden + supplies + equipment + other;
  const overhead = directCost * overheadPct / 100;
  const totalCost = directCost + overhead;
  const recommendedPrice = targetMarginPct >= 99.9 ? 0 : totalCost / (1 - targetMarginPct / 100);
  return {
    monthlyHours, directLabor, laborBurden, directCost, overhead, totalCost, recommendedPrice,
    pricePerVisit: visits ? recommendedPrice / visits : 0,
    effectiveHourlyPrice: monthlyHours ? recommendedPrice / monthlyHours : 0,
    grossProfit: recommendedPrice - totalCost,
  };
}

export function janitorialSupplyPlan({ occupants = 0, workdays = 0, unitsPerPersonPerDay = 0, packageSize = 1, onHand = 0 } = {}) {
  const needed = Math.max(0, number(occupants)) * Math.max(0, number(workdays)) * Math.max(0, number(unitsPerPersonPerDay));
  const netNeeded = Math.max(0, needed - Math.max(0, number(onHand)));
  const size = Math.max(1, number(packageSize));
  return { needed, netNeeded, packages: Math.ceil(netNeeded / size) };
}

export function janitorialProductionPlan({ cleanableSqFt = 0, productionRate = 1, workers = 1, visitsPerMonth = 0, setupMinutes = 0 } = {}) {
  const area = Math.max(0, number(cleanableSqFt));
  const rate = Math.max(1, number(productionRate));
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
  const marginTarget = Math.min(99.9, Math.max(0, number(targetMarginPct)));
  const actualCost = actual * laborRate + supplyActual + other;
  const actualProfit = price - actualCost;
  return { hourVariance: actual - planned, hourVariancePct: planned ? (actual - planned) / planned * 100 : 0, supplyVariance: supplyActual - supplyPlan, actualCost, actualProfit, actualMarginPct: price ? actualProfit / price * 100 : 0, renewalPrice: marginTarget >= 99.9 ? 0 : actualCost / (1 - marginTarget / 100) };
}

export function janitorialPeriodicServicePlan({ jobsPerYear = 0, laborHoursPerJob = 0, loadedLaborRate = 0, materialsPerJob = 0, equipmentPerJob = 0, targetMarginPct = 25 } = {}) {
  const jobs = Math.max(0, number(jobsPerYear));
  const hours = Math.max(0, number(laborHoursPerJob));
  const laborRate = Math.max(0, number(loadedLaborRate));
  const materials = Math.max(0, number(materialsPerJob));
  const equipment = Math.max(0, number(equipmentPerJob));
  const margin = Math.min(99.9, Math.max(0, number(targetMarginPct)));
  const costPerJob = hours * laborRate + materials + equipment;
  const pricePerJob = margin >= 99.9 ? 0 : costPerJob / (1 - margin / 100);
  return { costPerJob, pricePerJob, annualCost: costPerJob * jobs, annualPrice: pricePerJob * jobs, monthlyReserve: pricePerJob * jobs / 12 };
}

export function janitorialCrewCapacity({ workers = 0, paidHoursPerWorkerWeek = 0, nonServicePct = 0, contractedHoursPerWeek = 0 } = {}) {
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
