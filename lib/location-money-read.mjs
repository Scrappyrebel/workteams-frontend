// Select the report scope only after a successful, readable response.
// No writes or provider setup operations are involved.
export function missingMoneyRpc(error) {
  return error?.code === "PGRST202";
}
const finite = value => (typeof value === "number" || (typeof value === "string" && value.trim() !== "")) && Number.isFinite(Number(value));
const count = v => finite(v) && Number.isSafeInteger(Number(v)) && Number(v) >= 0;
function validRollup(rows) {
  const ids = new Set();
  return rows.every(r => {
    if (!r || !(r.location_id === null || (typeof r.location_id === "string" && r.location_id)) ||
        !count(r.accepted_bids) || !count(r.issued_invoices) ||
        !["estimated","invoiced","paid","balance_due"].every(k=>finite(r[k])) ||
        ids.has(r.location_id)) return false;
    ids.add(r.location_id);
    return true;
  });
}
function validDetail(rows, expected) {
  const ids = new Set();
  let bids = 0, invoices = 0;
  for (const r of rows) {
    if (!r || !["bid","invoice"].includes(r.kind) || typeof r.record_id !== "string" ||
        !r.record_id || !finite(r.total) || ids.has(r.kind+":"+r.record_id)) return false;
    ids.add(r.kind+":"+r.record_id);
    if (r.kind === "invoice") {
      if (!finite(r.paid) || !finite(r.balance_due)) return false;
      invoices++;
    } else { bids++; }
  }
  return bids === expected.acceptedBids && invoices === expected.issuedInvoices;
}
async function read(fn, validate) {
  try {
    const r = await fn();
    if (r?.error) return {status: missingMoneyRpc(r.error) ? "missing" : "failed"};
    if (!Array.isArray(r?.data) || !validate(r.data)) return {status:"failed"};
    return {status:"ready",rows:r.data};
  } catch { return {status:"failed"}; }
}
export async function resolveMoneyView(readAll, readPeriod) {
  if (!readPeriod) return {...await read(readAll,validRollup), fallback:false};
  const period = await read(readPeriod,validRollup);
  if (period.status !== "missing") return {...period,fallback:false};
  const all = await read(readAll,validRollup);
  return {...all,fallback:all.status === "ready"};
}
export async function resolveMoneyDetail(readDetail, expected) {
  return await read(readDetail, rows=>validDetail(rows,expected));
}
