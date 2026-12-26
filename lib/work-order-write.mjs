const priorities=new Set(["low","normal","high","urgent"]);
function date(raw){
 if(raw==="")return null;
 if(!/^\d{4}-\d{2}-\d{2}$/.test(raw))return undefined;
 const d=new Date(raw+"T00:00:00Z");
 return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===raw?raw:undefined;
}
function cents(raw){
 if(raw==null||raw==="")return null;
 if(typeof raw!=="string"&&typeof raw!=="number")return undefined;
 const input=String(raw).trim(),s=input.startsWith(".")?"0"+input:input;
 if(!/^\d+(?:\.\d{1,2})?$/.test(s)||s.length>15)return undefined;
 const [whole,frac=""]=s.split("."),n=BigInt(whole)*100n+BigInt(frac.padEnd(2,"0")||"0");
 return n<=100000000000n?Number(n):undefined;
}
function clean(raw,max,required=false){
 if(typeof raw!=="string")return undefined;
 const s=raw.trim();return s.length<=max&&(!required||s.length>0)?s:undefined;
}
export function validateWorkOrderCreate(form,companyId,locations,members){
 if(!companyId||!form||!Array.isArray(locations)||!Array.isArray(members))return null;
 const title=clean(form.title,160,true),description=clean(form.description,5000),due_date=date(form.due_date),price=cents(form.agreed_price);
 if(title===undefined||description===undefined||due_date===undefined||price===undefined||!priorities.has(form.priority))return null;
 const location_id=form.location_id||null,assigned_to=form.assigned_to||null;
 if(location_id&&!locations.some(l=>l.id===location_id))return null;
 if(assigned_to&&!members.some(m=>m.id===assigned_to))return null;
 return {company_id:companyId,title,description:description||null,location_id,priority:form.priority,assigned_to,due_date,agreed_price:price===null?null:price/100,status:"open"};
}
export function confirmedWorkOrder(row,payload){
 if(!row||typeof row.id!=="string"||!row.id)return false;
 return Object.hasOwn(row,"agreed_price")&&["company_id","title","description","location_id","priority","assigned_to","due_date","status"].every(k=>row[k]===payload[k])&&
 cents(row.agreed_price)===cents(payload.agreed_price)&&cents(row.agreed_price)!==undefined;
}
export function validateWorkOrderComment(raw,companyId,orderId,memberId){
 const body=clean(raw,3000,true);
 return body!==undefined&&companyId&&orderId&&memberId?{company_id:companyId,work_order_id:orderId,author_id:memberId,body}:null;
}
export function confirmedWorkOrderComment(row,payload){
 return !!row&&typeof row.id==="string"&&!!row.id&&["company_id","work_order_id","author_id","body"].every(k=>row[k]===payload[k]);
}
