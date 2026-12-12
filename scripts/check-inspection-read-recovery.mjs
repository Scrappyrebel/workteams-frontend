import test from "node:test";
import assert from "node:assert/strict";
import { readInspectionHistory } from "../lib/inspection-read.mjs";

function mock(data, failure = {}) {
  const calls = [];
  return { calls, from(table) {
    const call = {table, filters:[], orders:[]};
    const q = {
      select(fields, options) { call.fields=fields; call.options=options; return q; },
      eq(key,value) {call.filters.push([key,value]);return q;},
      in(key,value) {call.filters.push([key,value]);return q;},
      order(key) {call.orders.push(key);return q;},
      async range(start,end) {
        calls.push({...call,start,end});
        const err = failure[table]?.(call,start);
        if (err) return err;
        const rows = (data[table] || []).filter(row=>call.filters.every(([key,v])=>Array.isArray(v)?v.includes(row[key]):row[key]===v));
        return {data:rows.slice(start,end+1),count:rows.length,error:null};
      }
    };return q;
  }};
}
const sample = {
  inspections:[{id:"i1",company_id:"a",inspector_id:"p1"},{id:"i2",company_id:"b",inspector_id:"p2"}],
  inspection_items:[...Array.from({length:1201},(_,i)=>({id:"s"+i,inspection_id:"i1"})),{id:"s-other",inspection_id:"i2"}],
  inspection_checklist_results:[...Array.from({length:1100},(_,i)=>({id:"r"+i,inspection_id:"i1",outcome:i%2?"issue":"pass"})),{id:"r-other",inspection_id:"i2",outcome:"issue"}],
  locations:[{id:"l1",company_id:"a"},{id:"l2",company_id:"b"}],
  team_directory:[{id:"p1",company_id:"a",display_name:"Inspector A"},{id:"p2",company_id:"b",display_name:"Inspector B"}],
  inspection_checklist_templates:[{id:"t1",company_id:"a"},{id:"t2",company_id:"b"}],
};
const read = sb=>readInspectionHistory(sb,"a");
test("all section and checklist pages are counted, scoped to the inspection company",async()=>{
  const sb=mock(sample);const r=await read(sb);
  assert.deepEqual(r.inspections.map(i=>[i.id,i.section_count,i.inspector_name]),[["i1",1201,"Inspector A"]]);
  assert.deepEqual(r.resultCounts,{i1:{resulted:1100,issues:550}});
  assert.deepEqual(r.locations.map(x=>x.id),["l1"]);
  assert.deepEqual(r.templates.rows.map(x=>x.id),["t1"]);
  assert.equal(r.resultStatus,"ready");
  assert.ok(sb.calls.every(c=>c.options.count==="exact"));
  assert.ok(sb.calls.filter(c=>c.table==="inspection_items").every(c=>c.filters.some(([k,v])=>k==="inspection_id"&&v.join()==="i1")));
  assert.ok(sb.calls.filter(c=>c.table==="team_directory").every(c=>c.filters.some(([k,v])=>k==="company_id"&&v==="a")));
});
for(const table of ["inspections","locations","inspection_items","team_directory"]) test(table+" failure does not produce false empty history",async()=>{
  await assert.rejects(read(mock(sample,{[table]:()=>({error:{code:"42501"}})})),/could not be loaded/);
});
for(const table of ["inspection_checklist_templates","inspection_checklist_results"]) test(table+" distinguishes genuine absent schema from denial",async()=>{
  const status=r=>table.endsWith("templates")?r.templates.status:r.resultStatus;
  assert.equal(status(await read(mock(sample,{[table]:()=>({error:{code:"42P01"}})}))),"unavailable");
  assert.equal(status(await read(mock(sample,{[table]:()=>({error:{code:"42501"}})}))),"error");
});
test("a missing later page rejects instead of reporting partial sections",async()=>{
  await assert.rejects(read(mock(sample,{inspection_items:(_,start)=>start>0?{data:[],count:1201}:null})),/incomplete data/);
});
test("a missing later result page has explicit error and no partial counts",async()=>{
  const r=await read(mock(sample,{inspection_checklist_results:(_,start)=>start>0?{data:[],count:1100}:null}));
  assert.equal(r.resultStatus,"error");assert.deepEqual(r.resultCounts,{});
});
test("genuinely empty history is ready",async()=>{
  const r=await read(mock({}));assert.deepEqual(r.inspections,[]);assert.equal(r.resultStatus,"ready");
});
