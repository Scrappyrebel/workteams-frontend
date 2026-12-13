"use client";

import { useMemo, useState } from "react";
import { tempBackfillPlan, tempBillRateForMargin, tempCollectionPlan, tempConversionFeePlan, tempDirectHirePlan, tempFillPlan, tempOrderQuote, tempOvertimeQuote, tempPayrollFundingPlan, tempRecruitingPlan, tempWorkerReadinessPlan } from "../../../../lib/temp-planning.mjs";

const inputStyle = { width: "100%", padding: 9, marginTop: 4 };
const money = (value) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(value || 0);

export default function AgencyPlanning() {
  const [quote, setQuote] = useState({ workers: 5, hoursPerWorker: 8, shifts: 10, payRate: 18, payrollBurdenPct: 20, billRate: 28, otherCost: 250 });
  const [rate, setRate] = useState({ payRate: 18, payrollBurdenPct: 20, otherCostPerHour: 1.5, targetMarginPct: 25 });
  const [fill, setFill] = useState({ workersRequested: 10, qualifiedAvailable: 16, acceptancePct: 80, showUpPct: 90 });
  const [funding, setFunding] = useState({ workers: 10, hoursPerWorkerWeek: 40, payRate: 18, payrollBurdenPct: 20, weeksUntilClientPayment: 4, cashReserve: 30000 });
  const [conversion, setConversion] = useState({ annualSalary: 52000, feePct: 15, creditAlreadyPaid: 0 });
  const [overtime, setOvertime] = useState({ regularHours: 40, overtimeHours: 10, payRate: 20, overtimePayMultiplier: 1.5, regularBillRate: 32, overtimeBillMultiplier: 1.5, payrollBurdenPct: 20 });
  const [recruiting, setRecruiting] = useState({ workersNeeded: 20, readyWorkers: 5, screeningPassPct: 60, offerAcceptancePct: 80, showUpPct: 90, reserveBufferPct: 10 });
  const [collections, setCollections] = useState({ invoiceAmount: 25000, expectedCollectionPct: 95, collectionDays: 30, weeklyLoadedPayroll: 6000, cashReserve: 10000 });
  const [directHire, setDirectHire] = useState({ annualSalary: 60000, placementFeePct: 20, recruitingCost: 2500, guaranteeDays: 90, guaranteeReservePct: 25, creditApplied: 0 });
  const [readiness, setReadiness] = useState({ workersNeeded: 20, readyWorkers: 6, applicationsAvailable: 40, screeningCapacityPerDay: 8, screeningPassPct: 60, onboardingPassPct: 80, daysUntilStart: 5 });
  const [backfill, setBackfill] = useState({ assignedWorkers: 20, minimumWorkers: 18, expectedNoShowPct: 5, expectedCalloutPct: 5, backupWorkers: 4, backupAcceptancePct: 75 });
  const q = useMemo(() => tempOrderQuote(quote), [quote]);
  const r = useMemo(() => tempBillRateForMargin(rate), [rate]);
  const f = useMemo(() => tempFillPlan(fill), [fill]);
  const p = useMemo(() => tempPayrollFundingPlan(funding), [funding]);
  const c = useMemo(() => tempConversionFeePlan(conversion), [conversion]);
  const o = useMemo(() => tempOvertimeQuote(overtime), [overtime]);
  const g = useMemo(() => tempRecruitingPlan(recruiting), [recruiting]);
  const a = useMemo(() => tempCollectionPlan(collections), [collections]);
  const d = useMemo(() => tempDirectHirePlan(directHire), [directHire]);
  const w = useMemo(() => tempWorkerReadinessPlan(readiness), [readiness]);
  const b = useMemo(() => tempBackfillPlan(backfill), [backfill]);
  const change = (set) => (event) => set((old) => ({ ...old, [event.target.name]: event.target.value }));
  const fields = (values, set, list) => <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(170px,1fr))", gap: 10 }}>{list.map(([name, label]) => <label key={name}>{label}<input style={inputStyle} type="number" min="0" step="0.01" name={name} value={values[name]} onChange={change(set)} /></label>)}</div>;
  const cards = (list) => <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(150px,1fr))", gap: 10, marginTop: 14 }}>{list.map(([label, value]) => <div className="card" style={{ padding: 12 }} key={label}><strong>{value}</strong><div style={{ color: "var(--muted)", fontSize: 13 }}>{label}</div></div>)}</div>;

  return <section className="panel" style={{ padding: 24, marginTop: 16 }}>
    <h2 style={{ marginTop: 0 }}>Agency planning</h2>
    <p style={{ color: "var(--muted)" }}>Planning worksheets only. They do not dispatch workers, change pay, invoice clients or alter saved records.</p>
    <h3>Order profitability</h3>
    {fields(quote, setQuote, [["workers","Workers"],["hoursPerWorker","Hours per worker/shift"],["shifts","Number of shifts"],["payRate","Hourly pay rate"],["payrollBurdenPct","Payroll burden %"],["billRate","Customer bill rate"],["otherCost","Other order cost"]])}
    {cards([["Total hours",q.totalHours.toFixed(2)],["Wages",money(q.wages)],["Loaded cost",money(q.cost)],["Revenue",money(q.revenue)],["Gross profit",money(q.profit)],["Gross margin",`${q.marginPct.toFixed(1)}%`]])}
    <h3 style={{ marginTop: 24 }}>Bill rate for target margin</h3>
    {fields(rate, setRate, [["payRate","Hourly pay rate"],["payrollBurdenPct","Payroll burden %"],["otherCostPerHour","Other cost/hour"],["targetMarginPct","Target margin %"]])}
    {cards([["Loaded hourly cost",money(r.costPerHour)],["Suggested bill rate",money(r.billRate)]])}
    <h3 style={{ marginTop: 24 }}>Fill and offer coverage</h3>
    {fields(fill, setFill, [["workersRequested","Workers requested"],["qualifiedAvailable","Qualified workers available"],["acceptancePct","Expected acceptance %"],["showUpPct","Expected show-up %"]])}
    {cards([["Expected yield",`${f.yieldRatePct.toFixed(1)}%`],["Offers needed",f.offersNeeded],["Qualified available",f.available],["Offer shortfall",f.shortfall]])}
    <p style={{ fontWeight: 800, color: f.coverageReady ? "#167348" : "#b91c1c" }}>{f.coverageReady ? "The entered qualified pool covers the planned offers." : "The entered qualified pool does not cover the planned offers."}</p>
    <h3 style={{ marginTop: 24 }}>Payroll funding runway</h3>
    <p style={{ color: "var(--muted)" }}>Estimate the cash needed to fund wages and employer burden while waiting for the client to pay. This is a planning estimate, not a payroll record.</p>
    {fields(funding, setFunding, [["workers","Workers"],["hoursPerWorkerWeek","Hours per worker/week"],["payRate","Hourly pay rate"],["payrollBurdenPct","Payroll burden %"],["weeksUntilClientPayment","Weeks until client payment"],["cashReserve","Available payroll reserve"]])}
    {cards([["Weekly hours",p.weeklyHours.toFixed(2)],["Weekly wages",money(p.weeklyWages)],["Weekly loaded funding",money(p.weeklyFunding)],["Funding through collection",money(p.requiredFunding)],["Funding gap",money(p.fundingGap)],["Reserve remaining",money(p.reserveRemaining)]])}
    <h3 style={{ marginTop: 24 }}>Temp-to-hire conversion fee</h3>
    {fields(conversion, setConversion, [["annualSalary","Annual starting salary"],["feePct","Conversion fee %"],["creditAlreadyPaid","Approved credit already paid"]])}
    {cards([["Gross conversion fee",money(c.grossFee)],["Credit applied",money(c.creditApplied)],["Balance due",money(c.balanceDue)]])}
    <h3 style={{ marginTop: 24 }}>Overtime order review</h3>
    <p style={{ color: "var(--muted)" }}>Separate regular and overtime economics before confirming the client rate. Confirm applicable wage rules before issuing a rate confirmation.</p>
    {fields(overtime, setOvertime, [["regularHours","Regular hours"],["overtimeHours","Overtime hours"],["payRate","Regular pay rate"],["overtimePayMultiplier","Overtime pay multiplier"],["regularBillRate","Regular bill rate"],["overtimeBillMultiplier","Overtime bill multiplier"],["payrollBurdenPct","Payroll burden %"]])}
    {cards([["Regular wages",money(o.regularWages)],["Overtime wages",money(o.overtimeWages)],["Loaded cost",money(o.cost)],["Revenue",money(o.revenue)],["Gross profit",money(o.profit)],["Gross margin",`${o.marginPct.toFixed(1)}%`]])}
    <h3 style={{ marginTop: 24 }}>Recruiting funnel</h3>
    <p style={{ color: "var(--muted)" }}>Estimate the applicant volume needed to cover the requested headcount and a backup reserve.</p>
    {fields(recruiting, setRecruiting, [["workersNeeded","Workers needed"],["readyWorkers","Qualified workers ready"],["screeningPassPct","Screening pass %"],["offerAcceptancePct","Offer acceptance %"],["showUpPct","Expected show-up %"],["reserveBufferPct","Backup reserve %"]])}
    {cards([["Backup workers",g.reserve],["Total staffing target",g.totalTarget],["Worker gap",g.workerGap],["Expected applicant yield",`${g.yieldRatePct.toFixed(1)}%`],["Applicants needed",g.applicantsNeeded]])}
    <p style={{ fontWeight: 800, color: g.ready ? "#167348" : "#b91c1c" }}>{g.ready ? "The entered ready pool covers the staffing target." : "Recruiting is still needed to cover the staffing target."}</p>
    <h3 style={{ marginTop: 24 }}>Collections and payroll exposure</h3>
    <p style={{ color: "var(--muted)" }}>Stress-test expected invoice collections against loaded payroll due before the customer pays. This worksheet does not change invoices, collections or payroll records.</p>
    {fields(collections, setCollections, [["invoiceAmount","Invoice amount"],["expectedCollectionPct","Expected collection %"],["collectionDays","Expected days to collect"],["weeklyLoadedPayroll","Weekly loaded payroll"],["cashReserve","Available cash reserve"]])}
    {cards([["Expected cash collected",money(a.expectedCash)],["Uncollected risk",money(a.uncollectedRisk)],["Payroll through collection",money(a.payrollThroughCollection)],["Funding gap",money(a.fundingGap)],["Cash remaining",money(a.cashRemaining)]])}
    <p style={{ fontWeight: 800, color: a.fundingGap === 0 ? "#167348" : "#b91c1c" }}>{a.fundingGap === 0 ? "Expected collections and reserve cover payroll through collection." : "Additional funding is needed before the expected collection date."}</p>
    <h3 style={{ marginTop: 24 }}>Direct-hire placement economics</h3>
    <p style={{ color: "var(--muted)" }}>Plan a direct-hire fee, recruiting cost and guarantee reserve before issuing the client agreement.</p>
    {fields(directHire, setDirectHire, [["annualSalary","Annual starting salary"],["placementFeePct","Placement fee %"],["recruitingCost","Recruiting cost"],["guaranteeDays","Replacement guarantee days"],["guaranteeReservePct","Guarantee reserve %"],["creditApplied","Approved credit"]])}
    {cards([["Gross placement fee",money(d.grossFee)],["Credit applied",money(d.creditApplied)],["Net fee",money(d.netFee)],["Guarantee reserve",money(d.guaranteeReserve)],["Recognized revenue",money(d.recognizedRevenue)],["Projected profit",money(d.projectedProfit)],["Guarantee period",`${d.guaranteeDays} days`]])}
    <h3 style={{ marginTop: 24 }}>Applicant screening and worker readiness</h3>
    <p style={{ color: "var(--muted)" }}>Compare the applicant pool and daily screening capacity with the number of workers who must be ready by the start date.</p>
    {fields(readiness, setReadiness, [["workersNeeded","Workers needed by start"],["readyWorkers","Workers already ready"],["applicationsAvailable","Applications available"],["screeningCapacityPerDay","Screenings per day"],["screeningPassPct","Screening pass %"],["onboardingPassPct","Onboarding completion %"],["daysUntilStart","Days until start"]])}
    {cards([["Worker gap",w.workerGap],["Expected applicant yield",`${w.yieldRatePct.toFixed(1)}%`],["Applications needed",w.applicationsNeeded],["Screening capacity",w.screeningCapacity],["Applications processable",w.processableApplications],["Expected newly ready",w.expectedNewReady],["Projected ready",w.projectedReady],["Readiness gap",w.readinessGap]])}
    <p style={{ fontWeight: 800, color: w.readyByStart ? "#167348" : "#b91c1c" }}>{w.readyByStart ? "The entered applicant pool and screening capacity cover the start-date requirement." : `The plan is short ${w.readinessGap} ready worker${w.readinessGap === 1 ? "" : "s"} by the start date.`}</p>
    {(w.applicationGap > 0 || w.screeningCapacityGap > 0) && <p style={{ color: "#b91c1c" }}>Application gap: {w.applicationGap}. Screening-capacity gap: {w.screeningCapacityGap}.</p>}
    <h3 style={{ marginTop: 24 }}>Replacement and backfill coverage</h3>
    <p style={{ color: "var(--muted)" }}>Estimate same-assignment replacement offers from expected no-shows and callouts. This worksheet does not send offers or change assignments.</p>
    {fields(backfill, setBackfill, [["assignedWorkers","Workers assigned"],["minimumWorkers","Minimum workers required"],["expectedNoShowPct","Expected no-show %"],["expectedCalloutPct","Expected callout %"],["backupWorkers","Qualified backups ready"],["backupAcceptancePct","Backup acceptance %"]])}
    {cards([["Expected unavailable",b.expectedUnavailable],["Expected present",b.expectedPresent],["Replacements needed",b.replacementsNeeded],["Backfill offers needed",b.backfillOffersNeeded],["Backup shortfall",b.backupShortfall]])}
    <p style={{ fontWeight: 800, color: b.coverageReady ? "#167348" : "#b91c1c" }}>{b.coverageReady ? "The entered backup pool covers the expected backfill offers." : "The backup pool does not cover the expected backfill offers."}</p>
  </section>;
}
