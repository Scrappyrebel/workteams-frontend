"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { supabase } from "../../../../../lib/supabase";
import { useCompany } from "../../../../../lib/company-context";

import {
  EXAM_KIND_LABELS,
  STEP_STATUS_LABELS,
  groupByEnrollment,
  latestFinishedAttempt,
  sortExamAttempts,
  sortPriorDecisions,
  sortStepProgress,
  stepProgressSummary,
  readApprovalRows,
  readApprovalBatches,
} from "../../../../../lib/training-approvals.mjs";

export default function ApprovalsPage() {
  const params=useParams();
  const {company,member,loading}=useCompany();
  if(loading||!company||!member||company.id!==params.companyId)return <p role="status">Loading…</p>;
  if(member.role!=="owner"&&member.role!=="admin")return <p>Only owners and admins can review approvals.</p>;
  return <ScopedApprovals key={JSON.stringify([company.id,member.id,member.role])}/>;
}

function ScopedApprovals() {
  const params = useParams();
  const companyId = params.companyId;
  const { member, loading } = useCompany();
  const [pending, setPending] = useState([]);
  const [review, setReview] = useState({ steps: {}, attempts: {}, decisions: {} });
  const [busy, setBusy] = useState(null);
  // Load honesty (W23): a failed read must say so on the page — it
  // must never render as "Nothing waiting for review."
  const [readState, setReadState] = useState("loading");
  const [shown,setShown]=useState(50);
  const request=useRef(0);
  const active=useRef(false);
  const deciding=useRef(false);

  const isManager = member && (member.role === "owner" || member.role === "admin");

  async function load() {
    const generation=++request.current;
    if(!active.current||!isManager)return;
    setReadState("loading");
    setShown(50);
    try{
      const sb=supabase();
      const enrollments=await readApprovalRows(()=>sb.from("training_enrollments")
        .select(`id, status, started_at,
          training_courses!inner(title, slug, recert_months),
          company_members!training_enrollments_member_id_fkey(id, display_name)`,{count:"exact"})
        .eq("company_id", companyId)
        .eq("status", "pending_approval").order("started_at").order("id"));
      const ids=enrollments.map(e=>e.id);
      // Evidence uses an independent verified read, rather than a
      // nested expansion which can silently omit rows at the API cap.
      const [stepRows,attemptRows,decisionRows,evidenceRows]=await Promise.all([
        readApprovalBatches(ids,batch=>sb.from("training_step_progress")
          .select("id, enrollment_id, status, score, attempts, completed_at, training_steps!inner(step_number, step_key, title)",{count:"exact"})
          .in("enrollment_id",batch).order("id")),
        readApprovalBatches(ids,batch=>sb.from("training_exam_attempts")
          .select("id, enrollment_id, kind, variant, score, passed, started_at, completed_at",{count:"exact"})
          .in("enrollment_id",batch).order("started_at",{ascending:false}).order("id")),
        readApprovalBatches(ids,batch=>sb.from("training_approvals")
          .select("id, enrollment_id, decision, notes, decided_at",{count:"exact"})
          .in("enrollment_id",batch).order("decided_at",{ascending:false}).order("id")),
        readApprovalBatches(ids,batch=>sb.from("training_evidence")
          .select("id, enrollment_id, file_url, notes, submitted_at",{count:"exact"})
          .in("enrollment_id",batch).order("submitted_at").order("id")),
      ]);
      if(!active.current||request.current!==generation)return;
      const evidence=groupByEnrollment(evidenceRows);
      setPending(enrollments.map(e=>({...e,training_evidence:evidence[e.id]||[]})));
      setReview({
        steps:groupByEnrollment(stepRows),
        attempts:groupByEnrollment(attemptRows),
        decisions:groupByEnrollment(decisionRows),
      });
      setReadState("ready");
    }catch{
      if(active.current&&request.current===generation)setReadState("error");
    }
  }

  useEffect(() => {
    active.current=true;
    if (!loading && isManager) load();
    return()=>{active.current=false;request.current++};
  }, [loading, isManager, companyId, member.id]);

  async function decide(enrollment, approved) {
    if(!active.current||!isManager||readState!=="ready"||deciding.current||!pending.some(e=>e.id===enrollment.id))return;
    const notes = approved ? null : prompt("What needs to be fixed? (sent to the employee)");
    if (!approved && notes === null) return;
    deciding.current=true;
    setBusy(enrollment.id);
    const sb = supabase();
    // W23: every write below is checked. A failed write stops the
    // decision and tells the manager what failed — a decision must
    // never look saved when it was not.
    const must = (res, what) => {
      if (res.error) throw new Error(what + " failed: " + res.error.message);
      return res.data;
    };
    try {
      must(
        await sb.from("training_approvals").insert({
          enrollment_id: enrollment.id,
          reviewer_member_id: member.id,
          decision: approved ? "approved" : "rejected",
          notes,
          decided_at: new Date().toISOString(),
        }),
        "Saving the decision record"
      );
      if (approved) {
        const months = enrollment.training_courses.recert_months || 12;
        const expires = new Date();
        expires.setMonth(expires.getMonth() + months);
        await sb
          .from("training_courses")
          .select("id")
          .eq("slug", enrollment.training_courses.slug)
          .single();
        // member id for certification
        const enr = must(
          await sb
            .from("training_enrollments")
            .select("member_id, course_id")
            .eq("id", enrollment.id)
            .single(),
          "Reading the enrollment"
        );
        must(
          await sb.from("training_certifications").insert({
            company_id: companyId,
            member_id: enr.member_id,
            course_id: enr.course_id,
            expires_at: expires.toISOString(),
          }),
          "Saving the certification"
        );
        must(
          await sb
            .from("training_enrollments")
            .update({ status: "certified", completed_at: new Date().toISOString() })
            .eq("id", enrollment.id),
          "Marking the enrollment certified"
        );
        // Mark steps 10-11 complete.
        const steps = must(
          await sb
            .from("training_step_progress")
            .select("id, training_steps!inner(step_number)")
            .eq("enrollment_id", enrollment.id),
          "Reading the step progress"
        );
        for (const s of steps || []) {
          if ([10, 11].includes(s.training_steps.step_number)) {
            must(
              await sb
                .from("training_step_progress")
                .update({ status: "completed", completed_at: new Date().toISOString() })
                .eq("id", s.id),
              "Marking the final steps complete"
            );
          }
        }
      } else {
        must(
          await sb
            .from("training_enrollments")
            .update({ status: "in_progress" })
            .eq("id", enrollment.id),
          "Returning the enrollment to in progress"
        );
        // Re-open the evidence step so they can resubmit.
        const steps = must(
          await sb
            .from("training_step_progress")
            .select("id, training_steps!inner(step_number)")
            .eq("enrollment_id", enrollment.id),
          "Reading the step progress"
        );
        for (const s of steps || []) {
          if (s.training_steps.step_number === 9) {
            must(
              await sb
                .from("training_step_progress")
                .update({ status: "available", completed_at: null })
                .eq("id", s.id),
              "Re-opening the evidence step"
            );
          }
        }
      }
    } catch (e) {
      alert(
        "Could not finish this decision. " + e.message +
        " The list will reload — check the item before deciding again."
      );
    } finally {
      deciding.current=false;
      setBusy(null);
      load();
    }
  }

  if (loading) return <p>Loading…</p>;
  if (!isManager) return <p>Only owners and admins can review approvals.</p>;

  return (
    <div>
      <Link href={`/app/${companyId}/training`} className="card-link">← Training Center</Link>
      <h2 style={{ fontSize: "1.8rem", marginTop: 12 }}>Approvals</h2>
      {readState==="loading"&&<p role="status">Verifying pending training approvals…</p>}
      {readState==="error" && (
        <div>
          <p style={{ color: "var(--muted)" }}>Couldn’t load approvals and verify related records. No decisions can be made from an incomplete list. Check your connection and try again.</p>
          <button onClick={load} style={{ minHeight: 44, padding: "8px 16px", borderRadius: 8, cursor: "pointer" }}>
            Try again
          </button>
        </div>
      )}
      {pending.length === 0 && readState==="ready" && (
        <p style={{ color: "var(--muted)" }}>Nothing waiting for review.</p>
      )}
      {pending.length > 0 && readState==="ready" && (
        <p style={{ color: "var(--muted)" }}>
          {pending.length} waiting for review
        </p>
      )}
      {readState==="ready"&&pending.slice(0,shown).map((e) => (
        <div key={e.id} className="portal-card" style={{ marginBottom: 12 }}>
          <span className="card-kicker">{e.training_courses.title}</span>
          <h3 style={{ margin: "6px 0" }}>
            {e.company_members?.display_name || "Employee"}
          </h3>
          {(e.training_evidence || []).map((ev) => (
            <div key={ev.id} style={{ margin: "8px 0", fontSize: "0.92rem" }}>
              {ev.file_url && (
                <EvidenceImage path={ev.file_url} />
              )}
              {ev.notes && <p style={{ color: "var(--muted)" }}>Notes: {ev.notes}</p>}
              <p style={{ color: "var(--muted)", fontSize: "0.85rem" }}>
                Submitted {new Date(ev.submitted_at).toLocaleString()}
              </p>
            </div>
          ))}
          <ReviewRecord
            enrollment={e}
            steps={review.steps[e.id] || []}
            attempts={review.attempts[e.id] || []}
            decisions={review.decisions[e.id] || []}
          />
          <div style={{ display: "flex", gap: 10, marginTop: 10 }}>
            <button
              onClick={() => decide(e, true)}
              disabled={busy !== null || readState!=="ready"}
              style={{ background: "green", color: "#fff", fontWeight: 800, padding: "10px 22px", borderRadius: 999, border: "none" }}
            >
              Approve
            </button>
            <button
              onClick={() => decide(e, false)}
              disabled={busy !== null || readState!=="ready"}
              style={{ background: "#b91c1c", color: "#fff", fontWeight: 800, padding: "10px 22px", borderRadius: 999, border: "none" }}
            >
              Send back
            </button>
          </div>
        </div>
      ))}
      {readState==="ready"&&shown<pending.length&&<button onClick={()=>setShown(n=>n+50)} type="button">Show more approvals ({Math.min(shown,pending.length)} of {pending.length})</button>}
    </div>
  );
}

