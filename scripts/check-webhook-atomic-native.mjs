// Actual signed route + real service-only SQL; synthetic Stripe provider only.
// Fresh localhost fixture only; accepts no remote DB URL or API credentials.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import {fileURLToPath} from "node:url";
import {createRequire} from "node:module";
const require=createRequire(import.meta.url),pg=require("pg"),Stripe=require("stripe");
assert.equal(process.env.WORKTEAMS_ATOMIC_NATIVE_TEST,"local_disposable_only");
const cfg={host:"127.0.0.1",port:55432,user:"postgres",password:"atomic-local-test-only",
 database:"wt_atomic_webhook_test",connectionTimeoutMillis:2000,query_timeout:10000};
const source=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"..");
const admin=new pg.Client({...cfg,database:"postgres"});
await admin.connect();
const expectedServer = process.env.WORKTEAMS_ATOMIC_FIXTURE_ADDRESS ?? "127.0.0.1";
assert.equal((await admin.query("select host(inet_server_addr()) as addr")).rows[0].addr, expectedServer);
await admin.query("create database wt_atomic_webhook_test");await admin.end();
const db=new pg.Client(cfg);await db.connect();
const fresh=(await db.query("select (select count(*)::int from pg_tables where schemaname='public') as tables,(select count(*)::int from pg_roles where rolname in ('anon','authenticated','service_role')) as roles")).rows[0];
assert.deepEqual(fresh,{tables:0,roles:0});
await db.query([
 "create role anon nologin;create role authenticated nologin;create role service_role nologin bypassrls;",
 "create table public.companies(id uuid primary key,tier text,stripe_customer_id text,stripe_subscription_id text,subscription_status text,is_complimentary boolean not null default false);",
 "create table public.product_tiers(tier text,stripe_price_id text);",
 "create table public.stripe_webhook_events(event_id text primary key,type text,created_at timestamptz not null default now(),processed_at timestamptz);",
 "grant select on public.companies,public.product_tiers to service_role;",
 "create table public.fixture_updates(company_id uuid);create table public.fixture_fault(stage text);",
 "create function public.fixture_company_audit() returns trigger language plpgsql as $f$ begin insert into public.fixture_updates values(new.id);return new;end $f$;",
 "create trigger fixture_company_audit after update on public.companies for each row execute function public.fixture_company_audit();",
 "create function public.fixture_completion_fault() returns trigger language plpgsql as $f$ begin if exists(select 1 from public.fixture_fault where stage='completion') then raise exception 'synthetic completion failure';end if;return new;end $f$;",
 "create trigger fixture_completion_fault before update on public.stripe_webhook_events for each row execute function public.fixture_completion_fault();",
 "insert into public.product_tiers values('plus','price_fixture');"
].join("\n"));
await db.query(fs.readFileSync(path.join(source,"docs/billing/workteams-webhook-reconciliation-review-candidate.sql"),"utf8"));
const A="00000000-0000-4000-8000-000000000101",B="00000000-0000-4000-8000-000000000102";
await db.query("insert into public.companies(id,tier,stripe_customer_id,stripe_subscription_id,subscription_status) values($1,'starter','cus_fixture','sub_fixture','active'),($2,'starter','cus_other','sub_other','active')",[A,B]);
let sub,barrier=null,rpcCalls=0,checks=0;
function provider(){return {id:"sub_fixture",customer:"cus_fixture",status:"active",metadata:{company_id:A,ridgefront_app:"workteams"},items:{has_more:false,data:[{price:{id:"price_fixture"}}]}};}
function pairBarrier(){let arrived=0,release;const done=new Promise(r=>release=r);return async()=>{if(++arrived===2)release();await done;};}
async function reset(){
 await db.query("truncate public.workteams_subscription_reconciliations,public.stripe_webhook_events,public.fixture_updates,public.fixture_fault");
 await db.query("update public.companies set tier='starter',stripe_subscription_id=case when id=$1 then 'sub_fixture' else 'sub_other' end,subscription_status='active',is_complimentary=false",[A]);
 await db.query("truncate public.fixture_updates;truncate public.product_tiers;insert into public.product_tiers values(\'plus\',\'price_fixture\')");sub=provider();barrier=null;rpcCalls=0;
}
async function serviceQuery(sql,args=[]){
 const c=new pg.Client(cfg);await c.connect();
 try{await c.query("set role service_role");return await c.query(sql,args);}finally{await c.end();}
}
const names=["p_event_id","p_event_type","p_company_id","p_expected_customer","p_expected_subscription",
 "p_expected_status","p_expected_tier","p_subscription_id","p_subscription_status","p_price_id"];
