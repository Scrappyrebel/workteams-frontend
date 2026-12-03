// Actual WorkTeams plan-change route, synthetic auth/DB/Stripe I/O only.
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import {randomUUID} from "node:crypto";
const source=fs.readFileSync("app/api/stripe/change-plan/route.js","utf8");
const clone=v=>structuredClone(v);
const companyId="00000000-0000-4000-8000-000000000001";
function fixture(){
 let release;const barrier=new Promise(r=>{release=r;});
 return {company:{id:companyId,stripe_customer_id:"cus_fixture",stripe_subscription_id:"sub_fixture",tier:"starter",subscription_status:"active",is_complimentary:false},
 sub:{id:"sub_fixture",customer:"cus_fixture",status:"active",cancel_at_period_end:false,pending_update:null,
  metadata:{company_id:companyId,ridgefront_app:"workteams"},items:{has_more:false,data:[{id:"si_fixture",price:{id:"price_old"}}]}},
 plan:null,purchase:null,updates:0,reads:0,retrievals:0,companyWrites:0,owner:true,tableError:false,
 race:false,barrier,release,ambiguous:false,failSave:false,drift:false,options:[]};
}
function db(s){
 return {auth:{getUser:async()=>({data:{user:{id:"user_fixture"}}})},from(table){
  let operation="read",patch,filters={},nullFields=[];
  const exec=()=>{
   if(table==="company_members")return {data:{role:s.owner?"owner":"employee"},error:null};
   if(table==="companies"){
    if(operation==="read"){
     s.reads++;if(s.drift&&s.reads===2)s.company.tier="pro";
     return {data:clone(s.company),error:null};
    }
    if(s.failSave){s.failSave=false;return {data:null,error:{}};}
    if(Object.entries(filters).some(([k,v])=>s.company[k]!==v)||nullFields.some(k=>s.company[k]!=null))return {data:null,error:null};
    Object.assign(s.company,patch);s.companyWrites++;return {data:{id:companyId},error:null};
   }
   if(table==="product_tiers"){
    if(filters.tier)return {data:{stripe_price_id:filters.tier==="plus"?"price_plus":filters.tier==="pro"?"price_pro":"price_old"},error:null};
    return {data:{tier:filters.stripe_price_id==="price_old"?"starter":filters.stripe_price_id==="price_plus"?"plus":"pro"},error:null};
   }
   if(table==="workteams_purchase_attempts")return {data:s.purchase,error:null};
   if(table==="workteams_plan_changes"){
    if(s.tableError)return {data:null,error:{}};
    if(operation==="read")return {data:s.plan&&!s.plan.completed_at?clone(s.plan):null,error:null};
    if(operation==="insert"){
     if(s.plan&&!s.plan.completed_at)return {data:null,error:{code:"23505"}};
     s.plan=clone(patch);return {data:{id:patch.id},error:null};
    }
    if(!s.plan||filters.id!==s.plan.id||s.plan.completed_at)return {data:null,error:null};
    Object.assign(s.plan,patch);return {data:{id:s.plan.id},error:null};
   }
   throw Error("Unexpected table "+table);
  };
  const q={select(){return q},eq(k,v){filters[k]=v;return q},is(k,v){assert.equal(v,null);nullFields.push(k);return q},
   update(v){operation="update";patch=v;return q},insert(v){operation="insert";patch=v;return q},
   single:async()=>exec(),maybeSingle:async()=>exec(),then(resolve,reject){return Promise.resolve().then(exec).then(resolve,reject)}};
  return q;
 }};
}
async function handler(s){
 class Stripe{
  constructor(){this.subscriptions={
   retrieve:async()=>{s.retrievals++;const snapshot=clone(s.sub);
    if(s.race&&s.retrievals<=2){if(s.retrievals===2)s.release();await s.barrier;}return snapshot;},
   update:async(_id,patch,options)=>{
    s.updates++;s.options.push(options);s.sub.items.data[0].price.id=patch.items[0].price;
    if(patch.metadata)s.sub.metadata=clone(patch.metadata);
    if(s.ambiguous){s.ambiguous=false;throw Error("synthetic uncertain result");}
    return clone(s.sub);
   }};}
 }
 const context=vm.createContext({Request,Response,Headers,Date,console:{error(){}},process:{env:{
  NEXT_PUBLIC_SUPABASE_URL:"https://fixture.invalid",NEXT_PUBLIC_SUPABASE_ANON_KEY:"synthetic",SUPABASE_SERVICE_ROLE_KEY:"synthetic",STRIPE_SECRET_KEY:"sk_test_synthetic"}}});
 const module=new vm.SourceTextModule(source,{context});
 await module.link(async name=>{
  let exports;
  if(name==="next/server")exports={NextResponse:{json:(data,init)=>Response.json(data,init)}};
  else if(name==="stripe")exports={default:Stripe};
  else if(name==="@supabase/supabase-js")exports={createClient:()=>db(s)};
  else if(name==="node:crypto")exports={randomUUID};
  else if(name.includes("rate-limit"))exports={checkRateLimit:()=>({ok:true}),clientIp:()=>"fixture"};
  else throw Error("Unexpected import "+name);
  return new vm.SyntheticModule(Object.keys(exports),function(){for(const [k,v] of Object.entries(exports))this.setExport(k,v)},{context});
 });
 await module.evaluate();return module.namespace.POST;
}
async function call(post,tier="plus"){
 const response=await post(new Request("https://fixture.invalid/api/stripe/change-plan",{method:"POST",
  headers:{authorization:"Bearer synthetic","content-type":"application/json"},body:JSON.stringify({companyId,tier})}));
 return {status:response.status,body:await response.json()};
}
let passed=0,failed=0;
async function check(name,fn){try{await fn();console.log("PASS",name);passed++;}catch(e){console.error("FAIL",name,e.message);failed++;}}
await check("two competing plan changes submit at most one Stripe mutation",async()=>{
 const s=fixture();s.race=true;const post=await handler(s),results=await Promise.all([call(post),call(post)]);
 assert.equal(s.updates,1);assert.equal(results.filter(r=>r.status===200).length,1);
 assert.equal(results.filter(r=>r.status===409).length,1);
});
await check("uncertain result blocks another target and retries exact result without charging again",async()=>{
 const s=fixture();s.ambiguous=true;const post=await handler(s);
 assert.ok((await call(post)).status>=400);assert.equal((await call(post,"pro")).status,409);
 assert.equal(s.updates,1);assert.equal((await call(post)).status,200);assert.equal(s.updates,1);
 assert.ok(s.plan.completed_at);assert.match(s.options[0].idempotencyKey,/^wt-plan-change-/);
});
await check("nonowner is denied before provider lookup",async()=>{
 const s=fixture();s.owner=false;const r=await call(await handler(s));assert.equal(r.status,403);assert.equal(s.retrievals,0);assert.equal(s.updates,0);
});
for(const [name,change] of [
 ["conflicting app",s=>s.sub.metadata.ridgefront_app="marketing"],
 ["wrong customer",s=>s.sub.customer="cus_foreign"],
 ["multiple items",s=>s.sub.items.data.push({id:"si_other",price:{id:"price_old"}})],
 ["cancel pending",s=>s.sub.cancel_at_period_end=true],
 ["payment pending",s=>s.sub.pending_update={}],
 ["unpaid status",s=>s.sub.status="unpaid"]
])await check(name+" cannot mutate Stripe",async()=>{
 const s=fixture();change(s);const r=await call(await handler(s));assert.equal(r.status,409);assert.equal(s.updates,0);
});
await check("missing reservation schema fails before mutation",async()=>{
 const s=fixture();s.tableError=true;const r=await call(await handler(s));assert.equal(r.status,503);assert.equal(s.updates,0);
});
await check("fresh company drift blocks Stripe mutation",async()=>{
 const s=fixture();s.drift=true;const r=await call(await handler(s));assert.equal(r.status,409);assert.equal(s.updates,0);
});
await check("DB confirmation failure reconciles via same durable attempt",async()=>{
 const s=fixture();s.failSave=true;const post=await handler(s);
 assert.ok((await call(post)).status>=400);assert.equal(s.updates,1);assert.ok(!s.plan.completed_at);
 assert.equal((await call(post)).status,200);assert.equal(s.updates,1);assert.ok(s.plan.completed_at);
});
await check("completed same-price retry has no second provider mutation",async()=>{
 const s=fixture(),post=await handler(s);assert.equal((await call(post)).status,200);
 assert.equal((await call(post)).status,200);assert.equal(s.updates,1);
});
console.log(JSON.stringify({passed,failed,scope:"actual plan handler; synthetic provider and DB; native constraints tested separately"}));
if(failed)process.exitCode=1;
