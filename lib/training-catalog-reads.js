import { supabase } from "./supabase";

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

