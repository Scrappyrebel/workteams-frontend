import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { checkRateLimit, clientIp } from "../../../../lib/rate-limit";

// POST { companyId, targetMemberId, locationId, clockIn, clockOut, reason }
// Audited manual entry of a wholly missed shift (owner decision,
// 2026-12-11). All rigor lives in the add_manual_time_entry RPC
// (migration 20261211203000_audited_manual_time_entry.sql — NOT APPLIED
// until Wendy/Sebastian approve it): it verifies the manager role,
// validates the times, and writes the permanent audit record in the
// same transaction as the entry. Until that migration runs, the RPC
// does not exist and this route answers 409 — the time page detects
// the audit table the same way and hides the form.
export async function POST(req) {
  const rl = checkRateLimit(`manual-entry:${clientIp(req)}`, { limit: 20, windowMs: 60000 });
  if (!rl.ok) return NextResponse.json({ error: "Too many requests." }, { status: 429 });
  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  try {
    const client = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
      { global: { headers: { Authorization: `Bearer ${token}` } } });
    const { data: { user }, error: authError } = await client.auth.getUser();
    if (authError || !user) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
    const body = await req.json();
    // Require explicit offsets for both times: never interpret the
    // server's local timezone (same rule as the timestamp review).
    const hasOffset = (v) => typeof v === "string" && /(?:Z|[+-]\d{2}:\d{2})$/i.test(v) && Number.isFinite(Date.parse(v));
    if (!hasOffset(body.clockIn) || !hasOffset(body.clockOut)) {
      return NextResponse.json({ error: "Clock-in and clock-out each require a date, time and timezone offset." }, { status: 400 });
    }
    if (typeof body.reason !== "string" || body.reason.trim().length < 3) {
      return NextResponse.json({ error: "A reason is required — it is kept permanently with the entry." }, { status: 400 });
    }
    const { data, error } = await client.rpc("add_manual_time_entry", {
      p_company_id: body.companyId, p_target_member_id: body.targetMemberId,
      p_location_id: body.locationId || null,
      p_clock_in: body.clockIn, p_clock_out: body.clockOut, p_reason: body.reason,
    });
    if (error) return NextResponse.json({ error: "Manual entry was not saved. Verify your manager access, the employee, and that the times do not overlap an existing entry, then retry." }, { status: 409 });
    return NextResponse.json({ entry: data });
  } catch {
    return NextResponse.json({ error: "Manual entry could not be confirmed. Refresh before retrying." }, { status: 503 });
  }
}
