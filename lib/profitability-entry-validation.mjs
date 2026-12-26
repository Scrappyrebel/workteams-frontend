// Manual revenue/expense correction inputs. Preserve valid explicit zero and
// fractional amounts; never let malformed input become 0 or a truncated value.
export function verifiedProfitabilityEntry(form,locations,{requireLocation=false}={}){
  const raw=String(form.amount??"").trim();
  if(!/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(raw))throw Error("Enter a valid amount of 0 or more.");
  const amount=Number(raw);
  if(!Number.isFinite(amount)||amount<0||amount>Number.MAX_SAFE_INTEGER/100)throw Error("Enter a valid amount of 0 or more.");
  const date=String(form.entry_date??"");
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||date.startsWith("0000"))throw Error("Enter a valid entry date.");
  const d=new Date(date+"T00:00:00Z");
  if(!Number.isFinite(d.getTime())||d.toISOString().slice(0,10)!==date)throw Error("Enter a valid entry date.");
  const location_id=form.location_id||null;
  if((requireLocation&&!location_id)||(location_id&&!locations.some(row=>row.id===location_id)))throw Error("Choose a verified service location.");
  return {location_id,amount,description:String(form.description??"").trim()||null,entry_date:date};
}
