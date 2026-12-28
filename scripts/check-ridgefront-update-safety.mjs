import assert from "node:assert/strict";
import {countExistingStore,probeDeviceFallback,probeDeviceQueues,probeWorkforceClock,probeWorkTeamsClock,makeSafetyRegistry} from "../lib/ridgefront-update-safety.mjs";
let pass=0;const done=s=>{pass++;console.log("PASS",s)};
const fakeIDB=(counts={},mode="normal",ops=[])=>({open(name){
 ops.push(["open",name]);const req={};
 queueMicrotask(()=>{
  if(mode==="error"){req.onerror?.();return}
  if(!(name in counts)){
   req.transaction={abort(){ops.push(["abort",name]);queueMicrotask(()=>req.onerror?.())}};
   req.onupgradeneeded?.({oldVersion:0});return;
  }
  req.result={objectStoreNames:{contains:s=>Object.hasOwn(counts[name],s)},close(){},transaction(store,access){
   ops.push(["tx",name,store,access]);const tx={objectStore(){return {count(){const r={};queueMicrotask(()=>{if(counts[name][store]===null){r.onerror?.();return}r.result=counts[name][store];r.onsuccess?.();tx.oncomplete?.()});return r}}}};
   return tx;
  }};
  req.onsuccess?.();
 });
 return req;
}});
let ops=[];assert.equal(await countExistingStore(fakeIDB({}, "normal",ops),"missing","punches"),0);assert.deepEqual(ops,[["open","missing"],["abort","missing"]]);done("missing legacy DB aborted without creating stores");
assert.equal(await countExistingStore(fakeIDB({old:{punches:3}}),"old","punches"),3);assert.equal(await countExistingStore(fakeIDB({old:{punches:0}}),"old","punches"),0);done("strict read-only count of existing store");
assert.equal(await countExistingStore(fakeIDB({old:{} }),"old","punches"),null);assert.equal(await countExistingStore(fakeIDB({},"error"),"old","punches"),null);assert.equal(await countExistingStore(undefined,"old","punches"),null);assert.equal(await countExistingStore(fakeIDB({old:{punches:null}}),"old","punches"),null);done("missing store/error/unavailable unknown, never zero");
function device(counts={},raw=null){return {indexedDB:fakeIDB(counts),localStorage:{getItem:()=>raw}}}
const wf={"workforce-punch-outbox":{punches:0},"workforce-proof-media":{media:0}};
assert.equal(await probeDeviceQueues("workforce",device(wf)),true);
for(const [db,store] of [["workforce-punch-outbox","punches"],["workforce-proof-media","media"]])assert.equal(await probeDeviceQueues("workforce",device({...wf,[db]:{[store]:1}})),false);
assert.equal(await probeDeviceQueues("workforce",device(wf,"[{}]")),false);
assert.equal(await probeDeviceQueues("workforce",device(wf,"not json")),false);
assert.equal(await probeDeviceQueues("workforce",{...device(wf),localStorage:{getItem(){throw Error("denied")}}}),false);
done("Workforce local queue and proof count, read failure and fallback");
const wt={"workteams-punch-outbox":{punches:0},"workteams-media-vault":{media:0}};
assert.equal(await probeDeviceQueues("workteams",device(wt)),true);
assert.equal(await probeDeviceQueues("workteams",device({...wt,"workteams-media-vault":{media:2}})),false);
assert.equal(await probeDeviceQueues("workteams",device(wt,"[{}]")),false);
done("WorkTeams media vault and pending original taps retained");
function mockDb({identity="u1",count=0,error=null,members=[{id:"m1"},{id:"m2"}],memberCount=members.length,authError=null}={}){
 const calls=[];
 return {calls,auth:{getUser:async()=>({data:{user:{id:identity}},error:authError})},from(table){
 const trace=[table];calls.push(trace);const q={select(...a){trace.push(["select",...a]);return q},eq(...a){trace.push(["eq",...a]);return q},is(...a){trace.push(["is",...a]);return q},or(...a){trace.push(["or",...a]);return q},in(...a){trace.push(["in",...a]);return q},order(...a){trace.push(["order",...a]);return q},limit(...a){trace.push(["limit",...a]);return q},then(resolve,reject){return Promise.resolve(table==="company_members"?{data:members,count:memberCount,error}: {data:null,count,error}).then(resolve,reject)}};return q;
 }};
}
let db=mockDb();assert.equal(await probeWorkforceClock(db,"u1"),true);assert.deepEqual(db.calls[0],[ "time_entries",["select","id",{head:true,count:"exact"}],["eq","user_id","u1"],["is","deleted_at",null],["or","clock_out.is.null,upload_pending.eq.true"]]);
for(const opt of [{count:1},{count:null},{error:{message:"read error"}},{identity:"other"},{authError:{message:"auth failed"}}])assert.equal(await probeWorkforceClock(mockDb(opt),"u1"),false);
done("Workforce own current user exact zero, pending or uncertain refuses");
db=mockDb();assert.equal(await probeWorkTeamsClock(db,"u1","m1"),true);assert.deepEqual(db.calls[1],["time_entries",["select","id",{head:true,count:"exact"}],["in","member_id",["m1","m2"]],["or","clock_out.is.null,upload_pending.eq.true"]]);
for(const opt of [{count:1},{count:null},{memberCount:3},{members:[{id:"m2"}]},{members:[{id:"m1"},{id:"m1"}]},{identity:"other"},{authError:{message:"auth"}}])assert.equal(await probeWorkTeamsClock(mockDb(opt),"u1","m1"),false);
done("WorkTeams membership inventory exact, all own active/pending entry count; uncertain refuses");
function registryFixture(){
 let now=1000;const listeners=new Map(),fields=[];
 const doc={visibilityState:"visible",querySelectorAll:()=>fields,querySelector:()=>null,addEventListener:(k,fn)=>listeners.set(k,fn),removeEventListener:k=>listeners.delete(k)};
 const windowListeners=new Map();
 const win={location:{pathname:"/app"},navigator:{onLine:true},addEventListener:(k,fn)=>windowListeners.set(k,fn),removeEventListener:k=>windowListeners.delete(k),dispatchEvent:()=>{}};
 const registry=makeSafetyRegistry(win,doc,()=>now);
 const remove=registry.mount();
 const fire=(name,target,extra={})=>listeners.get(name)?.({type:name,target,...extra});
 return {registry,doc,win,fields,fire,storage:()=>windowListeners.get("storage")?.({}),remove,advance:n=>now+=n};
}
let f=registryFixture();assert.equal(await f.registry.prepareReload(),false);const unregister=f.registry.registerScope({path:"/app",kind:"protected",probe:async()=>true});assert.equal(await f.registry.prepareReload(),true);assert.equal(f.registry.canReload(),true);f.advance(3001);assert.equal(f.registry.canReload(),false);unregister();assert.equal(await f.registry.prepareReload(),false);done("unknown scope and stale checkpoint fail closed");
f=registryFixture();let active=true;f.registry.registerScope({path:"/app",kind:"protected",probe:async()=>true});const release=f.registry.registerGuard(()=>!active);assert.equal(await f.registry.prepareReload(),false);active=false;assert.equal(await f.registry.prepareReload(),true);assert.equal(f.registry.canReload(),true);active=true;assert.equal(f.registry.canReload(),false);release();done("active or resumed protected work prevents reload synchronously");
f=registryFixture();let resolve;f.registry.registerScope({path:"/app",kind:"protected",probe:()=>new Promise(r=>resolve=r)});const pending=f.registry.prepareReload();f.fire("pointerdown",null);resolve(true);assert.equal(await pending,false);done("user interaction during async protected probe invalidates ticket");
f=registryFixture();f.registry.registerScope({path:"/app",kind:"protected",probe:async()=>true});
const edit={type:"text",tagName:"INPUT",value:"",defaultValue:"",isConnected:true,matches:()=>true};
f.fields.push(edit);f.fire("focusin",edit);edit.value="unfinished";f.fire("input",edit);assert.equal(await f.registry.prepareReload(),false);edit.value="";f.fire("input",edit);assert.equal(await f.registry.prepareReload(),true);done("unfinished input blocks; reverted input can auto apply");
f=registryFixture();f.registry.registerScope({path:"/app",kind:"protected",probe:async()=>true});const button={isConnected:true,closest:()=>null};f.fire("click",{closest:()=>button});assert.equal(await f.registry.prepareReload(),false);button.isConnected=false;assert.equal(await f.registry.prepareReload(),false);done("removing unknown action button is not a durable receipt");
f=registryFixture();f.registry.registerScope({path:"/app",kind:"protected",probe:async()=>true});const managed={isConnected:true,closest:s=>s.includes("managed-work")?{}:null};f.fire("click",{closest:()=>managed});assert.equal(await f.registry.prepareReload(),true);done("explicitly managed protected action uses registered synchronous guard");
f=registryFixture();f.registry.registerScope({path:"/app",kind:"public",probe:async()=>true});assert.equal(await f.registry.prepareReload(),true);f.doc.visibilityState="hidden";assert.equal(f.registry.canReload(),false);f.doc.visibilityState="visible";f.win.location.pathname="/other";assert.equal(await f.registry.prepareReload(),false);done("foreground and exact scope required; other route not implicitly authorized");
f=registryFixture();f.registry.registerScope({path:"/app",kind:"protected",probe:async()=>true});let volatile=true;
const unmount=f.registry.registerGuard(()=>!volatile,{retainOnUnmount:()=>volatile});
assert.equal(await f.registry.prepareReload(),false);unmount();volatile=false;
assert.equal(await f.registry.prepareReload(),false);done("unmounted unresolved original tap/volatile capture still blocks automatic navigation");
f=registryFixture();f.registry.registerScope({path:"/app",kind:"protected",probe:async()=>true});
const doneGuard=f.registry.registerGuard(()=>true,{retainOnUnmount:()=>false});doneGuard();
assert.equal(await f.registry.prepareReload(),true);done("safe unmount does not leave orphan hold");
f=registryFixture();f.registry.registerScope({path:"/app",kind:"protected",probe:async()=>true});f.registry.registerScope({path:"/other",kind:"protected",probe:async()=>true});
const unknown={isConnected:true,closest:()=>null};f.fire("click",{closest:()=>unknown});f.win.location.pathname="/other";unknown.isConnected=false;
assert.equal(await f.registry.prepareReload(),false);done("route switch cannot erase unresolved untracked action");

