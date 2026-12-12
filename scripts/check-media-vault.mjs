// Media vault — LEGACY DRAIN ONLY since the 2026-12-11 pre-offline
// restoration (owner decision). The design pinned here now:
//   * lib/media-vault.mjs is a durable IndexedDB store (one item per
//     entry per kind). It stores Blobs and uploads NOTHING itself.
//     The store is never deleted by the restored code.
//   * EndShiftProof NO LONGER writes new captures to the vault. It
//     still drains items the old app left behind — on mount and on
//     reconnect, restoring the item for its entry and running it
//     through the same verified upload path (B2 primary, TUS
//     fallback, multipart manifest, read-back verification) — and
//     removes an item only after that upload succeeds.
//   * The time page shows a saved-on-this-phone banner with the
//     waiting count, so legacy vaulted proof is never invisible.
import { test } from "node:test";
import assert from "node:assert/strict";
import "fake-indexeddb/auto";
import { readFileSync, existsSync } from "node:fs";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

test("vault lib is a durable blob store that uploads nothing itself", async () => {
  const lib = await import("../lib/media-vault.mjs");
  assert.equal(lib.MEDIA_VAULT_DB_NAME, "workteams-media-vault");
  assert.equal(lib.vaultKey("e1", "video"), "e1:video");
  const src = read("lib/media-vault.mjs");
  assert.ok(src.includes("indexedDB.open"), "IndexedDB-backed");
  assert.ok(!src.includes("fetch("), "the vault never uploads");
  // Real IndexedDB API round-trip in the fake IndexedDB implementation.
  const item = { kind: "photo", companyId: "c1", entryId: "e1", memberId: "m1", blob: { size: 3 }, mime: "image/jpeg", fileName: "b.jpg" };
  assert.equal(await lib.vaultPut(item), true);
  assert.equal(await lib.vaultCountFor({ companyId: "c1", memberId: "m1" }), 1);
  assert.equal((await lib.vaultGet("e1", "photo")).fileName, "b.jpg");
  assert.equal(await lib.vaultCountFor({ companyId: "c1", memberId: "other" }), 0);
  await lib.vaultRemove("e1", "photo");
  assert.equal(await lib.vaultCountFor({ companyId: "c1", memberId: "m1" }), 0);
});

test("EndShiftProof writes NO new captures to the vault but still removes drained items on success", () => {
  const src = read("components/EndShiftProof.js");
  assert.ok(!src.includes("vaultPut"), "new captures are never vaulted after the restoration");
  assert.ok(
    src.includes('import { vaultGet, vaultRemove } from "../lib/media-vault.mjs";'),
    "the drain keeps vaultGet/vaultRemove"
  );
  for (const needle of [
    'void vaultRemove(entryId, "video");',
    'await vaultRemove(entryId, "photo");',
  ]) {
    assert.ok(src.includes(needle), `EndShiftProof keeps: ${needle}`);
  }
});

test("EndShiftProof drains its entry's vault through the same upload path", () => {
  const src = read("components/EndShiftProof.js");
  for (const needle of [
    'await vaultGet(entryId, "video")',
    'await vaultGet(entryId, "photo")',
    "await uploadVideo(item.blob);",
    "await uploadPhoto(file);",
    'window.addEventListener("online", onOnline);',
    "This recording was saved on this phone",
    "This book photo was saved on this phone",
  ]) {
    assert.ok(src.includes(needle), `drain keeps: ${needle}`);
  }
});

test("time page banner makes saved-offline proof unmistakable", () => {
  const page = read("app/app/[companyId]/time/page.js");
  for (const needle of [
    'import { vaultCountFor } from "../../../../lib/media-vault.mjs";',
    "vaultCountFor({ companyId: company.id, memberId: member.id })",
    "proof item{vaultCount === 1 ? \"\" : \"s\"} saved on this phone, waiting to upload.",
  ]) {
    assert.ok(page.includes(needle), `time page keeps: ${needle}`);
  }
});


test("vault never claims durable success when IndexedDB is unavailable",async()=>{
 const original=globalThis.indexedDB;try{globalThis.indexedDB=undefined;const lib=await import("../lib/media-vault.mjs");assert.equal(await lib.vaultPut({entryId:"failed",kind:"video",blob:new Blob(["video"])}),false)}finally{globalThis.indexedDB=original}
});
