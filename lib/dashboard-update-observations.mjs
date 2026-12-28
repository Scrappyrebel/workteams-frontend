// Automatic-update observations only. No saving, policy changes, request
// retries, credentials, proofs, alert contents or business records.
const exact=(a,b)=>!!a&&!!b&&Object.keys(a).length===Object.keys(b).length&&
  Object.keys(a).every(k=>Object.hasOwn(b,k)&&a[k]===b[k]&&
    (typeof a[k]==="string"||typeof a[k]==="boolean"));
export function proofSettingsEvidence(row) {
  if(!row||(row.industry_key!==null&&typeof row.industry_key!=="string")||
     typeof row.require_walkthrough_video!=="boolean"||typeof row.require_book_photo!=="boolean")return null;
  return {industry:row.industry_key||"",video:row.require_walkthrough_video,book:row.require_book_photo};
}
export function featureSettingsEvidence(row) {
  if(!row||typeof row.enable_shift_videos!=="boolean"||typeof row.enable_comm_book!=="boolean")return null;
  return {videos:row.enable_shift_videos,book:row.enable_comm_book};
}
export function makeSettingsUpdateObservation(invalidate=()=>{}) {
  let baseline=null,edited=false,revision=0,poisoned=false;const pending=new Set();
  const changed=()=>{try{invalidate()}catch{}};
  return {
    load(value){
      if(!edited&&!pending.size&&!poisoned)baseline=value?{...value}:null;
      changed();
    },
    edit(){edited=true;revision++;changed()},
    begin(value){
      const ticket={revision,value:{...value}};
      if(pending.size||!exact(value,value))poisoned=true;
      pending.add(ticket);changed();return ticket;
    },
    finish(ticket,observed){
      if(!pending.delete(ticket)){poisoned=true;changed();return}
      if(poisoned||pending.size||ticket.revision!==revision||!exact(ticket.value,observed)){
        poisoned=true;changed();return;
      }
      baseline={...observed};edited=false;changed();
    },
    safe(current,fields){
      if(poisoned||pending.size||!baseline||!exact(baseline,current)||!fields)return false;
      return Object.keys(fields).every(k=>Object.hasOwn(baseline,k)&&baseline[k]===fields[k]);
    },
    retain(){return poisoned||pending.size>0||edited;}
  };
}
export function readReviewedSettingsForm(form,expectedFields) {
  if(!form||form.isConnected!==true||!Array.isArray(expectedFields)||!expectedFields.length)return null;
  try{
    const inputs=[...form.querySelectorAll("input,textarea,select,[contenteditable=true]")];
    if(inputs.length!==expectedFields.length)return null;
    const values={};
    for(const el of inputs){
      const field=el.getAttribute("data-rf-update-field");
      if(!expectedFields.includes(field)||Object.hasOwn(values,field))return null;
      if(el.tagName==="SELECT"&&field==="industry")values[field]=el.value;
      else if(el.tagName==="INPUT"&&el.type==="checkbox"&&typeof el.checked==="boolean")values[field]=el.checked;
      else return null;
    }
    return values;
  }catch{return null}
}
export function makeEmergencyUpdateObservation(invalidate=()=>{}) {
  let open=false,draft=false,categoryChanged=false,unknown=false,poisoned=false,pending=0,revision=0;
  const changed=()=>{try{invalidate()}catch{}};
  return {
    opening(value){open=value===true;revision++;changed()},
    message(value){draft=typeof value!=="string"||value.length>0;revision++;changed()},
    category(value){categoryChanged=value!=="emergency";revision++;changed()},
    audience(){revision++;changed()},
    begin(){const token={revision};if(pending||unknown)poisoned=true;pending++;unknown=true;changed();return token},
    finish(token,receipt){
      pending=Math.max(0,pending-1);
      // Only the original route's explicit saved alert identity certifies
      // this operation. Unknown or overlapping responses never certify it.
      if(!poisoned&&receipt===true&&pending===0&&token?.revision===revision)unknown=false;else poisoned=true;
      changed();
    },
    safe(){return !open&&!draft&&!categoryChanged&&!pending&&!unknown},
    retain(){return open||draft||categoryChanged||pending>0||unknown;}
  };
}
export function verifiedEmergencyReceipt(response,json) {
  return response?.ok===true&&json?.ok===true&&
    typeof json.alertId==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(json.alertId)&&
    Number.isSafeInteger(json.pushed)&&json.pushed>=0&&typeof json.pushReady==="boolean";
}
