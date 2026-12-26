import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {verifiedInvoiceDraft,verifiedInvoiceDraftItem} from "../lib/invoice-draft-validation.mjs";
const list=fs.readFileSync("app/app/[companyId]/invoices/page.js","utf8");
const detail=fs.readFileSync("app/app/[companyId]/invoices/[id]/page.js","utf8");
const base={location_id:"loc",client_name:" Example ",client_contact:" test@example.test ",issue_date:"2026-12-26",due_date:"2027-01-02",tax_rate:"7.123",notes:" demo "};
const item={description:" Work ",quantity:"1.125",unit_price:"12.35"};
const locations=[{id:"loc"}],date="2026-12-26";
const expected={location_id:"loc",client_name:"Example",client_contact:"test@example.test",issue_date:"2026-12-26",due_date:"2027-01-02",tax_rate:7.123,notes:"demo"};
test("valid draft preserves actual precision, snapshot fields, default date and optional zero",()=>{
 assert.deepEqual(verifiedInvoiceDraft(base,locations,date),expected);
 assert.deepEqual(verifiedInvoiceDraft({...base,location_id:"",issue_date:"",due_date:"",tax_rate:""},locations,date),{...expected,location_id:null,due_date:null,tax_rate:0});
 assert.deepEqual(verifiedInvoiceDraftItem(item),{description:"Work",quantity:1.125,unit_price:12.35});
 assert.equal(verifiedInvoiceDraftItem({...item,unit_price:"0"}).unit_price,0);
});
for(const fields of [{location_id:"unknown"},{client_name:" "},{client_name:"a".repeat(201)},{client_contact:"a".repeat(201)},{notes:"a".repeat(2001)},{tax_rate:"7.1234"},{tax_rate:"100.001"},{tax_rate:"0x10"},{tax_rate:"1e1"},{tax_rate:"-1"},{issue_date:"2026-02-30"},{due_date:"2026-12-25"},{due_date:"2027-02-29"}])
 test("invalid draft fields "+Object.keys(fields)[0]+" "+String(Object.values(fields)[0]).slice(0,12),()=>assert.throws(()=>verifiedInvoiceDraft({...base,...fields},locations,date)));
for(const fields of [{quantity:"0"},{quantity:"Infinity"},{quantity:"1.0001"},{quantity:"1000000000"},{quantity:"1xyz"},{unit_price:""},{unit_price:"1.005"},{unit_price:"10000000000"},{unit_price:"-1"},{description:""},{description:"a".repeat(501)},{quantity:"999999999.999",unit_price:"9999999999.99"}])
 test("invalid draft item "+Object.keys(fields)[0]+" "+String(Object.values(fields)[0]).slice(0,12),()=>assert.throws(()=>verifiedInvoiceDraftItem({...item,...fields})));
