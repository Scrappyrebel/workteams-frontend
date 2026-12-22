import assert from "node:assert/strict";
import fs from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { confirmedPaidInvoice } from "../lib/stripe-paid-invoice.mjs";

const sql=fs.readFileSync(new URL("../docs/sql/20261222081000_subscription_attempts_REVIEW_ONLY.sql",import.meta.url),"utf8");
const body=fs.readFileSync(new URL("../app/api/stripe/subscribe/route.js",import.meta.url),"utf8").replace(/^import .*;\s*$/gm,"").replace("export async function POST","async function POST");
const compile=new Function("NextResponse","Stripe","createClient","checkRateLimit","clientIp","process","console","confirmedPaidInvoice",body+"\nreturn POST;");
const COMPANY="10000000-0000-4000-8000-000000000001";
const CUSTOMER="cus_synthetic";
const PRICE="price_synthetic";
async function fixture({customer=CUSTOMER,existing=null,lookupError=false,role="owner",status="active",complimentary=false,hasCard=true,providerAmount=4500,invoicePatch={}}={}){
 const pg=new PGlite(); await pg.exec(`create role anon; create role authenticated; create role service_role bypassrls;
 create table public.companies(id uuid primary key,name text,stripe_customer_id text,stripe_subscription_id text,subscription_status text,tier text,is_complimentary boolean default false);
 grant select,update on public.companies to service_role;
 insert into public.companies values('${COMPANY}','Synthetic',${customer?"'"+customer+"'":"null"},${existing?"'"+existing+"'":"null"},'none','starter',${complimentary});`);
 await pg.exec(sql); await pg.exec('set role service_role');
 const fixtures={subWrites:[],customerWrites:[],subscriptions:[],openSessions:[],lookupError,lostResponse:false,lostCustomer:false,finishFail:false,hiddenReads:false,noCreate:false,role,status,hasCard,providerAmount,invoicePatch};
 if(existing) fixtures.subscriptions.push({id:existing,customer:CUSTOMER,status:"active",items:{data:[{price:{id:PRICE}}]},metadata:{company_id:COMPANY}});
 const customers=new Map(),subs=new Map();
 class Stripe {constructor(){
   this.invoices={retrieve:async id=>{
     const sub=fixtures.subscriptions.find(s=>s.latest_invoice===id);
     if(!sub)throw Error("unknown invoice");
     return {id,customer:CUSTOMER,parent:{subscription_details:{subscription:sub.id}},status:"paid",currency:"usd",amount_paid:4500,amount_remaining:0,lines:{data:[{pricing:{price_details:{price:PRICE}},parent:{subscription_item_details:{subscription:sub.id,subscription_item:"si_exact"}},amount:4500,quantity:1}]},...fixtures.invoicePatch};
   }};
   this.prices={retrieve:async()=>({active:true,currency:"usd",recurring:{interval:"month",interval_count:1},unit_amount:fixtures.providerAmount})};
   this.paymentMethods={retrieve:async()=>({customer:CUSTOMER,type:"card"})};
   this.customers={retrieve:async()=>({id:CUSTOMER,invoice_settings:{default_payment_method:fixtures.hasCard?"pm_test":null}}),create:async(args,opts)=>{fixtures.customerWrites.push(opts.idempotencyKey); if(!customers.has(opts.idempotencyKey)) customers.set(opts.idempotencyKey,{id:CUSTOMER});if(fixtures.lostCustomer){fixtures.lostCustomer=false;throw Error("customer saved, response lost")}return customers.get(opts.idempotencyKey)}};
   this.checkout={sessions:{list:async function*(){yield* fixtures.openSessions}}};
   this.subscriptions={
     retrieve:async id=>{if(fixtures.lookupError) throw Error("timeout");const s=fixtures.subscriptions.find(x=>x.id===id);if(!s)throw Error("not found");return s},
     list:async function*(){if(fixtures.lookupError)throw Error("list timeout");if(!fixtures.hiddenReads)yield* fixtures.subscriptions;},
     create:async(args,opts)=>{assert.equal(args.payment_behavior,"error_if_incomplete");assert.equal(args.default_payment_method,"pm_test");assert.ok(!("trial_period_days" in args));assert.ok(!("trial_settings" in args));fixtures.subWrites.push(opts.idempotencyKey);
       await new Promise(resolve=>setTimeout(resolve,8));
       if(!subs.has(opts.idempotencyKey)){const s={id:"sub_"+subs.size,customer:args.customer,status:fixtures.status,items:{data:[{id:"si_exact",price:{id:args.items[0].price},quantity:1}]},latest_invoice:"in_"+subs.size,metadata:args.metadata,trial_end:2000000000};subs.set(opts.idempotencyKey,s);fixtures.subscriptions.push(s);}
       if(fixtures.lostResponse){fixtures.lostResponse=false;throw Error("saved then response lost")}
       return subs.get(opts.idempotencyKey);
     }
   };
 }}
 async function rpc(name,args){
   if(name==="wt_billing_finish"&&fixtures.finishFail){fixtures.finishFail=false;return {error:{message:"synthetic db failure"}}}
   const v=Object.values(args);
   try{const r=await pg.query("select public."+name+"("+v.map((_,i)=>"$"+(i+1)).join(",")+") as result",v);return {data:r.rows[0].result,error:null}}catch(error){return {error}}
 }
 function createClient(){return {rpc,auth:{getUser:async()=>({data:{user:{id:"test-owner",email:"test@example.invalid"}}})},from(table){return {select(){return this},eq(){return this},single:async()=>({data:table==="company_members"?{role:fixtures.role}:{stripe_price_id:PRICE},error:null})}}}}
 const POST=compile({json:(data,opt)=>({data,status:opt?.status??200})},Stripe,createClient,()=>({ok:true}),()=> "synthetic",{env:{}},{error:()=>{}},confirmedPaidInvoice);
 const req=(tier="starter",confirmPayment=true,confirmedAmountCents=4500)=>({json:async()=>({companyId:COMPANY,tier,confirmPayment,confirmedAmountCents}),headers:{get:()=> "Bearer synthetic"}});
 return {...fixtures, f:fixtures, POST,req,pg,close:()=>pg.close(),row:async()=>(await pg.query("select * from public.companies")).rows[0]};
}
async function run(label,fn){await fn(); console.log("PASS",label)}
await run("simultaneous different-tier requests: one provider create, active status stored accurately",async()=>{const x=await fixture();try{const r=await Promise.all([x.POST(x.req()),x.POST(x.req("plus"))]); assert.equal(x.subWrites.length,1);assert.deepEqual(r.map(v=>v.status).sort(),[200,409]);assert.equal((await x.row()).subscription_status,"active");assert.equal((await x.POST(x.req())).status,409);assert.equal(x.subWrites.length,1)}finally{await x.close()}});
await run("existing subscription timeout fails closed",async()=>{const x=await fixture({existing:"sub_existing",lookupError:true});try{assert.equal((await x.POST(x.req())).status,503);assert.equal(x.subWrites.length,0)}finally{await x.close()}});
await run("unknown provider outcome reconciles exact existing attempt",async()=>{const x=await fixture();try{x.f.lostResponse=true;assert.equal((await x.POST(x.req())).status,503);assert.equal((await x.POST(x.req())).status,200);assert.equal(x.subWrites.length,1);assert.equal((await x.row()).subscription_status,"active")}finally{await x.close()}});
await run("same idempotency key under unknown outcome and lagged list",async()=>{const x=await fixture();try{x.f.lostResponse=true;assert.equal((await x.POST(x.req())).status,503);x.f.hiddenReads=true;assert.equal((await x.POST(x.req())).status,200);assert.equal(x.subWrites.length,2);assert.equal(new Set(x.subWrites).size,1);assert.equal(x.subscriptions.length,1)}finally{await x.close()}});
await run("database write failure recovers existing provider record, no duplicate",async()=>{const x=await fixture();try{x.f.finishFail=true;assert.equal((await x.POST(x.req())).status,503);assert.equal((await x.POST(x.req())).status,200);assert.equal(x.subWrites.length,1)}finally{await x.close()}});
await run("customer lost response recovers stable customer idempotency key",async()=>{const x=await fixture({customer:null});try{x.f.lostCustomer=true;assert.equal((await x.POST(x.req())).status,503);assert.equal((await x.POST(x.req())).status,200);assert.equal(new Set(x.customerWrites).size,1);assert.equal(x.customerWrites.length,2);assert.equal(x.subWrites.length,1)}finally{await x.close()}});
await run("past_due or incomplete is not active and blocks a second subscription",async()=>{for(const status of ["past_due","incomplete","paused","unpaid","trialing"]){const x=await fixture({status});try{assert.equal((await x.POST(x.req())).status,409);assert.equal((await x.row()).subscription_status,status==="unpaid"?"past_due":status);assert.equal((await x.POST(x.req())).status,409);assert.equal(x.subWrites.length,1)}finally{await x.close()}}});
await run("terminal canceled previous subscription permits legitimate new attempt",async()=>{const x=await fixture({existing:"sub_existing",status:"active"});try{x.subscriptions[0].status="canceled";assert.equal((await x.POST(x.req())).status,200);assert.equal((await x.row()).subscription_status,"active");assert.equal(x.subWrites.length,1)}finally{await x.close()}});
await run("old open subscription checkout blocks new creation",async()=>{const x=await fixture();try{x.openSessions.push({mode:"subscription"});assert.equal((await x.POST(x.req())).status,503);assert.equal(x.subWrites.length,0)}finally{await x.close()}});
await run("expired idempotency window prevents writes even when prior result invisible",async()=>{const x=await fixture();try{x.f.lostResponse=true;assert.equal((await x.POST(x.req())).status,503);await x.pg.exec("update public.billing_subscription_attempts set created_at=clock_timestamp()-interval '25 hours'");x.f.hiddenReads=true;assert.equal((await x.POST(x.req())).status,503);assert.equal(x.subWrites.length,1);x.f.hiddenReads=false;assert.equal((await x.POST(x.req())).status,200);assert.equal(x.subWrites.length,1)}finally{await x.close()}});
await run("nonowner and complimentary never perform provider writes",async()=>{for(const opts of [{role:"employee"},{complimentary:true}]){const x=await fixture(opts);try{assert.ok([403,409].includes((await x.POST(x.req())).status));assert.equal(x.subWrites.length,0)}finally{await x.close()}}});
await run("anon and authenticated cannot read attempts or execute RPCs",async()=>{const x=await fixture();try{await x.pg.exec("reset role");for(const role of ["anon","authenticated"]){await x.pg.exec("set role "+role);await assert.rejects(x.pg.query("select * from public.billing_subscription_attempts"),/permission denied/);await assert.rejects(x.pg.query("select public.wt_billing_claim($1,'starter','price','email')",[COMPANY]),/permission denied/);await x.pg.exec("reset role");}}finally{await x.close()}});
await run("same-tier double tap is a single provider operation",async()=>{const x=await fixture();try{const r=await Promise.all([x.POST(x.req()),x.POST(x.req())]);assert.deepEqual(r.map(v=>v.status).sort(),[200,409]);assert.equal(x.subWrites.length,1)}finally{await x.close()}});
await run("expired lease reclaims same attempt, stale lease cannot authorize create",async()=>{const x=await fixture();try{const r=await x.pg.query("select public.wt_billing_claim($1,'starter','price_synthetic','email') as result",[COMPANY]);const a=r.rows[0].result.attempt;await x.pg.exec("update public.billing_subscription_attempts set lease_until=clock_timestamp()-interval '1 second'");const r2=await x.pg.query("select public.wt_billing_claim($1,'starter','price_synthetic','email') as result",[COMPANY]);const b=r2.rows[0].result.attempt;assert.equal(b.attempt_id,a.attempt_id);assert.notEqual(b.lease_token,a.lease_token);const r3=await x.pg.query("select public.wt_billing_authorize_create($1,$2,$3) as result",[COMPANY,a.attempt_id,a.lease_token]);assert.equal(r3.rows[0].result,false)}finally{await x.close()}});
const checkout=fs.readFileSync(new URL("../app/api/stripe/checkout/route.js",import.meta.url),"utf8").replace(/^import .*;\s*$/gm,"").replace("export async function POST","async function POST");
assert.equal((await new Function("NextResponse",checkout+"\nreturn POST")({json:(data,opt)=>({data,status:opt.status})})()).status,410);
console.log("PASS legacy hosted subscription checkout cannot bypass guard");

