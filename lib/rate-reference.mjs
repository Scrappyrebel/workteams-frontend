// Validate ordinary customer-facing rate references, never invent a rate.
export function rateLookupInput(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const {companyId,area,frequency="",jobType="commercial"}=body;
  if (typeof companyId!=="string" || typeof area!=="string" ||
      typeof frequency!=="string" || typeof jobType!=="string") return null;
  const value={companyId:companyId.trim(),area:area.trim(),frequency:frequency.trim(),jobType:jobType.trim()||"commercial"};
  return value;
}
function publicUrl(value) {
  if (typeof value!=="string" || !value.trim()) return false;
  try { const u=new URL(value); return u.protocol==="https:" || u.protocol==="http:"; } catch {return false;}
}
export function isRateReference(row) {
  return !!row && typeof row.title==="string" && publicUrl(row.url) &&
    typeof row.snippet==="string" && typeof row.query==="string";
}
export function providerReferences(json,provider,query) {
  const rows=provider==="you" ? json?.results?.web : json?.web?.results;
  if (!Array.isArray(rows)) throw Error("Rate search response unavailable");
  return rows.map(row=>{
    if (!row || typeof row!=="object") throw Error("Rate reference unavailable");
    const result={title:row.title??"",url:row.url,snippet:row.description||row.snippet||"",query};
    if (!isRateReference(result)) throw Error("Rate reference unavailable");
    return result;
  });
}
export function checkedRateResponse(response,json) {
  if (!response?.ok || json?.ok!==true || !Array.isArray(json.results) ||
      !json.results.every(isRateReference)) return null;
  return json.results;
}