// The stored record behind one pending request: when training
// started, how far the steps got (with the stored score and attempt
// count on each step), every graded exam attempt, and any earlier
// review decisions on this same enrollment. Everything shown is a
// stored value from the migration-021 tables; nothing is recomputed
// except counts of stored rows, and nothing here writes anything.
function ReviewRecord({ enrollment, steps, attempts, decisions }) {
  const sortedSteps = sortStepProgress(steps);
  const summary = stepProgressSummary(sortedSteps);
  const sortedAttempts = sortExamAttempts(attempts);
  const prior = sortPriorDecisions(decisions);
  const written = latestFinishedAttempt(sortedAttempts, "written");
  const scenario = latestFinishedAttempt(sortedAttempts, "scenario");
  return (
    <div style={{ margin: "10px 0", fontSize: "0.92rem" }}>
      <p style={{ margin: "0 0 6px" }}>
        <strong>Training record</strong>{" "}
        <span style={{ color: "var(--muted)" }}>
          (from the stored training record)
        </span>
      </p>
      <p style={{ margin: "4px 0", color: "var(--muted)" }}>
        Started {new Date(enrollment.started_at).toLocaleDateString()}
        {summary.total > 0 && (
          <>
            {" "}• {summary.completed} of {summary.total} steps completed ({summary.percent}%)
          </>
        )}
      </p>
      {(written || scenario) && (
        <p style={{ margin: "4px 0", color: "var(--muted)" }}>
          Latest finished exams:{" "}
          {[written, scenario]
            .filter(Boolean)
            .map(
              (a) =>
                `${EXAM_KIND_LABELS[a.kind] || a.kind} ${a.score}% — ${
                  a.passed ? "Passed" : "Did not pass"
                }`
            )
            .join(" • ")}
        </p>
      )}
      {sortedSteps.length > 0 && (
        <div style={{ margin: "6px 0" }}>
          {sortedSteps.map((s) => (
            <p key={s.id || `${s.training_steps?.step_number}-${s.training_steps?.step_key}`} style={{ margin: "3px 0", color: "var(--muted)" }}>
              Step {s.training_steps?.step_number}: {s.training_steps?.title || s.training_steps?.step_key || "Step"}{" "}
              — {STEP_STATUS_LABELS[s.status] || s.status}
              {s.score != null && <> • Score {s.score}%</>}
              {s.attempts > 1 && <> • {s.attempts} attempts</>}
              {s.status === "completed" && s.completed_at && (
                <> • {new Date(s.completed_at).toLocaleDateString()}</>
              )}
            </p>
          ))}
        </div>
      )}
      {sortedAttempts.length > 0 && (
        <div style={{ margin: "6px 0" }}>
          <p style={{ margin: "4px 0" }}>
            <strong>Exam attempts</strong>{" "}
            <span style={{ color: "var(--muted)" }}>
              ({sortedAttempts.length} recorded)
            </span>
          </p>
          {sortedAttempts.map((a) => (
            <p key={a.id} style={{ margin: "3px 0", color: "var(--muted)" }}>
              {EXAM_KIND_LABELS[a.kind] || a.kind}
              {a.variant && <> • Variant {a.variant}</>}
              {a.completed_at ? (
                <>
                  {" "}• {a.score}% • {a.passed ? "Passed" : "Did not pass"} •{" "}
                  {new Date(a.completed_at).toLocaleDateString()}
                </>
              ) : (
                <> • Started {new Date(a.started_at).toLocaleDateString()} — not finished</>
              )}
            </p>
          ))}
        </div>
      )}
      {prior.length > 0 && (
        <div style={{ margin: "6px 0" }}>
          <p style={{ margin: "4px 0" }}>
            <strong>Earlier reviews of this training</strong>
          </p>
          {prior.map((d) => (
            <p key={d.id} style={{ margin: "3px 0", color: "var(--muted)" }}>
              {d.decision === "approved" ? "Approved" : "Sent back"}
              {d.decided_at && <> • {new Date(d.decided_at).toLocaleDateString()}</>}
              {d.notes && <> — {d.notes}</>}
            </p>
          ))}
        </div>
      )}
    </div>
  );
}

function EvidenceImage({ path }) {
  const [url, setUrl] = useState(null);
  const [imageError,setImageError]=useState(false);
  const [retry,setRetry]=useState(0);
  useEffect(() => {
    let active=true;
    setUrl(null);
    setImageError(false);
    (async () => {
      try{
        const { data,error } = await supabase().storage
          .from("training-evidence")
          .createSignedUrl(path, 3600);
        if(active){
          if(error||!data?.signedUrl)setImageError(true);
          else setUrl(data.signedUrl);
        }
      }catch{if(active)setImageError(true)}
    })();
    return()=>{active=false};
  }, [path,retry]);
  if(imageError)return <p role="alert">Evidence image unavailable. <button type="button" onClick={()=>setRetry(n=>n+1)}>Retry image</button></p>;
  if (!url) return <p role="status">Loading evidence image…</p>;
  return (
    <img
      src={url}
      alt="Evidence"
      onError={()=>setImageError(true)}
      style={{ maxWidth: "100%", borderRadius: 10, marginTop: 6 }}
    />
  );
}
