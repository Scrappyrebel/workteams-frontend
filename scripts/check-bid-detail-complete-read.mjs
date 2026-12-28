// Test the actual page load function with synthetic rows; no live requests.
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import {readSupplyRows} from "../lib/supply-register-read.mjs";
const src=fs.readFileSync("app/app/[companyId]/bids/[id]/page.js","utf8");
const code=src.slice(src.indexOf("async function load()"),src.indexOf("  useEffect(",src.indexOf("async function load()")));
function fixture({n=0,nw=0,cap=250,fail="",late=false,drift=false,duplicate=false,missingCount=false,emptyPage=false,thrown=false,gap=null}={}){
 const company={id:"fake-company"},bidId="fake-bid";
 const rows=Array.from({length:n},(_,i)=>({id:"item"+i,quantity:2,unit_price:3}));
 const wts=Array.from({length:nw},(_,i)=>({id:"walk"+i,name:"Walk "+i}));
 const bid={id:bidId,company_id:company.id,title:"Test bid",client_name:"Fake client",pricing_mode:"line_items",locations:{rate_area_id:"fake-rate"}};
 let state,items=[],walks=[],shown=null,area="",pricing=null,redirect=false;
 const version={current:0};
 const calls=[];
 function source(table){
  let exact=false,ids={},orders=[];
  const q={select:(_cols,opts)=>{exact=opts?.count==="exact";return q},eq:(key,value)=>{ids[key]=value;return q},order:(key)=>{orders.push(key);return q},
  single:async()=>{assert.equal(table,"bids");assert.deepEqual(ids,{id:bidId,company_id:company.id});if(gap)await gap.promise;return {data:fail==="missing"||fail==="bids"?null:bid,error:fail==="bids"?{message:"load failed"}:null}},
  maybeSingle:async()=>{assert.equal(table,"rate_areas");assert.equal(ids.id,"fake-rate");return {data:fail==="rate_areas"?null:{name:"Area"},error:fail==="rate_areas"?{}:null}},
  range:async(a,b)=>{assert.ok(exact);assert.equal(ids.bid_id,bidId);assert.equal(orders.at(-1),"id");if(table==="walkthroughs")assert.equal(ids.company_id,company.id);
    calls.push([table,a,b]);const all=table==="bid_items"?rows:wts;
    if(thrown)throw Error("mock read failed");
    if(fail===table&&(!late||a>0))return {data:null,error:{message:"mock read failed"},count:all.length};
    let data=all.slice(a,Math.min(b+1,a+cap));
    if(table==="bid_items"&&a>0&&duplicate)data=[all[0],...data.slice(1)];
    if(table==="bid_items"&&a>0&&emptyPage)data=[];
    return {data,count:missingCount?null:all.length+(drift&&a>0?1:0),error:null};},
  then(resolve,reject){const all=table==="bid_items"?rows:wts;return Promise.resolve({data:fail===table?null:all.slice(0,Math.min(1000,cap)),error:fail===table?{}:null}).then(resolve,reject)}
  };return q;
 }
 const ctx={company,bidId,isManager:true,allowed:true,loadVersion:version,readKey:"fake-scope",readSupplyRows,supabase:()=>({from:source}),router:{replace(){redirect=true}},setBid:v=>shown=v,setItems:v=>items=v,setPricing:v=>pricing=v,setWalkthroughs:v=>walks=v,setRateAreaName:v=>area=v,setReadState:v=>state=v};
 vm.runInNewContext(code,ctx);
 return {ctx,version,calls,get snapshot(){return {state,items,walks,shown,area,pricing,redirect}}};
}
let passed=0;
async function check(opts,ready){
 const f=fixture(opts);const r=await f.ctx.load();const s=f.snapshot;
 assert.equal(r,ready);assert.equal(s.state?.status,ready?"ready":"failed");assert.equal(s.state?.key,"fake-scope");assert.equal(s.redirect,false);
 if(ready){assert.equal(s.items.length,opts.n||0);assert.equal(s.walks.length,opts.nw||0);assert.equal(s.items.reduce((a,x)=>a+x.quantity*x.unit_price,0),(opts.n||0)*6);assert.equal(s.area,"Area");assert.equal(s.shown.title,"Test bid");assert.equal(s.pricing.title,"Test bid")}
 else{assert.equal(s.shown,null);assert.equal(s.items.length,0);assert.equal(s.walks.length,0);assert.equal(s.area,"")}
 passed++;
}
await check({n:1300,nw:301,cap:67},true);
await check({},true);
for(const fail of ["bids","missing","bid_items","walkthroughs","rate_areas"])await check({n:301,nw:301,fail},false);
for(const fail of ["bid_items","walkthroughs"])await check({n:301,nw:301,cap:67,fail,late:true},false);
for(const k of ["drift","duplicate","missingCount","emptyPage","thrown"])await check({n:301,nw:301,cap:67,[k]:true},false);
const d=fixture({n:150,nw:1,cap:67});
assert.equal(await d.ctx.load(),true);
d.ctx.supabase=()=>({from(){throw Error("retry failure")}});
assert.equal(await d.ctx.load(),false);assert.equal(d.snapshot.shown,null);assert.equal(d.snapshot.items.length,0);passed++;
let release;const gap={promise:new Promise(r=>release=r)};
const prev=fixture({n:1,gap});const pending=prev.ctx.load();prev.version.current++;release();assert.equal(await pending,false);assert.equal(prev.snapshot.shown,null);passed++;
assert.ok(src.includes('readState.key !== readKey || readState.status === "loading"'));
assert.ok(src.includes('readState.status === "failed"'));
assert.ok(src.includes("if (!(await load())) return;"));
assert.ok(src.includes('return () => { loadVersion.current += 1; };'));
assert.ok(src.indexOf('readState.status === "failed"')<src.indexOf("Total (one-time):"));
assert.ok(src.includes("if (!allowed || !isManager)"));
console.log("Bid-detail exact read fixtures passed:",passed);
