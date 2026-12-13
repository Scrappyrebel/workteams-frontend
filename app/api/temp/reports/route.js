import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { checkRateLimit, clientIp } from "../../../../lib/rate-limit";
import { finalPayClock } from "../../../../lib/temp-clocks";
import { tempOperationsSummary } from "../../../../lib/temp-operations-report.mjs";

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

// Manager-only temp module reports (Group D): fill rate, no-show
// rate, margin per order from confirmed hours, and the final-pay
// flags. Everything is computed from the module's own records —
// nothing here estimates or invents a number.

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

export async function GET(req) {
  try {
    const rl = checkRateLimit(`temp-reports:${clientIp(req)}`, { limit: 30, windowMs: 60_000 });
    if (!rl.ok) return NextResponse.json({ error: "Too many requests." }, { status: 429 });
    const { searchParams } = new URL(req.url);
    const companyId = searchParams.get("companyId");
    if (!companyId) return NextResponse.json({ error: "companyId is required." }, { status: 400 });
    const { db, error } = await managerDb(req, companyId);
    if (error) return NextResponse.json({ error }, { status: 403 });

    const [{ data: requests }, { data: company }, { data: conversions }] = await Promise.all([
      db.from("temp_job_requests")
        .select("id, customer_name, status, hours_confirmed, bill_rate_confirmed, cleaners_needed, engagement_type, quoted_cents")
        .eq("company_id", companyId)
        .limit(1000),
      db.from("companies").select("state").eq("id", companyId).maybeSingle(),
      db.from("temp_hire_conversions")
        .select("status, conversion_fee_cents")
        .eq("company_id", companyId)
        .limit(1000),
    ]);
    const reqs = requests || [];
    // Assignments carry no company_id — scope them through this
    // company's own job requests, never a cross-company pull.
    let asgs = [];
    if (reqs.length) {
      const { data: assignments } = await db
        .from("temp_assignments")
        .select("id, job_request_id, member_id, status, pay_rate_cents")
        .in("job_request_id", reqs.map((r) => r.id))
        .limit(2000);
      asgs = assignments || [];
    }

    // Fill rate: orders that got at least one assignment.
    const filledIds = new Set(asgs.map((a) => a.job_request_id));
    const filled = reqs.filter((r) => filledIds.has(r.id)).length;

    // No-show rate over assignments that reached a working decision.
    const decided = asgs.filter((a) => !["offered", "cancelled", "declined", "expired"].includes(a.status));
    const noShows = decided.filter((a) => a.status === "no_show").length;

    // Margin per order from CLIENT-CONFIRMED hours: billed at the
    // confirmed bill rate, costed at the assigned temp's pay rate.
    const margins = [];
    let totalBill = 0, totalCost = 0;
    for (const r of reqs) {
      if (r.hours_confirmed == null) continue;
      const hours = Number(r.hours_confirmed);
      const billRate = r.bill_rate_confirmed != null ? Number(r.bill_rate_confirmed) : null;
      const asg = asgs.find((a) => a.job_request_id === r.id && a.pay_rate_cents != null);
      const payRate = asg ? asg.pay_rate_cents / 100 : null;
      const bill = billRate != null ? hours * billRate : null;
      const cost = payRate != null ? hours * payRate : null;
      const margin = bill != null && cost != null ? bill - cost : null;
      if (bill != null) totalBill += bill;
      if (cost != null) totalCost += cost;
      margins.push({
        requestId: r.id,
        customer: r.customer_name || "Client",
        hours,
        bill, cost, margin,
        note: margin == null ? "Bill rate or pay rate not recorded — margin can't be shown honestly." : "",
      });
    }

    // Final-pay flags for separated workers.
    let finalPayFlags = [];
    const { data: separated } = await db
      .from("temp_applications")
      .select("id, full_name, member_id, separated_at, separation_type")
      .eq("company_id", companyId)
      .not("separated_at", "is", null)
      .limit(200);
    if (separated && separated.length) {
      const today = new Date().toISOString().slice(0, 10);
      const memberIds = separated.map((a) => a.member_id).filter(Boolean);
      const { data: payments } = memberIds.length
        ? await db.from("temp_payments")
            .select("member_id, payment_date")
            .eq("company_id", companyId)
            .in("member_id", memberIds)
            .order("payment_date", { ascending: false })
        : { data: [] };
      const lastPay = {};
      for (const p of payments || []) {
        if (!lastPay[p.member_id]) lastPay[p.member_id] = p.payment_date;
      }
      finalPayFlags = separated.map((a) => {
        const clock = finalPayClock({
          state: company?.state || null,
          separationType: a.separation_type || "",
          separatedAt: a.separated_at,
          lastPaymentDate: a.member_id ? lastPay[a.member_id] || null : null,
          today,
        });
        return { name: a.full_name || "Worker", ...clock };
      }).filter((f) => f.status !== "paid" && f.status !== "not_separated");
    }

    const pct = (n, d) => (d > 0 ? Math.round((n / d) * 1000) / 10 : null);
    const operations = tempOperationsSummary(reqs, asgs, conversions || []);
    return NextResponse.json({
      fill: { requests: reqs.length, filled, rate: pct(filled, reqs.length) },
      noShow: { decided: decided.length, noShows, rate: pct(noShows, decided.length) },
      margins,
      marginTotals: { bill: totalBill, cost: totalCost, margin: totalBill - totalCost },
      finalPayFlags,
      operations,
    });
  } catch {
    return NextResponse.json({ error: "Reports unavailable." }, { status: 500 });
  }
}
