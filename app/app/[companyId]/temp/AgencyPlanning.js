"use client";

import { useMemo, useState } from "react";
import { tempBillRateForMargin, tempConversionFeePlan, tempFillPlan, tempOrderQuote, tempPayrollFundingPlan } from "../../../../lib/temp-planning.mjs";

const inputStyle = { width: "100%", padding: 9, marginTop: 4 };
const money = (value) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(value || 0);

export default function AgencyPlanning() {
  const [quote, setQuote] = useState({ workers: 5, hoursPerWorker: 8, shifts: 10, payRate: 18, payrollBurdenPct: 20, billRate: 28, otherCost: 250 });
  const [rate, setRate] = useState({ payRate: 18, payrollBurdenPct: 20, otherCostPerHour: 1.5, targetMarginPct: 25 });
  const [fill, setFill] = useState({ workersRequested: 10, qualifiedAvailable: 16, acceptancePct: 80, showUpPct: 90 });
  const [funding, setFunding] = useState({ workers: 10, hoursPerWorkerWeek: 40, payRate: 18, payrollBurdenPct: 20, weeksUntilClientPayment: 4, cashReserve: 30000 });
  const [conversion, setConversion] = useState({ annualSalary: 52000, feePct: 15, creditAlreadyPaid: 0 });
  const q = useMemo(() => tempOrderQuote(quote), [quote]);
  const r = useMemo(() => tempBillRateForMargin(rate), [rate]);
  const f = useMemo(() => tempFillPlan(fill), [fill]);
  const p = useMemo(() => tempPayrollFundingPlan(funding), [funding]);
  const c = useMemo(() => tempConversionFeePlan(conversion), [conversion]);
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
  </section>;
}
