import { lateReasonForClockOut } from "../../../../lib/late-clock-reason.mjs";
import { devicePunchTime } from "../../../../lib/local-shift.mjs";
import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { checkRateLimit, clientIp } from "../../../../lib/rate-limit";

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

function admin() {
  return createClient(SUPABASE_URL, SERVICE_KEY);
}

async function authedUser(req) {
  const token = (req.headers.get("authorization") || "").replace(/^Bearer /i, "");
  if (!token) return null;
  const sb = createClient(SUPABASE_URL, ANON_KEY, {
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const { data: { user } } = await sb.auth.getUser();
  return user || null;
}

// POST { companyId, entryId, lat, lng } -> { entry }
// Server-issued timestamp; only the member's own open entry can be closed.
export async function POST(req) {
  try {
    const rl = checkRateLimit(`clock-out:${clientIp(req)}`, { limit: 30, windowMs: 60_000 });
    if (!rl.ok) {
      return NextResponse.json({ error: "Too many requests. Try again shortly." }, { status: 429 });
    }

    const user = await authedUser(req);
    if (!user) return NextResponse.json({ error: "Sign in required" }, { status: 401 });

    const { companyId, entryId, lat, lng, punchId, tappedAt, offlineAtTap, lateReason } = await req.json();
    if (!companyId || !entryId) {
      return NextResponse.json({ error: "companyId and entryId are required" }, { status: 400 });
    }

    const sb = admin();

    const { data: member, error: memberError } = await sb
      .from("company_members")
      .select("id, company_id")
      .eq("company_id", companyId)
      .eq("user_id", user.id)
      .maybeSingle();
    if (memberError) throw memberError;
    if (!member) return NextResponse.json({ error: "No access to this company" }, { status: 403 });

    const { data: entry, error: entryError } = await sb
      .from("time_entries")
      // clock_in included so the idempotent already-closed answer below
      // carries the entry's full recorded state (the punch outbox confirms
      // deliveries by read-back and shows the shift length from it).
      .select("id, member_id, company_id, clock_in, clock_out, location_id, punch_revision, shift_id, late_reason_required, late_reason, scheduled_start_snapshot")
      .eq("id", entryId)
      .maybeSingle();
    if (entryError) throw entryError;
    if (!entry || entry.company_id !== companyId || entry.member_id !== member.id) {
      return NextResponse.json({ error: "Entry not found" }, { status: 404 });
    }
    if (entry.clock_out) {
      if (punchId && Date.parse(entry.clock_out) !== Date.parse(tappedAt)) return NextResponse.json({error:"Original finishing time differs from the recorded time; management review required."},{status:409});
      // Idempotent: a retry after a successful clock-out returns success with
      // the SAME entry — never a second timestamp, never a failure that
      // forces the employee to start over.
      if (lateReason !== undefined && entry.late_reason_required &&
          (typeof lateReason !== "string" || lateReason.trim() !== entry.late_reason)) {
        return NextResponse.json({ error: "The recorded late reason differs from this retry; management review required." }, { status: 409 });
      }
      return NextResponse.json({ entry, alreadyClosed: true });
    }

    // STAMP FIRST (restored pre-offline ordering, owner decision
    // 2026-12-11): the clock-out timestamp is written now, with
    // upload_pending: true, and proof is completed afterward through
    // /api/time/clock-out/complete. The Dec 2, 2026 online proof gate
    // (validateOnly pre-verification before the stamp) is REMOVED: no
    // proof state can ever hold a clock-out hostage again. The
    // offlineAtTap field is still accepted for legacy drained punches
    // but no longer changes this route's behavior.

    let originalTime;
    try { originalTime = punchId ? devicePunchTime(tappedAt,Date.now(),entry.clock_in) : new Date().toISOString(); }
    catch(error) { return NextResponse.json({error:error.message, code:error.code, timestampReview:error.details},{status:error.retryable ? 503 : 400}); }

    const reasonCheck = lateReasonForClockOut(entry, lateReason);
    if (!reasonCheck.ok) {
      return NextResponse.json({ error: reasonCheck.error, code: "late_reason_required" }, { status: 422 });
    }
    const { data: updated, error } = await sb
      .from("time_entries")
      .update({
        clock_out: originalTime,
        ...(entry.late_reason_required ? { late_reason: reasonCheck.reason } : {}),
        clock_out_lat: lat != null && lat !== "" && Number.isFinite(Number(lat)) ? Number(lat) : null,
        clock_out_lng: lng != null && lng !== "" && Number.isFinite(Number(lng)) ? Number(lng) : null,
        upload_pending: true, // proof uploads finish after the timestamp saves
      })
      .eq("id", entryId)
      .eq("company_id", companyId)
      .eq("member_id", member.id)
      .is("clock_out", null)
      .select()
      .maybeSingle();
    if (error) {
      console.error("clock-out update failed", error.message);
      return NextResponse.json({ error: "Clock-out failed. Try again." }, { status: 500 });
    }
    if (updated) return NextResponse.json({ entry: updated });
    const {data: closed} = await sb.from("time_entries").select("*").eq("id",entryId).eq("company_id",companyId).eq("member_id",member.id).maybeSingle();
    if (closed?.clock_out && (!punchId || Date.parse(closed.clock_out) === Date.parse(tappedAt)) && (!entry.late_reason_required || closed.late_reason === reasonCheck.reason)) return NextResponse.json({entry:closed});
    return NextResponse.json({error:"Clock-out could not be confirmed; original punch remains pending."},{status:503});
  } catch (e) {
    console.error("clock-out error", e);
    return NextResponse.json({ error: "Clock-out failed. Try again." }, { status: 500 });
  }
}
