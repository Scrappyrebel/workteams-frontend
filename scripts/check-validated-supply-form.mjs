import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import {nonnegativeSupplyNumber,supplyFormPayload} from "../lib/validated-supply-form.mjs";
import {buildIdentityPayload,identityValuesEntered,isMissingIdentityColumnError} from "../lib/supply-item-identity.js";
const form={name:" Soap ",category:" Cleaners ",vendor:"",sku:"",quantity_on_hand:"0.5",unit:" bottles ",reorder_level:"0",cost_per_unit:"",notes:" note ",location_id:""};
const expect={company_id:"c1",name:"Soap",category:"Cleaners",quantity_on_hand:.5,unit:"bottles",reorder_level:0,cost_per_unit:null,notes:"note"};
test("payload retains explicit zero, fractions and optional blank cost",()=>assert.deepEqual(supplyFormPayload(form,"c1"),expect));
for(const [s,v] of [["0",0],["000.000",0],[".0",0],["0.00000001",1e-8],[" .125 ",.125],["9007199254740991",9007199254740991],["0.123456",.123456]])test("valid "+s,()=>assert.equal(nonnegativeSupplyNumber(s),v));
for(const s of [""," ","-1","1oops","1.00000000000000001","NaN","Infinity","1e5","9007199254740992",null])test("invalid "+String(s),()=>assert.equal(nonnegativeSupplyNumber(s),null));
test("bad stock, reorder or cost does not turn into zero or blank",()=>{
 for(const field of ["quantity_on_hand","reorder_level","cost_per_unit"])assert.equal(supplyFormPayload({...form,[field]:"garbage"},"c1"),null);
 assert.equal(supplyFormPayload({...form,cost_per_unit:" "},"c1"),null);
 assert.equal(supplyFormPayload({...form,quantity_on_hand:""},"c1"),null);
 assert.equal(supplyFormPayload({...form,cost_per_unit:"0"},"c1").cost_per_unit,0);
});
test("exact fractions preserved for unit costs",()=>assert.equal(supplyFormPayload({...form,cost_per_unit:"0.0125"},"c1").cost_per_unit,.0125));
test("locations must be read and selected; saved unchanged remains intact",()=>{
 const loc={id:"l1",name:"First"};
 assert.equal(supplyFormPayload({...form,location_id:"l1"},"c1",{locations:[loc],locationsState:"failed"}),null);
 assert.equal(supplyFormPayload({...form,location_id:"l2"},"c1",{locations:[loc],locationsState:"ready"}),null);
 assert.deepEqual(supplyFormPayload({...form,location_id:"l1"},"c1",{locations:[loc],locationsState:"ready"}),expect);
 const original={id:"s1",company_id:"c1",quantity_on_hand:0,location_id:"l1"};
 assert.deepEqual(supplyFormPayload({...form,location_id:"l1"},"c1",{editing:"s1",original,locationsState:"failed"}),expect);
 assert.equal(supplyFormPayload(form,"c1",{editing:"s1",original,locationsState:"failed"}),null);
 assert.deepEqual(supplyFormPayload(form,"c1",{editing:"s1",original,locationsState:"ready"}),expect);
});
test("editing needs exact original company and stock value",()=>{
 for(const original of [null,{id:"other",company_id:"c1",quantity_on_hand:0},{id:"s1",company_id:"c2",quantity_on_hand:0},{id:"s1",company_id:"c1",quantity_on_hand:null}])assert.equal(supplyFormPayload(form,"c1",{editing:"s1",original}),null);
});
test("only named actual schema error may trigger original-payload fallback",()=>{
 for(const e of [{code:"42703",message:"column supplies.vendor does not exist"},{code:"42703",message:"column public.supplies.location_id does not exist"},{code:"PGRST204",message:"Could not find the 'sku' column of 'supplies' in the schema cache"},{code:"PGRST204",message:"'vendor' column not found in the schema cache"}])assert.equal(isMissingIdentityColumnError(e),true);
 for(const e of [{code:"42501",message:"vendor column not found"},{code:"42703",message:"column supplies.quantity_on_hand does not exist"},{code:"PGRST204",message:"Could not find the 'sku' column of 'other' in the schema cache"},{message:"vendor column not found"},{code:"42703",message:"column another.vendor does not exist"},null])assert.equal(isMissingIdentityColumnError(e),false);
});
const page=fs.readFileSync("app/app/[companyId]/supplies/page.js","utf8");
const source=page.slice(page.indexOf("  async function save(e)"),page.indexOf("  async function adjust"));
function harness(responses,over={}) {
 const state={calls:[],alerts:[],formClears:0,loads:0,saving:false,movements:[]};
 const consume=async()=>{let r=responses.shift();if(r instanceof Error)throw r;return await r;};
 const ctx={requireClockedIn:()=>true,clockedIn:true,supplySaveInFlight:{current:false},isManager:true,allowed:true,
  company:{id:"c1"},member:{id:"m1"},readState:"ready",form,editing:null,items:[],locations:[],locationsState:"ready",
  supplyFormPayload,buildIdentityPayload,identityValuesEntered,isMissingIdentityColumnError,changeNote:"stock",jobReference:"job",emptyForm:{},
  alert:m=>state.alerts.push(m),setSaving:v=>state.saving=v,recordMovement:async(...args)=>state.movements.push(args),setForm:()=>state.formClears++,
  setEditing:()=>{},setChangeNote:()=>{},setJobReference:()=>{},load:()=>state.loads++,
  supabase:()=>({from(table){assert.equal(table,"supplies");return {insert(body){state.calls.push({kind:"insert",body});return{select:()=>({single:consume})}},update(body){state.calls.push({kind:"update",body});return{eq:consume}}}}}),...over};
 const run=new Function(...Object.keys(ctx),source+";return save;")(...Object.values(ctx));
 return {state,run:()=>run({preventDefault(){}})};
}
test("actual submit rejects invalid values and unready manager before any provider write",async()=>{
 for(const over of [{form:{...form,quantity_on_hand:"12oops"}},{form:{...form,reorder_level:""}},{form:{...form,cost_per_unit:"NaN"}},{isManager:false},{readState:"failed"},{allowed:false},{requireClockedIn:()=>false}]){
  const h=harness([],over);await h.run();assert.equal(h.state.calls.length,0);assert.equal(h.state.movements.length,0);assert.equal(h.state.formClears,0);
 }
});
test("normal new stock and original movement preserved exactly",async()=>{
 const h=harness([{error:null,data:{id:"s1"}}]);await h.run();
 assert.deepEqual(h.state.calls[0].body,{...expect,vendor:null,sku:null,location_id:null});
 assert.deepEqual(h.state.movements,[["s1","in",.5,.5,"stock","job"]]);assert.equal(h.state.formClears,1);assert.equal(h.state.saving,false);
});
test("valid edit uses unchanged movement calculation and previous write path",async()=>{
 const h=harness([{error:null}],{editing:"s1",items:[{id:"s1",company_id:"c1",quantity_on_hand:2}]});
 await h.run();assert.equal(h.state.calls[0].kind,"update");assert.deepEqual(h.state.movements,[["s1","adjustment",-1.5,.5,"stock","job"]]);
});
test("same-submit guard and thrown error preserve entries; no duplicate write",async()=>{
 let finish;const h=harness([new Promise(r=>finish=r)]);const pending=h.run();await h.run();assert.equal(h.state.calls.length,1);finish({error:{message:"unavailable"}});await pending;
 assert.equal(h.state.saving,false);assert.equal(h.state.formClears,0);
 const x=harness([new Error("network")]);await x.run();assert.equal(x.state.formClears,0);assert.equal(x.state.saving,false);
});
test("legacy fallback only when exact missing column and no entered identity",async()=>{
 const missing={error:{code:"42703",message:"column supplies.vendor does not exist"}};
 const a=harness([missing,{error:null,data:{id:"s1"}}]);await a.run();assert.equal(a.state.calls.length,2);assert.deepEqual(a.state.calls[1].body,expect);
 const b=harness([missing],{form:{...form,vendor:"Acme"}});await b.run();assert.equal(b.state.calls.length,1);assert.equal(b.state.formClears,0);
 const c=harness([{error:{code:"42703",message:"column supplies.notes does not exist"}}]);await c.run();assert.equal(c.state.calls.length,1);assert.equal(c.state.formClears,0);
});
test("source preserves existing clock gate and stock/movement workflows",()=>{
 assert.match(source,/requireClockedIn\(clockedIn, "add a supply item"\)/);
 assert.match(source,/supplyFormPayload\(form,company.id/);assert.doesNotMatch(source,/parseFloat\(/);
 assert.match(source,/recordMovement\(savedId, "in", payload.quantity_on_hand, payload.quantity_on_hand, changeNote, jobReference\)/);
 assert.match(source,/recordMovement\(savedId, "adjustment", delta, payload.quantity_on_hand, changeNote, jobReference\)/);
 assert.match(page,/async function adjust\(id, delta\)/);assert.match(page,/async function removeItem/);
 assert.match(page,/async function checkout/);assert.match(page,/async function recordMovement/);
});
