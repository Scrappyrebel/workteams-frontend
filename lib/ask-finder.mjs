// Ask-a-Question finder (owner ruling, 2026-12-03): a person asks a
// question and the app finds the answer inside its own training — no
// outside AI is called and nothing is metered. This module is the pure
// search core: it indexes the courses, steps and lessons the app already
// holds and ranks them against the question. The page does the loading
// and the linking; everything here is testable without a browser.

const STOPWORDS = new Set([
  "a", "an", "the", "how", "do", "does", "did", "i", "you", "we", "he",
  "she", "it", "they", "to", "of", "for", "in", "on", "at", "as", "is", "are",
  "was", "were", "what", "when", "where", "why", "which", "who", "can",
  "could", "should", "would", "my", "me", "our", "your", "his", "her",
  "their", "and", "or", "if", "need", "needs", "get", "got", "use",
  "using", "with", "from", "this", "that", "there", "im", "dont", "cant",
  "about", "into", "than", "then", "so", "just", "like",
]);

export function questionTokens(question) {
  const words = String(question || "")
    .toLowerCase()
    // A possessive names the same thing without its ending: "customer's"
    // is the word "customer", not "customer" plus a stray "s" — a loose
    // one-letter token substring-matches nearly every title in the index
    // and buries the real answer.
    .replace(/['’]s\b/g, "")
    .replace(/s['’]\b/g, "s")
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
  const kept = words.filter((w) => !STOPWORDS.has(w) && w.length > 1);
  // A question made only of stopwords ("how do I...") still deserves a
  // search: fall back to the raw words rather than searching for nothing.
  return kept.length > 0 ? kept : words;
}

function norm(text) {
  return String(text || "").toLowerCase();
}

function countHits(text, token) {
  const hay = norm(text);
  if (!hay || !token) return 0;
  let hits = 0;
  let at = hay.indexOf(token);
  while (at !== -1) {
    hits += 1;
    at = hay.indexOf(token, at + token.length);
  }
  return hits;
}

// entries: [{ kind: "course" | "step" | "lesson", title, detail, body,
//             href, courseTitle }]
// Courses/steps/lessons arrive in the shapes the training pages already
// load; the page maps them into entries with buildIndex.
export function buildIndex(courses, steps, lessons) {
  const entries = [];
  const courseById = new Map();
  for (const c of courses || []) {
    courseById.set(c.id, c);
    entries.push({
      kind: "course",
      title: c.title || "",
      detail: c.description || "",
      body: "",
      href: `/training/${c.slug}`,
      courseTitle: c.title || "",
    });
  }
  const stepById = new Map();
  for (const s of steps || []) {
    stepById.set(s.id, s);
    const course = courseById.get(s.course_id);
    if (!course) continue;
    entries.push({
      kind: "step",
      title: s.title || "",
      detail: s.description || "",
      body: "",
      href: `/training/${course.slug}`,
      courseTitle: course.title || "",
    });
  }
  for (const l of lessons || []) {
    const step = stepById.get(l.step_id);
    if (!step) continue;
    const course = courseById.get(step.course_id);
    if (!course) continue;
    entries.push({
      kind: "lesson",
      title: l.title || "",
      detail: String(l.kind || "").replace(/_/g, " "),
      body: l.body || "",
      href: `/training/${course.slug}/step/${step.step_number}`,
      courseTitle: course.title || "",
    });
  }
  return entries;
}

export function searchIndex(entries, question, limit = 8) {
  const tokens = questionTokens(question);
  if (tokens.length === 0) return { strong: [], closest: [] };
  const phrase = tokens.join(" ");
  const scored = [];
  for (const e of entries || []) {
    let score = 0;
    let titleHits = 0;
    let matchedTokens = 0;
    for (const t of tokens) {
      const inTitle = countHits(e.title, t);
      const inDetail = countHits(e.detail, t);
      const inBody = countHits(e.body, t);
      if (inTitle > 0) titleHits += 1;
      if (inTitle + inDetail + inBody > 0) matchedTokens += 1;
      score += inTitle * 5;
      score += Math.min(inDetail, 2) * 2;
      score += Math.min(inBody, 3);
    }
    if (tokens.length > 1 && norm(e.title).includes(phrase)) score += 10;
    if (score > 0) scored.push({ entry: e, score, titleHits, matchedTokens });
  }
  scored.sort((a, b) => b.score - a.score);
  const top = scored.slice(0, limit);
  // "Strong" = the question's words land in a title, two or more of its
  // words land anywhere in the entry, or the score is clearly a real
  // match. Everything else is shown honestly as closest.
  const isStrong = (r) => r.titleHits > 0 || r.matchedTokens >= 2 || r.score >= 6;
  const strong = top.filter(isStrong);
  const closest = top.filter((r) => !isStrong(r));
  return {
    strong: strong.map((r) => r.entry),
    closest: closest.map((r) => r.entry),
  };
}

// A short excerpt of the lesson text around the first matching word, so
// the person sees the answer's shape before they tap through.
export function snippetAround(entry, question, length = 200) {
  const body = String(entry?.body || entry?.detail || "");
  if (!body) return "";
  const tokens = questionTokens(question);
  const lower = body.toLowerCase();
  let at = -1;
  for (const t of tokens) {
    const i = lower.indexOf(t);
    if (i !== -1 && (at === -1 || i < at)) at = i;
  }
  if (at === -1) return body.slice(0, length).trim();
  const start = Math.max(0, at - 60);
  const text = body.slice(start, start + length).trim();
  return (start > 0 ? "…" : "") + text;
}
