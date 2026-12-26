// Ordinary walkthrough notes and prospect appointment metadata, not shifts.
export function appointmentIso(value) {
  if (!value) return null;
  if (typeof value!=="string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) throw Error("Enter a valid walkthrough date and time.");
  const d=new Date(value);
  if (!Number.isFinite(d.getTime())) throw Error("Enter a valid walkthrough date and time.");
  const pad=n=>String(n).padStart(2,"0");
  const local=`${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  if (local!==value) throw Error("Enter a valid walkthrough date and time.");
  return d.toISOString();
}
function equalJson(a,b) {
  if (b===null || typeof b!=="object") return a===b;
  if (Array.isArray(b)) return Array.isArray(a)&&a.length===b.length&&b.every((v,i)=>equalJson(a[i],v));
  return !!a&&typeof a==="object"&&!Array.isArray(a)&&Object.keys(a).length===Object.keys(b).length&&Object.keys(b).every(k=>Object.hasOwn(a,k)&&equalJson(a[k],b[k]));
}
function matches(key,actual,expected) {
  if (key==="scheduled_at" && expected!==null) return typeof actual==="string" && Number.isFinite(Date.parse(actual)) && Date.parse(actual)===Date.parse(expected);
  return equalJson(actual,expected);
}
export async function confirmWalkthroughDetails(sb,{companyId,walkthroughId,patch}) {
  if (!companyId || !walkthroughId || !patch || !Object.keys(patch).length) throw Error("Walkthrough identity unavailable.");
  const result=await sb.from("walkthroughs").update(patch).eq("id",walkthroughId).eq("company_id",companyId).select(["id","company_id",...Object.keys(patch)].join(",")).single();
  if(result.error) throw result.error;
  const data=result.data;
  if (!data || data.id!==walkthroughId || data.company_id!==companyId || Object.entries(patch).some(([key,val])=>!matches(key,data[key],val))) {
    throw Error("Walkthrough save could not be confirmed. Refresh the saved record before retrying.");
  }
  return Object.fromEntries(Object.keys(patch).map(k=>[k,data[k]]));
}
