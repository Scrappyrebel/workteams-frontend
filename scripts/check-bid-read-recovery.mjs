import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
const src=fs.readFileSync("app/app/[companyId]/bids/page.js","utf8");
const code=src.slice(src.indexOf("async function load()"),src.indexOf("  useEffect(",src.indexOf("async function load()")));
let failure="",state,bids;
const items=Array.from({length:1000},()=>({bid_id:"a",quantity:2,unit_price:3}));
function source(table){
 const result=data=>({data,error:table===failure?{}:null});
 const q={select:()=>q,eq:()=>q,in:()=>q,order:()=>table==="bid_items"?q:result(table==="bids"?[{id:"a"}]:[]),range:(a,b)=>result(items.slice(a,b+1))};
 return q;
}
const ctx={supabase:()=>({from:source}),company:{id:"org"},version:{current:0},setListState:x=>state=x,setBids:x=>bids=x,setLocations(){},setRateAreas(){},bidItemStats:x=>x.length?{a:{count:x.length}}:{}};
vm.runInNewContext(code,ctx);
for(failure of ["bids","bid_items","locations","rate_areas"]){await ctx.load();assert.equal(state,"failed",failure)}
failure="";await ctx.load();assert.equal(state,"ready");assert.equal(bids[0].total,6000);assert.equal(bids[0].item_count,1000);
items.length=0;await ctx.load();assert.equal(state,"ready");assert.equal(bids[0].total,0);
