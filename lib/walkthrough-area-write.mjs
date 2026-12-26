// A walkthrough area is ordinary job-planning data. Confirm the exact
// existing scoped write before reporting a save; never retry automatically.
function equalValue(actual, expected) {
  if (typeof expected === "number") return actual !== null && actual !== undefined && actual !== "" && Number(actual) === expected;
  if (expected === null || typeof expected !== "object") return actual === expected;
  if (Array.isArray(expected)) return Array.isArray(actual) && actual.length === expected.length && expected.every((v,i)=>equalValue(actual[i],v));
  return !!actual && typeof actual === "object" && !Array.isArray(actual) &&
    Object.keys(actual).length === Object.keys(expected).length &&
    Object.keys(expected).every(k=>Object.prototype.hasOwnProperty.call(actual,k)&&equalValue(actual[k],expected[k]));
}
export async function saveWalkthroughArea(sb,{walkthroughId,editing,areas,payload}) {
  if (!walkthroughId || !Array.isArray(areas) || (editing && !areas.some(a=>a.id===editing && a.walkthrough_id===walkthroughId))) {
    throw Error("The current area could not be verified. Reload before saving.");
  }
  const values=editing ? payload : {...payload,walkthrough_id:walkthroughId,sort_order:areas.length};
  const query=editing ? sb.from("walkthrough_areas").update(values).eq("id",editing).eq("walkthrough_id",walkthroughId) :
    sb.from("walkthrough_areas").insert(values);
  const {data,error}=await query.select("*").single();
  if (error || !data || !data.id || (editing && data.id!==editing) || data.walkthrough_id!==walkthroughId ||
      Object.entries(values).some(([key,val])=>!equalValue(data[key],val))) {
    throw Error("The area save could not be confirmed. Check the saved area list before trying again.");
  }
  return data;
}
