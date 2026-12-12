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
import { useCompany } from "../../../../lib/company-context";
import { supabase } from "../../../../lib/supabase";
import { buildIndex, searchIndex, snippetAround, readAskRows, readAskChildren } from "../../../../lib/ask-finder.mjs";

export default function AskQuestionPage() {
  const params=useParams();
  const {company,member,loading}=useCompany();
  if(loading||!company||!member||company.id!==params.companyId)return <p role="status">Loading your training…</p>;
  return <ScopedAsk key={JSON.stringify([company.id,member.id,member.role])}/>;
}

function ScopedAsk() {
  const params = useParams();
  const companyId = params.companyId;
  const [index, setIndex] = useState(null);
  const [courses, setCourses] = useState([]);
  const [loadError, setLoadError] = useState(false);
  const [question, setQuestion] = useState("");
  const [asked, setAsked] = useState("");

  const [retry,setRetry]=useState(0);
  const [browseCount,setBrowseCount]=useState(24);
  const [coverage,setCoverage]=useState({steps:0,lessons:0,missingCourses:0});

  useEffect(() => {
    let active=true;
    setIndex(null);
    setLoadError(false);
    setCourses([]);
    setBrowseCount(24);
    (async()=>{
      try{
        const sb=supabase();
        const c=await readAskRows(()=>sb.from("training_courses")
          .select("id, slug, title, description, department, category",{count:"exact"})
          .eq("is_active",true).order("category").order("sort_order").order("id"));
        const s=await readAskChildren(c.map(row=>row.id),"course_id",batch=>sb.from("training_steps")
          .select("id, course_id, step_number, title, description",{count:"exact"}).in("course_id",batch).order("step_number").order("id"));
        const l=await readAskChildren(s.map(row=>row.id),"step_id",batch=>sb.from("training_lessons")
          .select("id, step_id, kind, title, body",{count:"exact"}).in("step_id",batch).order("sort_order").order("id"));
        if(!active)return;
        const withSteps=new Set(s.map(row=>row.course_id));
        setCoverage({steps:s.length,lessons:l.length,missingCourses:c.filter(row=>!withSteps.has(row.id)).length});
        setCourses(c);
        setIndex(buildIndex(c,s,l));
      }catch{
        if(active){setIndex(null);setCourses([]);setLoadError(true);}
      }
    })();
    return()=>{active=false;};
  }, [companyId,retry]);

  const results = useMemo(() => {
    if (!index || !asked || loadError) return null;
    return searchIndex(index, asked);
  }, [index, asked, loadError]);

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
          disabled={!index || loadError}
          style={{ minHeight: 48, padding: "10px 22px", borderRadius: 999, border: "none", background: "var(--brand)", color: "#fff", fontWeight: 800, cursor: "pointer" }}
        >
          Find my answer
        </button>
      </form>

      {index === null && !loadError && <p style={{ color: "var(--muted)" }}>Loading your training…</p>}

      {loadError && (
        <div style={{ marginTop: 12 }}>
          <p style={{ color: "var(--muted)" }}>
            Couldn’t load the training to search — the catalog could not be verified. Check your connection and try again. The search supports up to 10,000 records per collection.
          </p>
          <button onClick={()=>setRetry(n=>n+1)} style={{ minHeight: 44, padding: "8px 16px", borderRadius: 8, cursor: "pointer" }}>
            Try again
          </button>
        </div>
      )}

      {index !== null && !loadError && <p role="status">{courses.length} active courses • {coverage.steps} steps • {coverage.lessons} lessons indexed locally{coverage.missingCourses>0? ` • ${coverage.missingCourses} courses have no stored steps yet`:""}</p>}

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
            {courses.slice(0,browseCount).map((c) => (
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
          {browseCount<courses.length&&<button type="button" onClick={()=>setBrowseCount(n=>n+24)}>Show more courses ({Math.min(browseCount,courses.length)} of {courses.length})</button>}
          <p style={{ marginTop: 16 }}>
            <Link href={`/app/${companyId}/training`} className="card-link">Open the Training Center →</Link>
          </p>
        </section>
      )}
    </div>
  );
}
