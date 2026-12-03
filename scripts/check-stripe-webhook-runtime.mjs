// Actual webhook handler + actual Stripe HMAC verification; all I/O is synthetic.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import {createRequire, stripTypeScriptTypes} from "node:module";
const require=createRequire(import.meta.url);
const Stripe=require("stripe");
const app=process.argv[2];
assert.ok(["workteams","workforce"].includes(app),"Pass workteams or workforce");
const tierKey=app==="workteams"?"tier":"workforce_tier";
const priceTable=app==="workteams"?"product_tiers":"workforce_tiers";
const route=path.resolve("app/api/stripe/webhook/route."+(app==="workteams"?"js":"ts"));
let code=fs.readFileSync(route,"utf8");
if(route.endsWith(".ts"))code=stripTypeScriptTypes(code);
const secret="whsec_synthetic_runtime_test_only";
const sdk=new Stripe("sk_test_synthetic_no_network");
const clone=v=>structuredClone(v);
const company="00000000-0000-4000-8000-000000000001";
function fixture(){
 return {binding:{id:company,stripe_customer_id:"cus_fixture",stripe_subscription_id:"sub_fixture",
  subscription_status:"active",[tierKey]:"starter",stripe_price_id:"price_fixture",trial_used:false,is_complimentary:false},
  sub:{id:"sub_fixture",customer:"cus_fixture",status:"active",metadata:{company_id:company,ridgefront_app:app},
   items:{has_more:false,data:[{id:"si_fixture",price:{id:"price_fixture"}}]}},
  event:{id:"evt_fixture",object:"event",type:"customer.subscription.updated",
   data:{object:{id:"sub_fixture",customer:"cus_fixture",metadata:{company_id:company,ridgefront_app:app}}}},
  events:new Map(),writes:[],dbCalls:0,retrievals:0,lookupError:false,priceError:false,casRace:false};
}
function database(s){
 return {async rpc(name,args){
  assert.equal(name,"workteams_reconcile_subscription_event");s.dbCalls++;
  if(s.rpcThrow)throw Error("synthetic internal detail");
  if(s.rpcError)return {data:null,error:{}};
  const expected={id:args.p_company_id,stripe_customer_id:args.p_expected_customer,
   stripe_subscription_id:args.p_expected_subscription,subscription_status:args.p_expected_status,tier:args.p_expected_tier};
  if(s.events.get(args.p_event_id)?.processed_at)return {data:"duplicate",error:null};
  if(!s.binding||s.binding.is_complimentary||Object.entries(expected).some(([k,v])=>s.binding[k]!==v))return {data:null,error:{}};
  const patch={tier:["active","trialing"].includes(args.p_subscription_status)?"plus":"starter",
   stripe_subscription_id:["canceled","incomplete_expired"].includes(args.p_subscription_status)?null:args.p_subscription_id,
   subscription_status:args.p_subscription_status};
  Object.assign(s.binding,patch);s.writes.push(clone(patch));
  s.events.set(args.p_event_id,{event_id:args.p_event_id,type:args.p_event_type,processed_at:new Date().toISOString()});
  return {data:"recorded",error:null};
 },from(table){
  s.dbCalls++;
  let op="read",patch,filter={},nulls=new Set();
  const execute=()=>{
   if(table==="companies"){
    if(op==="read")return {data:s.lookupError?null:clone(s.binding),error:s.lookupError?{}:null};
    if(!s.binding||Object.entries(filter).some(([k,v])=>s.binding[k]!==v)||[...nulls].some(k=>s.binding[k]!=null))
     return {data:null,error:null};
    Object.assign(s.binding,patch);s.writes.push(clone(patch));return {data:{id:s.binding.id},error:null};
   }
   if(table===priceTable)return {data:s.priceError||filter.stripe_price_id!=="price_fixture"?null:app==="workteams"?{tier:"plus"}:{id:"plus"},error:s.priceError?{}:null};
   if(table==="stripe_webhook_events"){
    if(op==="upsert"){
     if(s.events.has(patch.event_id))return {data:[],error:null};
     s.events.set(patch.event_id,clone(patch));return {data:[clone(patch)],error:null};
    }
    const row=s.events.get(filter.event_id);
    if(op==="update"){if(row)Object.assign(row,patch);return {data:null,error:null};}
    return {data:row?clone(row):null,error:null};
   }
   throw Error("Unexpected table "+table);
  };
  const q={select(){return q},eq(k,v){filter[k]=v;return q},is(k,v){assert.equal(v,null);nulls.add(k);return q},
   upsert(v){op="upsert";patch=v;return q},update(v){op="update";patch=v;return q},
   maybeSingle:async()=>execute(),then(resolve,reject){return Promise.resolve().then(execute).then(resolve,reject)}};
  return q;
 }};
}
async function load(s){
 class LocalStripe{
  constructor(){
   this.webhooks=sdk.webhooks;
   this.subscriptions={retrieve:async id=>{
    assert.equal(id,"sub_fixture");s.retrievals++;
    if(s.casRace&&s.retrievals===2)s.binding[tierKey]="pro";
    return clone(s.sub);
   }};
  }
 }
 const context=vm.createContext({Request,Response,Headers,Date,console:{error(){},log(){}},
  process:{env:{STRIPE_SECRET_KEY:"sk_test_synthetic_no_network",STRIPE_WEBHOOK_SECRET:secret,
   NEXT_PUBLIC_SUPABASE_URL:"https://synthetic.invalid",SUPABASE_SERVICE_ROLE_KEY:"synthetic-no-network"}}});
 const module=new vm.SourceTextModule(code,{context,identifier:route});
 await module.link(async name=>{
  let values;
  if(name==="next/server")values={NextResponse:{json:(body,init)=>Response.json(body,init)}};
  else if(name==="stripe")values={default:LocalStripe};
  else if(name==="@supabase/supabase-js")values={createClient:()=>database(s)};
  else throw Error("Unexpected import "+name);
  return new vm.SyntheticModule(Object.keys(values),function(){for(const [k,v] of Object.entries(values))this.setExport(k,v)},{context});
 });
 await module.evaluate();return module.namespace.POST;
}
async function invoke(s,options={},handler){
 const payload=JSON.stringify(s.event);
 let body=payload;
 let signature=sdk.webhooks.generateTestHeaderString({payload,secret:options.wrongSecret?"whsec_other_fixture":secret,
  timestamp:options.expired?Math.floor(Date.now()/1000)-1000:Math.floor(Date.now()/1000)});
 if(options.tampered)body=payload+" ";
 if(options.missing)signature=null;
 const headers={"content-type":"application/json"};if(signature)headers["stripe-signature"]=signature;
 const response=await (handler??await load(s))(new Request("https://synthetic.invalid/api/stripe/webhook",{method:"POST",body,headers}));
 return {status:response.status,body:await response.json()};
}
let passed=0,failed=0;
async function check(name,fn){try{await fn();passed++;console.log("PASS",name)}catch(e){failed++;console.error("FAIL",name,e.message)}}
for(const option of ["wrongSecret","expired","tampered","missing"])await check(option+" rejected before database",async()=>{
 const s=fixture(),r=await invoke(s,{[option]:true});assert.equal(r.status,400);assert.equal(s.dbCalls,0);
});
await check("valid signed lifecycle reconciles owned subscription",async()=>{
 const s=fixture(),r=await invoke(s);assert.equal(r.status,200);assert.equal(s.writes.length,1);assert.equal(s.binding[tierKey],"plus");
});
await check("initial checkout binds owned subscription",async()=>{
 const s=fixture();s.binding.stripe_subscription_id=null;s.event.type="checkout.session.completed";
 s.event.data.object={mode:"subscription",subscription:"sub_fixture",customer:"cus_fixture",metadata:{company_id:company,ridgefront_app:app}};
 const r=await invoke(s);assert.equal(r.status,200);assert.equal(s.binding.stripe_subscription_id,"sub_fixture");assert.equal(s.writes.length,1);
});
const denied=[
 ["foreign price",s=>s.sub.items.data[0].price.id="price_foreign"],
 ["foreign event company",s=>s.event.data.object.metadata.company_id="company_foreign"],
 ["foreign subscription company",s=>s.sub.metadata.company_id="company_foreign"],
 ["conflicting subscription app",s=>s.sub.metadata.ridgefront_app="marketing"],
 ["conflicting event app",s=>s.event.data.object.metadata.ridgefront_app="marketing"],
 ["foreign event customer",s=>s.event.data.object.customer="cus_foreign"],
 ["different stored subscription",s=>s.binding.stripe_subscription_id="sub_other"],
 ["unbound lifecycle",s=>s.binding.stripe_subscription_id=null],
 ["multiple subscription items",s=>s.sub.items.data.push({price:{id:"price_fixture"}})],
 ["truncated subscription items",s=>s.sub.items.has_more=true],
 ["missing price",s=>s.sub.items.data[0].price={}]
];
for(const [name,change] of denied)await check(name+" makes no billing/log write",async()=>{
 const s=fixture();change(s);const r=await invoke(s);assert.equal(r.status,200);assert.equal(r.body.ignored,true);assert.equal(s.writes.length,0);assert.equal(s.events.size,0);
});
for(const modern of [false,true])await check((modern?"modern":"legacy")+" invoice subscription reference",async()=>{
 const s=fixture();s.event.type="invoice.payment_succeeded";
 s.event.data.object={customer:"cus_fixture",...(modern?{parent:{subscription_details:{subscription:{id:"sub_fixture"}}}}:{subscription:"sub_fixture"})};
 const r=await invoke(s);assert.equal(r.status,200);assert.equal(s.writes.length,1);
});
await check("old active event uses current canceled Stripe state",async()=>{
 const s=fixture();s.sub.status="canceled";s.event.data.object.status="active";
 const r=await invoke(s);assert.equal(r.status,200);assert.equal(s.binding[tierKey],"starter");assert.equal(s.binding.stripe_subscription_id,null);
});
await check("retired price cancellation still revokes the prior binding",async()=>{
 const s=fixture();s.binding[tierKey]="pro";s.sub.status="canceled";s.sub.items.data[0].price.id="price_retired";
 const r=await invoke(s);assert.equal(r.status,200);assert.equal(s.binding[tierKey],"starter");assert.equal(s.binding.stripe_subscription_id,null);
});
for(const status of ["incomplete","unpaid","paused","unknown"])await check(status+" never upgrades to paid",async()=>{
 const s=fixture();s.sub.status=status;const r=await invoke(s);assert.equal(r.status,200);assert.equal(s.binding[tierKey],"starter");
});
await check("duplicate signed event does not reapply billing patch",async()=>{
 const s=fixture(),handler=await load(s);await invoke(s,{},handler);const r=await invoke(s,{},handler);
 assert.equal(r.status,200);assert.equal(r.body.duplicate,true);assert.equal(s.writes.length,1);
});
await check("concurrent snapshot change refuses stale update",async()=>{
 const s=fixture();s.casRace=true;const r=await invoke(s);assert.equal(r.status,500);assert.equal(s.writes.length,0);
 if(app==="workteams")assert.equal(s.events.has("evt_fixture"),false);
 else assert.equal(s.events.get("evt_fixture").processed_at,null);
});
for(const flag of ["lookupError","priceError"])await check(flag+" is retryable without event write",async()=>{
 const s=fixture();s[flag]=true;const r=await invoke(s);assert.equal(r.status,500);assert.equal(s.writes.length,0);assert.equal(s.events.size,0);
});
if(app==="workteams")for(const flag of ["rpcError","rpcThrow"])await check(flag+" refuses non-atomic fallback and returns sanitized retry",async()=>{
 const s=fixture();s[flag]=true;const r=await invoke(s);assert.equal(r.status,500);assert.equal(s.writes.length,0);assert.equal(s.events.size,0);
 assert.equal(r.body.error,"Subscription reconciliation failed");
});
console.log(JSON.stringify({app,passed,failed,actualStripeSDK:Stripe.PACKAGE_VERSION,
 scope:"actual handler and HMAC; synthetic Stripe subscription API and database; no network or charges"}));
if(failed)process.exitCode=1;
