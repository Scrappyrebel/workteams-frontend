import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read = (p) => readFileSync(p, "utf8");

// Company creation is owner-side only (Wendy's ruling,
// 2026-11-30): subscribers pick from the platforms that exist
// and sign their company up; a new company is created by the
// platform owner only. Two sides, pinned together here:
// * migration 104 — the platform_owners list (no API reads),
//   the is_platform_owner() door, and the companies INSERT
//   policy requiring it;
// * the picker — the create form renders only when the
//   platform-owner check answers yes, and a person with no
//   company yet gets the honest set-up wording instead of a
//   create invitation.

const page = read("app/app/page.js");
const migration = read("supabase/104_platform_owner_company_creation.sql");

test("owner-only creation: the migration gates the companies insert", () => {
  for (const needle of [
    "create table if not exists public.platform_owners",
    "alter table public.platform_owners enable row level security",
    "revoke all on public.platform_owners from anon, authenticated",
    "('lillybsjanitorial@gmail.com')",
    "('wendymiller357@gmail.com')",
    "create or replace function public.is_platform_owner()",
    "security definer",
    "lower(auth.jwt() ->> 'email')",
    "grant execute on function public.is_platform_owner() to authenticated",
    'drop policy if exists "companies insert as creator" on companies;',
    "with check (created_by = auth.uid() and public.is_platform_owner())",
  ]) {
    assert.ok(migration.includes(needle), `migration carries: ${needle}`);
  }
});

test("owner-only creation: the picker shows the form to platform owners only", () => {
  assert.ok(page.includes('sb.rpc("is_platform_owner")'), "picker asks the database who the platform owner is");
  assert.ok(page.includes("{!loadError && platformOwner && ("), "the create form is gated on platformOwner");
  assert.ok(page.includes("When your company is set up for you, it will appear here."), "a subscriber with no company gets the honest set-up wording");
  assert.ok(page.includes("Start a new company"), "the owner's form still exists behind the gate");
});
