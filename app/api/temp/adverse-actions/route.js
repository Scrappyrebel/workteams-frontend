import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { checkRateLimit, clientIp } from "../../../../lib/rate-limit";

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

// Manager-only FCRA adverse-action log (B2). The FCRA's two-step
// process (15 USC 1681b(b)(3)): pre-adverse notice with a copy of the
// report + the CFPB summary of rights, a reasonable waiting period,
// then the final notice. The database guard refuses a final record
// with no pre-adverse record before it; this route adds the plain
// waiting-period warning on top (5 business days is the widely used
// safe harbor — the log records the actual wait either way).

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

function businessDaysBetween(a, b) {
  if (!a || !b) return null;
  let d = new Date(String(a).slice(0, 10) + "T12:00:00");
  const end = new Date(String(b).slice(0, 10) + "T12:00:00");
  if (end <= d) return 0;
  let n = 0;
  while (d < end) {
    d.setDate(d.getDate() + 1);
    const day = d.getDay();
    if (day !== 0 && day !== 6) n += 1;
  }
  return n;
}

// GET ?companyId=&applicationId= -> log + the disclosure snapshot
export async function GET(req) {
  try {
    const rl = checkRateLimit(`temp-adverse:${clientIp(req)}`, { limit: 60, windowMs: 60_000 });
    if (!rl.ok) return NextResponse.json({ error: "Too many requests." }, { status: 429 });
    const { searchParams } = new URL(req.url);
    const companyId = searchParams.get("companyId");
    const applicationId = searchParams.get("applicationId");
    if (!companyId || !applicationId) {
      return NextResponse.json({ error: "companyId and applicationId are required." }, { status: 400 });
    }
    const { db, error } = await managerDb(req, companyId);
    if (error) return NextResponse.json({ error }, { status: 403 });
    const { data: app } = await db
      .from("temp_applications")
      .select("id, full_name, bg_check_status, bg_check_provider_ref, bg_check_disclosure_text, bg_check_consent_at")
      .eq("id", applicationId)
      .eq("company_id", companyId)
      .maybeSingle();
    if (!app) return NextResponse.json({ error: "Application not found." }, { status: 404 });
    const { data: actions } = await db
      .from("temp_adverse_actions")
      .select("*")
      .eq("company_id", companyId)
      .eq("application_id", applicationId)
      .order("created_at", { ascending: true });
    return NextResponse.json({ application: app, actions: actions || [] });
  } catch {
    return NextResponse.json({ error: "Adverse-action log unavailable." }, { status: 500 });
  }
}

// POST { companyId, applicationId, stage, ... } -> record a step
export async function POST(req) {
  try {
    const rl = checkRateLimit(`temp-adverse:${clientIp(req)}`, { limit: 30, windowMs: 60_000 });
    if (!rl.ok) return NextResponse.json({ error: "Too many requests." }, { status: 429 });
    const b = await req.json();
    const { companyId, applicationId, stage } = b;
    if (!companyId || !applicationId || !["pre_adverse", "final"].includes(stage)) {
      return NextResponse.json({ error: "Company, application and a valid stage are required." }, { status: 400 });
    }
    const { db, user, error } = await managerDb(req, companyId);
    if (error) return NextResponse.json({ error }, { status: 403 });

    let warning = "";
    if (stage === "final") {
      const { data: pre } = await db
        .from("temp_adverse_actions")
        .select("notice_sent_at")
        .eq("company_id", companyId)
        .eq("application_id", applicationId)
        .eq("stage", "pre_adverse")
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (!pre) {
        return NextResponse.json(
          { error: "FCRA: record the pre-adverse-action notice first. The final notice cannot come before it." },
          { status: 400 }
        );
      }
      const waited = businessDaysBetween(pre.notice_sent_at, b.notice_sent_at);
      if (waited !== null && waited < 5) {
        warning = `Only ${waited} business day(s) between the pre-adverse notice and this final notice. Five business days is the widely used safe waiting period — this record keeps the actual dates either way.`;
      }
      if (!["declined", "proceeded_anyway"].includes(b.final_decision || "")) {
        return NextResponse.json({ error: "A final record needs the decision: declined, or proceeded anyway." }, { status: 400 });
      }
    }
    if (stage === "pre_adverse" && (!b.report_copy_enclosed || !b.summary_of_rights_enclosed)) {
      warning = "The pre-adverse notice must include a copy of the report and the CFPB summary of rights. This record shows one or both were not enclosed.";
    }

    const row = {
      company_id: companyId,
      application_id: applicationId,
      stage,
      reason: String(b.reason || "").slice(0, 1000),
      report_provider: String(b.report_provider || "").slice(0, 200),
      report_ref: String(b.report_ref || "").slice(0, 200),
      notice_sent_at: b.notice_sent_at || null,
      report_copy_enclosed: b.report_copy_enclosed === true,
      summary_of_rights_enclosed: b.summary_of_rights_enclosed === true,
      waiting_period_days: Number.isFinite(Number(b.waiting_period_days)) ? Number(b.waiting_period_days) : null,
      final_decision: stage === "final" ? b.final_decision : null,
      decided_by: user.id,
      notes: String(b.notes || "").slice(0, 2000),
    };
    const { data, error: insErr } = await db
      .from("temp_adverse_actions")
      .insert(row)
      .select("*")
      .single();
    if (insErr) return NextResponse.json({ error: "Could not record that step." }, { status: 500 });
    return NextResponse.json({ ok: true, action: data, warning });
  } catch {
    return NextResponse.json({ error: "Could not record that step." }, { status: 500 });
  }
}
