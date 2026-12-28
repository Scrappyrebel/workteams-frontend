import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";
import { readInspectionRelatedRows as readCompleteRows } from "../lib/inspection-related-read.mjs";
const src=readFileSync("app/app/[companyId]/invoices/page.js","utf8");
const body=src.split("  async function load() {")[1].split("\n  useEffect(")[0];
const invoices=Array.from({length:1201},(_,i)=>({id:"inv"+i,company_id:"c1",invoice_number:i+1,status:i===1200?"issued":"paid",total:100,amount_paid:i===1200?25:100,due_date:"2026-11-01"}));
const locations=Array.from({length:1101},(_,i)=>({id:"loc"+i,company_id:"c1",name:"Site "+i}));
const dataset={invoices:[...invoices,{id:"other",company_id:"c2",status:"issued",total:900}],locations:[...locations,{id:"other-loc",company_id:"c2"}]};
function harness({cap=1000,manager=true,fault=()=>null,data=dataset}={}){
 const calls=[],state={},request={current:0};
 const sb={from(table){
  const c={table,filters:[],order:[],options:{},start:0,end:Infinity};
  const q={select(fields,opts={}){c.fields=fields;c.options=opts;return q},eq(key,v){c.filters.push([key,v]);return q},order(key){c.order.push(key);return q},range(a,b){c.start=a;c.end=b;return q},
   then(resolve,reject){return Promise.resolve().then(()=>{
    calls.push({...c});const rows=(data[table]||[]).filter(r=>c.filters.every(([k,v])=>r[k]===v));
    const result={error:null,data:rows.slice(c.start,Math.min(c.end+1,c.start+cap)),count:c.options.count==="exact"?rows.length:null};
    return fault(c,result)||result;
   }).then(resolve,reject)}};
  return q;
 }};
 const ctx={readCompleteRows,request,supabase:()=>sb,company:{id:"c1"},isManager:manager,setReadState:v=>state.status=v,setUnavailable:v=>state.status=v?"unavailable":"ready",setInvoices:v=>state.invoices=v,setLocations:v=>state.locations=v};
 const load=vm.runInNewContext("(async function load() {"+body+")",ctx);
 return {load,state,calls,request};
}
test("complete invoice history includes older open balances and location selector",async()=>{
 const h=harness();await h.load();
 assert.equal(h.state.status,"ready");assert.equal(h.state.invoices.length,1201);assert.equal(h.state.locations.length,1101);
 const due=h.state.invoices.filter(r=>r.status==="issued").reduce((s,r)=>s+r.total-r.amount_paid,0);assert.equal(due,75);
 assert.ok(h.calls.every(c=>c.options.count==="exact"&&c.filters.some(([k,v])=>k==="company_id"&&v==="c1")&&c.order.at(-1)==="id"));
});
test("small capped pages remain complete",async()=>{
 const h=harness({cap:29});await h.load();assert.equal(h.state.invoices.length,1201);assert.equal(new Set(h.state.invoices.map(r=>r.id)).size,1201);
});
for(const [label,fault] of [
 ["initial error",(c,r)=>c.table==="invoices"?{error:{code:"42501"}}:null],
 ["later page denied",(c,r)=>c.table==="invoices"&&c.start>0?{error:{message:"offline"}}:null],
 ["later page empty",(c,r)=>c.table==="invoices"&&c.start>0?{...r,data:[]}:null],
 ["count changed",(c,r)=>c.table==="invoices"&&c.start>0?{...r,count:r.count+1}:null],
 ["duplicate page row",(c,r)=>c.table==="invoices"&&c.start>0?{...r,data:[invoices[0],...r.data.slice(1)]}:null],
 ["locations read error",(c,r)=>c.table==="locations"?{error:{message:"unavailable"}}:null],
 ["locations missing exact count",(c,r)=>c.table==="locations"?{...r,count:null}:null],
]){
 test(label+" never reports a partial total and retry works",async()=>{
  let failing=true;const h=harness({fault:(c,r)=>failing?fault(c,r):null});await h.load();assert.equal(h.state.status,"failed");assert.equal(h.state.invoices,undefined);
  failing=false;await h.load();assert.equal(h.state.status,"ready");assert.equal(h.state.invoices.length,1201);
 });
}
test("genuine empty rows are ready",async()=>{
 const h=harness({data:{invoices:[],locations:[]}});await h.load();assert.equal(h.state.status,"ready");assert.equal(h.state.invoices.length,0);
});
test("nonmanager does not start any invoice read",async()=>{
 const h=harness({manager:false});await h.load();assert.equal(h.calls.length,0);assert.equal(h.state.invoices,undefined);
});
test("invalidated view cannot publish a delayed result",async()=>{
 const h=harness();const pending=h.load();h.request.current++;await pending;assert.equal(h.state.status,"loading");assert.equal(h.state.invoices,undefined);
});
test("render makes pending/error explicit and hides form and CSV below ready condition",()=>{
 assert.match(src,/useState\("loading"\)/);
 assert.match(src,/key=\{JSON\.stringify\(\[company\?\.id, member\?\.id, member\?\.role\]\)\}/);
 assert.match(src,/readState !== "ready" \? \(/);
 assert.match(src,/role="status">Loading invoices and locations/);
 assert.match(src,/role="alert">Invoices or locations could not load/);
 assert.ok(src.indexOf('readState !== "ready"')<src.indexOf('onSubmit={createInvoice}'));
 assert.ok(src.indexOf('readState !== "ready"')<src.indexOf('Download CSV of the invoices shown'));
});

test("only explicit missing invoice table is shown as unavailable, not a missing location table",async()=>{
 for(const code of ["42P01","PGRST205"]){
  const h=harness({fault:(c,r)=>c.table==="invoices"?{error:{code}}:null});await h.load();assert.equal(h.state.status,"unavailable");assert.equal(h.state.invoices,undefined);
  const loc=harness({fault:(c,r)=>c.table==="locations"?{error:{code}}:null});await loc.load();assert.equal(loc.state.status,"failed");
 }
});
