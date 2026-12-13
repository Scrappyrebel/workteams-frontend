import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { checkRateLimit, clientIp } from "../../../../lib/rate-limit";
import { getTempAgencyConfig } from "../../../../lib/temp-agency";
import {
  buildAgreementText,
  DEFAULT_DUTIES,
  AGREEMENT_TEXT_VERSION,
} from "../../../../lib/temp-agreement";
import { tempAgreementReadiness, tempClientReadiness } from "../../../../lib/temp-client-readiness.mjs";

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

// Manager-only CRUD for temp client service agreements (MSA).
// Auth: Bearer token of a company member; manager check via is_company_manager.
// Same shape as app/api/temp/clients/route.js.
//
// Lifecycle: draft -> sent -> signed (frozen by the 105 guard trigger)
// or -> void from any status. Signing here is "recorded by manager"
// (the manager records the signature facts from the signed paper/PDF);
// signed_via keeps that honest. A client self-sign link is a later step.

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
  return buildAgreementText({
    agencyName: company?.name || "",
    clientBusinessName: row.client_business_name,
    clientLegalName: row.client_legal_name,
    clientBillingAddress: row.client_billing_address,
    clientContactName: row.client_contact_name,
    clientContactEmail: row.client_contact_email,
    duties: row.duties || DEFAULT_DUTIES,
    markupPercent: row.markup_percent,
    otBillMultiplier: row.ot_bill_multiplier,
    minHoursPerShift: row.min_hours_per_shift,
    paymentTerms: row.payment_terms,
    conversionFeePercent: row.conversion_fee_percent,
    conversionStepdown: row.conversion_stepdown,
    conversionWaiveHours: row.conversion_waive_hours,
    hireTrackOptions: row.hire_track_options,
    stateCode: company?.state || "",
    signerName: row.signer_name,
    signerTitle: row.signer_title,
  });
}

const TERM_FIELDS = [
  "client_legal_name", "markup_percent", "ot_bill_multiplier",
  "min_hours_per_shift", "payment_terms", "conversion_fee_percent",
  "conversion_stepdown", "conversion_waive_hours", "hire_track_options",
  "duties",
];

function pickTerms(b) {
  const o = {};
  for (const f of TERM_FIELDS) {
    if (b[f] !== undefined) o[f] = b[f];
  }
  return o;
}

// GET ?companyId=&clientProfileId= -> list agreements
export async function GET(req) {
  try {
    const rl = checkRateLimit(`temp-agreements:${clientIp(req)}`, { limit: 60, windowMs: 60_000 });
    if (!rl.ok) return NextResponse.json({ error: "Too many requests." }, { status: 429 });
    const { searchParams } = new URL(req.url);
    const companyId = searchParams.get("companyId");
    const clientProfileId = searchParams.get("clientProfileId");
    if (!companyId) return NextResponse.json({ error: "companyId required." }, { status: 400 });
    const { db, error } = await managerDb(req, companyId);
    if (error) return NextResponse.json({ error }, { status: 403 });
    let q = db
      .from("temp_client_agreements")
      .select("*")
      .eq("company_id", companyId)
      .order("created_at", { ascending: false });
    if (clientProfileId) q = q.eq("client_profile_id", clientProfileId);
    const { data, error: qErr } = await q;
    if (qErr) return NextResponse.json({ error: "Agreements unavailable." }, { status: 500 });
    return NextResponse.json({ agreements: data || [] });
  } catch {
    return NextResponse.json({ error: "Agreements unavailable." }, { status: 500 });
  }
}

// POST { companyId, clientProfileId } -> create a draft from the profile
export async function POST(req) {
  try {
    const rl = checkRateLimit(`temp-agreements:${clientIp(req)}`, { limit: 30, windowMs: 60_000 });
    if (!rl.ok) return NextResponse.json({ error: "Too many requests." }, { status: 429 });
    const b = await req.json();
    const { companyId, clientProfileId } = b;
    if (!companyId || !clientProfileId) {
      return NextResponse.json({ error: "Company and client are required." }, { status: 400 });
    }
    const { db, user, error } = await managerDb(req, companyId);
    if (error) return NextResponse.json({ error }, { status: 403 });

    const { data: profile } = await db
      .from("temp_client_profiles")
      .select("*")
      .eq("id", clientProfileId)
      .eq("company_id", companyId)
      .maybeSingle();
    if (!profile) return NextResponse.json({ error: "Client profile not found." }, { status: 404 });
    const clientReadiness = tempClientReadiness(profile);
    if (!clientReadiness.ready) return NextResponse.json({ error: `Client intake is on hold: ${clientReadiness.blockers.join("; ")}.` }, { status: 400 });

    const { data: company } = await db
      .from("companies")
      .select("name, state")
      .eq("id", companyId)
      .maybeSingle();
    const cfg = await getTempAgencyConfig(db, companyId, "conversion_fee, hire_track_options");

    const row = {
      company_id: companyId,
      client_profile_id: clientProfileId,
      client_business_name: profile.business_name || "",
      client_legal_name: profile.business_name || "",
      client_billing_address: profile.billing_address || [profile.site_address, profile.site_city, profile.site_zip].filter(Boolean).join(", "),
      client_contact_name: [profile.contact_first, profile.contact_last].filter(Boolean).join(" "),
      client_contact_email: profile.email || "",
      duties: { ...DEFAULT_DUTIES },
      payment_terms: profile.payment_terms || "",
      conversion_fee_percent: cfg?.conversion_fee ?? null,
      hire_track_options: cfg?.hire_track_options || [90, 180],
      text_version: AGREEMENT_TEXT_VERSION,
      created_by: user.id,
    };
    row.agreement_text = renderText(company, row);

    const { data, error: insErr } = await db
      .from("temp_client_agreements")
      .insert(row)
      .select("*")
      .single();
    if (insErr) return NextResponse.json({ error: "Could not create the agreement." }, { status: 500 });
    return NextResponse.json({ ok: true, agreement: data });
  } catch {
    return NextResponse.json({ error: "Could not create the agreement." }, { status: 500 });
  }
}