// No new data access: recheck the same fallback and same user after
// the asynchronous reads, invalidate tickets on storage/IME transitions.
for(const [app,dbs] of [["workforce",wf],["workteams",wt]]){
 let reads=0;const env={...device(dbs),localStorage:{getItem(){return ++reads===1?null:"[{}]"}}};
 assert.equal(await probeDeviceQueues(app,env),false);assert.equal(reads,2);
 assert.equal(probeDeviceFallback(app,device(dbs)),true);
 assert.equal(probeDeviceFallback(app,device(dbs,"[{}]")),false);
}done("Fallback appended during IndexedDB counts cannot be missed");
for(const [probe,args] of [[probeWorkforceClock,["u1"]],[probeWorkTeamsClock,["u1","m1"]]]){
 const changed=mockDb();let calls=0;
 changed.auth.getUser=async()=>({data:{user:{id:++calls===1?"u1":"u2"}},error:null});
 assert.equal(await probe(changed,...args),false);assert.equal(calls,2);
 const bad=mockDb();calls=0;
 bad.auth.getUser=async()=>++calls===1?{data:{user:{id:"u1"}},error:null}:{error:{message:"session no longer confirmed"}};
 assert.equal(await probe(bad,...args),false);assert.equal(calls,2);
}done("Same authenticated identity required before and after exact zero count");
f=registryFixture();let fresh=true;f.registry.registerScope({path:"/app",kind:"protected",probe:async()=>true,finalCheck:()=>fresh});
 assert.equal(await f.registry.prepareReload(),true);fresh=false;
 assert.equal(f.registry.canReload(),false);assert.equal(await f.registry.prepareReload(),false);
 fresh=true;assert.equal(await f.registry.prepareReload(),true);assert.equal(f.registry.canReload(),true);
 f.storage();assert.equal(f.registry.canReload(),false);assert.equal(await f.registry.prepareReload(),true);
