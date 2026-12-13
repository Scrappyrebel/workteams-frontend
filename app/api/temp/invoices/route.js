import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { checkRateLimit, clientIp } from "../../../../lib/rate-limit";
import { getTempAgencyConfig } from "../../../../lib/temp-agency";
import { tempInvoiceReadiness } from "../../../../lib/temp-invoice-readiness.mjs";

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

// Temp-agency invoicing bridge over the app's invoice system (061).
//
// POST creates a DRAFT invoice in public.invoices from a job request's
// CLIENT-CONFIRMED hours only (billing from unconfirmed hours is how
// agencies bill work the client never agreed to). The bill rate comes
// from the issued rate confirmation when one exists (106), else the
// booked rate, else the agency's configured rates. The draft is then
// issued / paid / voided in the normal Invoices screens — numbering,
// payments, and derived status are all 061's machinery, not duplicated
// here. Tax stays 0 on the draft (Missouri does not tax staffing fees;
// any other treatment is the manager's call on the draft, in the open).
//
// GET returns the temp accounts-receivable picture: outstanding totals,
// aging buckets, and the stop-supply list (clients 30+ days overdue).
//
// Manager-gated like every temp route. Note: 061 keeps the invoices
// tables owner/admin at RLS; this route writes with the service role
// after the temp manager check, the same trust shape as the other temp
// routes.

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

function dueDateFromTerms(terms, issueDate) {
  const m = /net\s*(\d+)/i.exec(String(terms || ""));
  if (!m) return null;
  const d = new Date(issueDate.getTime() + Number(m[1]) * 24 * 60 * 60 * 1000);
  return d.toISOString().slice(0, 10);
}

// GET ?companyId= -> temp AR summary
export async function GET(req) {
  try {
    const rl = checkRateLimit(`temp-invoices:${clientIp(req)}`, { limit: 60, windowMs: 60_000 });
    if (!rl.ok) return NextResponse.json({ error: "Too many requests." }, { status: 429 });
    const { searchParams } = new URL(req.url);
    const companyId = searchParams.get("companyId");
    if (!companyId) return NextResponse.json({ error: "companyId required." }, { status: 400 });
    const { db, error } = await managerDb(req, companyId);
    if (error) return NextResponse.json({ error }, { status: 403 });

    const { data, error: qErr } = await db
      .from("invoices")
      .select("id, invoice_number, client_name, temp_client_profile_id, temp_job_request_id, status, total, amount_paid, issue_date, due_date")
      .eq("company_id", companyId)
      .not("temp_job_request_id", "is", null)
      .neq("status", "void")
      .order("issue_date", { ascending: true });
    if (qErr) return NextResponse.json({ error: "Receivables unavailable." }, { status: 500 });

    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const buckets = { current: 0, d1_30: 0, d31_60: 0, d61_90: 0, over90: 0, noDueDate: 0 };
    const byClient = new Map();
    let outstanding = 0;
    let overdueTotal = 0;

    for (const inv of data || []) {
      if (inv.status !== "issued") continue;
      const balance = Math.round((Number(inv.total || 0) - Number(inv.amount_paid || 0)) * 100) / 100;
      if (balance <= 0) continue;
      outstanding += balance;
      let daysOverdue = 0;
      if (!inv.due_date) {
        buckets.noDueDate += balance;
      } else {
        const due = new Date(inv.due_date + "T12:00:00");
        const days = Math.floor((today - due) / 86400000);
        daysOverdue = Math.max(0, days);
        if (days <= 0) buckets.current += balance;
        else if (days <= 30) buckets.d1_30 += balance;
        else if (days <= 60) buckets.d31_60 += balance;
        else if (days <= 90) buckets.d61_90 += balance;
        else buckets.over90 += balance;
        if (days > 0) overdueTotal += balance;
      }
      const key = inv.temp_client_profile_id || inv.client_name || "unknown";
      const agg = byClient.get(key) || {
        temp_client_profile_id: inv.temp_client_profile_id,
        client_name: inv.client_name,
        owed: 0,
        oldest_days_overdue: 0,
        stop_supply: false,
      };
      agg.owed += balance;
      agg.oldest_days_overdue = Math.max(agg.oldest_days_overdue, daysOverdue);
      if (daysOverdue >= 30) agg.stop_supply = true;
      byClient.set(key, agg);
    }

    const clients = [...byClient.values()]
      .map((c) => ({ ...c, owed: Math.round(c.owed * 100) / 100 }))
      .sort((a, b) => b.owed - a.owed);
    return NextResponse.json({
      outstanding: Math.round(outstanding * 100) / 100,
      overdue_total: Math.round(overdueTotal * 100) / 100,
      buckets,
      clients,
      invoices: (data || []).map((inv) => ({
        id: inv.id,
        invoice_number: inv.invoice_number,
        client_name: inv.client_name,
        status: inv.status,
        total: Number(inv.total || 0),
        amount_paid: Number(inv.amount_paid || 0),
        balance: Math.round((Number(inv.total || 0) - Number(inv.amount_paid || 0)) * 100) / 100,
        due_date: inv.due_date,
      })),
    });
  } catch {
    return NextResponse.json({ error: "Receivables unavailable." }, { status: 500 });
  }
}