const createSrc=list.slice(list.indexOf("  async function createInvoice("),list.indexOf("  if (loading || !company)"));
const editorSrc=detail.slice(detail.indexOf("  async function saveHeader("),detail.indexOf("  async function removeItem("));
function harness(opts={}){
 const state={saving:false,error:"",loads:0,route:null,changed:false},calls=[],request={current:0},loadVersion={current:0};
 const creatingDraft={current:false},savingDraft={current:false};
 let resolveInsert,resolveAuth;
 const sb={from(table){let payload,filters=[],op;
   const q={insert(v){op="insert";payload=v;return q},update(v){op="update";payload=v;return q},eq(k,v){filters.push([k,v]);return q},select(fields){assert.ok(fields.includes("company_id"));return q},
    single(){return run()},maybeSingle(){return run()}};
   const run=async()=>{
    calls.push({table,op,payload,filters});
    if(opts.holdWrite)await new Promise(r=>resolveInsert=r);
    if(opts.throwWrite)throw Error("network");
    if(opts.error)return {error:{message:"failed"},data:null};
    const data=table==="invoice_line_items"?{id:"item",company_id:"company",invoice_id:"invoice"}:
      {id:op==="update"?"invoice":"new",company_id:"company",status:"draft"};
    if(opts.missing)return {data:null,error:null};
    if(opts.foreign)data.company_id="other";
    if(opts.wrongStatus)data.status="issued";
    if(opts.wrongParent)data.invoice_id="other";
    return {data,error:null};
   };
   return q;
 }};
 const bindings={verifiedInvoiceDraft,verifiedInvoiceDraftItem,creatingDraft,savingDraft,saving:false,
  readState:opts.readState??"ready",isManager:opts.manager??true,isDraft:opts.isDraft??true,
  company:{id:"company",timezone:"America/Chicago"},invoice:{id:"invoice",company_id:"company",issue_date:date},
  locations,form:{...base,...opts.fields},header:{...base,...opts.fields},itemForm:{...item,...opts.item},
  items:[{id:"existing"}],request,loadVersion,router:{push:v=>state.route=v},chicagoToday:()=>date,
  getUser:async()=>{if(opts.holdAuth)await new Promise(r=>resolveAuth=r);if(opts.throwAuth)throw Error("auth");return opts.noAuth?null:{id:"actor"}},
  supabase:()=>sb,setError:v=>state.error=v,setSaving:v=>state.saving=v,setItemForm:v=>{state.changed=true;state.itemForm=v},load:async()=>{state.loads++}};
 const run=new Function(...Object.keys(bindings),createSrc+editorSrc+";return {createInvoice,saveHeader,addItem}")(...Object.values(bindings));
 return {run,state,calls,request,loadVersion,releaseWrite:()=>resolveInsert(),releaseAuth:()=>resolveAuth()};
}
const event={preventDefault(){}};
test("actual create sends one validated draft with current actor and verified result",async()=>{
 const h=harness();await h.run.createInvoice(event);assert.equal(h.calls.length,1);assert.deepEqual(h.calls[0].payload,{company_id:"company",...expected,created_by:"actor"});
 assert.equal(h.state.route,"/app/company/invoices/new");assert.equal(h.state.saving,false);
});
test("actual update and line insert confirm identity and restrict edit to draft",async()=>{
 const h=harness();await h.run.saveHeader(event);await h.run.addItem(event);
 assert.deepEqual(h.calls[0].filters,[["id","invoice"],["company_id","company"],["status","draft"]]);
 assert.deepEqual(h.calls[0].payload,expected);assert.deepEqual(h.calls[1].payload,{company_id:"company",invoice_id:"invoice",description:"Work",quantity:1.125,unit_price:12.35,sort_order:1});
 assert.equal(h.state.loads,2);assert.equal(h.state.changed,true);
});
test("same in-flight action cannot duplicate draft or line item",async()=>{
 for(const method of ["createInvoice","saveHeader","addItem"]){const h=harness({holdWrite:true});const first=h.run[method](event);await Promise.resolve();await h.run[method](event);assert.equal(h.calls.length,1);h.releaseWrite();await first;assert.equal(h.state.saving,false);}
});
test("scope change during auth lookup prevents creating a draft",async()=>{
 const h=harness({holdAuth:true});const pending=h.run.createInvoice(event);h.request.current++;h.releaseAuth();await pending;assert.equal(h.calls.length,0);assert.equal(h.state.route,null);
});
for(const options of [{error:true},{missing:true},{foreign:true},{throwWrite:true}])test("ambiguous write never routes, clears or reloads "+JSON.stringify(options),async()=>{
 for(const method of ["createInvoice","saveHeader","addItem"]){const h=harness(options);await h.run[method](event);assert.equal(h.state.route,null);assert.equal(h.state.changed,false);assert.equal(h.state.loads,0);assert.ok(h.state.error.includes("could not be confirmed"));assert.equal(h.state.saving,false);}
});
test("wrong invoice status and parent fail confirmation",async()=>{
 const h=harness({wrongStatus:true});await h.run.createInvoice(event);await h.run.saveHeader(event);assert.equal(h.state.route,null);assert.equal(h.state.loads,0);
 const i=harness({wrongParent:true});await i.run.addItem(event);assert.equal(i.state.changed,false);assert.equal(i.state.loads,0);
});
test("unauthenticated, invalid, non-manager, unread and non-draft attempts do not write",async()=>{
 for(const options of [{manager:false},{readState:"failed"},{fields:{tax_rate:"7.1234"}}]){
  const h=harness(options);await h.run.createInvoice(event);await h.run.saveHeader(event);assert.equal(h.calls.length,0);
 }
 for(const options of [{noAuth:true},{throwAuth:true}]){const h=harness(options);await h.run.createInvoice(event);assert.equal(h.calls.length,0);assert.equal(h.state.saving,false);}
 for(const options of [{isDraft:false},{item:{unit_price:"1.005"}}]){const h=harness(options);await h.run.addItem(event);assert.equal(h.calls.length,0);}
});
test("source keeps protected issued/payment/void actions separate and draft refresh retains typed input",()=>{
 assert.match(list,/Refresh invoice list \(keep entries\)/);
 assert.match(detail,/async function issueInvoice\(/);assert.match(detail,/async function recordPayment\(/);assert.match(detail,/async function confirmVoidPayment\(/);
 assert.doesNotMatch(editorSrc,/invoice_payments|issued_at|voided_at/);
});
