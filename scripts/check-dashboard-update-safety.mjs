import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createHash} from "node:crypto";
import {makeSafetyRegistry} from "../lib/ridgefront-update-safety.mjs";
import {proofSettingsEvidence,featureSettingsEvidence,makeSettingsUpdateObservation,readReviewedSettingsForm,makeEmergencyUpdateObservation,verifiedEmergencyReceipt} from "../lib/dashboard-update-observations.mjs";
let pass=0;const done=s=>{pass++;console.log("PASS",s)};
const source=p=>readFileSync(p,"utf8");
const proof={industry:"janitorial_cleaning",video:true,book:true};
const rawProof={industry_key:"janitorial_cleaning",require_walkthrough_video:true,require_book_photo:true};
const rawFeatures={enable_shift_videos:true,enable_comm_book:false};
assert.deepEqual(proofSettingsEvidence(rawProof),proof);
assert.deepEqual(featureSettingsEvidence(rawFeatures),{videos:true,book:false});
for(const bad of [null,{}, {industry_key:null,require_walkthrough_video:null,require_book_photo:true},{...rawProof,require_book_photo:"false"}])assert.equal(proofSettingsEvidence(bad),null);
assert.equal(featureSettingsEvidence({enable_shift_videos:true}),null);done("Only complete typed policy or feature row can provide baseline");
const element=(key,value)=>key==="industry"?{tagName:"SELECT",value,getAttribute:k=>k==="data-rf-update-field"?key:null}:
 {tagName:"INPUT",type:"checkbox",checked:value,defaultChecked:!value,isConnected:true,matches:()=>true,getAttribute:k=>k==="data-rf-update-field"?key:null};
