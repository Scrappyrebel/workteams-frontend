import assert from "node:assert/strict";
import fs from "node:fs";
import {validatedBidPricing,validatedBidItem,validatedRateAreaRates} from "../lib/bid-input-validation.mjs";
import {draftBidFields,bidClassification,confirmedBidWrite} from "../lib/bid-write-receipt.mjs";
const root="app/app/[companyId]/bids/",list=fs.readFileSync(root+"page.js","utf8"),detail=fs.readFileSync(root+"[id]/page.js","utf8");
const form={client_name:"Fixture",client_email:"fixture@example.invalid",title:"Fixture bid",description:"Fixture",location_id:"site",valid_until:"2026-12-26",frequency:"weekly",job_type:"commercial",pricing_mode:"hourly",hours:"2.5",hourly_rate:"45.25",quantity:"2.5",unit_price:"12.25"};
const pricing={...form,mode:"hourly"};
for(const x of [{valid_until:"2026-02-30"},{client_email:"invalid"},{frequency:"bad"},{job_type:"bad"},{location_id:"foreign"},{title:""}])assert.throws(()=>draftBidFields({...form,...x},[{id:"site"}]));
assert.equal(draftBidFields({...form,client_email:"",valid_until:""},[{id:"site"}]).valid_until,null);
const payload={...draftBidFields(form,[{id:"site"}]),...validatedBidPricing(pricing)};
assert.ok(confirmedBidWrite({id:"bid",...payload,hours:"2.500"},payload,"bid"));
assert.equal(confirmedBidWrite({id:"bid",...payload,hours:""},payload,"bid"),false);
assert.equal(confirmedBidWrite({id:"wrong",...payload},payload,"bid"),false);
console.log("PASS draft detail metadata dates, choices and receipt equality");
const handlers={
 save:list.slice(list.indexOf("  async function save(e)"),list.indexOf("  // Rate area for")),
 saveRateArea:list.slice(list.indexOf("  async function saveRateArea(e)"),list.indexOf("  function startEditRa")),
 savePricing:detail.slice(detail.indexOf("  async function savePricing()"),detail.indexOf("  async function addItem(")),
 addItem:detail.slice(detail.indexOf("  async function addItem("),detail.indexOf("  async function removeItem("))
};
function harness(name,o={}){
 const writes=[],alerts=[],filters=[],saving=[],resets=[];let loads=0;
 const pending={current:false},version={current:1},loadVersion={current:1};let resolveWrite;const wait=new Promise(r=>resolveWrite=r);
 let currentForm=o.form||form,currentPricing=pricing,raForm={name:"Fixture",rate_per_sqft:"0.125",rate_per_hour:"10",notes:""},editingRa=o.edit?"rate":null;const pricingNow={current:currentPricing},rateNow={current:raForm};
 const db={from(table){let op,row,where={};const q={insert(v){op="insert";row=v;return q},update(v){op="update";row=v;return q},eq(k,v){where[k]=v;return q},select(){return q},async maybeSingle(){return {error:o.parentError?{}:null,data:{id:"bid",company_id:"site-company",status:o.sent?"sent":"draft"}}},async single(){
  writes.push({table,op,row,where});if(o.delay)await wait;if(o.throw)throw Error("network");return {error:o.err?{}:null,data:o.unknown?null:{...row,id:op==="update"?where.id:"saved",...(op==="update"&&table==="bids"?{company_id:"site-company",status:"draft"}:{}),...(o.mismatch?{id:"bad",company_id:"wrong",bid_id:"wrong"}:{})}}}};return q}};
 const b={validatedBidPricing,validatedBidItem,validatedRateAreaRates,draftBidFields,bidClassification,confirmedBidWrite,form:currentForm,pricing:currentPricing,pricingNow,raForm,editingRa,rateAreas:[{id:"rate"}],bidId:"bid",bid:{id:"bid",company_id:"site-company"},company:{id:"site-company"},isManager:!o.employee,allowed:true,listState:o.failed?"failed":"ready",readState:{key:"key",status:o.failed?"failed":"ready"},readKey:"key",isDraft:!o.notDraft,locations:[{id:"site"}],draftPending:pending,ratePending:pending,rateNow,version,loadVersion,setForm:v=>{currentForm=typeof v==="function"?v(currentForm):v;resets.push("form")},setRaForm:v=>{raForm=typeof v==="function"?v(raForm):v;resets.push("rate")},setEditingRa:v=>{editingRa=typeof v==="function"?v(editingRa):v;resets.push("editing")},setBid:()=>{},setSaving:v=>saving.push(v),setRaSaving:v=>saving.push(v),load:()=>{loads++},alert:v=>alerts.push(v),supabase:()=>db,emptyForm:{}};
 const fn=new Function(...Object.keys(b),handlers[name]+"\nreturn "+name+";")(...Object.values(b));
 return {run:()=>fn({preventDefault(){}}),writes,alerts,saving,resets,loads:()=>loads,version,loadVersion,resolveWrite,form:()=>currentForm,setForm:v=>{currentForm=v},setPricing:v=>{pricingNow.current=v}};
}
for(const name of Object.keys(handlers)){
 let h=harness(name);await h.run();assert.equal(h.writes.length,1);assert.equal(h.loads(),1);
 for(const opt of [{unknown:true},{throw:true},{err:true},{mismatch:true}]){h=harness(name,opt);await h.run();assert.equal(h.writes.length,1);assert.equal(h.loads(),0);assert.deepEqual(h.resets,[]);assert.equal(h.saving.at(-1),false);assert.equal(h.alerts.length,1)}
 for(const opt of [{employee:true},{failed:true}]){h=harness(name,opt);await h.run();assert.equal(h.writes.length,0)}
 h=harness(name,{delay:true});const p=h.run(),q=h.run();await new Promise(r=>setImmediate(r));assert.equal(h.writes.length,1);h.resolveWrite();await Promise.all([p,q]);assert.equal(h.loads(),1);
}
console.log("PASS actual four draft/rate handlers, no duplicate, no ambiguous save clears, ready/manager guards");
let h=harness("savePricing",{notDraft:true});await h.run();assert.equal(h.writes.length,0);
h=harness("addItem",{sent:true});await h.run();assert.equal(h.writes.length,0);
h=harness("addItem",{parentError:true});await h.run();assert.equal(h.writes.length,0);
h=harness("savePricing");await h.run();assert.deepEqual(h.writes[0].where,{id:"bid",company_id:"site-company",status:"draft"});
h=harness("saveRateArea",{edit:true});await h.run();assert.deepEqual(h.writes[0].where,{id:"rate",company_id:"site-company"});
h=harness("save",{delay:true});const a=h.run();h.version.current++;h.resolveWrite();await a;assert.equal(h.loads(),0);assert.deepEqual(h.resets,[]);
h=harness("save",{delay:true});const b=h.run();const newer={...form,title:"Different draft"};h.setForm(newer);h.resolveWrite();await b;assert.equal(h.form(),newer);
h=harness("savePricing",{delay:true});const c=h.run();h.setPricing({...pricing,hours:"10"});h.resolveWrite();await c;assert.equal(h.loads(),0);assert.equal(h.alerts.length,1);
console.log("PASS draft-only status preflight, exact scoped edit, stale results and newer inputs preserved");
console.log("3 bid-save integrity groups passed.");
