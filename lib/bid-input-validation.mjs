// Keep the existing pricing modes and draft behavior; reject malformed form inputs
// rather than silently converting them into zero, null or a quantity of one.
function decimal(raw,label,{optional=false,positive=false}={}){
  const value=String(raw??"").trim();
  if(!value&&optional)return null;
  if(!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(value))throw Error("Enter a valid number for "+label+".");
  const n=Number(value);
  if(!Number.isFinite(n)||n>Number.MAX_SAFE_INTEGER||(positive&&n<=0))throw Error("Enter a valid "+(positive?"positive ":"")+"number for "+label+".");
  return n;
}
function checkProduct(a,b){
  if(a!==null&&b!==null&&(!Number.isFinite(a*b)||a*b>Number.MAX_SAFE_INTEGER/100))throw Error("The calculated price is too large.");
}
export function validatedBidPricing(pricing){
  const mode=pricing.mode;
  if(!["line_items","hourly","sqft"].includes(mode))throw Error("Select a valid pricing mode.");
  const values={pricing_mode:mode,hours:null,hourly_rate:null,square_footage:null,rate_per_sqft:null};
  if(mode==="hourly"){
    const hours=decimal(pricing.hours,"estimated hours",{optional:true});
    const rate=decimal(pricing.hourly_rate,"hourly rate",{optional:true});
    checkProduct(hours,rate);
    // Preserve the existing zero-as-unset draft convention for these fields.
    values.hours=hours||null;values.hourly_rate=rate||null;
  }else if(mode==="sqft"){
    const sqft=decimal(pricing.square_footage,"square footage",{optional:true});
    const rate=decimal(pricing.rate_per_sqft,"square-foot rate",{optional:true});
    checkProduct(sqft,rate);
    values.square_footage=sqft||null;values.rate_per_sqft=rate||null;
  }
  return values;
}
export function validatedBidItem(form){
  const description=String(form.description??"").trim();
  if(!description)throw Error("Describe the line item.");
  const quantity=decimal(form.quantity,"quantity",{positive:true});
  const unit_price=decimal(form.unit_price,"unit price");
  checkProduct(quantity,unit_price);
  return {description,quantity,unit_price};
}
export function bidPricingPreview(pricing){
  try{
    const v=validatedBidPricing(pricing);
    if(v.pricing_mode==="hourly"&&v.hours!==null&&v.hourly_rate!==null)return v.hours*v.hourly_rate;
    if(v.pricing_mode==="sqft"&&v.square_footage!==null&&v.rate_per_sqft!==null)return v.square_footage*v.rate_per_sqft;
    return null;
  }catch{return null;}
}

export function validatedRateAreaRates(form){
  return {
    rate_per_sqft: decimal(form.rate_per_sqft,"rate per square foot",{optional:true}),
    rate_per_hour: decimal(form.rate_per_hour,"rate per hour",{optional:true}),
  };
}
