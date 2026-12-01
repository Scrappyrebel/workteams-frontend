// Temp staffing — onboarding clocks.
//
// Pure date math for the deadlines the law puts on a new hire's
// paperwork, so the worker file can show what is due, what is late,
// and what is done — computed the same way in the API and in tests.
//
// Federal: I-9 Section 2 within 3 business days of the first day of
// employment (8 CFR 274a.2). Missouri: the MO W-4 copy to the
// Department of Revenue and new-hire reporting, each within 20 days
// of hire. Missouri clocks are only produced for Missouri companies —
// another state's rules are never filled in with Missouri's (the
// national-scope rule).

function parseDate(s) {
  if (!s) return null;
  const d = new Date(String(s).slice(0, 10) + "T12:00:00");
  return Number.isNaN(d.getTime()) ? null : d;
}

function fmt(d) {
  return d.toISOString().slice(0, 10);
}

export function addBusinessDays(dateStr, n) {
  const d = parseDate(dateStr);
  if (!d) return null;
  let added = 0;
  while (added < n) {
    d.setDate(d.getDate() + 1);
    const day = d.getDay();
    if (day !== 0 && day !== 6) added += 1;
  }
  return fmt(d);
}

export function addCalendarDays(dateStr, n) {
  const d = parseDate(dateStr);
  if (!d) return null;
  d.setDate(d.getDate() + n);
  return fmt(d);
}

// app: the temp_applications row's onboarding fields.
// companyState: two-letter state of the agency company (or null).
// today: 'YYYY-MM-DD' (injected for testability).
export function onboardingClocks(app, companyState, today) {
  const clocks = [];
  if (!app?.hire_date) {
    return {
      clocks,
      note: "Set the hire date to start the paperwork clocks.",
    };
  }
  const t = parseDate(today);
  function status(due, doneDate) {
    if (doneDate) return "done";
    if (!due) return "pending";
    const dueD = parseDate(due);
    if (dueD < t) return "overdue";
    const ms = dueD - t;
    if (ms <= 2 * 86400000) return "due_soon";
    return "pending";
  }
  const i9Due = addBusinessDays(app.hire_date, 3);
  clocks.push({
    key: "i9_section2",
    label: "I-9 Section 2 (documents examined in person)",
    due: i9Due,
    done_date: app.i9_section2_date || null,
    status: status(i9Due, app.i9_section2_date),
  });
  clocks.push({
    key: "w4_federal",
    label: "Federal W-4 on file",
    due: app.hire_date,
    done_date: app.w4_federal_received_at || null,
    status: status(app.hire_date, app.w4_federal_received_at),
  });
  if (companyState === "MO") {
    const dorDue = addCalendarDays(app.hire_date, 20);
    clocks.push({
      key: "mo_w4_dor",
      label: "MO W-4 copy to Missouri Dept. of Revenue (20 days)",
      due: dorDue,
      done_date: app.mo_w4_sent_to_dor_at || null,
      status: status(dorDue, app.mo_w4_sent_to_dor_at),
    });
    clocks.push({
      key: "mo_new_hire",
      label: "Missouri new-hire report (20 days)",
      due: dorDue,
      done_date: app.new_hire_reported_at || null,
      status: status(dorDue, app.new_hire_reported_at),
    });
    clocks.push({
      key: "w4_mo",
      label: "MO W-4 on file",
      due: app.hire_date,
      done_date: app.w4_mo_received_at || null,
      status: status(app.hire_date, app.w4_mo_received_at),
    });
  }
  return {
    clocks,
    note:
      companyState && companyState !== "MO"
        ? `State filing clocks for ${companyState} are not configured — only Missouri's are built so far. Federal clocks above still apply.`
        : "",
  };
}
