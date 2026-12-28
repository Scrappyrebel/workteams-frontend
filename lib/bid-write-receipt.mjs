const FREQUENCIES=new Set(["one-time","weekly","2x-week","3x-week","5x-week","biweekly","monthly"]);
const JOB_TYPES=new Set(["commercial","residential","construction","moveout"]);
const NUMERIC=new Set(["hours","hourly_rate","square_footage","rate_per_sqft","quantity","unit_price","rate_per_hour"]);
function text(raw,max,required=false){
 if(typeof raw!=="string")throw Error("Check required bid details.");
 const s=raw.trim();if(s.length>max||(required&&!s))throw Error("Check the bid detail lengths and required fields.");return s;
}
function day(raw){
 if(raw==="")return null;
 if(typeof raw!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(raw))throw Error("Enter a valid bid date.");
 const d=new Date(raw+"T00:00:00Z");if(!Number.isFinite(d.getTime())||d.toISOString().slice(0,10)!==raw)throw Error("Enter a valid bid date.");return raw;
}
export function bidClassification(form){
 const frequency=form.frequency||null,job_type=form.job_type||"commercial",client_email=text(form.client_email??"",254)||null;
 if(frequency&&!FREQUENCIES.has(frequency))throw Error("Choose a valid frequency.");
 if(!JOB_TYPES.has(job_type))throw Error("Choose a valid job type.");
 if(client_email&&!/^[^\s@]+@[^\s@]+$/.test(client_email))throw Error("Enter a valid client email or leave it blank.");
 return {frequency,job_type,client_email};
}
export function draftBidFields(form,locations){
 const location_id=form.location_id||null;
 if(location_id&&(!Array.isArray(locations)||!locations.some(l=>l.id===location_id)))throw Error("Choose a location from the current company list.");
 const classification=bidClassification(form);
 return {client_name:text(form.client_name,160,true),title:text(form.title,200,true),description:text(form.description??"",10000)||null,location_id,valid_until:day(form.valid_until??""),...classification};
}
function numericMatch(actual,expected){
 if(expected===null)return actual===null;
 if(actual===null||actual===""||(typeof actual!=="number"&&typeof actual!=="string"))return false;
 const n=Number(actual);return Number.isFinite(n)&&n===expected;
}
export function confirmedBidWrite(row,payload,expectedId=null){
 return !!row&&typeof row.id==="string"&&!!row.id&&(!expectedId||row.id===expectedId)&&Object.keys(payload).every(k=>Object.hasOwn(row,k)&&(NUMERIC.has(k)?numericMatch(row[k],payload[k]):row[k]===payload[k]));
}
