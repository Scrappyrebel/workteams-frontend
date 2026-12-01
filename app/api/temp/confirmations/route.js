import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { checkRateLimit, clientIp } from "../../../../lib/rate-limit";
import { getTempAgencyConfig } from "../../../../lib/temp-agency";
import { buildRateConfirmationText } from "../../../../lib/temp-rate-confirmation";

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

// Manager-only CRUD for temp rate confirmations (one written, numbered
// confirmation per job order; issuing supersedes the previous one).
// Same auth shape as app/api/temp/clients/route.js.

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

function renderText(company, row) {
  return buildRateConfirmationText({ agencyName: company?.name || "", ...row });
}

const RATE_FIELDS = [
  "pay_rate", "bill_rate", "markup_percent", "ot_bill_multiplier",
  "min_hours_per_shift", "payment_terms", "required_tests",
  "bg_check_required", "drug_test_required",
];

// GET ?companyId=&jobRequestId= -> list confirmations
export async function GET(req) {
  try {
    const rl = checkRateLimit(`temp-confirmations:${clientIp(req)}`, { limit: 60, windowMs: 60_000 });
    if (!rl.ok) return NextResponse.json({ error: "Too many requests." }, { status: 429 });
    const { searchParams } = new URL(req.url);
    const companyId = searchParams.get("companyId");
    const jobRequestId = searchParams.get("jobRequestId");
    if (!companyId) return NextResponse.json({ error: "companyId required." }, { status: 400 });
    const { db, error } = await managerDb(req, companyId);
    if (error) return NextResponse.json({ error }, { status: 403 });
    let q = db
      .from("temp_rate_confirmations")
      .select("*")
      .eq("company_id", companyId)
      .order("version", { ascending: false });
    if (jobRequestId) q = q.eq("job_request_id", jobRequestId);
    const { data, error: qErr } = await q;
    if (qErr) return NextResponse.json({ error: "Confirmations unavailable." }, { status: 500 });
    return NextResponse.json({ confirmations: data || [] });
  } catch {
    return NextResponse.json({ error: "Confirmations unavailable." }, { status: 500 });
  }
}

