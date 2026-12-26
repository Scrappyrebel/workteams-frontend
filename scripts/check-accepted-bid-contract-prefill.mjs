import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { readAcceptedBidPrefill } from "../lib/accepted-bid-contract-prefill.mjs";
const bid={id:"b1",company_id:"c1",status:"accepted",client_name:"Fake",location_id:"l1",description:"Clean",pricing_mode:"line_items",frequency:"weekly"};
function fixture(options={}){
 const rows=Array.from({length:options.n??1003},(_,i)=>({id:"row"+i,bid_id:"b1",quantity:2,unit_price:3}));
 const calls=[];
 const db={from(table){
  let filters={},exact,order;
  const q={select(fields,opt){exact=opt?.count;return q},eq(k,v){filters[k]=v;return q},order(k){order=k;return q},
   async maybeSingle(){calls.push(table);assert.equal(table,"bids");assert.deepEqual(filters,{company_id:"c1",id:"b1",status:"accepted"});
    if(options.parentError)return {error:{},data:null};return {error:null,data:options.parent===undefined?bid:options.parent}},
   async range(a,b){calls.push(table);assert.equal(table,"bid_items");assert.deepEqual(filters,{bid_id:"b1"});assert.equal(order,"id");assert.equal(exact,"exact");
    if(options.failure&&a>0)return {error:{},data:null};
    let data=rows.slice(a,Math.min(b+1,a+(options.cap??39))).map(r=>({...r}));
    if(options.foreign&&data.length)data[0].bid_id="other";
    if(options.duplicate&&a>0)data[0]=rows[0];
    if(options.badPrice&&data.length)data[0].unit_price="oops";
    if(options.emptyPage&&a>0)data=[];
    return {data,error:null,count:options.countMissing?null:rows.length+(options.drift&&a>0?1:0)};
   }};return q;
 }};
 return {calls,run:()=>readAcceptedBidPrefill(db,"c1","b1")};
}
test("complete line-item source beyond provider cap", async()=>{const f=fixture();const r=await f.run();assert.equal(r.price_per_visit,"6018");assert.equal(r.bid_id,"b1");assert.equal(r.visits_per_week,"1");assert.ok(f.calls.length>2)});
test("known no line items keeps blank manual price",async()=>assert.equal((await fixture({n:0}).run()).price_per_visit,""));
for(const option of ["failure","foreign","duplicate","badPrice","emptyPage","countMissing","drift","parentError"])test("refuse unverified "+option,async()=>assert.rejects(fixture({[option]:true}).run()));
for(const parent of [null,{...bid,company_id:"c2"},{...bid,id:"b2"},{...bid,status:"draft"},{...bid,pricing_mode:"unknown"},{...bid,pricing_mode:"hourly",hours:"garbage",hourly_rate:1}])test("refuse invalid parent "+JSON.stringify(parent),async()=>assert.rejects(fixture({parent}).run()));
test("hourly uses existing rate formula; no line fallback",async()=>{const f=fixture({parent:{...bid,pricing_mode:"hourly",hours:"2.5",hourly_rate:40}});assert.equal((await f.run()).price_per_visit,"100");assert.deepEqual(f.calls,["bids"])});
test("square footage uses existing rate formula",async()=>{const f=fixture({parent:{...bid,pricing_mode:"sqft",square_footage:1000,rate_per_sqft:.14}});assert.equal((await f.run()).price_per_visit,"140");assert.deepEqual(f.calls,["bids"])});
test("zero hourly price does not pull unrelated line value",async()=>{const f=fixture({parent:{...bid,pricing_mode:"hourly",hours:2,hourly_rate:0}});assert.equal((await f.run()).price_per_visit,"");assert.deepEqual(f.calls,["bids"])});
const page=fs.readFileSync("app/app/[companyId]/contracts/page.js","utf8");
const handlers=page.slice(page.indexOf("  async function selectBid("),page.indexOf("  function formToContract()"));
const save=page.slice(page.indexOf("  async function saveContract("),page.indexOf("  function signingLink("));
function controller(read,opts={}){
 const state={choice:"",read:"idle",form:{bid_id:"",client_name:"typed",client_email:"preserve@example.test",price_per_visit:"42"},preview:"old",showForm:true},bidSequence={current:0},bidBlocked={current:false},alerts=[];
 const ctx={isManager:true,allowed:true,company:{id:"c1"},bidSequence,bidBlocked,bids:[{id:"b1"},{id:"b2"}],locations:[{id:"l1"}],supabase:()=>({}),readAcceptedBidPrefill:read,setBidChoice:v=>state.choice=v,setBidRead:v=>state.read=v,setPreview:v=>state.preview=v,setForm:v=>state.form=typeof v==="function"?v(state.form):v,setShowForm:v=>state.showForm=v,form:state.form,showForm:state.showForm,alert:v=>alerts.push(v),...opts};
 const f=new Function(...Object.keys(ctx),handlers+save+"\nreturn {selectBid,toggleContractForm,saveContract};")(...Object.values(ctx));
 return {...f,state,bidSequence,bidBlocked,alerts};
}
test("pending prefill blocks actual submit; success keeps manual email",async()=>{let release;const h=controller(()=>new Promise(r=>release=r));const pending=h.selectBid("b1");assert.equal(h.state.read,"loading");await h.saveContract({preventDefault(){}});assert.equal(h.alerts.length,1);release({bid_id:"b1",location_id:"l1",price_per_visit:"100"});await pending;assert.equal(h.state.form.price_per_visit,"100");assert.equal(h.state.form.client_email,"preserve@example.test");assert.equal(h.bidBlocked.current,false)});
test("failure keeps form and prevents actual submit; retry applies only complete data",async()=>{let fail=true;const h=controller(async()=>{if(fail)throw Error("bad read");return {bid_id:"b1",location_id:"l1",price_per_visit:"100"}});await h.selectBid("b1");assert.equal(h.state.read,"failed");assert.equal(h.state.form.price_per_visit,"42");await h.saveContract({preventDefault(){}});assert.equal(h.alerts.length,1);fail=false;await h.selectBid("b1");assert.equal(h.state.form.price_per_visit,"100")});
test("late first bid cannot repaint second",async()=>{let release;const h=controller((db,co,id)=>id==="b1"?new Promise(r=>release=r):Promise.resolve({bid_id:"b2",location_id:"l1",price_per_visit:"20"}));const old=h.selectBid("b1");await h.selectBid("b2");release({bid_id:"b1",price_per_visit:"10"});await old;assert.equal(h.state.form.bid_id,"b2");assert.equal(h.state.form.price_per_visit,"20")});
test("clear selection invalidates pending read",async()=>{let release;const h=controller(()=>new Promise(r=>release=r));const old=h.selectBid("b1");await h.selectBid("");release({bid_id:"b1",price_per_visit:"10"});await old;assert.equal(h.state.form.bid_id,"");assert.equal(h.state.form.price_per_visit,"42")});
test("close form invalidates pending read",async()=>{let release;const h=controller(()=>new Promise(r=>release=r));const old=h.selectBid("b1");h.toggleContractForm();release({bid_id:"b1",price_per_visit:"10"});await old;assert.equal(h.state.form.bid_id,"");assert.equal(h.state.showForm,false)});
test("missing linked location prevents prefill",async()=>{const h=controller(async()=>({bid_id:"b1",location_id:"foreign",price_per_visit:"100"}));await h.selectBid("b1");assert.equal(h.state.read,"failed");assert.equal(h.state.form.price_per_visit,"42")});
test("unapproved role never reads bid",async()=>{const h=controller(()=>{throw Error("unexpected read")},{allowed:false});await h.selectBid("b1");assert.equal(h.state.read,"idle")});
test("actual UI gates preview/create and offers retry",()=>{assert.match(page,/disabled=\{busy \|\| bidRead !== "idle"\}/);assert.match(page,/onClick=\{previewContract\}/);assert.match(page,/function previewContract\(\) \{\s*if \(bidBlocked.current\) return;/);assert.match(page,/onClick=\{\(\) => selectBid\(bidChoice\)\}/);assert.match(page,/useEffect\(\(\) => \(\) => \{ bidSequence.current\+\+; \}, \[\]\)/)});
