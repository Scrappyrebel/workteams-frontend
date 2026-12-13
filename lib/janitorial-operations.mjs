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
