// The Accounting money endpoint returns integer saved/updated counts and
// a list of skipped source IDs with reasons. Closed periods and other
// refusals are not evidence that a payment is already recorded.
const count = value => Number.isSafeInteger(value) && value >= 0;
export function parseBooksReceipt(payload, rows) {
  const invalid = () => { throw new Error("Accounting did not confirm a complete payment receipt. Check the books before retrying."); };
  if (!payload || payload.error || !count(payload.saved) || payload.updated !== 0 ||
      !Array.isArray(payload.skipped) || !Array.isArray(rows) ||
      payload.saved + payload.skipped.length !== rows.length) return invalid();
  const expected = new Set(rows.map(row => row.source_id));
  if (expected.size !== rows.length || rows.some(row => typeof row.source_id !== "string" || !row.source_id)) return invalid();
  const seen = new Set();
  let alreadyBooked = 0;
  for (const skip of payload.skipped) {
    if (!skip || !expected.has(skip.source_id) || seen.has(skip.source_id) ||
        typeof skip.reason !== "string" || !skip.reason.trim()) return invalid();
    seen.add(skip.source_id);
    // Exact receiver contract: only this disposition confirms the
    // same source payment is already present. All other reasons need
    // review, including invoice-level matching and locked periods.
    if (skip.reason === "Already in the books.") alreadyBooked++;
  }
  return { saved: payload.saved, updated: 0, skipped: seen.size, alreadyBooked, requiresReview: seen.size - alreadyBooked };
}

export function formatBooksSendResult(out, httpOk = true) {
  const generic = "The send could not be confirmed. Check Ridgefront Accounting before trying again.";
  if (!out || !httpOk) return generic;
  const fields = ["saved","updated","skipped","alreadyBooked","requiresReview","paymentsPrepared","paymentsSent","unconfirmed","heldBack"];
  if (!fields.every(key => count(out[key])) || out.updated !== 0 ||
      out.alreadyBooked + out.requiresReview !== out.skipped ||
      out.saved + out.skipped !== out.paymentsSent ||
      out.paymentsSent + out.unconfirmed > out.paymentsPrepared) return generic;
  const summary = `${out.saved} saved, ${out.alreadyBooked} confirmed already in the books, ${out.requiresReview} skipped for other reasons — review in Accounting. ${out.heldBack} excluded at source.`;
  if (out.error || out.unconfirmed || out.paymentsSent !== out.paymentsPrepared)
    return `Send stopped or could not be fully confirmed. Confirmed receipts: ${summary} ${out.unconfirmed} payment(s) unconfirmed; ${out.paymentsPrepared - out.paymentsSent - out.unconfirmed} not sent. Check Accounting before trying again.`;
  return `Accounting receipt: ${summary}`;
}
