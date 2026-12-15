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
//   1. Each POST is bounded (the caller's api() helper aborts at 15 s).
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
function waitForServerClock(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    const abort = () => { clearTimeout(timer); reject(signal.reason); };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", abort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", abort, { once: true });
  });
}

function aheadOfServerMs(error) {
  const review = error?.timestampReview;
  const ms = review?.clockDifferenceMs;
  return error?.status === 503 && review?.code === "ahead_of_server" &&
    Number.isFinite(ms) && ms > 0 && ms <= 60_000 ? ms : null;
}

export async function submitConfirmedPunch({
  send, confirm, timeoutMs = 15000, onServerTimeWait, signal, wait = waitForServerClock,
}) {
  if (typeof send !== "function" || typeof confirm !== "function") {
    throw new Error("submitConfirmedPunch requires send and confirm functions");
  }
  const check = (posted, options) =>
    boundedPunchWait(() => confirm(posted, options), timeoutMs);

  async function attempt(mayRetry) {
    signal?.throwIfAborted();
    let posted = null;
    let sendError = null;
    try {
      posted = await boundedPunchWait(send, timeoutMs);
    } catch (error) {
      sendError = error;
    }
    // Even an HTTP error or timeout may have a recorded effect. Read back
    // the exact original before saying that it succeeded or sending again.
    const skew = aheadOfServerMs(sendError);
    const readBack = await check(posted, mayRetry && skew !== null ? { detectConflict: true } : undefined)
      .catch((err) => {
        if (err?.code === "punch_conflict") throw err;
        return null;
      });
    signal?.throwIfAborted();
    if (readBack) return readBack;
    if (!sendError && posted) {
      throw new UnconfirmedPunchError(
        "The server answered but the punch could not be confirmed by reading it back. It may not be saved — check before assuming it went through, then tap Try again.",
        null
      );
    }

    if (skew !== null && mayRetry) {
      // Use the service's measured difference, not the phone's wall clock.
      // Slight padding avoids racing the exact millisecond boundary.
      onServerTimeWait?.();
      await wait(skew + 250, signal);
      signal?.throwIfAborted();
      let existing;
      try {
        existing = await check(null, { requireRead: true });
      } catch (err) {
        if (err?.code === "punch_conflict") throw err;
        throw new UnconfirmedPunchError(
          "Could not recheck this punch with the server. No automatic resend was made. Keep this screen open and tap Try again when connected.",
          err
        );
      }
      signal?.throwIfAborted();
      if (existing) return existing;
      // One resend only. The caller's send/confirm closures keep the same
      // original punch object and timestamp for both attempts.
      return attempt(false);
    }
    if (skew !== null) {
      throw new UnconfirmedPunchError(
        "The server still has not confirmed this original tap after one automatic retry. Keep this screen open, then tap Try again or ask management to check the recorded time.",
        sendError
      );
    }
    if (sendError && typeof sendError.status === "number") throw sendError;
    if (!sendError) {
      sendError = new Error("The server answered without a recorded entry.");
      sendError.code = "no-entry";
    }
    throw new UnconfirmedPunchError(
      "This tap is unconfirmed. The server may already have saved it. Keep this screen open and tap Try again when connected so WorkTeams can check the original tap. If it still can’t be confirmed, ask management to verify the recorded time.",
      sendError
    );
  }

  return attempt(true);
}
