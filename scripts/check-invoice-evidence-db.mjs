// Disposable PostgreSQL-in-WASM verification of the unchanged repository
// migration. No production project, account, records, invoice or payment.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { invoiceDetailVerified } from "../lib/invoice-read-evidence.mjs";
import { PGlite } from "@electric-sql/pglite";
const sql=readFileSync("supabase/061_invoicing.sql","utf8");
const CO="10000000-0000-4000-8000-000000000001", U="20000000-0000-4000-8000-000000000001";
async function temporaryDb() {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      create schema auth;
      create table auth.users (id uuid primary key);
      create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('app.uid',true),'')::uuid$$;
      create table public.companies (id uuid primary key);
      create table public.locations (id uuid primary key, company_id uuid references public.companies(id));
      create table public.company_members (company_id uuid, user_id uuid, role text);
      insert into auth.users values ('${U}');
      insert into public.companies values ('${CO}');
      insert into public.company_members values ('${CO}','${U}','owner');
      grant usage on schema public,auth to authenticated;
      grant select on public.company_members to authenticated;
      grant execute on function auth.uid() to authenticated;
    `);
    await db.exec(sql);
    await db.exec(`set role authenticated; set app.uid = '${U}';`);
    return db;
  } catch (e) { await db.close(); throw e; }
}
async function make(db,rate="7.250") {
  let r=await db.query("insert into public.invoices(company_id,client_name,issue_date,tax_rate) values ($1,'SYNTHETIC','2026-12-01',$2) returning id",[CO,rate]);
  return r.rows[0].id;
}
async function get(db,id) {
  const r=await db.query("select to_jsonb(i) as row from public.invoices i where company_id=$1 and id=$2",[CO,id]);
  const l=await db.query("select to_jsonb(i) as row from public.invoice_line_items i where company_id=$1 and invoice_id=$2",[CO,id]);
  const p=await db.query("select to_jsonb(i) as row from public.invoice_payments i where company_id=$1 and invoice_id=$2",[CO,id]);
  return [r.rows[0].row,l.rows.map(x=>x.row),p.rows.map(x=>x.row)];
}
test("exact 061 lifecycle: fraction/tax, partial/full payment, payment void and invoice void all verify",async()=>{
  const db=await temporaryDb();
  try {
    const id=await make(db);
    assert(invoiceDetailVerified(...await get(db,id)));
    await db.query("insert into public.invoice_line_items(company_id,invoice_id,description,quantity,unit_price) values ($1,$2,'synthetic',1.005,1)",[CO,id]);
    let snap=await get(db,id);
    assert.equal(snap[0].subtotal,1.01);
    assert.equal(snap[0].tax_amount,0.07);
    assert.equal(snap[0].total,1.08);
    assert(invoiceDetailVerified(...snap));
    await db.query("update public.invoices set status='issued' where id=$1",[id]);
    assert(invoiceDetailVerified(...await get(db,id)));
    const first=(await db.query("insert into public.invoice_payments(company_id,invoice_id,amount,payment_date) values ($1,$2,0.07,'2026-12-02') returning id",[CO,id])).rows[0].id;
    snap=await get(db,id);assert.equal(snap[0].amount_paid,0.07);assert.equal(snap[0].status,"issued");assert(invoiceDetailVerified(...snap));
    await db.query("insert into public.invoice_payments(company_id,invoice_id,amount,payment_date) values ($1,$2,1.01,'2026-12-03')",[CO,id]);
    snap=await get(db,id);assert.equal(snap[0].status,"paid");assert(invoiceDetailVerified(...snap));
    await db.query("update public.invoice_payments set voided_at=now(),voided_by=auth.uid(),void_reason='Synthetic correction' where id=$1",[first]);
    snap=await get(db,id);assert.equal(snap[0].status,"issued");assert.equal(snap[0].amount_paid,1.01);assert(invoiceDetailVerified(...snap));
    await db.query("update public.invoices set status='void',voided_at=now(),voided_by=auth.uid(),void_reason='Synthetic cancellation' where id=$1",[id]);
    snap=await get(db,id);assert.equal(snap[0].status,"void");assert(invoiceDetailVerified(...snap));
  } finally { await db.close(); }
});
test("malformed numeric and inconsistent void totals cannot become a verified invoice",async()=>{
  const db=await temporaryDb();
  try {
    const bad=await make(db,"0");
    // PostgreSQL numeric admits NaN; exact 061's line-price nonnegative
    // check may not exclude it. This fixture never touches a real invoice.
    let accepted=false;
    try {
      await db.query("insert into public.invoice_line_items(company_id,invoice_id,description,quantity,unit_price) values ($1,$2,'synthetic',1,'NaN'::numeric)",[CO,bad]);
      accepted=true;
    } catch(e) { assert.match(String(e),/constraint|invalid|numeric|amount/i); }
    if(accepted){
      assert(!invoiceDetailVerified(...await get(db,bad)));
      console.log("Evidence: migration 061 accepted an invalid numeric line; the read gate rejected the record.");
    }

    const id=await make(db,"0");
    await db.query("insert into public.invoice_line_items(company_id,invoice_id,description,quantity,unit_price) values ($1,$2,'synthetic',1,10)",[CO,id]);
    await db.query("update public.invoices set status='issued' where id=$1",[id]);
    assert(invoiceDetailVerified(...await get(db,id)));
    let changed=false;
    try {
      await db.query("update public.invoices set status='void',voided_at=now(),voided_by=auth.uid(),void_reason='Synthetic correction',total=999 where id=$1",[id]);
      changed=true;
    } catch(e) { assert.match(String(e),/constraint|void|frozen|total|amount/i); }
    if(changed){
      assert(!invoiceDetailVerified(...await get(db,id)));
      console.log("Evidence: migration 061 accepted an inconsistent total during void; the read gate rejected the record.");
    }
  } finally { await db.close(); }
});
