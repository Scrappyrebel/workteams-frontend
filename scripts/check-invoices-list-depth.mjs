import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { invoiceCents, formatInvoiceCents, sumInvoiceCents, invoiceBalanceCents, validInvoiceDate } from "../lib/invoice-read-evidence.mjs";
const read = (p) => readFileSync(p, "utf8");

// Invoices list depth (D-WT-34) invariants:
// * The list page already loaded every field this build uses
//   (invoice_number, client_name, issue_date, due_date, status, total,
//   amount_paid — migration 061) and already showed an Outstanding
//   total + overdue count. The depth build is expansion-only: search,
//   a status filter, a per-filter summary, AR aging buckets, a
//   days-overdue figure and a CSV export, all derived on the client
//   from those stored fields. The register read now verifies an exact count; existing stored
//   fields, insert semantics and balance calculations are preserved.
// * Money honesty: every figure is a stored amount or the page's own
//   balance derivation (total - amount_paid, floored at 0). Nothing
//   invents a late fee, interest, tax or terms representation.
// * Aging buckets cover issued invoices with a balance only, use the
//   company-timezone today and the stored due_date, and their
//   balances sum to the page's pre-existing Outstanding figure.
// * No reminder or recurring-invoice plumbing is added: those are
//   new sending/scheduling systems (no columns or tables exist in
//   061) and stay decision items. No writes of any kind are added.

const PAGE = "app/app/[companyId]/invoices/page.js";

test("verified load preserves existing stored fields, create form and header figures", () => {
  const page = read(PAGE);
  for (const needle of [
    '.select("id, company_id, invoice_number, location_id, client_name, issue_date, due_date, status, total, amount_paid", { count: "exact" })',
    '.eq("company_id", company.id)',
    '.order("created_at", { ascending: false }).order("id")',
    'readVerifiedRows(() => sb.from("invoices")',
    'readState !== "ready"',
    'if (current !== readVersion.current || activeCompany.current !== requestedCompanyId) return;',
    "Create draft invoice",
    "Outstanding: {moneyCents(outstanding)}",
    "const outstanding = sumInvoiceCents(open, balanceOf);",
    "const overdue = open.filter((i) => balanceOf(i) > 0 && i.due_date && i.due_date < chicagoToday(company?.timezone)).length;",
    "No invoices yet. Create the first draft above.",
    "Invoices are a financial record — owners and managers only.",
  ]) {
    assert.ok(page.includes(needle), `invoices page keeps: ${needle}`);
  }
});

test("search and status filter act on stored fields only, list order untouched", () => {
  const page = read(PAGE);
  for (const needle of [
    "Search invoices",
    'placeholder="Client name or invoice number"',
    "String(inv.invoice_number ?? \"\").includes(q)",
    "(inv.client_name || \"\").toLowerCase().includes(q)",
    '<option value="all">All statuses</option>',
    '<option value="overdue">Overdue</option>',
    '<option value="partial">Partially paid</option>',
    "Showing {visible.length} of {invoices.length} invoices.",
    "No invoices match your search or status.",
    "{visible.map((inv) => {",
  ]) {
    assert.ok(page.includes(needle), `list depth adds: ${needle}`);
  }
  // Overdue / partially-paid are derived views over stored fields,
  // never new statuses written anywhere.
  assert.ok(page.includes('inv.status === "issued" && inv.due_date && inv.due_date < today'), "overdue view derives from stored due_date");
  assert.ok(page.includes('invoiceCents(inv.amount_paid) > 0 && balanceOf(inv) > 0'), "partial view derives from stored amount_paid and balance");
});

test("summary and aging derive from stored amounts on the page's own basis", () => {
  const page = read(PAGE);
  for (const needle of [
    "Invoice summary",
    "Aging of open balances",
    '"Current (not yet due)"',
    '"1–30 days overdue"',
    '"31–60 days overdue"',
    '"61–90 days overdue"',
    '"90+ days overdue"',
    "function daysPastDue(dueDate, today)",
    "daysPastDue(inv.due_date, today)",
    "no due date",
  ]) {
    assert.ok(page.includes(needle), `aging/summary adds: ${needle}`);
  }
  // Aging iterates the same `open` (issued) set as the header figure.
  assert.ok(page.includes("for (const inv of open) {"), "aging iterates the issued set behind Outstanding");
  assert.ok(page.includes("if (bal <= 0) continue;"), "aging counts open balances only");
});

test("CSV export carries stored fields only, with formula-injection-safe cells", () => {
  const page = read(PAGE);
  for (const needle of [
    "Download CSV of the invoices shown",
    '"Invoice number", "Client", "Status", "Issue date", "Due date", "Recorded invoice amount (all statuses)", "Recorded payments (all statuses)", "Outstanding (issued only)"',
    "function csvCell(value)",
    'formatInvoiceCents(inv.status === "issued" ? balanceOf(inv) : 0)',
    "formatInvoiceCents(shownOutstanding)",
    '"workteams-invoices.csv"',
    '"Recorded totals (all shown statuses); outstanding is issued only"',
  ]) {
    assert.ok(page.includes(needle), `csv export adds: ${needle}`);
  }
});

