// Migration 078 quantities are numeric, not integer. Do not truncate
// fractions or coerce blank/malformed input. Refuse values JS cannot
// represent without changing the recorded decimal.
function decimalString(value) {
  const s=String(value);
  if (!s.includes("e")) return s;
  const [mantissa,exponent]=s.split("e"),[whole,fraction=""]=mantissa.split(".");
  const digits=whole+fraction,position=whole.length+Number(exponent);
  return position<=0?"0."+"0".repeat(-position)+digits:
    position>=digits.length?digits+"0".repeat(position-digits.length):digits.slice(0,position)+"."+digits.slice(position);
}
export function restockQuantity(value) {
  if (typeof value!=="string"&&typeof value!=="number") return null;
  const s=typeof value==="number"&&Number.isFinite(value)&&value>0?decimalString(value):String(value).trim();
  if (!/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(s)) return null;
  const normalized=s.replace(/^0+(?=\d)/,"").replace(/^\./,"0.").replace(/(\.\d*?)0+$/,"$1").replace(/\.$/,"");
  const n=Number(s);
  return Number.isFinite(n)&&n>0&&n<=Number.MAX_SAFE_INTEGER&&decimalString(n)===normalized?n:null;
}
function dateOK(s) {
  return typeof s==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s))&&
    new Date(s).toISOString().slice(0,10)===s;
}
const levels=["low","running_low","urgent"];
export function restockPayload(form,item,companyId,memberId) {
  if (!companyId||!memberId||!item||item.company_id!==companyId||typeof item.name!=="string"||!item.name.trim()||
      typeof item.id!=="string"||!item.id||item.id!==form?.supplyId||!levels.includes(form.urgency)||
      typeof form.note!=="string"||!(form.neededBy===""||dateOK(form.neededBy))) return null;
  const quantity=restockQuantity(form.quantity);
  if (quantity===null) return null;
  return {company_id:companyId,supply_id:item.id,supply_name:item.name,
    requested_by_member_id:memberId,quantity,needed_by:form.neededBy||null,note:form.note.trim()||null,urgency:form.urgency};
}
function missingUrgency(error) {
  if (!error) return false;
  const m=String(error.message||"");
  return error.code==="42703"&&/^column (?:public\.)?supply_restock_requests\.urgency does not exist$/i.test(m)||
    error.code==="PGRST204"&&/^Could not find the 'urgency' column of 'supply_restock_requests' in the schema cache$/i.test(m);
}
const fields="id, company_id, supply_id, requested_by_member_id, quantity, needed_by, status";
const uncertain=()=>({ok:false,message:"The request could not be confirmed. Your entries are kept. Refresh inventory and check the request list before trying again."});
function matches(r,p,legacy) {
  return r&&typeof r.id==="string"&&!!r.id&&r.company_id===p.company_id&&r.supply_id===p.supply_id&&
    r.requested_by_member_id===p.requested_by_member_id&&restockQuantity(r.quantity)===p.quantity&&
    r.needed_by===p.needed_by&&r.status==="open"&&(legacy||r.urgency===p.urgency);
}
export async function sendRestockRequest(db,payload) {
  try {
    const write=(body,legacy)=>db.from("supply_restock_requests").insert(body).select(fields+(legacy?"":", urgency")).single();
    let res=await write(payload,false),legacy=false;
    if (missingUrgency(res?.error)) {
      // Only a confirmed missing schema column may allow the historical
      // low-priority request. Never silently discard a selected urgency.
      if (payload.urgency!=="low") return {ok:false,message:"This database does not support urgency yet. Your request has not been submitted; ask a manager to update WorkTeams."};
      const {urgency,...body}=payload;
      res=await write(body,true);legacy=true;
    }
    return !res||res.error||!matches(res.data,payload,legacy)?uncertain():{ok:true,legacy};
  } catch { return uncertain(); }
}
