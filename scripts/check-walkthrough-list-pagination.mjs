import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";
import { readInspectionRelatedRows as readCompleteRows } from "../lib/inspection-related-read.mjs";
const src=readFileSync("app/app/[companyId]/walkthroughs/page.js","utf8");
const questions=readFileSync("lib/walkthrough-questions.js","utf8");
const body=src.split("  async function load() {")[1].split("\n  useEffect(")[0];
const selects=src.slice(src.indexOf("const LEGACY_SELECT"),src.indexOf("// One labelled input"));
const missingFn=questions.slice(questions.indexOf("export function isMissingSchemaError"),questions.indexOf("// Clean an answers object")).replace("export function","function");
const rows=Array.from({length:1201},(_,i)=>({id:"w"+i,company_id:"org",name:"Synthetic walkthrough "+i}));
const areas=Array.from({length:1201},(_,i)=>({id:"a"+i,walkthrough_id:"w0",square_footage:2}));
const data={walkthroughs:[...rows,{id:"other-w",company_id:"other"}],walkthrough_areas:[...areas,{id:"old-room",walkthrough_id:"w1200",square_footage:100},{id:"foreign-room",walkthrough_id:"other-w",square_footage:500}],locations:Array.from({length:1101},(_,i)=>({id:"l"+i,company_id:"org",name:"Site "+i})),bids:[...Array.from({length:1101},(_,i)=>({id:"b"+i,company_id:"org",status:"draft",title:"Bid "+i})),{id:"accepted",company_id:"org",status:"accepted"}]};
function harness({cap=1000,manager=true,allowed=true,fault=()=>null,fixture=data}={}){
 const state={},calls=[],generation={current:0};
 const sb={from(table){
  const c={table,filters:[],order:[],options:{},start:0,end:Infinity};
  const q={select(fields,opts={}){c.fields=fields;c.options=opts;return q},eq(k,v){c.filters.push([k,v]);return q},in(k,v){c.filters.push([k,v]);return q},order(k){c.order.push(k);return q},range(a,b){c.start=a;c.end=b;return q},
   then(resolve,reject){return Promise.resolve().then(()=>{
    calls.push({...c});const all=(fixture[table]||[]).filter(r=>c.filters.every(([k,v])=>Array.isArray(v)?v.includes(r[k]):r[k]===v));
    const result={error:null,data:all.slice(c.start,Math.min(c.end+1,c.start+cap)),count:c.options.count==="exact"?all.length:null};
    return fault(c,result)||result;
   }).then(resolve,reject)}};
  return q;
 }};
 const ctx={readCompleteRows,generation,supabase:()=>sb,company:{id:"org"},allowed,isManager:manager,setReadState:v=>state.status=v,setQReady:v=>state.questions=v,setWalkthroughs:v=>state.rows=v,setLocations:v=>state.locations=v,setDraftBids:v=>state.bids=v};
 const load=vm.runInNewContext(selects+missingFn+"\n(async function load() {"+body+")",ctx);
 return {load,state,calls,generation};
}
test("actual load includes older walkthroughs and complete room counts and choices",async()=>{
 const h=harness();await h.load();assert.equal(h.state.status,"ready");assert.equal(h.state.rows.length,1201);assert.equal(h.state.locations.length,1101);assert.equal(h.state.bids.length,1101);
 const first=h.state.rows.find(r=>r.id==="w0"),old=h.state.rows.find(r=>r.id==="w1200");assert.equal(first.count,1201);assert.equal(first.sqft,2402);assert.equal(old.count,1);assert.equal(old.sqft,100);
 assert.ok(h.state.bids.every(b=>b.status==="draft"));assert.ok(h.calls.every(c=>c.options.count==="exact"&&c.order.at(-1)==="id"));
});
test("small cap still yields correct room counts",async()=>{
 const h=harness({cap:29});await h.load();assert.equal(h.state.rows.length,1201);assert.equal(h.state.rows[0].count,1201);assert.equal(h.state.rows[0].sqft,2402);
});
for(const [label,fault] of [
 ["initial permission failure",(c,r)=>c.table==="walkthroughs"?{error:{code:"42501"}}:null],
 ["late room read failure",(c,r)=>c.table==="walkthrough_areas"&&c.start>0?{error:{message:"offline"}}:null],
 ["later empty walkthrough page",(c,r)=>c.table==="walkthroughs"&&c.start>0?{...r,data:[]}:null],
 ["room count changed",(c,r)=>c.table==="walkthrough_areas"&&c.start>0?{...r,count:r.count+1}:null],
 ["duplicate area",(c,r)=>c.table==="walkthrough_areas"&&c.start>0?{...r,data:[areas[0],...r.data.slice(1)]}:null],
 ["location count missing",(c,r)=>c.table==="locations"?{...r,count:null}:null],
 ["draft bid read failure",(c,r)=>c.table==="bids"?{error:{message:"offline"}}:null],
]){
 test(label+" leaves no partial list and retry is recoverable",async()=>{
  let failing=true;const h=harness({fault:(c,r)=>failing?fault(c,r):null});await h.load();assert.equal(h.state.status,"failed");assert.equal(h.state.rows,undefined);
  failing=false;await h.load();assert.equal(h.state.status,"ready");assert.equal(h.state.rows.length,1201);
 });
}
test("known first-page missing question fields permits complete legacy read",async()=>{
 const h=harness({fault:(c,r)=>c.table==="walkthroughs"&&c.fields.includes("scheduled_at")?{error:{code:"42703"}}:null});await h.load();
 assert.equal(h.state.status,"ready");assert.equal(h.state.questions,false);assert.equal(h.state.rows.length,1201);assert.equal(h.state.rows[0].count,1201);
});
test("late missing field response does not silently downgrade the read",async()=>{
 const h=harness({fault:(c,r)=>c.table==="walkthroughs"&&c.start>0?{error:{code:"42703"}}:null});await h.load();
 assert.equal(h.state.status,"failed");assert.equal(h.state.rows,undefined);
});
test("genuinely empty list ready and manager/tier guard prevents reads",async()=>{
 const h=harness({fixture:{walkthroughs:[],walkthrough_areas:[],locations:[],bids:[]}});await h.load();assert.equal(h.state.status,"ready");assert.equal(h.state.rows.length,0);
 for(const conf of [{manager:false},{allowed:false}]){const x=harness(conf);await x.load();assert.equal(x.calls.length,0);}
});
test("invalidated pending view does not repaint",async()=>{
 const h=harness();const pending=h.load();h.generation.current++;await pending;assert.equal(h.state.status,"loading");assert.equal(h.state.rows,undefined);
});
test("read failure does not show zero list or create form",()=>{
 assert.match(src,/if \(readState !== "ready"\) return/);assert.match(src,/role="alert">Walkthroughs, room counts/);
 assert.match(src,/key=\{JSON\.stringify\(\[company\?\.id, member\?\.id, member\?\.role,/);
 assert.match(src,/return \(\) => \{ generation\.current\+\+; \};/);
});
