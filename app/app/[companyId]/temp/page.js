"use client";

import { useContext, useEffect, useRef, useState } from "react";
import Link from "next/link";
import styles from "./agency.module.css";
import { supabase } from "../../../../lib/supabase";
import { CompanyContext } from "../../../../lib/company-context";
import { clearLastPath } from "../../../../lib/last-path";
import AgencyReview from "./AgencyReview";
import Playbook from "./Playbook";
import TempAgencyConstructionNotice from "../../../../components/TempAgencyConstructionNotice";
import { ClientsTab, OffersTab } from "./Intake";
import { RateConfirmations } from "./RateConfirmations";
import { InvoiceFromRequest } from "./InvoiceFromRequest";
import { WorkerOnboarding } from "./WorkerOnboarding";
import { AdverseActions } from "./AdverseActions";
import { SafetyRecords } from "./SafetyRecords";
import { CredentialAlerts } from "./CredentialAlerts";
import { TempReports } from "./TempReports";
import StatePricing from "./StatePricing";
import Walkthroughs from "./Walkthroughs";
import SkillsTests from "./SkillsTests";
import AgencyPlanning from "./AgencyPlanning";
import { tempDispatchReadiness } from "../../../../lib/temp-dispatch-readiness.mjs";
import { tempOrderReadiness } from "../../../../lib/temp-order-readiness.mjs";
import { tempConversionReadiness, tempDirectHireReadiness } from "../../../../lib/temp-hire-readiness.mjs";
import {
  isTestTag,
  testRecordsFromSkills,
  testRecordsFromTableRows,
  mergeTestRecords,
  laneGateStatus,
} from "../../../../lib/temp-tests";

const TABS = [
  { key: "requests", label: "Job Requests" },
  { key: "temps", label: "Temp Pool" },
  { key: "offers", label: "Shift Offers" },
  { key: "clients", label: "Clients" },
  { key: "walkthroughs", label: "Sales Walkthroughs" },
  { key: "planning", label: "Agency Planning" },
  { key: "hire", label: "Temp-to-Hire" },
  { key: "playbook", label: "📖 Playbook" },
  { key: "settings", label: "Agency Settings" },
];

const STAFFING_LANES = [
  { key: "cleaning", label: "Cleaning / Janitorial" },
  { key: "office", label: "Office / Administrative" },
  { key: "manufacturing", label: "Manufacturing / Industrial" },
  { key: "hospitality", label: "Hospitality / Events" },
  { key: "general_labor", label: "General Labor" },
];
const LANE_LABELS = Object.fromEntries(STAFFING_LANES.map((l) => [l.key, l.label]));
const ENGAGEMENT_LABELS = { temp: "Temp", temp_to_hire: "Temp-to-hire", direct_hire: "Direct hire" };

const STATUS_LABELS = {
  pending: "New",
  quoted: "Quoted",
  paid: "Paid",
  assigned: "Staffed",
  in_progress: "In Progress",
  completed: "Done",
  cancelled: "Cancelled",
};

// The temp agency is switched OFF (Wendy's ruling, 2026-11-30):
// it stays under construction and nobody can get into the module
// until she releases it after her own go-through. While this is
// false the page loads no module data and shows the
// under-construction notice and nothing else — managers and
// temps alike. Temp Pay is a separate page and is NOT switched
// off by this flag: what temps are owed on finished jobs stays
// reachable. To reopen the agency, set this to true (and update
// scripts/check-temp-agency-off.mjs in the same pass).
const TEMP_AGENCY_OPEN = false;

export default function TempDashboard() {
  // Hold every entry path, even when the selected company is not an
  // agency or its agency-status lookup would fail. Do not mount the
  // dashboard (and therefore do not load offers or enablement data).
  if (!TEMP_AGENCY_OPEN) {
    return (
      <main className="site-shell">
        <section className="panel" style={{ padding: 30 }}>
          <TempAgencyConstructionNotice />
        </section>
      </main>
    );
  }
  return <OpenTempDashboard />;
}

