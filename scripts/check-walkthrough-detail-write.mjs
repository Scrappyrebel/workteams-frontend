import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {appointmentIso,confirmWalkthroughDetails} from "../lib/walkthrough-detail-write.mjs";
const src=readFileSync(new URL("../app/app/[companyId]/walkthroughs/[id]/page.js",import.meta.url),"utf8");
const block=src.slice(src.indexOf("  async function saveDetails("),src.indexOf("  async function addPhotos("));
function fixture({problem,scope="scope",appt="2026-12-28T09:30",stale=false}={}){
 let writes=[],pending=[],alerts=[],closed=[],record={id:"walk",company_id:"co",notes:"old",name:"old"};
 const currentAreaKey={current:"scope"},detailsParent={current:scope},areaRequest={current:1};
 const sb={from(table){assert.equal(table,"walkthroughs");let patch,filters=[],columns;
  const q={update(v){patch=v;return q},eq(k,v){filters.push([k,v]);return q},select(c){columns=c;return q},async single(){
   assert.deepEqual(filters,[["id","walk"],["company_id","co"]]);
   assert.equal(columns,["id","company_id",...Object.keys(patch)].join(","));
   writes.push(patch);
   if(stale)currentAreaKey.current="new";
   const data={id:"walk",company_id:"co",...patch};
   if(problem==="missing")return {data:null,error:null};
   if(problem==="foreign")return {data:{...data,company_id:"other"},error:null};
   if(problem==="mismatch")return {data:{...data,...Object.fromEntries(Object.keys(patch).map(k=>[k,"different"]))},error:null};
   if(problem==="error")return {data:null,error:{message:"error"}};
   if(problem==="throws")throw Error("error");
   return {data,error:null};
  }};return q;
 }};
 const bind={appointmentIso,confirmWalkthroughDetails,detailsBusy:{current:null},detailsParent,loading:false,company:{id:"co"},isManager:true,allowed:true,areaKey:"scope",areaRequest,currentAreaKey,walkthrough:record,wid:"walk",supabase:()=>sb,setWalkthrough:fn=>record=fn(record),isMissingSchemaError:()=>false,setWtQReady:()=>{},alert:x=>alerts.push(x),wtForm:{name:" Lobby ",notes:" note "},setSavingWt:v=>pending.push(v),setEditingWt:v=>closed.push(v),setSavingIntake:v=>pending.push(v),setSavingAnswers:v=>pending.push(v),intakeForm:{business_name:"Sample"},apptForm:{scheduled_at:appt,meet_contact:" Person ",entry_notes:" Door "},answersForm:{leave_check:true},pruneAnswers:v=>v};
 const h=new Function(...Object.keys(bind),block+"\nreturn {saveHeader,saveIntake,saveAnswers};")(...Object.values(bind));
 return {h,writes,pending,alerts,closed,read:()=>record};
}
test("appointment input blank, valid local time, malformed calendar",()=>{
 assert.equal(appointmentIso(""),null);assert.equal(appointmentIso("2026-12-28T09:30"),new Date("2026-12-28T09:30").toISOString());
 for(const t of ["2026-02-30T09:30","2026-12-28T25:00","bad"])assert.throws(()=>appointmentIso(t));
});
for(const [method,expected] of Object.entries({saveHeader:{name:"Lobby",notes:"note"},saveIntake:{intake:{business_name:"Sample"},scheduled_at:new Date("2026-12-28T09:30").toISOString(),meet_contact:"Person",entry_notes:"Door"},saveAnswers:{answers:{leave_check:true}}})){
 test(method+" confirms scoped values before saved display",async()=>{const f=fixture();await f.h[method]();assert.deepEqual(f.writes,[expected]);assert.deepEqual(f.pending,[true,false]);assert.equal(f.alerts.length,0);for(const [k,v] of Object.entries(expected))assert.deepEqual(f.read()[k],v);});
 for(const problem of ["missing","foreign","mismatch","error","throws"]) test(method+" unconfirmed "+problem+" does not mark saved",async()=>{const f=fixture({problem});await f.h[method]();assert.equal(f.writes.length,1);assert.equal(f.alerts.length,1);assert.equal(f.read().name,"old");assert.deepEqual(f.closed,[]);assert.deepEqual(f.pending,[true,false]);});
}
test("invalid prospect appointment sends no write",async()=>{const f=fixture({appt:"2026-02-30T09:30"});await f.h.saveIntake();assert.equal(f.writes.length,0);assert.equal(f.alerts.length,1);});
test("unverified parent cannot save",async()=>{const f=fixture({scope:null});await f.h.saveAnswers();assert.equal(f.writes.length,0);assert.equal(f.alerts.length,1);});
test("immediate double submit saves only once",async()=>{const f=fixture();await Promise.all([f.h.saveHeader(),f.h.saveHeader()]);assert.equal(f.writes.length,1);assert.deepEqual(f.closed,[false]);});
test("stale completion never changes record or editor",async()=>{const f=fixture({stale:true});await f.h.saveHeader();assert.equal(f.writes.length,1);assert.equal(f.read().name,"old");assert.deepEqual(f.closed,[]);});
