// Legacy punch drain — deliver-on-upgrade for the removed offline
// outbox (2026-12-11 restoration).
//
// Pins the preservation contract:
//   * punches the old app left in IndexedDB `workteams-punch-outbox`
//     and in the localStorage fallback `workteams-punch-outbox-v1`
//     are delivered through the routes with their ORIGINAL punchId
//     and tappedAt;
//   * a record is removed ONLY after read-back confirmation;
//   * unconfirmed and server-refused records stay in the store;
//   * another member's records are never delivered or removed;
//   * the stores themselves are never deleted.
import "fake-indexeddb/auto";
import assert from "node:assert/strict";
import { createIndexedDbStorage, createLocalStorageAdapter } from "../lib/punch-outbox.mjs";
import { drainLegacyPunches, inspectLegacyPunches, LEGACY_PUNCH_DB_NAME } from "../lib/legacy-punch-drain.mjs";

const COMPANY = "company-a", MEMBER = "member-a", OTHER = "member-b";
const base = {
  companyId: COMPANY, memberId: MEMBER, entryId: null, locationId: "site-a",
  clockInRole: null, punchChannel: "mobile_app", lat: null, lng: null,
  awaitingGps: false, createdSeq: 1, status: "queued", attempts: 0,
  lastError: null, blockedReason: null,
};
const inPunch = { ...base, id: "11111111-1111-4111-8111-111111111111", type: "in",
  tappedAt: "2026-12-10T15:00:00.000Z", tappedAtMs: Date.parse("2026-12-10T15:00:00.000Z"), offlineAtTap: false };
const outPunch = { ...base, id: "22222222-2222-4222-8222-222222222222", type: "out", entryId: inPunch.id,
  tappedAt: "2026-12-10T23:00:00.000Z", tappedAtMs: Date.parse("2026-12-10T23:00:00.000Z"), offlineAtTap: true, createdSeq: 2 };
const otherPunch = { ...inPunch, id: "33333333-3333-4333-8333-333333333333", memberId: OTHER, createdSeq: 3 };

// Seed the real IndexedDB store exactly as the old app left it.
const idb = createIndexedDbStorage();
await idb.put(inPunch);
await idb.put(outPunch);
await idb.put(otherPunch);

// Seed the localStorage fallback store too.
const lsData = new Map();
globalThis.localStorage = {
  getItem: (k) => (lsData.has(k) ? lsData.get(k) : null),
  setItem: (k, v) => lsData.set(k, String(v)),
  removeItem: (k) => lsData.delete(k),
};
const ls = createLocalStorageAdapter(globalThis.localStorage);
const stuckPunch = { ...base, id: "44444444-4444-4444-8444-444444444444", type: "in",
  tappedAt: "2026-12-10T14:00:00.000Z", tappedAtMs: Date.parse("2026-12-10T14:00:00.000Z"), createdSeq: 0 };
await ls.put(stuckPunch);

// Fake server: in/out land in tap order; the stuck punch's POST always
// times out and read-back never finds it.
const landed = new Map();
const sentBodies = [];
const send = async (punch) => {
  sentBodies.push(punch);
  if (punch.id === stuckPunch.id) { const e = new Error("timed out"); e.code = "timeout"; throw e; }
  const row = punch.type === "in"
    ? { id: punch.id, company_id: punch.companyId, member_id: punch.memberId, clock_in: punch.tappedAt, clock_out: null, location_id: punch.locationId, punch_revision: 0 }
    : { id: punch.entryId, company_id: punch.companyId, member_id: punch.memberId, clock_in: inPunch.tappedAt, clock_out: punch.tappedAt, location_id: punch.locationId, punch_revision: 1 };
  landed.set(row.id, row);
  return row;
};
const confirm = async (punch) => {
  const row = landed.get(punch.type === "in" ? punch.id : punch.entryId) || null;
  if (punch.type === "out") return row && row.clock_out ? row : null;
  return row;
};

const before = await inspectLegacyPunches();
assert.equal(before.length, 4, "all four legacy punches are found across both stores");

const { delivered, pending } = await drainLegacyPunches({
  send, confirm,
  canDeliver: (r) => r.companyId === COMPANY && r.memberId === MEMBER,
});
assert.equal(delivered, 2, "the member's in+out punches delivered");
assert.deepEqual(sentBodies.slice(0, 2).map((p) => p.id), [inPunch.id, outPunch.id], "delivered in tap order, own member only");
assert.ok(!sentBodies.some((p) => p.id === otherPunch.id), "another member's punch is never sent under this session");
assert.equal(sentBodies[0].tappedAt, inPunch.tappedAt, "original tap time preserved for the routes");
assert.equal(sentBodies[1].offlineAtTap, true, "the offline original flag rides along for clock-out");

