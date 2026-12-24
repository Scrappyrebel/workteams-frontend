// Read-side verification against WorkTeams migration 061. No database
// writes, new accounting rules, or inferred amounts. Stored numeric(12,2)
// dollars are carried as integer cents; PostgreSQL rounds positive values
// half up. Missing/malformed evidence never becomes $0.
const MAX_CENTS = 999999999999;
const MAX_PAYMENT_CENTS = 99999999999;
const STATUS = new Set(["draft", "issued", "paid", "void"]);

function scaled(value, scale, max) {
  if (typeof value !== "number" && typeof value !== "string") throw new Error("Unverified invoice number");
  const raw = String(value);
  if (raw.length > 40) throw new Error("Unverified invoice number");
  const match = /^(\d+)(?:\.(\d+))?$/.exec(raw);
  if (!match) throw new Error("Unverified invoice number");
  const frac = match[2] || "";
  if (frac.slice(scale).replace(/0/g, "")) throw new Error("Unverified invoice precision");
  const total = BigInt(match[1]) * (10n ** BigInt(scale)) +
    BigInt(frac.slice(0, scale).padEnd(scale, "0") || "0");
  if (total > BigInt(max)) throw new Error("Unverified invoice amount");
  return Number(total);
}
export function invoiceCents(value) {
  return scaled(value, 2, MAX_CENTS);
}
export function formatInvoiceCents(cents) {
  if (!Number.isSafeInteger(cents) || cents < 0) throw new Error("Unverified invoice total");
  const c = BigInt(cents);
  return `${c / 100n}.${String(c % 100n).padStart(2, "0")}`;
}
export function sumInvoiceCents(rows, selector) {
  let total = 0;
  for (const row of rows) {
    const cents = selector(row);
    if (!Number.isSafeInteger(cents) || cents < 0 || !Number.isSafeInteger(total + cents)) {
      throw new Error("Unverified invoice aggregate");
    }
    total += cents;
  }
  return total;
}
export function invoiceBalanceCents(row) {
  return Math.max(0, invoiceCents(row.total) - invoiceCents(row.amount_paid));
}
export function validInvoiceDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const millis = Date.parse(value + "T12:00:00Z");
  return Number.isFinite(millis) && new Date(millis).toISOString().slice(0, 10) === value;
}
function validTimestamp(value) {
  return typeof value === "string" && value.length > 10 && Number.isFinite(Date.parse(value));
}
export function invoiceRowVerified(row) {
  try {
    if (!row || !STATUS.has(row.status) || !validInvoiceDate(row.issue_date) ||
        !(row.due_date === null || validInvoiceDate(row.due_date))) return false;
    const total = invoiceCents(row.total), paid = invoiceCents(row.amount_paid);
    if (paid > total || (row.status === "draft" && paid !== 0)) return false;
    if (row.status === "paid" && (total === 0 || paid !== total)) return false;
    // 061's derived status treats zero-total invoices as issued, not paid.
    if (row.status === "issued" && total > 0 && paid === total) return false;
    return true;
  } catch { return false; }
}
export function invoiceRegisterVerified(rows) {
  try {
    if (!Array.isArray(rows) || !rows.every(invoiceRowVerified)) return false;
    sumInvoiceCents(rows, r => invoiceCents(r.total));
    sumInvoiceCents(rows, r => invoiceCents(r.amount_paid));
    return true;
  } catch { return false; }
}
const roundRatio = (numerator, denominator) => (numerator + denominator / 2n) / denominator;
export function invoiceDetailVerified(invoice, items, payments) {
  try {
    if (!invoiceRowVerified(invoice) || !Array.isArray(items) || !Array.isArray(payments) ||
        !validTimestamp(invoice.updated_at) || (invoice.status === "draft" && payments.length !== 0)) return false;
    const subtotal = invoiceCents(invoice.subtotal), tax = invoiceCents(invoice.tax_amount);
    const rate = scaled(invoice.tax_rate, 3, 100000);
    const total = invoiceCents(invoice.total), paid = invoiceCents(invoice.amount_paid);
    if (subtotal + tax !== total ||
        roundRatio(BigInt(subtotal) * BigInt(rate), 100000n) !== BigInt(tax)) return false;
    const itemsTotal = sumInvoiceCents(items, item => {
      const quantity = scaled(item.quantity, 3, 999999999999);
      const unit = invoiceCents(item.unit_price), amount = invoiceCents(item.amount);
      if (quantity === 0 || roundRatio(BigInt(quantity) * BigInt(unit), 1000n) !== BigInt(amount)) {
        throw new Error("Unverified line amount");
      }
      return amount;
    });
    const activePaid = sumInvoiceCents(payments, p => {
      const amount = scaled(p.amount, 2, MAX_PAYMENT_CENTS);
      if (!amount || !validInvoiceDate(p.payment_date) ||
          !(p.voided_at === null || validTimestamp(p.voided_at))) throw new Error("Unverified payment");
      return p.voided_at === null ? amount : 0;
    });
    return itemsTotal === subtotal && activePaid === paid;
  } catch { return false; }
}
export function unchangedInvoiceHeader(before, after) {
  // All columns in migration 061's invoice row are scalar. A second scoped
  // read prevents knowingly mixing an old header with newer child records.
  if (!before || !after || !validTimestamp(before.updated_at)) return false;
  const keys = Object.keys(before);
  return keys.length === Object.keys(after).length &&
    keys.every(k => Object.hasOwn(after,k) && before[k] === after[k]);
}
