import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {makeNotificationObservation,notificationPrefsEvidence,notificationQuietEvidence,notificationWriteReceipt,notificationWriteObservation,readNotificationControls} from "../lib/notification-update-observation.mjs";
import {installAutomaticUpdates} from "../lib/ridgefront-update-controller.mjs";
import {createHash} from "node:crypto";
import {makeSafetyRegistry} from "../lib/ridgefront-update-safety.mjs";
let pass=0;const done=s=>{pass++;console.log("PASS",s)};
const identity={companyId:"fictional-company",memberId:"fictional-member",userId:"fictional-user"};
const defaults={schedule_changes:true,messages:true,customer_replies:true,pay:true},blank={start:"",end:""};
const stamp="2026-12-27T23:00:00.000Z",row=(p=defaults,q=blank)=>({company_id:identity.companyId,member_id:identity.memberId,...p,quiet_hours_start:q.start||null,quiet_hours_end:q.end||null,updated_at:stamp});
const result=data=>({data,error:null});
assert.deepEqual(notificationPrefsEvidence(result(null)),defaults);
assert.deepEqual(notificationQuietEvidence(result(null)),blank);
assert.deepEqual(notificationPrefsEvidence(result(row())),defaults);
assert.deepEqual(notificationQuietEvidence(result({...row(),quiet_hours_start:"22:30:00",quiet_hours_end:"06:00:00"})),{start:"22:30",end:"06:00"});
for(const v of [undefined,{}, {data:undefined,error:null},{data:{...row(),messages:"true"},error:null},{data:null,error:{message:"failed"}}])assert.equal(notificationPrefsEvidence(v),null);
for(const v of [{data:{...row(),quiet_hours_start:"22:30:15"},error:null},{data:{...row(),quiet_hours_start:"99:45"},error:null},{data:{...row(),quiet_hours_end:undefined},error:null}])assert.equal(notificationQuietEvidence(v),null);
done("Only actual typed own-member read or explicit no-row defaults establish a baseline");
function fixture({prefs=defaults,quiet=blank,permission="default",status="off"}={}){
 const obs=makeNotificationObservation(identity),current={...identity,status,prefs:{...prefs},quiet:{...quiet},prefsReady:true,quietReady:true,savingKey:null,savingQuiet:false};
 const a=obs.beginLoad("prefs"),b=obs.beginLoad("quiet"),push=obs.beginPush();
 assert.equal(obs.safe(current,prefs,quiet),false);
 obs.finishLoad(a,result(row(prefs,quiet)));obs.finishLoad(b,result(row(prefs,quiet)));obs.finishPush(push,status,permission);
 return {obs,current,safe:()=>obs.safe(current,current.prefs,current.quiet)};
}
let f=fixture();assert.equal(f.safe(),true);assert.equal(fixture({permission:"granted"}).safe(),false);
assert.equal(fixture({permission:"granted",status:"on"}).safe(),true);
assert.equal(f.obs.safe(f.current,{...defaults,pay:false},blank),false);
assert.equal(f.obs.safe({...f.current,userId:"other"},defaults,blank),false);
done("Original setup settling and exact DOM/current/identity agree; failed granted setup cannot certify");
const el=(key,value,kind)=>({tagName:"INPUT",type:kind==="prefs"?"checkbox":"time",checked:value,value,getAttribute:n=>n==="data-rf-notification-field"?key:null});
const root=fields=>({isConnected:true,querySelectorAll:()=>fields});
assert.deepEqual(readNotificationControls(root(Object.entries(defaults).map(([k,v])=>el(k,v,"prefs"))),"prefs"),defaults);
assert.deepEqual(readNotificationControls(root(Object.entries(blank).map(([k,v])=>el(k,v,"quiet"))),"quiet"),blank);
assert.equal(readNotificationControls(root([el("start","08:00","quiet"),el("other","12:00","quiet")]),"quiet"),null);
done("Actual field inventory must match exact four categories and two quiet fields");
const changed={...defaults,messages:false},night={start:"22:00",end:"06:00"};
f=fixture();let token=f.obs.beginWrite("prefs",f.current,{prefs:changed,quiet:blank},stamp);f.current.prefs=changed;
assert.equal(f.safe(),false);assert.equal(f.obs.acknowledgeWrite(token,null,f.current),true);f.obs.finishWrite(token,{state:"verified",prefs:changed,quiet:blank},f.current);assert.equal(f.safe(),true);
f.obs.editQuiet(night);f.current.quiet=night;assert.equal(f.safe(),false);
token=f.obs.beginWrite("quiet",f.current,{prefs:changed,quiet:night},stamp);
assert.equal(f.safe(),false);assert.equal(f.obs.acknowledgeWrite(token,null,f.current),true);f.obs.finishWrite(token,{state:"verified",prefs:changed,quiet:night},f.current);assert.equal(f.safe(),true);
done("Exact scoped category and quiet saves clear only their matching complete readback");
for(const scenario of ["wrong","missing","overlap","edit","scope","failed","unrelated","draft"]){
 f=fixture();if(scenario==="draft"){f.obs.editQuiet(night);f.current.quiet=night}
 token=f.obs.beginWrite("prefs",f.current,{prefs:changed,quiet:f.current.quiet},stamp);
 if(scenario==="overlap")f.obs.beginWrite("prefs",f.current,{prefs:changed,quiet:f.current.quiet},stamp);
 if(scenario==="edit")f.obs.editQuiet(night);
 f.current.prefs=changed;
 const observed=scenario==="wrong"?{state:"verified",prefs:defaults,quiet:blank}:scenario==="missing"?{state:"missing"}:scenario==="failed"?{state:"failed"}:{state:"verified",prefs:changed,quiet:scenario==="unrelated"?night:f.current.quiet};
 if(scenario==="scope")f.current.memberId="other";
 f.obs.acknowledgeWrite(token,null,f.current);f.obs.finishWrite(token,observed,f.current);assert.equal(f.safe(),false,scenario);assert.equal(f.obs.retain(),true,scenario);
}
done("Wrong, missing, overlapping, changed-scope or unrelated save and unsaved other section fail closed");
const stamp2="2026-12-27T23:00:01.000Z",verified=(prefs,quiet)=>({state:"verified",prefs,quiet});
function twoWrites({kind="quiet",sameStamp=false,overlap=false}={}){
 const f=fixture();const first=f.obs.beginWrite("prefs",f.current,{prefs:changed,quiet:blank},stamp);
 f.current.prefs=changed;
 if(!overlap)assert.equal(f.obs.acknowledgeWrite(first,null,f.current),true);
 let second;
 if(kind==="quiet"){
   f.obs.editQuiet(night);f.current.quiet=night;
   second=f.obs.beginWrite("quiet",f.current,{prefs:changed,quiet:night},sameStamp?stamp:stamp2);
 }else{
   second=f.obs.beginWrite("prefs",f.current,{prefs:defaults,quiet:blank},sameStamp?stamp:stamp2);
   f.current.prefs=defaults;
 }
 return {f,first,second,finalPrefs:f.current.prefs,finalQuiet:f.current.quiet};
}
for(const kind of ["quiet","prefs"]){
 const {f,first,second,finalPrefs,finalQuiet}=twoWrites({kind});
 assert.equal(f.safe(),false); // later original still pending
 f.obs.finishWrite(first,{state:"missing"},f.current); // exact old timestamp now absent; successor must succeed
 assert.equal(f.safe(),false);
 assert.equal(f.obs.acknowledgeWrite(second,null,f.current),true);
 f.obs.finishWrite(second,verified(finalPrefs,finalQuiet),f.current);
 assert.equal(f.safe(),true);assert.equal(f.obs.retain(),false);
}
done("Sequential distinct acknowledged preference/quiet saves can supersede only an exact no-row older timestamp");
let seq=twoWrites();assert.equal(seq.f.obs.acknowledgeWrite(seq.second,null,seq.f.current),true);
seq.f.obs.finishWrite(seq.second,verified(seq.finalPrefs,seq.finalQuiet),seq.f.current);
assert.equal(seq.f.safe(),false); // earlier receipt still pending
seq.f.obs.finishWrite(seq.first,verified(changed,blank),seq.f.current);assert.equal(seq.f.safe(),true);
done("Exact final read may arrive first but automatic replacement waits for every preceding receipt");
for(const mode of ["overlap","same-stamp","first-failed","first-wrong","last-missing","second-error","scope","duplicate"]){
 seq=twoWrites({overlap:mode==="overlap",sameStamp:mode==="same-stamp"});
 if(mode==="scope")seq.f.current.userId="other";
 seq.f.obs.acknowledgeWrite(seq.second,mode==="second-error"?{message:"failed"}:null,seq.f.current);
 seq.f.obs.finishWrite(seq.first,mode==="first-failed"?{state:"failed"}:mode==="first-wrong"?verified(defaults,blank):{state:"missing"},seq.f.current);
 if(mode==="duplicate")seq.f.obs.finishWrite(seq.first,{state:"missing"},seq.f.current);
 seq.f.obs.finishWrite(seq.second,mode==="last-missing"?{state:"missing"}:verified(seq.finalPrefs,seq.finalQuiet),seq.f.current);
 assert.equal(seq.f.safe(),false,mode);assert.equal(seq.f.obs.retain(),true,mode);
}
f=fixture();token=f.obs.beginWrite("prefs",f.current,{prefs:changed,quiet:blank},stamp);f.current.prefs=changed;
assert.equal(f.obs.acknowledgeWrite(token,null,f.current),true);f.obs.finishWrite(token,{state:"missing"},f.current);
assert.equal(f.safe(),false);const late=f.obs.beginWrite("prefs",f.current,{prefs:defaults,quiet:blank},stamp2);f.current.prefs=defaults;
assert.equal(f.obs.acknowledgeWrite(late,null,f.current),false);f.obs.finishWrite(late,verified(defaults,blank),f.current);assert.equal(f.safe(),false);
done("Concurrent original writes, duplicate timestamps, failures, wrong scope or any unresolved latest/earlier evidence remain held");
f=fixture();token=f.obs.beginWrite("prefs",f.current,{prefs:changed,quiet:blank},stamp);f.current.prefs=changed;
assert.equal(f.obs.acknowledgeWrite(token,null,f.current),true);f.obs.editQuiet(night);f.current.quiet=night;
f.obs.finishWrite(token,verified(changed,blank),f.current);assert.equal(f.safe(),false);
f.obs.editQuiet(blank);f.current.quiet=blank;assert.equal(f.safe(),true);
done("An acknowledged earlier save cannot erase a subsequent unsaved quiet-hours draft");

