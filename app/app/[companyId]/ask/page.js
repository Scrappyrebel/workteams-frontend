"use client";

// Ask a Question (owner ruling, 2026-12-03): one place in the app where
// a person asks a question and the app finds the answer inside its own
// training. No outside AI is called — the search runs on this phone
// against the courses, steps and lessons the app already holds, and
// each answer links straight to the lesson it lives in. When nothing
// matches, the page says so and points to the Training Center and to a
// manager — never a dead end, never a silent empty list.

import FieldPractice from "../../../../components/FieldPractice";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { supabase } from "../../../../lib/supabase";
import { buildIndex, searchIndex, snippetAround } from "../../../../lib/ask-finder.mjs";

export default function AskQuestionPage() {
  const params = useParams();
  const companyId = params.companyId;
  const [index, setIndex] = useState(null);
  const [courses, setCourses] = useState([]);
  const [loadError, setLoadError] = useState(false);
  const [question, setQuestion] = useState("");
  const [asked, setAsked] = useState("");

  async function load() {
    const sb = supabase();
    const [c, s, l] = await Promise.all([
      sb.from("training_courses").select("id, slug, title, description, department, category").eq("is_active", true).order("category").order("sort_order"),
      sb.from("training_steps").select("id, course_id, step_number, title, description").order("step_number"),
      sb.from("training_lessons").select("id, step_id, kind, title, body").order("sort_order"),
    ]);
    if (c.error || s.error || l.error) {
      setLoadError(true);
      return;
    }
    setLoadError(false);
    setCourses(c.data || []);
    setIndex(buildIndex(c.data || [], s.data || [], l.data || []));
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyId]);

  const results = useMemo(() => {
    if (!index || !asked) return null;
    return searchIndex(index, asked);
  }, [index, asked]);

  function ask(q) {
    const value = String(q ?? question).trim();
    if (!value) return;
    setQuestion(value);
    setAsked(value);
  }

  const kindLabel = (e) =>
    e.kind === "course" ? "Course" : e.kind === "step" ? "Course step" : "Lesson";

  function ResultCard({ e }) {
    const snippet = snippetAround(e, asked);
    return (
      <Link
        href={`/app/${companyId}${e.href}`}
        className="portal-card"
        style={{ textDecoration: "none", color: "inherit", minHeight: 0, display: "block", marginBottom: 12 }}
      >
        <span className="card-kicker">{kindLabel(e)}{e.courseTitle && e.kind !== "course" ? ` • ${e.courseTitle}` : ""}</span>
        <h3 style={{ margin: "6px 0" }}>{e.title}</h3>
        {snippet && (
          <p style={{ color: "var(--muted)", fontSize: "0.92rem", lineHeight: 1.55 }}>{snippet}</p>
        )}
        <p style={{ fontSize: "0.85rem", fontWeight: 700, marginTop: 8 }}>Open the answer →</p>
      </Link>
    );
  }

  return (
    <div>
      <p className="eyebrow">ASK A QUESTION</p>
      <h2 style={{ fontSize: "1.8rem" }}>Find an answer in your training</h2>
      <FieldPractice initial="training" question={asked} />
      <p style={{ color: "var(--muted)" }}>
        Type your question. The app searches the training lessons already in
        WorkTeams and takes you straight to the answer — nothing is sent to an
        outside AI.
      </p>

      <form
        onSubmit={(ev) => { ev.preventDefault(); ask(); }}
        style={{ display: "flex", gap: 10, margin: "18px 0", flexWrap: "wrap" }}
      >
        <input
          type="search"
          value={question}
          onChange={(ev) => setQuestion(ev.target.value)}
          placeholder="e.g. How do I clean a bathroom?"
          aria-label="Your question"
          style={{ flex: "1 1 260px", minHeight: 48, padding: "10px 14px", borderRadius: 10, border: "1px solid var(--line)", fontSize: "1rem" }}
        />
        <button
          type="submit"
          style={{ minHeight: 48, padding: "10px 22px", borderRadius: 999, border: "none", background: "var(--brand)", color: "#fff", fontWeight: 800, cursor: "pointer" }}
        >
          Find my answer
        </button>
      </form>

      {index === null && !loadError && <p style={{ color: "var(--muted)" }}>Loading your training…</p>}

      {loadError && (
        <div style={{ marginTop: 12 }}>
          <p style={{ color: "var(--muted)" }}>
            Couldn’t load the training to search — check your connection and try again.
          </p>
          <button onClick={load} style={{ minHeight: 44, padding: "8px 16px", borderRadius: 8, cursor: "pointer" }}>
            Try again
          </button>
        </div>
      )}

      {index !== null && courses.length === 0 && !loadError && (
        <p style={{ color: "var(--muted)", marginTop: 12 }}>
          No training is loaded in this app yet, so there is nothing to search.
          Ask your manager where your training lives.
        </p>
      )}

      {results && results.strong.length > 0 && (
        <section style={{ marginTop: 10 }}>
          <h3>Answers in your training</h3>
          <div style={{ marginTop: 10 }}>
            {results.strong.map((e, i) => <ResultCard key={`${e.href}-${i}`} e={e} />)}
          </div>
        </section>
      )}

      {results && results.strong.length === 0 && results.closest.length > 0 && (
        <section style={{ marginTop: 10 }}>
          <h3>No exact answer — these are the closest matches</h3>
          <div style={{ marginTop: 10 }}>
            {results.closest.map((e, i) => <ResultCard key={`${e.href}-${i}`} e={e} />)}
          </div>
        </section>
      )}

      {results && results.strong.length === 0 && results.closest.length === 0 && (
        <section style={{ marginTop: 10 }}>
          <p style={{ color: "var(--muted)" }}>
            Nothing in the training matches that question yet. Try different
            words, browse the courses below, or ask your manager — if the
            answer should be in the training, a manager can have it added.
          </p>
        </section>
      )}

      {index !== null && courses.length > 0 && (
        <section style={{ marginTop: 26 }}>
          <h3>Browse all training</h3>
          <div className="portal-grid" style={{ marginTop: 10 }}>
            {courses.map((c) => (
              <Link
                key={c.id}
                href={`/app/${companyId}/training/${c.slug}`}
                className="portal-card"
                style={{ textDecoration: "none", color: "inherit", minHeight: 0 }}
              >
                <span className="card-kicker">{c.department}</span>
                <h3 style={{ margin: "6px 0" }}>{c.title}</h3>
                <p style={{ color: "var(--muted)", fontSize: "0.9rem" }}>{c.description}</p>
              </Link>
            ))}
          </div>
          <p style={{ marginTop: 16 }}>
            <Link href={`/app/${companyId}/training`} className="card-link">Open the Training Center →</Link>
          </p>
        </section>
      )}
    </div>
  );
}
