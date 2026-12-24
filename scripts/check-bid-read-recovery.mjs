import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import test from "node:test";
import {readSupplyRows as readVerifiedRows} from "../lib/supply-register-read.mjs";
import {bidItemStats} from "../lib/bid-list.mjs";
const src=fs.readFileSync("app/app/[companyId]/bids/page.js","utf8");
const code=src.slice(src.indexOf("async function load()"),src.indexOf("  useEffect(",src.indexOf("async function load()")));
const make=(n)=>Array.from({length:n},(_,i)=>({id:`id-${i}`,pricing_mode:"line_items"}));
function fixture({bids=[{id:"a"}],items=Array.from({length:1000},(_,i)=>({id:`item-${i}`,bid_id:"a",quantity:2,unit_price:3})),locations=[],rate_areas=[],cap=73,fault=()=>null}={}) {
 const dataset={bids,bid_items:items,locations,rate_areas};
 let state,bidRows,locationRows,areaRows,publishes=0,requests=[];
 const source=table=>{
  let exact=false,scope=null;
  function result(from=0,to=cap-1){
   const rows=scope?dataset[table].filter(x=>scope.includes(x.bid_id)):dataset[table];
   const data=rows.slice(from,Math.min(to+1,from+cap));
   const base={data,error:null,count:exact?rows.length:null};
   requests.push({table,from,to,exact,scope});return fault({table,from,to,scope,rows,base})??base;
  }
  const q={select:(_columns,opts)=>{exact=opts?.count==="exact";return q},eq:()=>q,in:(_column,v)=>{scope=v;return q},order:()=>q,range:(a,b)=>Promise.resolve(result(a,b)),then:(resolve,reject)=>Promise.resolve(result()).then(resolve,reject)};
  return q;
 };
 const ctx={supabase:()=>({from:source}),company:{id:"org"},version:{current:0},setListState:x=>state=x,setBids:x=>{bidRows=x;publishes++},setLocations:x=>locationRows=x,setRateAreas:x=>areaRows=x,bidItemStats,readVerifiedRows,modeTotal:()=>0};
 vm.runInNewContext(code,ctx);
 return {load:ctx.load,result:()=>({state,bidRows,locationRows,areaRows,publishes,requests})};
}
test("all existing read errors fail closed without publishing incomplete rows",async()=>{
 for(const table of ["bids","bid_items","locations","rate_areas"]){const f=fixture({fault:x=>x.table===table?{data:null,error:{message:"unavailable"},count:null}:null});await f.load();assert.equal(f.result().state,"failed",table);assert.equal(f.result().publishes,0,table)}
});
test("1000 line items under a small server cap sum every item; verified empty is zero",async()=>{
 const f=fixture();await f.load();assert.equal(f.result().state,"ready");assert.equal(f.result().bidRows[0].total,6000);assert.equal(f.result().bidRows[0].item_count,1000);
 const empty=fixture({items:[]});await empty.load();assert.equal(empty.result().state,"ready");assert.equal(empty.result().bidRows[0].total,0);
});
test("server capped bid, location and rate-area lists must be complete",async()=>{
 const f=fixture({bids:make(1010),items:[],locations:make(1001),rate_areas:make(1003)});await f.load();assert.equal(f.result().state,"ready");assert.equal(f.result().bidRows.length,1010);assert.equal(f.result().locationRows.length,1001);assert.equal(f.result().areaRows.length,1003);assert.ok(f.result().requests.every(q=>q.exact));
});
test("missing count or count change never presents false complete data",async()=>{
 for(const fault of [x=>x.table==="bids"?{...x.base,count:null}:null,x=>x.table==="bid_items"&&x.from>0?{...x.base,count:x.base.count+1}:null]){const f=fixture({fault});await f.load();assert.equal(f.result().state,"failed");assert.equal(f.result().publishes,0)}
});
test("duplicate or prematurely empty page is rejected instead of losing rows",async()=>{
 for(const fault of [x=>x.table==="bid_items"&&x.from>0?{...x.base,data:[x.rows[0],...x.base.data.slice(1)]}:null,x=>x.table==="bid_items"&&x.from>0?{...x.base,data:[]}:null]){const f=fixture({fault});await f.load();assert.equal(f.result().state,"failed");assert.equal(f.result().publishes,0)}
});
test("foreign line item or duplicate identity across separate bid batches fails closed",async()=>{
 const f=fixture({bids:make(51),items:[{id:"one",bid_id:"id-0",quantity:1,unit_price:3},{id:"two",bid_id:"id-50",quantity:1,unit_price:4}],fault:x=>x.table==="bid_items"&&x.scope.includes("id-50")?{...x.base,data:[{id:"one",bid_id:"id-50",quantity:1,unit_price:4}]}:null});await f.load();assert.equal(f.result().state,"failed");assert.equal(f.result().publishes,0);
 const g=fixture({fault:x=>x.table==="bid_items"&&x.from===0?{...x.base,data:[...x.base.data.slice(0,-1),{...x.base.data.at(-1),bid_id:"foreign"}]}:null});await g.load();assert.equal(g.result().state,"failed");assert.equal(g.result().publishes,0);
});