test("no writes, no reminder/recurring plumbing, no protected areas", () => {
  const page = read(PAGE);
  const start = page.indexOf("const today = chicagoToday");
  assert.ok(start > 0, "depth block exists");
  const added = page.slice(start, page.indexOf("  return (\n    <div>", start));
  for (const banned of [".insert(", ".update(", ".delete(", ".upsert(", "fetch("]) {
    assert.ok(!added.includes(banned), `depth block performs no writes or sends (${banned})`);
  }
  for (const banned of ["reminder", "recurring", "late fee", "late_fee", "interest", "time_entries", "shift_videos", "comm_book"]) {
    assert.ok(!page.toLowerCase().includes(banned), `page does not introduce ${banned}`);
  }
});


test("only missing invoice relation is a setup gap; permission and network errors are not", () => {
  const page = read(PAGE);
  const helper = page.match(/function missingInvoiceRegister\(error\) \{[\s\S]+?\n\}/)?.[0];
  assert.ok(helper);
  const isMissing = new Function(helper + "; return missingInvoiceRegister;")();
  assert.equal(isMissing({code:"42P01",message:"relation invoices does not exist"}),true);
  assert.equal(isMissing({code:"PGRST205",message:"Could not find public.invoices"}),true);
  assert.equal(isMissing({code:"42501",message:"permission denied for table invoices"}),false);
  assert.equal(isMissing({code:"42P01",message:"relation locations does not exist"}),false);
  assert.equal(isMissing({message:"network error"}),false);
  assert.equal(isMissing(null),false);
  assert.match(page,/setReadState\(missingInvoiceRegister\(invoiceResult.error\) \? "unavailable" : "failed"\)/);
});

test("CSV outstanding only counts issued balances, never draft or void face amounts", async () => {
  const page=read(PAGE);
  const visible=[
    {invoice_number:1,status:"draft",total:100,amount_paid:0,client_name:"=formula"},
    {invoice_number:2,status:"issued",total:100,amount_paid:30},
    {invoice_number:3,status:"paid",total:100,amount_paid:100},
    {invoice_number:4,status:"void",total:100,amount_paid:10},
    {invoice_number:5,status:"issued",total:0,amount_paid:0},
  ];
  const helpers=page.slice(page.indexOf("function balanceOf"),page.indexOf("// Only an explicit missing invoices relation"));
  const summary=page.slice(page.indexOf("const shownTotal"),page.indexOf("const countByStatus"));
  const exportBody=page.slice(page.indexOf("  function exportCsv()"),page.indexOf("  return (\n    <div>",page.indexOf("  function exportCsv()")));
  let captured;
  const url={createObjectURL(blob){captured=blob;return "fake:csv";},revokeObjectURL(){}};
  const document={createElement(){return {click(){},remove(){}};},body:{appendChild(){}}};
  new Function("visible","STATUS_LABELS","URL","document","Blob","invoiceCents","formatInvoiceCents","sumInvoiceCents","invoiceBalanceCents","validInvoiceDate",helpers+summary+exportBody+"\nexportCsv();")(visible,{draft:"Draft",issued:"Issued",paid:"Paid",void:"Void"},url,document,Blob,invoiceCents,formatInvoiceCents,sumInvoiceCents,invoiceBalanceCents,validInvoiceDate);
  const csv=await captured.text();
  const rows=csv.trim().split("\r\n");
  assert.match(rows[0],/"Outstanding \(issued only\)"$/);
  assert.match(rows[1],/"100.00","0.00","0.00"$/);
  assert.match(rows[1],/"'=formula"/);
  assert.match(rows[2],/"100.00","30.00","70.00"$/);
  assert.match(rows[3],/"100.00","100.00","0.00"$/);
  assert.match(rows[4],/"100.00","10.00","0.00"$/);
  assert.match(rows[5],/"0.00","0.00","0.00"$/);
  assert.match(rows[6],/"400.00","140.00","70.00"$/);
  assert.match(page,/inv.status === "issued" && inv.due_date && inv.due_date < today && balanceOf\(inv\) > 0/);
});

test("company changes cannot render an old invoice register or submit its old form", () => {
 const page=read(PAGE);
 assert.match(page,/if \(verifiedCompanyId && verifiedCompanyId !== company.id\) return/);
 assert.match(page,/current !== readVersion.current \|\| activeCompany.current !== requestedCompanyId/);
 assert.match(page,/if \(readState !== "ready" \|\| verifiedCompanyId !== company.id\) return/);
 assert.match(page,/setForm\(\{ location_id: "", client_name: "", client_contact: ""/);
});
