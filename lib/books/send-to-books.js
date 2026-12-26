import { createClient } from "@supabase/supabase-js";
import { parseBooksReceipt } from "./books-receipt.mjs";

// Server-only bridge from WorkTeams invoice payments to Ridgefront Accounting.
// The send stays inert unless BOTH server settings are present:
//   RIDGEFRONT_BOOKS_KEY       - the connection key made inside Ridgefront Accounting
//   RIDGEFRONT_BOOKS_COMPANIES - comma-separated company ids allowed to send
// Nothing about a specific company lives in this code; the operator's server
// settings decide which companies send. Records already in the books are
// skipped by the receiving door (same source_id), never doubled.

const DOOR_URL = "https://ridgefront-accounting.pages.dev/api/app-connect";
const SOURCE_APP = "workteams";
const WINDOW_DAYS = 45;
const SEND_CHUNK = 500;
const READ_PAGE = 1000;

export function booksKey() {
  return (process.env.RIDGEFRONT_BOOKS_KEY || "").trim();
}

export function booksCompanies() {
  return (process.env.RIDGEFRONT_BOOKS_COMPANIES || "")
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
}

export function booksConfiguredFor(companyId) {
  return Boolean(booksKey()) && booksCompanies().includes(companyId);
}

const admin = () =>
  createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY
  );

function isoDay(date) {
  return date.toISOString().slice(0, 10);
}

export function booksWindow() {
  const now = new Date();
  return {
    from: isoDay(new Date(now.getTime() - (WINDOW_DAYS - 1) * 86400000)),
    to: isoDay(now),
  };
}

const roundMoney = (value) => Math.round(Number(value) * 100) / 100;

const validId = (value) => typeof value === "string" && value.trim() === value && Boolean(value);
const optionalText = (value) => value === null || typeof value === "string";
const amountHasShape = (value) => (typeof value === "number" || (typeof value === "string" &&
  /^-?\d+(?:\.\d{1,2})?$/.test(value))) && Number.isFinite(Number(value));
const countIsValid = (value) => Number.isSafeInteger(value) && value >= 0;
const incompleteSource = () => new Error("WorkTeams could not verify the complete payment and invoice records. Nothing was sent. Review the source records and try again.");

async function fetchAll(build, companyId, from, to) {
  const rows = [];
  const seen = new Set();
  let total = null;
  let last = null;
  for (let lo = 0; ; lo += READ_PAGE) {
    const { data, error, count } = await build(lo, lo + READ_PAGE - 1);
    if (error) throw incompleteSource();
    if (!countIsValid(count) || (total !== null && count !== total) ||
        !Array.isArray(data)) throw incompleteSource();
    total = count;
    if (data.length !== Math.min(READ_PAGE, total - lo)) throw incompleteSource();
    for (const payment of data) {
      if (!payment || !validId(payment.id) || payment.company_id !== companyId ||
          !validId(payment.invoice_id) || seen.has(payment.id) || payment.voided_at !== null ||
          !amountHasShape(payment.amount) || !optionalText(payment.method) ||
          !optionalText(payment.reference) || !optionalText(payment.note) ||
          typeof payment.payment_date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(payment.payment_date) ||
          payment.payment_date < from || payment.payment_date > to ||
          (last && (payment.payment_date < last.payment_date ||
            (payment.payment_date === last.payment_date && payment.id <= last.id)))) {
        throw incompleteSource();
      }
      seen.add(payment.id);
      last = payment;
      rows.push(payment);
    }
    if (rows.length === total) return rows;
  }
}

function paymentToRow(payment, invoice) {
  const bits = [
    payment.method || null,
    payment.reference ? `Ref ${payment.reference}` : null,
    payment.note || null,
  ].filter(Boolean);
  const head = invoice
    ? `Invoice payment - ${invoice.client_name || "Client"} ${
        invoice.invoice_number || ""
      }`.trim()
    : "Invoice payment";
  const row = {
    date: payment.payment_date,
    type: "income",
    category: "Customer payments",
    description: bits.length ? `${head} - ${bits.join(" / ")}` : head,
    amount: roundMoney(payment.amount),
    source_id: payment.id,
  };
  if (payment.invoice_id) row.invoice_source_id = payment.invoice_id;
  return row;
}

async function postToDoor(companyId, rows) {
  const response = await fetch(DOOR_URL, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-connection-key": booksKey(),
    },
    body: JSON.stringify({
      source_app: SOURCE_APP,
      source_company_id: companyId,
      kind: "money",
      rows,
    }),
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    const detail =
      payload && typeof payload.error === "string"
        ? payload.error
        : `The books door answered ${response.status}.`;
    throw new Error(detail);
  }
  return parseBooksReceipt(payload, rows);
}

