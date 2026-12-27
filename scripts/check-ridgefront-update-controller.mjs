import assert from "node:assert/strict";
import {installAutomaticUpdates,readServerBuild} from "../lib/ridgefront-update-controller.mjs";
const old="build-20261227-1",fresh="build-20261227-2",next="build-20261227-3",origin="https://fixture.invalid";
function mock({running=old,served=fresh,safe=true,prepared=true,hidden=false,offline=false,storage=true,url=origin+"/app?lang=es#section",saved={},response="json"}={}){
 let time=100000,remote=served,permit=safe,kind=response;
 const calls=[],requests=[],status=[],timers=new Map(),events=new Map(),savedMap=new Map(Object.entries(saved));
 const makeEvents=scope=>({
  addEventListener(k,cb){events.set(scope+":"+k,cb)},
  removeEventListener(k){events.delete(scope+":"+k)}
 });
 const win={...makeEvents("w"),location:{href:url,replace(x){calls.push(x)}},sessionStorage:{getItem(k){if(!storage)throw Error("no store");return savedMap.get(k)||null},setItem(k,v){if(!storage)throw Error("no store");savedMap.set(k,v)},removeItem(k){if(!storage)throw Error("no store");savedMap.delete(k)}},setInterval(cb){timers.set(1,cb);return 1},clearInterval(i){timers.delete(i)}};
 const doc={...makeEvents("d"),visibilityState:hidden?"hidden":"visible"},nav={onLine:!offline};
 const fetcher=async(u,o)=>{requests.push({u,o});if(kind==="offline")throw Error("net");return {ok:kind!=="503",headers:{get:()=>kind==="html"?"text/html":"application/json"},json:async()=>kind==="invalid"?{build:""}:{build:remote}}};
 const c=installAutomaticUpdates({runningBuild:running,appId:"fixture-app",prepareReload:async()=>prepared,canReload:()=>permit,win,doc,nav,fetcher,now:()=>time,onStatus:x=>status.push(x),retryMs:60000});
 return {c,win,doc,nav,calls,requests,status,savedMap,events,timers,
 setSafe:x=>permit=x,setBuild:x=>remote=x,setKind:x=>kind=x,advance:x=>time+=x,fire:(scope,event)=>events.get(scope+":"+event)?.()};
}
let pass=0;function done(label){pass++;console.log("PASS",label);}
assert.equal(readServerBuild({build:fresh}),fresh);assert.equal(readServerBuild({stamp:fresh}),fresh);assert.equal(readServerBuild({build:fresh,stamp:next}),null);assert.equal(readServerBuild({build:"../bad"}),null);assert.equal(readServerBuild({build:fresh,stamp:""}),null);assert.equal(readServerBuild({build:null,stamp:fresh}),null);assert.equal(readServerBuild({build:fresh,stamp:123}),null);assert.equal(readServerBuild({build:fresh,stamp:fresh}),fresh);done("strict version payloads");
let m=mock({served:old});await m.c.check();assert.equal(m.calls.length,0);assert.equal(m.status.at(-1).state,"current");done("same build never reloads");
m=mock();await m.c.check();assert.equal(m.calls.length,1);const u=new URL(m.calls[0]);assert.equal(u.origin,origin);assert.equal(u.pathname,"/app");assert.equal(u.searchParams.get("lang"),"es");assert.equal(u.hash,"#section");assert.equal(u.searchParams.get("__rf_build"),fresh);assert.equal(u.searchParams.get("__rf_try"),"1");assert.equal(m.requests[0].o.cache,"no-store");assert.equal(m.requests[0].o.credentials,"omit");assert.match(m.requests[0].u,/\/version\.json\?check=/);done("automatic cache-busted same-route navigation");
m=mock({safe:false});await m.c.check();assert.equal(m.calls.length,0);assert.equal(m.status.at(-1).state,"waiting-safe");m.setSafe(true);m.fire("w","ridgefront-safe-update-checkpoint");await m.c.check();assert.equal(m.calls.length,1);done("unsafe work defers then automatic safe checkpoint");
m=mock({hidden:true});await m.c.check();assert.equal(m.requests.length,0);m.doc.visibilityState="visible";m.fire("d","visibilitychange");await m.c.check();assert.equal(m.calls.length,1);done("foreground automatically checks");
m=mock({offline:true});await m.c.check();assert.equal(m.requests.length,0);m.nav.onLine=true;m.fire("w","online");await m.c.check();assert.equal(m.calls.length,1);done("online automatically checks");
for(const kind of ["offline","503","html","invalid"]){m=mock({response:kind});await m.c.check();assert.equal(m.calls.length,0);assert.equal(m.status.at(-1).state,"unverified");done(kind+" response not mistaken for newer build");}
m=mock({safe:false});await m.c.check();m.setBuild(old);m.setSafe(true);await m.c.check();assert.equal(m.calls.length,0);done("pending update revalidated before applying");
m=mock();await m.c.check();const first=m.calls[0];const saved=Object.fromEntries(m.savedMap);let stale=mock({url:first,saved});await stale.c.check();assert.equal(stale.calls.length,0);stale.advance(60001);await stale.c.check();assert.equal(stale.calls.length,1);const second=stale.calls[0];assert.equal(new URL(second).searchParams.get("__rf_try"),"2");let stale2=mock({url:second,saved:Object.fromEntries(stale.savedMap)});await stale2.c.check();stale2.advance(120000);await stale2.c.check();assert.equal(stale2.calls.length,0);stale2.setBuild(next);await stale2.c.check();assert.equal(stale2.calls.length,1);done("stale proxy bounded automatic retries per target; next distinct release eligible");
m=mock({storage:false});await m.c.check();const firstNoStore=m.calls[0];stale=mock({url:firstNoStore,storage:false});await stale.c.check();assert.equal(stale.calls.length,0);stale.advance(60001);await stale.c.check();assert.equal(stale.calls.length,1);done("reload marker survives blocked session storage through URL");
m=mock();await m.c.check();const updated=mock({running:fresh,served:fresh,url:m.calls[0],saved:Object.fromEntries(m.savedMap)});await updated.c.check();assert.equal(updated.status.at(-1).state,"current");assert.equal(updated.savedMap.size,0);assert.equal(updated.calls.length,0);done("new served document verifies and clears marker");
m=mock({safe:false});await m.c.check();m.c.dispose();m.setSafe(true);await m.c.check();assert.equal(m.calls.length,0);assert.equal(m.events.size,0);assert.equal(m.timers.size,0);done("dispose prevents stale listener/async navigation");
m=mock({prepared:false});await m.c.check();assert.equal(m.calls.length,0);assert.equal(m.status.at(-1).state,"waiting-safe");done("failed fresh checkpoint cannot be bypassed by sync guard");
m=mock({response:"503"});await m.c.check();assert.equal(m.calls.length,0);m.setKind("json");m.timers.get(1)();await m.c.check();assert.equal(m.calls.length,1);done("temporary version failure resumes automatically without foreground or manual refresh");
m=mock();await m.c.check();m.setBuild(next);m.fire("w","focus");await m.c.check();assert.equal(m.calls.length,1);done("no second replacement from a document already navigating");
console.log(pass+" automatic update controller groups passed");
