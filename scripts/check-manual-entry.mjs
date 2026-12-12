// Audited manual entry — the wholly-missed-shift add path
// (migration 20261211203000_audited_manual_time_entry.sql, NOT APPLIED
// to any real database; exercised here against PGlite only).
//
// Pins, with the real migration SQL:
//   * only a verified company manager (owner/admin/manager) can add;
//   * a reason is required and lands in a PERMANENT audit row;
//   * times are validated: out after in, nothing in the future, no
//     overlap with any existing entry for that employee;
//   * the entry and its audit record are ONE transaction — if the
//     audit insert fails, no entry exists;
//   * the audit table is manager-read only (RLS), like
//     time_punch_reviews;
//   * the route requires explicit timezone offsets, and the time page
//     only shows the form when the audit table answers (migration
//     detection, same pattern as the timestamp review).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";

const route = readFileSync(new URL("../app/api/time/manual-entry/route.js", import.meta.url), "utf8");
assert.ok(route.includes('client.rpc("add_manual_time_entry"'), "route calls the audited RPC");
assert.ok(route.includes("[+-]\\d{2}:\\d{2}"), "route requires explicit timezone offsets");
assert.ok(route.includes("body.reason"), "route requires a reason before the RPC");
const page = readFileSync(new URL("../app/app/[companyId]/time/page.js", import.meta.url), "utf8");
assert.ok(page.includes('from("time_entry_additions")'), "page detects the migration via the audit table");
assert.ok(page.includes("manualEntryReady"), "the form renders only when the migration is present");
assert.ok(page.includes("submitManualEntry"), "page wires the audited manual-entry form");
assert.ok(page.includes('"/api/time/manual-entry"'), "page posts to the manual-entry route");
console.log("ok - route + page wiring: RPC, explicit offsets, reason, migration detection");

const db = new PGlite();
const company = "00000000-0000-4000-8000-000000000001", other = "00000000-0000-4000-8000-000000000002";
const manager = "00000000-0000-4000-8000-000000000003", worker = "00000000-0000-4000-8000-000000000004";
const site = "00000000-0000-4000-8000-000000000006", foreignSite = "00000000-0000-4000-8000-000000000007";
await db.exec(`create role anon;create role authenticated;create schema auth;
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('test.uid',true),'')::uuid$$;
 grant usage on schema auth to authenticated;grant execute on function auth.uid() to authenticated;
 create table companies(id uuid primary key);
 create table company_members(id uuid primary key,company_id uuid,user_id uuid,role text,display_name text);
 create table locations(id uuid primary key,company_id uuid);
 create table time_entries(id uuid primary key default gen_random_uuid(),company_id uuid,member_id uuid,location_id uuid,clock_in timestamptz,clock_out timestamptz,punch_revision integer default 0,upload_pending boolean default false,notes text);
 insert into companies values('${company}'),('${other}');
 insert into company_members values('${manager}','${company}','${manager}','manager','Mary Manager'),('${worker}','${company}','${worker}','cleaner','Wanda Worker');
 insert into locations values('${site}','${company}'),('${foreignSite}','${other}');
 grant select on company_members to authenticated;
`);
await db.exec(readFileSync(new URL("../supabase/migrations/20261211203000_audited_manual_time_entry.sql", import.meta.url), "utf8"));

// FROM-clause call: a single evaluation. (The `(f()).*` target-list
// form used for the idempotent timestamp review would evaluate this
// non-idempotent function once per output column.)
const add = (overrides = {}) => db.query("select * from public.add_manual_time_entry($1,$2,$3,$4,$5,$6)", [
  overrides.company || company, overrides.target || worker, overrides.location ?? site,
  overrides.in || "2026-12-10T15:00:00Z", overrides.out || "2026-12-10T23:00:00Z",
  overrides.reason ?? "No signal at the site; employee texted actual times with a timestamped clock photo",
]);

