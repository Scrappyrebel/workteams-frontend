// Exercise the exact seed source against disposable PostgreSQL, never a live database.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";

const sql = (name) => readFileSync(new URL("../supabase/" + name, import.meta.url), "utf8");
const seeds = readdirSync(new URL("../supabase/", import.meta.url))
  .filter((name) => /^seed_training_.*\.sql$/.test(name))
  .sort((a, b) => Number(a.includes("visuals_round2")) - Number(b.includes("visuals_round2")));
const db = new PGlite();
try {
  await db.exec("create table public.companies(id uuid primary key); create table public.company_members(id uuid primary key);");
  await db.exec(sql("021_training_academy.sql").split("-- Storage bucket for evidence photos.")[0]);
  const seed = async () => {
    for (const name of seeds) {
      try { await db.exec(sql(name)); }
      catch (error) { throw new Error(name + ": " + error.message); }
    }
  };
  await seed();
  const { rows: courses } = await db.query("select id, slug from training_courses order by slug");
  assert.equal(courses.length, 15);
  for (const { id, slug } of courses) {
    const { rows: steps } = await db.query("select step_number, id from training_steps where course_id=$1 order by step_number", [id]);
    assert.deepEqual(steps.map(s => s.step_number), Array.from({length: 11}, (_, i) => i+1), slug);
    for (const step of steps.slice(0, 5)) {
      const { rows } = await db.query("select count(*)::int as n from training_lessons where course_id=$1 and step_id=$2", [id, step.id]);
      assert.ok(rows[0].n > 0, slug + " step " + step.step_number);
    }
    const { rows: questions } = await db.query("select kind, choices, correct_index from training_questions where course_id=$1", [id]);
    assert.ok(questions.filter(q => q.kind === "written").length >= 12, slug);
    assert.ok(questions.filter(q => q.kind === "scenario").length >= 6, slug);
    for (const q of questions) assert.ok(Array.isArray(q.choices) && q.correct_index >= 0 && q.correct_index < q.choices.length, slug);
    const { rows: practicals } = await db.query("select checklist from training_practicals where course_id=$1", [id]);
    assert.ok(practicals.length && practicals.every(p => Array.isArray(p.checklist) && p.checklist.length), slug);
  }
  // Seed synthetic member history with real catalog IDs; no production connection.
  const company = "00000000-0000-4000-8000-000000000001";
  const member = "00000000-0000-4000-8000-000000000002";
  await db.query("insert into companies values ($1)", [company]);
  await db.query("insert into company_members values ($1)", [member]);
  await db.query("insert into training_enrollments(company_id,member_id,course_id,status,current_step) select $1,$2,id,'certified',11 from training_courses", [company,member]);
  await db.exec(`
    insert into training_step_progress(enrollment_id,step_id,status,score) select e.id,s.id,'completed',100 from training_enrollments e join training_steps s on s.course_id=e.course_id where s.step_number=1;
    insert into training_exam_attempts(enrollment_id,kind,variant,question_ids,score,passed) select e.id,'written','synthetic',jsonb_agg(q.id order by q.id),100,true from training_enrollments e join training_questions q on q.course_id=e.course_id and q.kind='written' group by e.id;
    insert into training_certifications(company_id,member_id,course_id,expires_at) select company_id,member_id,course_id,now()+interval '1 year' from training_enrollments;
    insert into training_evidence(enrollment_id,notes) select id,'synthetic evidence' from training_enrollments;
    insert into training_approvals(enrollment_id,reviewer_member_id,decision) select id,member_id,'approved' from training_enrollments;
  `);
  const tables = ["training_courses","training_steps","training_lessons","training_questions","training_practicals","training_enrollments","training_step_progress","training_exam_attempts","training_certifications","training_evidence","training_approvals"];
  const snapshot = async () => {
    const result = {};
    for (const table of tables) {
      // Full historical rows must remain intact; stable catalog IDs prevent orphaned progress/attempts.
      const fields = tables.indexOf(table) < 5 ? "id" : "*";
      result[table] = (await db.query("select " + fields + " from " + table + " order by id")).rows;
    }
    return result;
  };
  const before = await snapshot();
  await seed();
  assert.deepEqual(await snapshot(), before, "re-seeding must preserve catalog IDs and member history without duplication");
  console.log("Training seed execution: 15 courses, 165 steps, complete lesson/exam/practical content, stable IDs and preserved synthetic history on rerun.");
} finally {
  await db.close();
}
