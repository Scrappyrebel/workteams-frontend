// Shared schedule-time matching for WorkTeams clock-in and attendance alerts.
// Times are interpreted in the given timeZone (defaults to America/Chicago);
// pass the company's timezone for company-local shift boundaries.
function offsetMinutesAt(date, timeZone) {
  const zone = new Intl.DateTimeFormat("en-US", {
    timeZone, timeZoneName: "longOffset",
    year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(date).find((x) => x.type === "timeZoneName")?.value || "GMT+00:00";
  const match = zone.match(/GMT([+-])(\d{2}):(\d{2})/);
  if (!match) return 0;
  const minutes = Number(match[2]) * 60 + Number(match[3]);
  return match[1] === "-" ? -minutes : minutes;
}

export function localShiftToUtc(dateText, timeText, timeZone = "America/Chicago") {
  const [y, m, d] = String(dateText).split("-").map(Number);
  const [hour, minute, second = 0] = String(timeText).split(":").map(Number);
  const probe = new Date(Date.UTC(y, m - 1, d, hour, minute, second));
  let utc = new Date(probe.getTime() - offsetMinutesAt(probe, timeZone) * 60000);
  // Correct the offset if the shift crosses a daylight-saving transition.
  const correctedOffset = offsetMinutesAt(utc, timeZone);
  if (correctedOffset !== offsetMinutesAt(probe, timeZone)) {
    utc = new Date(probe.getTime() - correctedOffset * 60000);
  }
  return utc;
}

export function shiftBounds(shift, timeZone = "America/Chicago") {
  const start = localShiftToUtc(shift.shift_date, shift.start_time, timeZone);
  let endDate = shift.shift_date;
  if (String(shift.end_time) <= String(shift.start_time)) {
    const [y, m, d] = shift.shift_date.split("-").map(Number);
    endDate = new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
  }
  const end = localShiftToUtc(endDate, shift.end_time || shift.start_time, timeZone);
  return { start, end };
}

// Calendar scope is independent of punctuality. A worker may start early
// on the assigned workday and may arrive arbitrarily late. Selecting a
// past-dated assignment requires its explicit ID, not an automatic guess.
export function assignmentDay(atTime, timeZone = "America/Chicago") {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(new Date(atTime));
  const value = (name) => parts.find(part => part.type === name)?.value;
  return `${value("year")}-${value("month")}-${value("day")}`;
}

export function previousAssignmentDay(day) {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d - 1)).toISOString().slice(0, 10);
}

// Callers must scope shifts to the authenticated company/member/site. The
// date boundary prevents early clock-in for a future scheduled day; it is
// NOT a late cutoff. Explicit ID is required to select an older workday.
export function chooseAssignedShift(shifts, atTime, usedShiftIds = new Set(), timeZone = "America/Chicago", explicitId = null) {
  const now = new Date(atTime).getTime();
  if (!Number.isFinite(now)) return null;
  const today = assignmentDay(atTime, timeZone);
  const yesterday = previousAssignmentDay(today);
  const eligible = (shifts || []).filter((shift) => {
    if (!shift.id || !shift.shift_date || !shift.start_time || !shift.end_time || usedShiftIds.has(shift.id)) return false;
    if (shift.shift_date > today) return false;
    if (explicitId !== null) return shift.id === explicitId;
    return shift.shift_date === today ||
      (shift.shift_date === yesterday && String(shift.end_time) <= String(shift.start_time));
  }).sort((a, b) => {
    const aDelta = Math.abs(now - shiftBounds(a, timeZone).start.getTime());
    const bDelta = Math.abs(now - shiftBounds(b, timeZone).start.getTime());
    return aDelta - bDelta || String(a.id).localeCompare(String(b.id));
  });
  return eligible[0] || null;
}

// An employee can already have clocked OUT before the five-minute attendance
// cron runs. Shift_id may also be wrong in older records due to prior "first
// shift today" matching. An actual time entry for this employee at this site
// overlapping this shift is evidence of attendance even if shift_id was wrong.
export function hasShiftAttendance(shift, entries, asOf, timeZone = "America/Chicago") {
  const { start, end } = shiftBounds(shift, timeZone);
  const now = new Date(asOf).getTime();
  // A completed visit that ENDED well before this shift's start is not
  // attendance for a later shift at the same site. Five minutes allows a
  // genuinely early finishing hand-off, not an earlier unrelated visit.
  const minimumFinish = start.getTime() - 5 * 60_000;
  const windowEnd = end.getTime() + 15 * 60_000;
  return (entries || []).some((entry) => {
    if (entry.company_id !== shift.company_id ||
        entry.member_id !== shift.member_id ||
        entry.location_id !== shift.location_id) return false;
    const begun = new Date(entry.clock_in).getTime();
    const finished = entry.clock_out ? new Date(entry.clock_out).getTime() : now;
    if (!Number.isFinite(begun) || !Number.isFinite(finished) ||
        begun > now || finished < begun) return false;
    // An actual clock-in explicitly bound to this shift counts even
    // when the employee starts and finishes work before scheduled start.
    // Do not credit unrelated visits or an incorrect historic shift_id.
    // A new explicitly bound visit counts ONLY for its own assignment,
    // even if a separate job at the same site overlaps in plan.
    if (entry.assigned_clock_policy === true && entry.shift_id !== shift.id) return false;
    if (entry.shift_id === shift.id) {
      const localMidnight = localShiftToUtc(shift.shift_date, "00:00:00", timeZone).getTime();
      // New policy rows were bound explicitly and snapshotted in the
      // transaction, so even attendance after the end/day is valid.
      if (entry.assigned_clock_policy === true) return begun >= localMidnight;
      // Historical rows may carry an old wrong first-shift-of-day link.
      return begun >= localMidnight && begun <= start.getTime() + 30 * 60_000;
    }
    return begun <= windowEnd && finished >= minimumFinish;
  });
}
