// Temp staffing — compliance clocks (Group D, 2026-12-01).
//
// Two clocks the agency runs on recorded facts, never on memory:
//
// FINAL PAY. Missouri (RSMo 290.110): a DISCHARGED worker's final pay
// is due on the day of discharge — the employer who makes them wait
// owes continuing wages as a penalty. A worker who RESIGNED is due
// by the next regular payday. Other states have their own rules and
// their own penalties; until a state's rule is verified it is NOT
// borrowed from Missouri — the clock says so plainly.
//
// RETENTION. How long each record type must be kept before it may be
// destroyed: I-9 (3 years after hire or 1 year after separation,
// whichever is later — 8 CFR 274a.2), IRS employment-tax records
// (4 years), FLSA payroll records (3 years) and timecards (2 years),
// OSHA injury/illness logs (5 years — 29 CFR 1904.44), hiring
// records for applicants not hired (1 year). "Keep until" is the
// earliest lawful destruction date, not a destruction order.

function addYears(isoDate, years) {
  if (!isoDate) return null;
  const d = new Date(`${isoDate}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return null;
  d.setUTCFullYear(d.getUTCFullYear() + years);
  return d.toISOString().slice(0, 10);
}

// Final-pay clock for one separated worker.
// input: { state, separationType, separatedAt, lastPaymentDate, today }
// -> { status: 'not_separated' | 'due_today' | 'overdue' | 'paid' |
//      'next_payday' | 'state_not_configured', dueDate, note }
export function finalPayClock({ state, separationType, separatedAt, lastPaymentDate, today }) {
  if (!separatedAt || !separationType) return { status: "not_separated", dueDate: null, note: "" };
  const t = today || new Date().toISOString().slice(0, 10);
  const paid = lastPaymentDate && lastPaymentDate >= separatedAt;
  if (String(state || "").toUpperCase() !== "MO" && state !== "Missouri") {
    return {
      status: "state_not_configured",
      dueDate: null,
      note: "Final-pay timing for this state is not configured in the app — check the state's rule directly. Missouri's rule is never borrowed for another state.",
    };
  }
  if (separationType === "discharged") {
    if (paid) return { status: "paid", dueDate: separatedAt, note: "Final pay recorded on or after the discharge date." };
    return {
      status: t > separatedAt ? "overdue" : "due_today",
      dueDate: separatedAt,
      note: "Missouri (RSMo 290.110): a discharged worker's final pay is due on the day of discharge. Waiting can owe continuing wages as a penalty.",
    };
  }
  if (separationType === "resigned") {
    if (paid) return { status: "paid", dueDate: null, note: "Final pay recorded after the resignation." };
    return {
      status: "next_payday",
      dueDate: null,
      note: "Missouri: a worker who resigned is due their final pay by the next regular payday.",
    };
  }
  return {
    status: "next_payday",
    dueDate: null,
    note: "Assignment ended — final pay follows the regular payday unless the worker was discharged (then it was due the day of discharge).",
  };
}

// Retention rows for one worker's file.
export function workerRetentionClocks({ hireDate, separatedAt, applicationCreatedAt }) {
  const rows = [];
  if (hireDate || separatedAt) {
    const candidates = [addYears(hireDate, 3), addYears(separatedAt, 1)].filter(Boolean);
    rows.push({
      label: "Form I-9",
      keepUntil: candidates.length ? candidates.sort().slice(-1)[0] : null,
      basis: "3 years after hire or 1 year after separation, whichever is later (8 CFR 274a.2).",
    });
  }
  if (applicationCreatedAt && !hireDate) {
    rows.push({
      label: "Application (not hired)",
      keepUntil: addYears(applicationCreatedAt, 1),
      basis: "Hiring records for applicants who were not hired are kept 1 year.",
    });
  }
  return rows;
}

// Company-level retention rules — the anchors differ per record type,
// so these read as rules with their periods, shown in the reports
// panel next to the per-worker clocks.
export const RETENTION_RULES = [
  { label: "Payroll records", period: "3 years", basis: "FLSA payroll records (29 CFR 516.5)." },
  { label: "Timecards / time records", period: "2 years", basis: "FLSA basic records (29 CFR 516.6)." },
  { label: "Employment tax records", period: "4 years", basis: "IRS employment-tax record retention." },
  { label: "OSHA injury & illness logs", period: "5 years", basis: "29 CFR 1904.44 — save the log, forms and annual summary 5 years." },
  { label: "Background-check reports", period: "5 years recommended", basis: "FCRA dispute and litigation window — keep the report, disclosure and authorization together." },
];
