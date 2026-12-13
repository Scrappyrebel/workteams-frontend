const n = (value) => Number.isFinite(Number(value)) ? Number(value) : 0;

export function tempOrderQuote({ workers = 0, hoursPerWorker = 0, shifts = 0, payRate = 0, payrollBurdenPct = 0, billRate = 0, otherCost = 0 } = {}) {
  const totalHours = Math.max(0, n(workers)) * Math.max(0, n(hoursPerWorker)) * Math.max(0, n(shifts));
  const wages = totalHours * Math.max(0, n(payRate));
  const burden = wages * Math.max(0, n(payrollBurdenPct)) / 100;
  const cost = wages + burden + Math.max(0, n(otherCost));
  const revenue = totalHours * Math.max(0, n(billRate));
  const profit = revenue - cost;
  return { totalHours, wages, burden, cost, revenue, profit, marginPct: revenue ? profit / revenue * 100 : 0, markupPct: cost ? profit / cost * 100 : 0 };
}

export function tempBillRateForMargin({ payRate = 0, payrollBurdenPct = 0, otherCostPerHour = 0, targetMarginPct = 25 } = {}) {
  const wage = Math.max(0, n(payRate));
  const burden = wage * Math.max(0, n(payrollBurdenPct)) / 100;
  const costPerHour = wage + burden + Math.max(0, n(otherCostPerHour));
  const margin = Math.min(99.9, Math.max(0, n(targetMarginPct)));
  return { costPerHour, billRate: margin >= 99.9 ? 0 : costPerHour / (1 - margin / 100) };
}

export function tempFillPlan({ workersRequested = 0, qualifiedAvailable = 0, acceptancePct = 0, showUpPct = 0 } = {}) {
  const needed = Math.max(0, Math.ceil(n(workersRequested)));
  const acceptance = Math.min(100, Math.max(0, n(acceptancePct))) / 100;
  const show = Math.min(100, Math.max(0, n(showUpPct))) / 100;
  const yieldRate = acceptance * show;
  const offersNeeded = yieldRate ? Math.ceil(needed / yieldRate) : 0;
  const available = Math.max(0, Math.floor(n(qualifiedAvailable)));
  return { offersNeeded, yieldRatePct: yieldRate * 100, available, shortfall: Math.max(0, offersNeeded - available), coverageReady: yieldRate > 0 && available >= offersNeeded };
}
