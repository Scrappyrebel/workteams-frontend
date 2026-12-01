import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { checkRateLimit, clientIp } from "../../../../lib/rate-limit";
import { DEFAULT_TRAINING_SPLIT } from "../../../../lib/temp-safety";

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

// Manager-only temp safety records (C1): the workers' comp class code
// on the job order, the per-assignment OSHA training split, and the
// injury/incident log.

async function managerDb(req, companyId) {
  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/, "");
  if (!token) return { error: "Sign in required." };
  const sb = createClient(SUPABASE_URL, ANON_KEY, {
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return { error: "Sign in required." };
  const db = createClient(SUPABASE_URL, SERVICE_KEY);
  const { data: ok } = await db.rpc("is_company_manager", { p_company_id: companyId });
  let isMgr = !!ok;
  if (!isMgr) {
    const { data: m } = await db
      .from("company_members")
      .select("role")
      .eq("company_id", companyId)
      .eq("user_id", user.id)
      .maybeSingle();
    isMgr = !!m && ["owner", "admin", "manager"].includes(m.role);
  }
  if (!isMgr) return { error: "Managers only." };
  return { db, user };
}

// GET ?companyId=&jobRequestId= -> comp code, splits per assignment, incidents
export async function GET(req) {
  try {
    const rl = checkRateLimit(`temp-safety:${clientIp(req)}`, { limit: 60, windowMs: 60_000 });
    if (!rl.ok) return NextResponse.json({ error: "Too many requests." }, { status: 429 });
    const { searchParams } = new URL(req.url);
    const companyId = searchParams.get("companyId");
    const jobRequestId = searchParams.get("jobRequestId");
    if (!companyId || !jobRequestId) {
      return NextResponse.json({ error: "companyId and jobRequestId are required." }, { status: 400 });
    }
    const { db, error } = await managerDb(req, companyId);
    if (error) return NextResponse.json({ error }, { status: 403 });

    const { data: request } = await db
      .from("temp_job_requests")
      .select("id, workers_comp_class_code")
      .eq("id", jobRequestId)
      .eq("company_id", companyId)
      .maybeSingle();
    if (!request) return NextResponse.json({ error: "Job request not found." }, { status: 404 });

    const { data: assignments } = await db
      .from("temp_assignments")
      .select("id, member_id, status")
      .eq("job_request_id", jobRequestId);
    const assignmentIds = (assignments || []).map((a) => a.id);

    let splits = [];
    if (assignmentIds.length) {
      const { data } = await db
        .from("temp_training_splits")
        .select("*")
        .eq("company_id", companyId)
        .in("assignment_id", assignmentIds)
        .order("topic", { ascending: true });
      splits = data || [];
    }
    const { data: incidents } = await db
      .from("temp_incidents")
      .select("*")
      .eq("company_id", companyId)
      .eq("job_request_id", jobRequestId)
      .order("incident_date", { ascending: false });

    return NextResponse.json({
      workers_comp_class_code: request.workers_comp_class_code || "",
      assignments: assignments || [],
      splits,
      incidents: incidents || [],
    });
  } catch {
    return NextResponse.json({ error: "Safety records unavailable." }, { status: 500 });
  }
}

// POST actions: set_comp_code | seed_split | save_split | add_incident | update_incident
export async function POST(req) {
  try {
    const rl = checkRateLimit(`temp-safety:${clientIp(req)}`, { limit: 60, windowMs: 60_000 });
    if (!rl.ok) return NextResponse.json({ error: "Too many requests." }, { status: 429 });
    const b = await req.json();
    const { companyId, action } = b;
    if (!companyId || !action) {
      return NextResponse.json({ error: "companyId and action are required." }, { status: 400 });
    }
    const { db, user, error } = await managerDb(req, companyId);
    if (error) return NextResponse.json({ error }, { status: 403 });

    if (action === "set_comp_code") {
      const { jobRequestId } = b;
      if (!jobRequestId) return NextResponse.json({ error: "jobRequestId required." }, { status: 400 });
      const { error: upErr } = await db
        .from("temp_job_requests")
        .update({ workers_comp_class_code: String(b.code || "").slice(0, 40) })
        .eq("id", jobRequestId)
        .eq("company_id", companyId);
      if (upErr) return NextResponse.json({ error: "Could not save the class code." }, { status: 500 });
      return NextResponse.json({ ok: true });
    }

    if (action === "seed_split") {
      const { assignmentId } = b;
      if (!assignmentId) return NextResponse.json({ error: "assignmentId required." }, { status: 400 });
      const rows = DEFAULT_TRAINING_SPLIT.map((t) => ({
        company_id: companyId,
        assignment_id: assignmentId,
        topic: t.topic,
        responsible: t.responsible,
        created_by: user.id,
      }));
      const { error: insErr } = await db
        .from("temp_training_splits")
        .upsert(rows, { onConflict: "assignment_id,topic", ignoreDuplicates: true });
      if (insErr) return NextResponse.json({ error: "Could not seed the training split." }, { status: 500 });
      return NextResponse.json({ ok: true });
    }

    if (action === "save_split") {
      const { id, responsible, completed_at, completed_by_name, notes } = b;
      if (!id) return NextResponse.json({ error: "id required." }, { status: 400 });
      if (!["agency", "client", "shared"].includes(responsible)) {
        return NextResponse.json({ error: "Responsible must be agency, client or shared." }, { status: 400 });
      }
      const { error: upErr } = await db
        .from("temp_training_splits")
        .update({
          responsible,
          completed_at: completed_at || null,
          completed_by_name: String(completed_by_name || "").slice(0, 200),
          notes: String(notes || "").slice(0, 1000),
          updated_at: new Date().toISOString(),
        })
        .eq("id", id)
        .eq("company_id", companyId);
      if (upErr) return NextResponse.json({ error: "Could not save the training record." }, { status: 500 });
      return NextResponse.json({ ok: true });
    }

    if (action === "add_incident" || action === "update_incident") {
      const row = {
        incident_date: b.incident_date || null,
        incident_type: b.incident_type || "injury",
        description: String(b.description || "").slice(0, 4000),
        osha_recordable: b.osha_recordable === true,
        reported_to_client_at: b.reported_to_client_at || null,
        action_taken: String(b.action_taken || "").slice(0, 4000),
        status: b.status === "closed" ? "closed" : "open",
        updated_at: new Date().toISOString(),
      };
      if (!row.incident_date) return NextResponse.json({ error: "An incident needs its date." }, { status: 400 });
      if (!["injury", "illness", "near_miss", "property_damage", "complaint"].includes(row.incident_type)) {
        return NextResponse.json({ error: "Invalid incident type." }, { status: 400 });
      }
      if (action === "add_incident") {
        const { data, error: insErr } = await db
          .from("temp_incidents")
          .insert({
            ...row,
            company_id: companyId,
            job_request_id: b.jobRequestId || null,
            assignment_id: b.assignmentId || null,
            member_id: b.memberId || null,
            client_profile_id: b.clientProfileId || null,
            created_by: user.id,
          })
          .select("id")
          .single();
        if (insErr) return NextResponse.json({ error: "Could not log the incident." }, { status: 500 });
        return NextResponse.json({ ok: true, id: data.id });
      }
      if (!b.id) return NextResponse.json({ error: "id required." }, { status: 400 });
      const { error: upErr } = await db
        .from("temp_incidents")
        .update(row)
        .eq("id", b.id)
        .eq("company_id", companyId);
      if (upErr) return NextResponse.json({ error: "Could not update the incident." }, { status: 500 });
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ error: "Unknown action." }, { status: 400 });
  } catch {
    return NextResponse.json({ error: "Safety action failed." }, { status: 500 });
  }
}
