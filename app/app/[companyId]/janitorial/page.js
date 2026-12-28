"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useCompany } from "../../../../lib/company-context";
import { JANITORIAL_LAUNCH_CHECKLIST, JANITORIAL_SCOPE_LIBRARY, JANITORIAL_SITE_TYPES, JANITORIAL_WORKFLOWS, validatedJanitorialPlan } from "../../../../lib/janitorial-operations.mjs";

const money = (value) => value === null ? "Not applicable" : new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(value);
const percent = value => value === null ? "Not applicable" : `${value.toFixed(1)}%`;
const planError = plan => <p role="alert" style={{color:"#b91c1c",fontWeight:700}}>{plan.error}</p>;
const field = { display: "grid", gap: 5, fontWeight: 700 };
const input = { border: "1px solid var(--line)", borderRadius: 10, padding: "10px 12px", font: "inherit", width: "100%" };

export default function JanitorialOperationsPage() {
  const { company, member, loading } = useCompany();
  const [estimate, setEstimate] = useState({ visitsPerMonth: 20, crewHoursPerVisit: 3, hourlyWage: 18, laborBurdenPct: 18, monthlySupplies: 175, monthlyEquipment: 50, monthlyOther: 0, overheadPct: 12, targetMarginPct: 25 });
  const [supply, setSupply] = useState({ occupants: 50, workdays: 22, unitsPerPersonPerDay: 0.12, packageSize: 80, onHand: 40 });
  const [production, setProduction] = useState({ cleanableSqFt: 12000, productionRate: 3500, workers: 2, visitsPerMonth: 20, setupMinutes: 20 });
  const [review, setReview] = useState({ monthlyPrice: 2400, plannedHours: 60, actualHours: 66, loadedLaborRate: 22, plannedSupplies: 175, actualSupplies: 210, otherActualCost: 75, targetMarginPct: 25 });
  const [periodic, setPeriodic] = useState({ jobsPerYear: 4, laborHoursPerJob: 8, loadedLaborRate: 22, materialsPerJob: 60, equipmentPerJob: 40, targetMarginPct: 25 });
  const [capacity, setCapacity] = useState({ workers: 4, paidHoursPerWorkerWeek: 30, nonServicePct: 20, contractedHoursPerWeek: 76 });
  const [checked, setChecked] = useState({});
  const estimatePlan = useMemo(() => validatedJanitorialPlan("estimate", estimate), [estimate]);
  const result = estimatePlan.value;
  const supplyPlan = useMemo(() => validatedJanitorialPlan("supply", supply), [supply]);
  const supplyResult = supplyPlan.value;
  const productionPlan = useMemo(() => validatedJanitorialPlan("production", production), [production]);
  const productionResult = productionPlan.value;
  const reviewPlan = useMemo(() => validatedJanitorialPlan("review", review), [review]);
  const reviewResult = reviewPlan.value;
  const periodicPlan = useMemo(() => validatedJanitorialPlan("periodic", periodic), [periodic]);
  const periodicResult = periodicPlan.value;
  const capacityPlan = useMemo(() => validatedJanitorialPlan("capacity", capacity), [capacity]);
  const capacityResult = capacityPlan.value;
  const change = (setter) => (event) => setter((current) => ({ ...current, [event.target.name]: event.target.value }));

  if (loading || !company) return <p>Loading…</p>;
  if (!member || !["owner", "admin"].includes(member.role)) return <section className="panel" style={{ padding: 22 }}><h2>Janitorial Operations</h2><p>Manager access is required.</p></section>;

  return <div>
    <p className="eyebrow">JANITORIAL OPERATIONS</p>
    <h2 style={{ marginTop: 4 }}>Run the cleaning business from lead to renewal</h2>
    <p style={{ color: "var(--muted)", maxWidth: 820 }}>Planning tools for commercial janitorial work. Saved customer records continue to live in their existing secured WorkTeams sections; these calculators are planning worksheets and do not change contracts, payroll or time records.</p>

    <section className="panel" style={{ padding: 20, marginBottom: 18 }}>
      <h3 style={{ marginTop: 0 }}>Operating workflow</h3>
      <div className="portal-grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(230px, 1fr))", gap: 12 }}>
        {JANITORIAL_WORKFLOWS.map((item, index) => <article className="portal-card" key={item.key} style={{ padding: 16 }}>
          <p className="eyebrow">{String(index + 1).padStart(2, "0")}</p><h4 style={{ margin: "4px 0 8px" }}>{item.title}</h4><p>{item.description}</p>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>{item.links.map((route) => <Link key={route} href={`/app/${company.id}/${route}`} style={{ fontWeight: 800 }}>{route.replaceAll("-", " ")} →</Link>)}</div>
        </article>)}
      </div>
    </section>

    <section className="panel" style={{ padding: 20, marginBottom: 18 }}>
      <h3 style={{ marginTop: 0 }}>Scope and frequency builder</h3>
      <p style={{ color: "var(--muted)" }}>Use this library during the walkthrough, then put only the agreed tasks, frequencies and exclusions into the customer bid and contract.</p>
      <div style={{ overflowX: "auto" }}><table style={{ width: "100%", borderCollapse: "collapse" }}><thead><tr><th style={{ textAlign: "left", padding: 10 }}>Area</th><th style={{ textAlign: "left", padding: 10 }}>Typical scope</th><th style={{ textAlign: "left", padding: 10 }}>Starting frequency</th></tr></thead><tbody>{JANITORIAL_SCOPE_LIBRARY.map((row) => <tr key={row.area} style={{ borderTop: "1px solid var(--line)" }}><td style={{ padding: 10, fontWeight: 800 }}>{row.area}</td><td style={{ padding: 10 }}>{row.tasks}</td><td style={{ padding: 10 }}>{row.commonFrequency}</td></tr>)}</tbody></table></div>
    </section>

    <section className="panel" style={{ padding: 20, marginBottom: 18 }}>
      <h3 style={{ marginTop: 0 }}>Production-time planner</h3>
      <p style={{ color: "var(--muted)" }}>Turn measured cleanable area into labor-hours. Adjust the planning rate for density, floor type and the agreed scope.</p>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 12 }}>
        {[['cleanableSqFt','Cleanable square feet'],['productionRate','Sq. ft. per labor-hour'],['workers','Workers assigned'],['visitsPerMonth','Visits per month'],['setupMinutes','Setup minutes per visit']].map(([name,label]) => <label style={field} key={name}>{label}<input style={input} name={name} type="number" min="0" step="0.01" value={production[name]} onChange={change(setProduction)} /></label>)}
      </div>
      {productionPlan.error ? planError(productionPlan) : <><div className="portal-grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 10, marginTop: 18 }}>
        {[['Labor-hours per visit',productionResult.laborHoursPerVisit.toFixed(2)],['Crew elapsed hours',productionResult.elapsedHoursPerVisit.toFixed(2)],['Monthly labor-hours',productionResult.monthlyLaborHours.toFixed(2)],['Effective production rate',productionResult.squareFeetPerLaborHour===null?"Not applicable":`${Math.round(productionResult.squareFeetPerLaborHour).toLocaleString()} sq. ft.`]].map(([label,value]) => <div className="portal-card" style={{ padding: 14 }} key={label}><strong style={{ fontSize: "1.25rem" }}>{value}</strong><p style={{ margin: "5px 0 0" }}>{label}</p></div>)}
      </div></>}
    </section>

    <section className="panel" style={{ padding: 20, marginBottom: 18 }}>
      <h3 style={{ marginTop: 0 }}>Monthly bid planner</h3>
      <p style={{ color: "var(--muted)" }}>Estimate the price needed to cover labor, burden, supplies, equipment, overhead and the target gross margin. Review actual rules and costs before sending a bid.</p>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 12 }}>
        {[['visitsPerMonth','Visits per month'],['crewHoursPerVisit','Crew-hours per visit'],['hourlyWage','Average hourly wage'],['laborBurdenPct','Labor burden %'],['monthlySupplies','Monthly supplies'],['monthlyEquipment','Monthly equipment'],['monthlyOther','Other monthly cost'],['overheadPct','Overhead %'],['targetMarginPct','Target gross margin %']].map(([name,label]) => <label style={field} key={name}>{label}<input style={input} name={name} type="number" min="0" step="0.01" value={estimate[name]} onChange={change(setEstimate)} /></label>)}
      </div>
      {estimatePlan.error ? planError(estimatePlan) : <><div className="portal-grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 10, marginTop: 18 }}>
        {[['Monthly hours',result.monthlyHours.toFixed(2)],['Total monthly cost',money(result.totalCost)],['Recommended monthly price',money(result.recommendedPrice)],['Price per visit',money(result.pricePerVisit)],['Revenue per crew-hour',money(result.effectiveHourlyPrice)],['Projected gross profit',money(result.grossProfit)]].map(([label,value]) => <div className="portal-card" style={{ padding: 14 }} key={label}><strong style={{ fontSize: "1.25rem" }}>{value}</strong><p style={{ margin: "5px 0 0" }}>{label}</p></div>)}
      </div></>}
    </section>

    <section className="panel" style={{ padding: 20, marginBottom: 18 }}>
      <h3 style={{ marginTop: 0 }}>Account and renewal review</h3>
      <p style={{ color: "var(--muted)" }}>Compare the plan with actual labor and supply use before renewing or changing price. Confirm figures against saved time, invoice and purchasing records.</p>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 12 }}>
        {[['monthlyPrice','Current monthly price'],['plannedHours','Planned labor-hours'],['actualHours','Actual labor-hours'],['loadedLaborRate','Loaded labor cost/hour'],['plannedSupplies','Planned supplies'],['actualSupplies','Actual supplies'],['otherActualCost','Other actual cost'],['targetMarginPct','Target margin %']].map(([name,label]) => <label style={field} key={name}>{label}<input style={input} name={name} type="number" min="0" step="0.01" value={review[name]} onChange={change(setReview)} /></label>)}
      </div>
      {reviewPlan.error ? planError(reviewPlan) : <><div className="portal-grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 10, marginTop: 18 }}>
        {[['Hour variance',`${reviewResult.hourVariance.toFixed(2)} (${percent(reviewResult.hourVariancePct)})`],['Supply variance',money(reviewResult.supplyVariance)],['Actual monthly cost',money(reviewResult.actualCost)],['Actual gross profit',money(reviewResult.actualProfit)],['Actual margin',percent(reviewResult.actualMarginPct)],['Price for target margin',money(reviewResult.renewalPrice)]].map(([label,value]) => <div className="portal-card" style={{ padding: 14 }} key={label}><strong style={{ fontSize: "1.2rem" }}>{value}</strong><p style={{ margin: "5px 0 0" }}>{label}</p></div>)}
      </div></>}
    </section>

    <section className="panel" style={{ padding: 20, marginBottom: 18 }}>
      <h3 style={{ marginTop: 0 }}>Consumable package planner</h3>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 12 }}>
        {[['occupants','People served'],['workdays','Service or workdays'],['unitsPerPersonPerDay','Units per person per day'],['packageSize','Units per package'],['onHand','Units already on hand']].map(([name,label]) => <label style={field} key={name}>{label}<input style={input} name={name} type="number" min="0" step="0.01" value={supply[name]} onChange={change(setSupply)} /></label>)}
      </div>
      {supplyPlan.error ? planError(supplyPlan) : <><p style={{ fontWeight: 800, marginBottom: 0 }}>Plan for {supplyResult.needed.toFixed(2)} units; order {supplyResult.packages} package{supplyResult.packages === 1 ? "" : "s"} after subtracting on-hand stock.</p><p style={{color:"var(--muted)", marginBottom:0}}>Package count uses the full entered precision; the unit total is displayed to two decimal places.</p></>}
    </section>

    <section className="panel" style={{ padding: 20, marginBottom: 18 }}>
      <h3 style={{ marginTop: 0 }}>Periodic-service reserve</h3>
      <p style={{ color: "var(--muted)" }}>Price scheduled detail work separately or reserve its monthly share inside a recurring agreement so quarterly and annual work is not performed for free.</p>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 12 }}>
        {[['jobsPerYear','Jobs per year'],['laborHoursPerJob','Labor-hours per job'],['loadedLaborRate','Loaded labor cost/hour'],['materialsPerJob','Materials per job'],['equipmentPerJob','Equipment per job'],['targetMarginPct','Target margin %']].map(([name,label]) => <label style={field} key={name}>{label}<input style={input} name={name} type="number" min="0" step="0.01" value={periodic[name]} onChange={change(setPeriodic)} /></label>)}
      </div>
      {periodicPlan.error ? planError(periodicPlan) : <><div className="portal-grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: 10, marginTop: 18 }}>
        {[['Cost per job',money(periodicResult.costPerJob)],['Price per job',money(periodicResult.pricePerJob)],['Annual quoted value',money(periodicResult.annualPrice)],['Monthly agreement reserve',money(periodicResult.monthlyReserve)]].map(([label,value]) => <div className="portal-card" style={{ padding: 14 }} key={label}><strong style={{ fontSize: "1.2rem" }}>{value}</strong><p style={{ margin: "5px 0 0" }}>{label}</p></div>)}
      </div></>}
    </section>

    <section className="panel" style={{ padding: 20, marginBottom: 18 }}>
      <h3 style={{ marginTop: 0 }}>Crew capacity planner</h3>
      <p style={{ color: "var(--muted)" }}>Check whether the current team has room for another account after allowing for paid training, travel, setup and other non-service time. Additional visits use full entered precision; displayed hours are rounded to two decimals.</p>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 12 }}>
        {[['workers','Available workers'],['paidHoursPerWorkerWeek','Paid hours per worker/week'],['nonServicePct','Non-service time %'],['contractedHoursPerWeek','Hours already contracted/week']].map(([name,label]) => <label style={field} key={name}>{label}<input style={input} name={name} type="number" min="0" step="0.01" value={capacity[name]} onChange={change(setCapacity)} /></label>)}
      </div>
      {capacityPlan.error ? planError(capacityPlan) : <><div className="portal-grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: 10, marginTop: 18 }}>
        {[['Service capacity/week',`${capacityResult.availableServiceHours.toFixed(2)} hours`],['Hours remaining',`${capacityResult.remainingHours.toFixed(2)} hours`],['Utilization',percent(capacityResult.utilizationPct)],['Additional 5-hour visits',capacityResult.additionalFiveHourVisits]].map(([label,value]) => <div className="portal-card" style={{ padding: 14 }} key={label}><strong style={{ fontSize: "1.2rem", color: capacityResult.remainingHours < 0 && label === 'Hours remaining' ? '#b91c1c' : 'inherit' }}>{value}</strong><p style={{ margin: "5px 0 0" }}>{label}</p></div>)}
      </div>
      {capacityResult.remainingHours < 0 ? <p style={{ color: "#b91c1c", fontWeight: 800 }}>Current contracted work exceeds the entered service capacity. Review staffing or scope before adding work.</p> : null}</>}
    </section>

    <section className="panel" style={{ padding: 20, marginBottom: 18 }}>
      <h3 style={{ marginTop: 0 }}>New-site launch review</h3>
      <label style={{ ...field, maxWidth: 430, marginBottom: 16 }}>Site type<select style={input} defaultValue=""><option value="">Choose a site type</option>{JANITORIAL_SITE_TYPES.map((type) => <option key={type}>{type}</option>)}</select></label>
      <div style={{ display: "grid", gap: 9 }}>{JANITORIAL_LAUNCH_CHECKLIST.map((item, index) => <label key={item} style={{ display: "flex", gap: 10, alignItems: "flex-start", padding: 10, border: "1px solid var(--line)", borderRadius: 10 }}><input type="checkbox" checked={!!checked[index]} onChange={() => setChecked((old) => ({ ...old, [index]: !old[index] }))} /> <span>{item}</span></label>)}</div>
      <p style={{ fontWeight: 800 }}>{Object.values(checked).filter(Boolean).length} of {JANITORIAL_LAUNCH_CHECKLIST.length} reviewed</p>
    </section>
  </div>;
}
