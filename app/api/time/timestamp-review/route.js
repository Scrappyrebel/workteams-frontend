import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { checkRateLimit, clientIp } from "../../../../lib/rate-limit";

export async function POST(req) {
  const rl = checkRateLimit(`timestamp-review:${clientIp(req)}`, { limit: 20, windowMs: 60000 });
  if (!rl.ok) return NextResponse.json({ error: "Too many requests." }, { status: 429 });
  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  try {
    const client = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
      { global: { headers: { Authorization: `Bearer ${token}` } } });
    const { data: { user }, error: authError } = await client.auth.getUser();
    if (authError || !user) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
    const body = await req.json();
    // Require an explicit offset: never interpret the server's local timezone.
    if (typeof body.approvedTimestamp !== "string" || !/(?:Z|[+-]\d{2}:\d{2})$/i.test(body.approvedTimestamp) ||
        !Number.isFinite(Date.parse(body.approvedTimestamp))) {
      return NextResponse.json({ error: "Finishing time requires a date, time and timezone offset." }, { status: 400 });
    }
    const { data, error } = await client.rpc("review_clock_out_timestamp", {
      p_company_id: body.companyId, p_entry_id: body.entryId, p_expected_revision: body.expectedRevision,
      p_original_device_timestamp: body.originalTimestamp, p_punch_id: body.punchId,
      p_approved_clock_out: body.approvedTimestamp, p_reason: body.reason,
    });
    if (error) return NextResponse.json({ error: "Timestamp review was not saved. Verify your manager access, original punch details and current entry, then retry." }, { status: 409 });
    return NextResponse.json({ entry: data });
  } catch {
    return NextResponse.json({ error: "Timestamp review could not be confirmed. Refresh before retrying." }, { status: 503 });
  }
}
