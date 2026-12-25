import {readInspectionRelatedRows as readCompleteRows} from "./inspection-related-read.mjs";

// Customer copies may not render or send a partial payment ledger.
export async function readInvoiceCustomerLedger(db,invoice){
  if(!invoice?.id||!invoice?.company_id)throw Error("Missing invoice scope");
  const own=row=>row.company_id===invoice.company_id&&row.invoice_id===invoice.id;
  const [lineItems,payRows]=await Promise.all([
    readCompleteRows(()=>db.from("invoice_line_items")
      .select("id, company_id, invoice_id, description, quantity, unit_price, amount",{count:"exact"})
      .eq("company_id",invoice.company_id).eq("invoice_id",invoice.id)
      .order("sort_order").order("created_at").order("id"),own),
    readCompleteRows(()=>db.from("invoice_payments")
      .select("id, company_id, invoice_id, amount, payment_date, method, reference, voided_at",{count:"exact"})
      .eq("company_id",invoice.company_id).eq("invoice_id",invoice.id)
      .order("payment_date",{ascending:true}).order("created_at",{ascending:true}).order("id"),own),
  ]);
  return {lineItems,payments:payRows.filter(p=>!p.voided_at)};
}

export async function readPrintableInvoice(db,invoiceId){
  if(!invoiceId)return {status:"failed"};
  try{
    const auth=await db.auth.getUser();
    if(!auth?.data?.user)return {status:"signin"};
    const result=await db.from("invoices").select("*, locations(name, address)").eq("id",invoiceId).maybeSingle();
    if(result?.error)return {status:["42P01","PGRST205"].includes(result.error.code)?"unavailable":"failed"};
    if(!result||result.data===undefined)return {status:"failed"};
    if(result.data===null)return {status:"missing"};
    const invoice=result.data;
    if(invoice.id!==invoiceId||!invoice.company_id)return {status:"failed"};
    const [ledger,company]=await Promise.all([
      readInvoiceCustomerLedger(db,invoice),
      db.from("companies").select("id, name").eq("id",invoice.company_id).maybeSingle(),
    ]);
    if(!company||company.error||company.data?.id!==invoice.company_id||
       typeof company.data?.name!=="string"||!company.data.name.trim())return {status:"failed"};
    return {status:"ready",invoice,items:ledger.lineItems,payments:ledger.payments,companyName:company.data.name};
  }catch{return {status:"failed"}}
}
