"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useCompany } from "../../../../lib/company-context";
import { JANITORIAL_LAUNCH_CHECKLIST, JANITORIAL_SCOPE_LIBRARY, JANITORIAL_SITE_TYPES, JANITORIAL_WORKFLOWS, janitorialAccountReview, janitorialEstimate, janitorialProductionPlan, janitorialSupplyPlan } from "../../../../lib/janitorial-operations.mjs";

const money = (value) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(value || 0);
const field = { display: "grid", gap: 5, fontWeight: 700 };
const input = { border: "1px solid var(--line)", borderRadius: 10, padding: "10px 12px", font: "inherit", width: "100%" };

export default function JanitorialOperationsPage() {
  const { company, member, loading } = useCompany();
  const [estimate, setEstimate] = useState({ visitsPerMonth: 20, crewHoursPerVisit: 3, hourlyWage: 18, laborBurdenPct: 18, monthlySupplies: 175, monthlyEquipment: 50, monthlyOther: 0, overheadPct: 12, targetMarginPct: 25 });
  const [supply, setSupply] = useState({ occupants: 50, workdays: 22, unitsPerPersonPerDay: 0.12, packageSize: 80, onHand: 40 });
  const [production, setProduction] = useState({ cleanableSqFt: 12000, productionRate: 3500, workers: 2, visitsPerMonth: 20, setupMinutes: 20 });
  const [review, setReview] = useState({ monthlyPrice: 2400, plannedHours: 60, actualHours: 66, loadedLaborRate: 22, plannedSupplies: 175, actualSupplies: 210, otherActualCost: 75, targetMarginPct: 25 });
  const [checked, setChecked] = useState({});
  const result = useMemo(() => janitorialEstimate(estimate), [estimate]);
  const supplyResult = useMemo(() => janitorialSupplyPlan(supply), [supply]);
  const productionResult = useMemo(() => janitorialProductionPlan(production), [production]);
  const reviewResult = useMemo(() => janitorialAccountReview(review), [review]);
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
      <div className="portal-grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 10, marginTop: 18 }}>
        {[['Labor-hours per visit',productionResult.laborHoursPerVisit.toFixed(2)],['Crew elapsed hours',productionResult.elapsedHoursPerVisit.toFixed(2)],['Monthly labor-hours',productionResult.monthlyLaborHours.toFixed(2)],['Effective production rate',`${Math.round(productionResult.squareFeetPerLaborHour).toLocaleString()} sq. ft.`]].map(([label,value]) => <div className="portal-card" style={{ padding: 14 }} key={label}><strong style={{ fontSize: "1.25rem" }}>{value}</strong><p style={{ margin: "5px 0 0" }}>{label}</p></div>)}
      </div>
    </section>

    <section className="panel" style={{ padding: 20, marginBottom: 18 }}>
      <h3 style={{ marginTop: 0 }}>Monthly bid planner</h3>
      <p style={{ color: "var(--muted)" }}>Estimate the price needed to cover labor, burden, supplies, equipment, overhead and the target gross margin. Review actual rules and costs before sending a bid.</p>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 12 }}>
        {[['visitsPerMonth','Visits per month'],['crewHoursPerVisit','Crew-hours per visit'],['hourlyWage','Average hourly wage'],['laborBurdenPct','Labor burden %'],['monthlySupplies','Monthly supplies'],['monthlyEquipment','Monthly equipment'],['monthlyOther','Other monthly cost'],['overheadPct','Overhead %'],['targetMarginPct','Target gross margin %']].map(([name,label]) => <label style={field} key={name}>{label}<input style={input} name={name} type="number" min="0" step="0.01" value={estimate[name]} onChange={change(setEstimate)} /></label>)}
      </div>
      <div className="portal-grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 10, marginTop: 18 }}>
        {[['Monthly hours',result.monthlyHours.toFixed(2)],['Total monthly cost',money(result.totalCost)],['Recommended monthly price',money(result.recommendedPrice)],['Price per visit',money(result.pricePerVisit)],['Revenue per crew-hour',money(result.effectiveHourlyPrice)],['Projected gross profit',money(result.grossProfit)]].map(([label,value]) => <div className="portal-card" style={{ padding: 14 }} key={label}><strong style={{ fontSize: "1.25rem" }}>{value}</strong><p style={{ margin: "5px 0 0" }}>{label}</p></div>)}
      </div>
    </section>

    <section className="panel" style={{ padding: 20, marginBottom: 18 }}>
      <h3 style={{ marginTop: 0 }}>Account and renewal review</h3>
      <p style={{ color: "var(--muted)" }}>Compare the plan with actual labor and supply use before renewing or changing price. Confirm figures against saved time, invoice and purchasing records.</p>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 12 }}>
        {[['monthlyPrice','Current monthly price'],['plannedHours','Planned labor-hours'],['actualHours','Actual labor-hours'],['loadedLaborRate','Loaded labor cost/hour'],['plannedSupplies','Planned supplies'],['actualSupplies','Actual supplies'],['otherActualCost','Other actual cost'],['targetMarginPct','Target margin %']].map(([name,label]) => <label style={field} key={name}>{label}<input style={input} name={name} type="number" min="0" step="0.01" value={review[name]} onChange={change(setReview)} /></label>)}
      </div>
      <div className="portal-grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 10, marginTop: 18 }}>
        {[['Hour variance',`${reviewResult.hourVariance.toFixed(2)} (${reviewResult.hourVariancePct.toFixed(1)}%)`],['Supply variance',money(reviewResult.supplyVariance)],['Actual monthly cost',money(reviewResult.actualCost)],['Actual gross profit',money(reviewResult.actualProfit)],['Actual margin',`${reviewResult.actualMarginPct.toFixed(1)}%`],['Price for target margin',money(reviewResult.renewalPrice)]].map(([label,value]) => <div className="portal-card" style={{ padding: 14 }} key={label}><strong style={{ fontSize: "1.2rem" }}>{value}</strong><p style={{ margin: "5px 0 0" }}>{label}</p></div>)}
      </div>
    </section>

    <section className="panel" style={{ padding: 20, marginBottom: 18 }}>
      <h3 style={{ marginTop: 0 }}>Consumable package planner</h3>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 12 }}>
        {[['occupants','People served'],['workdays','Service or workdays'],['unitsPerPersonPerDay','Units per person per day'],['packageSize','Units per package'],['onHand','Units already on hand']].map(([name,label]) => <label style={field} key={name}>{label}<input style={input} name={name} type="number" min="0" step="0.01" value={supply[name]} onChange={change(setSupply)} /></label>)}
      </div>
      <p style={{ fontWeight: 800, marginBottom: 0 }}>Plan for {supplyResult.needed.toFixed(2)} units; order {supplyResult.packages} package{supplyResult.packages === 1 ? "" : "s"} after subtracting on-hand stock.</p>
    </section>

    <section className="panel" style={{ padding: 20, marginBottom: 18 }}>
      <h3 style={{ marginTop: 0 }}>New-site launch review</h3>
      <label style={{ ...field, maxWidth: 430, marginBottom: 16 }}>Site type<select style={input} defaultValue=""><option value="">Choose a site type</option>{JANITORIAL_SITE_TYPES.map((type) => <option key={type}>{type}</option>)}</select></label>
      <div style={{ display: "grid", gap: 9 }}>{JANITORIAL_LAUNCH_CHECKLIST.map((item, index) => <label key={item} style={{ display: "flex", gap: 10, alignItems: "flex-start", padding: 10, border: "1px solid var(--line)", borderRadius: 10 }}><input type="checkbox" checked={!!checked[index]} onChange={() => setChecked((old) => ({ ...old, [index]: !old[index] }))} /> <span>{item}</span></label>)}</div>
      <p style={{ fontWeight: 800 }}>{Object.values(checked).filter(Boolean).length} of {JANITORIAL_LAUNCH_CHECKLIST.length} reviewed</p>
    </section>
  </div>;
}
