import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readInspectionRelatedRows, readInspectionNames } from "../lib/inspection-related-read.mjs";
const records=Array.from({length:1201},(_,i)=>({id:String(i),display_name:"Member "+i}));
const query=(rows,transform=x=>x)=>()=>({range:async(start,end)=>transform({data:rows.slice(start,Math.min(end+1,start+100)),count:rows.length},start)});
test("reads all rows under a smaller server cap",async()=>{
  assert.deepEqual(await readInspectionRelatedRows(query(records)),records);
});
test("a verified empty collection is empty",async()=>{
  assert.deepEqual(await readInspectionRelatedRows(query([])),[]);
});
test("denial, loss of count, shifting count, duplicate, short page and wrong records fail closed",async()=>{
  for(const fail of [
    (r,s)=>s?{error:{message:"denied"}}:r,
    (r,s)=>s?{...r,count:null}:r,
    (r,s)=>s?{...r,count:r.count+1}:r,
    (r,s)=>s?{...r,data:[records[0],...r.data.slice(1)]}:r,
    (r,s)=>s?{...r,data:[]}:r,
    (r,s)=>s?{...r,data:[{id:"unexpected"}]}:r,
  ]) await assert.rejects(readInspectionRelatedRows(query(records,fail),r=>r.id!=="unexpected"));
});
test("names are read in company scoped batches",async()=>{
  const seen=[];
  const sb={from(table){assert.equal(table,"team_directory");let chosen;
    return {select(){return this},eq(k,v){assert.equal(k,"company_id");assert.equal(v,"company-a");return this},in(k,ids){assert.equal(k,"id");assert.ok(ids.length<=100);seen.push(ids);chosen=records.filter(r=>ids.includes(r.id));return this},order(){return this},range(a,b){return Promise.resolve({data:chosen.slice(a,b+1),count:chosen.length})}};
  }};
  const names=await readInspectionNames(sb,"company-a",[...records.map(r=>r.id),"0",null]);
  assert.equal(Object.keys(names).length,1201);assert.equal(seen.length,13);
});
test("page distinguishes unavailable reads and gates the existing follow-up action",()=>{
  const page=readFileSync("app/app/[companyId]/inspections/[id]/page.js","utf8");
  for(const needle of ["relatedStatus.orders !== \"ready\"","relatedStatus.members !== \"ready\"","relatedRequest.current !== request","Retry related records","Assigned — name unavailable","company?.id, params.id, member?.id, member?.role","Retry inspection"]) assert.ok(page.includes(needle),needle);
});
