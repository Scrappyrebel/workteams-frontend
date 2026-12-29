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
  assert.ok(page.includes("if (canWrite)"), "invoices are queried only for managers");
  assert.ok(!page.includes('.from("time_entries")'), "no time entries are read");
  assert.ok(!page.includes('.from("comm_book")'), "no Communication Book table is read");
  assert.ok(page.includes("toFixed(2)"), "money always shows two decimals, never blank");
});