const rpcSQL="select public.workteams_reconcile_subscription_event("+names.map((_,i)=>"$"+(i+1)).join(",")+") as result";
function database(){
 return {async rpc(name,args){
  assert.equal(name,"workteams_reconcile_subscription_event");rpcCalls++;
  try{return {data:(await serviceQuery(rpcSQL,names.map(n=>args[n]))).rows[0].result,error:null};}
  catch(e){return {data:null,error:{code:e.code}};}
 },from(table){
  assert.ok(["companies","product_tiers"].includes(table),"No separate subscription/event writes may bypass RPC");
  const filters=[];
  const q={select(){return q},eq(k,v){assert.ok(["stripe_customer_id","stripe_price_id"].includes(k));filters.push([k,v]);return q},
   async maybeSingle(){
    const where=filters.map(([k],i)=>k+"=$"+(i+1)).join(" and ");
    const r=await serviceQuery("select * from public."+table+" where "+where,filters.map(([,v])=>v));
    return r.rows.length<=1?{data:r.rows[0]??null,error:null}:{data:null,error:{}};
   }};
  return q;
 }};
}
const secret="whsec_synthetic_atomic_native_only",sdk=new Stripe("sk_test_synthetic_no_network");
class LocalStripe{
 constructor(){let reads=0;this.webhooks=sdk.webhooks;this.subscriptions={retrieve:async id=>{
  assert.equal(id,"sub_fixture");if(++reads===2&&barrier)await barrier();return structuredClone(sub);
 }};}
}
const context=vm.createContext({Request,Response,Headers,Date,console:{error(){}},
 process:{env:{STRIPE_SECRET_KEY:"sk_test_synthetic_no_network",STRIPE_WEBHOOK_SECRET:secret,
 NEXT_PUBLIC_SUPABASE_URL:"https://synthetic.invalid",SUPABASE_SERVICE_ROLE_KEY:"synthetic-no-network"}}});
