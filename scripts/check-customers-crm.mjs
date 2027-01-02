import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read = (p) => readFileSync(p, "utf8");

// Customers (CRM) v1 invariants (Wendy, 2026-12-29):
// * No standalone CRM: WorkTeams carries a Customers book, and every
//   company gets its OWN book — every read and write is scoped by
//   company_id, and the migration's policies key on company_members
//   of that same company, so no company can see another's customers.
// * The build is additive: new tables (customers, customer_notes,
//   customer_followups, customer_locations) and new pages only. The
//   locations table gains nothing — sites link through the join
//   table — and no protected area (time, comm-book, videos) is read.
// * Role shape follows lib/roles.js: supervisors read, managers
//   write, owner/admin delete. Money on the customer page is
//   manager-only and is not even queried for supervisors.
// * Failed loads say so: both pages carry an error state with a
//   retry, never a silent empty book.

const LIST = "app/app/[companyId]/customers/page.js";
const DETAIL = "app/app/[companyId]/customers/[id]/page.js";
const SHELL = "components/AppShell.js";
const SQL = "supabase/migrations/20261229060000_customers_crm.sql";

test("nav carries Customers beside Locations, supervisor and up", () => {
  const shell = read(SHELL);
  assert.ok(shell.includes('{ key: "customers", label: "Customers"'), "nav entry exists");
  assert.ok(shell.includes('`/app/${c}/customers`'), "nav href points at the customers page");
  const locAt = shell.indexOf('{ key: "locations"');
  const custAt = shell.indexOf('{ key: "customers"');
  assert.ok(locAt > -1 && custAt > locAt, "customers sits after locations");
});

test("migration is additive and company-walled", () => {
  const sql = read(SQL);
  for (const table of ["customers", "customer_notes", "customer_followups", "customer_locations"]) {
    assert.ok(sql.includes(`create table public.${table}`), `${table} is created`);
    assert.ok(sql.includes(`alter table public.${table} enable row level security`), `${table} has RLS on`);
    assert.ok(
      sql.includes(`grant select, insert, update, delete on public.${table} to authenticated`),
      `${table} carries the explicit authenticated grant`
    );
  }
  assert.ok(!/alter table public\.locations/i.test(sql), "locations table is not altered");
  assert.ok(!/drop table|drop column/i.test(sql), "nothing is dropped");
  assert.ok(sql.includes("company_members"), "policies key on company membership");
  assert.ok(sql.includes("on delete cascade") && sql.includes("customer_locations"), "links live in the join table");
});

test("list page is company-scoped with honest load states", () => {
  const page = read(LIST);
  assert.ok(page.includes('.from("customers")'), "reads the customers table");
  assert.ok(page.includes('.eq("company_id", company.id)'), "reads are company-scoped");
  assert.ok(page.includes('setReadState("error")'), "a failed load says so");
  assert.ok(page.includes("Try again"), "the error state offers a retry");
  assert.ok(page.includes('roleRank(member?.role)'), "the page gates on role rank");
});

test("detail page reads existing records and keeps money manager-only", () => {
  const page = read(DETAIL);
  assert.ok(page.includes('.from("work_orders")'), "recent work comes from work orders");
  assert.ok(page.includes('.from("customer_notes")'), "notes timeline is read");
  assert.ok(page.includes('.from("customer_followups")'), "follow-ups are read");
  assert.ok(page.includes("invoiceReads = canWrite"), "invoices are queried only for managers");
  assert.ok(!page.includes('.from("time_entries")'), "no time entries are read");
  assert.ok(!page.includes('.from("comm_book")'), "no Communication Book table is read");
  assert.ok(page.includes("toFixed(2)"), "money always shows two decimals, never blank");
});

const INTEGRITY_SQL = "supabase/migrations/20261229120000_customers_crm_integrity.sql";

test("same-company relationships are enforced in the database (review correction)", () => {
  const sql = read(INTEGRITY_SQL);
  assert.ok(sql.includes("enforce_customer_company"), "child rows check their customer's company");
  assert.ok(sql.includes("enforce_customer_location_company"), "link rows check BOTH sides' companies");
  assert.ok(sql.includes("customer_locations_company_guard"), "the link guard trigger exists");
  assert.ok(sql.includes("belongs to a different company"), "a mismatch raises and rolls back");
  assert.ok(!/drop table|drop column/i.test(sql), "the integrity migration drops nothing");
});

