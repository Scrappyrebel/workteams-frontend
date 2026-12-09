// Read-only verification for the Training Records page. Every row is
// still selected through the existing company/member scope and RLS.
export async function readTrainingRows(query) {
  const rows=[],ids=new Set();
  let total=null;
  do {
    const r=await query().range(rows.length,rows.length+249);
    if(r.error)throw r.error;
    if(!Array.isArray(r.data)||!Number.isInteger(r.count)||r.count<0||r.count>10000||
       (total!==null&&total!==r.count))throw new Error("Training records could not be verified");
    total=r.count;
    if(!r.data.length&&rows.length<total)throw new Error("Training records are incomplete");
    for(const row of r.data){
      if(!row.id||ids.has(row.id))throw new Error("Training records are inconsistent");
      ids.add(row.id);rows.push(row);
    }
    if(rows.length>total)throw new Error("Training records are inconsistent");
  }while(rows.length<total);
  return rows;
}
export function missingTrainingAssignerColumn(error) {
  return Boolean(error&&["42703","PGRST204"].includes(error.code)&&/\bassigned_by_member_id\b/i.test(error.message||""));
}
export async function readTrainingBatches(ids,query) {
  const rows=[],seen=new Set(),unique=[...new Set(ids)];
  for(let i=0;i<unique.length;i+=100){
    const batch=unique.slice(i,i+100);
    const results=await readTrainingRows(()=>query(batch));
    for(const row of results){
      if(!batch.includes(row.enrollment_id)||seen.has(row.id))throw new Error("Unrelated training record");
      seen.add(row.id);rows.push(row);
    }
    if(rows.length>10000)throw new Error("Training records exceed verification limit");
  }
  return rows;
}
export function trainingCsvCell(value) {
  const raw=String(value??"");
  return '"'+(/^\s*[=+@-]/.test(raw)?"'"+raw:raw).replace(/"/g,'""')+'"';
}
