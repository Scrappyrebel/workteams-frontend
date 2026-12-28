import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { makeSafetyRegistry, probeDeviceQueues, probeDeviceFallback, DEVICE_QUEUES } from "../lib/ridgefront-update-safety.mjs";
const read=p=>readFileSync(p,"utf8");
const componentSource=read("components/RidgefrontUpdate.js");
const source=componentSource.slice(componentSource.indexOf("export function PublicUpdateScope")).replace("export function","function");
function fixture(app,pathname){
  let raw=null, unavailable=false, pending=false;
  const listeners=new Map(),fields=[],ops=[];
  const doc={visibilityState:"visible",querySelectorAll:()=>fields,querySelector:()=>null,addEventListener:(k,f)=>listeners.set(k,f),removeEventListener:k=>listeners.delete(k)};
  const win={location:{pathname},navigator:{onLine:true},localStorage:{getItem(key){
    assert.equal(key,DEVICE_QUEUES[app].fallback);if(unavailable)throw Error("unavailable");return raw;
  }},indexedDB:{open(name){
    const req={};
    queueMicrotask(()=>{
      const tuple=DEVICE_QUEUES[app].stores.find(([db])=>db===name);
      assert.ok(tuple);const store=tuple[1];
      req.result={objectStoreNames:{contains:s=>s===store},close(){},transaction(s,access){
        assert.equal(s,store);assert.equal(access,"readonly");ops.push([name,s,access]);
        const tx={objectStore(){return {count(){const result={};queueMicrotask(()=>{result.result=pending?1:0;result.onsuccess?.();tx.oncomplete?.()});return result}}}};
        return tx;
      }};
      req.onsuccess?.();
    });
    return req;
  }},addEventListener(){},removeEventListener(){},dispatchEvent(){}};
  const registry=makeSafetyRegistry(win,doc);
  registry.mount();
  let release;
  const load=new Function("useEffect","getSafetyRegistry","probeDeviceQueues","probeDeviceFallback","window",source+"\nreturn PublicUpdateScope;");
  const Scope=load(fn=>{release=fn()},()=>registry,probeDeviceQueues,probeDeviceFallback,win);
  assert.equal(Scope({appId:app}),null);
  return {registry,fields,win,doc,ops,setRaw:x=>raw=x,setUnavailable:x=>unavailable=x,setPending:x=>pending=x,release:()=>release(),fire:(type,target)=>listeners.get(type)?.({type,target})};
}

for (const [pathname,component] of [
  ["/preview","components/LandingContent.js"],
  ["/temp","components/ClosedTempPublicNotice.js"],
  ["/temp/book","components/ClosedTempPublicNotice.js"],
  ["/temp/apply","components/ClosedTempPublicNotice.js"],
]){
  test(pathname+" actual public scope, quiet device may refresh; late fallback blocks", async()=>{
    assert.equal((read(component).match(/<PublicUpdateScope appId="workteams" \/>/g)||[]).length,1);
    const f=fixture("workteams",pathname);
    assert.equal(await f.registry.prepareReload(),true);
    assert.equal(f.registry.canReload(),true);
    assert.equal(f.ops.length,2);
    f.setRaw("[{}]");
    assert.equal(f.registry.canReload(),false);
    assert.equal(await f.registry.prepareReload(),false);
    f.setRaw(null);
    assert.equal(await f.registry.prepareReload(),true);
    f.setUnavailable(true);
    assert.equal(f.registry.canReload(),false);
  });
}
test("same exact public path is required and pending original proof blocks",async()=>{
  const f=fixture("workteams","/temp");
  f.setPending(true);
  assert.equal(await f.registry.prepareReload(),false);
  f.setPending(false);
  assert.equal(await f.registry.prepareReload(),true);
  f.win.location.pathname="/app/mock";
  assert.equal(f.registry.canReload(),false);
  assert.equal(await f.registry.prepareReload(),false);
});
test("closed public scope never opts in original application, booking or data access",()=>{
  const source=read("components/ClosedTempPublicNotice.js");
  assert.doesNotMatch(source,/<form|<input|<textarea|fetch\(|supabase\(|action=\{|\/temp\/(book|apply)/);
  const layout=read("app/temp/layout.js");
  assert.match(layout,/if \(!TEMP_AGENCY_OPEN\) \{[\s\S]*?return <ClosedTempPublicNotice \/>;[\s\S]*?return children/);
});
