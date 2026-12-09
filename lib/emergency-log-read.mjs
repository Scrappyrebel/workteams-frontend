// Verify the requested prefix of a stable ordered, company-scoped query.
// A truncated response, error or changing count is never a verified log.
export async function readEmergencyLogWindow(query, limit=10000) {
  const rows=[], ids=new Set();
  let total=null, target;
  do {
    const r=await query().range(rows.length,rows.length+Math.min(250,limit-rows.length)-1);
    if(r.error||!Array.isArray(r.data)||!Number.isInteger(r.count)||r.count<0||
        (total!==null&&total!==r.count))throw new Error("Emergency log could not be verified");
    total=r.count;
    target=Math.min(limit,total);
    if(!r.data.length&&rows.length<target)throw new Error("Emergency log is incomplete");
    for(const row of r.data){
      if(!row.id||ids.has(row.id))throw new Error("Emergency log records are inconsistent");
      ids.add(row.id);rows.push(row);
    }
    if(rows.length>target)throw new Error("Emergency log records are inconsistent");
  }while(rows.length<target);
  return {rows,total};
}
export async function readEmergencyLogFull(query) {
  const result=await readEmergencyLogWindow(query);
  if(result.rows.length!==result.total)throw new Error("Related emergency records exceed verification limit");
  return result.rows;
}
export async function readEmergencyEventBatches(sb,companyId,alertIds,eventSelect) {
  const ids=[...new Set(alertIds.filter(Boolean))], events=[];
  for(let i=0;i<ids.length;i+=100){
    const batch=ids.slice(i,i+100);
    const rows=await readEmergencyLogFull(()=>sb.from("emergency_alert_events")
      .select(eventSelect,{count:"exact"}).eq("company_id",companyId).in("alert_id",batch)
      .order("created_at",{ascending:true}).order("id"));
    if(rows.some(row=>!batch.includes(row.alert_id)))throw new Error("Unrelated alert event");
    events.push(...rows);
    if(events.length>10000)throw new Error("Related emergency records exceed verification limit");
  }
  if(new Set(events.map(e=>e.id)).size!==events.length)throw new Error("Duplicate alert event");
  return events.sort((a,b)=>a.created_at.localeCompare(b.created_at)||a.id.localeCompare(b.id));
}
