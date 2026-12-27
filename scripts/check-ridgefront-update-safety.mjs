import assert from "node:assert/strict";
import {countExistingStore,probeDeviceQueues,probeWorkforceClock,probeWorkTeamsClock,makeSafetyRegistry} from "../lib/ridgefront-update-safety.mjs";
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
 const win={location:{pathname:"/app"},navigator:{onLine:true}};
 const registry=makeSafetyRegistry(win,doc,()=>now);
 const remove=registry.mount();
 const fire=(name,target)=>listeners.get(name)?.({target});
 return {registry,doc,win,fields,fire,remove,advance:n=>now+=n};
}
let f=registryFixture();assert.equal(await f.registry.prepareReload(),false);const unregister=f.registry.registerScope({path:"/app",kind:"protected",probe:async()=>true});assert.equal(await f.registry.prepareReload(),true);assert.equal(f.registry.canReload(),true);f.advance(3001);assert.equal(f.registry.canReload(),false);unregister();assert.equal(await f.registry.prepareReload(),false);done("unknown scope and stale checkpoint fail closed");
f=registryFixture();let active=true;f.registry.registerScope({path:"/app",kind:"protected",probe:async()=>true});const release=f.registry.registerGuard(()=>!active);assert.equal(await f.registry.prepareReload(),false);active=false;assert.equal(await f.registry.prepareReload(),true);assert.equal(f.registry.canReload(),true);active=true;assert.equal(f.registry.canReload(),false);release();done("active or resumed protected work prevents reload synchronously");
f=registryFixture();let resolve;f.registry.registerScope({path:"/app",kind:"protected",probe:()=>new Promise(r=>resolve=r)});const pending=f.registry.prepareReload();f.fire("pointerdown",null);resolve(true);assert.equal(await pending,false);done("user interaction during async protected probe invalidates ticket");
f=registryFixture();f.registry.registerScope({path:"/app",kind:"protected",probe:async()=>true});
const edit={type:"text",tagName:"INPUT",value:"",defaultValue:"",isConnected:true,matches:()=>true};
f.fields.push(edit);f.fire("focusin",edit);edit.value="unfinished";f.fire("input",edit);assert.equal(await f.registry.prepareReload(),false);edit.value="";f.fire("input",edit);assert.equal(await f.registry.prepareReload(),true);done("unfinished input blocks; reverted input can auto apply");
f=registryFixture();f.registry.registerScope({path:"/app",kind:"protected",probe:async()=>true});const button={isConnected:true,closest:()=>null};f.fire("click",{closest:()=>button});assert.equal(await f.registry.prepareReload(),false);button.isConnected=false;assert.equal(await f.registry.prepareReload(),true);done("unrecognized button action remains unsafe until gone");
f=registryFixture();f.registry.registerScope({path:"/app",kind:"protected",probe:async()=>true});const managed={isConnected:true,closest:s=>s.includes("managed-work")?{}:null};f.fire("click",{closest:()=>managed});assert.equal(await f.registry.prepareReload(),true);done("explicitly managed protected action uses registered synchronous guard");
f=registryFixture();f.registry.registerScope({path:"/app",kind:"public",probe:async()=>true});assert.equal(await f.registry.prepareReload(),true);f.doc.visibilityState="hidden";assert.equal(f.registry.canReload(),false);f.doc.visibilityState="visible";f.win.location.pathname="/other";assert.equal(await f.registry.prepareReload(),false);done("foreground and exact scope required; other route not implicitly authorized");
console.log(pass+" isolated protected-update safety groups passed");