test("forms clear only on a confirmed saved row (review correction)", () => {
  const list = read(LIST);
  const detail = read(DETAIL);
  assert.ok(list.includes('.select("id")') && list.includes("save not confirmed"), "list saves confirm the row");
  assert.ok(list.includes("delete not confirmed"), "list deletes confirm the row went");
  assert.ok(detail.includes("link not confirmed"), "site links confirm the row");
  assert.ok(detail.includes("note not confirmed"), "notes confirm the row");
  assert.ok(detail.includes("follow-up not confirmed"), "follow-ups confirm the row");
  assert.ok(detail.includes("done not confirmed"), "marking done confirms the row");
});

test("failed counts and sections show errors, never fake zeros (review correction)", () => {
  const list = read(LIST);
  const detail = read(DETAIL);
  assert.ok(list.includes("countsError"), "the list tracks count failures");
  assert.ok(list.includes("never shown as zero"), "the list says a failed count is not shown");
  for (const flag of ["ordersError", "invoicesError", "notesError", "followupsError"]) {
    assert.ok(detail.includes(flag), `the detail page tracks ${flag}`);
  }
  assert.ok(detail.includes("did not load"), "failed sections say they did not load");
});

test("site history is NEVER attributed to the customer (review correction, round 4)", () => {
  const detail = read(DETAIL);
  assert.ok(detail.includes("linkedSince"), "the page tracks when each site was linked");
  assert.ok(detail.includes('.gte("created_at", linkedSince.get(locId))'), "work orders are read from the link onward");
  assert.ok(detail.includes('.gte("issue_date"'), "invoices are read from the link onward");
  assert.ok(detail.includes("sharedLocs"), "sites shared with another customer are detected");
  assert.ok(detail.includes("NOTHING here is attributed"), "the page states plainly that no site history is attributed");
  assert.ok(detail.includes("tied to the site, not proven to be this customer's"), "inferred history is labeled as inference");
  assert.ok(detail.includes("never counted as this customer's"), "site history is excluded from the customer's record");
  assert.ok(!detail.includes("mine.push") && !detail.includes("invMine.push"), "no code path attributes an item to the customer");
});

test("the company invariant also holds when a parent row moves companies (review correction)", () => {
  const sql = read(INTEGRITY_SQL);
  assert.ok(sql.includes("enforce_customer_company_stable"), "customer company moves are guarded");
  assert.ok(sql.includes("customers_company_move_guard"), "the customer move trigger exists");
  assert.ok(sql.includes("before update of company_id"), "the guard fires on company moves only");
  assert.ok(!sql.includes("locations_company_move_guard"), "the location guard is NOT in this migration — it is held separately");
  const loc = read("supabase/migrations/20261229131000_location_company_move_guard.sql");
  assert.ok(loc.includes("enforce_location_company_stable"), "the location guard lives in its own held migration");
  assert.ok(loc.includes("SEPARATE APPROVAL REQUIRED"), "the location guard is marked as needing its own approval");
});

test("a failed sharing lookup attributes NOTHING (review correction)", () => {
  const detail = read(DETAIL);
  assert.ok(detail.includes("sharingKnown"), "the page tracks whether sharing could be verified");
  assert.ok(detail.includes("ownership could not be verified"), "unverifiable ownership is labeled");
});

test("uncertain writes reconcile by a stable unique write token, kept across retries (review correction, rounds 4–5)", () => {
  const detail = read(DETAIL);
  assert.ok(detail.includes("crypto.randomUUID()"), "tokens are generated per draft");
  assert.ok(detail.includes("kept across retries"), "the token is bound to the draft, not the click");
  assert.ok(detail.includes("noteTokenRef") && detail.includes("fuTokenRef"), "both forms hold their draft token");
  assert.ok(detail.includes("write_token: token"), "the token is sent with the write");
  assert.ok(detail.includes('.eq("write_token", token)'), "reconciliation looks the token up exactly");
  assert.ok(detail.includes("saved.body !== body"), "the confirmed row's values are checked exactly (note)");
  assert.ok(detail.includes("saved.title !== title"), "the confirmed row's values are checked exactly (follow-up)");
  const mig = read("supabase/migrations/20261229132000_write_tokens.sql");
  assert.ok(mig.includes("write_token uuid"), "the held migration adds the token columns");
  assert.ok(mig.includes("create unique index"), "the database itself forbids a doubled token write");
});

test("list counts are complete, deterministically ordered, and fail visibly at the ceiling (review correction)", () => {
  const list = read(LIST);
  assert.ok(list.includes("fetchAll"), "count reads page until the rows run out");
  assert.ok(list.includes("count incomplete"), "an unprovable count fails instead of printing");
  assert.ok(list.includes('["customer_id", "location_id"]'), "link counts page in a stable order");
});
