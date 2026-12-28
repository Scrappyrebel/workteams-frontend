"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { supabase } from "../../../lib/supabase";
import { useCompany } from "../../../lib/company-context";
import { planDisplayName } from "../../../lib/tiers";
import { roleLabel } from "../../../lib/roles";
import { chicagoToday, formatTime12h } from "../../../lib/dates";
import EmergencyButton from "../../../components/EmergencyButton";
import CompanyShiftProofSettings from "../../../components/CompanyShiftProofSettings";
import CompanyFeatureToggles from "../../../components/CompanyFeatureToggles";

export default function CompanyDashboard() {
  const { company, member, loading } = useCompany();
  if (loading) return <p>Loading…</p>;
  if (!company?.id || !member?.id) return <p role="alert">Company or team membership could not be verified.</p>;
  return <DashboardReadScope key={JSON.stringify([company.id, member.id, member.role, company.timezone])} company={company} member={member} />;
}

function DashboardReadScope({company, member}) {
  const [alerts, setAlerts] = useState(null);
  const [alertsLoading, setAlertsLoading] = useState(true);
  const [counts, setCounts] = useState(null);
  const [countsLoading, setCountsLoading] = useState(true);

  const isManager = member && (member.role === "owner" || member.role === "admin");

  useEffect(() => {
    if (!company || !member) return;
    let alive = true;
    setAlerts(null); setAlertsLoading(true);
    (async () => {
      try {
      const sb = supabase();
      const today = chicagoToday(company?.timezone);
      // Employees only see alerts about their own shifts; managers see all.
      const mineOnly = !(member && (member.role === "owner" || member.role === "admin"));
      let shiftQ = sb
        .from("shifts")
        .select("id, shift_date, start_time, member_id, company_members(display_name), locations(name)", {count:"exact"})
        .eq("company_id", company.id)
        .eq("shift_date", today);
      if (mineOnly) shiftQ = shiftQ.eq("member_id", member.id);
      const { data: shifts, count: shiftCount, error: shiftError } = await shiftQ;
      let alertEntryQ = sb
        .from("time_entries")
        .select("id, member_id, clock_in", {count:"exact"})
        .eq("company_id", company.id)
        .gte("clock_in", today + "T00:00:00");
      if (mineOnly) alertEntryQ = alertEntryQ.eq("member_id", member.id);
      const { data: entries, count: entryCount, error: entryError } = await alertEntryQ;
      if (shiftError || entryError || !Array.isArray(shifts) || !Array.isArray(entries) || shiftCount !== shifts.length || entryCount !== entries.length || new Set(shifts.map(s=>s.id)).size !== shifts.length || shifts.some(s=>!s.id || !s.member_id || s.shift_date !== today || !Number.isFinite(Date.parse(`${s.shift_date}T${s.start_time}`)) || (mineOnly && s.member_id !== member.id)) || new Set(entries.map(e=>e.id)).size !== entries.length || entries.some(e=>!e.id || !e.member_id || !Number.isFinite(Date.parse(e.clock_in)) || (mineOnly && e.member_id !== member.id))) throw new Error("Alerts unavailable");
      const clockedIn = new Set((entries || []).map((e) => e.member_id));
      const now = new Date();
      const found = [];
      for (const s of shifts || []) {
        const start = new Date(`${s.shift_date}T${s.start_time}`);
        const minsAgo = (now - start) / 60000;
        const name = s.company_members?.display_name || "Unassigned";
        const loc = s.locations?.name || "No location";
        if (!clockedIn.has(s.member_id) && minsAgo > 15) {
          found.push({ kind: "no-clockin", text: `${name} — no clock-in for the ${formatTime12h(s.start_time)} shift at ${loc}` });
        } else if (!clockedIn.has(s.member_id) && minsAgo <= 15 && minsAgo > -30) {
          found.push({ kind: "soon", text: `${name} — shift starting soon (${formatTime12h(s.start_time)}) at ${loc}` });
        }
      }
      if(alive) setAlerts(found);
      } catch { if(alive) setAlerts(null); } finally { if(alive) setAlertsLoading(false); }
    })();
    return () => {alive=false;};
  }, [company, member]);

  // Today's operational counts (display only — no pay is ever computed
  // here). Every figure comes straight from stored records:
  //  - Shifts today: shifts scheduled for today (company timezone).
  //  - Clocked in now (managers): people with an open time entry
  //    (clock_out is null — the same definition the clock-in gate uses).
  //  - Hours completed today: clocked-out entries that started today,
  //    summed exactly the way the Hour report sums them. A shift still
  //    on the clock has no end time yet, so it is counted under
  //    Clocked in now, never estimated into hours.
  //  - Pending requests: schedule_requests still waiting for a decision.
  //  - Open work orders: work orders not yet completed or cancelled.
  // Managers see company-wide figures; everyone else sees their own
  // (the same scoping Today's Alerts already uses). The requests and
  // work-order reads are tolerant: if a read fails, that card shows
  // "—" rather than a made-up zero.
  useEffect(() => {
    if (!company || !member) return;
    let alive=true;
    setCounts(null); setCountsLoading(true);
    (async () => {
      try {
      const sb = supabase();
      const today = chicagoToday(company?.timezone);
      const mgr = member.role === "owner" || member.role === "admin";

      let shiftQ = sb
        .from("shifts")
        .select("id", {count:"exact",head:true})
        .eq("company_id", company.id)
        .eq("shift_date", today);
      if (!mgr) shiftQ = shiftQ.eq("member_id", member.id);
      const shiftResult = await shiftQ;

      let entryQ = sb
        .from("time_entries")
        .select("id, member_id, clock_in, clock_out", {count:"exact"})
        .eq("company_id", company.id)
        .gte("clock_in", today + "T00:00:00");
      if (!mgr) entryQ = entryQ.eq("member_id", member.id);
      const entryResult = await entryQ;
      const entryRows=entryResult.data;
      let completedHours = null;
      if (!entryResult.error && Array.isArray(entryRows) && entryResult.count===entryRows.length && new Set(entryRows.map(e=>e.id)).size===entryRows.length && entryRows.every(e=>e.id && e.member_id && (mgr || e.member_id===member.id) && Number.isFinite(Date.parse(e.clock_in)) && (e.clock_out===null || (Number.isFinite(Date.parse(e.clock_out)) && Date.parse(e.clock_out)>=Date.parse(e.clock_in))))) {
        completedHours = 0;
        for (const e of entryRows) {
          if (e.clock_out) {
            completedHours += (new Date(e.clock_out) - new Date(e.clock_in)) / 3600000;
          }
        }
      }

      let clockedInNow = null;
      if (mgr) {
        const { data: openRows,count:openCount,error:openError } = await sb
          .from("time_entries")
          .select("id,member_id",{count:"exact"})
          .eq("company_id", company.id)
          .is("clock_out", null);
        if(!openError && Array.isArray(openRows)&&openRows.length===openCount&&openRows.every(e=>e.id&&e.member_id)&&new Set(openRows.map(e=>e.id)).size===openRows.length) clockedInNow = new Set(openRows.map(e=>e.member_id)).size;
      }

      let pendingRequests = null;
      let reqQ = sb
        .from("schedule_requests")
        .select("id", {count:"exact",head:true})
        .eq("company_id", company.id)
        .eq("status", "pending");
      if (!mgr) reqQ = reqQ.eq("member_id", member.id);
      const reqResult = await reqQ;
      if (!reqResult.error && Number.isSafeInteger(reqResult.count) && reqResult.count>=0) pendingRequests = reqResult.count;

      let openWorkOrders = null;
      let woQ = sb
        .from("work_orders")
        .select("id", {count:"exact",head:true})
        .eq("company_id", company.id)
        .in("status", ["open", "in_progress"]);
      if (!mgr) woQ = woQ.eq("assigned_to", member.id);
      const woResult = await woQ;
      if (!woResult.error && Number.isSafeInteger(woResult.count) && woResult.count>=0) openWorkOrders = woResult.count;

      if(alive) setCounts({
        shiftsToday: !shiftResult.error&&Number.isSafeInteger(shiftResult.count)&&shiftResult.count>=0 ? shiftResult.count : null,
        clockedInNow,
        completedHours,
        pendingRequests,
        openWorkOrders,
      });
      } catch {if(alive)setCounts({shiftsToday:null,clockedInNow:null,completedHours:null,pendingRequests:null,openWorkOrders:null});} finally {if(alive)setCountsLoading(false);}
    })();
    return()=>{alive=false;};
  }, [company, member]);

  return (
    <div>
      <div className="dashboard-header" style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        <div style={{ flex: 1, minWidth: 200 }}>
          <p className="eyebrow">DASHBOARD</p>
          <h2 style={{ fontSize: "1.8rem", margin: "4px 0" }}>{company.name}</h2>
          <p style={{ color: "var(--muted)" }}>
            {planDisplayName(company)} tier • You are {roleLabel(member.role)}.{" "}
            {isManager && <Link href={`/app/${company.id}/plans`} style={{ color: "var(--brand-deep)", fontWeight: 700 }}>Plans →</Link>}
          </p>
        </div>
        <EmergencyButton compact />
      </div>

      <section className="panel" style={{ padding: 20, marginBottom: 18 }}>
        <p className="eyebrow">{isManager ? "TODAY AT A GLANCE" : "YOUR DAY AT A GLANCE"}</p>
        {countsLoading || !counts ? (
          <p>Loading today&apos;s numbers…</p>
        ) : (
          <>
            <div className="portal-grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", gap: 12 }}>
              <Link className="portal-card" href={`/app/${company.id}/schedule`}
                    style={{ minHeight: 86, padding: 16 }}>
                <strong style={{ fontSize: "1.6rem" }}>{counts.shiftsToday ?? "—"}</strong>
                <p style={{ margin: "6px 0 0" }}>{isManager ? "Shifts today" : "My shifts today"} →</p>
              </Link>
              {isManager && (
                <Link className="portal-card" href={`/app/${company.id}/time`}
                      style={{ minHeight: 86, padding: 16 }}>
                  <strong style={{ fontSize: "1.6rem" }}>{counts.clockedInNow ?? "—"}</strong>
                  <p style={{ margin: "6px 0 0" }}>Clocked in now →</p>
                </Link>
              )}
              <Link className="portal-card" href={`/app/${company.id}/payroll`}
                    style={{ minHeight: 86, padding: 16 }}>
                <strong style={{ fontSize: "1.6rem" }}>{counts.completedHours == null ? "—" : counts.completedHours.toFixed(2)}</strong>
                <p style={{ margin: "6px 0 0" }}>{isManager ? "Hours completed today" : "My hours completed today"} →</p>
              </Link>
              <Link className="portal-card" href={`/app/${company.id}/schedule`}
                    style={{ minHeight: 86, padding: 16 }}>
                <strong style={{ fontSize: "1.6rem" }}>{counts.pendingRequests === null ? "—" : counts.pendingRequests}</strong>
                <p style={{ margin: "6px 0 0" }}>{isManager ? "Pending requests" : "My pending requests"} →</p>
              </Link>
              <Link className="portal-card" href={`/app/${company.id}/work-orders`}
                    style={{ minHeight: 86, padding: 16 }}>
                <strong style={{ fontSize: "1.6rem" }}>{counts.openWorkOrders === null ? "—" : counts.openWorkOrders}</strong>
                <p style={{ margin: "6px 0 0" }}>{isManager ? "Open work orders" : "My open work orders"} →</p>
              </Link>
            </div>
            <p style={{ color: "var(--muted)", fontSize: "0.86rem", marginBottom: 0 }}>
              A dash means the number could not be verified. Hours completed counts clocked-out shifts that started today — the same entries the Hour report sums. Shifts still on the clock are not counted in hours until they clock out.
            </p>
          </>
        )}
      </section>

      <section className="panel" style={{ padding: 20, marginBottom: 18 }}>
        <h3 style={{ margin: "0 0 12px" }}>Quick Access · Shift Essentials</h3>
        <div className="portal-grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 12 }}>
          <Link className="portal-card" href={`/app/${company.id}/time`}
                style={{ minHeight: 86, padding: 16 }}>
            <strong>⏰ Time Clock</strong>
            <p style={{ margin: "6px 0 0" }}>Clock in and out with GPS →</p>
          </Link>
          <Link className="portal-card" href={`/app/${company.id}/schedule`}
                style={{ minHeight: 86, padding: 16 }}>
            <strong>📅 Schedule</strong>
            <p style={{ margin: "6px 0 0" }}>Monday–Sunday calendar →</p>
          </Link>
          <Link className="portal-card" href={`/app/${company.id}/time#end-shift-proof`}
                style={{ minHeight: 86, padding: 16 }}>
            <strong>🎥 Shift Video</strong>
            <p style={{ margin: "6px 0 0" }}>Open recorder →</p>
          </Link>
          <Link className="portal-card" href={`/app/${company.id}/time#end-shift-proof`}
                style={{ minHeight: 86, padding: 16 }}>
            <strong>📖 Communication Book</strong>
            <p style={{ margin: "6px 0 0" }}>Take book photo →</p>
          </Link>
        </div>
        <p style={{ color: "var(--muted)", fontSize: "0.86rem", marginBottom: 0 }}>
          Video and book proof controls appear in Time Clock during an active shift.
        </p>
      </section>

      <section className="panel" style={{ padding: 22, marginBottom: 22 }}>
        <p className="eyebrow">TODAY'S ALERTS</p>
        {alertsLoading ? (
          <p>Checking shifts…</p>
        ) : alerts === null ? (<p role="alert">Alerts unavailable. Open Schedule and Time Clock to verify.</p>) : alerts.length === 0 ? (
          <p style={{ color: "var(--muted)" }}>No alerts returned by the current check. Verify individual shifts in Schedule and Time Clock.</p>
        ) : (
          <div style={{ display: "grid", gap: 8 }}>
            {alerts.map((a, i) => (
              <div
                key={i}
                style={{
                  background: a.kind === "no-clockin" ? "#fdecea" : "#fff4e5",
                  border: "1px solid var(--line)",
                  borderRadius: 12,
                  padding: "10px 14px",
                  fontWeight: 600,
                }}
              >
                {a.kind === "no-clockin" ? "⚠️ " : "⏰ "}
                {a.text}
              </div>
            ))}
          </div>
        )}
      </section>

      <p style={{ color: "var(--muted)", fontSize: "0.92rem", margin: "0 0 18px" }}>
        Everything else — Team, Messages, My Hours / Payroll, Bids and more — lives in the{" "}
        <strong style={{ color: "var(--brand-deep)" }}>☰ Menu</strong> at the very top of the page.
      </p>

      {isManager && <CompanyShiftProofSettings companyId={company.id} />}
      {isManager && <CompanyFeatureToggles bookApplicable={company.industry_key === "janitorial_cleaning"} companyId={company.id} initialFlags={{ videos: company.enable_shift_videos !== false, book: company.enable_comm_book !== false }} />}
    </div>
  );
}

