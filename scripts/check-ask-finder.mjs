import './check-ask-search-relevance.mjs';
// Ask-a-Question finder checks (owner ruling, 2026-12-03).
// The finder searches the app's own training — no outside AI. These
// checks pin: the page exists with its honesty states, the nav carries
// exactly one Ask entry riding in front of Training, and the search
// core ranks a real question to its lesson, labels weak matches as
// closest, and returns nothing for an off-topic question.
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { buildIndex, searchIndex, questionTokens } from "../lib/ask-finder.mjs";

const page = readFileSync("app/app/[companyId]/ask/page.js", "utf8");
const shell = readFileSync("components/AppShell.js", "utf8");

// Page: loads all three training tables, says so when the load fails,
// never renders a failed load as an empty result.
for (const needle of [
  'from("training_courses")',
  'from("training_steps")',
  'from("training_lessons")',
  "Couldn’t load the training to search",
  "No exact answer — these are the closest matches",
  "Nothing in the training matches that question yet",
  "takes you straight to the answer",
]) {
  assert.ok(page.includes(needle), `ask page keeps: ${needle}`);
}

// Nav: exactly one Ask entry, immediately in front of Training, and the
// strip still ends Settings -> App Sales -> Tier Prices -> Plans.
const navStart = shell.indexOf("const NAV = [");
const navEnd = shell.indexOf("];", navStart);
const nav = shell.slice(navStart, navEnd);
const keys = [...nav.matchAll(/key: "([a-z]+)"/g)].map((m) => m[1]);
assert.equal(keys.filter((k) => k === "ask").length, 1, "ask appears exactly once in NAV");
assert.equal(keys.indexOf("ask"), keys.indexOf("training") - 1, "ask rides right in front of training");
assert.deepEqual(keys.slice(-4), ["settings", "sales", "tierprices", "plans"], "NAV still ends Settings -> App Sales -> Tier Prices -> Plans");

// Search core against fixture training data.
const courses = [
  { id: "c1", slug: "bathroom-basics", title: "Bathroom Cleaning Basics", description: "How to clean and disinfect a bathroom", department: "Janitorial" },
  { id: "c2", slug: "chem-safety", title: "Chemical Safety", description: "Labels, dilution and protective gear", department: "Janitorial" },
];
const steps = [
  { id: "s1", course_id: "c1", step_number: 1, title: "Reading", description: "The bathroom lesson" },
  { id: "s2", course_id: "c2", step_number: 1, title: "Reading", description: "The chemical lesson" },
];
const lessons = [
  { id: "l1", step_id: "s1", kind: "reading", title: "Cleaning a bathroom mirror", body: "Spray the mirror with glass cleaner. For disinfecting the toilet, apply bowl cleaner and wait five minutes." },
  { id: "l2", step_id: "s2", kind: "reading", title: "Reading a chemical label", body: "Every chemical bottle carries a label with dilution ratios. Never mix bleach with ammonia." },
];
const index = buildIndex(courses, steps, lessons);
assert.equal(index.length, 6, "index covers courses, steps and lessons");

let r = searchIndex(index, "How do I clean a bathroom mirror?");
assert.equal(r.strong[0]?.title, "Cleaning a bathroom mirror", "a direct question finds its lesson first");
assert.equal(r.strong[0]?.href, "/training/bathroom-basics/step/1", "the answer links to the lesson's step page");

r = searchIndex(index, "what happens if I mix bleach and ammonia");
assert.equal(r.strong[0]?.title, "Reading a chemical label", "a body-text match with two question words is a strong answer");

r = searchIndex(index, "how do I fix the truck engine");
assert.equal(r.strong.length + r.closest.length, 0, "an off-topic question matches nothing — the page shows its no-match path");

assert.deepEqual(questionTokens("How do I clean a bathroom?"), ["clean", "bathroom"], "stopwords leave the question's real words");

console.log("check-ask-finder: OK");


import { readAskRows, readAskChildren } from "../lib/ask-finder.mjs";
const fullLessons=Array.from({length:1501},(_,i)=>({id:"l"+i,step_id:"s"+(i%131),title:i===1500?"Destination procedure":"Lesson "+i,body:i===1500?"Unique catalog answer":"General training"}));
const query=(data)=>({range:async(start,end)=>({data:data.slice(start,Math.min(end+1,start+100)),count:data.length})});
assert.deepEqual(await readAskRows(()=>query(fullLessons)),fullLessons);
const all=await readAskChildren(Array.from({length:131},(_,i)=>"s"+i),"step_id",batch=>query(fullLessons.filter(row=>batch.includes(row.step_id))));
assert.deepEqual(all.map(row=>row.id).sort(),fullLessons.map(row=>row.id).sort());
assert.equal(searchIndex(all.map(row=>({title:row.title,body:row.body})),"Destination procedure").strong[0].title,"Destination procedure","late catalog row remains searchable");
for(const response of [{data:[],count:1},{data:[],count:null},{data:[],count:10001},{data:[fullLessons[0],fullLessons[0]],count:2},{error:{code:"42501"}}])
  await assert.rejects(readAskRows(()=>({range:async()=>response})));
await assert.rejects(readAskChildren(["unrelated"],"step_id",()=>query(fullLessons)));
await assert.rejects(readAskRows(()=>({range:async(start)=>({data:[fullLessons[start]],count:start?3:2})})));
const crowded=Array.from({length:12},()=>({title:"destination ".repeat(15),body:""}));
crowded.push({title:"Destination procedure",body:"Complete instructions"});
assert.equal(searchIndex(crowded,"destination procedure").strong[0].title,"Destination procedure","high-scoring partials cannot crowd out a strong match");
for(const needle of ['company.id!==params.companyId','key={JSON.stringify([company.id,member.id,member.role])}','readAskChildren(c.map(row=>row.id),"course_id"','readAskChildren(s.map(row=>row.id),"step_id"','if(!active)return','setIndex(null)','disabled={!index || loadError}','lessons indexed locally'])assert.ok(page.includes(needle),needle);
console.log("Verified full local training index and relevance: OK");