// PUT { id, companyId, action, ... } -> lifecycle + draft term edits
export async function PUT(req) {
  try {
    const b = await req.json();
    const { id, companyId, action } = b;
    if (!id || !companyId || !action) {
      return NextResponse.json({ error: "id, companyId and action are required." }, { status: 400 });
    }
    const { db, error } = await managerDb(req, companyId);
    if (error) return NextResponse.json({ error }, { status: 403 });

    const { data: row } = await db
      .from("temp_client_agreements")
      .select("*")
      .eq("id", id)
      .eq("company_id", companyId)
      .maybeSingle();
    if (!row) return NextResponse.json({ error: "Agreement not found." }, { status: 404 });
    if (row.status === "void") return NextResponse.json({ error: "This agreement is void." }, { status: 400 });

    const { data: company } = await db
      .from("companies")
      .select("name, state")
      .eq("id", companyId)
      .maybeSingle();

    let patch = null;
    if (action === "update_terms") {
      if (row.status !== "draft") {
        return NextResponse.json({ error: "Only a draft can be edited. Void it and start a new one." }, { status: 400 });
      }
      patch = pickTerms(b);
      patch.agreement_text = renderText(company, { ...row, ...patch });
    } else if (action === "mark_sent") {
      if (row.status !== "draft") return NextResponse.json({ error: "Only a draft can be marked sent." }, { status: 400 });
      const readiness = tempAgreementReadiness(row);
      if (!readiness.ready) return NextResponse.json({ error: `Agreement is on hold: ${readiness.blockers.join("; ")}.` }, { status: 400 });
      patch = { status: "sent", sent_at: new Date().toISOString() };
    } else if (action === "record_signature") {
      if (row.status === "signed") return NextResponse.json({ error: "Already signed." }, { status: 400 });
      const readiness = tempAgreementReadiness(row);
      if (!readiness.ready) return NextResponse.json({ error: `Agreement is on hold: ${readiness.blockers.join("; ")}.` }, { status: 400 });
      const signerName = String(b.signerName || "").trim();
      if (!signerName) return NextResponse.json({ error: "The signer's name is required." }, { status: 400 });
      patch = {
        signer_name: signerName,
        signer_title: String(b.signerTitle || "").trim(),
        signer_email: String(b.signerEmail || "").trim(),
        signed_at: new Date().toISOString(),
        signed_via: "recorded_by_manager",
        status: "signed",
      };
      // Freeze the text WITH the signature block filled in.
      patch.agreement_text = renderText(company, { ...row, ...patch });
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
      .from("temp_client_agreements")
      .update(patch)
      .eq("id", id)
      .eq("company_id", companyId)
      .select("*")
      .single();
    if (upErr) return NextResponse.json({ error: "Could not update the agreement." }, { status: 500 });
    return NextResponse.json({ ok: true, agreement: data });
  } catch {
    return NextResponse.json({ error: "Could not update the agreement." }, { status: 500 });
  }
}

// DELETE ?id=&companyId= -> drafts only (signed rows are voided, never deleted)
export async function DELETE(req) {
  try {
    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");
    const companyId = searchParams.get("companyId");
    if (!id || !companyId) return NextResponse.json({ error: "id and companyId required." }, { status: 400 });
    const { db, error } = await managerDb(req, companyId);
    if (error) return NextResponse.json({ error }, { status: 403 });
    const { data: row } = await db
      .from("temp_client_agreements")
      .select("status")
      .eq("id", id)
      .eq("company_id", companyId)
      .maybeSingle();
    if (!row) return NextResponse.json({ error: "Agreement not found." }, { status: 404 });
    if (row.status !== "draft") {
      return NextResponse.json({ error: "Only a draft can be deleted. Void it instead." }, { status: 400 });
    }
    const { error: delErr } = await db
      .from("temp_client_agreements")
      .delete()
      .eq("id", id)
      .eq("company_id", companyId);
    if (delErr) return NextResponse.json({ error: "Could not delete the agreement." }, { status: 500 });
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "Could not delete the agreement." }, { status: 500 });
  }
}