await db.exec(`set role authenticated;set test.uid='${worker}'`);
await assert.rejects(() => add(), /manager required/, "a non-manager cannot add an entry");
await db.exec(`set test.uid='${manager}'`);
await assert.rejects(() => add({ company: other }), /manager required/, "a manager of another company cannot add");
await assert.rejects(() => add({ reason: "  " }), /reason is required/);
await assert.rejects(() => add({ out: "2026-12-10T14:00:00Z" }), /after clock-in/, "out before in is rejected");
await assert.rejects(() => add({ in: "2999-01-01T00:00:00Z", out: "2999-01-01T01:00:00Z" }), /future/, "future times are rejected");
await assert.rejects(() => add({ location: foreignSite }), /Location is not in this company/);
await assert.rejects(() => add({ target: manager.replace("0003", "9999") }), /not a member/, "a non-member target is rejected");
console.log("ok - manager-only, company-scoped, reason required, time validation enforced");

// Audit failure rolls the entry back: no orphan entry without its record.
await db.exec(`reset role;create function reject_addition() returns trigger language plpgsql as $$begin raise exception 'audit unavailable';end$$;
 create trigger reject_addition before insert on time_entry_additions for each row execute function reject_addition();set role authenticated;`);
await assert.rejects(() => add(), /audit unavailable/);
await db.exec("reset role");
assert.equal((await db.query("select count(*)::int n from time_entries")).rows[0].n, 0, "failed audit write leaves NO entry behind");
await db.exec("drop trigger reject_addition on time_entry_additions;set role authenticated");

// Success: entry + permanent audit row, entry flagged for proof review.
const created = await add();
assert.equal(created.rows.length, 1);
await db.exec("reset role");
const entryRow = (await db.query("select clock_in::text ci, clock_out::text co, upload_pending, notes from time_entries")).rows[0];
assert.match(entryRow.ci, /2026-12-10 15:00:00/);
assert.match(entryRow.co, /2026-12-10 23:00:00/);
assert.equal(entryRow.upload_pending, true, "manual entries stay flagged until proof is reviewed");
assert.match(entryRow.notes, /MANUAL ENTRY by Mary Manager/);
const audit = (await db.query("select actor_member_id::text actor, target_member_id::text target, reason from time_entry_additions")).rows;
assert.equal(audit.length, 1, "exactly one permanent audit record");
assert.equal(audit[0].actor, manager);
assert.equal(audit[0].target, worker);
assert.match(audit[0].reason, /timestamped clock photo/);
console.log("ok - entry and permanent audit record are written together, entry flagged upload_pending");

// Overlap: the same employee cannot get a second entry over these times.
await db.exec("set role authenticated");
await assert.rejects(() => add({ in: "2026-12-10T16:00:00Z", out: "2026-12-10T18:00:00Z" }), /overlap an existing entry/);
// An open entry also blocks an overlapping manual add.
await db.exec(`reset role;insert into time_entries(company_id,member_id,clock_in) values('${company}','${worker}','2026-12-11T15:00:00Z');set role authenticated;`);
await assert.rejects(() => add({ in: "2026-12-11T16:00:00Z", out: "2026-12-11T18:00:00Z" }), /overlap an existing entry/);
console.log("ok - overlapping and open-entry conflicts are rejected");

// Audit privacy: the employee cannot read the additions table; managers can.
await db.exec(`set test.uid='${worker}'`);
assert.equal((await db.query("select * from time_entry_additions")).rows.length, 0, "workers cannot read audit records");
await db.exec(`set test.uid='${manager}'`);
assert.equal((await db.query("select * from time_entry_additions")).rows.length, 1, "managers can read audit records");
await assert.rejects(() => db.exec("update time_entry_additions set reason='tamper'"), /permission denied/, "audit records are not writable through the API roles");
await db.exec("reset role");
await db.close();
console.log("\nManual-entry drill passed: manager-only, validated, atomic entry + permanent audit record.");