await run("no card: zero subscription writes, card setup can precede separate confirmation",async()=>{const x=await fixture({hasCard:false,customer:null});try{const r=await x.POST(x.req());assert.equal(r.status,409);assert.equal(r.data.setupRequired,true);assert.equal(x.subWrites.length,0);assert.equal(x.customerWrites.length,1);x.f.hasCard=true;assert.equal((await x.POST(x.req("starter",false))).status,409);assert.equal(x.subWrites.length,0);assert.equal((await x.POST(x.req())).status,200);assert.equal(x.subWrites.length,1)}finally{await x.close()}});
await run("price changed or no explicit payment confirmation: no provider subscription",async()=>{const x=await fixture();try{assert.equal((await x.POST(x.req("starter",false))).status,409);assert.equal((await x.POST(x.req("starter",true,3000))).status,409);assert.equal(x.subWrites.length,0)}finally{await x.close()}});
await run("existing provider trial never creates another subscription or grants active access",async()=>{const x=await fixture({existing:"sub_legacy"});try{x.subscriptions[0].status="trialing"; assert.equal((await x.POST(x.req())).status,409);assert.equal(x.subWrites.length,0);assert.equal(x.customerWrites.length,0)}finally{await x.close()}});

await run("provider active but zero/unpaid/mismatched invoice never completes or grants paid access; positive matching retry reconciles once",async()=>{
 for(const [label,invoicePatch] of Object.entries({
   zero:{amount_paid:0},unpaid:{status:"open",amount_remaining:4500},wrongCustomer:{customer:"cus_other"},
   wrongSub:{parent:{subscription_details:{subscription:"sub_other"}}},wrongId:{id:"in_other"},
   wrongPrice:{lines:{data:[{pricing:{price_details:{price:"price_other"}},parent:{subscription_item_details:{subscription:"sub_0",subscription_item:"si_exact"}},amount:4500,quantity:1}]}},
   wrongItem:{lines:{data:[{pricing:{price_details:{price:PRICE}},parent:{subscription_item_details:{subscription:"sub_0",subscription_item:"si_other"}},amount:4500,quantity:1}]}},
   incompleteLines:{lines:{data:[{pricing:{price_details:{price:PRICE}},amount:4500,quantity:1}],has_more:true}},
 })){
   const x=await fixture({invoicePatch});try{
     const first=await x.POST(x.req("pro"));assert.equal(first.status,409,label);assert.equal(first.data.status,"payment_unverified",label);
     const row=await x.row();assert.equal(row.subscription_status,"none",label);assert.equal(row.tier,"starter",label);
     assert.equal((await x.pg.query("select count(*)::int as count from public.billing_subscription_attempts")).rows[0].count,1,label);
     assert.equal((await x.POST(x.req("pro"))).status,409,label);assert.equal(x.subWrites.length,1,label);
     x.f.invoicePatch={};assert.equal((await x.POST(x.req("pro"))).status,200,label);
     assert.equal((await x.row()).subscription_status,"active",label);assert.equal((await x.row()).tier,"pro",label);
     assert.equal(x.subWrites.length,1,label);
   }finally{await x.close()}
 }
});
await run("lease RPC itself refuses active finalization without paid invoice identifier",async()=>{
 const x=await fixture();try{
  const result=await x.pg.query("select public.wt_billing_claim($1,'pro','price_synthetic','email') as result",[COMPANY]);const a=result.rows[0].result.attempt;
  const r=await x.pg.query("select public.wt_billing_finish($1,$2,$3,$4,'sub_fake','active',null) as result",[COMPANY,a.attempt_id,a.lease_token,CUSTOMER]);
  assert.equal(r.rows[0].result,false);assert.equal((await x.row()).subscription_status,"none");
 }finally{await x.close()}
});
