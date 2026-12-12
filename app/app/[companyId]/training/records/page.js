"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { supabase } from "../../../../../lib/supabase";
import { useCompany } from "../../../../../lib/company-context";
import { enroll } from "../../../../../lib/training";
import { readTrainingRows, missingTrainingAssignerColumn, readTrainingBatches, trainingCsvCell } from "../../../../../lib/training-record-read.mjs";

// Stored enrollment status -> the words this page shows for it. The
// status itself is the stored value from training_enrollments (021);
// only the label is presentation.
const STATUS_LABELS = {
  in_progress: "In progress",
  pending_approval: "Waiting for approval",
  rejected: "Sent back",
  expired: "Expired",
  certified: "Certified",
};

function csvCell(v) {
  return trainingCsvCell(v);
}

export default function TrainingRecordsPage() {
  const params=useParams();
  const {company,member,loading}=useCompany();
  if(loading||!company||!member||company.id!==params.companyId)return <p>Loading…</p>;
  return <ScopedTrainingRecords key={JSON.stringify([company.id,member.id,member.role])}/>;
}

function ScopedTrainingRecords() {
  const params = useParams();
  const companyId = params.companyId;
  const { member, loading } = useCompany();
  const [rows, setRows] = useState([]);
  const [alerts, setAlerts] = useState([]);
  const [progress, setProgress] = useState([]);
  const [attempts, setAttempts] = useState([]);
  const [stepCounts, setStepCounts] = useState({});
  const [query, setQuery] = useState("");
  const [roster, setRoster] = useState([]);
  const [courses, setCourses] = useState([]);
  const [assignForm, setAssignForm] = useState({ memberId: "", courseId: "" });
  const [assignMsg, setAssignMsg] = useState("");
  const [assignBusy, setAssignBusy] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [readState,setReadState]=useState("loading");
  const [alertsReady,setAlertsReady]=useState(false);
  const [alertRefreshOk,setAlertRefreshOk]=useState(false);
  const [assignmentReady,setAssignmentReady]=useState(false);

  const isManager = member && (member.role === "owner" || member.role === "admin");

  useEffect(() => {
    if (loading || !member) return;
    let active=true;
    setReadState("loading");
    setAlertsReady(false);
    setAlertRefreshOk(false);
    setAssignmentReady(false);
    (async () => {
      const sb=supabase();
      // Preserve the existing certification-alert refresh; a failure is
      // reported honestly rather than implying that no alerts exist.
      let refreshed=false;
      try{
        const result=await sb.rpc("refresh_training_certification_alerts", {
          p_company_id: companyId,
        });
        refreshed=!result.error;
      }catch{}
      try{
        const certs=await readTrainingRows(()=>{
          let q=sb.from("training_certifications")
            .select(`id, issued_at, expires_at,
              training_courses!inner(title, slug),
              company_members!training_certifications_member_id_fkey(id, display_name)`,{count:"exact"})
            .eq("company_id",companyId).order("issued_at",{ascending:false}).order("id");
          if (!isManager) q = q.eq("member_id", member.id);
          return q;
        });
        const enrSelect = (withAssign) => `
          id, status, current_step, started_at, completed_at,${withAssign ? " assigned_by_member_id," : ""}
          training_courses!inner(title, slug),
          company_members!training_enrollments_member_id_fkey(id, display_name)
        `;
        const buildEnr=(withAssign)=>{
          let eq=sb.from("training_enrollments").select(enrSelect(withAssign),{count:"exact"})
            .eq("company_id",companyId).order("started_at",{ascending:false}).order("id");
          if (!isManager) eq = eq.eq("member_id", member.id);
          return eq;
        };
        let enrollments;
        try{enrollments=await readTrainingRows(()=>buildEnr(true))}
        catch(error){
          if(!missingTrainingAssignerColumn(error))throw error;
          enrollments=await readTrainingRows(()=>buildEnr(false));
        }
        const ids=enrollments.map(e=>e.id);
        const [examRows,stepRows]=await Promise.all([
          readTrainingBatches(ids,batch=>sb.from("training_exam_attempts")
            .select("id, enrollment_id, kind, variant, score, passed, started_at, completed_at",{count:"exact"})
            .in("enrollment_id",batch).order("started_at",{ascending:false}).order("id")),
          readTrainingBatches(ids,batch=>sb.from("training_step_progress")
            .select("id, enrollment_id, status",{count:"exact"}).in("enrollment_id",batch).order("id")),
        ]);
        const counts={};
        for(const step of stepRows){
          const c=(counts[step.enrollment_id]=counts[step.enrollment_id]||{done:0,total:0});
          c.total++;
          if(step.status==="completed")c.done++;
        }
        examRows.sort((a,b)=>b.started_at.localeCompare(a.started_at)||a.id.localeCompare(b.id));
        if(!active)return;
        setRows(certs);
        setProgress(enrollments);
        setAttempts(examRows);
        setStepCounts(counts);
        setReadState("ready");
        // Supplemental alerts and manager assignment choices are separate
        // from the verified core record view. A failed read is not empty.
        try{
          const alertRows=await readTrainingRows(()=>sb.from("training_certification_alerts")
            .select("id, certification_id, member_id, level, expires_at",{count:"exact"})
            .eq("company_id",companyId).is("resolved_at", null).order("expires_at",{ascending:true}).order("id"));
          if(active){
            const certById={};
            for(const c of certs)certById[c.id]=c;
            setAlerts(alertRows.filter(a=>certById[a.certification_id]));
            setAlertsReady(true);
            setAlertRefreshOk(refreshed);
          }
        }catch{if(active){setAlerts([]);setAlertsReady(false)}}
        try{
          const rosterRows=await readTrainingRows(()=>sb.from("team_directory")
            .select("id, display_name",{count:"exact"}).eq("company_id",companyId)
            .order("display_name",{ascending:true}).order("id"));
          const courseRows=isManager?await readTrainingRows(()=>sb.from("training_courses")
            .select("id, title, slug",{count:"exact"}).eq("is_active",true)
            .order("category",{ascending:true}).order("sort_order",{ascending:true}).order("id")):[];
          if(active){
            setRoster(rosterRows);
            setCourses(courseRows);
            setAssignmentReady(true);
          }
        }catch{if(active){setRoster([]);setCourses([]);setAssignmentReady(false)}}
      }catch{
        if(active)setReadState("error");
      }
    })();
    return()=>{active=false};
  }, [loading, member, companyId, isManager, refresh]);

  if (loading||readState==="loading") return <p role="status">Loading training records…</p>;
  if(readState==="error")return <div>
    <Link href={`/app/${companyId}/training`} className="card-link">← Training Center</Link>
    <p role="alert">Training records could not be verified. Records were not changed. Retry before relying on certifications, exam results or progress. The verified view supports up to 10,000 records per related collection.</p>
    <button type="button" onClick={()=>setRefresh(n=>n+1)} style={button}>Retry records</button>
  </div>;

  const q = query.trim().toLowerCase();
  const matches = (name, title) =>
    !q ||
    (name || "").toLowerCase().includes(q) ||
    (title || "").toLowerCase().includes(q);

  const visibleCerts = rows.filter((r) =>
    matches(r.company_members?.display_name, r.training_courses?.title)
  );
  // Certified enrollments are represented by their certification above;
  // this section is every enrollment that has not reached that point.
  const visibleProgress = progress.filter(
    (e) =>
      e.status !== "certified" &&
      matches(e.company_members?.display_name, e.training_courses?.title)
  );
  const enrollmentById = {};
  for (const e of progress) enrollmentById[e.id] = e;
  const visibleAttempts = attempts.filter((a) => {
    const e = enrollmentById[a.enrollment_id];
    return e && matches(e.company_members?.display_name, e.training_courses?.title);
  });

  // The Hour report's export pattern: a CSV copy of the rows on screen,
  // stored values only — nothing is recomputed or restated here.
  function exportCsv() {
    if(!isManager||readState!=="ready")return;
    const lines = [
      ["employee", "course", "record", "status", "detail", "score", "result", "date", "expires"].join(","),
    ];
    for (const r of visibleCerts) {
      const expired = new Date(r.expires_at) < new Date();
      const soon =
        !expired &&
        new Date(r.expires_at) < new Date(Date.now() + 30 * 24 * 3600 * 1000);
      lines.push(
        [
          csvCell(r.company_members?.display_name || "Employee"),
          csvCell(r.training_courses?.title || ""),
          "Certification",
          expired ? "Expired" : soon ? "Expiring soon" : "Certified",
          "",
          "",
          "",
          csvCell(r.issued_at || ""),
          csvCell(r.expires_at || ""),
        ].join(",")
      );
    }
    for (const e of visibleProgress) {
      const c = stepCounts[e.id];
      lines.push(
        [
          csvCell(e.company_members?.display_name || "Employee"),
          csvCell(e.training_courses?.title || ""),
          "Course progress",
          STATUS_LABELS[e.status] || e.status,
          csvCell(
            `Step ${e.current_step} of 11` +
              (c ? ` — ${c.done} of ${c.total} steps completed` : "")
          ),
          "",
          "",
          csvCell(e.started_at || ""),
          "",
        ].join(",")
      );
    }
    for (const a of visibleAttempts) {
      const e = enrollmentById[a.enrollment_id];
      lines.push(
        [
          csvCell(e?.company_members?.display_name || "Employee"),
          csvCell(e?.training_courses?.title || ""),
          a.kind === "written" ? "Written exam attempt" : "Scenario exam attempt",
          a.completed_at ? "Completed" : "Not finished",
          csvCell(a.variant ? `Variant ${a.variant}` : ""),
          a.score == null ? "" : a.score,
          a.completed_at ? (a.passed ? "Passed" : "Did not pass") : "",
          csvCell(a.completed_at || a.started_at || ""),
          "",
        ].join(",")
      );
    }
    const blob = new Blob([lines.join("\n")], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `training_records_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  // Who assigned this enrollment, for the progress list. A course
  // the person started themselves (no assigner recorded, or the
  // assigner is the trainee) gets no label — the label exists so a
  // manager's assignment shows as one.
  function assignerName(e) {
    if (!e.assigned_by_member_id) return null;
    if (e.company_members?.id && e.assigned_by_member_id === e.company_members.id) return null;
    const person = roster.find((r) => r.id === e.assigned_by_member_id);
    return person ? person.display_name : null;
  }

  // A manager assigns a course to a person (Wendy, walkthrough
  // 2026-11-19, #24). The enrollment is created through
  // lib/training enroll() — the same path a self-start takes — with
  // the assigning manager recorded on it (migration 100). Results
  // come back to this page: the enrollment appears under Training
  // in progress, and its exam attempts and certification follow as
  // the person works through the course.
  async function assignCourse() {
    if(!isManager||readState!=="ready"||!assignmentReady)return;
    const person = roster.find((r) => r.id === assignForm.memberId);
    const course = courses.find((c) => c.id === assignForm.courseId);
    if (!person || !course) {
      setAssignMsg("Pick a person and a course first.");
      return;
    }
    const already = progress.some(
      (e) =>
        e.company_members?.id === person.id &&
        e.training_courses?.slug === course.slug
    );
    if (already) {
      setAssignMsg(
        `${person.display_name} already has ${course.title} on their record — their progress is on this page.`
      );
      return;
    }
    setAssignBusy(true);
    setAssignMsg("");
    try {
      const sb = supabase();
      const stepRows=await readTrainingRows(()=>sb.from("training_steps")
        .select("id, step_number",{count:"exact"}).eq("course_id",course.id)
        .order("step_number",{ascending:true}).order("id"));
      if(!stepRows.length)throw new Error("Course steps could not be verified");
      await enroll(companyId, person.id, course.id, stepRows || [], member.id);
      setAssignMsg(
        `Assigned ${course.title} to ${person.display_name}. Their progress and results will show on this page.`
      );
      setAssignForm({ memberId: "", courseId: "" });
      setRefresh((n) => n + 1);
    } catch (err) {
      const msg = String(err?.message || err || "");
      if (/duplicate|unique/i.test(msg)) {
        setAssignMsg(
          `${person.display_name} already has ${course.title} on their record — their progress is on this page.`
        );
      } else {
        setAssignMsg(`Could not assign that course: ${msg}`);
      }
    } finally {
      setAssignBusy(false);
    }
  }

  return (
    <div>
      <Link href={`/app/${companyId}/training`} className="card-link">← Training Center</Link>
      <h2 style={{ fontSize: "1.8rem", marginTop: 12 }}>
        {isManager ? "Training records" : "My training records"}
      </h2>
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", margin: "12px 0 4px" }}>
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={isManager ? "Search by employee or course…" : "Search by course…"}
          style={searchInput}
        />
        {isManager&&<button onClick={exportCsv} style={button}>Export CSV</button>}
      </div>
      {!alertsReady&&<p role="status">Certification-alert history is being checked or unavailable. The verified certification records below remain available. <button onClick={()=>setRefresh(n=>n+1)} style={button}>Retry</button></p>}
      {alertsReady&&!alertRefreshOk&&<p role="status">Alert refresh is unavailable. Showing stored certification alerts. <button onClick={()=>setRefresh(n=>n+1)} style={button}>Retry</button></p>}
      {isManager&&!assignmentReady&&<p role="status">Assignment options are being checked or unavailable. <button onClick={()=>setRefresh(n=>n+1)} style={button}>Retry</button></p>}
      {isManager && assignmentReady && (
        <div className="portal-card" style={{ margin: "14px 0 4px", minHeight: 0 }}>
          <h3 style={{ margin: "0 0 6px" }}>Assign a course</h3>
          <p style={{ margin: "0 0 10px", fontSize: "0.9rem", color: "var(--muted)" }}>
            Pick a person and a course. They can start it right away from
            their Training Center, and their progress and results show
            back here on this page.
          </p>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
            <select
              value={assignForm.memberId}
              onChange={(e) => setAssignForm({ ...assignForm, memberId: e.target.value })}
              style={searchInput}
              aria-label="Person to assign the course to"
            >
              <option value="">Choose a person…</option>
              {roster.map((r) => (
                <option key={r.id} value={r.id}>{r.display_name}</option>
              ))}
            </select>
            <select
              value={assignForm.courseId}
              onChange={(e) => setAssignForm({ ...assignForm, courseId: e.target.value })}
              style={searchInput}
              aria-label="Course to assign"
            >
              <option value="">Choose a course…</option>
              {courses.map((c) => (
                <option key={c.id} value={c.id}>{c.title}</option>
              ))}
            </select>
            <button onClick={assignCourse} disabled={assignBusy} style={button}>
              {assignBusy ? "Assigning…" : "Assign course"}
            </button>
          </div>
          {assignMsg && (
            <p style={{ margin: "10px 0 0", fontSize: "0.92rem" }}>{assignMsg}</p>
          )}
        </div>
      )}
      {alertsReady && alerts.length > 0 && (
        <div style={{ margin: "14px 0 18px" }}>
          <h3 style={{ margin: "0 0 8px" }}>Certification alerts</h3>
          {alerts.map((a) => {
            const cert = rows.find((r) => r.id === a.certification_id);
            const expired = a.level === "expired";
            return (
              <div key={a.id} className="portal-card" style={{ marginBottom: 10, minHeight: 0 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <span
                    style={{
                      width: 34, height: 34, borderRadius: "50%",
                      display: "inline-flex", alignItems: "center", justifyContent: "center",
                      background: expired ? "#b91c1c" : "#b45309",
                      color: "#fff", fontWeight: 800,
                    }}
                  >
                    !
                  </span>
                  <div>
                    <strong>{cert?.training_courses?.title || "Certification"}</strong>
                    {isManager && (
                      <p style={{ margin: 0, color: "var(--muted)", fontSize: "0.88rem" }}>
                        {cert?.company_members?.display_name || "Employee"}
                      </p>
                    )}
                    <p style={{ margin: 0, fontSize: "0.85rem", color: "var(--muted)" }}>
                      {expired ? "Expired " : "Expires "}
                      {new Date(a.expires_at).toLocaleDateString()}
                      {expired && <strong style={{ color: "#b91c1c" }}> — expired, recertify</strong>}
                      {!expired && <strong style={{ color: "#b45309" }}> — expiring soon</strong>}
                    </p>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
      <h3 style={{ margin: "18px 0 8px" }}>Certifications</h3>
      {visibleCerts.length === 0 && (
        <p style={{ color: "var(--muted)" }}>
          {q ? "No certifications match your search." : "No certifications yet."}
        </p>
      )}
      {visibleCerts.map((r) => {
        const expired = new Date(r.expires_at) < new Date();
        const soon =
          !expired &&
          new Date(r.expires_at) < new Date(Date.now() + 30 * 24 * 3600 * 1000);
        return (
          <div key={r.id} className="portal-card" style={{ marginBottom: 10, minHeight: 0 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <span
                style={{
                  width: 34, height: 34, borderRadius: "50%",
                  display: "inline-flex", alignItems: "center", justifyContent: "center",
                  background: expired ? "#b91c1c" : soon ? "#b45309" : "green",
                  color: "#fff", fontWeight: 800,
                }}
              >
                {expired ? "!" : "✓"}
              </span>
              <div>
                <strong>{r.training_courses.title}</strong>
                {isManager && (
                  <p style={{ margin: 0, color: "var(--muted)", fontSize: "0.88rem" }}>
                    {r.company_members?.display_name || "Employee"}
                  </p>
                )}
                <p style={{ margin: 0, fontSize: "0.85rem", color: "var(--muted)" }}>
                  Certified {new Date(r.issued_at).toLocaleDateString()} •
                  Expires {new Date(r.expires_at).toLocaleDateString()}
                  {expired && <strong style={{ color: "#b91c1c" }}> — expired, recertify</strong>}
                  {soon && <strong style={{ color: "#b45309" }}> — expiring soon</strong>}
                </p>
              </div>
            </div>
          </div>
        );
      })}
      <h3 style={{ margin: "22px 0 8px" }}>Training in progress</h3>
      {visibleProgress.length === 0 && (
        <p style={{ color: "var(--muted)" }}>
          {q
            ? "No courses in progress match your search."
            : isManager
              ? "Nobody is part-way through a course right now."
              : "You are not part-way through a course right now."}
        </p>
      )}
      {visibleProgress.map((e) => {
        const c = stepCounts[e.id];
        const by = assignerName(e);
        return (
          <div key={e.id} className="portal-card" style={{ marginBottom: 10, minHeight: 0 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <span
                style={{
                  width: 34, height: 34, borderRadius: "50%",
                  display: "inline-flex", alignItems: "center", justifyContent: "center",
                  background: "#2563eb",
                  color: "#fff", fontWeight: 800,
                }}
              >
                {e.current_step}
              </span>
              <div>
                <strong>{e.training_courses.title}</strong>
                {isManager && (
                  <p style={{ margin: 0, color: "var(--muted)", fontSize: "0.88rem" }}>
                    {e.company_members?.display_name || "Employee"}
                  </p>
                )}
                <p style={{ margin: 0, fontSize: "0.85rem", color: "var(--muted)" }}>
                  {STATUS_LABELS[e.status] || e.status} • Step {e.current_step} of 11
                  {c && <> • {c.done} of {c.total} steps completed</>}
                  {" "}• Started {new Date(e.started_at).toLocaleDateString()}
                  {by && <> • Assigned by {by}</>}
                </p>
              </div>
            </div>
          </div>
        );
      })}
      <h3 style={{ margin: "22px 0 8px" }}>Exam attempts</h3>
      {visibleAttempts.length === 0 && (
        <p style={{ color: "var(--muted)" }}>
          {q ? "No exam attempts match your search." : "No exam attempts yet."}
        </p>
      )}
      {visibleAttempts.map((a) => {
        const e = enrollmentById[a.enrollment_id];
        return (
          <div key={a.id} className="portal-card" style={{ marginBottom: 10, minHeight: 0 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <span
                style={{
                  width: 34, height: 34, borderRadius: "50%",
                  display: "inline-flex", alignItems: "center", justifyContent: "center",
                  background: !a.completed_at ? "#6b7280" : a.passed ? "green" : "#b91c1c",
                  color: "#fff", fontWeight: 800,
                }}
              >
                {!a.completed_at ? "…" : a.passed ? "✓" : "!"}
              </span>
              <div>
                <strong>{e?.training_courses?.title || "Course"}</strong>
                {isManager && (
                  <p style={{ margin: 0, color: "var(--muted)", fontSize: "0.88rem" }}>
                    {e?.company_members?.display_name || "Employee"}
                  </p>
                )}
                <p style={{ margin: 0, fontSize: "0.85rem", color: "var(--muted)" }}>
                  {a.kind === "written" ? "Written exam" : "Scenario exam"}
                  {a.variant && <> • Variant {a.variant}</>}
                  {a.completed_at ? (
                    <>
                      {" "}• {a.score}% •{" "}
                      {a.passed ? (
                        <strong style={{ color: "green" }}>Passed</strong>
                      ) : (
                        <strong style={{ color: "#b91c1c" }}>Did not pass</strong>
                      )}
                      {" "}• {new Date(a.completed_at).toLocaleDateString()}
                    </>
                  ) : (
                    <> • Started {new Date(a.started_at).toLocaleDateString()} — not finished</>
                  )}
                </p>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

// The Hour report's input/button shapes, reused so this page's new
// controls look like the rest of the app.
const searchInput = {
  padding: "11px 14px",
  borderRadius: 12,
  border: "1px solid var(--line)",
  fontSize: "1rem",
  flex: "1 1 240px",
};

const button = {
  padding: "11px 22px",
  borderRadius: 999,
  border: "none",
  background: "var(--brand)",
  color: "#fff",
  fontWeight: 800,
  cursor: "pointer",
};
