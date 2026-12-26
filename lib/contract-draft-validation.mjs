// Only contract draft input validation. The installed source schema uses an
// integer visits_per_week (026_contracts.sql); never truncate a fractional bid.
function decimal(raw,label,defaultValue=null,money=false) {
  const s=String(raw??"").trim();
  if (!s) return defaultValue;
  const valid=money ? /^(?:\d+(?:\.\d{1,2})?|\.\d{1,2})$/ : /^(?:\d+(?:\.\d+)?|\.\d+)$/;
  const n=Number(s);
  if (!valid.test(s) || !Number.isFinite(n) || n<0 || n>Number.MAX_SAFE_INTEGER/(money?100:1)) throw Error("Enter a valid nonnegative "+label+".");
  return n;
}
function isoDate(raw,label) {
  if (!raw) return null;
  const s=String(raw);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || s.startsWith("0000")) throw Error("Enter a valid "+label+".");
  const d=new Date(s+"T00:00:00Z");
  if (!Number.isFinite(d.getTime()) || d.toISOString().slice(0,10)!==s) throw Error("Enter a valid "+label+".");
  return s;
}
export function validatedContractDraftFields(form) {
  const raw=String(form.visits_per_week??"").trim();
  let visitsPerWeek=null;
  if(raw){
    if(!/^[1-7](?:\.0+)?$/.test(raw)) throw Error("This contract format supports 1–7 whole visits per week only. A biweekly or monthly schedule needs a confirmed contract format; it cannot be rounded.");
    visitsPerWeek=Number(raw);
  }
  const startDate=isoDate(form.start_date,"start date");
  const endDate=isoDate(form.end_date,"end date");
  if(startDate&&endDate&&endDate<startDate) throw Error("The end date cannot be before the start date.");
  return {
    startDate:startDate||"",endDate,visitsPerWeek,
    pricePerVisit:decimal(form.price_per_visit,"price per visit",null,true),
    yearlyIncreasePct:decimal(form.yearly_increase_pct,"yearly increase",3),
    extraCleanPrice:decimal(form.extra_clean_price,"extra clean price",null,true),
    heavyCleanPrice:decimal(form.heavy_clean_price,"heavy clean price",null,true),
  };
}
