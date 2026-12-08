import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read = (p) => readFileSync(p, "utf8");

// Training records depth (Depth item D-WT-49) invariants:
// * The records page historically read ONLY training_certifications,
//   so a manager saw issued certifications and nothing else — no
//   in-progress training, no exam attempts, no search, no export —
//   even though migration 021 has stored enrollments, step progress
//   and graded exam attempts since the academy launched.
// * The page now also reads training_enrollments (status, current
//   step, started_at), training_step_progress (stored completion
//   counts) and training_exam_attempts (kind, variant, score, passed,
//   dates). Displayed values are the stored values; the only labels
//   are plain words for stored statuses. Nothing is backfilled or
//   restated, and the page performs NO writes of any kind — training
//   records are compliance evidence.
// * SUPERSEDED IN PART (Wendy, walkthrough 2026-11-19, item #24):
//   managers now ASSIGN courses from this page. The no-writes rule
//   survives as no DIRECT writes — the page contains no insert /
//   update / delete / upsert call of its own; the single write path
//   is the assignment, which goes through lib/training enroll()
//   (the same path a self-start takes) with the assigning manager
//   recorded in assigned_by_member_id (migration 100). The
//   enrollments read tolerates a pre-100 database by falling back
//   to the select without that column.
// * Scope is unchanged: managers see the company's rows, everyone
//   else only their own member rows, for the new reads exactly as for
//   the certification read. The 075 alerts block and the certification
//   cards render as before (fail-soft: a failed new read leaves the
//   page exactly as it was).
// * Search filters the records on screen by employee/course; the CSV
//   export (the Hour report's Blob pattern) copies the filtered rows.
// * Certification issuing, the course player and the approvals flow
//   are untouched — approvals is a separate page (D-WT-48).

const PAGE = "app/app/[companyId]/training/records/page.js";

test("records page reads enrollments, step progress and exam attempts (021)", () => {
  const page = read(PAGE);
  for (const needle of [
    '.from("training_enrollments")',
    '.from("training_step_progress")',
    '.from("training_exam_attempts")',
    '"id, enrollment_id, kind, variant, score, passed, started_at, completed_at"',
    "STATUS_LABELS",
    ">Training in progress<",
    ">Exam attempts<",
  ]) assert.ok(page.includes(needle), `records page contains: ${needle}`);
});

test("records page scope is unchanged for every read (manager vs own)", () => {
  const page = read(PAGE);
  assert.ok(
    page.includes('if (!isManager) q = q.eq("member_id", member.id);'),
    "certifications still scope to own rows for non-managers"
  );
  assert.ok(
    page.includes('if (!isManager) eq = eq.eq("member_id", member.id);'),
    "enrollments scope to own rows for non-managers"
  );
  assert.ok(
    page.includes("company_members!training_enrollments_member_id_fkey"),
    "enrollment person comes from the stored member link"
  );
});

test("records page has no direct writes (assignment goes through lib enroll) and keeps the 075 alerts + certification rendering", () => {
  const page = read(PAGE);
  assert.ok(!/\.insert\(|\.update\(|\.delete\(|\.upsert\(/.test(page), "no direct writes on the records page");
  for (const needle of [
    'import { enroll } from "../../../../../lib/training";',
    ">Assign a course<",
    "assigned_by_member_id",
    "Assigned by",
  ]) assert.ok(page.includes(needle), `records page contains: ${needle}`);
  for (const needle of [
    'sb.rpc("refresh_training_certification_alerts"',
    '.from("training_certifications")',
    '"No certifications yet."',
    "Certified ",
    " — expired, recertify",
  ]) assert.ok(page.includes(needle), `records page keeps: ${needle}`);
});

test("records page has search and the Hour-report-style CSV export of stored rows", () => {
  const page = read(PAGE);
  for (const needle of [
    'type="search"',
    "Search by employee or course…",
    "function exportCsv()",
    'new Blob([lines.join("\\n")], { type: "text/csv" })',
    ">Export CSV</button>",
    '"Written exam attempt"',
    '"Scenario exam attempt"',
    '"Course progress"',
  ]) assert.ok(page.includes(needle), `records page contains: ${needle}`);
});

import { readTrainingRows, readTrainingBatches, missingTrainingAssignerColumn, trainingCsvCell } from "../lib/training-record-read.mjs";
const fixture = Array.from({length:1251},(_,i)=>({id:String(i),enrollment_id:String(i%131)}));
const query = (rows,cap=100) => ({range:async(start,end)=>({data:rows.slice(start,Math.min(end+1,start+cap)),count:rows.length})});

test("training reads recover every record under a server row cap", async () => {
  assert.deepEqual(await readTrainingRows(()=>query(fixture)),fixture);
  const ids=Array.from({length:131},(_,i)=>String(i));
  const results=await readTrainingBatches(ids,batch=>query(fixture.filter(r=>batch.includes(r.enrollment_id))));
  assert.deepEqual(results.map(r=>r.id).sort(),fixture.map(r=>r.id).sort());
  assert.deepEqual(await readTrainingRows(()=>query([])),[]);
});

test("training records reject unverified, partial, duplicate or unrelated data", async () => {
  for(const result of [
    {data:[],count:1},{data:[],count:null},{data:[],count:10001},
    {data:[fixture[0],fixture[0]],count:2},{data:null,count:0},
    {error:{code:"42501"},data:[],count:0},
  ]) await assert.rejects(readTrainingRows(()=>({range:async()=>result})));
  await assert.rejects(readTrainingBatches(["0"],()=>query([fixture[1]])));
  await assert.rejects(readTrainingRows(()=>({range:async(start)=>({data:[fixture[start]],count:start?3:2})})));
});

test("only a confirmed missing assigner column permits a legacy read", () => {
  assert.equal(missingTrainingAssignerColumn({code:"42703",message:"column assigned_by_member_id does not exist"}),true);
  assert.equal(missingTrainingAssignerColumn({code:"PGRST204",message:"assigned_by_member_id missing"}),true);
  assert.equal(missingTrainingAssignerColumn({code:"42501",message:"assigned_by_member_id"}),false);
  assert.equal(missingTrainingAssignerColumn({code:"42703",message:"other field"}),false);
});

test("record CSV neutralizes spreadsheet formulas and requires verified manager scope", () => {
  assert.equal(trainingCsvCell(" =SUM(A1)"),'\u0022\u0027 =SUM(A1)\u0022');
  assert.equal(trainingCsvCell('a"b'),'"a""b"');
  const page=read(PAGE);
  for(const needle of [
    'if(!isManager||readState!=="ready")return;',
    '{isManager&&<button onClick={exportCsv}',
    'if(!isManager||readState!=="ready"||!assignmentReady)return;',
    'company.id!==params.companyId',
    'key={JSON.stringify([company.id,member.id,member.role])}',
    'Alert refresh is unavailable. Showing stored certification alerts.',
    'enroll(companyId, person.id, course.id, stepRows || [], member.id)',
  ]) assert.ok(page.includes(needle),needle);
});
