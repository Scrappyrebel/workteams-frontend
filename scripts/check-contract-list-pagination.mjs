import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";
import { readInspectionRelatedRows as readCompleteRows } from "../lib/inspection-related-read.mjs";
const src=readFileSync("app/app/[companyId]/contracts/page.js","utf8");
const body=src.split("  async function load() {")[1].split("\n  useEffect(")[0];
const contracts=Array.from({length:1201},(_,i)=>({id:"contract"+i,company_id:"c1",status:i===1200?"active":"draft",client_name:"Synthetic client "+i}));
const locations=Array.from({length:1101},(_,i)=>({id:"loc"+i,company_id:"c1",name:"Synthetic location "+i}));
const bids=Array.from({length:1101},(_,i)=>({id:"bid"+i,company_id:"c1",status:"accepted",title:"Synthetic bid "+i}));
const data={contracts:[...contracts,{id:"other-contract",company_id:"c2"}],locations:[...locations,{id:"other-loc",company_id:"c2"}],bids:[...bids,{id:"other-bid",company_id:"c2",status:"accepted"},{id:"not-accepted",company_id:"c1",status:"draft"}]};
function harness({cap=1000,manager=true,allowed=true,fault=()=>null,fixture=data}={}){
 const state={},calls=[],latest={current:0};
 const sb={from(table){
  const c={table,filters:[],order:[],options:{},start:0,end:Infinity};
  const q={select(fields,opts={}){c.fields=fields;c.options=opts;return q},eq(k,v){c.filters.push([k,v]);return q},order(k){c.order.push(k);return q},range(a,b){c.start=a;c.end=b;return q},
   then(resolve,reject){return Promise.resolve().then(()=>{
    calls.push({...c});const rows=(fixture[table]||[]).filter(r=>c.filters.every(([k,v])=>r[k]===v));
    const result={error:null,data:rows.slice(c.start,Math.min(c.end+1,c.start+cap)),count:c.options.count==="exact"?rows.length:null};
    return fault(c,result)||result;
   }).then(resolve,reject)}};
  return q;
 }};
 const ctx={readCompleteRows,latest,supabase:()=>sb,company:{id:"c1"},isManager:manager,allowed,setRead:v=>state.status=v,setContracts:v=>state.contracts=v,setLocations:v=>state.locations=v,setBids:v=>state.bids=v};
 const load=vm.runInNewContext("(async function load() {"+body+")",ctx);
 return {load,state,calls,latest};
}
test("complete records include oldest active contract and accepted bid and location choices",async()=>{
 const h=harness();await h.load();assert.equal(h.state.status,"ready");
 assert.equal(h.state.contracts.length,1201);assert.equal(h.state.locations.length,1101);assert.equal(h.state.bids.length,1101);
 assert.ok(h.state.contracts.some(r=>r.status==="active"));assert.ok(h.state.bids.every(r=>r.status==="accepted"));
 assert.ok(h.calls.every(c=>c.options.count==="exact"&&c.order.at(-1)==="id"&&c.filters.some(([k,v])=>k==="company_id"&&v==="c1")));
});
test("smaller page caps remain complete",async()=>{
 const h=harness({cap:31});await h.load();assert.equal(h.state.contracts.length,1201);assert.equal(h.state.bids.length,1101);assert.equal(h.state.locations.length,1101);
});
for(const [label,fault] of [
 ["later contract error",(c,r)=>c.table==="contracts"&&c.start>0?{error:{message:"unavailable"}}:null],
 ["later page missing",(c,r)=>c.table==="contracts"&&c.start>0?{...r,data:[]}:null],
 ["count changed",(c,r)=>c.table==="contracts"&&c.start>0?{...r,count:r.count+1}:null],
 ["duplicate contract",(c,r)=>c.table==="contracts"&&c.start>0?{...r,data:[contracts[0],...r.data.slice(1)]}:null],
 ["bid read incomplete",(c,r)=>c.table==="bids"&&c.start>0?{...r,data:[]}:null],
 ["locations count unavailable",(c,r)=>c.table==="locations"?{...r,count:null}:null],
]){
 test(label+" prevents false complete list and retries cleanly",async()=>{
  let failing=true;const h=harness({fault:(c,r)=>failing?fault(c,r):null});await h.load();
  assert.equal(h.state.status,"failed");assert.equal(h.state.contracts,undefined);assert.equal(h.state.bids,undefined);
  failing=false;await h.load();assert.equal(h.state.status,"ready");assert.equal(h.state.contracts.length,1201);
 });
}
test("initially empty contract and selector sets are valid",async()=>{
 const h=harness({fixture:{contracts:[],locations:[],bids:[]}});await h.load();assert.equal(h.state.status,"ready");assert.equal(h.state.contracts.length,0);
});
test("nonmanager and disallowed tier never start reads",async()=>{
 for(const config of [{manager:false},{allowed:false}]){const h=harness(config);await h.load();assert.equal(h.calls.length,0);}
});
test("invalidated pending result does not repaint",async()=>{
 const h=harness();const pending=h.load();h.latest.current++;await pending;assert.equal(h.state.status,"loading");assert.equal(h.state.contracts,undefined);
});
test("same-company member switch remounts; invalidated effect is cancelled",()=>{
 assert.match(src,/key=\{JSON\.stringify\(\[company\?\.id, member\?\.id, member\?\.role,/);
 assert.match(src,/return \(\) => \{ latest\.current\+\+; \};/);
});
