import {readSupplyRows} from "./supply-register-read.mjs";
import {invoiceDetailVerified,invoiceBalanceCents,invoiceCents,formatInvoiceCents,unchangedInvoiceHeader} from "./invoice-read-evidence.mjs";

// Read only the invoice's own records after the calling surface has
// performed its existing authorization. Never convert an unknown ledger
// into an empty one or invent a seller/address. The header is re-read
// after the child registers have been completed and reconciled.
export async function readInvoiceCustomerCopy(sb, invoice, {includeAddress=false}={}) {
  const fail={state:"unverified"};
  if (!invoice?.id || !invoice.company_id) return fail;
  try {
    const companyId=invoice.company_id, invoiceId=invoice.id;
    const [items,payments,company,location] = await Promise.all([
      readSupplyRows(()=>sb.from("invoice_line_items").select("*",{count:"exact"})
        .eq("company_id",companyId).eq("invoice_id",invoiceId).order("sort_order").order("created_at").order("id")),
      readSupplyRows(()=>sb.from("invoice_payments").select("*",{count:"exact"})
        .eq("company_id",companyId).eq("invoice_id",invoiceId).order("payment_date").order("created_at").order("id")),
      sb.from("companies").select("id,name").eq("id",companyId).maybeSingle(),
      invoice.location_id===null
        ? Promise.resolve({data:null,error:null})
        : sb.from("locations").select(includeAddress ? "id,company_id,name,address" : "id,company_id,name").eq("company_id",companyId).eq("id",invoice.location_id).maybeSingle(),
    ]);
    if ([items,payments,company,location].some(r=>r.error) ||
        !Array.isArray(items.data)||!Array.isArray(payments.data)||
        company.data?.id!==companyId||typeof company.data.name!=="string"||!company.data.name.trim()||
        (invoice.location_id!==null && (location.data?.id!==invoice.location_id || location.data.company_id!==companyId))||
        !items.data.every(r=>r.company_id===companyId && r.invoice_id===invoiceId)||
        !payments.data.every(r=>r.company_id===companyId && r.invoice_id===invoiceId)||
        !invoiceDetailVerified(invoice,items.data,payments.data)) return fail;
    const latest=await sb.from("invoices").select("*").eq("company_id",companyId).eq("id",invoiceId).maybeSingle();
    if (latest.error || !unchangedInvoiceHeader(invoice,latest.data)) return fail;
    return {state:"ready",invoice,items:items.data,payments:payments.data.filter(p=>p.voided_at===null),
      companyName:company.data.name,location:location.data};
  } catch {return fail;}
}

export const copyMoney=value=>"$"+formatInvoiceCents(invoiceCents(value));

export function customerCopyStatus(invoice) {
  const balance=invoiceBalanceCents(invoice);
  switch(invoice.status) {
    case "draft": return {label:"Draft — not payable",balance:null,subject:"draft"};
    case "void": return {label:"Void — not payable",balance:null,subject:"void"};
    case "paid": return {label:"Paid in full",balance:0,subject:"paid in full"};
    case "issued": return {label:"Issued",balance,subject:balance>0
      ? "balance due $"+formatInvoiceCents(balance)
      : "no balance due"};
    default: throw new Error("Unverified invoice status");
  }
}
