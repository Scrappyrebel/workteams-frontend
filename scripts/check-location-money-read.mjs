import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {resolveMoneyView,resolveMoneyDetail} from "../lib/location-money-read.mjs";
const row={location_id:"l",location_name:"Fixture",accepted_bids:1,issued_invoices:1,estimated:"500.00",invoiced:"350",paid:100,balance_due:250};
const all={data:[row],error:null}, period={data:[{...row,estimated:90}],error:null};
const fail={error:{code:"08006"},data:null}, missing={error:{code:"PGRST202"},data:null};
const fn=x=>async()=>x;
const expected={acceptedBids:1,issuedInvoices:1};
const items=[{kind:"bid",record_id:"b",total:"500",paid:null,balance_due:null},{kind:"invoice",record_id:"i",total:"350",paid:100,balance_due:250}];
test("all time returns actual data",async()=>assert.deepEqual(await resolveMoneyView(fn(all),null),{status:"ready",rows:[row],fallback:false}));
test("period success does not call all time",async()=>assert.deepEqual(await resolveMoneyView(()=>{throw Error("not called")},fn(period)),{status:"ready",rows:period.data,fallback:false}));
test("missing period and successful fallback is all time",async()=>assert.deepEqual(await resolveMoneyView(fn(all),fn(missing)),{status:"ready",rows:[row],fallback:true}));
test("both reads fail, never stale or all time",async()=>assert.deepEqual(await resolveMoneyView(fn(fail),fn(missing)),{status:"failed",fallback:false}));
test("real period failure does not silently fall back",async()=>{let called=0;assert.deepEqual(await resolveMoneyView(()=>{called++;return all},fn(fail)),{status:"failed",fallback:false});assert.equal(called,0)});
test("genuine absent all-time RPC is missing",async()=>assert.deepEqual(await resolveMoneyView(fn(missing),null),{status:"missing",fallback:false}));
test("throwing call fails honestly",async()=>assert.equal((await resolveMoneyView(async()=>{throw Error("offline")},null)).status,"failed"));
for(const data of [null,{},[null],[{...row,paid:null}],[{...row,balance_due:"invalid"}],[row,row],[{...row,issued_invoices:1.5}]]){
 test("malformed report rejected: "+JSON.stringify(data).slice(0,80),async()=>assert.equal((await resolveMoneyView(fn({data}),null)).status,"failed"));
}
test("empty verified report is valid",async()=>assert.deepEqual(await resolveMoneyView(fn({data:[]}),null),{status:"ready",rows:[],fallback:false}));
test("complete detail",async()=>assert.deepEqual(await resolveMoneyDetail(fn({data:items}),expected),{status:"ready",rows:items}));
for(const data of [null,[items[0]],[],[items[0],items[0]],[items[0],{...items[1],paid:null}]]){
 test("incomplete detail rejected: "+JSON.stringify(data),async()=>assert.equal((await resolveMoneyDetail(fn({data}),expected)).status,"failed"));
}
test("true empty detail valid",async()=>assert.deepEqual(await resolveMoneyDetail(fn({data:[]}),{acceptedBids:0,issuedInvoices:0}),{status:"ready",rows:[]}));
test("detail missing vs failed",async()=>{assert.equal((await resolveMoneyDetail(fn(missing),expected)).status,"missing");assert.equal((await resolveMoneyDetail(fn(fail),expected)).status,"failed")});
const page=readFileSync("app/app/[companyId]/location-money/page.js","utf8");
test("actual page fences reports and details, hides stale export",()=>{assert.ok(page.includes("key={company.id}"));assert.ok(page.includes("useState(true)"));assert.ok(page.includes("setRows([])"));assert.equal(page.split("if (generation.current !== id) return;").length,3);assert.ok(page.includes("return () => { generation.current++; };"));assert.ok(page.includes("if (computing || unavailable) return;"));assert.ok(page.includes("}), row);"));assert.ok(page.includes("setPeriodPending(result.fallback)"));});

test("actual page load ignores delayed stale result and clears failed view",async()=>{
 const body=page.slice(page.indexOf("  async function loadView("),page.indexOf("  function load()"));
 const generation={current:0}, state={rows:[row]};
 const makeSetter=k=>v=>{state[k]=v};
 let pending;
 const supabase=()=>({rpc(name){return name.endsWith("_period")?new Promise(r=>pending=r):Promise.resolve(fail)}});
 const run=new Function("generation","setComputing","setUnavailable","setSetupPending","setPeriodPending","setRows","setExpandedId","setDetails","supabase","company","resolveMoneyView","mapRows",body+"; return loadView;")(generation,...["computing","unavailable","setupPending","periodPending","rows","expandedId","details"].map(makeSetter),supabase,{id:"fictional"},resolveMoneyView,rows=>rows);
 const earlier=run({from:"2026-01-01",to:"2026-01-30"});
 assert.deepEqual(state.rows,[]);assert.equal(state.computing,true);
 await run();
 assert.equal(state.unavailable,true);assert.equal(state.computing,false);
 pending(period);await earlier;
 assert.deepEqual(state.rows,[]);assert.equal(state.unavailable,true);
});
