import assert from "node:assert/strict";
import fs from "node:fs";
import { IDBFactory } from "fake-indexeddb";
import {
  decideUpdate, stampedDocumentMatches, registerUpdateBlocker, registeredBusy,
  auditedPath, queuedPunchBusy, storeBusy, serverOpenBusy,
} from "../lib/update-checkpoint.mjs";

let groups=0;
const pass = label => {groups++; console.log("ok - "+label)};
const a="wt-dpl_stage-00000000-0000-4000-8000-000000000001";
const b="wt-dpl_active-00000000-0000-4000-8000-000000000002";
const state={baked:a,live:b,visible:true,safe:true,tried:false};
assert.equal(decideUpdate(state),"reload");
for(const over of [{live:a},{live:"unknown"},{visible:false},{safe:false},{tried:true},{baked:"unknown"}])
  assert.equal(decideUpdate({...state,...over}),"hold");
const good=`<html lang="en" data-wt-build="${b}"><head><link href="/_wt/${b}/_next/static/chunks/css.css" rel="stylesheet"><script src="/_wt/${b}/_next/static/chunks/a.js"></script></head></html>`;
assert.equal(stampedDocumentMatches(good,b),true);
assert.equal(stampedDocumentMatches(good,a),false);
assert.equal(stampedDocumentMatches(good.replace(`/_wt/${b}/_next/static/chunks/a`,"/_next/static/chunks/a"),b),false);
assert.equal(stampedDocumentMatches(good.replace(`/_wt/${b}/_next/static/chunks/css`,`/_wt/${a}/_next/static/chunks/css`),b),false);
assert.equal(stampedDocumentMatches(`<html data-wt-build="${b}"></html>`,b),false);
pass("unique matched version, actual served HTML and every Next chunk address; same/hidden/dirty/already-reloaded stays put");
const time="/app/00000000-0000-4000-8000-000000000001/time";
assert.equal(auditedPath(time),false);
assert.equal(auditedPath("/app/00000000-0000-4000-8000-000000000001/schedule"),false);
const release=registerUpdateBlocker("time-page",()=>false);
assert.equal(auditedPath(time),true);assert.equal(registeredBusy(),false);
const fail=registerUpdateBlocker("proof:test",()=>{throw Error("unreadable")});
assert.equal(registeredBusy(),true);fail();assert.equal(registeredBusy(),false);
const unknown=registerUpdateBlocker("proof:test",()=>undefined);assert.equal(registeredBusy(),true);unknown();release();
pass("registered time screen required, unknown app pages deferred, unanswerable blockers fail closed");

const ls=(x)=>({getItem:key=>key==="workteams-punch-outbox-v1"?x:null});
assert.equal(queuedPunchBusy(ls(null)),false);
assert.equal(queuedPunchBusy(ls("[]")),false);
assert.equal(queuedPunchBusy(ls('[{"id":"real-pending"}]')),true);
assert.equal(queuedPunchBusy(ls("{}")),true);
assert.equal(queuedPunchBusy(ls("{")),true);
assert.equal(queuedPunchBusy({getItem:k=>{if(k.endsWith(":receipts"))return "[1]";return null}}),false);
const idb=new IDBFactory();
assert.equal(await storeBusy(idb,"workteams-punch-outbox","punches"),false);
let upgradeOld=-1;
const db=await new Promise((res,rej)=>{const r=idb.open("workteams-punch-outbox",2);r.onupgradeneeded=e=>{upgradeOld=e.oldVersion;r.result.createObjectStore("punches",{keyPath:"id"});r.result.createObjectStore("receipts",{keyPath:"id"});};r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)});
assert.equal(upgradeOld,0,"the checkpoint did not create the missing database");
function put(db,store,v){return new Promise((res,rej)=>{const tx=db.transaction(store,"readwrite");tx.objectStore(store).put(v);tx.oncomplete=res;tx.onerror=rej})}
await put(db,"receipts",{id:"confirmed"});
assert.equal(await storeBusy(idb,"workteams-punch-outbox","punches"),false);
await put(db,"punches",{id:"queued"});
assert.equal(await storeBusy(idb,"workteams-punch-outbox","punches"),true);
db.close();
const vault=await new Promise((res,rej)=>{const r=idb.open("workteams-media-vault",1);r.onupgradeneeded=()=>r.result.createObjectStore("media",{keyPath:"key"});r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)});
await put(vault,"media",{key:"offline-proof",blob:new Blob(["fictional"])});
assert.equal(await storeBusy(idb,"workteams-media-vault","media"),true);
vault.close();assert.equal(await storeBusy(null,"x","y"),true);
pass("queue-only IDB/localStorage, receipts don't block, genuine proof vault blocks, missing-store read never creates incompatible schema");

