import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { checkRateLimit, clientIp } from "../../../../lib/rate-limit";
import { sendPush, pushConfigured } from "../../../../lib/push";
import { appUrlFrom } from "../../../../lib/app-url";
import { isPastClockInWindow } from "../../../../lib/attendance-shifts.mjs";

const fail = (error, status) => NextResponse.json({ error }, { status });

export async function POST(req) {
  try {
    const rl = checkRateLimit(`late-clock-in-alert:${clientIp(req)}`, { limit: 20, windowMs: 60_000 });
    if (!rl.ok) return fail("Too many requests. Try again shortly.", 429);
    const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
    if (!token) return fail("Sign in required.", 401);
    const auth = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, {
      global: { headers: { Authorization: `Bearer ${token}` } },
    });
    const { data: { user }, error: authError } = await auth.auth.getUser();
    if (authError || !user) return fail("Sign in required.", 401);

    const { companyId, shiftId } = await req.json();
    if (typeof companyId !== "string" || typeof shiftId !== "string" || !companyId || !shiftId)
      return fail("Company and shift required.", 400);
    const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
    const { data: member, error: memberError } = await sb.from("company_members")
      .select("id,display_name").eq("company_id", companyId).eq("user_id", user.id).maybeSingle();
    if (memberError) throw memberError;
    if (!member) return fail("No access to this company.", 403);

    const { data: shift, error: shiftError } = await sb.from("shifts")
      .select("id,company_id,member_id,location_id,shift_date,start_time,end_time")
      .eq("id", shiftId).eq("company_id", companyId).eq("member_id", member.id).maybeSingle();
    if (shiftError) throw shiftError;
    if (!shift) return fail("Your assigned shift was not found.", 404);
    const { data: company, error: companyError } = await sb.from("companies")
      .select("timezone").eq("id", companyId).single();
    if (companyError || !company) throw companyError || new Error("Company unavailable");
    const tz = company.timezone || "America/Chicago";
    const now = new Date();
    const dates = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year:"numeric", month:"2-digit", day:"2-digit" });
    const today = dates.format(now);
    const [y,m,d] = today.split("-").map(Number);
    const yesterday = new Date(Date.UTC(y,m-1,d-1)).toISOString().slice(0,10);
    if (!(shift.shift_date === today || (shift.shift_date === yesterday && shift.start_time > shift.end_time)) ||
        !isPastClockInWindow(shift, now, tz)) {
      return fail("This shift is not past its one-hour clock-in window today.", 409);
    }

    // A request is only a notification. It never grants an override or
    // creates a time entry; a verified manager still uses the existing path.
    const { data: attended, error: attendedError } = await sb.from("time_entries")
      .select("id").eq("company_id", companyId).eq("member_id", member.id)
      .eq("shift_id", shift.id).limit(1).maybeSingle();
    if (attendedError) throw attendedError;
    if (attended) return fail("This shift already has a confirmed clock-in.", 409);
    const { data: location, error: locationError } = await sb.from("locations")
      .select("name").eq("company_id", companyId).eq("id", shift.location_id).maybeSingle();
    if (locationError) throw locationError;
    const name = String(member.display_name || "Employee").slice(0,80);
    const locationName = String(location?.name || "assigned location").slice(0,120);
    const message = `${name} requests manager approval to clock in for the ${shift.shift_date} ${shift.start_time.slice(0,5)} shift at ${locationName}.`;
    const dedupeKey = `late-clockin:${shift.id}`;
    const readReceipt = () => sb.from("emergency_alerts").select("id,sender_member_id,audience,category")
      .eq("company_id", companyId).eq("dedupe_key", dedupeKey).maybeSingle();
    const verified = (row) => row?.id && row.sender_member_id === member.id && row.audience === "leaders" && row.category === "schedule_coverage";
    const prior = await readReceipt();
    if (prior.error) throw prior.error;
    if (prior.data) {
      if (!verified(prior.data)) return fail("Existing alert could not be verified.", 409);
      return NextResponse.json({ ok:true, alertId:prior.data.id, duplicate:true, pushed:0 });
    }
    const inserted = await sb.from("emergency_alerts").insert({
      company_id:companyId, sender_member_id:member.id, audience:"leaders",
      category:"schedule_coverage", message, location_name:locationName, dedupe_key:dedupeKey,
    }).select("id,sender_member_id,audience,category").single();
    if (inserted.error?.code === "23505") {
      const recovered = await readReceipt();
      if (recovered.error || !verified(recovered.data)) return fail("Alert not confirmed. Try again.", 503);
      return NextResponse.json({ ok:true, alertId:recovered.data.id, duplicate:true, pushed:0 });
    }
    if (inserted.error || !verified(inserted.data)) throw inserted.error || new Error("Alert not confirmed");
    const alertId = inserted.data.id;
    let pushed = 0;
    // The durable in-app request is already saved. No second alert if
    // push is unavailable; report actual push confirmation separately.
    try {
      if (pushConfigured()) {
        const {data: targets, error: targetError} = await sb.from("company_members").select("id")
          .eq("company_id", companyId).in("role", ["owner","admin","manager"]);
        if (targetError) throw targetError;
        const ids = (targets || []).map((t)=>t.id).filter((id)=>id !== member.id);
        if (ids.length) {
          const {data: subs, error: subError} = await sb.from("push_subscriptions")
            .select("endpoint,p256dh,auth").eq("company_id",companyId).in("member_id", ids);
          if (subError) throw subError;
          for (const sub of subs || []) {
            const result = await sendPush(sub, {
              title: "Late clock-in approval requested", body: message.slice(0,180),
              tag: `late-clockin-${alertId}`, url: `${appUrlFrom(req)}/app/${companyId}/emergency`,
            });
            if (result.ok) pushed++;
          }
        }
      }
    } catch (err) { console.warn("Late clock-in alert saved; phone delivery not fully confirmed."); }
    return NextResponse.json({ ok:true, alertId, pushed });
  } catch (err) {
    console.error("Late clock-in alert error", err);
    return fail("Could not confirm your manager alert. Try again.", 503);
  }
}
