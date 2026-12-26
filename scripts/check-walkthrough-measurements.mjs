import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { saveWalkthroughArea } from "../lib/walkthrough-area-write.mjs";
import { areaMeasurementPayload, measuredAreaPreview, useManualAreaOnEdit } from "../lib/walkthrough-measurements.mjs";

const PAGE = "app/app/[companyId]/walkthroughs/[id]/page.js";
const base = { area_name:"Lobby", length_ft:"20", width_ft:"12.5", square_footage:"999", notes:"", toilets_count:"2", urinals_count:"0", sinks_count:"", floor_type:"Tile" };
const payload = (change={},manual=false,fixtures=true) => areaMeasurementPayload({...base,...change},manual,fixtures);
test("computed footage never uses stale cached or typed total",()=>assert.deepEqual(payload(),{length_ft:20,width_ft:12.5,square_footage:250,toilets_count:2,urinals_count:null,sinks_count:null}));
test("no measurements still permitted and migration-free payload omits fixture fields",()=>assert.deepEqual(payload({length_ft:"",width_ft:""},false,false),{length_ft:null,width_ft:null,square_footage:0}));
test("manual odd-shaped footage accepts grouping and retains optional dimensions",()=>assert.deepEqual(payload({width_ft:"",square_footage:"1,250.5"},true,false),{length_ft:20,width_ft:null,square_footage:1250.5}));
test("edit preserves stored manual measurements, even with both dimensions",()=>{
 assert.equal(useManualAreaOnEdit({length_ft:20,width_ft:12.5,square_footage:240}),true);
 assert.equal(useManualAreaOnEdit({length_ft:20,width_ft:12.5,square_footage:250}),false);
 assert.equal(payload({square_footage:"240"},true).square_footage,240);
});
test("cleared/invalid dimensions clear preview, decimal computed preview works",()=>{
 assert.equal(measuredAreaPreview("20",""),"");
 assert.equal(measuredAreaPreview("20ft","2"),"");
 assert.equal(measuredAreaPreview(".5","2"),"1");
 assert.equal(measuredAreaPreview("7.25","4.5"),"32.63");
});
for (const value of ["12ft","-2","1e3","NaN","Infinity","1,23","0x10","1.2.3"]) test("reject malformed measurement "+value,()=>assert.throws(()=>payload({length_ft:value})));
for (const value of ["2.5","-1","3sinks","2147483648"]) test("reject invalid fixture count "+value,()=>assert.throws(()=>payload({toilets_count:value})));
test("incomplete computed dimensions refuse save",()=>assert.throws(()=>payload({width_ft:""})));
test("invalid manual sqft refuses save",()=>assert.throws(()=>payload({square_footage:"100sqft"},true)));
test("oversized computed area refuses save",()=>assert.throws(()=>payload({length_ft:"1000000000",width_ft:"1000000000"})));

