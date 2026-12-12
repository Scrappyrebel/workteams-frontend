// Direct confirmed submission — the restored tap path (2026-12-11).
//
// Pins the guarantee that replaced the offline outbox for NEW taps:
//   * one direct POST, settled ONLY by read-back confirmation;
//   * a timeout / lost response is UNKNOWN: read-back decides — found
//     means confirmed from the server's own record, not found means an
//     UnconfirmedPunchError (the page keeps the tap on screen with a
//     Try again button; nothing is queued anywhere);
//   * a definitive server refusal (HTTP status) surfaces verbatim;
//   * the time page's tap path contains no outbox, no enqueue, no
//     local projection, and its api() helper is timeout-bounded.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { submitConfirmedPunch, UnconfirmedPunchError } from "../lib/direct-punch.mjs";

const entry = { id: "entry-1", clock_in: "2026-12-11T15:00:00.000Z", clock_out: "2026-12-11T23:00:00.000Z" };

// 1. POST answers and read-back confirms: the READ-BACK row settles it.
{
  const readBackRow = { ...entry, punch_revision: 3 };
  const got = await submitConfirmedPunch({
    send: async () => entry,
    confirm: async (posted) => { assert.equal(posted, entry); return readBackRow; },
  });
  assert.equal(got, readBackRow, "the read-back row is what the UI settles on");
  console.log("ok - confirmed only by read-back, not by the POST response");
}

// 2. POST times out (the Nov 8 trap) but the punch actually landed:
//    read-back finds it and the tap is confirmed — exactly once.
{
  const timeout = new Error("The connection timed out."); timeout.code = "timeout";
  const got = await submitConfirmedPunch({
    send: async () => { throw timeout; },
    confirm: async () => entry,
  });
  assert.equal(got, entry);
  console.log("ok - timed-out tap that landed is confirmed by read-back");
}

// 3. POST times out and read-back finds NOTHING: unconfirmed error,
//    never a silent success and never a queued retry.
{
  const timeout = new Error("The connection timed out."); timeout.code = "timeout";
  await assert.rejects(
    () => submitConfirmedPunch({ send: async () => { throw timeout; }, confirm: async () => null }),
    (e) => e instanceof UnconfirmedPunchError && e.code === "unconfirmed" && e.cause === timeout
  );
  console.log("ok - unconfirmed tap fails visibly as UnconfirmedPunchError (page keeps it on screen)");
}

// 4. POST answers 200-shaped but read-back cannot verify: NOT settled.
{
  await assert.rejects(
    () => submitConfirmedPunch({ send: async () => entry, confirm: async () => null }),
    (e) => e instanceof UnconfirmedPunchError
  );
  console.log("ok - an unverifiable POST answer never settles the UI");
}

// 5. Definitive server refusal surfaces verbatim (schedule/geofence),
//    after one read-back attempt that finds nothing.
{
  const refusal = new Error("You must be at Site A to clock in (450m away, limit 100m).");
  refusal.status = 403;
  await assert.rejects(
    () => submitConfirmedPunch({ send: async () => { throw refusal; }, confirm: async () => null }),
    (e) => e === refusal
  );
  console.log("ok - server refusals surface with their own message");
}

// 6. A 409 clock-in whose own attempt actually landed resolves by
//    read-back instead of erroring.
{
  const conflict = new Error("You are already clocked in."); conflict.status = 409;
  const got = await submitConfirmedPunch({
    send: async () => { throw conflict; },
    confirm: async () => entry,
  });
  assert.equal(got, entry);
  console.log("ok - read-back resolves a 409 when the tap itself landed");
}

// 7. Page wiring: no queue anywhere in the tap path.
{
  const page = readFileSync(new URL("../app/app/[companyId]/time/page.js", import.meta.url), "utf8");
  assert.ok(page.includes('from "../../../../lib/direct-punch.mjs"'), "page uses the direct-punch helper");
  assert.ok(!page.includes(".enqueue("), "no tap is ever enqueued");
  assert.ok(!page.includes("punch-outbox"), "page does not import the outbox");
  assert.ok(!page.includes("localShift("), "no local projection overlays the server's open entry");
  assert.ok(!page.includes("offline-context"), "page has no offline snapshot dependence");
  const apiStart = page.indexOf("async function api(path, body)");
  const apiSrc = page.slice(apiStart, page.indexOf("\n  }", apiStart));
  assert.ok(apiSrc.includes("AbortController") && apiSrc.includes("15000"), "api() is bounded by a 15s timeout");
  const clockInSrc = page.slice(page.indexOf("async function clockIn("), page.indexOf("async function clockOut("));
  assert.ok(clockInSrc.includes("id: tap.id, tappedAt: tap.at"), "new clock-in preserves original tap and stable id");
  const clockOutSrc = page.slice(page.indexOf("async function clockOut("), page.indexOf("async function retryFailedTap"));
  assert.ok(clockOutSrc.includes("id: tap.id, tappedAt: tap.at"), "new clock-out preserves original tap and stable id");
  assert.ok(page.includes("setFailedTap"), "failed taps are preserved on screen");
  assert.ok(page.includes("retryFailedTap"), "the preserved tap has a Try again path");
  console.log("ok - page wiring: direct POSTs, bounded api(), read-back settle, visible retryable failure");
}

console.log("\nDirect-punch drill passed: confirmed means read back; unknown means visible, never silent, never queued.");

await assert.rejects(() => submitConfirmedPunch({send:async()=>entry,confirm:()=>new Promise(()=>{}),timeoutMs:10}), UnconfirmedPunchError);
await assert.rejects(() => submitConfirmedPunch({send:()=>new Promise(()=>{}),confirm:()=>new Promise(()=>{}),timeoutMs:10}), UnconfirmedPunchError);
console.log("ok - stuck send AND read-back cannot strand the punch");

// Exact confirmation regression: an unassociated recent open row is never sufficient.
{
 const page=readFileSync(new URL("../app/app/[companyId]/time/page.js",import.meta.url),"utf8");
 const code=page.slice(page.indexOf("  async function confirmPunchDirect("),page.indexOf("  // ---- Legacy drain"));
 const wrong={id:"wrong",company_id:"c",member_id:"m",location_id:"different-site",clock_in:"2026-12-11T23:12:00Z"};
 const q={select(){return this},eq(k,v){if(wrong[k]!==v)this.no=true;return this},maybeSingle(){return Promise.resolve({data:this.no?null:wrong,error:null})}};
 const confirm=new Function("supabase",code+";return confirmPunchDirect")(()=>({from:()=>q}));
 assert.equal(await confirm({type:"in",id:"original",companyId:"c",memberId:"m",locationId:"site",tappedAt:"2026-12-11T23:12:00Z"},null),null);
}
