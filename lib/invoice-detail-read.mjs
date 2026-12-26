import {readInspectionRelatedRows as readCompleteRows} from "./inspection-related-read.mjs";

// Read one invoice and every visible related row before the detail can
// offer actions. A failed ledger read is not an empty ledger.
export async function readInvoiceDetail(sb,companyId,invoiceId){
  if(!companyId||!invoiceId)return {status:"failed"};
  try{
    const result=await sb.from("invoices").select("*").eq("id",invoiceId).eq("company_id",companyId).maybeSingle();
    if(result?.error){
      return {status:["42P01","PGRST205"].includes(result.error.code)?"unavailable":"failed"};
    }
    if(!result||result.data===undefined)return {status:"failed"};
    if(result.data===null)return {status:"not_found"};
    const invoice=result.data;
    if(invoice.id!==invoiceId||invoice.company_id!==companyId)return {status:"failed"};
    const own=row=>row.company_id===companyId;
    const child=row=>own(row)&&row.invoice_id===invoiceId;
    const [items,payments,locations]=await Promise.all([
      readCompleteRows(()=>sb.from("invoice_line_items").select("*",{count:"exact"}).eq("company_id",companyId).eq("invoice_id",invoiceId).order("sort_order").order("created_at").order("id"),child),
      readCompleteRows(()=>sb.from("invoice_payments").select("*",{count:"exact"}).eq("company_id",companyId).eq("invoice_id",invoiceId).order("payment_date",{ascending:false}).order("created_at",{ascending:false}).order("id"),child),
      readCompleteRows(()=>sb.from("locations").select("id, name, client_name, client_phone, company_id",{count:"exact"}).eq("company_id",companyId).order("name").order("id"),own),
    ]);
    return {status:"ready",invoice,items,payments,locations};
  }catch{return {status:"failed"}}
}
