import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const schema = readFileSync('supabase/021_training_academy.sql', 'utf8').split('-- Storage bucket for evidence photos.')[0];
const seed = readFileSync('supabase/training_addon_stock_supervision.sql', 'utf8');
const db = new PGlite();
const rows = async (sql, params = []) => (await db.query(sql, params)).rows;
const tables = ['courses','steps','lessons','questions','practicals','enrollments','step_progress','exam_attempts','evidence','approvals','certifications'];
const snapshot = async () => Object.fromEntries(await Promise.all(tables.map(async name => [name, await rows('select * from public.training_' + name + ' order by id')])));
async function history(slug) {
  const [c] = await rows('select id from training_courses where slug=$1', [slug]);
  const [s] = await rows('select id from training_steps where course_id=$1 order by step_number limit 1', [c.id]);
  const [q] = await rows('select id from training_questions where course_id=$1 limit 1', [c.id]);
  const [e] = await rows("insert into training_enrollments(company_id,member_id,course_id,status,current_step) values ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002',$1,'certified',11) returning id", [c.id]);
  await rows("insert into training_step_progress(enrollment_id,step_id,status,score,attempts) values ($1,$2,'completed',100,1)", [e.id,s.id]);
  await rows("insert into training_exam_attempts(enrollment_id,kind,variant,question_ids,answers,score,passed) values ($1,'written','fixture',jsonb_build_array($2::text),'[0]',100,true)", [e.id,q.id]);
  await rows("insert into training_evidence(enrollment_id,notes) values ($1,'synthetic evidence')", [e.id]);
  await rows("insert into training_approvals(enrollment_id,reviewer_member_id,decision,notes) values ($1,'00000000-0000-0000-0000-000000000002','approved','synthetic approval')", [e.id]);
  await rows("insert into training_certifications(company_id,member_id,course_id,exam_variant,expires_at) values ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002',$1,'fixture','2030-01-01')", [c.id]);
}
try {
  await db.exec('create table public.companies(id uuid primary key); create table public.company_members(id uuid primary key);');
  await db.exec(schema);
  await db.exec(`
    insert into companies values ('00000000-0000-0000-0000-000000000001');
    insert into company_members values ('00000000-0000-0000-0000-000000000002');
    insert into training_courses(slug,title,description,category,department) values ('existing-fixture','Keep original','Existing course','business','Operations');
    insert into training_steps(course_id,step_number,step_key,title,description) select id,1,'reading','Original','Original' from training_courses;
    insert into training_lessons(course_id,step_id,kind,title,body) select course_id,id,'reading','Original lesson','Original content' from training_steps;
    insert into training_questions(course_id,kind,variant_group,question,choices,correct_index,explanation) select id,'written','original','Original question','["a","b"]',0,'Original explanation' from training_courses;
    insert into training_practicals(course_id,title,instructions,checklist) select id,'Original practical','Original instructions','["Original item"]' from training_courses;
  `);
  await history('existing-fixture');
  const original = await snapshot();
  assert.doesNotMatch(seed, /^\s*(?:delete|update|truncate|drop|alter|grant|revoke)\b/im);
  await db.exec(seed);
  const installed = await snapshot();
  for (const name of tables) {
    assert.deepEqual(installed[name].filter(row => original[name].some(o => o.id === row.id)), original[name], name + ': original rows retained');
  }
  const courses = installed.courses.filter(c=>c.slug!=='existing-fixture');
  assert.deepEqual(courses.map(c=>c.slug).sort(), ['inventory-stock-control','janitorial-field-supervision']);
  for (const course of courses) {
    const steps = installed.steps.filter(s=>s.course_id===course.id).sort((a,b)=>a.step_number-b.step_number);
    assert.deepEqual(steps.map(s=>s.step_key), ['reading','visual','worked_example','guided_practice','simulator','written_exam','scenario_exam','practical_final','evidence','approval','recertification']);
    const lessons = installed.lessons.filter(l=>l.course_id===course.id);
    assert.equal(lessons.length,11);
    assert.deepEqual(steps.slice(0,5).map(s=>lessons.filter(l=>l.step_id===s.id).length),[3,2,2,2,2]);
    assert.equal(lessons.filter(l=>l.media_svg?.includes('<svg')).length,1);
    assert.ok(lessons.every(l=>l.title.length>10&&l.body.length>150));
    const reading = lessons.filter(l=>l.step_id===steps[0].id);
    for (const level of ['beginner','intermediate','advanced']) assert.ok(reading.some(l=>l.body.toLowerCase().startsWith(level)),level);
    for (const [kind, count] of [['written',12],['scenario',8]]) {
      const bank=installed.questions.filter(q=>q.course_id===course.id&&q.kind===kind);
      assert.equal(bank.length,count);
      assert.equal(new Set(bank.map(q=>q.question)).size,count);
      const groups=new Map();
      const indices=[0,0,0,0];
      for(const q of bank) {
        groups.set(q.variant_group,(groups.get(q.variant_group)||0)+1);
        assert.equal(q.choices.length,4);
        assert.equal(new Set(q.choices).size,4);
        assert.ok(Number.isInteger(q.correct_index)&&q.correct_index>=0&&q.correct_index<4);
        assert.ok(q.explanation.length>25);
        indices[q.correct_index]++;
      }
      assert.equal(groups.size,count/2);
      assert.ok([...groups.values()].every(n=>n===2));
      assert.deepEqual(indices,Array(4).fill(count/4));
    }
    const practical=installed.practicals.filter(p=>p.course_id===course.id);
    assert.equal(practical.length,1);
    assert.ok(practical[0].checklist.length>=10);
    await history(course.slug);
  }
  const beforeRepeat=await snapshot();
  await db.exec(seed);
  assert.deepEqual(await snapshot(),beforeRepeat,'repeat seed must retain IDs, questions, practicals and employee history');
  console.log('Stock/supervision academy add-on: 2 courses, 22 steps, 22 lessons, 40 bank questions, 2 practicals and repeat-safe historical records verified.');
} finally {
  await db.close();
}
