import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {validateWorkOrderCreate} from "../lib/work-order-write.mjs";
const source=readFileSync(new URL("../app/app/[companyId]/inspections/[id]/page.js",import.meta.url),"utf8");
const fn=source.slice(source.indexOf("  async function createFollowUpWorkOrder"),source.indexOf("  async function updatePortalPublication"));
function fixture({problem,stale=false,clockedIn=true,createdId=null,woDueDate="2026-12-28",woAssignedTo="member",woDescription="Clean the entry",orders="ready"}={}){
 const writes=[],alerts=[],notes=[],ready=[],links=[],pending=[];let loaded=0;
 const relatedRequest={current:1},followUpPending={current:false};
 const sb={auth:{getSession:async()=>({data:{session:{access_token:"fixture"}}})},from(table){assert.equal(table,"work_orders");let payload;const q={insert(v){payload=v;writes.push(v);return q},select(v){assert.ok(v.includes("company_id"));return q},async single(){
  if(stale)relatedRequest.current++;
  if(problem==="throw")throw Error("network");
  if(problem==="error")return {error:{message:"error"},data:null};
  if(problem==="empty")return {data:null,error:null};
  return {data:{id:"order",...payload,...(problem==="wrong"?{company_id:"different"}:{})},error:null};
 }};return q;}};
 const bind={woCreatedId:createdId,woDueDate,woAssignedTo,woDescription,woPriority:"normal",woTitle:"Follow-up",followUpPending,isManager:true,allowed:true,loading:false,company:{id:"co"},inspection:{id:"insp",company_id:"co",location_id:"site"},inspectionId:"insp",relatedStatus:{orders,members:"ready"},teamMembers:[{id:"member"}],requireClockedIn:v=>v,clockedIn,validateWorkOrderCreate,relatedRequest,setWoBusy:v=>pending.push(v),setWoError:v=>alerts.push(v),setWoCreatedId:v=>links.push(v),setRelatedStatus:fn=>ready.push(fn({orders:"ready"})),supabase:()=>sb,fetch:async(url,opts)=>notes.push(JSON.parse(opts.body)),load:()=>loaded++};
 const run=new Function(...Object.keys(bind),fn+"\nreturn createFollowUpWorkOrder;")(...Object.values(bind));
 return {run:()=>run({preventDefault(){}}),writes,alerts,notes,ready,links,pending,loaded:()=>loaded};
}
test("actual inspection follow-up saves matching scoped order and existing notification",async()=>{
 const f=fixture();await f.run();assert.equal(f.writes.length,1);assert.deepEqual(f.writes[0],{company_id:"co",title:"Follow-up",description:"Clean the entry\nInspection record: insp",location_id:"site",priority:"normal",assigned_to:"member",due_date:"2026-12-28",status:"open",source:"inspection"});assert.deepEqual(f.notes,[{work_order_id:"order",event:"assigned"}]);assert.deepEqual(f.links,[null,"order"]);assert.equal(f.loaded(),1);
});
test("existing source marker is not doubled",async()=>{const f=fixture({woDescription:"Entry\nInspection record: insp"});await f.run();assert.equal(f.writes[0].description,"Entry\nInspection record: insp");});
for(const problem of ["throw","error","empty","wrong"])test("unconfirmed "+problem+" receipt does not notify or confirm",async()=>{const f=fixture({problem});await f.run();assert.deepEqual(f.notes,[]);assert.deepEqual(f.links,[null]);assert.equal(f.ready.at(-1).orders,"error");assert.equal(f.loaded(),0);assert.deepEqual(f.pending,[true,false]);});
for(const opts of [{clockedIn:false},{createdId:"existing"},{woDueDate:"2026-02-30"},{woAssignedTo:"another"},{orders:"error"}])test("existing clock/manager, valid fields and ready list guard "+JSON.stringify(opts),async()=>{const f=fixture(opts);await f.run();assert.equal(f.writes.length,0);});
test("immediate double click only writes once",async()=>{const f=fixture();await Promise.all([f.run(),f.run()]);assert.equal(f.writes.length,1);});
test("stale completion never displays or notifies",async()=>{const f=fixture({stale:true});await f.run();assert.deepEqual(f.notes,[]);assert.deepEqual(f.links,[null]);assert.equal(f.loaded(),0);});