function form(fields) {return {isConnected:true,fields,querySelectorAll:()=>fields,contains:x=>fields.includes(x)||x.form===this}}
const inputs=[element("industry",proof.industry),element("video",true),element("book",true)];
const root=form(inputs);
assert.deepEqual(readReviewedSettingsForm(root,["industry","video","book"]),proof);
assert.equal(readReviewedSettingsForm(root,["industry","video"]),null);
assert.equal(readReviewedSettingsForm(form([element("video",true),element("video",false)]),["video","book"]),null);
assert.equal(readReviewedSettingsForm(form([{...element("video",true),tagName:"TEXTAREA"}]),["video"]),null);
done("Actual rendered field inventory must match; hidden book validated by React-state comparison");
let tracker=makeSettingsUpdateObservation();assert.equal(tracker.safe(proof,proof),false);
tracker.load(proof);assert.equal(tracker.safe(proof,proof),true);
tracker.edit();assert.equal(tracker.safe({...proof,video:false},{...proof,video:false}),false);
const next={...proof,video:false},ticket=tracker.begin(next);assert.equal(tracker.safe(next,next),false);
tracker.finish(ticket,next);assert.equal(tracker.safe(next,next),true);
assert.equal(tracker.retain(),false);done("Clean draft → changed → pending → exact returned row and DOM clears checkpoint");
for(const observed of [null,{...next,book:false},{...next,video:"false"}, {...next,unplanned:true}]){
 const t=makeSettingsUpdateObservation();t.load(proof);t.edit();const k=t.begin(next);t.finish(k,observed);assert.equal(t.safe(next,next),false);assert.equal(t.retain(),true);
}
tracker=makeSettingsUpdateObservation();tracker.load(proof);tracker.edit();const concurrent=tracker.begin(next);tracker.edit();tracker.finish(concurrent,next);assert.equal(tracker.safe(next,next),false);
tracker=makeSettingsUpdateObservation();tracker.load(proof);const a=tracker.begin(next),b=tracker.begin(next);tracker.finish(a,next);tracker.finish(b,next);assert.equal(tracker.safe(next,next),false);
done("Missing, changed, malformed, overlapping, and edit-during-save receipts cannot clear");
tracker=makeSettingsUpdateObservation();tracker.load(null);const loadUnknown=tracker.begin(next);tracker.finish(loadUnknown,next);assert.equal(tracker.safe(next,next),true);
tracker=makeSettingsUpdateObservation();tracker.load(proof);tracker.edit();const bad=tracker.begin(next);tracker.finish(bad,null);const later=tracker.begin(next);tracker.finish(later,next);assert.equal(tracker.safe(next,next),false);
done("Explicit exact initial save may establish baseline; ambiguous prior write never erased");
function fixture(){
 const fields=[],listeners=new Map(),signals=[];
 const win={location:{pathname:"/app/company"},navigator:{onLine:true},dispatchEvent:e=>signals.push(e.type)};
 const doc={visibilityState:"visible",querySelectorAll:()=>fields,querySelector:()=>null,addEventListener:(k,f)=>listeners.set(k,f),removeEventListener:k=>listeners.delete(k)};
 const r=makeSafetyRegistry(win,doc);const remove=r.mount();
 return {r,win,doc,fields,signals,remove,fire:(type,target,extra={})=>listeners.get(type)?.({type,target,isTrusted:true,...extra})};
}
let f=fixture();f.r.registerScope({path:"/app/company",kind:"protected",requiredGuards:["shell","emergency","proof","features"],probe:async()=>true});
assert.equal(await f.r.prepareReload(),false);
const removers=["shell","emergency","proof","features"].map(label=>f.r.registerGuard(()=>true,{label}));
assert.equal(await f.r.prepareReload(),true);
const duplicate=f.r.registerGuard(()=>true,{label:"proof"});assert.equal(await f.r.prepareReload(),false);duplicate();assert.equal(await f.r.prepareReload(),true);removers[2]();assert.equal(await f.r.prepareReload(),false);done("Dashboard requires exactly one of each scoped child and shell guard");
f=fixture();f.r.registerScope({path:"/app/company",kind:"protected",probe:async()=>true});let current={videos:true,book:false};
const field=element("videos",true),book=element("book",false),fields=[field,book];
const managedForm={isConnected:true,querySelectorAll:()=>fields,contains:x=>fields.includes(x)||x===submit||x===other,closest:s=>s.includes("managed-work")?managedForm:null};
const submit={isConnected:true,form:managedForm,closest:s=>s.includes("managed-work")?managedForm:null};
const other={isConnected:true,form:managedForm,closest:s=>s.includes("managed-work")?managedForm:null};
f.fields.push(...fields);tracker=makeSettingsUpdateObservation(()=>f.r.invalidate());tracker.load(current);
f.r.registerManagedRoot(()=>managedForm,()=>tracker.safe(current,readReviewedSettingsForm(managedForm,["videos","book"])),{retainOnUnmount:tracker.retain,allowsButton:x=>x===submit});
assert.equal(await f.r.prepareReload(),true); // controlled defaultChecked deliberately differs
f.fire("focusin",field);field.checked=false;current={videos:false,book:false};tracker.edit();f.fire("change",field);
assert.equal(await f.r.prepareReload(),false);
f.fire("click",{closest:()=>submit});f.fire("submit",managedForm);const saved=tracker.begin(current);assert.equal(await f.r.prepareReload(),false);
tracker.finish(saved,current);assert.equal(await f.r.prepareReload(),true);
f.fire("click",{closest:()=>other});assert.equal(await f.r.prepareReload(),false);
done("Verified managed form clears only its own dirty fields; unknown action inside still blocks");
f=fixture();f.r.registerScope({path:"/app/company",kind:"protected",probe:async()=>true});tracker=makeSettingsUpdateObservation();tracker.load(proof);tracker.edit();
const remove=f.r.registerManagedRoot(()=>root,()=>false,{retainOnUnmount:tracker.retain});remove();assert.equal(await f.r.prepareReload(),false);
done("Unmounted edited setting is an orphan hold, not a save");
const id="0bed937a-273f-4b5d-9e31-766000000001",receipt={ok:true,alertId:id,pushed:0,pushReady:false};
assert.equal(verifiedEmergencyReceipt({ok:true},receipt),true);
for(const bad of [{}, {...receipt,alertId:"maybe"},{...receipt,pushed:"0"}, {...receipt,ok:false}])assert.equal(verifiedEmergencyReceipt({ok:true},bad),false);
let emergency=makeEmergencyUpdateObservation();assert.equal(emergency.safe(),true);emergency.opening(true);emergency.message("fictional");assert.equal(emergency.safe(),false);
emergency.opening(false);assert.equal(emergency.safe(),false);emergency.opening(true);const send=emergency.begin();assert.equal(emergency.safe(),false);emergency.finish(send,true);emergency.opening(false);emergency.message("");emergency.category("emergency");assert.equal(emergency.safe(),true);
done("Existing emergency draft survives close; exact alert response then original clear permits checkpoint");
for(const variant of ["failure","edit","overlap"]){
 emergency=makeEmergencyUpdateObservation();emergency.opening(true);emergency.message("fixture");const one=emergency.begin();
 if(variant==="edit")emergency.message("different");
 if(variant==="overlap"){const two=emergency.begin();emergency.finish(two,true)}
 emergency.finish(one,variant!=="failure");emergency.opening(false);emergency.message("");emergency.category("emergency");assert.equal(emergency.safe(),false);assert.equal(emergency.retain(),true);
}
done("Emergency failure, edit and duplicate send retain unresolved work even if UI disappears");
f=fixture();f.r.registerScope({path:"/app/company",kind:"protected",probe:async()=>true});f.fire("pointerdown",null,{pointerId:7});assert.equal(await f.r.prepareReload(),false);
f.fire("pointerup",null,{pointerId:7});assert.equal(await f.r.prepareReload(),false);
f.fire("click",null,{pointerId:7});assert.equal(await f.r.prepareReload(),false);await Promise.resolve();assert.equal(await f.r.prepareReload(),true);
f.fire("pointerdown",null,{pointerId:8});f.fire("pointercancel",null,{pointerId:8,isTrusted:false});assert.equal(await f.r.prepareReload(),false);
f.fire("pointercancel",null,{pointerId:8});assert.equal(await f.r.prepareReload(),true);done("Original tap cannot be swallowed between pointerdown and click dispatch");
const dash=source("app/app/[companyId]/page.js"),scope=source("components/WorkTeamsUpdateScope.js");
assert.match(dash,/surface="dashboard" dashboardManager=\{isManager===true\}/);
assert.match(scope,/requiredGuards:surface==="dashboard"\?\["shell-push-initial","dashboard-emergency",/);
assert.match(scope,/dashboard-proof-settings","dashboard-feature-settings"/);
assert.match(dash,/updateBaselineKnown=\{typeof company.enable_shift_videos==="boolean"&&typeof company.enable_comm_book==="boolean"\}/);
done("Actual dashboard explicitly opts in without treating all company routes as safe");
// Execute the actual source save handlers with an isolated fake db. Their
// original requests/returned representation and UI setters are retained.
async function verifySave(path,kind){
 const s=source(path),start=s.indexOf("async function save(e)"),end=s.indexOf("\n  return (",start),found=s.slice(start,end);
 assert.ok(start>=0&&end>start);const calls=[],view=[],obs=makeSettingsUpdateObservation();
 const original=kind==="proof"?proof:{videos:true,book:false};const changed=kind==="proof"?next:{videos:false,book:false};
 obs.load(original);obs.edit();
 const raw=kind==="proof"?{industry_key:changed.industry,require_walkthrough_video:changed.video,require_book_photo:changed.book}:{enable_shift_videos:changed.videos,enable_comm_book:changed.book};
 let release;
 const sb={from:table=>({update:payload=>{calls.push({table,payload});return{eq:(k,v)=>{calls.push({k,v});return{select:sel=>{calls.push({sel});return{single:()=>new Promise(r=>release=r)}}}}}}})};
 const fixture={industry:changed.industry,policy:{video:changed.video,book:changed.book},flags:changed,companyId:"fictional-company",supabase:()=>sb,updateObservation:obs,proofSettingsEvidence,featureSettingsEvidence,
   setSaving:v=>view.push(["saving",v]),setError:v=>view.push(["error",v]),setMessage:v=>view.push(["message",v]),setPolicy:()=>{},setFlags:()=>{},
   window:{dispatchEvent:()=>{}},CustomEvent:class {}};
 const save=new Function("s","with(s){"+found+"return save}")(fixture);const p=save({preventDefault(){}});
 assert.equal(obs.safe(changed,changed),false);assert.deepEqual(calls[0],{table:"companies",payload:raw});assert.deepEqual(calls[1],{k:"id",v:"fictional-company"});
 release({data:raw,error:null});await p;assert.equal(obs.safe(changed,changed),true);assert.deepEqual(view.at(-1),["saving",false]);
}
await verifySave("components/CompanyShiftProofSettings.js","proof");
await verifySave("components/CompanyFeatureToggles.js","features");
done("Actual two unchanged scoped settings write handlers produce exact receipt only after resolution");
const shell=source("components/AppShell.js");assert.match(shell,/const task=ensurePush\(\{\s*companyId: company.id,\s*getSession: \(\) => supabase\(\).auth.getSession\(\),\s*onStatus: setPushStatus,/);
assert.match(shell,/registerGuard\(\(\)=>!pending&&!failed,\{retainOnUnmount:\(\)=>pending\|\|failed,label:"shell-push-initial"\}\)/);
done("Original push setup promise observed without changing any registration or send behavior");
// Exercise the actual EmergencyButton request function without any real
// network, notification or account. The original send body is unchanged.
const emergencySource=source("components/EmergencyButton.js");
const emStart=emergencySource.indexOf("async function send()"),emEnd=emergencySource.indexOf("\n  if (!company || !member)",emStart);
const emFn=emergencySource.slice(emStart,emEnd);const emObs=makeEmergencyUpdateObservation(),emCalls=[];
emObs.opening(true);emObs.message("fictional draft");
let resolveResponse;
const emScope={message:"fictional draft",audience:"owner",category:"emergency",company:{id:"fictional-company"},updateObservation:emObs,verifiedEmergencyReceipt,
 setSending:v=>emCalls.push(["sending",v]),supabase:()=>({auth:{getSession:async()=>({data:{session:{access_token:"fictional-token"}}})}}),
 fetch:async(url,options)=>{emCalls.push([url,JSON.parse(options.body),options.method]);return new Promise(r=>resolveResponse=r)},
 observedOpen:v=>emObs.opening(v),observedMessage:v=>emObs.message(v),observedCategory:v=>emObs.category(v),alert:()=>{}};
const emSend=new Function("s","with(s){"+emFn+"return send}")(emScope);const emPending=emSend();await Promise.resolve();
assert.equal(emObs.safe(),false);assert.deepEqual(emCalls[1],["/api/emergency/send",{companyId:"fictional-company",audience:"owner",category:"emergency",message:"fictional draft"},"POST"]);
resolveResponse({ok:true,json:async()=>({ok:true,alertId:"0bed937a-273f-4b5d-9e31-766000000001",pushed:0,pushReady:false})});await emPending;
assert.equal(emObs.safe(),true);assert.deepEqual(emCalls.at(-1),["sending",false]);done("Actual original emergency handler receives fictional explicit save receipt; no alert transmitted");

// Exact review pins: new writes/forms/read helpers require revisiting
// the explicit display-only checkpoint, rather than opting in implicitly.
const readPins={
 'app/app/[companyId]/connections/page.js':"57668329a2a3c27341365403bdb6bc33f84e82294c729a8c27e652d02ea22a22",
 'app/app/[companyId]/sales/page.js':"fe01346f29216fd7685b65ff7ba3599639bccaf13f8b4a15b4eb79ed25446c97",
 'app/app/[companyId]/layout.js':"30f0026b1463e7c50a7c7ba63d6b3d92e4c4d614f8307752595a8f03c090344f",
 'app/api/admin/sales/route.js':"28a2c408ea15e610b85e35fdcd5303cfa0478b611405d173f52291b2347ea272",
 'app/api/admin/tier-prices/route.js':"d16b4cb6b044eb2ed7cec9e373107b1e4562d3b8060901539b8d0a8e056d73e7",
 'lib/product.js':"e7bfc43d0caaad98563d23e47d3efce20405f65e4a6f002b1ef5afc3ee6521da",
 'lib/company-context.js':"5362e963fbb4ebd73a233bcee4e86635f86cf7700019412ddd7fe06601f32e95",
 'lib/tiers.js':"bad4db3eab7f4373df79df1a4e531f2559886ba8118090bcf6b555ce5ca3023d",
 'lib/rate-limit.js':"b1f045c3f276aedb22b0f8b42c7df9f4f7174205b6ebfc45b36e3b60477cc08e",
 'components/AppShell.js':"16c6bb9957e56463bf5c0103a4cde709644200e7ad26a17dd9fed6ccfe799f34"
};
for(const [file,hash] of Object.entries(readPins))
 assert.equal(createHash("sha256").update(readFileSync(file)).digest("hex"),hash,"Re-review auto-update scope after changing "+file);
const conn=source("app/app/[companyId]/connections/page.js");
const sales=source("app/app/[companyId]/sales/page.js");
for(const page of [conn,sales]) assert.doesNotMatch(page,/<(?:form|input|textarea|select|button)\b|\b(?:onSubmit|onChange|onClick)\s*=/);
assert.match(conn,/surface="connections"/);
assert.match(sales,/company\?\.id && data && !error && <WorkTeamsUpdateScope [^>]*surface="sales"/);
assert.ok(sales.indexOf("if (owner === false) return")<sales.indexOf('surface="sales"'));
const salesApi=source("app/api/admin/sales/route.js");
assert.match(salesApi,/export async function GET/);
assert.doesNotMatch(salesApi,/export async function (?:POST|PUT|PATCH|DELETE)|\.(?:insert|update|upsert|delete|create)\(/);
assert.match(salesApi,/stripe\.subscriptions\.list/);assert.match(salesApi,/stripe\.invoices\.list/);
const tierGet=source("app/api/admin/tier-prices/route.js").split("// POST")[0];
assert.doesNotMatch(tierGet,/\.(?:insert|update|upsert|delete|create)\(/);
done("Two exact read-only surfaces and their original authenticated read dependencies pinned; no Stripe request executed");
const scopeFn=scope.slice(scope.indexOf("export default function")).replace("export default ","");
let calls,deviceSafe,clockSafe,fallbackSafe,scopes;
function activate(surface,identity={}){
 calls=[];scopes=[];deviceSafe=true;clockSafe=true;fallbackSafe=true;
 const fn=new Function("useEffect","supabase","getSafetyRegistry","probeDeviceFallback","probeDeviceQueues","probeWorkTeamsClock","window",
   scopeFn+";return WorkTeamsUpdateScope")(
   cb=>cb(),()=>({mock:true}),()=>({registerScope:s=>{scopes.push(s);return ()=>{}}}),
   (app,w)=>{calls.push(["fallback",app,w.fixture]);return fallbackSafe},
   async(app,w)=>{calls.push(["queue",app,w.fixture]);return deviceSafe},
   async(db,user,member)=>{calls.push(["clock",db.mock,user,member]);return clockSafe},
   {fixture:true});
 fn({surface,userId:"fictional-user",companyId:"fictional-company",memberId:"fictional-member",...identity});
}
for(const surface of ["connections","sales"]){
 activate(surface);assert.equal(scopes.length,1);assert.equal(scopes[0].path,"/app/fictional-company/"+surface);
 assert.equal(scopes[0].kind,"protected");assert.deepEqual(scopes[0].requiredGuards,["shell-push-initial"]);
 assert.equal(await scopes[0].probe(),true);assert.deepEqual(calls,[["queue","workteams",true],["clock",true,"fictional-user","fictional-member"],["queue","workteams",true]]);
 assert.equal(scopes[0].finalCheck(),true);fallbackSafe=false;assert.equal(scopes[0].finalCheck(),false);fallbackSafe=true;
 deviceSafe=false;calls=[];assert.equal(await scopes[0].probe(),false);assert.equal(calls.length,1);
 deviceSafe=true;clockSafe=false;assert.equal(await scopes[0].probe(),false);
 f=fixture();f.win.location.pathname=scopes[0].path;clockSafe=true;
 f.r.registerScope(scopes[0]);assert.equal(await f.r.prepareReload(),false);
 const remove=f.r.registerGuard(()=>true,{label:"shell-push-initial"});assert.equal(await f.r.prepareReload(),true);
 clockSafe=false;assert.equal(await f.r.prepareReload(),false);remove();
 activate(surface,{memberId:null});assert.equal(scopes.length,0);
}
activate("unknown");assert.equal(scopes.length,0);
done("Actual scope function holds missing identity, missing shell, active clock or device queue; exact paths only");

console.log(pass+" dashboard update-safety groups passed. No actual alert, settings write or account.");

// Independent reviewed own-member notification save corridor.
await import("./check-notification-update-safety.mjs");