function client({session=true,authError=false,memberError=false,clockError=false,open=false,missingId=false}={}) {
  const trace=[];
  const sb={auth:{
    getSession:async()=>({data:{session:session?{access_token:"fixture"}:null}}),
    getUser:async()=>({data:{user:authError?null:{id:"signed-in-user"}},error:authError?Error("auth"):null}),
  },from(table){
    const q={select:cols=>{trace.push([table,"select",cols]);return q;},eq:(k,v)=>{trace.push([table,k,v]);return q;},
      in:(k,v)=>{trace.push([table,k,v]);return q;},is:(k,v)=>{trace.push([table,k,v]);return q;},
      limit:async()=>table==="company_members"?{data:missingId?[{}]:[{id:"member-one"},{id:"member-two"}],error:memberError?Error("db"):null}:
        {data:open?[{id:"actual-open"}]:[],error:clockError?Error("db"):null}};
    return q;
  }};
  return {sb,trace};
}
const clear=client();assert.equal(await serverOpenBusy(clear.sb,true),false);
assert.deepEqual(clear.trace.filter(t=>t[0]==="time_entries"),[
  ["time_entries","select","id"],["time_entries","member_id",["member-one","member-two"]],["time_entries","clock_out",null]
]);
for (const x of [{open:true},{clockError:true},{memberError:true},{authError:true},{missingId:true},{session:false}])
  assert.equal(await serverOpenBusy(client(x).sb,true),true);
assert.equal(await serverOpenBusy(client({session:false}).sb,false),false);
pass("fresh authoritative own member IDs across companies, actual open punch and every unresolved auth/read block");

const read=p=>fs.readFileSync(new URL("../"+p,import.meta.url),"utf8");
assert.match(read("app/layout.js"),/force-dynamic/);
assert.match(read("app/layout.js"),/data-wt-build/);
assert.match(read("next.config.mjs"),/assetPrefix: prefix/);
assert.doesNotMatch(read("next.config.mjs"),/deploymentId:\s*stamp/);
assert.match(read("app/version.json/route.js"),/Vercel-CDN-Cache-Control.*no-store/);
assert.match(read("components/BuildChecker.js"),/visibilitySerial/);
assert.match(read("components/BuildChecker.js"),/beforeFinal === watcher.serial\(\)/);
const clock=read("app/app/[companyId]/time/page.js");
assert.match(clock,/registerUpdateBlocker\("time-page"/);
for(const term of ["failedTap","punchAttemptRef.current","legacyDrainRef.current","entryProofRefs.current","waitingForServerClock","lateReasonValue","manualForm","vaultCount"])assert.ok(clock.includes(term));
const proof=read("components/EndShiftProof.js");
for(const term of ["cameraRequestRef.current","registerUpdateBlocker(updateOwner","hasPendingUploads()","recordingRef.current","videoUploadPromiseRef.current","photoUploadPromiseRef.current","noBookSavePromiseRef.current"])assert.ok(proof.includes(term));
pass("actual protected time, original-tap and proof capture hooks, stamped artifact and final no-await gate");
console.log(`WorkTeams update safety: ${groups} groups passed`);
