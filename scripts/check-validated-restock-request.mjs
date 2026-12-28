import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import {restockPayload,restockQuantity,sendRestockRequest} from "../lib/validated-restock-request.mjs";

const form={supplyId:"s1",quantity:"1.25",neededBy:"2026-12-30",note:"  soap  ",urgency:"urgent"};
const item={id:"s1",company_id:"c1",name:"Soap"};
const payload=restockPayload(form,item,"c1","m1");
const result=(over={})=>({error:null,data:{...payload,id:"r1",status:"open",...over}});
function fake(responses) {
 const calls=[];
 return {calls,db:{from(table){assert.equal(table,"supply_restock_requests");return {insert(body){const call={body};calls.push(call);return {select(fields){call.fields=fields;return {single:async()=>{const r=responses.shift();if(r instanceof Error)throw r;return r;}}}}}}}}};
}
test("numeric validation retains actual fractions and exact zero padding",()=>{
 for(const [s,n] of [["1",1],["0.25",.25],["0001.2500",1.25],[".5",.5],["0.00000001",1e-8],[1e-8,1e-8],["9007199254740991",9007199254740991]])assert.equal(restockQuantity(s),n);
});
for(const invalid of ["","0","-1","1abc","NaN","Infinity","1e3","1,000","1.000000000000000001","9007199254740992",null,true])test("invalid quantity "+String(invalid),()=>assert.equal(restockQuantity(invalid),null));
test("payload preserves actor/company/supply, fractional quantity, urgency, date and note",()=>assert.deepEqual(payload,{company_id:"c1",supply_id:"s1",supply_name:"Soap",requested_by_member_id:"m1",quantity:1.25,needed_by:"2026-12-30",note:"soap",urgency:"urgent"}));
for(const [name,patch] of [["invalid date",{neededBy:"2026-02-30"}],["invalid urgency",{urgency:"other"}],["missing item",{supplyId:"wrong"}],["invalid note",{note:null}]])test(name,()=>assert.equal(restockPayload({...form,...patch},item,"c1","m1"),null));
test("bad scope and optional date/note",()=>{
 assert.equal(restockPayload(form,{...item,company_id:"c2"},"c1","m1"),null);
 assert.equal(restockPayload(form,item,"c1",null),null);
 const p=restockPayload({...form,neededBy:"",note:""} ,item,"c1","m1");assert.equal(p.needed_by,null);assert.equal(p.note,null);
});
test("confirmed request succeeds once",async()=>{
 const f=fake([result()]);assert.deepEqual(await sendRestockRequest(f.db,payload),{ok:true,legacy:false});assert.equal(f.calls.length,1);assert.match(f.calls[0].fields,/urgency/);
});
for(const [name,change] of [["company",{company_id:"c2"}],["item",{supply_id:"s2"}],["actor",{requested_by_member_id:"m2"}],["quantity",{quantity:"1.2"}],["date",{needed_by:null}],["urgency",{urgency:"low"}],["status",{status:"handled"}],["identity",{id:null}]])test("unconfirmed returned "+name,async()=>{
 const f=fake([result(change)]);assert.equal((await sendRestockRequest(f.db,payload)).ok,false);assert.equal(f.calls.length,1);
});
for(const [name,err] of [["permission mentions urgency",{code:"42501",message:"urgency denied"}],["other missing column",{code:"42703",message:"column other.urgency does not exist"}],["ambiguous transport",new Error("timeout")],["no result",null]])test(name+" does not resubmit",async()=>{
 const f=fake([err instanceof Error?err:err?{error:err,data:null}:err]);assert.equal((await sendRestockRequest(f.db,payload)).ok,false);assert.equal(f.calls.length,1);
});
const missing={error:{code:"PGRST204",message:"Could not find the 'urgency' column of 'supply_restock_requests' in the schema cache"},data:null};
test("legacy high urgency remains unsent and input retained",async()=>{
 const f=fake([missing]);assert.equal((await sendRestockRequest(f.db,payload)).ok,false);assert.equal(f.calls.length,1);
});
test("legacy low fallback exactly once, confirmed",async()=>{
 const p={...payload,urgency:"low"},f=fake([missing,result({urgency:undefined})]);
 assert.deepEqual(await sendRestockRequest(f.db,p),{ok:true,legacy:true});assert.equal(f.calls.length,2);assert.equal(Object.hasOwn(f.calls[1].body,"urgency"),false);assert.doesNotMatch(f.calls[1].fields,/urgency/);
});
test("legacy retry unclear still fails without extra request",async()=>{
 const f=fake([missing,{error:null,data:null}]);assert.equal((await sendRestockRequest(f.db,{...payload,urgency:"low"})).ok,false);assert.equal(f.calls.length,2);
});
const page=fs.readFileSync("app/app/[companyId]/supplies/page.js","utf8");
const source=page.slice(page.indexOf("  async function submitRequest(e)"),page.indexOf("  async function handleRequest"));
function harness(over={}) {
 const state={alerts:[],clears:0,loads:0,saving:false};
 const scope={current:0},inFlight={current:false};
 const ctx={requireClockedIn:()=>true,clockedIn:true,requestInFlight:inFlight,requestScopeVersion:scope,
  allowed:true,company:{id:"c1"},member:{id:"m1"},readState:"ready",invReady:true,inventoryLoading:false,
  requestForm:form,items:[item],restockPayload,sendRestockRequest,supabase:()=>fake([result()]).db,
  alert:msg=>state.alerts.push(msg),setRequestSaving:v=>state.saving=v,setRequestForm:()=>state.clears++,loadInventory:()=>state.loads++,...over};
 const call=new Function(...Object.keys(ctx),source+";return submitRequest;")(...Object.values(ctx));return {call:()=>call({preventDefault(){}}),scope,inFlight,state};
}
test("controller valid write clears only on confirmed result",async()=>{
 const h=harness();await h.call();assert.equal(h.state.clears,1);assert.equal(h.state.loads,1);assert.equal(h.state.saving,false);
});
test("controller blocks unready and malformed inputs before writing",async()=>{
 for(const over of [{readState:"failed"},{invReady:false},{inventoryLoading:true},{requestForm:{...form,quantity:"1oops"}},{requireClockedIn:()=>false}]){
  let n=0;const h=harness({...over,sendRestockRequest:async()=>{n++;return {ok:true}}});await h.call();assert.equal(n,0);assert.equal(h.state.clears,0);
 }
});
test("controller duplicate tap, failed write preserves inputs",async()=>{
 let finish,n=0;const h=harness({sendRestockRequest:()=>{n++;return new Promise(r=>finish=r)}});
 const first=h.call();await h.call();assert.equal(n,1);finish({ok:false,message:"uncertain"});await first;
 assert.equal(h.state.clears,0);assert.equal(h.state.loads,0);assert.equal(h.state.saving,false);assert.equal(h.state.alerts[0],"uncertain");
});
test("controller ignores stale observation after scope change",async()=>{
 let finish;const h=harness({sendRestockRequest:()=>new Promise(r=>finish=r)});
 const wait=h.call();h.scope.current++;finish({ok:true,legacy:false});await wait;assert.equal(h.state.clears,0);assert.equal(h.state.loads,0);assert.equal(h.state.saving,false);
});
test("page keeps existing clock gate and neighboring inventory actions",()=>{
 assert.match(source,/requireClockedIn\(clockedIn, "request a restock"\)/);assert.match(page,/function recordMovement/);assert.match(page,/function returnAssignment/);assert.match(page,/function handleRequest/);
 assert.match(page,/requestScopeVersion\.current\+\+/);assert.doesNotMatch(source,/parseFloat|\.insert\(/);
});
