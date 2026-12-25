import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";
import { bidItemStats } from "../lib/bid-list.mjs";
import { readInspectionRelatedRows as readCompleteRows } from "../lib/inspection-related-read.mjs";
const src=readFileSync("app/app/[companyId]/bids/page.js","utf8");
const loadCode=src.slice(src.indexOf("async function load()"),src.indexOf("  useEffect(",src.indexOf("async function load()")));
const modeCode=src.slice(src.indexOf("function modeTotal("),src.indexOf("const STATUS_LABELS"));
const records=Array.from({length:1051},(_,i)=>({id:"bid"+i,company_id:"org",status:"sent",pricing_mode:i===0||i===1050?"line_items":"hourly",hours:2,hourly_rate:3}));
const items=Array.from({length:1201},(_,i)=>({id:"item"+i,bid_id:"bid0",quantity:2,unit_price:3}));
const dataset={bids:[...records,{id:"other",company_id:"other"}],bid_items:[...items,{id:"older-item",bid_id:"bid1050",quantity:3,unit_price:5},{id:"other-item",bid_id:"other",quantity:100,unit_price:100}],locations:Array.from({length:1101},(_,i)=>({id:"loc"+i,company_id:"org",name:"Location "+i})),rate_areas:Array.from({length:1102},(_,i)=>({id:"rate"+i,company_id:"org",name:"Area "+i}))};
function harness({cap=1000,itemCap=cap,fault=()=>null,data=dataset}={}){
 const state={},calls=[],version={current:0};
 const sb={from(table){
  const c={table,filters:[],order:[],options:{},start:0,end:Infinity};
  const q={select(fields,opts={}){c.fields=fields;c.options=opts;return q},eq(key,v){c.filters.push([key,v]);return q},in(key,v){c.filters.push([key,v]);return q},order(key){c.order.push(key);return q},range(a,b){c.start=a;c.end=b;return q},
   then(resolve,reject){return Promise.resolve().then(()=>{
    calls.push({...c});const rows=(data[table]||[]).filter(r=>c.filters.every(([key,v])=>Array.isArray(v)?v.includes(r[key]):r[key]===v));const result={error:null,data:rows.slice(c.start,Math.min(c.end+1,c.start+(table==="bid_items"?itemCap:cap))),count:c.options.count==="exact"?rows.length:null};
    return fault(c,result)||result;
   }).then(resolve,reject)}};
  return q;
 }};
 const ctx={readCompleteRows,supabase:()=>sb,company:{id:"org"},version,bidItemStats,setListState:v=>state.status=v,setBids:v=>state.bids=v,setLocations:v=>state.locations=v,setRateAreas:v=>state.areas=v};
 vm.runInNewContext(modeCode+loadCode,ctx);
 return {load:ctx.load,state,calls,version};
}
test("actual bids load retrieves older bids, exact line totals, and all selectors",async()=>{
 const h=harness();await h.load();
 assert.equal(h.state.status,"ready");assert.equal(h.state.bids.length,1051);assert.equal(h.state.locations.length,1101);assert.equal(h.state.areas.length,1102);
 assert.equal(h.state.bids.find(b=>b.id==="bid0").total,7206);assert.equal(h.state.bids.find(b=>b.id==="bid0").item_count,1201);
 assert.equal(h.state.bids.find(b=>b.id==="bid1050").total,15);assert.equal(h.state.bids.find(b=>b.id==="bid1").total,6);
 assert.ok(h.calls.every(c=>c.options.count==="exact"&&c.order.at(-1)==="id"));
});
test("small line-item response cap does not silently stop with one row",async()=>{
 const small={...dataset,bids:records.slice(0,2),locations:[],rate_areas:[],bid_items:items.slice(0,7)};
 const h=harness({data:small,itemCap:1});await h.load();
 assert.equal(h.state.status,"ready");assert.equal(h.state.bids[0].item_count,7);assert.equal(h.state.bids[0].total,42);
});
for(const [label,fault] of [
 ["later bid page empty",(c,r)=>c.table==="bids"&&c.start>0?{...r,data:[]}:null],
 ["line item count changed",(c,r)=>c.table==="bid_items"&&c.start>0?{...r,count:r.count+1}:null],
 ["later item page empty",(c,r)=>c.table==="bid_items"&&c.start>0?{...r,data:[]}:null],
 ["duplicate item",(c,r)=>c.table==="bid_items"&&c.start>0?{...r,data:[items[0],...r.data.slice(1)]}:null],
 ["later location page rejected",(c,r)=>c.table==="locations"&&c.start>0?{error:{message:"offline"}}:null],
 ["rate area missing count",(c,r)=>c.table==="rate_areas"?{...r,count:null}:null],
]){
 test(label+" cannot publish a partial price/list; retry restores complete view",async()=>{
  let failing=true;const h=harness({fault:(c,r)=>failing?fault(c,r):null});await h.load();
  assert.equal(h.state.status,"failed");assert.equal(h.state.bids,undefined);assert.equal(h.state.locations,undefined);
  failing=false;await h.load();assert.equal(h.state.status,"ready");assert.equal(h.state.bids.length,1051);
 });
}
test("a genuinely empty line-item draft remains zero; hourly and sqft unchanged",async()=>{
 const data={bids:[{id:"empty",company_id:"org",pricing_mode:"line_items"},{id:"hour",company_id:"org",pricing_mode:"hourly",hours:2,hourly_rate:13},{id:"area",company_id:"org",pricing_mode:"sqft",square_footage:200,rate_per_sqft:.25}],bid_items:[],locations:[],rate_areas:[]};
 const h=harness({data});await h.load();assert.equal(h.state.status,"ready");
 assert.equal(h.state.bids[0].total,0);assert.equal(h.state.bids[0].item_count,0);assert.equal(h.state.bids[1].total,26);assert.equal(h.state.bids[2].total,50);
});
test("invalidated pending result remains invisible",async()=>{
 const h=harness();const pending=h.load();h.version.current++;await pending;assert.equal(h.state.status,"loading");assert.equal(h.state.bids,undefined);
});
