"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { getCourse, getEnrollment } from "../../../../../lib/training-catalog-reads";
import { useCompany } from "../../../../../lib/company-context";
import {
  STEP_DEFS,

  enroll,
} from "../../../../../lib/training";
import {
  courseOutlineRows,
  courseProgressSummary,
} from "../../../../../lib/training-course-outline.mjs";

export default function CoursePage() {
  const {companyId, slug} = useParams();
  const {member} = useCompany();
  return <CourseDetails key={JSON.stringify([companyId, member?.id, slug])} />;
}

function CourseDetails() {
  const params = useParams();
  const companyId = params.companyId;
  const slug = params.slug;
  const { company, member, loading } = useCompany();
  const [data, setData] = useState(null);
  const [notFound, setNotFound] = useState(false);
  const [enrollment, setEnrollment] = useState(null);
  const [progress, setProgress] = useState({});
  const [busy, setBusy] = useState(false);

  const [loadError, setLoadError] = useState("");

  async function load() {
    setLoadError("");
    setNotFound(false);
    setData(null);
    setEnrollment(null);
    setProgress({});
    try {
      const d = await getCourse(slug);
      if (!d) setNotFound(true);
      if (!d) return;
      const e = await getEnrollment(companyId, member.id, d.course.id);
      const map = {};
      if (e) {
        const { supabase } = await import("../../../../../lib/supabase");
        const { data: p, error: progressError } = await supabase()
          .from("training_step_progress")
          .select("step_id, status, score, attempts")
          .eq("enrollment_id", e.id);
        if (progressError) throw new Error("Could not load your training progress.");
        if (d.steps.length > 0 && (p || []).length === 0) {
          throw new Error("Your training progress is missing. Ask management to repair this enrollment.");
        }
        for (const row of p || []) map[row.step_id] = row;
      }
      setData(d);
      setEnrollment(e);
      setProgress(map);
    } catch (err) {
      console.error("WorkTeams course load failed", err);
      setLoadError(err?.message || "Training could not be loaded. Try again.");
    }
  }

  useEffect(() => {
    if (loading || !member) return;
    void load();
  }, [loading, member, slug, companyId]);

  async function start() {
    setBusy(true);
    try {
      const e = await enroll(companyId, member.id, data.course.id, data.steps);
      setEnrollment(e);
      const map = {};
      for (const s of data.steps) {
        map[s.id] = { status: s.step_number === 1 ? "available" : "locked", score: null, attempts: 0 };
      }
      setProgress(map);
    } catch (err) {
      alert("Could not enroll: " + err.message);
    }
    setBusy(false);
  }

  if (loadError) {
    return (
      <div role="alert" style={{ marginTop: 16 }}>
        <p>{loadError}</p>
        <button type="button" onClick={() => void load()}>Try again</button>
      </div>
    );
  }
  if (loading || (!data && !notFound)) return <p>Loading…</p>;
  if (notFound) {
    return (
      <div>
        <Link href={`/app/${companyId}/training`} className="card-link">← Training Center</Link>
        <h2 style={{ fontSize: "1.8rem", marginTop: 12 }}>Course not found</h2>
        <p style={{ color: "var(--muted)" }}>
          This training course could not be found. It may have been renamed or is no longer offered.
        </p>
        <Link
          href={`/app/${companyId}/training`}
          style={{ background: "var(--brand)", color: "#fff", fontWeight: 700, padding: "10px 22px", borderRadius: 999, textDecoration: "none", display: "inline-block", marginTop: 8 }}
        >
          Browse the Training Center
        </Link>
      </div>
    );
  }
  const { course, steps } = data;
  const outlineRows = courseOutlineRows(steps, STEP_DEFS);
  const progressSummary = courseProgressSummary(steps, progress);

  return (
    <div>
      <Link href={`/app/${companyId}/training`} className="card-link">← Training Center</Link>
      <p className="eyebrow" style={{ marginTop: 12 }}>{course.department}</p>
      <h2 style={{ fontSize: "1.8rem" }}>{course.title}</h2>
      <p style={{ color: "var(--muted)" }}>{course.description}</p>
      <p style={{ fontSize: "0.9rem", color: "var(--muted)" }}>
        ~{course.estimated_hours} hours • Recertification every {course.recert_months} months
      </p>

      {!enrollment ? (
        <>
        <button
          onClick={start}
          disabled={busy}
          style={{ background: "var(--brand)", color: "#fff", fontWeight: 800, padding: "12px 26px", borderRadius: 999, border: "none", marginTop: 12 }}
        >
          {busy ? "Enrolling…" : "Start this course"}
        </button>
          {outlineRows.length > 0 && (
            <div style={{ marginTop: 20 }}>
              <h3 style={{ fontSize: "1.1rem", margin: "0 0 8px" }}>What this course covers</h3>
              <div style={{ display: "grid", gap: 10 }}>
                {outlineRows.map((row) => (
                  <div key={row.step_number} className="portal-card" style={{ minHeight: 0 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                      <span
                        style={{
                          width: 30, height: 30, borderRadius: "50%",
                          display: "inline-flex", alignItems: "center", justifyContent: "center",
                          background: "var(--brand)",
                          color: "#fff", fontWeight: 800, flexShrink: 0,
                        }}
                      >
                        {row.step_number}
                      </span>
                      <div style={{ flex: 1 }}>
                        <strong>{row.label}</strong>
                        <p style={{ color: "var(--muted)", fontSize: "0.88rem", margin: "2px 0 0" }}>
                          {row.desc}
                        </p>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      ) : (
        <div style={{ marginTop: 16, display: "grid", gap: 10 }}>
          <p style={{ color: "var(--muted)", margin: 0 }}>
            Your progress: {progressSummary.completed} of {progressSummary.total} steps completed ({progressSummary.percent}%)
          </p>
          {enrollment.status === "certified" && (
            <p style={{ color: "green", fontWeight: 700 }}>✓ Certified — nice work.</p>
          )}
          {enrollment.status === "pending_approval" && (
            <p style={{ color: "#b45309", fontWeight: 700 }}>Submitted — waiting on manager approval.</p>
          )}
          {steps.map((s) => {
            const p = progress[s.id] || { status: "locked" };
            const def = STEP_DEFS.find((d) => d.n === s.step_number) || {};
            const locked = p.status === "locked";
            const done = p.status === "completed";
            return (
              <div
                key={s.id}
                className="portal-card"
                style={{ minHeight: 0, opacity: locked ? 0.55 : 1 }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <span
                    style={{
                      width: 30, height: 30, borderRadius: "50%",
                      display: "inline-flex", alignItems: "center", justifyContent: "center",
                      background: done ? "green" : locked ? "#e5e7eb" : "var(--brand)",
                      color: "#fff", fontWeight: 800, flexShrink: 0,
                    }}
                  >
                    {done ? "✓" : s.step_number}
                  </span>
                  <div style={{ flex: 1 }}>
                    <strong>{def.label || s.title}</strong>
                    <p style={{ color: "var(--muted)", fontSize: "0.88rem", margin: "2px 0 0" }}>
                      {s.description || def.desc}
                      {p.score != null && ` • Score: ${p.score}%`}
                      {p.attempts > 1 && ` • Attempts: ${p.attempts}`}
                    </p>
                  </div>
                  {!locked && !done && (
                    <Link
                      href={`/app/${companyId}/training/${slug}/step/${s.step_number}`}
                      style={{ background: "var(--brand)", color: "#fff", fontWeight: 700, padding: "8px 18px", borderRadius: 999, textDecoration: "none", whiteSpace: "nowrap" }}
                    >
                      {p.status === "in_progress" ? "Continue" : "Begin"}
                    </Link>
                  )}
                  {done && s.step_number <= 9 && (
                    <Link
                      href={`/app/${companyId}/training/${slug}/step/${s.step_number}`}
                      className="card-link"
                      style={{ whiteSpace: "nowrap" }}
                    >
                      Review
                    </Link>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