function mockRead(r){
 const calls=[];
 const q={select(v){calls.push(["select",v]);return q},eq(k,v){calls.push(["eq",k,v]);return q},maybeSingle(){return Promise.resolve(r)}};
 return {calls,sb:{from(t){calls.push(["from",t]);return q}}};
}
let rr=mockRead(result(row(changed,night)));assert.deepEqual(await notificationWriteReceipt(rr.sb,identity,stamp),{prefs:changed,quiet:night});
assert.deepEqual(rr.calls.slice(-3),[["eq","company_id",identity.companyId],["eq","member_id",identity.memberId],["eq","updated_at",stamp]]);
for(const r of [result(null),{error:{message:"failed"},data:row()},result({...row(),company_id:"other"}),result({...row(),member_id:"other"}),result({...row(),updated_at:"2026-12-27T22:59:00Z"}),result({...row(),pay:null})])
 assert.equal(await notificationWriteReceipt(mockRead(r).sb,identity,stamp),null);
done("Separate readback scoped by exact company/member and the original saved timestamp");
assert.deepEqual(await notificationWriteObservation(mockRead(result(null)).sb,identity,stamp),{state:"missing"});
for(const r of [{error:{message:"missing"},data:null},result(undefined),result({...row(),member_id:"other"}),result({...row(),updated_at:stamp2})])
 assert.deepEqual(await notificationWriteObservation(mockRead(r).sb,identity,stamp),{state:"failed"});
