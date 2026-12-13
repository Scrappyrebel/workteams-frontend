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

export function tempPayrollFundingPlan({ workers = 0, hoursPerWorkerWeek = 0, payRate = 0, payrollBurdenPct = 0, weeksUntilClientPayment = 0, cashReserve = 0 } = {}) {
  const weeklyHours = Math.max(0, n(workers)) * Math.max(0, n(hoursPerWorkerWeek));
  const weeklyWages = weeklyHours * Math.max(0, n(payRate));
  const weeklyBurden = weeklyWages * Math.max(0, n(payrollBurdenPct)) / 100;
  const weeklyFunding = weeklyWages + weeklyBurden;
  const collectionWeeks = Math.max(0, n(weeksUntilClientPayment));
  const requiredFunding = weeklyFunding * collectionWeeks;
  const reserve = Math.max(0, n(cashReserve));
  return { weeklyHours, weeklyWages, weeklyBurden, weeklyFunding, requiredFunding, fundingGap: Math.max(0, requiredFunding - reserve), reserveRemaining: Math.max(0, reserve - requiredFunding) };
}

export function tempConversionFeePlan({ annualSalary = 0, feePct = 0, creditAlreadyPaid = 0 } = {}) {
  const salary = Math.max(0, n(annualSalary));
  const fee = salary * Math.max(0, n(feePct)) / 100;
  const credit = Math.max(0, n(creditAlreadyPaid));
  return { grossFee: fee, creditApplied: Math.min(fee, credit), balanceDue: Math.max(0, fee - credit) };
}

export function tempOvertimeQuote({ regularHours = 0, overtimeHours = 0, payRate = 0, overtimePayMultiplier = 1.5, regularBillRate = 0, overtimeBillMultiplier = 1.5, payrollBurdenPct = 0 } = {}) {
  const regular = Math.max(0, n(regularHours));
  const overtime = Math.max(0, n(overtimeHours));
  const wage = Math.max(0, n(payRate));
  const overtimeWages = overtime * wage * Math.max(0, n(overtimePayMultiplier));
  const regularWages = regular * wage;
  const wages = regularWages + overtimeWages;
  const burden = wages * Math.max(0, n(payrollBurdenPct)) / 100;
  const revenue = regular * Math.max(0, n(regularBillRate)) + overtime * Math.max(0, n(regularBillRate)) * Math.max(0, n(overtimeBillMultiplier));
  const cost = wages + burden;
  const profit = revenue - cost;
  return { regularWages, overtimeWages, wages, burden, cost, revenue, profit, marginPct: revenue ? profit / revenue * 100 : 0 };
}

export function tempRecruitingPlan({ workersNeeded = 0, readyWorkers = 0, screeningPassPct = 0, offerAcceptancePct = 0, showUpPct = 0, reserveBufferPct = 0 } = {}) {
  const needed = Math.max(0, Math.ceil(n(workersNeeded)));
  const reserve = Math.ceil(needed * Math.max(0, n(reserveBufferPct)) / 100);
  const totalTarget = needed + reserve;
  const ready = Math.max(0, Math.floor(n(readyWorkers)));
  const workerGap = Math.max(0, totalTarget - ready);
  const yieldRate = [screeningPassPct, offerAcceptancePct, showUpPct].reduce((value, pct) => value * Math.min(100, Math.max(0, n(pct))) / 100, 1);
  const applicantsNeeded = yieldRate ? Math.ceil(workerGap / yieldRate) : 0;
  return { reserve, totalTarget, workerGap, yieldRatePct: yieldRate * 100, applicantsNeeded, ready: workerGap === 0 };
}

export function tempCollectionPlan({ invoiceAmount = 0, expectedCollectionPct = 0, collectionDays = 0, weeklyLoadedPayroll = 0, cashReserve = 0 } = {}) {
  const invoice = Math.max(0, n(invoiceAmount));
  const collectionRate = Math.min(100, Math.max(0, n(expectedCollectionPct))) / 100;
  const expectedCash = invoice * collectionRate;
  const days = Math.max(0, n(collectionDays));
  const payrollThroughCollection = Math.max(0, n(weeklyLoadedPayroll)) * days / 7;
  const reserve = Math.max(0, n(cashReserve));
  const cashAvailable = reserve + expectedCash;
  return {
    expectedCash,
    uncollectedRisk: invoice - expectedCash,
    payrollThroughCollection,
    cashAvailable,
    fundingGap: Math.max(0, payrollThroughCollection - cashAvailable),
    cashRemaining: Math.max(0, cashAvailable - payrollThroughCollection),
  };
}

