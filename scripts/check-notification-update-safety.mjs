import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {makeNotificationObservation,notificationPrefsEvidence,notificationQuietEvidence,notificationWriteReceipt,readNotificationControls} from "../lib/notification-update-observation.mjs";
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
assert.equal(f.safe(),false);f.obs.finishWrite(token,{prefs:changed,quiet:blank},f.current);assert.equal(f.safe(),true);
f.obs.editQuiet(night);f.current.quiet=night;assert.equal(f.safe(),false);
token=f.obs.beginWrite("quiet",f.current,{prefs:changed,quiet:night},stamp);
assert.equal(f.safe(),false);f.obs.finishWrite(token,{prefs:changed,quiet:night},f.current);assert.equal(f.safe(),true);
done("Exact scoped category and quiet saves clear only their matching complete readback");
for(const scenario of ["wrong","missing","overlap","edit","scope","failed","unrelated","draft"]){
 f=fixture();if(scenario==="draft"){f.obs.editQuiet(night);f.current.quiet=night}
 token=f.obs.beginWrite("prefs",f.current,{prefs:changed,quiet:f.current.quiet},stamp);
 if(scenario==="overlap")f.obs.beginWrite("prefs",f.current,{prefs:changed,quiet:f.current.quiet},stamp);
 if(scenario==="edit")f.obs.editQuiet(night);
 f.current.prefs=changed;
 const observed=scenario==="wrong"?{prefs:defaults,quiet:blank}:scenario==="missing"||scenario==="failed"?null:{prefs:changed,quiet:scenario==="unrelated"?night:f.current.quiet};
 if(scenario==="scope")f.current.memberId="other";
 f.obs.finishWrite(token,observed,f.current);assert.equal(f.safe(),false,scenario);assert.equal(f.obs.retain(),true,scenario);
}
done("Wrong, missing, overlapping, changed-scope or unrelated save and unsaved other section fail closed");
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
  updateObservation:chosen.obs,updateCurrent,notificationWriteReceipt,supabase:()=>sb,signalUpdateIfSafe,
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

const pins={
 "app/app/[companyId]/notifications/page.js":"de8f0edeca166b5c2295a8a3792421ebc5c7eb96c62a089ccb415c2bf18a9b3c",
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