// Stores afterwards: delivered records gone, everything else intact,
// and the databases/keys themselves still exist (never deleted).
const idbLeft = await idb.getAll();
assert.deepEqual(idbLeft.map((r) => r.id), [otherPunch.id], "only the other member's punch remains in IndexedDB");
const lsLeft = await ls.getAll();
assert.deepEqual(lsLeft.map((r) => r.id), [stuckPunch.id], "the unconfirmable punch remains in the localStorage store");
assert.ok(pending.some((r) => r.id === otherPunch.id) && pending.some((r) => r.id === stuckPunch.id),
  "the pending list surfaces what could not be delivered");
const dbNames = await new Promise((resolve, reject) => {
  const req = indexedDB.databases ? indexedDB.databases() : null;
  if (!req) return resolve([LEGACY_PUNCH_DB_NAME]);
  req.then((dbs) => resolve(dbs.map((d) => d.name)), reject);
});
assert.ok(dbNames.includes(LEGACY_PUNCH_DB_NAME), "the legacy database itself was never deleted");
assert.ok(lsData.has("workteams-punch-outbox-v1"), "the localStorage fallback key was never deleted");

// A refused (permanent) punch stays put and visible, not retried away.
await idb.put({ ...inPunch, id: "55555555-5555-4555-8555-555555555555", createdSeq: 9 });
const refused = await drainLegacyPunches({
  send: async () => { const e = new Error("No shift assigned"); e.status = 403; e.permanent = true; throw e; },
  confirm: async () => null,
  canDeliver: (r) => r.companyId === COMPANY && r.memberId === MEMBER,
});
const refusedRow = (await idb.getAll()).find((r) => r.id === "55555555-5555-4555-8555-555555555555");
assert.ok(refusedRow && refusedRow.status === "blocked" && refusedRow.blockedReason === "No shift assigned",
  "a refused legacy punch stays in the store, blocked with the server's reason");
assert.equal(refused.delivered, 0);

// Re-run idempotency (Dec 12, 2026, item 4): a second drain over the
// same stores sends nothing for already-delivered records — the
// receipt discipline drops them at load — and changes nothing else.
{
  let sends = 0;
  const again = await drainLegacyPunches({
    send: async () => { sends += 1; throw new Error("must not be called for delivered records"); },
    confirm: async () => null,
    canDeliver: (r) => r.companyId === COMPANY && r.memberId === MEMBER,
  });
  assert.equal(sends, 0, "a re-run never re-sends a delivered punch");
  assert.equal(again.delivered, 0, "a re-run delivers nothing twice");
  assert.deepEqual((await idb.getAll()).map((r) => r.id), [otherPunch.id, "55555555-5555-4555-8555-555555555555"],
    "the re-run leaves other members' and refused records exactly as they were");
}

// Landed-but-response-lost (Dec 12, 2026, item 4): the punch reached
// the server on an earlier attempt whose reply never came back. The
// retry's send times out again, but the read-back finds the landed
// row, so the record is removed as delivered — the server holds the
// punch exactly once, with its original tap time.
{
  const landedPunch = { ...base, id: "66666666-6666-4666-8666-666666666666", type: "in",
    tappedAt: "2026-12-10T13:00:00.000Z", tappedAtMs: Date.parse("2026-12-10T13:00:00.000Z"), createdSeq: 10 };
  await idb.put(landedPunch);
  const landedRow = { id: landedPunch.id, company_id: COMPANY, member_id: MEMBER, clock_in: landedPunch.tappedAt, clock_out: null, location_id: "site-a", punch_revision: 0 };
  let sendCalls = 0;
  const res = await drainLegacyPunches({
    send: async () => { sendCalls += 1; const e = new Error("timed out"); e.code = "timeout"; throw e; },
    confirm: async (punch) => (punch.id === landedPunch.id ? landedRow : null),
    canDeliver: (r) => r.companyId === COMPANY && r.memberId === MEMBER,
  });
  assert.equal(sendCalls, 1, "one bounded retry attempt is made");
  assert.equal(res.delivered, 1, "the read-back confirmation settles the landed punch as delivered");
  assert.ok(!(await idb.getAll()).some((r) => r.id === landedPunch.id), "the confirmed record is removed — and only then");
}

console.log("ok - legacy punches deliver in order with original times, are removed only after read-back confirmation, and the stores are never deleted");
console.log("\nLegacy drain drill passed.");
