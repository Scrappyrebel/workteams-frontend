import assert from "node:assert/strict";
import fs from "node:fs";
import { PGlite } from "@electric-sql/pglite";
const read=p=>fs.readFileSync(new URL("../"+p,import.meta.url),"utf8");
const code=read("lib/tiers.js").replace(/^import .*;\s*$/gm,"").replaceAll("export ","");
const tier=new Function(code+"\nreturn entitledTier;")();
const pg=new PGlite();
await pg.exec("create role authenticated; create role anon; create table public.companies(id uuid primary key,is_complimentary boolean,tier text,subscription_status text);");
await pg.exec(read("docs/sql/20261222160000_no_trial_entitlement_REVIEW_ONLY.sql"));
const id="10000000-0000-4000-8000-000000000001";
for(const c of [
 {tier:"pro",subscription_status:"trialing",is_complimentary:false,expect:"starter"},
 {tier:"plus",subscription_status:"trialing",is_complimentary:false,expect:"starter"},
 {tier:"pro",subscription_status:"active",is_complimentary:false,expect:"pro"},
 {tier:"plus",subscription_status:"active",is_complimentary:false,expect:"plus"},
 {tier:"pro",subscription_status:"past_due",is_complimentary:false,expect:"starter"},
 {tier:"pro",subscription_status:"none",is_complimentary:false,expect:"starter"},
 {tier:"starter",subscription_status:"trialing",is_complimentary:true,expect:"pro"},
 {tier:"starter",subscription_status:"none",is_complimentary:true,expect:"pro"},
]){
 await pg.query("insert into public.companies values($1,$2,$3,$4) on conflict(id) do update set is_complimentary=excluded.is_complimentary,tier=excluded.tier,subscription_status=excluded.subscription_status",[id,c.is_complimentary,c.tier,c.subscription_status]);
 assert.equal(tier(c),c.expect);
 await pg.exec("set role authenticated");
 for(const required of ["starter","plus","pro"]){
  const r=await pg.query("select public.company_tier_meets($1,$2) as allowed",[id,required]);
  assert.equal(r.rows[0].allowed,["starter","plus","pro"].indexOf(c.expect)>=[ "starter","plus","pro"].indexOf(required));
 }
 await pg.exec("reset role");
 console.log("PASS matching app and database entitlement",c);
}
await pg.exec("set role anon");
await assert.rejects(pg.query("select public.company_tier_meets($1,'pro')",[id]),/permission denied/);
await pg.close();
console.log("PASS no anonymous execute grant");
const subscribe=read("app/api/stripe/subscribe/route.js");
assert.ok(!subscribe.includes("trial_period_days"));
assert.ok(!subscribe.includes("trial_settings"));
assert.ok(subscribe.includes('if(status!=="active")'));
const ui=read("app/app/[companyId]/plans/page.js");
assert.ok(!ui.includes("7-day free trial"));
assert.ok(!ui.includes("trial has started"));
const copy=read("lib/public-i18n.mjs");
assert.ok(!/7-day free trial|prueba gratis de 7 d[ií]as|no card required|no se requiere tarjeta|free for [0-9]+ days|gratis por [0-9]+ d[ií]as/i.test(copy));
console.log("PASS no trial creation or advertised trial");
for(const endpoint of ["change-plan","setup-intent","set-payment-method","portal"]){
 const source=read("app/api/stripe/"+endpoint+"/route.js").replace(/^import .*;\s*$/gm,"").replace("export async function POST","async function POST");
 let writes=0;
 const forbidden=()=>{writes++;throw Error("Provider write reached");};
 class Stripe {constructor(){
  this.subscriptions={retrieve:async()=>({id:"sub_legacy",status:"trialing"}),update:forbidden};
  this.customers={update:forbidden};
  this.paymentMethods={retrieve:forbidden,attach:forbidden};
  this.setupIntents={create:forbidden};
  this.billingPortal={sessions:{create:forbidden}};
 }}
 const client=()=>({auth:{getUser:async()=>({data:{user:{id:"owner"}}})},from(table){return {select(){return this},eq(){return this},single:async()=>({data:table==="company_members"?{role:"owner"}:table==="companies"?{stripe_customer_id:"cus_legacy",stripe_subscription_id:"sub_legacy"}:{stripe_price_id:"price_fake"}})}}});
 const POST=new Function("NextResponse","Stripe","createClient","checkRateLimit","clientIp","getAppUrl","process","console",source+"\nreturn POST")({json:(data,opt)=>({data,status:opt?.status??200})},Stripe,client,()=>({ok:true}),()=>"fake",()=>"https://example.invalid",{env:{}},{error:()=>{}});
 const r=await POST({headers:{get:()=>"Bearer sample"},json:async()=>({companyId:"company",tier:"plus",paymentMethodId:"pm_fake"})});
 assert.equal(r.status,409,endpoint); assert.equal(writes,0,endpoint);
 console.log("PASS legacy arrangement blocks mutating billing endpoint",endpoint);
}
