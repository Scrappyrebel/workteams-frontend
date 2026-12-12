// Direct confirmed punch submission — the restored pre-offline clocking
// path (owner decision, 2026-12-11: restore the Nov 9, 2026 baseline
// timekeeping, with the Nov 8, 2026 lesson applied).
//
// At the baseline a clock tap was one direct awaited POST — but the
// request had NO timeout, and on Nov 8, 2026 a fire-and-forget clock-out
// POST was lost and a shift ran 56.16 hours with no trace of the tap.
// The offline outbox fixed that by queueing every tap on-device; the
// owner has now directed its removal. This module keeps the guarantee
// that mattered — a tap is never silently lost — WITHOUT a queue:
//
//   1. The POST is bounded (the caller's api() helper aborts at 15 s).
//   2. "Confirmed" means READ-BACK: after the POST, the caller reads the
//      time_entries row back from the server and only a row that is
//      actually there settles the UI as confirmed.
//   3. A timeout or lost response is UNKNOWN, never success and never
//      silent failure: read-back runs once; if it finds the punch's
//      effect, the tap is confirmed from the server's own record; if
//      not, an UnconfirmedPunchError is thrown and the page keeps the
//      tap on screen, visibly failed, with a Retry button. Retrying is
//      safe: the clock-out route is idempotent (an already-closed entry
//      answers with its recorded state) and clock-in answers 409 when
//      the member is already clocked in, which read-back then resolves.
//   4. Nothing is ever written to an on-device queue. A failed tap
//      exists only as the visible on-screen error until the employee
//      retries it or a manager enters the time through the audited
//      manual-entry path.
//
// Framework-free so it is behaviorally testable in node
// (scripts/check-direct-punch.mjs). The time page injects send/confirm.

export class UnconfirmedPunchError extends Error {
  constructor(message, cause) {
    super(message);
    this.name = "UnconfirmedPunchError";
    this.code = "unconfirmed";
    this.cause = cause || null;
  }
}

// send:    async () => entry | null   — one bounded POST; resolves with
//          the server's entry row, throws on HTTP refusal (err.status
//          set) or transport failure (timeout / no connection).
// confirm: async (postedEntry|null) => entry | null — read-back of the
//          server's stored row for this punch.
// Returns the confirmed entry (the read-back row when available).
export async function boundedPunchWait(run, timeoutMs = 15000) {
  let timer;
  try {
    return await Promise.race([run(), new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error("Punch confirmation timed out")), timeoutMs);
    })]);
  } finally { clearTimeout(timer); }
}
export async function submitConfirmedPunch({ send, confirm, timeoutMs = 15000 }) {
  if (typeof send !== "function" || typeof confirm !== "function") {
    throw new Error("submitConfirmedPunch requires send and confirm functions");
  }
  let posted = null;
  let sendError = null;
  try {
    posted = await boundedPunchWait(send, timeoutMs);
  } catch (error) {
    sendError = error;
  }
  if (!sendError && posted) {
    // The POST answered with a row — still verify by read-back, so
    // "confirmed" means the server's stored record, not a response
    // that happened to be in flight.
    const readBack = await boundedPunchWait(() => confirm(posted), timeoutMs).catch(() => null);
    if (readBack) return readBack;
    throw new UnconfirmedPunchError(
      "The server answered but the punch could not be confirmed by reading it back. It may not be saved — check before assuming it went through, then tap Try again.",
      null
    );
  }
  if (!sendError && !posted) {
    sendError = new Error("The server answered without a recorded entry.");
    sendError.code = "no-entry";
  }
  // Unknown outcome (timeout, lost response, dead connection) or a
  // refusal that read-back may still resolve (e.g. clock-in 409 when
  // this tap's own earlier attempt actually landed): ask the server
  // what actually happened before declaring the tap failed.
  const readBack = await boundedPunchWait(() => confirm(posted), timeoutMs).catch(() => null);
  if (readBack) return readBack;
  if (sendError && typeof sendError.status === "number") {
    // A definitive server refusal (validation, schedule, geofence):
    // surface its message verbatim.
    throw sendError;
  }
  throw new UnconfirmedPunchError(
    "This tap could not be confirmed. It is NOT saved yet — it stays on this screen so you can tap Try again when you have signal. If it still fails, text your manager the time and take a timestamped photo of a clock.",
    sendError
  );
}