const source=readFileSync(PAGE,"utf8");
const saveSource=source.slice(source.indexOf("  async function saveArea("),source.indexOf("  async function removeArea("));
function simulate({form=base,manualSqft=false,areaQReady=true,areaReady=true,editing=null,receiptProblem=null,refreshProblem=false,stale=false}={}){
 const writes=[], alerts=[], saving=[], lifecycle=[], readStates=[];
 let returned;
 const parent="fake";
 const areas=[{id:editing || "prior",walkthrough_id:parent}];
 const currentAreaKey={current:"scope"},areaRequest={current:1};
 const sb={from(table){assert.equal(table,"walkthrough_areas");let row,kind,filters=[];
  const q={insert(v){row=v;kind="insert";return q},update(v){row=v;kind="update";return q},eq(k,v){filters.push([k,v]);return q},
   select(c){assert.equal(c,"*");return q},
   async single(){
    if(kind==="update")assert.deepEqual(filters,[["id",editing],["walkthrough_id",parent]]);
    else assert.equal(row.walkthrough_id,parent);
    writes.push({op:kind,id:kind==="update"?editing:undefined,row});
    returned={...row,id:editing||"new-area",walkthrough_id:parent};
    if(stale)currentAreaKey.current="different-scope";
    if(receiptProblem==="throws")throw Error("response failed");
    if(receiptProblem==="missing")return {data:null,error:null};
    if(receiptProblem==="foreign")return {data:{...returned,walkthrough_id:"wrong"},error:null};
    if(receiptProblem==="different")return {data:{...returned,square_footage:12},error:null};
    if(receiptProblem==="error")return {data:null,error:{message:"failed"}};
    return {data:returned,error:null};
   }
  };return q;
 }};
 const bindings={form,manualSqft,areaQReady,areaReady,editing,areaMeasurementPayload,checked:["Wipe"],areaAnswers:{},pruneAnswers:v=>v,
 setSaving:v=>saving.push(v),alert:v=>alerts.push(v),supabase:()=>sb,wid:parent,areas,
 cancelEdit:()=>lifecycle.push("cancel"),readWalkthroughAreas:async()=>{lifecycle.push("refresh areas");if(refreshProblem)throw Error("refresh");return [returned]},
 saveWalkthroughArea,areaSaveInFlight:{current:false},loading:false,company:{id:"company"},allowed:true,isManager:true,
 walkthrough:{id:parent,company_id:"company"},currentAreaKey,areaKey:"scope",areaRequest,setAreaRead:v=>readStates.push(v)};
 const save=new Function(...Object.keys(bindings),saveSource+"\nreturn saveArea;")(...Object.values(bindings));
 return {save:()=>save({preventDefault(){}}),writes,alerts,saving,lifecycle,readStates};
}
test("actual save handler rejects malformed number without any write",async()=>{
 const f=simulate({form:{...base,length_ft:"20ft"}});await f.save();
 assert.deepEqual(f.writes,[]);assert.equal(f.alerts.length,1);assert.deepEqual(f.saving,[]);assert.deepEqual(f.lifecycle,[]);
});
test("actual save handler calculates current rectangle before insert",async()=>{
 const f=simulate();await f.save();assert.equal(f.writes.length,1);assert.equal(f.writes[0].row.square_footage,250);assert.equal(f.writes[0].row.walkthrough_id,"fake");assert.equal(f.writes[0].row.sort_order,1);assert.deepEqual(f.saving,[true,false]);
});
test("actual save handler preserves explicit manual footage on edit",async()=>{
 const f=simulate({editing:"area-1",manualSqft:true,form:{...base,square_footage:"240"}});await f.save();assert.equal(f.writes[0].row.square_footage,240);assert.equal(f.writes[0].id,"area-1");
});
test("actual save handler omits migration-dependent columns when unavailable",async()=>{
 const f=simulate({areaQReady:false});await f.save();assert.ok(!("toilets_count" in f.writes[0].row));assert.ok(!("details" in f.writes[0].row));
});
test("existing complete area guard still refuses write before validation",async()=>{
 const f=simulate({areaReady:false});await f.save();assert.deepEqual(f.writes,[]);assert.deepEqual(f.alerts,[]);
});
test("actual inputs use cleared preview and explicit manual mode",()=>{
 assert.match(source,/square_footage: measuredAreaPreview\(v, form.width_ft\)/);
 assert.match(source,/square_footage: measuredAreaPreview\(form.length_ft, v\)/);
 assert.match(source,/setManualSqft\(useManualAreaOnEdit\(a\)\)/);
 assert.match(source,/\{displayedSqft\}/);
});

for(const problem of ["missing","foreign","different","error","throws"]) test("actual save refuses "+problem+" receipt and retains form",async()=>{
 const f=simulate({receiptProblem:problem});await f.save();
 assert.equal(f.writes.length,1);assert.deepEqual(f.lifecycle,[]);assert.equal(f.readStates.at(-1).status,"error");assert.equal(f.alerts.length,1);assert.deepEqual(f.saving,[true,false]);
});
test("actual save confirmed area refresh preserves other forms",async()=>{
 const f=simulate();await f.save();
 assert.deepEqual(f.lifecycle,["cancel","refresh areas"]);assert.equal(f.readStates.at(-1).status,"ready");assert.equal(f.alerts.length,0);
});
test("actual save confirmed but refresh failed is shown as such",async()=>{
 const f=simulate({refreshProblem:true});await f.save();
 assert.deepEqual(f.lifecycle,["cancel","refresh areas"]);assert.equal(f.readStates.at(-1).status,"error");assert.match(f.alerts[0],/Area saved, but/);
});
test("actual save stale identity never clears current form or repaints area list",async()=>{
 const f=simulate({stale:true});await f.save();assert.deepEqual(f.lifecycle,[]);assert.deepEqual(f.readStates,[]);assert.deepEqual(f.alerts,[]);assert.deepEqual(f.saving,[true]);
});
test("actual save immediate double-submit issues one write only",async()=>{
 const f=simulate();await Promise.all([f.save(),f.save()]);assert.equal(f.writes.length,1);
});
test("area save does not reload unrelated answers and retains original area guard",()=>{
 assert.match(saveSource,/if \(!areaReady\) return;/);assert.ok(!saveSource.includes("load();"));assert.match(source,/fieldset disabled=\{saving\}/);
});
