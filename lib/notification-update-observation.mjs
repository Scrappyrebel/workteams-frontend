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
// Distinguish an exact no-row reply at the old timestamp from a failed,
// malformed, or mismatched read. Only a known later acknowledged write
// may supersede a previously acknowledged value; an error never can.
export async function notificationWriteObservation(sb,scope,stamp){
 try{
  if(dateMs(stamp)===null)return {state:"failed"};
  const result=await sb.from("member_notification_preferences")
    .select("company_id,member_id,schedule_changes,messages,customer_replies,pay,quiet_hours_start,quiet_hours_end,updated_at")
    .eq("company_id",scope.companyId).eq("member_id",scope.memberId).eq("updated_at",stamp).maybeSingle();
  if(result?.error!==null)return {state:"failed"};
  if(result.data===null)return {state:"missing"};
  const row=result.data;
  if(!row||row.company_id!==scope.companyId||row.member_id!==scope.memberId||
    dateMs(row.updated_at)!==dateMs(stamp))return {state:"failed"};
  const prefs=notificationPrefsEvidence(result),quiet=notificationQuietEvidence(result);
  return prefs&&quiet?{state:"verified",prefs,quiet}:{state:"failed"};
 }catch{return {state:"failed"}}
}
export async function notificationWriteReceipt(sb,scope,stamp){
 const reply=await notificationWriteObservation(sb,scope,stamp);
 return reply.state==="verified"?{prefs:reply.prefs,quiet:reply.quiet}:null;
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
 let prefs=null,quiet=null,quietEdited=false,poisoned=false,pushResult=null;
 const loads=new Set(),pushes=new Set(),chain=[];
 const signal=()=>{try{invalidate()}catch{}};
 const active=()=>chain.some(t=>!t.acknowledged);
 // The last original successful response is the draft baseline for a
 // later non-overlapping original action, not yet a reload permission.
 const expectedBase=()=>chain.length?chain.at(-1).expected:{prefs,quiet};
 function settle(){
  if(poisoned||!chain.length||active()||chain.some(t=>!t.evidence))return;
  const last=chain.at(-1);
  if(last.evidence.state!=="verified"||chain.some((t,i)=>t.evidence.state!=="verified"&&
    !(t.evidence.state==="missing"&&i<chain.length-1&&t.hadSuccessor===true))){
     poisoned=true;signal();return;
  }
  prefs={...last.expected.prefs};quiet={...last.expected.quiet};chain.length=0;
  // A user may have started a new quiet-hours draft after the last
  // acknowledged write; do not erase that draft on an older receipt.
  signal();
 }
 return {
  beginLoad(kind){const ticket={kind};if(loads.size&&[...loads].some(t=>t.kind===kind))poisoned=true;loads.add(ticket);signal();return ticket},
  finishLoad(ticket,result){
   if(!loads.delete(ticket)||chain.length||quietEdited){poisoned=true;signal();return}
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
  editQuiet(next){
   if(active()||loads.size)poisoned=true;
   quietEdited=!exact(expectedBase().quiet,next);signal();
  },
  beginWrite(kind,current,expected,stamp){
   const base=expectedBase(),before=chain.at(-1);
   const ticket={kind,stamp,expected:{prefs:{...expected?.prefs},quiet:{...expected?.quiet}},
     acknowledged:false,evidence:null,hadSuccessor:false};
   if(!scopeMatches(scope,current)||!validPrefs(base.prefs)||!validQuiet(base.quiet)||loads.size||active()||chain.length>=8||
       !exact(base.prefs,current?.prefs)||!validPrefs(expected?.prefs)||!validQuiet(expected?.quiet)||dateMs(stamp)===null||
       (before&&dateMs(stamp)<=dateMs(before.stamp))||
       (kind==="prefs"&&(!exact(base.quiet,current?.quiet)||quietEdited||!exact(base.quiet,expected?.quiet)||keys.filter(k=>base.prefs?.[k]!==expected?.prefs?.[k]).length!==1))||
       (kind==="quiet"&&(!exact(base.prefs,expected?.prefs)||((!!expected?.quiet?.start!==!!expected?.quiet?.end)||(expected?.quiet?.start!==""&&expected?.quiet?.start===expected?.quiet?.end))))||!["prefs","quiet"].includes(kind))poisoned=true;
   if(before)before.hadSuccessor=true;
   chain.push(ticket);signal();return ticket;
  },
  acknowledgeWrite(ticket,error,current){
   // The original upsert promise and its UI/error behavior have already
   // settled. No new write is issued by the observer.
   if(!chain.includes(ticket)||ticket.acknowledged||error!==null||!scopeMatches(scope,current)){
     poisoned=true;signal();return false;
   }
   ticket.acknowledged=true;if(ticket.kind==="quiet")quietEdited=false;
   settle();signal();return !poisoned;
  },
  finishWrite(ticket,observed,current){
   if(!chain.includes(ticket)||!ticket.acknowledged||ticket.evidence||!scopeMatches(scope,current)||!observed){
     poisoned=true;signal();return;
   }
   if(observed.state==="verified"&&exact(ticket.expected.prefs,observed.prefs)&&exact(ticket.expected.quiet,observed.quiet))
     ticket.evidence={state:"verified"};
   else if(observed.state==="missing"&&chain.indexOf(ticket)<chain.length-1&&ticket.hadSuccessor===true)
     ticket.evidence={state:"missing"}; // only a later acknowledged matching final state can settle this chain
   else{ticket.evidence={state:"failed"};poisoned=true;}
   settle();signal();
  },
  safe(current,prefsFields,quietFields){
   return !poisoned&&!quietEdited&&!loads.size&&!chain.length&&!pushes.size&&!!pushResult&&
     scopeMatches(scope,current)&&current.status===pushResult&&current.prefsReady===true&&current.quietReady===true&&
     current.savingKey===null&&current.savingQuiet===false&&validPrefs(prefs)&&validQuiet(quiet)&&
     exact(prefs,current.prefs)&&exact(quiet,current.quiet)&&exact(prefs,prefsFields)&&exact(quiet,quietFields);
  },
  retain(){return poisoned||quietEdited||chain.length>0||loads.size>0||pushes.size>0;}
 };
}
