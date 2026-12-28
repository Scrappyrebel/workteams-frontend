// Read-only bounded report pagination. A short provider page is never a
// complete history unless its exact count has been reached.
export const numericIfPresent=v=>v===null||v===undefined||(typeof v==="number"&&Number.isFinite(v))||(typeof v==="string"&&/^-?(?:\d+(?:\.\d+)?|\.\d+)$/.test(v)&&Number.isFinite(Number(v)));
export async function readProfitabilityRows(makeQuery, accepts, key="id"){
  const rows=[],ids=new Set();let count=null;
  do{
    const r=await makeQuery().range(rows.length,rows.length+199);
    if(r?.error)throw r.error;
    if(!r||!Number.isSafeInteger(r.count)||r.count<0||r.count>10000||
       !Array.isArray(r.data)||(count!==null&&count!==r.count))throw Error("Unverified profitability records");
    count=r.count;
    if(!r.data.length&&rows.length<count)throw Error("Incomplete profitability records");
    for(const row of r.data){
      if(!row||typeof row[key]!=="string"||!row[key]||ids.has(row[key])||!accepts(row))throw Error("Inconsistent profitability records");
      ids.add(row[key]);rows.push(row);
    }
    if(rows.length>count)throw Error("Inconsistent profitability count");
  }while(rows.length<count);
  return rows;
}
export async function readProfitabilityEntries(db,table,companyId,since){
  if(!["revenue_entries","expense_entries"].includes(table))throw Error("Invalid entry type");
  const columns="id, company_id, location_id, amount, description, entry_date, created_at";
  const own=row=>row.company_id===companyId&&row.amount!==null&&row.amount!==undefined&&numericIfPresent(row.amount);
  let calls=0;
  const query=fields=>{calls++;let q=db.from(table).select(fields,{count:"exact"}).eq("company_id",companyId)
    .order("entry_date",{ascending:false}).order("id",{ascending:false});
    if(since)q=q.gte("entry_date",since);
    return q;};
  try{
    const rows=await readProfitabilityRows(()=>query(columns+", voided_at, voided_by, void_reason"),row=>own(row)&&
      (row.voided_at===null||typeof row.voided_at==="string"&&Number.isFinite(Date.parse(row.voided_at)))&&Object.hasOwn(row,"void_reason"));
    return {rows,auditReady:true};
  }catch(e){
    const exact=new RegExp("^column (?:public\\.)?"+table+"\\.voided_at does not exist$","i");
    if(calls!==1||e?.code!=="42703"||!exact.test(String(e.message||"")))throw e;
    const rows=await readProfitabilityRows(()=>query(columns),own);
    return {rows:rows.map(row=>({...row,voided_at:null,void_reason:null})),auditReady:false};
  }
}