export async function sendCompanyToBooks(companyId) {
  const result = {
    companyId,
    paymentsFound: 0,
    paymentsSent: 0,
    paymentsPrepared: 0,
    unconfirmed: 0,
    heldBack: 0,
    saved: 0,
    updated: 0,
    skipped: 0,
    alreadyBooked: 0,
    requiresReview: 0,
  };
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return {
      ...result,
      error: "The server is missing its service key, so records cannot be read.",
    };
  }
  const sb = admin();
  const { from, to } = booksWindow();
  try {
    // Received money in WorkTeams = payments that were never voided (the
    // same rule the invoice page itself uses for its totals).
    const payments = await fetchAll((lo, hi) =>
      sb
        .from("invoice_payments")
        .select(
          "id,company_id,invoice_id,amount,payment_date,method,reference,note,voided_at",
          { count: "exact" }
        )
        .eq("company_id", companyId)
        .is("voided_at", null)
        .gte("payment_date", from)
        .lte("payment_date", to)
        .order("payment_date", { ascending: true })
        .order("id", { ascending: true })
        .range(lo, hi),
      companyId, from, to
    );
    result.paymentsFound = payments.length;

    const invoiceIds = [
      ...new Set(payments.map((p) => p.invoice_id).filter(Boolean)),
    ];
    const invoiceById = new Map();
    for (let at = 0; at < invoiceIds.length; at += 75) {
      const ids = invoiceIds.slice(at, at + 75);
      const expected = new Set(ids);
      const { data, error, count } = await sb
        .from("invoices")
        .select("id,company_id,invoice_number,client_name,status,voided_at", { count: "exact" })
        .eq("company_id", companyId)
        .in("id", ids);
      if (error || count !== expected.size || !Array.isArray(data) ||
          data.length !== expected.size) throw incompleteSource();
      for (const invoice of data) {
        if (!invoice || !expected.has(invoice.id) || invoice.company_id !== companyId ||
            invoiceById.has(invoice.id) || !["draft", "issued", "paid", "void"].includes(invoice.status) ||
            !Number.isSafeInteger(invoice.invoice_number) || invoice.invoice_number < 1 ||
            typeof invoice.client_name !== "string" ||
            !(invoice.voided_at === null || (typeof invoice.voided_at === "string" &&
              Number.isFinite(Date.parse(invoice.voided_at))))) throw incompleteSource();
        invoiceById.set(invoice.id, invoice);
      }
    }

    const rows = [];
    for (const payment of payments) {
      const invoice = invoiceById.get(payment.invoice_id);
      if (!invoice) throw incompleteSource();
      if (invoice.status === "void" || invoice.voided_at) {
        result.heldBack += 1;
        continue;
      }
      if (!(roundMoney(payment.amount) > 0)) {
        result.heldBack += 1;
        continue;
      }
      rows.push(paymentToRow(payment, invoice));
      result.paymentsPrepared += 1;
    }

    for (let at = 0; at < rows.length; at += SEND_CHUNK) {
      const batch = rows.slice(at, at + SEND_CHUNK);
      // A failed/ambiguous receipt may follow an actual remote write.
      // Do not claim success or automatically retry that batch.
      result.unconfirmed = batch.length;
      const part = await postToDoor(companyId, batch);
      result.paymentsSent += batch.length;
      result.saved += part.saved;
      result.updated += part.updated;
      result.skipped += part.skipped;
      result.alreadyBooked += part.alreadyBooked;
      result.requiresReview += part.requiresReview;
      result.unconfirmed = 0;
    }
    return result;
  } catch (cause) {
    return {
      ...result,
      error: cause instanceof Error ? cause.message : "The send did not finish.",
    };
  }
}

export async function sendAllConfiguredToBooks() {
  const { from, to } = booksWindow();
  const companies = booksCompanies();
  const summary = {
    configured: Boolean(booksKey()) && companies.length > 0,
    windowDays: WINDOW_DAYS,
    from,
    to,
    companies: [],
    totals: { paymentsSent: 0, paymentsPrepared: 0, unconfirmed: 0, heldBack: 0, saved: 0, updated: 0, skipped: 0, alreadyBooked: 0, requiresReview: 0 },
  };
  if (!summary.configured) return summary;
  for (const companyId of companies) {
    const result = await sendCompanyToBooks(companyId);
    summary.companies.push(result);
    summary.totals.paymentsSent += result.paymentsSent;
    summary.totals.paymentsPrepared += result.paymentsPrepared;
    summary.totals.unconfirmed += result.unconfirmed;
    summary.totals.alreadyBooked += result.alreadyBooked;
    summary.totals.requiresReview += result.requiresReview;
    summary.totals.heldBack += result.heldBack;
    summary.totals.saved += result.saved;
    summary.totals.updated += result.updated;
    summary.totals.skipped += result.skipped;
  }
  return summary;
}