// POST { companyId, jobRequestId } -> create the next draft version
export async function POST(req) {
  try {
    const rl = checkRateLimit(`temp-confirmations:${clientIp(req)}`, { limit: 30, windowMs: 60_000 });
    if (!rl.ok) return NextResponse.json({ error: "Too many requests." }, { status: 429 });
    const b = await req.json();
    const { companyId, jobRequestId } = b;
    if (!companyId || !jobRequestId) {
      return NextResponse.json({ error: "Company and job request are required." }, { status: 400 });
    }
    const { db, user, error } = await managerDb(req, companyId);
    if (error) return NextResponse.json({ error }, { status: 403 });

    const { data: request } = await db
      .from("temp_job_requests")
      .select("*")
      .eq("id", jobRequestId)
      .eq("company_id", companyId)
      .maybeSingle();
    if (!request) return NextResponse.json({ error: "Job request not found." }, { status: 404 });

    const { data: company } = await db
      .from("companies")
      .select("name, state")
      .eq("id", companyId)
      .maybeSingle();
    const cfg = await getTempAgencyConfig(
      db, companyId, "base_hourly_rate, temp_hourly_pay, service_rates"
    );

    // Best-effort client profile match (requests carry a name, profiles
    // are keyed by business name).
    const { data: profile } = await db
      .from("temp_client_profiles")
      .select("id, payment_terms, bg_check_required, drug_test_required")
      .eq("company_id", companyId)
      .eq("business_name", request.customer_name || "")
      .maybeSingle();

    // Link the signed agreement when one exists (105 may not be live in
    // every environment yet — a failed lookup just means no link).
    let agreementId = null;
    if (profile?.id) {
      const ag = await db
        .from("temp_client_agreements")
        .select("id")
        .eq("company_id", companyId)
        .eq("client_profile_id", profile.id)
        .eq("status", "signed")
        .order("signed_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (!ag.error && ag.data) agreementId = ag.data.id;
    }

    const { data: lane } = await db
      .from("temp_staffing_types")
      .select("default_skills")
      .eq("key", request.staffing_type || "cleaning")
      .maybeSingle();

    const { data: prior } = await db
      .from("temp_rate_confirmations")
      .select("version")
      .eq("job_request_id", jobRequestId)
      .order("version", { ascending: false })
      .limit(1)
      .maybeSingle();

    const serviceRates = cfg?.service_rates || {};
    const billRate =
      request.bill_rate_confirmed ??
      serviceRates[request.service_type] ??
      cfg?.base_hourly_rate ??
      null;
    const payRate = cfg?.temp_hourly_pay ?? null;
    const markup =
      billRate != null && payRate != null && Number(payRate) > 0
        ? Math.round(((Number(billRate) - Number(payRate)) / Number(payRate)) * 10000) / 100
        : null;

    const row = {
      company_id: companyId,
      job_request_id: jobRequestId,
      client_profile_id: profile?.id || null,
      agreement_id: agreementId,
      version: (prior?.version || 0) + 1,
      client_name: request.customer_name || "",
      client_email: request.customer_email || "",
      service_label: String(request.service_type || "").replace(/_/g, " "),
      staffing_type: request.staffing_type || "cleaning",
      site_address: request.site_address || "",
      job_date: request.job_date || null,
      shift_start: request.shift_start || null,
      shift_end: request.shift_end || null,
      headcount: request.cleaners_needed || null,
      hours_requested: request.hours_requested || null,
      pay_rate: payRate,
      bill_rate: billRate,
      markup_percent: markup,
      payment_terms: profile?.payment_terms || "",
      required_tests: lane?.default_skills || [],
      bg_check_required: !!profile?.bg_check_required,
      drug_test_required: !!profile?.drug_test_required,
      created_by: user.id,
    };
    row.confirmation_text = renderText(company, row);

    const { data, error: insErr } = await db
      .from("temp_rate_confirmations")
      .insert(row)
      .select("*")
      .single();
    if (insErr) return NextResponse.json({ error: "Could not create the confirmation." }, { status: 500 });
    return NextResponse.json({ ok: true, confirmation: data });
  } catch {
    return NextResponse.json({ error: "Could not create the confirmation." }, { status: 500 });
  }
}

// PUT { id, companyId, action: update_draft | issue | void, ... }
export async function PUT(req) {
  try {
    const b = await req.json();
    const { id, companyId, action } = b;
    if (!id || !companyId || !action) {
      return NextResponse.json({ error: "id, companyId and action are required." }, { status: 400 });
    }
    const { db, user, error } = await managerDb(req, companyId);
    if (error) return NextResponse.json({ error }, { status: 403 });

    const { data: row } = await db
      .from("temp_rate_confirmations")
      .select("*")
      .eq("id", id)
      .eq("company_id", companyId)
      .maybeSingle();
    if (!row) return NextResponse.json({ error: "Confirmation not found." }, { status: 404 });
    if (row.status === "void") return NextResponse.json({ error: "This confirmation is void." }, { status: 400 });

    const { data: company } = await db
      .from("companies")
      .select("name, state")
      .eq("id", companyId)
      .maybeSingle();

    let patch = null;
    if (action === "update_draft") {
      if (row.status !== "draft") {
        return NextResponse.json({ error: "Only a draft can be edited. Issue a new version instead." }, { status: 400 });
      }
      patch = {};
      for (const f of RATE_FIELDS) if (b[f] !== undefined) patch[f] = b[f];
      patch.confirmation_text = renderText(company, { ...row, ...patch });
    } else if (action === "issue") {
      if (row.status !== "draft") return NextResponse.json({ error: "Only a draft can be issued." }, { status: 400 });
      if (row.bill_rate == null) return NextResponse.json({ error: "Set a bill rate before issuing." }, { status: 400 });
      // Supersede the currently issued confirmation for this order first
      // (the partial unique index allows only one issued row per order).
      const { data: current } = await db
        .from("temp_rate_confirmations")
        .select("id")
        .eq("job_request_id", row.job_request_id)
        .eq("status", "issued")
        .neq("id", id)
        .maybeSingle();
      if (current) {
        const { error: supErr } = await db
          .from("temp_rate_confirmations")
          .update({ status: "superseded", updated_at: new Date().toISOString() })
          .eq("id", current.id);
        if (supErr) return NextResponse.json({ error: "Could not supersede the previous confirmation." }, { status: 500 });
      }
      patch = {
        status: "issued",
        issued_at: new Date().toISOString(),
        issued_by: user.id,
        supersedes_id: current?.id || null,
      };
      patch.confirmation_text = renderText(company, { ...row, ...patch });
    } else if (action === "void") {
      patch = {
        status: "void",
        voided_at: new Date().toISOString(),
        void_reason: String(b.reason || "").slice(0, 500),
      };
    } else {
      return NextResponse.json({ error: "Unknown action." }, { status: 400 });
    }

    patch.updated_at = new Date().toISOString();
    const { data, error: upErr } = await db
      .from("temp_rate_confirmations")
      .update(patch)
      .eq("id", id)
      .eq("company_id", companyId)
      .select("*")
      .single();
    if (upErr) return NextResponse.json({ error: "Could not update the confirmation." }, { status: 500 });
    return NextResponse.json({ ok: true, confirmation: data });
  } catch {
    return NextResponse.json({ error: "Could not update the confirmation." }, { status: 500 });
  }
}

// DELETE ?id=&companyId= -> drafts only
export async function DELETE(req) {
  try {
    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");
    const companyId = searchParams.get("companyId");
    if (!id || !companyId) return NextResponse.json({ error: "id and companyId required." }, { status: 400 });
    const { db, error } = await managerDb(req, companyId);
    if (error) return NextResponse.json({ error }, { status: 403 });
    const { data: row } = await db
      .from("temp_rate_confirmations")
      .select("status")
      .eq("id", id)
      .eq("company_id", companyId)
      .maybeSingle();
    if (!row) return NextResponse.json({ error: "Confirmation not found." }, { status: 404 });
    if (row.status !== "draft") {
      return NextResponse.json({ error: "Only a draft can be deleted. Void it instead." }, { status: 400 });
    }
    const { error: delErr } = await db
      .from("temp_rate_confirmations")
      .delete()
      .eq("id", id)
      .eq("company_id", companyId);
    if (delErr) return NextResponse.json({ error: "Could not delete the confirmation." }, { status: 500 });
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "Could not delete the confirmation." }, { status: 500 });
  }
}
