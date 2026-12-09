// Durable online clock-out intent.
//
// An online employee may finish a shift while required proof is still uploading.
// This records the original finishing attempt locally without closing the server
// entry or bypassing the online proof gate. The same punch ID and tap time are
// reused after proof is verified, so a later retry cannot replace the time or
// create a second punch.

export const CLOCK_OUT_INTENT_PREFIX = "workteams-clockout-intent-v1:";

function intentKey(companyId, memberId, entryId) {
  return CLOCK_OUT_INTENT_PREFIX + [companyId, memberId, entryId].map(String).join(":");
}

function valid(value) {
  return value && typeof value === "object" &&
    typeof value.companyId === "string" &&
    typeof value.memberId === "string" &&
    typeof value.entryId === "string" &&
    typeof value.punchId === "string" &&
    Number.isFinite(Number(value.tappedAtMs)) &&
    typeof value.tappedAt === "string";
}

export function createClockOutIntent({ companyId, memberId, entryId, punchId, tappedAtMs }) {
  const ms = Number(tappedAtMs);
  if (!companyId || !memberId || !entryId || !punchId || !Number.isFinite(ms)) {
    throw new Error("A complete clock-out intent is required.");
  }
  return {
    version: 1,
    companyId,
    memberId,
    entryId,
    punchId,
    tappedAtMs: ms,
    tappedAt: new Date(ms).toISOString(),
    createdAt: new Date().toISOString(),
  };
}

export function readClockOutIntent(storage, companyId, memberId, entryId) {
  if (!storage || !companyId || !memberId || !entryId) return null;
  try {
    const raw = storage.getItem(intentKey(companyId, memberId, entryId));
    if (!raw) return null;
    const intent = JSON.parse(raw);
    return valid(intent) && intent.version === 1 ? intent : null;
  } catch {
    return null;
  }
}

export function saveClockOutIntent(storage, intent) {
  if (!storage || !valid(intent) || intent.version !== 1) {
    throw new Error("Clock-out intent could not be validated.");
  }
  storage.setItem(intentKey(intent.companyId, intent.memberId, intent.entryId), JSON.stringify(intent));
  return intent;
}

export function clearClockOutIntent(storage, companyId, memberId, entryId) {
  if (!storage || !companyId || !memberId || !entryId) return;
  try { storage.removeItem(intentKey(companyId, memberId, entryId)); } catch {}
}