function OpenTempDashboard() {
  const { company, member } = useContext(CompanyContext) || {};
  const [tab, setTab] = useState("requests");
  const [isAgency, setIsAgency] = useState(null);
  const [requests, setRequests] = useState([]);
  const [apps, setApps] = useState([]);
  const [appQuery, setAppQuery] = useState("");
  const [savingApplication, setSavingApplication] = useState(false);
  const [cfg, setCfg] = useState(null);
  const [msg, setMsg] = useState("");
  // Load-failure state (D-WT-54): the dashboard reads used to
  // destructure only { data }, so a failed read rendered as
  // "No requests yet" / empty tabs — fake-empty on the
  // dispatch board. A failed load is not an empty board.
  const [loadError, setLoadError] = useState("");

  const isManager = member && ["owner", "admin", "manager"].includes(member.role);

  useEffect(() => {
    if (!company?.id) return;
    (async () => {
      const sb = supabase();
      const { data: session } = await sb.auth.getSession();
      const token = session?.session?.access_token;
      const r = await fetch(`/api/temp/agency?companyId=${company.id}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      const j = await r.json();
      setIsAgency(!!j.isAgency);
      if (j.isAgency && TEMP_AGENCY_OPEN) { loadAll(); loadConversions(); }
    })();
  }, [company?.id]);

  async function loadAll() {
    const sb = supabase();
    const [{ data: rq, error: rqErr }, { data: ap, error: apErr }, { data: cf, error: cfErr }] = await Promise.all([
      sb.from("temp_job_requests").select("*").eq("company_id", company.id).order("created_at", { ascending: false }).limit(100),
      sb.from("temp_applications").select("*").eq("company_id", company.id).order("created_at", { ascending: false }).limit(200),
      sb.from("temp_agency_config").select("*").eq("company_id", company.id).maybeSingle(),
    ]);
    setRequests(rq || []);
    setApps(ap || []);
    setCfg(cf || null);
    if (rqErr || apErr || cfErr) {
      setLoadError("We couldn't load the temp board just now. A failed load is not an empty board — reload before dispatching anyone.");
    } else {
      setLoadError("");
    }
    // Skill tags (tolerant: table arrives with migration 046).
    try {
      const { data: sk, error: skErr } = await sb.from("temp_member_skills").select("*").eq("company_id", company.id).limit(500);
      setSkills(skErr ? [] : (sk || []));
    } catch {
      setSkills([]);
    }
    // Skills-test records (migration 096): the table is the system of
    // record; pre-table results ride the skill tags above and are
    // merged at read time (see testRecordsFor). Tolerant like the
    // skills read — a failed read must not fake-empty the board.
    try {
      const { data: tr, error: trErr } = await sb.from("temp_test_records").select("*").eq("company_id", company.id).order("created_at", { ascending: true }).limit(1000);
      setTestRows(trErr ? [] : (tr || []));
    } catch {
      setTestRows([]);
    }
    // Assignments for this company's requests (profiles + dispatch view).
    const ids = (rq || []).map((r) => r.id);
    if (ids.length > 0) {
      const { data: asg, error: asgErr } = await sb.from("temp_assignments").select("*").in("job_request_id", ids).limit(500);
      setAssignments(asg || []);
      if (asgErr) {
        setLoadError("We couldn't load current assignments just now. A failed load is not an empty board — reload before dispatching anyone.");
      }
    } else {
      setAssignments([]);
    }
  }

  async function setRequestStatus(id, status) {
    const { error } = await supabase().from("temp_job_requests").update({ status }).eq("id", id);
    setMsg(error ? "Update failed: " + error.message : "Updated.");
    if (!error) loadAll();
  }

  const [assigning, setAssigning] = useState({});
  const [hireTrack, setHireTrack] = useState({});
  const [conversions, setConversions] = useState([]);
  const [conversionFee, setConversionFee] = useState({});
  // Batch 1: temp profiles, skill tags, per-assignment pay.
  const [skills, setSkills] = useState([]);
  // Skills-test records from temp_test_records (migration 096).
  const [testRows, setTestRows] = useState([]);
  const [newSkill, setNewSkill] = useState({});
  const [assignments, setAssignments] = useState([]);
  const [expandedTemp, setExpandedTemp] = useState(null);
  const [payRate, setPayRate] = useState({});
  // Batch 2: backfill picker.
  const [replacing, setReplacing] = useState({});
  const [poolLane, setPoolLane] = useState("all");

  async function loadConversions() {
    const { data } = await supabase()
      .from("temp_hire_conversions")
      .select("*")
      .eq("company_id", company.id)
      .order("eligible_date", { ascending: true })
      .limit(100);
    setConversions(data || []);
  }

  async function markConverted(id) {
    const conversion = conversions.find((c) => c.id === id);
    const entered = conversionFee[id];
    const feeCents = entered === undefined || entered === "" ? Number(conversion?.conversion_fee_cents) || 0 : Math.round((Number(entered) || 0) * 100);
    const readiness = tempConversionReadiness({ ...conversion, conversion_fee_cents: feeCents });
    if (!readiness.canConvert) {
      setMsg(`Can't record this hire yet: ${readiness.blockers.join("; ")}.`);
      return;
    }
    const { error } = await supabase()
      .from("temp_hire_conversions")
      .update({ status: "converted", converted_at: new Date().toISOString(), conversion_fee_cents: feeCents })
      .eq("id", id);
    setMsg(error ? "Update failed: " + error.message : "Marked as hired by client.");
    if (!error) loadConversions();
  }

  // ---------- Batch 1: profiles, skills, per-assignment pay ----------
  async function enableTemp() {
    const { error } = await supabase()
      .from("temp_agency_config")
      .insert({ company_id: company.id, enabled: true });
    if (error) {
      setMsg("Enable failed: " + error.message);
      return;
    }
    setIsAgency(true);
    setMsg("Temp staffing enabled for this company.");
    loadAll();
  }

  function skillsFor(memberId) {
    return skills.filter((s) => s.member_id === memberId);
  }

  // One temp's test records across both storages: legacy tag-encoded
  // results in temp_member_skills plus the temp_test_records table
  // (migration 096). Merged with latest created_at winning per test,
  // so results recorded before the table landed still count.
  function testRecordsFor(memberId) {
    return mergeTestRecords(
      testRecordsFromSkills(skillsFor(memberId)),
      testRecordsFromTableRows(testRows.filter((r) => r.member_id === memberId))
    );
  }

  async function addSkill(memberId) {
    const skill = (newSkill[memberId] || "").trim().toLowerCase();
    if (!skill || !memberId) return;
    if (isTestTag(skill)) {
      setMsg("That name is reserved for skills-test records — record results in the Skills Tests panel on the temp's profile.");
      return;
    }
    const { error } = await supabase().from("temp_member_skills").insert({
      company_id: company.id,
      member_id: memberId,
      skill,
    });
    if (error) {
      setMsg("Add skill failed: " + error.message);
      return;
    }
    setNewSkill({ ...newSkill, [memberId]: "" });
    const { data } = await supabase().from("temp_member_skills").select("*").eq("company_id", company.id).limit(500);
    setSkills(data || []);
  }

  async function removeSkill(id) {
    const { error } = await supabase().from("temp_member_skills").delete().eq("id", id);
    if (error) {
      setMsg("Remove failed: " + error.message);
    } else {
      setSkills(skills.filter((s) => s.id !== id));
    }
  }

  function assignmentsFor(memberId) {
    return assignments.filter((a) => a.member_id === memberId);
  }

  function requestFor(jobId) {
    return requests.find((r) => r.id === jobId);
  }

  function fmtPay(cents) {
    return cents == null ? "" : ` · $${(cents / 100).toFixed(2)}/hr`;
  }

  // ---------- Batch 2: backfill ----------
  async function markNoShow(assignmentId) {
    if (!window.confirm("Mark this temp as a no-show?")) return;
    const { error } = await supabase()
      .from("temp_assignments")
      .update({ status: "no_show" })
      .eq("id", assignmentId);
    setMsg(error ? "Update failed: " + error.message : "Marked as no-show. Pick a replacement below.");
    if (!error) loadAll();
  }

  async function assignTemp(jobId, appId, payCents = null) {
    const request = requests.find((r) => r.id === jobId) || {};
    const orderReadiness = tempOrderReadiness(request);
    if (!orderReadiness.ready) {
      setMsg(`Can't assign this order yet: ${orderReadiness.blockers.join("; ")}. Complete the client request and pricing before dispatch.`);
      return;
    }
    const app = apps.find((a) => a.id === appId);
    if (!app?.member_id) {
      setMsg("Temp needs an approved team invite first.");
      return;
    }
    // Test-to-place gate (2026-11-07): a temp is assignable to a lane
    // only when that lane's required tests are passed on their file.
    const reqLane = requests.find((r) => r.id === jobId)?.staffing_type || "cleaning";
    const gate = laneGateStatus(testRecordsFor(app.member_id), reqLane);
    const readiness = tempDispatchReadiness({ application: app, request, laneGate: gate });
    if (!readiness.ready) {
      setMsg(`Can't assign ${app.full_name}: missing required tests or readiness items — ${readiness.blockers.join("; ")}. Review the worker profile before dispatch.`);
      return;
    }
    const days = parseInt(hireTrack[jobId] || "90", 10);
    const eligible = new Date();
    eligible.setDate(eligible.getDate() + days);
    // Per-assignment pay: explicit override (backfill keeps the old rate),
    // otherwise the box input, otherwise the company default.
    let cents = payCents;
    if (cents == null) {
      const entered = payRate[jobId];
      const rate = (entered === undefined || entered === "")
        ? parseFloat(cfg?.temp_hourly_pay ?? 20) || 20
        : parseFloat(entered) || 0;
      cents = Math.round(rate * 100);
    }
    const { error } = await supabase().from("temp_assignments").insert({
      job_request_id: jobId,
      member_id: app.member_id,
      status: "offered",
      pay_rate_cents: cents,
      hire_track_days: days,
      hire_eligible_date: eligible.toISOString().slice(0, 10),
    });
    if (error) {
      setMsg("Assign failed: " + error.message);
    } else {
      // Create the temp-to-hire clock.
      await supabase().from("temp_hire_conversions").insert({
        company_id: company.id,
        member_id: app.member_id,
        client_name: requests.find((r) => r.id === jobId)?.customer_name || "",
        first_work_date: new Date().toISOString().slice(0, 10),
        hire_track_days: days,
        eligible_date: eligible.toISOString().slice(0, 10),
        status: "cooling",
      });
      setRequestStatus(jobId, "assigned");
      setMsg(`Assigned ${app.full_name}. Temp-to-hire eligible after ${days} days.`);
    }
  }

  async function setAppStatus(app, status) {
    if (savingApplication || loadError || app.company_id !== company.id) return;
    setSavingApplication(true);
    setMsg("");
    const sb = supabase();

    try {
      const patch = { status };
      // Wendy's D1 ruling (2026-11-16): approving an application also
      // records the background check as "clear" — the two stay coupled.
      if (status === "approved") patch.bg_check_status = "clear";
      if (status === "approved" && !app.member_id) {
        const email = app.email.trim().toLowerCase();
        const existing = await sb.from("company_members").select("id, role")
          .eq("company_id", company.id).eq("email", email).maybeSingle();
        if (existing.error) throw existing.error;
        if (existing.data && existing.data.role !== "employee") {
          throw new Error("This email is already used by a non-employee account in this company.");
        }

        if (existing.data) {
          patch.member_id = existing.data.id;
        } else {
          const { data, error } = await sb.from("company_members").insert({
            company_id: company.id,
            user_id: null,
            email,
            display_name: app.full_name,
            role: "employee",
          }).select("id").single();
          if (error) throw error;
          patch.member_id = data.id;
        }
      }
      const { data, error } = await sb.from("temp_applications").update(patch)
        .eq("company_id", company.id).eq("id", app.id).eq("status", "applied").select("id").single();
      if (error) throw error;
      if (!data) throw new Error("The application changed. Reload and review its current status.");
      setMsg(status === "approved"
        ? "Approved and linked to the employee roster. Share the WorkTeams sign-in instructions with the worker."
        : "Application rejected.");
      await loadAll();
    } catch (error) {
      setMsg("Could not complete the application update: " + error.message);
    } finally {
      setSavingApplication(false);
    }
  }

  async function saveCfg(e) {
    e.preventDefault();
    const parsedRates = {};
    for (const [k, v] of Object.entries(cfg.service_rates || {})) {
      if (v !== "" && v != null) parsedRates[k] = parseFloat(v) || 0;
    }
    const base = {
      base_hourly_rate: parseFloat(cfg.base_hourly_rate) || 35,
      temp_hourly_pay: parseFloat(cfg.temp_hourly_pay) || 20,
      conversion_fee: parseFloat(cfg.conversion_fee) || 0,
      updated_at: new Date().toISOString(),
    };
    // Try with per-service rates + staffing lanes; fall back if migrations haven't run yet.
    const full = { ...base, service_rates: parsedRates };
    if (cfg.staffing_types) full.staffing_types = cfg.staffing_types;
    let { error } = await supabase()
      .from("temp_agency_config")
      .update(full)
      .eq("company_id", company.id);
    if (error && /service_rates|staffing_types/i.test(error.message)) {
      ({ error } = await supabase()
        .from("temp_agency_config")
        .update(base)
        .eq("company_id", company.id));
    }
    setMsg(error ? "Save failed: " + error.message : "Settings saved.");
  }

  if (isAgency === null) {
    return (
      <main className="site-shell"><section className="panel" style={{ padding: 30 }}>Loading…</section></main>
    );
  }
  if (!isManager) {
    return <TempOffersView key={company.id} companyId={company.id} />;
  }
  if (!isAgency) {
    return (
      <main className="site-shell">
        <section className="panel" style={{ padding: 30 }}>
          <h2>Temp staffing isn't enabled for this company</h2>
          <p style={{ color: "var(--muted)" }}>
            Turn it on to get job requests, the temp pool, per-assignment pay, and dispatch here.
            You can enable it for both your cleaning company and your staffing company — each keeps its own rates.
          </p>
          <button className="btn-primary" style={{ padding: "10px 20px", marginTop: 12 }} onClick={enableTemp}>
            Enable temp staffing
          </button>
          {msg && <p style={{ color: "var(--muted)", fontSize: 14 }}>{msg}</p>}
        </section>
      </main>
    );
  }

  const pendingApps = apps.filter((a) => a.status === "applied");
  const approvedTemps = apps.filter((a) => a.status === "approved");
  const query = appQuery.trim().toLowerCase();
  const matchesWorker = (worker) => !query || [worker.full_name, worker.email, worker.phone]
    .some((value) => value?.toLowerCase().includes(query));
  const visiblePending = pendingApps.filter(matchesWorker);
  const visibleTemps = approvedTemps.filter((worker) => matchesWorker(worker)
    && (poolLane === "all" || (worker.staffing_types || ["cleaning"]).includes(poolLane)));
  const teamHref = `/app/${company.id}/team`;

  return (
    <main className="site-shell">
      <section className="panel" style={{ padding: 24 }}>
        <TempAgencyConstructionNotice />
        <p className="kicker">Temp Staffing</p>
        <h1 style={{ marginTop: 4 }}>Agency dashboard</h1>
        {!loadError && <AgencyReview key={company.id} company={company.id} requests={requests} assignments={assignments}/>}
        <div className={styles.workerActions}>
          <span className={styles.companyScope}>Company: {company.name}</span>
          <Link className={styles.control} href="/app" onClick={clearLastPath}>Switch company</Link>
        </div>
        <p style={{ marginTop: 8, fontSize: 14 }}>
          <a href="temp-pay" style={{ color: "var(--brand-deep)", fontWeight: 700 }}>
            💵 Temp pay owed →
          </a>{" "}
          <span style={{ color: "var(--muted)" }}>what each temp is owed on completed jobs</span>
        </p>
        <nav className={styles.tabs} aria-label="Agency sections" tabIndex={0}>
          {TABS.map((t) => (
            <button
              key={t.key}
              onClick={() => setTab(t.key)}
              type="button"
              className={styles.control}
              aria-pressed={tab === t.key}
            >
              {t.label}
              {t.key === "requests" && requests.filter((r) => r.status === "pending").length > 0 && (
                <span> ({requests.filter((r) => r.status === "pending").length})</span>
              )}
              {t.key === "temps" && pendingApps.length > 0 && <span> ({pendingApps.length})</span>}
            </button>
          ))}
        </nav>
        <div className={styles.workerActions}>
          <button type="button" className={styles.control} onClick={() => setTab("temps")}>
            Find workers
          </button>
          {["owner", "admin"].includes(member.role) && (
            <Link className={styles.control} href={`${teamHref}#invite-team-member`}>Invite an employee</Link>
          )}
        </div>
        {msg && <p role="status" style={{ color: "var(--muted)", fontSize: 14 }}>{msg}</p>}
        {loadError && (
          <p role="alert" style={{ color: "#b3261e", fontWeight: 600, fontSize: 14, marginTop: 8 }}>{loadError}</p>
        )}
      </section>

      {tab === "requests" && (
        <section className="panel" style={{ padding: 24, marginTop: 16 }}>
          <h2 style={{ marginTop: 0 }}>Job requests</h2>
          {!loadError && requests.length === 0 && <p style={{ color: "var(--muted)" }}>No requests yet.</p>}
          {requests.map((r) => {
            const orderReadiness = tempOrderReadiness(r);
            const reqAsg = assignments.filter((a) => a.job_request_id === r.id);
            const assignedIds = new Set(reqAsg.map((a) => a.member_id));
            const reqLane = r.staffing_type || "cleaning";
            // Multi-type matching: lane overlap first, then skill hints.
            const laneMatched = approvedTemps.filter(
              (t) => t.member_id && !assignedIds.has(t.member_id) &&
                ((t.staffing_types || ["cleaning"]).includes(reqLane))
            );
            const laneOthers = approvedTemps.filter(
              (t) => t.member_id && !assignedIds.has(t.member_id) &&
                !((t.staffing_types || ["cleaning"]).includes(reqLane))
            );
            const availableTemps = [...laneMatched, ...laneOthers];
            const needsBackfill = reqAsg.some((a) => a.status === "no_show" || a.status === "declined");
            return (
            <div key={r.id} className="card" style={{ padding: 16, marginBottom: 12 }}>
              <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
                <strong>{r.service_type.replace(/_/g, " ")}</strong>
                <span className="badge">{STATUS_LABELS[r.status] || r.status}</span>
              </div>
              <div style={{ fontSize: 14, color: "var(--muted)", marginTop: 6 }}>
                <span className="badge">{LANE_LABELS[r.staffing_type] || r.staffing_type || "Cleaning / Janitorial"}</span>{" "}
                <span className="badge">{ENGAGEMENT_LABELS[r.engagement_type] || "Temp"}</span>
                <br />
                {r.cleaners_needed} temp(s) × {r.hours_requested} hr · {r.customer_name}{r.customer_email ? ` · ${r.customer_email}` : ""}
                <br />
                {r.site_address} {r.job_date ? `· ${r.job_date}` : ""}
                {r.shift_start ? ` · ${String(r.shift_start).slice(0, 5)}–${String(r.shift_end || "").slice(0, 5)}` : ""}
                {r.recurring_days?.length ? <><br />Recurring: {r.recurring_days.join(", ")}{r.recurring_until ? ` until ${r.recurring_until}` : ""}</> : null}
                {r.on_site_contact_name ? <><br />On-site: {r.on_site_contact_name}{r.on_site_contact_phone ? ` (${r.on_site_contact_phone})` : ""}</> : null}
                {r.bill_rate_confirmed ? <><br />Rate confirmed: ${Number(r.bill_rate_confirmed).toFixed(2)}/hr</> : null}
                {r.quoted_cents ? <><br />Quoted: ${(r.quoted_cents / 100).toFixed(2)}</> : null}
                {r.hours_confirmed != null ? <><br />✅ Client confirmed {r.hours_confirmed} hr</> : null}
              </div>
              {r.job_details && <p style={{ fontSize: 14 }}>{r.job_details}</p>}
              <div style={{ marginTop: 10, padding: 10, background: "var(--panel-2, #f6f7fb)", borderRadius: 8, fontSize: 13 }}>
                <strong style={{ color: orderReadiness.ready ? "#167348" : "#b91c1c" }}>
                  Order readiness: {orderReadiness.ready ? "ready for dispatch" : "HOLD"}
                </strong>
                <span style={{ color: "var(--muted)" }}> · Pricing basis: {orderReadiness.pricingBasis}</span>
                {!orderReadiness.ready && <div style={{ color: "#b91c1c", marginTop: 4 }}>Complete: {orderReadiness.blockers.join("; ")}.</div>}
                {orderReadiness.warnings.length > 0 && <div style={{ color: "var(--warn, #9a6700)", marginTop: 4 }}>Review: {orderReadiness.warnings.join("; ")}.</div>}
              </div>
              {!loadError && r.company_id === company.id && assignments.length < 500 && orderReadiness.ready && r.engagement_type !== "direct_hire" && !["cancelled", "completed"].includes(r.status) && (
                <details style={{ marginTop: 10, padding: 10, border: "1px solid var(--border, #e5e7eb)", borderRadius: 8 }}>
                  <summary>Customer coverage preview — internal draft</summary>
                  <p>Order: {r.id} · {r.customer_name}</p>
                  <p>Requested: {r.cleaners_needed} · Accepted: {new Set(reqAsg.filter(a => a.status === "accepted" && a.member_id).map(a => a.member_id)).size}</p>
                  <p>Not yet confirmed: {Math.max(0, Number(r.cleaners_needed) - new Set(reqAsg.filter(a => a.status === "accepted" && a.member_id).map(a => a.member_id)).size)}</p>
                  <p style={{ fontSize: 13 }}>Accepted assignment count only. Verify current coverage, access, safety, time zone and customer-approved details before issuing any confirmation. Nothing is sent from this preview.</p>
                </details>
              )}
              <RateConfirmations companyId={company.id} request={r} />
              <InvoiceFromRequest companyId={company.id} request={r} assignments={reqAsg} />
              <SafetyRecords companyId={company.id} request={r} assignments={reqAsg} nameFor={(mid) => apps.find((x) => x.member_id === mid)?.full_name || "Temp"} />
              {(r.status === "paid" || r.status === "assigned") && approvedTemps.length > 0 && (
                <div style={{ marginTop: 10, padding: 10, background: "var(--panel-2, #f6f7fb)", borderRadius: 8 }}>
                  <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 6 }}>Assign a temp</div>
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                    <select
                      value={assigning[r.id] || ""}
                      onChange={(e) => setAssigning({ ...assigning, [r.id]: e.target.value })}
                      style={{ padding: 8, flex: 1, minWidth: 160 }}
                    >
                      <option value="">Choose temp…</option>
                      {availableTemps.map((t) => {
                        const sk = skillsFor(t.member_id).filter((s) => !isTestTag(s.skill)).map((s) => s.skill).join(", ");
                        const crossLane = !((t.staffing_types || ["cleaning"]).includes(reqLane));
                        const readiness = tempDispatchReadiness({ application: t, request: r, laneGate: laneGateStatus(testRecordsFor(t.member_id), reqLane) });
                        return (
                          <option key={t.id} value={t.id}>
                            {t.full_name}{sk ? ` (${sk})` : ""}{crossLane ? " — other lane" : ""}{readiness.ready ? " — ready" : " — HOLD"}
                          </option>
                        );
                      })}
                    </select>
                    <label style={{ fontSize: 13, display: "flex", alignItems: "center", gap: 4 }}>
                      Pay $/hr
                      <input
                        type="number" step="0.01" min="0"
                        value={payRate[r.id] ?? cfg?.temp_hourly_pay ?? 20}
                        onChange={(e) => setPayRate({ ...payRate, [r.id]: e.target.value })}
                        style={{ padding: 8, width: 84 }}
                        title="Pay rate for this assignment (blank = company default)"
                      />
                    </label>
                    <select
                      value={hireTrack[r.id] || "90"}
                      onChange={(e) => setHireTrack({ ...hireTrack, [r.id]: e.target.value })}
                      style={{ padding: 8 }}
                      title="Temp-to-hire track"
                    >
                      <option value="90">Hire after 90 days</option>
                      <option value="180">Hire after 6 months</option>
                    </select>
                    <button
                      className="btn-primary"
                      style={{ padding: "8px 16px" }}
                      disabled={!assigning[r.id] || !orderReadiness.ready}
                      onClick={() => assignTemp(r.id, assigning[r.id])}
                    >
                      Assign
                    </button>
                  </div>
                </div>
              )}
              {reqAsg.length > 0 && (
                <div style={{ marginTop: 10, padding: 10, background: "var(--panel-2, #f6f7fb)", borderRadius: 8 }}>
                  <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 6 }}>Assigned temps</div>
                  {reqAsg.map((a) => {
                    const ta = apps.find((x) => x.member_id === a.member_id);
                    const actionable = ["offered", "accepted", "in_progress"].includes(a.status);
                    return (
                      <div key={a.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, padding: "4px 0", fontSize: 13 }}>
                        <span>• {ta?.full_name || "Temp"} — {a.status}{fmtPay(a.pay_rate_cents)}</span>
                        {actionable && (
                          <button className="btn-ghost" style={{ padding: "4px 10px", fontSize: 12 }} onClick={() => markNoShow(a.id)}>
                            No-show
                          </button>
                        )}
                      </div>
                    );
                  })}
                  {needsBackfill && (
                    <div style={{ marginTop: 8, paddingTop: 8, borderTop: "1px solid var(--border, #e5e7eb)" }}>
                      <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 6 }}>Backfill — send a replacement fast</div>
                      {availableTemps.length === 0 ? (
                        <div style={{ fontSize: 13, color: "var(--muted)" }}>No other approved temps available.</div>
                      ) : (
                        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                          <select
                            value={replacing[r.id] || ""}
                            onChange={(e) => setReplacing({ ...replacing, [r.id]: e.target.value })}
                            style={{ padding: 8, flex: 1, minWidth: 160 }}
                          >
                            <option value="">Choose replacement…</option>
                            {availableTemps.map((t) => {
                              const sk = skillsFor(t.member_id).filter((s) => !isTestTag(s.skill)).map((s) => s.skill).join(", ");
                              const readiness = tempDispatchReadiness({ application: t, request: r, laneGate: laneGateStatus(testRecordsFor(t.member_id), reqLane) });
                              return <option key={t.id} value={t.id}>{t.full_name}{sk ? ` (${sk})` : ""}{readiness.ready ? " — ready" : " — HOLD"}</option>;
                            })}
                          </select>
                          <button
                            className="btn-primary"
                            style={{ padding: "8px 16px" }}
                            disabled={!replacing[r.id] || !orderReadiness.ready}
                            onClick={() => {
                              const ns = reqAsg.find((a) => a.status === "no_show" || a.status === "declined");
                              assignTemp(r.id, replacing[r.id], ns?.pay_rate_cents ?? null);
                              setReplacing({ ...replacing, [r.id]: "" });
                            }}
                          >
                            Send replacement
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
              <div style={{ display: "flex", gap: 8, marginTop: 8, flexWrap: "wrap" }}>
                {["paid", "assigned", "in_progress", "completed", "cancelled"].map((s) => (
                  <button key={s} className="btn-ghost" style={{ padding: "6px 12px", fontSize: 13 }}
                    onClick={() => setRequestStatus(r.id, s)} disabled={r.status === s}>
                    {STATUS_LABELS[s]}
                  </button>
                ))}
              </div>
            </div>
            );
          })}
        </section>
      )}

      {tab === "temps" && (
        <section className="panel" style={{ padding: 24, marginTop: 16 }}>
          <h2 style={{ marginTop: 0 }}>Recruit and find workers</h2>
          <div className={styles.workerActions}>
            <a className={styles.control} href={`/temp/apply?agency=${encodeURIComponent(company.id)}`}>
              Open worker application
            </a>
            <Link className={styles.control} href={`${teamHref}#team-roster`}>Open employee roster</Link>
          </div>
          <p className={styles.help}>Share the worker application link with a candidate to bring them into this agency’s Temp Pool.</p>
          <CredentialAlerts apps={apps} recordsFor={testRecordsFor} />
          <label className={styles.search}>
            Search applicants and approved temps
            <input type="search" value={appQuery} onChange={(e) => setAppQuery(e.target.value)}
              placeholder="Name, email or phone" />
          </label>
          {!loadError && apps.length >= 200 && (
            <p className={styles.help}>Search covers the 200 most recently submitted applications.</p>
          )}
          <h3>Applications ({pendingApps.length} pending)</h3>
          {!loadError && !visiblePending.length && (
            <p className={styles.help}>{query ? "No pending applicants match your search." : "No pending applications."}</p>
          )}
          {visiblePending.map((a) => (
            <div key={a.id} className="card" style={{ padding: 16, marginBottom: 12 }}>
              <strong>{a.full_name}</strong>
              <div style={{ fontSize: 14, color: "var(--muted)" }}>
                {a.email} {a.phone ? `· ${a.phone}` : ""}
                <br />
                Background check: {a.bg_check_status}
                {a.bg_check_consent ? " (consent on file)" : " (NO CONSENT)"}
                {a.experience ? <><br />Experience: {a.experience.slice(0, 200)}</> : null}
                {a.availability ? <><br />Availability: {a.availability.slice(0, 200)}</> : null}
              </div>
              <div className={styles.workerActions}>
                <button type="button" className={styles.control} disabled={savingApplication || !!loadError}
                  onClick={() => setAppStatus(a, "approved")}>Approve and add to roster</button>
                <button type="button" className={styles.control} disabled={savingApplication || !!loadError}
                  onClick={() => setAppStatus(a, "rejected")}>Reject</button>
              </div>
            </div>
          ))}
          <h3 style={{ marginTop: 24 }}>Approved temps ({approvedTemps.length})</h3>
          <p style={{ color: "var(--muted)", fontSize: 13 }}>Tap a temp to see their profile, skill tags, and past assignments.</p>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", margin: "8px 0 12px" }}>
            {[{ key: "all", label: "All lanes" }, ...STAFFING_LANES].map((l) => (
              <button key={l.key} onClick={() => setPoolLane(l.key)}
                className={poolLane === l.key ? "btn-primary" : "btn-ghost"}
                style={{ padding: "5px 12px", fontSize: 12 }}>
                {l.label}
              </button>
            ))}
          </div>
          {!loadError && !visibleTemps.length && (
            <p className={styles.help}>{query || poolLane !== "all" ? "No approved temps match these filters." : "No approved temps yet."}</p>
          )}
          {visibleTemps.map((a) => {
            const sk = skillsFor(a.member_id).filter((s) => !isTestTag(s.skill));
            const hist = assignmentsFor(a.member_id);
            const open = expandedTemp === a.id;
            const laneReadiness = (a.staffing_types || ["cleaning"]).map((lane) => ({ lane, result: tempDispatchReadiness({ application: a, laneGate: laneGateStatus(testRecordsFor(a.member_id), lane) }) }));
            const readyLanes = laneReadiness.filter((x) => x.result.ready);
            const baseWarnings = [...new Set(laneReadiness.flatMap((x) => x.result.warnings))];
            return (
              <div key={a.id} className="card" style={{ padding: 12, marginBottom: 8, fontSize: 14 }}>
                <button type="button" className={styles.profileToggle} aria-expanded={open}
                  onClick={() => setExpandedTemp(open ? null : a.id)}
                >
                  <span>
                    <strong>{a.full_name}</strong> · {a.email} {a.phone ? `· ${a.phone}` : ""}
                    {sk.length > 0 && (
                      <span style={{ color: "var(--muted)" }}> · {sk.map((s) => s.skill).join(", ")}</span>
                    )}
                    <span style={{ marginLeft: 6, color: readyLanes.length ? "#167348" : "#b91c1c", fontWeight: 700 }}>
                      {readyLanes.length ? `Ready in ${readyLanes.length} lane${readyLanes.length === 1 ? "" : "s"}` : "Dispatch hold"}
                    </span>
                  </span>
                  <span aria-hidden="true" style={{ color: "var(--muted)" }}>{open ? "▾" : "▸"}</span>
                </button>
                {open && (
                  <div style={{ marginTop: 10, borderTop: "1px solid var(--border, #e5e7eb)", paddingTop: 10 }}>
                    <div style={{ fontSize: 13, marginBottom: 8, padding: 8, background: "var(--panel-2, #f6f7fb)", borderRadius: 8 }}>
                      <strong>Dispatch readiness:</strong>{" "}
                      {laneReadiness.map(({ lane, result }) => `${LANE_LABELS[lane] || lane}: ${result.ready ? "ready" : `hold — ${result.blockers.join("; ")}`}`).join(" · ")}
                      {baseWarnings.length > 0 && <><br /><span style={{ color: "var(--warn, #9a6700)" }}>Review: {baseWarnings.join("; ")}.</span></>}
                    </div>
                    <div style={{ fontSize: 13, marginBottom: 6 }}>
                      <strong>Lanes:</strong> {(a.staffing_types || ["cleaning"]).map((k) => LANE_LABELS[k] || k).join(", ")}
                    </div>
                    {a.availability && <div style={{ fontSize: 13, marginBottom: 6 }}><strong>Availability:</strong> {a.availability}</div>}
                    {(a.earliest_start || a.latest_end) && (
                      <div style={{ fontSize: 13, marginBottom: 6 }}><strong>Hours:</strong> {a.earliest_start ? String(a.earliest_start).slice(0, 5) : "?"}–{a.latest_end ? String(a.latest_end).slice(0, 5) : "?"}{a.max_hours_per_week ? ` · max ${a.max_hours_per_week}/wk` : ""}</div>
                    )}
                    {a.city && <div style={{ fontSize: 13, marginBottom: 6 }}><strong>Location:</strong> {a.city}{a.zip ? ` ${a.zip}` : ""}</div>}
                    {a.reliable_transportation != null && <div style={{ fontSize: 13, marginBottom: 6 }}><strong>Transportation:</strong> {a.reliable_transportation ? "Yes" : "No"}</div>}
                    {a.experience && <div style={{ fontSize: 13, marginBottom: 6 }}><strong>Experience:</strong> {a.experience}</div>}
                    {a.years_experience != null && <div style={{ fontSize: 13, marginBottom: 6 }}><strong>Years:</strong> {a.years_experience}</div>}
                    {(a.emergency_contact_name || a.emergency_contact_phone) && (
                      <div style={{ fontSize: 13, marginBottom: 6 }}><strong>Emergency:</strong> {a.emergency_contact_name}{a.emergency_contact_relation ? ` (${a.emergency_contact_relation})` : ""}{a.emergency_contact_phone ? ` · ${a.emergency_contact_phone}` : ""}</div>
                    )}
                    <div style={{ fontSize: 13, marginBottom: 6 }}>
                      <strong>Screening:</strong> BG {a.bg_check_status}{a.bg_check_consent ? " (consent ✓)" : " (NO CONSENT)"}
                      {a.drug_policy_ack ? " · drug policy acknowledged" : ""}{a.i9_completed != null ? ` · I-9 ${a.i9_completed ? "done" : "pending"}` : ""}
                    </div>
                    {(a.reference_1_name || a.reference_2_name) && (
                      <div style={{ fontSize: 13, marginBottom: 6 }}><strong>References:</strong> {[a.reference_1_name && `${a.reference_1_name} (${a.reference_1_phone || "no phone"})`, a.reference_2_name && `${a.reference_2_name} (${a.reference_2_phone || "no phone"})`].filter(Boolean).join(" · ")}</div>
                    )}
                    <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 4 }}>Skill tags</div>
                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 8 }}>
                      {sk.map((s) => (
                        <span key={s.id} className="badge" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                          {s.skill}
                          <button
                            onClick={() => removeSkill(s.id)}
                            style={{ border: "none", background: "none", cursor: "pointer", fontSize: 14, lineHeight: 1 }}
                            title="Remove skill"
                          >×</button>
                        </span>
                      ))}
                      {sk.length === 0 && <span style={{ fontSize: 13, color: "var(--muted)" }}>No skills yet.</span>}
                    </div>
                    <div style={{ display: "flex", gap: 6 }}>
                      <input
                        value={newSkill[a.member_id] || ""}
                        onChange={(e) => setNewSkill({ ...newSkill, [a.member_id]: e.target.value })}
                        onKeyDown={(e) => { if (e.key === "Enter") addSkill(a.member_id); }}
                        placeholder="Add a skill, e.g. floor care"
                        style={{ padding: 8, flex: 1, fontSize: 13 }}
                      />
                      <button className="btn-ghost" style={{ padding: "8px 14px", fontSize: 13 }} onClick={() => addSkill(a.member_id)}>
                        Add
                      </button>
                    </div>
                    {a.member_id && (
                      <SkillsTests
                        companyId={company.id}
                        memberId={a.member_id}
                        lanes={a.staffing_types || ["cleaning"]}
                        skills={skills}
                        testRows={testRows}
                        setTestRows={setTestRows}
                        recordedBy={member?.id || null}
                        onMsg={setMsg}
                      />
                    )}
                    <WorkerOnboarding companyId={company.id} application={a} />
                    <AdverseActions companyId={company.id} application={a} />
                    <div style={{ fontSize: 13, fontWeight: 600, marginTop: 10, marginBottom: 4 }}>
                      Past assignments ({hist.length})
                    </div>
                    {hist.length === 0 && <div style={{ fontSize: 13, color: "var(--muted)" }}>No assignments yet.</div>}
                    {hist.map((h) => {
                      const rq = requestFor(h.job_request_id);
                      return (
                        <div key={h.id} style={{ fontSize: 13, padding: "4px 0" }}>
                          • {rq ? `${rq.service_type.replace(/_/g, " ")} — ${rq.customer_name}${rq.job_date ? ` (${rq.job_date})` : ""}` : "Job"} — {h.status}{fmtPay(h.pay_rate_cents)}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </section>
      )}

      {tab === "offers" && (
        <OffersTab companyId={company.id} typeLabels={LANE_LABELS}
          temps={apps.filter((a) => a.status === "approved" && a.member_id)} />
      )}

      {tab === "clients" && (
        <ClientsTab companyId={company.id}
          staffingTypes={cfg?.staffing_types?.length ? cfg.staffing_types : ["cleaning"]}
          typeLabels={LANE_LABELS} />
      )}

      {tab === "hire" && (
        <section className="panel" style={{ padding: 24, marginTop: 16 }}>
          <h2 style={{ marginTop: 0 }}>Temp-to-hire tracking</h2>
          <p style={{ color: "var(--muted)", fontSize: 14 }}>
            Clients may hire temps directly once the track period ends. Early
            buyouts use your conversion fee.
          </p>
          {conversions.length === 0 && (
            <p style={{ color: "var(--muted)" }}>No active hire tracks yet.</p>
          )}
          {conversions.map((c) => {
            const entered = conversionFee[c.id];
            const feeCents = entered === undefined || entered === "" ? Number(c.conversion_fee_cents) || 0 : Math.round((Number(entered) || 0) * 100);
            const readiness = tempConversionReadiness({ ...c, conversion_fee_cents: feeCents });
            return (
              <div key={c.id} className="card" style={{ padding: 14, marginBottom: 10, fontSize: 14 }}>
                <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
                  <strong>{c.client_name}</strong>
                  <span className="badge">
                    {c.status === "converted" ? "Hired" : readiness.eligible ? "Eligible now" : `${readiness.daysRemaining} day${readiness.daysRemaining === 1 ? "" : "s"} remaining`}
                  </span>
                </div>
                <div style={{ color: "var(--muted)", marginTop: 4 }}>
                  Track: {c.hire_track_days} days · Since {c.first_work_date}
                  {c.conversion_fee_cents > 0 ? ` · Fee: $${(c.conversion_fee_cents / 100).toFixed(2)}` : ""}
                </div>
                {c.status !== "converted" && (
                  <div style={{ marginTop: 8 }}>
                    {!readiness.eligible && <label style={{ fontSize: 13 }}>Early-hire conversion fee $ <input type="number" min="0" step="0.01" value={conversionFee[c.id] ?? (c.conversion_fee_cents ? (c.conversion_fee_cents / 100).toFixed(2) : "")} onChange={(e) => setConversionFee({ ...conversionFee, [c.id]: e.target.value })} style={{ padding: 6, width: 100 }} /></label>}
                    {readiness.blockers.length > 0 && <div style={{ color: "#b91c1c", fontSize: 13, marginTop: 4 }}>HOLD: {readiness.blockers.join("; ")}.</div>}
                    <button className="btn-primary" style={{ padding: "6px 14px", marginTop: 8 }} disabled={!readiness.canConvert} onClick={() => markConverted(c.id)}>Record client hire</button>
                  </div>
                )}
              </div>
            );
          })}
          <h2 style={{ marginTop: 28 }}>Direct-hire placements</h2>
          {requests.filter((r) => r.engagement_type === "direct_hire").length === 0 && <p style={{ color: "var(--muted)" }}>No direct-hire orders yet.</p>}
          {requests.filter((r) => r.engagement_type === "direct_hire").map((r) => {
            const linked = assignments.filter((a) => a.job_request_id === r.id);
            const readiness = tempDirectHireReadiness(r, linked);
            const names = linked.filter((a) => ["accepted", "completed"].includes(a.status)).map((a) => apps.find((x) => x.member_id === a.member_id)?.full_name || "Candidate");
            return <div key={r.id} className="card" style={{ padding: 14, marginBottom: 10, fontSize: 14 }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}><strong>{r.customer_name || "Client pending"}</strong><span className="badge">{r.status === "completed" ? "Placement completed" : readiness.ready ? "Ready to complete" : "HOLD"}</span></div>
              <div style={{ color: "var(--muted)", marginTop: 4 }}>Placement fee: ${(readiness.placementFeeCents / 100).toFixed(2)} · Accepted candidate(s): {names.join(", ") || "none"}</div>
              {!readiness.ready && <div style={{ color: "#b91c1c", marginTop: 4 }}>Complete: {readiness.blockers.join("; ")}.</div>}
              {r.status !== "completed" && <button className="btn-primary" style={{ padding: "6px 14px", marginTop: 8 }} disabled={!readiness.ready} onClick={() => setRequestStatus(r.id, "completed")}>Mark placement completed</button>}
            </div>;
          })}
        </section>
      )}

      {tab === "playbook" && <Playbook />}

      {tab === "planning" && <AgencyPlanning />}

      <TempReports companyId={company.id} />

      {tab === "walkthroughs" && (
        <Walkthroughs lanes={cfg?.staffing_types?.length ? cfg.staffing_types : ["cleaning"]} />
      )}

      {tab === "settings" && cfg && (
        <section className="panel" style={{ padding: 24, marginTop: 16 }}>
          <h2 style={{ marginTop: 0 }}>Agency settings</h2>
          <form onSubmit={saveCfg} style={{ display: "grid", gap: 12, maxWidth: 400 }}>
            <div>
              <div style={{ fontWeight: 700, marginBottom: 6 }}>Temp lanes this agency runs</div>
              <p style={{ fontSize: 13, color: "var(--muted)", margin: "0 0 8px" }}>
                Pick every kind of temp work you staff — cleaning, office, manufacturing, or all of them.
                Applications, skills and matching follow these lanes.
              </p>
              {STAFFING_LANES.map((l) => {
                const on = (cfg.staffing_types || ["cleaning"]).includes(l.key);
                return (
                  <label key={l.key} style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 14, marginBottom: 6 }}>
                    <input
                      type="checkbox"
                      checked={on}
                      onChange={(e) => {
                        const cur = cfg.staffing_types || ["cleaning"];
                        const next = e.target.checked ? [...cur, l.key] : cur.filter((k) => k !== l.key);
                        setCfg({ ...cfg, staffing_types: next.length ? next : ["cleaning"] });
                      }}
                    />
                    {l.label}
                  </label>
                );
              })}
            </div>
            <label>
              Default customer rate — per cleaner, per hour ($)
              <input type="number" step="0.01" min="0" value={cfg.base_hourly_rate}
                onChange={(e) => setCfg({ ...cfg, base_hourly_rate: e.target.value })}
                style={{ width: "100%", padding: 10, marginTop: 4 }} />
            </label>
            <div style={{ fontWeight: 700, marginTop: 4 }}>Rate per job type ($/hr)</div>
            {[
              ["commercial", "Office & Commercial"],
              ["residential", "Residential"],
              ["move_in_out", "Move In / Move Out"],
              ["construction_cleanup", "Construction Cleanup"],
              ["day_janitorial", "Warehouse & Day Janitorial"],
              ["other", "Other / Event"],
            ].map(([key, label]) => (
              <label key={key}>
                {label}
                <input type="number" step="0.01" min="0"
                  value={cfg.service_rates?.[key] ?? ""}
                  placeholder="uses default"
                  onChange={(e) =>
                    setCfg({
                      ...cfg,
                      service_rates: { ...(cfg.service_rates || {}), [key]: e.target.value },
                    })
                  }
                  style={{ width: "100%", padding: 10, marginTop: 4 }} />
              </label>
            ))}
            <label>
              Temp pay — per hour ($)
              <input type="number" step="0.01" min="0" value={cfg.temp_hourly_pay}
                onChange={(e) => setCfg({ ...cfg, temp_hourly_pay: e.target.value })}
                style={{ width: "100%", padding: 10, marginTop: 4 }} />
            </label>
            <label>
              Temp-to-hire conversion fee ($, 0 = none)
              <input type="number" step="0.01" min="0" value={cfg.conversion_fee}
                onChange={(e) => setCfg({ ...cfg, conversion_fee: e.target.value })}
                style={{ width: "100%", padding: 10, marginTop: 4 }} />
            </label>
            <button type="submit" className="btn-primary" style={{ padding: 12 }}>Save</button>
          </form>
          <StatePricing companyId={company.id} />
          <p style={{ fontSize: 13, color: "var(--muted)", marginTop: 12 }}>
            {`Your public links — always share these (they carry your company, so bookings and applications can't land on another agency): /temp/book?agency=${company.id} · /temp/apply?agency=${company.id}`}
          </p>
        </section>
      )}
    </main>
  );
}

// ---------------- Temp-facing shift offers (POINT 4) ----------------
function TempOffersView({ companyId }) {
  const [offers, setOffers] = useState([]);
  const [msg, setMsg] = useState("");
  const [loading, setLoading] = useState(true);

  const [loadProblem,problem]=useState(false);
  const [sending,setSending]=useState(false);
  const busy=useRef(false);
  const generation=useRef(0);
  async function load() {
    const current=++generation.current;
    setLoading(true);
    problem(false);
    setOffers([]);
    try {
      const {data:session}=await supabase().auth.getSession();
      const token=session?.session?.access_token;
      if(!token)throw Error("Session unavailable");
      const response=await fetch("/api/temp/offers?companyId="+encodeURIComponent(companyId),{
        cache:"no-store",headers:{Authorization:"Bearer "+token}
      });
      const data=await response.json();
      if(!response.ok||!Array.isArray(data.offers))throw Error("Offer list unavailable");
      if(current===generation.current)setOffers(data.offers);
    }catch{
      if(current===generation.current)problem(true);
    }finally{
      if(current===generation.current)setLoading(false);
    }
  }
  useEffect(()=>{load();return ()=>{generation.current++;};},[companyId]);

  async function respond(id,action){
    if(busy.current||loading||loadProblem)return;
    busy.current=true;
    setSending(true);
    setMsg("");
    try{
      const {data:session}=await supabase().auth.getSession();
      const token=session?.session?.access_token;
      if(!token)throw Error("Session unavailable");
      const response=await fetch("/api/temp/offers",{
        method:"PATCH",headers:{"Content-Type":"application/json",Authorization:"Bearer "+token},
        body:JSON.stringify({id,companyId,action})
      });
      const data=await response.json();
      if(!response.ok||!data.ok)setMsg(data.error||"Response could not be confirmed. Check the refreshed offers.");
      else setMsg(action==="accepted"?"Shift accepted — see you there.":"Offer declined.");
    }catch{
      setMsg("Response could not be confirmed. Check the refreshed offers before trying again.");
    }finally{
      await load();
      busy.current=false;
      setSending(false);
    }
  }

  const open = offers.filter((o) => o.status === "offered");
  const past = offers.filter((o) => o.status !== "offered");

  return (
    <main className="site-shell">
      <section className="panel" style={{ padding: 24 }}>
        <p className="kicker">Temp Staffing</p>
        <h1 style={{ marginTop: 4 }}>My shift offers {!loading && !loadProblem && ("("+open.length+" open)")}</h1>
        {msg && <p style={{ color: "var(--muted)", fontSize: 14 }}>{msg}</p>}
        {loading && <p style={{ color: "var(--muted)" }}>Loading…</p>}
        {loadProblem && <p role="alert">Could not load offers. Check your connection and sign-in. <button type="button" onClick={load}>Retry</button></p>}
        {!loading && !loadProblem && open.length === 0 && (
          <p style={{ color: "var(--muted)" }}>No open offers right now. New shift offers will appear here.</p>
        )}
        {open.map((o) => (
          <div key={o.id} className="card" style={{ padding: 16, marginBottom: 12 }}>
            <strong>{o.client_name}</strong>
            <details><summary>Before accepting this assignment</summary>
              <p>Personal checklist for this offer. These checks reset when you leave and do not accept the offer.</p>
              {["I understand the duties and required skills.","I can reach the correct entrance and know who to contact.","I know which tools, clothing and protective equipment are provided and what to bring.","I reviewed the dates, hours, rate and response deadline.","I know how to report a problem or request a replacement."].map(item=><label key={item} style={{display:"block"}}><input type="checkbox"/> {item}</label>)}
              <p>Ask your agency about anything unclear before responding.</p>
            </details>
            <div style={{ fontSize: 14, color: "var(--muted)", marginTop: 6 }}>
              {o.shift_date} · {String(o.start_time).slice(0, 5)}–{String(o.end_time).slice(0, 5)} · ${Number(o.pay_rate).toFixed(2)}/hr
              <br />{o.site_address}
              {o.respond_by && <><br />Respond by {new Date(o.respond_by).toLocaleString()}</>}
            </div>
            <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
              <button className="btn-primary" style={{ padding: "8px 20px" }} disabled={sending} onClick={() => respond(o.id, "accepted")}>
                Accept
              </button>
              <button className="btn-ghost" style={{ padding: "8px 20px" }} disabled={sending} onClick={() => respond(o.id, "declined")}>
                Decline
              </button>
            </div>
          </div>
        ))}
        {past.length > 0 && (
          <>
            <h2 style={{ marginTop: 24 }}>Past offers</h2>
            {past.slice(0, 20).map((o) => (
              <div key={o.id} className="card" style={{ padding: 12, marginBottom: 8, fontSize: 14 }}>
                <strong>{o.client_name}</strong>{" "}
                <span className="badge">{o.status}</span>
                <div style={{ color: "var(--muted)", fontSize: 13 }}>
                  {o.shift_date} · {String(o.start_time).slice(0, 5)}–{String(o.end_time).slice(0, 5)} · ${Number(o.pay_rate).toFixed(2)}/hr
                  {o.status === "accepted" && o.report_to && (
                    <><br />Report to: {o.report_to}{o.parking_info ? ` · Park: ${o.parking_info}` : ""}{o.access_info ? ` · Access: ${o.access_info}` : ""}</>
                  )}
                </div>
              </div>
            ))}
          </>
        )}
      </section>
    </main>
  );
}
