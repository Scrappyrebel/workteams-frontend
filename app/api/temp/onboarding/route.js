import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { checkRateLimit, clientIp } from "../../../../lib/rate-limit";
import { onboardingClocks } from "../../../../lib/temp-onboarding";
import { finalPayClock, workerRetentionClocks } from "../../../../lib/temp-clocks";

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const BUCKET = "temp-worker-documents";

// Manager-only worker onboarding pack (B1): paperwork state on the
// application, the legal clocks computed from the hire date, and the
// worker's document file. Files upload straight to the private
// temp-worker-documents bucket from the browser (manager-only storage
// policies in migration 108); this route records metadata and hands
// out short-lived signed view links.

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

const ONBOARDING_FIELDS = [
  "hire_date", "w4_federal_received_at", "w4_mo_received_at",
  "mo_w4_sent_to_dor_at", "new_hire_reported_at",
  "i9_section1_date", "i9_section2_date", "i9_documents_notes",
  "drug_test_status", "drug_test_date", "drug_test_provider",
  "separated_at", "separation_type",
];

// GET ?companyId=&applicationId= -> fields + clocks + documents
export async function GET(req) {
  try {
    const rl = checkRateLimit(`temp-onboarding:${clientIp(req)}`, { limit: 60, windowMs: 60_000 });
    if (!rl.ok) return NextResponse.json({ error: "Too many requests." }, { status: 429 });
    const { searchParams } = new URL(req.url);
    const companyId = searchParams.get("companyId");
    const applicationId = searchParams.get("applicationId");
    if (!companyId || !applicationId) {
      return NextResponse.json({ error: "companyId and applicationId are required." }, { status: 400 });
    }
    const { db, error } = await managerDb(req, companyId);
    if (error) return NextResponse.json({ error }, { status: 403 });

    // Tolerant select: the separation columns arrive with migration
    // 111, later than the rest of this panel (108). If they are not
    // there yet, read without them instead of breaking the panel.
    const BASE_COLS = "id, full_name, hire_date, w4_federal_received_at, w4_mo_received_at, mo_w4_sent_to_dor_at, new_hire_reported_at, i9_section1_date, i9_section2_date, i9_documents_notes, i9_completed, drug_test_status, drug_test_date, drug_test_provider, drug_policy_ack";
    let appRes = await db
      .from("temp_applications")
      .select(BASE_COLS + ", separated_at, separation_type")
      .eq("id", applicationId)
      .eq("company_id", companyId)
      .maybeSingle();
    if (appRes.error) {
      appRes = await db
        .from("temp_applications")
        .select(BASE_COLS)
        .eq("id", applicationId)
        .eq("company_id", companyId)
        .maybeSingle();
    }
    const app = appRes.data;
    if (!app) return NextResponse.json({ error: "Application not found." }, { status: 404 });

    const { data: company } = await db
      .from("companies")
      .select("state")
      .eq("id", companyId)
      .maybeSingle();
    const today = new Date().toISOString().slice(0, 10);
    const { clocks, note } = onboardingClocks(app, company?.state || null, today);

    // Final-pay + retention clocks (Group D) — only when the worker
    // has a member record to hang payments on.
    let finalPay = null;
    let retention = [];
    if (app.separated_at || app.hire_date) {
      const { data: member } = await db
        .from("temp_applications")
        .select("member_id, created_at")
        .eq("id", applicationId)
        .maybeSingle();
      let lastPaymentDate = null;
      if (member?.member_id) {
        const { data: pay } = await db
          .from("temp_payments")
          .select("payment_date")
          .eq("company_id", companyId)
          .eq("member_id", member.member_id)
          .order("payment_date", { ascending: false })
          .limit(1)
          .maybeSingle();
        lastPaymentDate = pay?.payment_date || null;
      }
      finalPay = finalPayClock({
        state: company?.state || null,
        separationType: app.separation_type || "",
        separatedAt: app.separated_at || null,
        lastPaymentDate,
        today,
      });
      retention = workerRetentionClocks({
        hireDate: app.hire_date || null,
        separatedAt: app.separated_at || null,
        applicationCreatedAt: member?.created_at ? String(member.created_at).slice(0, 10) : null,
      });
    }

    const { data: documents } = await db
      .from("temp_worker_documents")
      .select("id, doc_type, title, file_name, mime_type, size_bytes, created_at")
      .eq("company_id", companyId)
      .eq("application_id", applicationId)
      .order("created_at", { ascending: false });

    return NextResponse.json({ application: app, clocks, note, documents: documents || [], finalPay, retention });
  } catch {
    return NextResponse.json({ error: "Onboarding unavailable." }, { status: 500 });
  }
}

