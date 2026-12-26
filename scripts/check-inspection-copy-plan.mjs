import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readInspectionCopyPlan } from "../lib/inspection-read.mjs";
const page = readFileSync("app/app/[companyId]/inspections/page.js","utf8");
function provider({count=521,cap=100,adjust=()=>null}={}) {
 const calls=[];const sections=Array.from({length:count},(_,i)=>({id:String(i).padStart(5,"0"),inspection_id:"i1",section_name:"Room "+i,sort_order:i}));
 return {calls,from(table){
  const call={table,filters:[],orders:[]};
  const q={select(fields,options){call.fields=fields;call.options=options;return q;},eq(k,v){call.filters.push([k,v]);return q;},order(k){call.orders.push(k);return q;},async range(start,end){
   calls.push({...call,start,end});const override=adjust(call,start,calls,sections);
   if(override)return override;
   if(table==="inspections")return {data:[{id:"i1",company_id:"c1"}],count:1};
   return {data:sections.slice(start,Math.min(end+1,start+cap)),count:sections.length};
  }};return q;
 }};
}
test("reads all sections with capped pages and stable ordered IDs; names only",async()=>{
 const sb=provider();const rows=await readInspectionCopyPlan(sb,"c1","i1",521);
 assert.equal(rows.length,521);assert.deepEqual(rows[520],{name:"Room 520",focus:[],lookFor:""});
 const parents=sb.calls.filter(c=>c.table==="inspections");assert.equal(parents.length,2);
 for(const p of parents)assert.deepEqual(p.filters,[["company_id","c1"],["id","i1"]]);
 for(const c of sb.calls.filter(c=>c.table==="inspection_items")){
  assert.deepEqual(c.filters,[["inspection_id","i1"]]);assert.deepEqual(c.orders,["sort_order","id"]);assert.equal(c.options.count,"exact");assert.equal(c.fields,"id, inspection_id, section_name, sort_order");
 }
});
test("confirmed empty prior inspection is valid",async()=>assert.deepEqual(await readInspectionCopyPlan(provider({count:0}),"c1","i1",0),[]));
for(const [label,patch] of [
 ["wrong parent",({table})=>table==="inspections"?{data:[{id:"i1",company_id:"other"}],count:1}:null],
 ["parent vanished after read",({table},_,calls)=>table==="inspections"&&calls.length>1?{data:[],count:0}:null],
 ["wrong returned ID",({table})=>table==="inspections"?{data:[{id:"other",company_id:"c1"}],count:1}:null],
 ["missing parent",({table})=>table==="inspections"?{data:[],count:0}:null],
 ["parent error",({table})=>table==="inspections"?{error:{code:"42501"}}:null],
 ["first page failure",({table})=>table==="inspection_items"?{error:{code:"42501"}}:null],
 ["later page missing",({table},start)=>table==="inspection_items"&&start>0?{data:[],count:521}:null],
 ["unstable count",({table},start)=>table==="inspection_items"&&start>0?{data:[],count:520}:null],
 ["duplicate ID",({table},start,_,rows)=>table==="inspection_items"&&start>0?{data:[rows[0]],count:521}:null],
 ["different inspection",({table},start,_,rows)=>table==="inspection_items"&&start===0?{data:[{...rows[0],inspection_id:"other"},...rows.slice(1,100)],count:521}:null],
 ["empty label",({table},start,_,rows)=>table==="inspection_items"&&start===0?{data:[{...rows[0],section_name:" "},...rows.slice(1,100)],count:521}:null],
 ["invalid order",({table},start,_,rows)=>table==="inspection_items"&&start===0?{data:[{...rows[0],sort_order:null},...rows.slice(1,100)],count:521}:null],
 ["changed section between passes",({table},start,calls,rows)=>table==="inspection_items"&&start===0&&calls.filter(c=>c.table==="inspection_items"&&c.start===0).length>1?{data:[{...rows[0],section_name:"Changed"},...rows.slice(1,100)],count:521}:null],
]) test("rejects "+label,async()=>await assert.rejects(readInspectionCopyPlan(provider({adjust:patch}),"c1","i1",521)));
test("rejects history count mismatch instead of copying changed plan",async()=>await assert.rejects(readInspectionCopyPlan(provider({count:5}),"c1","i1",4)));
for(const args of [["","i1",1],["c1","",1],["c1","i1",-1],["c1","i1",NaN]]) test("invalid selection "+String(args),async()=>{
 const sb=provider();await assert.rejects(readInspectionCopyPlan(sb,...args));assert.equal(sb.calls.length,0);
});
function controller({copySelected=true,copyReady=true,clock=true,startFrom="copy:i1",copyPlan={sections:[{name:"A",focus:[],lookFor:""}]}}={}) {
 let inserts=0;let applied;
 const s=page.slice(page.indexOf("  async function startInspection()"),page.indexOf("  // Move the plan"));
 const ctx={copySelected,copyReady,copyPlan,startFrom,clockedIn:clock,requireClockedIn:v=>v,locationId:"loc",alert:()=>{},setSaving:()=>{},supabase:()=>({from(table){assert.equal(table,"inspections");return {insert(row){inserts++;assert.equal(row.company_id,"c1");return {select(){return {single:async()=>({data:{id:"new"}})};}};}};}}),company:{id:"c1"},member:{id:"actor"},inspDate:"2026-12-26",overallNotes:"",starterById:()=>({name:"Starter",sections:[{name:"Starter room"}]}),templates:[],templateId:"",setActiveTemplate:()=>{},setActiveId:()=>{},setSections:()=>{},setPlan:v=>{applied=v;},setPlanPos:()=>{},setNewSection:()=>{},emptySection:{}};
 const run=new Function(...Object.keys(ctx),s+";return startInspection;")(...Object.values(ctx));
 return {run,state:()=>({inserts,applied})};
}
test("unverified selected plan cannot create an inspection",async()=>{const c=controller({copyReady:false});await c.run();assert.equal(c.state().inserts,0);});
test("clock gate independently remains mandatory",async()=>{const c=controller({clock:false});await c.run();assert.equal(c.state().inserts,0);});
test("verified plan creates one ordinary inspection and applies confirmed names",async()=>{const c=controller();await c.run();assert.equal(c.state().inserts,1);assert.deepEqual(c.state().applied.sections,[{name:"A",focus:[],lookFor:""}]);});
test("blank and starter original flows still work",async()=>{for(const sel of ["blank","starter:s"]){const c=controller({copySelected:false,startFrom:sel});await c.run();assert.equal(c.state().inserts,1);if(sel==="blank")assert.equal(c.state().applied,null);else assert.equal(c.state().applied.sections[0].name,"Starter room");}});
test("selection guards tie plan to selected source and current history generation",()=>{
 for(const needle of ['copyPlan?.selection === startFrom','copyPlan.generation === request.current','copyPlan.status === "ready"','current && request.current === generation','return () => { current = false; }','setCopyPlan(null);','onClick={load} style={smallGhost}','disabled={saving || tplSaving || !copyReady}'])assert.ok(page.includes(needle),needle);
});
