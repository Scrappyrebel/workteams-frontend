import { readSupplyRows } from "./supply-register-read.mjs";
import { readInvoiceLocations } from "./invoice-location-read.mjs";
import { invoiceRowVerified, invoiceDetailVerified, unchangedInvoiceHeader } from "./invoice-read-evidence.mjs";

const missing = (error) => Boolean(error && ["42P01", "PGRST205"].includes(error.code) &&
  /\b(invoices|invoice_line_items|invoice_payments)\b/i.test(error.message || ""));

// Read one verified invoice and complete child registers. No mutations,
// subscriptions, provider calls or customer messages. Unknown is not empty.
export async function readInvoiceDetail(sb, companyId, invoiceId) {
  const incomplete = (error) => ({ state: missing(error) ? "unavailable" : "failed" });
  if (!companyId || !invoiceId) return { state: "failed" };
  try {
    const { data, error } = await sb.from("invoices").select("*")
      .eq("id", invoiceId).eq("company_id", companyId).maybeSingle();
    if (error) return incomplete(error);
    if (!data) return { state: "notFound" };
    if (data.id !== invoiceId || data.company_id !== companyId || !invoiceRowVerified(data)) return { state: "failed" };

    const [items, payments, locations] = await Promise.all([
      readSupplyRows(() => sb.from("invoice_line_items").select("*", { count: "exact" })
        .eq("company_id", companyId).eq("invoice_id", invoiceId).order("sort_order").order("created_at").order("id")),
      readSupplyRows(() => sb.from("invoice_payments").select("*", { count: "exact" })
        .eq("company_id", companyId).eq("invoice_id", invoiceId).order("payment_date", { ascending: false })
        .order("created_at", { ascending: false }).order("id")),
      readInvoiceLocations(sb, companyId, data.status === "draft"),
    ]);
    for (const result of [items, payments, locations]) {
      if (result.error || !Array.isArray(result.data)) return incomplete(result.error);
    }
    if (!items.data.every(r => r.company_id === companyId && r.invoice_id === invoiceId) ||
        !payments.data.every(r => r.company_id === companyId && r.invoice_id === invoiceId) ||
        !locations.data.every(r => r.company_id === companyId)) return { state: "failed" };
    if (!invoiceDetailVerified(data, items.data, payments.data)) return { state: "failed" };
    const { data: latest, error: latestError } = await sb.from("invoices").select("*")
      .eq("id", invoiceId).eq("company_id", companyId).maybeSingle();
    if (latestError || !unchangedInvoiceHeader(data, latest)) return { state: "failed" };
    return { state: "ready", invoice: data, items: items.data, payments: payments.data, locations: locations.data };
  } catch {
    return { state: "failed" };
  }
}