// POST { companyId, jobRequestId } -> draft invoice from confirmed hours
export async function POST(req) {
  try {
    const rl = checkRateLimit(`temp-invoices:${clientIp(req)}`, { limit: 30, windowMs: 60_000 });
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
    if (request.engagement_type !== "direct_hire" && request.hours_confirmed == null) {
      return NextResponse.json({ error: "The client hasn't confirmed the hours yet. Invoices are built from confirmed hours only." }, { status: 400 });
    }
    const { data: assignmentRows } = await db.from("temp_assignments").select("member_id, status").eq("job_request_id", jobRequestId);
    const invoiceReadiness = tempInvoiceReadiness(request, assignmentRows || []);
    if (!invoiceReadiness.ready) return NextResponse.json({ error: `Invoice is on hold: ${invoiceReadiness.blockers.join("; ")}.` }, { status: 400 });

    // One live invoice per order: a second create returns the existing
    // one instead of double-billing the client.
    const { data: existing } = await db
      .from("invoices")
      .select("id, invoice_number, status")
      .eq("company_id", companyId)
      .eq("temp_job_request_id", jobRequestId)
      .neq("status", "void")
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle();
    if (existing) {
      return NextResponse.json({ ok: true, already: true, invoice: existing });
    }

    // Bill rate: issued confirmation (106) -> booked rate -> config.
    let billRate = null;
    let confirmationNote = "";
    const conf = await db
      .from("temp_rate_confirmations")
      .select("bill_rate, version")
      .eq("job_request_id", jobRequestId)
      .eq("status", "issued")
      .maybeSingle();
    if (invoiceReadiness.mode === "direct_hire") {
      billRate = invoiceReadiness.unitPrice;
      confirmationNote = " Direct-hire placement fee.";
    } else if (!conf.error && conf.data?.bill_rate != null) {
      billRate = Number(conf.data.bill_rate);
      confirmationNote = ` Rate confirmation #${conf.data.version}.`;
    }
    if (billRate == null && request.bill_rate_confirmed != null) {
      billRate = Number(request.bill_rate_confirmed);
    }
    if (billRate == null) {
      const cfg = await getTempAgencyConfig(db, companyId, "base_hourly_rate, service_rates");
      const rates = cfg?.service_rates || {};
      billRate = rates[request.service_type] ?? cfg?.base_hourly_rate ?? null;
    }
    if (billRate == null) {
      return NextResponse.json(
        { error: "No bill rate found for this order. Set the agency's rates or issue a rate confirmation first." },
        { status: 400 }
      );
    }

    // Client profile (for terms + the AR link), best-effort by name.
    const { data: profile } = await db
      .from("temp_client_profiles")
      .select("id, payment_terms")
      .eq("company_id", companyId)
      .eq("business_name", request.customer_name || "")
      .maybeSingle();

    const workerCount = (assignmentRows || []).length;

    const now = new Date();
    const { data: invoice, error: invErr } = await db
      .from("invoices")
      .insert({
        company_id: companyId,
        client_name: String(request.customer_name || "").slice(0, 200),
        client_contact: String(request.customer_email || "").slice(0, 200),
        issue_date: now.toISOString().slice(0, 10),
        due_date: dueDateFromTerms(profile?.payment_terms, now),
        status: "draft",
        tax_rate: 0,
        notes: invoiceReadiness.mode === "direct_hire" ? `Direct-hire placement — job request ${jobRequestId}.${confirmationNote}` : `Temp staffing — job request ${jobRequestId}.${confirmationNote} Client confirmed ${request.hours_confirmed} hr.`,
        created_by: user.id,
        temp_client_profile_id: profile?.id || null,
        temp_job_request_id: jobRequestId,
      })
      .select("id, invoice_number")
      .single();
    if (invErr) return NextResponse.json({ error: "Could not create the invoice." }, { status: 500 });

    const service = String(request.service_type || "").replace(/_/g, " ");
    const description = invoiceReadiness.mode === "direct_hire" ? `Direct-hire placement — ${request.customer_name || "client"}` :
      `Temporary staffing — ${service} — ${request.hours_confirmed} confirmed hr` +
      (workerCount ? ` (${workerCount} worker${workerCount === 1 ? "" : "s"} assigned)` : "") +
      (request.job_date ? ` — ${request.job_date}` : "");
    const { error: lineErr } = await db.from("invoice_line_items").insert({
      company_id: companyId,
      invoice_id: invoice.id,
      description: description.slice(0, 500),
      quantity: invoiceReadiness.quantity,
      unit_price: billRate,
      amount: Math.round(invoiceReadiness.quantity * billRate * 100) / 100,
      sort_order: 0,
    });
    if (lineErr) return NextResponse.json({ error: "Invoice created but its line failed to save." }, { status: 500 });

    return NextResponse.json({ ok: true, invoice });
  } catch {
    return NextResponse.json({ error: "Could not create the invoice." }, { status: 500 });
  }
}
