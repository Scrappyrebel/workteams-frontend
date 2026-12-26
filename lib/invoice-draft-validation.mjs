// Draft-only validation follows migration 061's actual precision and text limits.
function text(raw,label,max,required=false){
  const value=String(raw??"").trim();
  if(required&&!value)throw Error(label+" is required.");
  if([...value].length>max)throw Error(label+" must be "+max+" characters or fewer.");
  return value;
}
function date(raw,label){
  const s=String(raw??"");
  if(!/^\d{4}-\d{2}-\d{2}$/.test(s)||s.startsWith("0000"))throw Error("Enter a valid "+label+".");
  const d=new Date(s+"T00:00:00Z");
  if(!Number.isFinite(d.getTime())||d.toISOString().slice(0,10)!==s)throw Error("Enter a valid "+label+".");
  return s;
}
function decimal(raw,label,wholeDigits,scale,{required=true,positive=false,max=Infinity}={}){
  const s=String(raw??"").trim();
  if(!s&&!required)return 0;
  const pattern=new RegExp("^(?:\\d{1,"+wholeDigits+"}(?:\\.\\d{1,"+scale+"})?|\\.\\d{1,"+scale+"})$");
  const n=Number(s);
  if(!pattern.test(s)||!Number.isFinite(n)||n<0||n>max||(positive&&n<=0))
    throw Error("Enter a valid "+label+" with at most "+scale+" decimal places.");
  return n;
}
export function verifiedInvoiceDraft(form,locations,defaultIssueDate){
  const location_id=form.location_id||null;
  if(location_id&&!locations.some(l=>l.id===location_id))throw Error("Choose a verified client location.");
  const issue_date=date(form.issue_date||defaultIssueDate,"issue date");
  const due_date=form.due_date?date(form.due_date,"due date"):null;
  if(due_date&&due_date<issue_date)throw Error("Due date cannot be before the issue date.");
  return {location_id,client_name:text(form.client_name,"Client name",200,true),
    client_contact:text(form.client_contact,"Client contact",200),issue_date,due_date,
    tax_rate:decimal(form.tax_rate,"tax rate (0–100%)",3,3,{required:false,max:100}),
    notes:text(form.notes,"Notes",2000)};
}
export function verifiedInvoiceDraftItem(form){
  const quantity=decimal(form.quantity,"quantity above zero",9,3,{positive:true});
  const unit_price=decimal(form.unit_price,"unit price of 0 or more",10,2);
  if(!Number.isFinite(quantity*unit_price)||quantity*unit_price>9999999999.99)
    throw Error("The line item total is outside the supported amount range.");
  return {description:text(form.description,"Line item description",500,true),quantity,unit_price};
}