done("Only exact successful zero-row timestamp read can be superseded; error or malformed proof is distinct");

const page=readFileSync("app/app/[companyId]/notifications/page.js","utf8"),scope=readFileSync("components/WorkTeamsUpdateScope.js","utf8");
assert.match(page,/surface="notifications" notificationOwner=\{isOwner===true\}/);
assert.match(page,/EmergencyButton updateScopeLabel="notifications-emergency"/);
assert.match(scope,/\["shell-push-initial","notifications-prefs","notifications-quiet",\s*\.\.\.\(!notificationOwner\?\["notifications-emergency"\]:\[\]\)\]/);
assert.match(page,/const originalPush=ensurePush\(\{\s*companyId: company.id,\s*getSession: \(\) => supabase\(\).auth.getSession\(\),\s*onStatus: setStatus,/);
assert.match(page,/await enablePush\(\{/);assert.match(page,/await disablePush\(\{/);
assert.match(page,/window.confirm\("Turn off device notifications for this device\?/);
done("Original device setup/enable/disable and owner confirmation unchanged; explicit notification scope");
const start=page.indexOf("async function saveQuiet(next)"),end=page.indexOf("  if (loading || !company)",start),handlers=page.slice(start,end);
const observerStart=page.indexOf("function observeSaved(ticket,error,stamp)"),observerEnd=page.indexOf("  function observedQuiet",observerStart);
const observer=page.slice(observerStart,observerEnd);
async function originalSave(kind){
 const chosen=fixture(),ctx=chosen.current;
 let ui={...ctx};const updateCurrent={current:ctx},calls=[];let resolveWrite,resolveRead;
 const q={upsert(payload,options){calls.push(["upsert",payload,options]);return new Promise(r=>resolveWrite=r)},
  select(columns){calls.push(["select",columns]);return q},eq(k,v){calls.push(["eq",k,v]);return q},maybeSingle(){return new Promise(r=>resolveRead=r)}};
 const sb={from(table){calls.push(["table",table]);return q}};
 const company={id:identity.companyId},member={id:identity.memberId,user_id:identity.userId};
 const path="/app/"+identity.companyId+"/notifications",events=new Map(),navigations=[],requests=[];
 const listener=area=>({addEventListener:(name,cb)=>{const k=area+":"+name;if(!events.has(k))events.set(k,new Set());events.get(k).add(cb)},
   removeEventListener:(name,cb)=>events.get(area+":"+name)?.delete(cb)});
 const doc={...listener("d"),visibilityState:"visible",querySelectorAll:()=>[],querySelector:()=>null};
 const storage=new Map(),win={...listener("w"),navigator:{onLine:true},location:{pathname:path,href:"https://example.invalid"+path,replace:u=>navigations.push(u)},
   sessionStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},
   dispatchEvent:e=>{for(const cb of events.get("w:"+e.type)||[])cb(e)},setInterval:()=>1,clearInterval:()=>{}};
 const registry=makeSafetyRegistry(win,doc);const unmount=registry.mount();
 registry.registerScope({path,kind:"protected",requiredGuards:["prefs"],probe:async()=>true});
 registry.registerGuard(chosen.safe,{label:"prefs"});
 const signalUpdateIfSafe=()=>{if(chosen.safe())registry.signalCheckpoint()};
 const originalContext={company,member,prefs:ctx.prefs,quiet:ctx.quiet,prefsReady:true,quietReady:true,savingKey:null,savingQuiet:false,
  updateObservation:chosen.obs,updateCurrent,notificationWriteObservation,supabase:()=>sb,signalUpdateIfSafe,
  setSavingQuiet(v){ui.savingQuiet=v},setSavingKey(v){ui.savingKey=v},setQuiet(v){ui.quiet=v},setPrefs(v){ui.prefs=v},alert(){throw Error("unexpected alert")}};
 if(kind==="quiet"){chosen.obs.editQuiet(night);ctx.quiet=night;ui.quiet=night;originalContext.quiet=night}
 const fn=Function("s","with(s){"+observer+handlers+"return {saveQuiet,togglePref}}")(originalContext);
 const pending=kind==="quiet"?fn.saveQuiet(night):fn.togglePref("messages");
 const payload=calls.find(x=>x[0]==="upsert")[1];assert.equal(payload.company_id,identity.companyId);assert.equal(payload.member_id,identity.memberId);
 assert.deepEqual(calls.find(x=>x[0]==="upsert")[2],{onConflict:"company_id,member_id"});
 if(kind==="quiet")assert.deepEqual(Object.keys(payload).sort(),["company_id","member_id","quiet_hours_end","quiet_hours_start","updated_at"]);
 else assert.deepEqual(Object.keys(payload).sort(),["company_id","member_id","messages","updated_at"]);
 Object.assign(ctx,ui);assert.equal(chosen.safe(),false);
 const controller=installAutomaticUpdates({runningBuild:"rf-test-old",appId:"fictional-notifications",win,doc,nav:win.navigator,
   prepareReload:registry.prepareReload,canReload:registry.canReload,fetcher:async(url,options)=>{
     requests.push({url,options});return {ok:true,headers:{get:()=>"application/json"},json:async()=>({build:"rf-test-latest"})}
   }});
 await controller.check();assert.equal(navigations.length,0);
 resolveWrite({error:null});await pending;Object.assign(ctx,ui);
 assert.equal(chosen.safe(),false);assert.equal(typeof resolveRead,"function");assert.equal(navigations.length,0);
 const expectedPrefs=kind==="quiet"?defaults:changed,expectedQuiet=kind==="quiet"?night:blank;
 resolveRead(result({...row(expectedPrefs,expectedQuiet),updated_at:payload.updated_at}));
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(chosen.safe(),true);
 assert.equal(navigations.length,1);assert.equal(new URL(navigations[0]).pathname,path);
 assert.equal(new URL(navigations[0]).searchParams.get("__rf_build"),"rf-test-latest");
 assert.ok(requests.every(r=>r.options.cache==="no-store"));
 assert.equal(calls.filter(x=>x[0]==="upsert").length,1);
 assert.equal(calls.filter(x=>x[0]==="select").length,1);
 controller.dispose();unmount();
}
await originalSave("quiet");await originalSave("prefs");
done("Actual original quiet and category save functions keep their exact one upsert, hold then automatically navigate only after separate exact readback");
async function originalSequence(){
 const chosen=fixture(),ctx=chosen.current;
 let ui={...ctx};const updateCurrent={current:ctx},writes=[],reads=[];
 const sb={from(table){
  assert.equal(table,"member_notification_preferences");
  const eqs=[];let columns=null;
  return {upsert(payload,options){return new Promise(resolve=>writes.push({payload,options,resolve}))},
   select(v){columns=v;return this},eq(k,v){eqs.push([k,v]);return this},
   maybeSingle(){return new Promise(resolve=>reads.push({eqs,columns,resolve}))}};
 }};
 const company={id:identity.companyId},member={id:identity.memberId,user_id:identity.userId};
 const path="/app/"+identity.companyId+"/notifications",events=new Map(),navigations=[],requests=[];
 const listener=area=>({addEventListener:(name,cb)=>{const k=area+":"+name;if(!events.has(k))events.set(k,new Set());events.get(k).add(cb)},
  removeEventListener:(name,cb)=>events.get(area+":"+name)?.delete(cb)});
 const doc={...listener("d"),visibilityState:"visible",querySelectorAll:()=>[],querySelector:()=>null};
 const storage=new Map(),win={...listener("w"),navigator:{onLine:true},location:{pathname:path,href:"https://example.invalid"+path,replace:u=>navigations.push(u)},
   sessionStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},
   dispatchEvent:e=>{for(const cb of events.get("w:"+e.type)||[])cb(e)},setInterval:()=>1,clearInterval:()=>{}};
 const registry=makeSafetyRegistry(win,doc);const unmount=registry.mount();
 registry.registerScope({path,kind:"protected",requiredGuards:["prefs"],probe:async()=>true});
 registry.registerGuard(chosen.safe,{label:"prefs"});
 const signalUpdateIfSafe=()=>{if(chosen.safe())registry.signalCheckpoint()};
 let tick=Date.parse(stamp);
 const originalContext={company,member,prefs:ctx.prefs,quiet:ctx.quiet,prefsReady:true,quietReady:true,savingKey:null,savingQuiet:false,
   Date:function(){return new globalThis.Date(tick+=1000)},updateObservation:chosen.obs,updateCurrent,notificationWriteObservation,supabase:()=>sb,signalUpdateIfSafe,
   setSavingQuiet(v){ui.savingQuiet=v},setSavingKey(v){ui.savingKey=v},setQuiet(v){ui.quiet=v},setPrefs(v){ui.prefs=v},alert(){throw Error("unexpected alert")}};
 const qStart=page.indexOf("function observedQuiet",observerEnd),qEnd=page.indexOf("\n\n  useEffect",qStart);
 assert.ok(qStart>=0&&qEnd>qStart);
 const fn=Function("s","with(s){"+observer+page.slice(qStart,qEnd)+handlers+"return {saveQuiet,togglePref,observedQuiet}}")(originalContext);
 const render=()=>{Object.assign(ctx,ui);Object.assign(originalContext,{prefs:ctx.prefs,quiet:ctx.quiet,savingQuiet:ctx.savingQuiet,savingKey:ctx.savingKey})};
 const first=fn.togglePref("messages");render();assert.equal(writes.length,1);
 const controller=installAutomaticUpdates({runningBuild:"rf-test-old",appId:"fictional-notifications",win,doc,nav:win.navigator,
   prepareReload:registry.prepareReload,canReload:registry.canReload,fetcher:async(url,options)=>{
     requests.push({url,options});return {ok:true,headers:{get:()=>"application/json"},json:async()=>({build:"rf-test-latest"})}
   }});
 await controller.check();assert.equal(navigations.length,0);
 writes[0].resolve({error:null});await first;render();assert.equal(reads.length,1);assert.equal(chosen.safe(),false);
 fn.observedQuiet(night);render();const second=fn.saveQuiet(night);render();assert.equal(writes.length,2);
 assert.notEqual(writes[0].payload.updated_at,writes[1].payload.updated_at);
 assert.deepEqual(Object.keys(writes[0].payload).sort(),["company_id","member_id","messages","updated_at"]);
 assert.deepEqual(Object.keys(writes[1].payload).sort(),["company_id","member_id","quiet_hours_end","quiet_hours_start","updated_at"]);
 assert.equal(writes[0].payload.messages,false);assert.equal(writes[1].payload.quiet_hours_start,night.start);
 writes[1].resolve({error:null});await second;render();assert.equal(reads.length,2);assert.equal(navigations.length,0);
 assert.deepEqual(reads[0].eqs.at(-1),["updated_at",writes[0].payload.updated_at]);
 assert.deepEqual(reads[1].eqs.at(-1),["updated_at",writes[1].payload.updated_at]);
 reads[1].resolve(result({...row(changed,night),updated_at:writes[1].payload.updated_at}));
 await new Promise(resolve=>setImmediate(resolve));assert.equal(chosen.safe(),false);assert.equal(navigations.length,0);
 reads[0].resolve(result(null)); // exact old timestamp superseded by the later acknowledged original save
 await new Promise(resolve=>setImmediate(resolve));assert.equal(chosen.safe(),true);assert.equal(navigations.length,1);
 assert.equal(new URL(navigations[0]).pathname,path);assert.equal(new URL(navigations[0]).searchParams.get("__rf_build"),"rf-test-latest");
 assert.ok(requests.every(r=>r.options.cache==="no-store"));controller.dispose();unmount();
}
await originalSequence();
done("Actual original category then quiet save, each separately acknowledged, auto updates only after final full row and older timestamp receipt settle");


const pins={
 "app/app/[companyId]/notifications/page.js":"5ca1af1c0d44ba502f4efad0ca866fed7990e613484f57d2af2504245ed5f6f3",
 "lib/push-client.js":"476f2c08d119993e93e495f0434b190f2121dd3d953d6307ddceb53df4c71ce0",
 "supabase/068_member_profile_notification_prefs.sql":"65253886d831ad24ba15659458c5530d137df9f7a9e83134e8c1057530164ba2",
 "supabase/072_notification_quiet_hours.sql":"e15efbf6e924ec53278dc636571ace594b022a9515cbae741b8b34352dbcbf59",
 "components/EmergencyButton.js":"bd1611dcab548d693b712e1364d0d24aa48b4d8490125d47ba3b2a540a37aaca",
 "components/AppShell.js":"16c6bb9957e56463bf5c0103a4cde709644200e7ad26a17dd9fed6ccfe799f34"
};
for(const [path,hash] of Object.entries(pins))assert.equal(createHash("sha256").update(readFileSync(path)).digest("hex"),hash,"Re-review notification update observation after change: "+path);
const actualScope=scope.slice(scope.indexOf("export default function")).replace("export default ","");
for(const owner of [true,false]){
 const scopes=[];
 const fn=Function("useEffect","supabase","getSafetyRegistry","probeDeviceFallback","probeDeviceQueues","probeWorkTeamsClock","window",actualScope+";return WorkTeamsUpdateScope")(
  cb=>cb(),()=>({}),()=>({registerScope:x=>{scopes.push(x);return ()=>{}}}),()=>true,async()=>true,async()=>true,{});
 fn({userId:identity.userId,memberId:identity.memberId,companyId:identity.companyId,surface:"notifications",notificationOwner:owner});
 assert.equal(scopes.length,1);assert.deepEqual(scopes[0].requiredGuards,["shell-push-initial","notifications-prefs","notifications-quiet",...(!owner?["notifications-emergency"]:[])]);
 assert.equal(await scopes[0].probe(),true);assert.equal(scopes[0].finalCheck(),true);
}
done("Exact original notification rules and page pinned; owner/non-owner required guard identities checked");
console.log(pass+" notification update-safety groups passed. No real notification, push registration, database, or account.");