done("Final synchronous fallback and cross-document storage fence reverify automatically");
f=registryFixture();let releaseStorage;
f.registry.registerScope({path:"/app",kind:"protected",probe:()=>new Promise(r=>releaseStorage=r)});
 const midStorage=f.registry.prepareReload();f.storage();releaseStorage(true);assert.equal(await midStorage,false);
done("Cross-document storage signal invalidates in-flight asynchronous proof");
f=registryFixture();f.registry.registerScope({path:"/app",kind:"protected",probe:async()=>true});
 const ime={type:"text",tagName:"INPUT",value:"",defaultValue:"",isConnected:true,matches:()=>true};
 f.fields.push(ime);f.fire("focusin",ime);f.fire("compositionstart",ime,{isTrusted:true});
 assert.equal(await f.registry.prepareReload(),false);
 f.fire("compositionend",ime,{isTrusted:false});f.fire("input",ime,{isTrusted:true,isComposing:false});
 assert.equal(await f.registry.prepareReload(),false);
 f.fire("compositionend",ime,{isTrusted:true});assert.equal(await f.registry.prepareReload(),false);
 f.fire("input",ime,{isTrusted:true,isComposing:false});
 assert.equal(await f.registry.prepareReload(),true);
 f.fire("beforeinput",ime,{isTrusted:true});assert.equal(f.registry.canReload(),false);
 f.fire("compositionstart",ime,{isTrusted:true});f.fire("compositionend",ime,{isTrusted:true});
 f.fire("focusout",ime,{isTrusted:true});assert.equal(await f.registry.prepareReload(),true);
 f.fire("compositionstart",ime,{isTrusted:true});f.win.location.pathname="/other";ime.isConnected=false;
 f.registry.registerScope({path:"/other",kind:"protected",probe:async()=>true});
 assert.equal(await f.registry.prepareReload(),false);