// POST actions: add_document | view_document
export async function POST(req) {
  try {
    const rl = checkRateLimit(`temp-onboarding:${clientIp(req)}`, { limit: 60, windowMs: 60_000 });
    if (!rl.ok) return NextResponse.json({ error: "Too many requests." }, { status: 429 });
    const b = await req.json();
    const { companyId, action } = b;
    if (!companyId || !action) {
      return NextResponse.json({ error: "companyId and action are required." }, { status: 400 });
    }
    const { db, user, error } = await managerDb(req, companyId);
    if (error) return NextResponse.json({ error }, { status: 403 });

    if (action === "add_document") {
      const { applicationId, docType, title, storageKey, fileName, mimeType, sizeBytes } = b;
      if (!applicationId || !storageKey) {
        return NextResponse.json({ error: "Application and uploaded file are required." }, { status: 400 });
      }
      if (!String(storageKey).startsWith(`${companyId}/${applicationId}/`)) {
        return NextResponse.json({ error: "That file path does not belong to this worker." }, { status: 400 });
      }
      const { data, error: insErr } = await db
        .from("temp_worker_documents")
        .insert({
          company_id: companyId,
          application_id: applicationId,
          doc_type: docType || "other",
          title: String(title || fileName || "").slice(0, 200),
          storage_key: String(storageKey).slice(0, 500),
          file_name: String(fileName || "").slice(0, 200),
          mime_type: String(mimeType || "").slice(0, 100),
          size_bytes: Number.isFinite(Number(sizeBytes)) ? Number(sizeBytes) : null,
          uploaded_by: user.id,
        })
        .select("id, doc_type, title, file_name, created_at")
        .single();
      if (insErr) return NextResponse.json({ error: "Could not record the document." }, { status: 500 });
      return NextResponse.json({ ok: true, document: data });
    }

    if (action === "view_document") {
      const { documentId } = b;
      if (!documentId) return NextResponse.json({ error: "documentId required." }, { status: 400 });
      const { data: doc } = await db
        .from("temp_worker_documents")
        .select("storage_key")
        .eq("id", documentId)
        .eq("company_id", companyId)
        .maybeSingle();
      if (!doc) return NextResponse.json({ error: "Document not found." }, { status: 404 });
      const { data: signed, error: signErr } = await db.storage
        .from(BUCKET)
        .createSignedUrl(doc.storage_key, 600);
      if (signErr || !signed?.signedUrl) {
        return NextResponse.json({ error: "Could not open the document." }, { status: 500 });
      }
      return NextResponse.json({ ok: true, url: signed.signedUrl });
    }

    return NextResponse.json({ error: "Unknown action." }, { status: 400 });
  } catch {
    return NextResponse.json({ error: "Onboarding action failed." }, { status: 500 });
  }
}

// PUT { companyId, applicationId, ...fields } -> save paperwork state
export async function PUT(req) {
  try {
    const b = await req.json();
    const { companyId, applicationId } = b;
    if (!companyId || !applicationId) {
      return NextResponse.json({ error: "companyId and applicationId are required." }, { status: 400 });
    }
    const { db, error } = await managerDb(req, companyId);
    if (error) return NextResponse.json({ error }, { status: 403 });
    const patch = {};
    for (const f of ONBOARDING_FIELDS) {
      if (b[f] !== undefined) patch[f] = b[f] === "" ? null : b[f];
    }
    if (patch.drug_test_status !== undefined &&
        !["not_required", "pending", "negative", "positive", "refused"].includes(patch.drug_test_status)) {
      return NextResponse.json({ error: "Invalid drug test status." }, { status: 400 });
    }
    if (patch.separation_type !== undefined && patch.separation_type !== null &&
        !["", "discharged", "resigned", "assignment_ended"].includes(patch.separation_type)) {
      return NextResponse.json({ error: "Invalid separation type." }, { status: 400 });
    }
    // Keep the legacy self-report flag in step with the real dates.
    if (patch.i9_section2_date) patch.i9_completed = true;
    patch.updated_at = new Date().toISOString();
    let { data, error: upErr } = await db
      .from("temp_applications")
      .update(patch)
      .eq("id", applicationId)
      .eq("company_id", companyId)
      .select("id")
      .single();
    if (upErr && (patch.separated_at !== undefined || patch.separation_type !== undefined)) {
      // Migration 111 not run yet — save everything else rather than fail.
      delete patch.separated_at;
      delete patch.separation_type;
      ({ data, error: upErr } = await db
        .from("temp_applications")
        .update(patch)
        .eq("id", applicationId)
        .eq("company_id", companyId)
        .select("id")
        .single());
    }
    if (upErr) return NextResponse.json({ error: "Could not save the onboarding record." }, { status: 500 });
    return NextResponse.json({ ok: true, id: data.id });
  } catch {
    return NextResponse.json({ error: "Could not save the onboarding record." }, { status: 500 });
  }
}

// DELETE ?companyId=&documentId= -> remove metadata + file
export async function DELETE(req) {
  try {
    const { searchParams } = new URL(req.url);
    const companyId = searchParams.get("companyId");
    const documentId = searchParams.get("documentId");
    if (!companyId || !documentId) {
      return NextResponse.json({ error: "companyId and documentId are required." }, { status: 400 });
    }
    const { db, error } = await managerDb(req, companyId);
    if (error) return NextResponse.json({ error }, { status: 403 });
    const { data: doc } = await db
      .from("temp_worker_documents")
      .select("storage_key")
      .eq("id", documentId)
      .eq("company_id", companyId)
      .maybeSingle();
    if (!doc) return NextResponse.json({ error: "Document not found." }, { status: 404 });
    await db.storage.from(BUCKET).remove([doc.storage_key]);
    const { error: delErr } = await db
      .from("temp_worker_documents")
      .delete()
      .eq("id", documentId)
      .eq("company_id", companyId);
    if (delErr) return NextResponse.json({ error: "Could not delete the document." }, { status: 500 });
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "Could not delete the document." }, { status: 500 });
  }
}
