"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { supabase } from "../../../../lib/supabase";
import { useCompany } from "../../../../lib/company-context";
import { STEP_DEFS } from "../../../../lib/training";

const CATEGORY_LABELS = { cleaning: "Cleaning courses", business: "Business & management" };

export default function TrainingCenterPage() {
  const params = useParams();
  const companyId = params.companyId;
  const { member } = useCompany();
  const [courses, setCourses] = useState([]);
  const [certs, setCerts] = useState([]);
  // Load honesty (W23): a failed courses read must say so on the
  // page — it must never render as "No courses yet".
  const [loadError, setLoadError] = useState(false);

  async function load() {
    const sb = supabase();
    const { data, error } = await sb
      .from("training_courses")
      .select("*")
      .eq("is_active", true)
      .order("category")
      .order("sort_order");
    if (error) {
      setLoadError(true);
      return;
    }
    setLoadError(false);
    setCourses(data || []);
    if (member) {
      const { data: c } = await sb
        .from("training_certifications")
        .select("course_id, expires_at")
        .eq("company_id", companyId)
        .eq("member_id", member.id);
      setCerts(c || []);
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyId, member]);

  const isManager = member && (member.role === "owner" || member.role === "admin");
  const certByCourse = {};
  for (const c of certs) certByCourse[c.course_id] = c;

  const groups = {};
  for (const c of courses) {
    (groups[c.category] = groups[c.category] || []).push(c);
  }

  // W22: render every category the courses actually use — the two
  // labelled ones first, then any other category under a readable
  // heading — so a course is never loaded but invisible.
  const orderedCats = [
    ...Object.keys(CATEGORY_LABELS),
    ...Object.keys(groups).filter((c) => !(c in CATEGORY_LABELS)),
  ];
  const catLabel = (cat) =>
    CATEGORY_LABELS[cat] ||
    cat.charAt(0).toUpperCase() + cat.slice(1).replace(/_/g, " ");

  return (
    <div>
      <p className="eyebrow">TRAINING CENTER</p>
      <h2 style={{ fontSize: "1.8rem" }}>Training Academy</h2>
      <p style={{ color: "var(--muted)" }}>
        Every course follows the full 11-step path: reading, visuals, worked examples,
        practice exercises, scenario exercises, exams, practical, evidence, and manager approval.
      </p>

      {isManager && (
        <div style={{ display: "flex", gap: 10, margin: "14px 0", flexWrap: "wrap" }}>
          <Link href={`/app/${companyId}/training/approvals`} className="card-link">
            Review approvals →
          </Link>
          <Link href={`/app/${companyId}/training/records`} className="card-link">
            Training records →
          </Link>
        </div>
      )}
      {!isManager && (
        <div style={{ margin: "14px 0" }}>
          <Link href={`/app/${companyId}/training/records`} className="card-link">
            My training records →
          </Link>
        </div>
      )}

      {orderedCats.map((cat) =>
        groups[cat] && groups[cat].length > 0 ? (
          <section key={cat} style={{ marginTop: 22 }}>
            <h3>{catLabel(cat)}</h3>
            <div className="portal-grid">
              {groups[cat].map((c) => {
                const cert = certByCourse[c.id];
                const expired = cert && new Date(cert.expires_at) < new Date();
                return (
                  <Link
                    key={c.id}
                    href={`/app/${companyId}/training/${c.slug}`}
                    className="portal-card"
                    style={{ textDecoration: "none", color: "inherit", minHeight: 0 }}
                  >
                    <span className="card-kicker">{c.department}</span>
                    <h3 style={{ margin: "6px 0" }}>{c.title}</h3>
                    <p style={{ color: "var(--muted)", fontSize: "0.9rem" }}>{c.description}</p>
                    <p style={{ fontSize: "0.85rem", color: "var(--muted)", marginTop: 8 }}>
                      ~{c.estimated_hours} hrs • {STEP_DEFS.length} steps
                      {cert && !expired && <span style={{ color: "green", fontWeight: 700 }}> • Certified</span>}
                      {cert && expired && <span style={{ color: "#b45309", fontWeight: 700 }}> • Recertify</span>}
                    </p>
                  </Link>
                );
              })}
            </div>
          </section>
        ) : null
      )}

      {loadError && (
        <div style={{ marginTop: 20 }}>
          <p style={{ color: "var(--muted)" }}>
            Couldn’t load courses — check your connection and try again.
          </p>
          <button onClick={load} style={{ minHeight: 44, padding: "8px 16px", borderRadius: 8, cursor: "pointer" }}>
            Try again
          </button>
        </div>
      )}
      {courses.length === 0 && !loadError && (
        <p style={{ color: "var(--muted)", marginTop: 20 }}>
          No courses yet — check back soon.
        </p>
      )}
    </div>
  );
}
