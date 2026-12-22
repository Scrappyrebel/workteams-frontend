import assert from "node:assert/strict";
import fs from "node:fs";
const source=fs.readFileSync(new URL("../app/api/stripe/webhook/route.js",import.meta.url),"utf8").replace(/^import .*;\s*$/gm,"").replace("export async function POST","async function POST");
const build=new Function("NextResponse","Stripe","createClient","process","console",source+"\nreturn POST;");
function fixture({type,subId="old",current="new",status="trialing",subscriptionStatus="trialing",pending=false}={}){
 const row={id:"co",stripe_subscription_id:current,stripe_customer_id:"cus",subscription_status:status,tier:"pro"};
 const sub={id:subId,customer:"cus",status:subscriptionStatus,metadata:{company_id:"co",...(pending?{billing_attempt_id:"attempt-pending"}:{})},items:{data:[{price:{id:"price"}}]}};
 const event={id:"ev",type,data:{object:type==="checkout.session.completed"?{id:"session",customer:"cus",subscription:subId,metadata:{company_id:"co"}}:type.startsWith("invoice.")?{subscription:subId}:sub}};
 class Stripe {constructor(){this.webhooks={constructEvent:()=>event};this.subscriptions={retrieve:async()=>sub};}}
 function createClient(){return {from(table){
 const filters={};let patch;
 const q={select(){return this},eq(k,v){filters[k]=v;return this},or(v){filters.or=v;return this},maybeSingle:async()=>({data:table==="billing_subscription_attempts"?(pending?{attempt_id:"attempt-pending"}:null):{tier:"pro"},error:null}),single:async()=>({data:{id:"co"},error:null}),upsert(){return {select:async()=>({data:[{event_id:"ev",processed_at:null}],error:null})}},update(v){patch=v;return this},then(resolve){let updated=false;if(table==="companies"&&Object.entries(filters).every(([k,v])=>k==="or"?row.stripe_subscription_id===null||v.endsWith("."+row.stripe_subscription_id):row[k]===v)){Object.assign(row,patch);updated=true;}resolve({data:updated?[{id:"co"}]:[],error:null})}};return q;}};}
 const POST=build({json:(data,opts)=>({data,status:opts?.status??200})},Stripe,createClient,{env:{}},{error:()=>{}});
 return {row,POST,req:{headers:{get:()=>""},text:async()=>""}}
}
for(const type of ["customer.subscription.deleted","customer.subscription.updated","invoice.payment_failed","invoice.payment_succeeded","checkout.session.completed"]){
 const f=fixture({type});assert.equal((await f.POST(f.req)).status,200);assert.equal(f.row.stripe_subscription_id,"new");assert.equal(f.row.subscription_status,"trialing");console.log("PASS stale",type,"does not overwrite replacement subscription");
}
for(const type of ["customer.subscription.updated","invoice.payment_succeeded","checkout.session.completed"]){
 const f=fixture({type,subId:"new",subscriptionStatus:"trialing",status:"none"});assert.equal((await f.POST(f.req)).status,200);assert.equal(f.row.subscription_status,"trialing");console.log("PASS",type,"preserves actual trial status");
}
const canceled=fixture({type:"customer.subscription.deleted",subId:"new",subscriptionStatus:"canceled"});assert.equal((await canceled.POST(canceled.req)).status,200);assert.equal(canceled.row.stripe_subscription_id,null);assert.equal(canceled.row.subscription_status,"canceled");console.log("PASS current subscription cancellation");

const early=fixture({type:"customer.subscription.updated",subId:"pending",current:"old",pending:true});assert.equal((await early.POST(early.req)).status,500);assert.equal(early.row.stripe_subscription_id,"old");console.log("PASS new-attempt webhook retries until durable association exists");
const plans=fs.readFileSync(new URL("../app/app/[companyId]/plans/page.js",import.meta.url),"utf8");
assert.ok(plans.includes('!["none", "canceled", "incomplete_expired"].includes(billing.subscription_status)'));
assert.ok(plans.includes('subscription_status: res.status }'));
assert.ok(!plans.includes('subscription_status: res.status || "active"'));
assert.ok(plans.includes('status === "active" || status === "trialing"'));
console.log("PASS Plans source: terminal can re-subscribe, no fake active, cancellation remains available during trial (not browser tested)");
