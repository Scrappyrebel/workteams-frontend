import { supabase } from "./supabase";

// The 11-step teaching sequence every substantial course follows.
export const STEP_DEFS = [
  { n: 1, key: "reading", label: "Reading", desc: "Full textbook-style lesson: terms, purpose, procedures, risks." },
  { n: 2, key: "visual", label: "Visual reinforcement", desc: "Diagrams and labeled illustrations that reinforce the reading." },
  { n: 3, key: "worked_example", label: "Worked example", desc: "A complete example worked start to finish." },
  { n: 4, key: "guided_practice", label: "Practice exercises", desc: "Written practice exercises with answers to check yourself against." },
  { n: 5, key: "simulator", label: "Scenario exercises", desc: "Written what-would-you-do scenarios with the right call explained." },
  { n: 6, key: "written_exam", label: "Written exam", desc: "Randomized questions, 80% to pass." },
  { n: 7, key: "scenario_exam", label: "Scenario exam", desc: "What would you do? Graded scenarios, 80% to pass." },
  { n: 8, key: "practical_final", label: "Practical final", desc: "Demonstrate the work against a checklist." },
  { n: 9, key: "evidence", label: "Evidence submission", desc: "Upload photos/proof of the practical." },
  { n: 10, key: "approval", label: "Manager approval", desc: "A manager reviews and approves." },
  { n: 11, key: "recertification", label: "Recertification", desc: "Stay current — renew before expiry." },
];

export async function getCourse(slug) {
  const sb = supabase();
  const { data: course, error: courseError } = await sb
    .from("training_courses")
    .select("*")
    .eq("slug", slug)
    .eq("is_active", true)
    .maybeSingle();
  if (courseError) throw new Error("Could not load this training course.");
  if (!course) return null;
  const { data: steps, error: stepsError } = await sb
    .from("training_steps")
    .select("*")
    .eq("course_id", course.id)
    .order("step_number");
  if (stepsError) throw new Error("Could not load the training steps.");
  if (!Array.isArray(steps) || steps.length === 0) {
    throw new Error("This training course has no steps yet. Ask management to finish the course material.");
  }
  return { course, steps };
}

export async function getEnrollment(companyId, memberId, courseId) {
  const sb = supabase();
  const { data, error } = await sb
    .from("training_enrollments")
    .select("*")
    .eq("company_id", companyId)
    .eq("member_id", memberId)
    .eq("course_id", courseId)
    .maybeSingle();
  if (error) throw new Error("Could not load your training enrollment.");
  return data || null;
}

export async function enroll(companyId, memberId, courseId, steps, assignedByMemberId = null) {
  const sb = supabase();
  // assignedByMemberId is set only when a manager assigns the course
  // to someone (Wendy, walkthrough 2026-11-19, #24; migration 100).
  // If the database has not run 100 yet, the insert that names the
  // assigner fails on that column — retry without it, so the
  // assignment itself still lands.
  const base = { company_id: companyId, member_id: memberId, course_id: courseId };
  let { data: enrollment, error } = await sb
    .from("training_enrollments")
    .insert(assignedByMemberId ? { ...base, assigned_by_member_id: assignedByMemberId } : base)
    .select()
    .single();
  if (error && assignedByMemberId && /assigned_by/.test(error.message || "")) {
    ({ data: enrollment, error } = await sb
      .from("training_enrollments")
      .insert(base)
      .select()
      .single());
  }
  if (error) throw error;
  // Step 1 available, rest locked.
  for (const s of steps) {
    const { error: progressError } = await sb.from("training_step_progress").insert({
      enrollment_id: enrollment.id,
      step_id: s.id,
      status: s.step_number === 1 ? "available" : "locked",
    });
    if (progressError) throw new Error("Could not create the training progress record.");
  }
  return enrollment;
}

export async function completeStep(enrollmentId, stepId, score = null) {
  const sb = supabase();
  const { data: cur, error: currentError } = await sb
    .from("training_step_progress")
    .select("attempts")
    .eq("enrollment_id", enrollmentId)
    .eq("step_id", stepId)
    .single();
  if (currentError) throw new Error("Could not load this training step progress.");
  const { error } = await sb
    .from("training_step_progress")
    .update({
      status: "completed",
      score,
      completed_at: new Date().toISOString(),
      attempts: (cur?.attempts || 0) + 1,
    })
    .eq("enrollment_id", enrollmentId)
    .eq("step_id", stepId);
  if (error) throw new Error("Could not save this training step.");

}

export async function unlockNext(enrollmentId, completedStepNumber) {
  const sb = supabase();
  const { data: rows, error: rowsError } = await sb
    .from("training_step_progress")
    .select("id, training_steps!inner(step_number)")
    .eq("enrollment_id", enrollmentId);
  if (rowsError) throw new Error("Could not load the next training step.");
  const target = (rows || []).find((r) => r.training_steps.step_number === completedStepNumber + 1);
  if (target) {
    const { error } = await sb.from("training_step_progress").update({ status: "available" }).eq("id", target.id);
    if (error) throw new Error("Could not unlock the next training step.");
  }
  const { error } = await sb
    .from("training_enrollments")
    .update({ current_step: Math.min(completedStepNumber + 1, 11) })
    .eq("id", enrollmentId);
  if (error) throw new Error("Could not update your training progress.");
}