export function tempDirectHirePlan({ annualSalary = 0, placementFeePct = 0, recruitingCost = 0, guaranteeDays = 0, guaranteeReservePct = 0, creditApplied = 0 } = {}) {
  const salary = Math.max(0, n(annualSalary));
  const grossFee = salary * Math.max(0, n(placementFeePct)) / 100;
  const reserve = grossFee * Math.min(100, Math.max(0, n(guaranteeReservePct))) / 100;
  const credit = Math.min(grossFee, Math.max(0, n(creditApplied)));
  const netFee = Math.max(0, grossFee - credit);
  const cost = Math.max(0, n(recruitingCost));
  return {
    grossFee,
    creditApplied: credit,
    netFee,
    guaranteeReserve: reserve,
    recognizedRevenue: Math.max(0, netFee - reserve),
    recruitingCost: cost,
    projectedProfit: netFee - reserve - cost,
    guaranteeDays: Math.max(0, Math.ceil(n(guaranteeDays))),
  };
}

export function tempWorkerReadinessPlan({ workersNeeded = 0, readyWorkers = 0, applicationsAvailable = 0, screeningCapacityPerDay = 0, screeningPassPct = 0, onboardingPassPct = 0, daysUntilStart = 0 } = {}) {
  const needed = Math.max(0, Math.ceil(n(workersNeeded)));
  const ready = Math.max(0, Math.floor(n(readyWorkers)));
  const applications = Math.max(0, Math.floor(n(applicationsAvailable)));
  const days = Math.max(0, Math.ceil(n(daysUntilStart)));
  const screeningCapacity = Math.max(0, Math.floor(n(screeningCapacityPerDay))) * days;
  const processableApplications = Math.min(applications, screeningCapacity);
  const yieldRate = Math.min(100, Math.max(0, n(screeningPassPct))) / 100 * Math.min(100, Math.max(0, n(onboardingPassPct))) / 100;
  const workerGap = Math.max(0, needed - ready);
  const applicationsNeeded = yieldRate ? Math.ceil(workerGap / yieldRate) : 0;
  const expectedNewReady = Math.floor(processableApplications * yieldRate);
  const projectedReady = ready + expectedNewReady;
  return {
    workerGap,
    yieldRatePct: yieldRate * 100,
    applicationsNeeded,
    screeningCapacity,
    processableApplications,
    screeningCapacityGap: Math.max(0, applicationsNeeded - screeningCapacity),
    applicationGap: Math.max(0, applicationsNeeded - applications),
    expectedNewReady,
    projectedReady,
    readinessGap: Math.max(0, needed - projectedReady),
    readyByStart: projectedReady >= needed,
  };
}

export function tempBackfillPlan({ assignedWorkers = 0, minimumWorkers = 0, expectedNoShowPct = 0, expectedCalloutPct = 0, backupWorkers = 0, backupAcceptancePct = 0 } = {}) {
  const assigned = Math.max(0, Math.floor(n(assignedWorkers)));
  const minimum = Math.max(0, Math.ceil(n(minimumWorkers)));
  const absenceRate = Math.min(100, Math.max(0, n(expectedNoShowPct)) + Math.max(0, n(expectedCalloutPct))) / 100;
  const expectedUnavailable = Math.ceil(assigned * absenceRate);
  const expectedPresent = Math.max(0, assigned - expectedUnavailable);
  const replacementsNeeded = Math.max(0, minimum - expectedPresent);
  const acceptanceRate = Math.min(100, Math.max(0, n(backupAcceptancePct))) / 100;
  const backfillOffersNeeded = replacementsNeeded === 0 ? 0 : acceptanceRate ? Math.ceil(replacementsNeeded / acceptanceRate) : 0;
  const backups = Math.max(0, Math.floor(n(backupWorkers)));
  return {
    absenceRatePct: absenceRate * 100,
    expectedUnavailable,
    expectedPresent,
    replacementsNeeded,
    backfillOffersNeeded,
    backupShortfall: Math.max(0, backfillOffersNeeded - backups),
    coverageReady: replacementsNeeded === 0 || (acceptanceRate > 0 && backups >= backfillOffersNeeded),
  };
}
