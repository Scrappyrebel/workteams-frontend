import test from "node:test";
import assert from "node:assert/strict";
import { readWalkthroughList } from "../lib/walkthrough-read.mjs";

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
  walkthroughs:[{id:"w1",company_id:"a"},{id:"w2",company_id:"b"}],
  walkthrough_areas:Array.from({length:1201},(_,i)=>({id:"area"+i,walkthrough_id:"w1",square_footage:2})),
  locations:[{id:"l1",company_id:"a"},{id:"l2",company_id:"b"}],
  bids:[{id:"b1",company_id:"a",status:"draft"},{id:"b2",company_id:"a",status:"sent"},{id:"b3",company_id:"b",status:"draft"}]
};
const read = sb=>readWalkthroughList(sb,"a","full","legacy");

test("company scopes, draft bid filter, and more than 1,000 areas are complete",async()=>{
  const sb=mock(sample);const result=await read(sb);
  assert.deepEqual(result.walkthroughs.map(r=>[r.id,r.count,r.sqft]),[["w1",1201,2402]]);
  assert.deepEqual(result.locations.map(r=>r.id),["l1"]);
  assert.deepEqual(result.draftBids.map(r=>r.id),["b1"]);
  assert.ok(sb.calls.every(c=>c.options.count==="exact"));
  assert.ok(sb.calls.filter(c=>c.table==="walkthrough_areas").length>4);
});
for(const table of Object.keys(sample)) test(table+" failure never returns an empty successful list",async()=>{
  await assert.rejects(read(mock(sample,{[table]:()=>({error:{code:"57014"},data:null})})),/could not be loaded/);
});
test("only optional-column failure permits legacy read",async()=>{
  const sb=mock(sample,{walkthroughs:c=>c.fields==="full"?{error:{code:"PGRST204"}}:null});
  assert.equal((await read(sb)).qReady,false);
  const denied=mock(sample,{walkthroughs:()=>({error:{code:"42501"}})});
  await assert.rejects(read(denied));assert.equal(denied.calls.length,1);
});
test("failure on later area page refuses false zero or partial footage",async()=>{
  await assert.rejects(read(mock(sample,{walkthrough_areas:(_,start)=>start>0?{data:[],count:1201}:null})),/incomplete data/);
});
test("true empty data remains a successful empty list",async()=>{
  const r=await read(mock({}));assert.deepEqual(r.walkthroughs,[]);assert.equal(r.qReady,true);
});
