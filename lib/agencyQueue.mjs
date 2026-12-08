export function reviewQueue(company,requests,assignments){
 if(!company)return [];
 return requests.filter(r=>r.company_id===company&&r.id&&!["cancelled","completed"].includes(r.status)).map(r=>{
  const own=assignments.filter(a=>a.job_request_id===r.id&&(!a.company_id||a.company_id===company));
  const confirmed=new Set(own.filter(a=>["accepted","in_progress"].includes(a.status)&&a.member_id).map(a=>a.member_id)).size;
  const needed=Number(r.cleaners_needed);
  const gap=Number.isSafeInteger(needed)&&needed>0?Math.max(needed-confirmed,0):null;
  const issues=[];
  if(!r.job_date)issues.push("Confirm date");
  if(!r.site_address?.trim())issues.push("Confirm location");
  if(!r.on_site_contact_name?.trim()||!r.on_site_contact_phone?.trim())issues.push("Verify site contact");
  if(!r.job_details?.trim())issues.push("Clarify duties and equipment");
  if(!(Number(r.bill_rate_confirmed)>0))issues.push("Review client rate");
  if(gap===null)issues.push("Verify headcount");
  else if(gap)issues.push("Confirm coverage");
  if(gap!==0&&own.some(a=>["no_show","declined"].includes(a.status)))issues.push("Review replacement");
  return {id:r.id,name:r.customer_name||"Unnamed client",date:r.job_date||"",role:r.service_type||"",confirmed,gap,issues};
 }).sort((a,b)=>a.date.localeCompare(b.date));
}
