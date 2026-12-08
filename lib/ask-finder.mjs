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

const ALIASES = new Map([
  ["cleaning", "clean"], ["disinfecting", "disinfect"],
  ["clocking", "clock"], ["clocked", "clock"], ["saved", "save"],
  ["saving", "save"], ["uploaded", "upload"], ["uploading", "upload"],
  ["passwords", "password"], ["doesnt", "cannot"], ["cant", "cannot"],
  ["can't", "cannot"], ["doesn't", "cannot"], ["don't", "not"],
]);

function wordTokens(text) {
  return (
    String(text || "")
      .normalize("NFKC")
      .toLowerCase().replace(/['’]s\b/g,"")
      .replace(/’/g, "'")
      .match(/[\p{L}\p{N}]+(?:'[\p{L}]+)?/gu) || []
  ).map((word) =>
    ALIASES.get(word) ||
    (word.length > 4 && word.endsWith("ies")
      ? word.slice(0, -3) + "y"
      : word.length > 3 && word.endsWith("s") && !word.endsWith("ss")
        ? word.slice(0, -1)
        : word),
  );
}

export function questionTokens(question) {
  // Empty/vague stopword-only questions never become confident training hits.
  return [
    ...new Set(
      wordTokens(question).filter(
        (word) =>
          !STOPWORDS.has(word) &&
          !["please", "help", "tell", "show", "say", "says", "trying", "want"].includes(word),
      ),
    ),
  ];
}

function norm(text) {
  return String(text || "").toLowerCase().replace(/['’]s\b/g,"");
}

const cachedCounts = new WeakMap();
function entryCounts(entry) {
  const values = [entry.title, entry.detail, entry.body];
  const old = cachedCounts.get(entry);
  if (old && old.values.every((value, index) => value === values[index])) return old.counts;
  const counts = values.map((text) => {
    const map = new Map();
    for (const word of wordTokens(text)) map.set(word, (map.get(word) || 0) + 1);
    return map;
  });
  cachedCounts.set(entry, { values, counts });
  return counts;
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
    const [titleCounts, detailCounts, bodyCounts] = entryCounts(e);
    let score = 0;
    let titleHits = 0;
    let matchedTokens = 0;
    for (const t of tokens) {
      const inTitle = titleCounts.get(t) || 0;
      const inDetail = detailCounts.get(t) || 0;
      const inBody = bodyCounts.get(t) || 0;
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
  // A strong label requires most distinct question terms, not one title
  // word or repeated generic text. Partial matches remain explicitly closest.
  const isStrong = (r) => {
    const coverage = r.matchedTokens / tokens.length;
    return tokens.length === 1 ? r.titleHits === 1 : coverage >= 0.7 && r.matchedTokens >= 2;
  };
  // A highly repeated but partial term must not crowd a more complete
  // answer out of the result window before coverage is considered.
  const strong = scored.filter(isStrong).slice(0, limit);
  const closest = scored.filter(r=>!isStrong(r)).slice(0, Math.max(0,limit-strong.length));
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
  const lower = body.toLowerCase().replace(/['’]s\b/g,"");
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


// Only the existing active catalog is searched. Verify all rows before
// calling the index complete (API row caps can be smaller than requested).
export async function readAskRows(query) {
  const rows=[],seen=new Set();let count=null;
  do{
    const r=await query().range(rows.length,rows.length+249);
    if(r.error||!Array.isArray(r.data)||!Number.isInteger(r.count)||r.count<0||r.count>10000||
      (count!==null&&count!==r.count))throw new Error("Training catalog could not be verified");
    count=r.count;
    if(!r.data.length&&rows.length<count)throw new Error("Training catalog is incomplete");
    for(const row of r.data){
      if(!row.id||seen.has(row.id))throw new Error("Training catalog is inconsistent");
      seen.add(row.id);rows.push(row);
    }
    if(rows.length>count)throw new Error("Training catalog is inconsistent");
  }while(rows.length<count);
  return rows;
}

export async function readAskChildren(parentIds,parentKey,query){
  const rows=[],seen=new Set(),parents=[...new Set(parentIds)];
  for(let i=0;i<parents.length;i+=100){
    const batch=parents.slice(i,i+100),expected=new Set(batch);
    const result=await readAskRows(()=>query(batch));
    for(const row of result){
      if(!expected.has(row[parentKey])||seen.has(row.id))throw new Error("Unrelated training material");
      seen.add(row.id);rows.push(row);
    }
    if(rows.length>10000)throw new Error("Training catalog exceeds verification limit");
  }
  return rows;
}