const module=new vm.SourceTextModule(fs.readFileSync(path.join(source,"app/api/stripe/webhook/route.js"),"utf8"),{context});
await module.link(async name=>{
 const values=name==="stripe"?{default:LocalStripe}:name==="next/server"?{NextResponse:{json:(b,i)=>Response.json(b,i)}}:
  name==="@supabase/supabase-js"?{createClient:database}:null;
 assert.ok(values,"Unexpected provider import");
 return new vm.SyntheticModule(Object.keys(values),function(){for(const[k,v]of Object.entries(values))this.setExport(k,v)},{context});
});
await module.evaluate();
async function invoke(id="evt_native",change=()=>{}){
 const event={id,type:"customer.subscription.updated",data:{object:{id:"sub_fixture",customer:"cus_fixture",metadata:{company_id:A,ridgefront_app:"workteams"},status:"active"}}};
 change(event);const payload=JSON.stringify(event);
 const signature=sdk.webhooks.generateTestHeaderString({payload,secret});
 const response=await module.namespace.POST(new Request("https://synthetic.invalid/api/stripe/webhook",{method:"POST",body:payload,headers:{"stripe-signature":signature}}));
 return {status:response.status,body:await response.json()};
}
async function count(table){return Number((await db.query("select count(*) as n from public."+table)).rows[0].n);}
async function check(name,fn){await reset();await fn();checks++;console.log("PASS",name);}
try{
 await check("signed native reconciliation updates access, receipt and completion atomically",async()=>{
  assert.equal((await invoke()).status,200);assert.equal(await count("workteams_subscription_reconciliations"),1);
  assert.equal((await db.query("select processed_at is not null as done from public.stripe_webhook_events")).rows[0].done,true);
  assert.equal((await db.query("select tier from public.companies where id=$1",[A])).rows[0].tier,"plus");
  assert.equal((await db.query("select tier from public.companies where id=$1",[B])).rows[0].tier,"starter");
 });
 await check("two actual signed deliveries of one event reconcile once",async()=>{
  barrier=pairBarrier();const out=await Promise.all([invoke(),invoke()]);
  assert.deepEqual(out.map(r=>r.status),[200,200]);assert.equal(out.filter(r=>r.body.duplicate).length,1);
  assert.equal(await count("fixture_updates"),1);assert.equal(await count("workteams_subscription_reconciliations"),1);
 });
 await check("simultaneous distinct events cannot overwrite a changed snapshot",async()=>{
  barrier=pairBarrier();const out=await Promise.all([invoke("evt_one"),invoke("evt_two")]);barrier=null;
  assert.deepEqual(out.map(r=>r.status).sort(),[200,500]);assert.equal(await count("fixture_updates"),1);
  const failed=out[0].status===500?"evt_one":"evt_two";assert.equal((await invoke(failed)).status,200);
  assert.equal(await count("workteams_subscription_reconciliations"),2);
 });
 await check("completion failure rolls back entitlement, receipt and event; retry succeeds",async()=>{
  await db.query("insert into public.fixture_fault values('completion')");
  assert.equal((await invoke()).status,500);assert.equal(await count("fixture_updates"),0);
  assert.equal(await count("workteams_subscription_reconciliations"),0);assert.equal(await count("stripe_webhook_events"),0);
  assert.equal((await db.query("select tier from public.companies where id=$1",[A])).rows[0].tier,"starter");
  await db.query("truncate public.fixture_fault");assert.equal((await invoke()).status,200);
 });
 await check("foreign app and price produce no native writes",async()=>{
  assert.equal((await invoke("evt_foreign",e=>e.data.object.metadata.ridgefront_app="marketing")).body.ignored,true);
  sub.items.data[0].price.id="price_foreign";assert.equal((await invoke()).body.ignored,true);
  assert.equal(rpcCalls,0);assert.equal(await count("stripe_webhook_events"),0);
 });
 await check("current canceled provider state overrides stale active payload",async()=>{
  sub.status="canceled";assert.equal((await invoke()).status,200);
  const c=(await db.query("select tier,stripe_subscription_id,subscription_status from public.companies where id=$1",[A])).rows[0];
  assert.deepEqual(c,{tier:"starter",stripe_subscription_id:null,subscription_status:"canceled"});
  assert.equal((await invoke("evt_late_active")).body.ignored,true);assert.equal(await count("fixture_updates"),1);
 });
 await check("cancellation revokes an exactly bound subscription with a retired price",async()=>{
  sub.status="canceled";sub.items.data[0].price.id="price_retired";
  assert.equal((await invoke()).status,200);
  const c=(await db.query("select tier,stripe_subscription_id,subscription_status from public.companies where id=$1",[A])).rows[0];
  assert.deepEqual(c,{tier:"starter",stripe_subscription_id:null,subscription_status:"canceled"});
 });
 await check("unknown status records denied paid entitlement",async()=>{
  sub.status="unknown";assert.equal((await invoke()).status,200);
  assert.equal((await db.query("select tier from public.companies where id=$1",[A])).rows[0].tier,"starter");
 });
 await check("ambiguous catalog rejects reconciliation without writes",async()=>{
  await db.query("insert into public.product_tiers values('pro','price_fixture')");
  const args=["evt_catalog","customer.subscription.updated",A,"cus_fixture","sub_fixture","active","starter","sub_fixture","active","price_fixture"];
  await assert.rejects(serviceQuery(rpcSQL,args),e=>e.code==="22023");
  assert.equal(await count("stripe_webhook_events"),0);assert.equal(await count("fixture_updates"),0);
 });
 await check("completed receipt rejects cross-company replay",async()=>{
  assert.equal((await invoke()).status,200);
  const args=["evt_native","customer.subscription.updated",B,"cus_other","sub_other","active","starter","sub_other","active","price_fixture"];
  await assert.rejects(serviceQuery(rpcSQL,args),e=>e.code==="22023");assert.equal(await count("fixture_updates"),1);
 });
 await check("anonymous/authenticated RPC and all direct receipt reads denied",async()=>{
  for(const role of ["anon","authenticated","service_role"]){
   const c=new pg.Client(cfg);await c.connect();try{
    await c.query("set role "+role);
    await assert.rejects(c.query("select * from public.workteams_subscription_reconciliations"),e=>e.code==="42501");
    if(role!=="service_role")await assert.rejects(c.query(rpcSQL,["evt_acl","customer.subscription.updated",A,"cus_fixture","sub_fixture","active","starter","sub_fixture","active","price_fixture"]),e=>e.code==="42501");
   }finally{await c.end();}
  }
 });
 console.log("ATOMIC_WEBHOOK_NATIVE_PASS "+JSON.stringify({checks,actualStripeSDK:Stripe.PACKAGE_VERSION,
  database:(await db.query("select version()")).rows[0].version.split(" on ")[0],scope:"actual signed handler + real SQL; synthetic Stripe provider; no live payment"}));
}finally{await db.end();}
