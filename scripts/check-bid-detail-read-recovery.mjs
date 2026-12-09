import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {readBidDetail, readBidApprovalToken} from "../lib/bid-detail-read.mjs";

function mock(data, failure={}) {
  const calls=[];
  return {calls,from(table){
    const c={table,filters:[]};
    const rows=()=> (data[table]||[]).filter(row=>c.filters.every(([key,value])=>row[key]===value));
    const q={select(fields,options){c.fields=fields;c.options=options;return q},eq(k,v){c.filters.push([k,v]);return q},order(){return q},
      async maybeSingle(){calls.push(c);return failure[table]?.(c,0)||{data:rows()[0]||null,error:null}},
      async range(start,end){calls.push({...c,start,end});return failure[table]?.(c,start)||{data:rows().slice(start,end+1),count:rows().length,error:null}}
    };return q;
  }};
}
const sample={bids:[{id:"b1",company_id:"a",approve_token:"existing",locations:{rate_area_id:"ra1"}},{id:"b2",company_id:"b"}],
 bid_items:[...Array.from({length:1201},(_,i)=>({id:"i"+i,bid_id:"b1",quantity:1,unit_price:2})),{id:"other",bid_id:"b2"}],
 walkthroughs:[{id:"w1",company_id:"a",bid_id:"b1"},{id:"w2",company_id:"b",bid_id:"b1"}],
 rate_areas:[{id:"ra1",company_id:"a",name:"Area A"}]};
const read=sb=>readBidDetail(sb,"a","b1");
test("all line items and only company-specific relationships are returned",async()=>{
 const sb=mock(sample);const r=await read(sb);
 assert.equal(r.items.length,1201);assert.equal(r.items.reduce((s,i)=>s+i.quantity*i.unit_price,0),2402);
 assert.deepEqual(r.walkthroughs.map(w=>w.id),["w1"]);assert.equal(r.rateAreaName,"Area A");
 assert.ok(sb.calls.filter(c=>c.table==="bid_items").length>4);
});
for(const table of Object.keys(sample))test(table+" failure refuses incomplete bid",async()=>{
 await assert.rejects(read(mock(sample,{[table]:()=>({error:{code:"42501"}})})));
});
test("not found is distinct from read error",async()=>{
 assert.equal(await read(mock({})),null);await assert.rejects(read(mock({},{bids:()=>({error:{}})})));
});
test("later page failure refuses partial totals",async()=>{
 await assert.rejects(read(mock(sample,{bid_items:(_,start)=>start?{data:[],count:1201}:null})));
});
test("approval link must be a successfully verified row, not a failed read",async()=>{
 assert.equal(await readBidApprovalToken(mock(sample),"a","b1"),"existing");
 assert.equal(await readBidApprovalToken(mock({bids:[{id:"b1",company_id:"a",approve_token:null}]}),"a","b1"),null);
 await assert.rejects(readBidApprovalToken(mock({}),"a","b1"));
 await assert.rejects(readBidApprovalToken(mock(sample,{bids:()=>({error:{}})}),"a","b1"));
 await assert.rejects(readBidApprovalToken(mock({bids:[{id:"b1",company_id:"a"}]}),"a","b1"));
});
test("page only exposes link creation after verified reads",()=>{
 const page=readFileSync("app/app/[companyId]/bids/[id]/page.js","utf8");
 assert.ok(page.includes('if (!await load()) return;'));
 assert.ok(page.includes('token = await readBidApprovalToken(supabase(), company.id, bidId)'));
 assert.ok(page.includes('if (readId !== request.current) return;'));
 assert.ok(page.includes('readState !== "ready" || !bid'));
 assert.ok(page.includes('No new link was created.'));
});
