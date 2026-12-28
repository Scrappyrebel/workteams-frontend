// Source-only update safety. Observe original own-member reads/writes;
// never change alert preference, push registration, delivery, credentials,
// company/role boundaries, or the original write result.
const keys=["schedule_changes","messages","customer_replies","pay"];
const exact=(a,b)=>!!a&&!!b&&Object.keys(a).length===Object.keys(b).length&&Object.keys(a).every(k=>Object.hasOwn(b,k)&&a[k]===b[k]);
const time=/^(?:[01]\d|2[0-3]):[0-5]\d$/;
function minutes(v){return v===null?"":typeof v==="string"&&(time.test(v)||/^(?:[01]\d|2[0-3]):[0-5]\d:00$/.test(v))?v.slice(0,5):null}
export function notificationPrefsEvidence(result){
 if(!result||result.error!==null)return null;
 if(result.data===null)return Object.fromEntries(keys.map(k=>[k,true]));
 const d=result.data;
 if(!d||typeof d!=="object"||Array.isArray(d)||keys.some(k=>typeof d[k]!=="boolean"))return null;
 return Object.fromEntries(keys.map(k=>[k,d[k]]));
}
export function notificationQuietEvidence(result){
 if(!result||result.error!==null)return null;
 if(result.data===null)return {start:"",end:""};
 const d=result.data;
 if(!d||typeof d!=="object"||Array.isArray(d))return null;
 const start=minutes(d.quiet_hours_start),end=minutes(d.quiet_hours_end);
 return start===null||end===null?null:{start,end};
}
const scopeMatches=(a,b)=>!!a&&!!b&&a.companyId===b.companyId&&a.memberId===b.memberId&&a.userId===b.userId&&
 [a.companyId,a.memberId,a.userId].every(v=>typeof v==="string"&&v.length>0);
const validPrefs=p=>!!p&&Object.keys(p).length===4&&keys.every(k=>typeof p[k]==="boolean");
const validQuiet=q=>!!q&&Object.keys(q).length===2&&["start","end"].every(k=>q[k]===""||time.test(q[k]));
const dateMs=s=>typeof s==="string"&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3}0{0,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(s)&&Number.isFinite(Date.parse(s))?Date.parse(s):null;
export async function notificationWriteReceipt(sb,scope,stamp){
 try{
  const result=await sb.from("member_notification_preferences")
    .select("company_id,member_id,schedule_changes,messages,customer_replies,pay,quiet_hours_start,quiet_hours_end,updated_at")
    .eq("company_id",scope.companyId).eq("member_id",scope.memberId).eq("updated_at",stamp).maybeSingle();
  const row=result?.data;
  if(result?.error!==null||!row||row.company_id!==scope.companyId||row.member_id!==scope.memberId||
    dateMs(stamp)===null||dateMs(row.updated_at)!==dateMs(stamp))return null;
  const prefs=notificationPrefsEvidence(result),quiet=notificationQuietEvidence(result);
  return prefs&&quiet?{prefs,quiet}:null;
 }catch{return null}
}
export function readNotificationControls(root,kind){
 try{
  if(!root||root.isConnected!==true)return null;
  const expected=kind==="prefs"?keys:["start","end"],inputs=[...root.querySelectorAll("input,textarea,select,[contenteditable=true]")],values={};
  if(inputs.length!==expected.length)return null;
  for(const el of inputs){
   const name=el.getAttribute("data-rf-notification-field");
   if(!expected.includes(name)||Object.hasOwn(values,name)||el.tagName!=="INPUT")return null;
   if(kind==="prefs"&&el.type==="checkbox"&&typeof el.checked==="boolean")values[name]=el.checked;
   else if(kind==="quiet"&&el.type==="time"&&(el.value===""||time.test(el.value)))values[name]=el.value;
   else return null;
  }
  return values;
 }catch{return null}
}
export function makeNotificationObservation(scope,invalidate=()=>{}){
 let prefs=null,quiet=null,quietEdited=false,poisoned=false,pushResult=null,revision=0;
 const loads=new Set(),writes=new Set(),pushes=new Set();
 const signal=()=>{try{invalidate()}catch{}};
 return {
  beginLoad(kind){const ticket={kind};if(loads.size&&[...loads].some(t=>t.kind===kind))poisoned=true;loads.add(ticket);signal();return ticket},
  finishLoad(ticket,result){
   if(!loads.delete(ticket)||writes.size||quietEdited){poisoned=true;signal();return}
   if(ticket.kind==="prefs")prefs=notificationPrefsEvidence(result);
   else if(ticket.kind==="quiet")quiet=notificationQuietEvidence(result);
   else poisoned=true;
   signal();
  },
  beginPush(){if(pushes.size)poisoned=true;const ticket={};pushes.add(ticket);pushResult=null;signal();return ticket},
  finishPush(ticket,result,permission){
   if(!pushes.delete(ticket)||pushes.size)poisoned=true;
   // This certifies completion of the original setup attempt, not delivery.
   // "off" after granted permission may hide an incomplete registration.
   pushResult=(["on","blocked","unsupported"].includes(result)||(result==="off"&&permission==="default"))?result:null;
   signal();
  },
  editQuiet(next){quietEdited=!exact(quiet,next);revision++;signal()},
  beginWrite(kind,current,expected,stamp){
   const ticket={kind,revision,stamp,expected:{prefs:{...expected.prefs},quiet:{...expected.quiet}}};
   if(!scopeMatches(scope,current)||!validPrefs(prefs)||!validQuiet(quiet)||loads.size||writes.size||
       !exact(prefs,current.prefs)||!validPrefs(expected.prefs)||!validQuiet(expected.quiet)||dateMs(stamp)===null||
       (kind==="prefs"&&(!exact(quiet,current.quiet)||quietEdited||!exact(quiet,expected.quiet)||keys.filter(k=>prefs?.[k]!==expected.prefs?.[k]).length!==1))||
       (kind==="quiet"&&(!exact(prefs,expected.prefs)||((!!expected.quiet.start!==!!expected.quiet.end)||(expected.quiet.start!==""&&expected.quiet.start===expected.quiet.end))))||!["prefs","quiet"].includes(kind))poisoned=true;
   writes.add(ticket);signal();return ticket;
  },
  finishWrite(ticket,observed,current){
   if(!writes.delete(ticket)||poisoned||writes.size||ticket.revision!==revision||
     !scopeMatches(scope,current)||!observed||
     !exact(ticket.expected.prefs,observed.prefs)||!exact(ticket.expected.quiet,observed.quiet)){
       poisoned=true;signal();return;
   }
   prefs={...observed.prefs};quiet={...observed.quiet};quietEdited=false;signal();
  },
  safe(current,prefsFields,quietFields){
   return !poisoned&&!quietEdited&&!loads.size&&!writes.size&&!pushes.size&&!!pushResult&&
     scopeMatches(scope,current)&&current.status===pushResult&&current.prefsReady===true&&current.quietReady===true&&
     current.savingKey===null&&current.savingQuiet===false&&validPrefs(prefs)&&validQuiet(quiet)&&
     exact(prefs,current.prefs)&&exact(quiet,current.quiet)&&exact(prefs,prefsFields)&&exact(quiet,quietFields);
  },
  retain(){return poisoned||quietEdited||writes.size>0||loads.size>0||pushes.size>0;}
 };
}