done("IME composition holds until trusted final input or actual focus departure; unknown unmount stays held");

console.log(pass+" isolated protected-update safety groups passed");

// Execute the exact protected time page predicate and child proof leases.
const {readFileSync}=await import("node:fs");
const time=readFileSync("app/app/[companyId]/time/page.js","utf8");
const start=time.indexOf("registerGuard(()=>\n    !loading");
const end=time.indexOf("\n  ),[loading",start);
assert.ok(start>=0&&end>start);
const expression=time.slice(start+"registerGuard(()=>".length,end);
const names=["loading","offlineMode","open","proofEntry","busy","failedTap","waitingForServerClock","punchAttemptRef","legacyDrainRef","legacyPending","vaultCount","shiftLoading","manualForm","proofRef"];
const predicate=Function(...names,"return ("+expression+")");
const base={loading:false,offlineMode:false,open:null,proofEntry:null,busy:false,failedTap:null,waitingForServerClock:false,punchAttemptRef:{current:null},legacyDrainRef:{current:false},legacyPending:[],vaultCount:0,shiftLoading:false,manualForm:{reason:""},proofRef:{current:null}};
const call=patch=>predicate(...names.map(k=>({...base,...patch})[k]));
assert.equal(call({}),true);
for(const patch of [{loading:true},{offlineMode:true},{open:{id:"fictional"}},{proofEntry:{id:"fictional"}},{busy:true},{failedTap:{at:"original"}},{waitingForServerClock:true},{punchAttemptRef:{current:{}}},{legacyDrainRef:{current:true}},{legacyPending:[{}]},{vaultCount:1},{shiftLoading:true},{manualForm:{reason:"draft"}},{proofRef:{current:{hasPendingUploads:()=>true}}},{proofRef:{current:{hasUnsavedRecording:()=>true}}}])assert.equal(call(patch),false);
const proof=readFileSync("components/EndShiftProof.js","utf8");
const from=proof.indexOf("const volatile=()=>volatileProofForUpdate.current||");
const to=proof.indexOf(";\n    return getSafetyRegistry()",from);
assert.ok(from>=0&&to>from);
const fn=proof.slice(from+"const volatile=".length,to);
const refs=["volatileProofForUpdate","recordingRef","videoSavedRef","videoOverrideSavedRef","videoUploadPromiseRef","photoUploadPromiseRef","noBookSavePromiseRef","overrideSavingRef"];
const state=Object.fromEntries(refs.map(k=>[k,{current:false}]));
const childVolatile=Function(...refs,"return "+fn)(...refs.map(k=>state[k]));
assert.equal(childVolatile(),false);for(const k of ["recordingRef","videoUploadPromiseRef","photoUploadPromiseRef","noBookSavePromiseRef","overrideSavingRef","volatileProofForUpdate"]){state[k].current=k==="overrideSavingRef"?1:k==="volatileProofForUpdate"?true:{};assert.equal(childVolatile(),true,k);state[k].current=false}
console.log("15 exact time-page unsafe states and six child proof lease states refused automatic navigation.");

// A submitted form remains unknown after a cosmetic reset, including
// a public form that may have browser-autofilled fields.
f=registryFixture();f.registry.registerScope({path:"/app",kind:"public",probe:async()=>true});
const submittedForm={isConnected:true,closest:()=>null,contains:()=>false};
f.fire("submit",submittedForm);f.fire("reset",submittedForm);
assert.equal(await f.registry.prepareReload(),false);
console.log("Public form submit/reset cannot falsely authorize reload.");
