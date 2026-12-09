import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {readWalkthroughAreas,missingAreaQuestionColumn} from "../lib/walkthrough-detail-read.mjs";
const areas=Array.from({length:1201},(_,i)=>({id:"a"+i,walkthrough_id:"w1",square_footage:2}));
function mock(rows=areas, failure){
 const calls=[];
 return {calls,from(table){
  const q={select(fields,options){calls.push({table,fields,options});return q},
   eq(key,value){assert.equal(key,"walkthrough_id");assert.equal(value,"w1");return q},
   order(){return q}, async range(start,end){return failure?.(start)||{data:rows.slice(start,end+1),count:rows.length,error:null}}};
  return q;
 }};
}
test("rooms complete beyond 1000 rows",async()=>{
 const r=await readWalkthroughAreas(mock(),"w1");
 assert.equal(r.length,1201);
 assert.equal(r.reduce((s,a)=>s+a.square_footage,0),2402);
});
test("genuinely empty room list remains valid",async()=>assert.deepEqual(await readWalkthroughAreas(mock([]),"w1"),[]));
test("failed or incomplete later reads reject",async()=>{
 await assert.rejects(readWalkthroughAreas(mock(areas,start=>start?{data:[],count:1201}:null),"w1"));
 await assert.rejects(readWalkthroughAreas(mock(areas,()=>({error:{code:"42501"}})),"w1"));
 await assert.rejects(readWalkthroughAreas(mock(areas,start=>start?{data:[],count:1000}:null),"w1"));
});
test("duplicate or foreign rooms reject",async()=>{
 await assert.rejects(readWalkthroughAreas(mock([areas[0],areas[0]]),"w1"));
 await assert.rejects(readWalkthroughAreas(mock([{...areas[0],walkthrough_id:"other"}]),"w1"));
});
test("only a specifically missing question column permits legacy mode",()=>{
 assert.equal(missingAreaQuestionColumn({code:"42703",message:"column floor_type does not exist"}),true);
 assert.equal(missingAreaQuestionColumn({code:"PGRST204",message:"Could not find the 'floor_type' column"}),true);
 assert.equal(missingAreaQuestionColumn({code:"42501",message:"floor_type denied"}),false);
 assert.equal(missingAreaQuestionColumn({code:"42703",message:"other column missing"}),false);
});
test("detail UI does not offer scope or conversion until complete",()=>{
 const s=readFileSync("app/app/[companyId]/walkthroughs/[id]/page.js","utf8");
 assert.ok(s.includes('readState !== "ready" || !walkthrough'));
 assert.ok(s.includes('readWalkthroughAreas(sb, wid)'));
 assert.ok(s.includes('if (bidError || !b || b.id !== data.bid_id)'));
 assert.ok(s.includes('onClick={load}'));
});
