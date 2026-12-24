import assert from "node:assert/strict";
import fs from "node:fs";
import { confirmedPaidInvoice, invoiceSubscriptionId, stripeId, stripeSubscriptionPrice } from "../lib/stripe-paid-invoice.mjs";
const source=fs.readFileSync(new URL("../app/api/stripe/webhook/route.js",import.meta.url),"utf8").replace(/^import .*;\s*$/gm,"").replace("export async function POST","async function POST");
const build=new Function("NextResponse","Stripe","createClient","process","console","confirmedPaidInvoice","invoiceSubscriptionId","stripeId","stripeSubscriptionPrice",source+"\nreturn POST;");
function fixture({type,subId="old",current="new",status="trialing",subscriptionStatus="trialing",pending=false,invoicePatch={},customer="cus",subCustomer="cus",tier="pro",race=false}={}){
 const row={id:"co",stripe_subscription_id:current,stripe_customer_id:customer,subscription_status:status,tier};
 const sub={id:subId,customer:subCustomer,status:subscriptionStatus,metadata:{company_id:"co",...(pending?{billing_attempt_id:"attempt-pending"}:{})},items:{data:[{id:"si_exact",price:{id:"price"},quantity:1}]},latest_invoice:"in_receipt"};
 const event={id:"ev",type,data:{object:type==="checkout.session.completed"?{id:"session",customer:"cus",subscription:subId,metadata:{company_id:"co"}}:type.startsWith("invoice.")?{parent:{subscription_details:{subscription:subId}}}:sub}};
 class Stripe {constructor(){this.webhooks={constructEvent:()=>event};this.subscriptions={retrieve:async()=>sub};this.invoices={retrieve:async()=>({id:"in_receipt",customer:subCustomer,parent:{subscription_details:{subscription:subId}},status:"paid",currency:"usd",amount_paid:4500,amount_remaining:0,lines:{data:[{pricing:{price_details:{price:"price"}},parent:{subscription_item_details:{subscription:subId,subscription_item:"si_exact"}},amount:4500,quantity:1}]},...invoicePatch})};}}
 function createClient(){return {from(table){
 const filters={};let patch;
 const q={select(){return this},eq(k,v){filters[k]=v;return this},or(v){filters.or=v;return this},is(k,v){filters[k]=v;return this},maybeSingle:async()=>({data:table==="billing_subscription_attempts"?(pending?{attempt_id:"attempt-pending"}:null):table==="companies"?{...row}:{tier:"pro"},error:null}),single:async()=>({data:{id:"co"},error:null}),upsert(){return {select:async()=>({data:[{event_id:"ev",processed_at:null}],error:null})}},update(v){patch=v;return this},then(resolve){let updated=false;if(race&&table==="companies")row.subscription_status="canceled";if(table==="companies"&&Object.entries(filters).every(([k,v])=>k==="or"?row.stripe_subscription_id===null||v.endsWith("."+row.stripe_subscription_id):row[k]===v)){Object.assign(row,patch);updated=true;}resolve({data:updated?[{id:"co"}]:[],error:null})}};return q;}};}
 const POST=build({json:(data,opts)=>({data,status:opts?.status??200})},Stripe,createClient,{env:{}},{error:()=>{}},confirmedPaidInvoice,invoiceSubscriptionId,stripeId,stripeSubscriptionPrice);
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

for(const type of ["customer.subscription.updated","invoice.payment_succeeded","invoice.payment_failed","checkout.session.completed"]){
 for(const [label,invoicePatch] of Object.entries({zero:{amount_paid:0},unpaid:{status:"open",amount_remaining:4500},wrongCustomer:{customer:"cus_other"},wrongSub:{parent:{subscription_details:{subscription:"sub_other"}}},wrongPrice:{lines:{data:[{pricing:{price_details:{price:"price_other"}},parent:{subscription_item_details:{subscription:"new",subscription_item:"si_exact"}},amount:4500,quantity:1}]}},wrongItem:{lines:{data:[{pricing:{price_details:{price:"price"}},parent:{subscription_item_details:{subscription:"new",subscription_item:"si_other"}},amount:4500,quantity:1}]}}})){
  const f=fixture({type,subId:"new",status:"none",subscriptionStatus:"active",tier:"starter",invoicePatch});
  assert.equal((await f.POST(f.req)).status,500,type+" "+label);assert.equal(f.row.subscription_status,"none");assert.equal(f.row.tier,"starter");
 }
 const paid=fixture({type,subId:"new",status:"none",subscriptionStatus:"active",tier:"starter"});
 assert.equal((await paid.POST(paid.req)).status,200);assert.equal(paid.row.subscription_status,"active");assert.equal(paid.row.tier,"pro");
 console.log("PASS",type,"new active requires exact positive paid evidence, modern invoice association");
}
const unlinked=fixture({type:"checkout.session.completed",subId:"new",current:null,status:"none",tier:"starter",subscriptionStatus:"active",invoicePatch:{amount_paid:0}});
assert.equal((await unlinked.POST(unlinked.req)).status,500);assert.equal(unlinked.row.stripe_subscription_id,null);assert.equal(unlinked.row.subscription_status,"none");
const linked=fixture({type:"checkout.session.completed",subId:"new",current:null,status:"none",tier:"starter",subscriptionStatus:"active"});
assert.equal((await linked.POST(linked.req)).status,200);assert.equal(linked.row.stripe_subscription_id,"new");assert.equal(linked.row.subscription_status,"active");
console.log("PASS legacy checkout only attaches after positive evidence");
const pendingPaid=fixture({type:"customer.subscription.updated",subId:"new",current:"old",pending:true,subscriptionStatus:"active"});
assert.equal((await pendingPaid.POST(pendingPaid.req)).status,500);assert.equal(pendingPaid.row.stripe_subscription_id,"old");
console.log("PASS pending active webhook cannot bypass durable API reconciliation");
const grandfathered=fixture({type:"customer.subscription.updated",subId:"new",status:"active",subscriptionStatus:"active",invoicePatch:{amount_paid:0}});
assert.equal((await grandfathered.POST(grandfathered.req)).status,200);assert.equal(grandfathered.row.subscription_status,"active");
console.log("PASS existing active association not revoked by zero current invoice");
const wrongCustomer=fixture({type:"customer.subscription.updated",subId:"new",status:"none",subscriptionStatus:"active",subCustomer:"cus_other"});
assert.equal((await wrongCustomer.POST(wrongCustomer.req)).status,200);assert.equal(wrongCustomer.row.subscription_status,"none");
console.log("PASS wrong provider customer cannot update company");
const raced=fixture({type:"customer.subscription.updated",subId:"new",status:"none",subscriptionStatus:"active",race:true});
assert.equal((await raced.POST(raced.req)).status,500);assert.equal(raced.row.subscription_status,"canceled");
console.log("PASS race cannot overwrite intervening company status");

const legacyInvoice=fixture({type:"customer.subscription.updated",subId:"new",status:"none",subscriptionStatus:"active",tier:"starter",invoicePatch:{parent:null,subscription:"new",lines:{data:[{price:{id:"price"},subscription:"new",subscription_item:"si_exact",amount:4500,quantity:1}]}}});
assert.equal((await legacyInvoice.POST(legacyInvoice.req)).status,200);
assert.equal(legacyInvoice.row.subscription_status,"active");
console.log("PASS legacy provider invoice fields also verify exact subscription item");
