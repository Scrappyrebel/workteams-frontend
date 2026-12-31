import { devicePunchTime } from "../../../../lib/local-shift.mjs";
import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { checkRateLimit, clientIp } from "../../../../lib/rate-limit";
import { entitledTier, canUse } from "../../../../lib/tiers";
import { chooseAssignedShift, isPastClockInWindow } from "../../../../lib/attendance-shifts.mjs";

const MOBILE_APP_CHANNEL = "mobile_app";
const DESKTOP_WEB_CHANNEL = "desktop_web";
function locationAllowsPunchChannel(location, requested) {
  const configured = location?.employee_clock_mode === DESKTOP_WEB_CHANNEL ? DESKTOP_WEB_CHANNEL : MOBILE_APP_CHANNEL;
  return configured === requested;
}

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

function admin() {
  return createClient(SUPABASE_URL, SERVICE_KEY);
}

// Verify the caller's JWT and return the user, or null.
async function authedUser(req) {
  const token = (req.headers.get("authorization") || "").replace(/^Bearer /i, "");
  if (!token) return null;
  const sb = createClient(SUPABASE_URL, ANON_KEY, {
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const { data: { user } } = await sb.auth.getUser();
  return user || null;
}

function haversineMeters(lat1, lon1, lat2, lon2) {
  const R = 6371000;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) *
    Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return 2 * R * Math.asin(Math.sqrt(a));
}

function zonedDate(value, timeZone) {
  // Match the work site's calendar day, in the COMPANY's timezone —
  // not the employee device's zone, and not a hardcoded one.
  // (Audit §8, 2026-11-15: this used to be fixed to America/Chicago,
  // so for a company in another timezone the "today" whose shifts
  // were fetched could be the wrong day near local midnight, while
  // the shift choice below already used the company's own zone.
  // America/Chicago remains only the fallback when a company has
  // no timezone set, matching the rest of the app.)
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timeZone || "America/Chicago", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(value);
  const p = (part) => parts.find((x) => x.type === part)?.value;
  return `${p("year")}-${p("month")}-${p("day")}`;
}

// POST { companyId, locationId, lat, lng } -> { entry }
// Server-issued timestamp; geofence enforced server-side.
export async function POST(req) {
  try {
    const rl = checkRateLimit(`clock-in:${clientIp(req)}`, { limit: 30, windowMs: 60_000 });
    if (!rl.ok) {
      return NextResponse.json({ error: "Too many requests. Try again shortly." }, { status: 429 });
    }

    const user = await authedUser(req);
    if (!user) return NextResponse.json({ error: "Sign in required" }, { status: 401 });

    const { companyId, locationId, lat, lng, clockInRole, punchId, tappedAt, punchChannel = MOBILE_APP_CHANNEL } = await req.json();
    if (!companyId || !locationId) {
      return NextResponse.json({ error: "companyId and locationId are required" }, { status: 400 });
    }
    if (clockInRole && !["cleaner", "manager"].includes(clockInRole)) {
      return NextResponse.json({ error: "Invalid role selection." }, { status: 400 });
    }
    if (![MOBILE_APP_CHANNEL, DESKTOP_WEB_CHANNEL].includes(punchChannel)) {
      return NextResponse.json({ error: "Invalid employee clock channel." }, { status: 400 });
    }

    let originalTime;
    try {
      originalTime = punchId ? devicePunchTime(tappedAt) : new Date().toISOString();
      if (punchId && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(punchId)) throw new Error("Invalid punch identity");
    } catch (error) { return NextResponse.json({error:error.message, code:error.code, timestampReview:error.details},{status:error.retryable ? 503 : 400}); }
    const sb = admin();

    const { data: member } = await sb
      .from("company_members")
      .select("id, company_id, role")
      .eq("company_id", companyId)
      .eq("user_id", user.id)
      .maybeSingle();
    if (!member) return NextResponse.json({ error: "No access to this company" }, { status: 403 });

    if (punchId) {
      const {data: prior} = await sb.from("time_entries").select("*").eq("id",punchId).eq("company_id",companyId).eq("member_id",member.id).maybeSingle();
      if (prior) return Date.parse(prior.clock_in) === Date.parse(originalTime) && prior.location_id === locationId ? NextResponse.json({entry:prior}) : NextResponse.json({error:"Original clock-in conflicts with an existing record; contact management."},{status:409});
    }

    const { data: existing } = await sb
      .from("time_entries")
      .select("id")
      .eq("company_id", companyId)
      .eq("member_id", member.id)
      .is("clock_out", null)
      .limit(1)
      .maybeSingle();
    if (existing) {
      return NextResponse.json({ error: "You are already clocked in." }, { status: 409 });
    }

    const { data: company } = await sb
      .from("companies")
      .select("id, tier, subscription_status, timezone")
      .eq("id", companyId)
      .single();
    // require_geofence arrives with migration 102; until it has run,
    // the select falls back to the pre-102 columns and the fence stays
    // required (today's behavior).
    let locationRes = await sb
      .from("locations")
      .select("id, company_id, name, lat, lng, geofence_radius_m, require_geofence, employee_clock_mode")
      .eq("id", locationId)
      .maybeSingle();
    if (locationRes.error) {
      locationRes = await sb
        .from("locations")
        .select("id, company_id, name, lat, lng, geofence_radius_m")
        .eq("id", locationId)
        .maybeSingle();
    }
    const { data: location } = locationRes;
    if (!location || location.company_id !== companyId) {
      return NextResponse.json({ error: "Location not found in this company" }, { status: 400 });
    }
    if (!locationAllowsPunchChannel(location, punchChannel)) {
      const message = punchChannel === DESKTOP_WEB_CHANNEL
        ? "This location is configured for phone-app clocking. Use the phone app so required video and photo proof remains attached to the shift."
        : "This location is configured for the desktop time clock. Use the company computer clock-in page.";
      return NextResponse.json({ error: message }, { status: 403 });
    }

    // SECURITY: a shift scheduled for Kristin (or anyone else) must NEVER
    // authorize the signed-in member. Only this member's own dated shift at
    // this exact company + location permits an ordinary clock-in. Read the
    // schedule BEFORE inserting any time entry. Management exceptions use the
    // separately authenticated manager-clock endpoint and audit notes.
    const now = new Date(originalTime);
    const todayStr = zonedDate(now, company?.timezone);
    // Yesterday as a calendar day in the company's zone (exact
    // across daylight-saving changes, where "24 hours ago" can
    // land on the wrong date).
    const [ty, tm, td] = todayStr.split("-").map(Number);
    const yesterdayStr = new Date(Date.UTC(ty, tm - 1, td) - 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const { data: memberShifts, error: shiftError } = await sb
      .from("shifts")
      .select("id, shift_date, start_time, end_time")
      .eq("company_id", companyId)
      .eq("member_id", member.id)
      .eq("location_id", locationId)
      .in("shift_date", [yesterdayStr, todayStr])
      .order("start_time", { ascending: true });
    if (shiftError) {
      console.error("Clock-in schedule authorization failed", shiftError.message);
      return NextResponse.json({ error: "Could not verify your schedule. Try again or contact your manager." }, { status: 503 });
    }
    // Choose the nearest eligible shift at THIS site and time. Previously
    // .find() returned the first shift of the day (even a morning shift at
    // 6 PM), causing false missing-clock-in alerts for the later shift.
    const shift = chooseAssignedShift(memberShifts, now, new Set(), company?.timezone || "America/Chicago");
    if (!shift) {
      const todayAssignments = (memberShifts || []).filter((s) => s.shift_date === todayStr ||
        (s.shift_date === yesterdayStr && s.start_time > s.end_time && isPastClockInWindow(s, now, company?.timezone || "America/Chicago")));
      return NextResponse.json(
        { error: todayAssignments.length
          ? "Your shift is over an hour past its scheduled start. A verified manager must authorize clock-in."
          : "You have no shift assigned to YOUR account at this location today. Ask management to check your schedule." },
        { status: 403 }
      );
    }

    // Server-side geofence check (Plus/Pro feature).
    // Per-location tick box (Wendy, 2026-11-18): a location with no
    // signal gets require_geofence = false and the fence is skipped.
    const geoEnforced =
      canUse(entitledTier(company), "geofencing") && location.lat != null && location.lng != null && location.require_geofence !== false;
    if (canUse(entitledTier(company), "geofencing") && location.require_geofence !== false && (location.lat == null || location.lng == null)) {
      return NextResponse.json({error:"Required geofence is not configured; contact management."},{status:403});
    }
    if (geoEnforced) {
      const plat = Number(lat);
      const plng = Number(lng);
      if (lat == null || lng == null || lat === "" || lng === "" || !Number.isFinite(plat) || !Number.isFinite(plng) || Math.abs(plat)>90 || Math.abs(plng)>180) {
        return NextResponse.json(
          { error: `Location sharing is required to clock in at ${location.name}.` },
          { status: 400 }
        );
      }
      const radius = parseInt(location.geofence_radius_m, 10) || 300;
      const dist = haversineMeters(plat, plng, parseFloat(location.lat), parseFloat(location.lng));
      if (dist > radius) {
        return NextResponse.json(
          { error: `You must be at ${location.name} to clock in (${Math.round(dist)}m away, limit ${radius}m).` },
          { status: 403 }
        );
      }
    }

    // Snapshot the hat they clocked in as + the pay rate, so payroll stays
    // correct even if rates change later. Falls back to their single rate.
    let payRateApplied = null;
    if (clockInRole) {
      const { data: pay } = await sb
        .from("member_pay")
        .select("cleaner_hourly_rate, manager_hourly_rate, hourly_rate")
        .eq("member_id", member.id)
        .maybeSingle();
      const rate = clockInRole === "manager" ? pay?.manager_hourly_rate : pay?.cleaner_hourly_rate;
      if (rate == null) {
        return NextResponse.json({ error: "That role has no pay rate set. Ask your manager." }, { status: 400 });
      }
      payRateApplied = rate;
    }

    const { data: entry, error } = await sb
      .from("time_entries")
      .insert({
        ...(punchId ? { id: punchId } : {}),
        company_id: companyId,
        member_id: member.id,
        location_id: locationId,
        shift_id: shift.id,
        clock_in: originalTime, // original durable device punch time
        clock_in_lat: Number.isFinite(Number(lat)) ? Number(lat) : null,
        clock_in_lng: Number.isFinite(Number(lng)) ? Number(lng) : null,
        clock_in_role: clockInRole || null,
        pay_rate_applied: payRateApplied,
        punch_channel: punchChannel,
      })
      .select()
      .single();
    if (error) {
      console.error("clock-in insert failed", error.message);
      return NextResponse.json({ error: "Clock-in failed. Try again." }, { status: 500 });
    }
    return NextResponse.json({ entry });
  } catch (e) {
    console.error("clock-in error", e);
    return NextResponse.json({ error: "Clock-in failed. Try again." }, { status: 500 });
  }
}

