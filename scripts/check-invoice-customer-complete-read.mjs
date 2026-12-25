import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {readPrintableInvoice,readInvoiceCustomerLedger} from "../lib/invoice-customer-read.mjs";
const invoice={id:"inv",company_id:"fake",companies:{name:"Fake seller"},locations:{name:"Fake location"},status:"issued",invoice_number:"F-1",total:2500,amount_paid:54,subtotal:2500,tax_amount:0,tax_rate:0,client_name:"Fake customer"};
function fixture(opts={}){
 const items=Array.from({length:opts.items??1003},(_,i)=>({id:"it"+i,company_id:"fake",invoice_id:"inv",description:"Line "+i,quantity:1,unit_price:1,amount:1}));
 const payments=Array.from({length:opts.payments??55},(_,i)=>({id:"pay"+i,company_id:"fake",invoice_id:"inv",amount:1,payment_date:"2026-12-25",reference:"Payment "+i,voided_at:i===0?"2026-12-25":null}));
 const calls=[];
 const db={auth:{async getUser(){return {data:{user:opts.noUser?null:{id:"fake-user"}}}}},from(table){let where=[],order=[];
  const q={
   select(fields,o){if(table==="invoice_line_items"||table==="invoice_payments"){assert.equal(o.count,"exact");assert.match(fields,/company_id, invoice_id/)}return q},
   eq(k,v){where.push([k,v]);return q},
   order(k){order.push(k);return q},
   async maybeSingle(){
    calls.push({table,where});
    if(table==="invoices"){assert.deepEqual(where,[["id","inv"]]);if(opts.headerError)return {data:null,error:{code:opts.headerError}};return {data:opts.missing?null:{...invoice,...opts.invoice},error:null};}
    if(table==="company_members"){assert.deepEqual(where,[["company_id","fake"],["user_id","fake-user"]]);return {data:{role:opts.role??"owner"},error:null};}
    if(table==="companies"){assert.deepEqual(where,[["id","fake"]]);return {data:opts.sellerMissing?null:{id:opts.sellerForeign?"other":"fake",name:"Fake seller"},error:opts.sellerError?{message:"failed"}:null};}
    throw Error("unexpected table");
   },
   async range(a,b){
    assert.deepEqual(where,[["company_id","fake"],["invoice_id","inv"]]);assert.equal(order.at(-1),"id");calls.push({table,a,b});
    if(opts.fail===table&&(!opts.late||a>0))return {data:null,count:null,error:{message:"failed"}};
    if(opts.throws===table)throw Error("network");
    const rows=table==="invoice_line_items"?items:payments;
    let data=rows.slice(a,Math.min(b+1,a+(opts.cap??31))).map(r=>({...r}));
    if(opts.duplicate===table&&a>0&&data.length)data[0]=rows[0];
    if(opts.foreign===table&&data.length)data[0].invoice_id="other";
    if(opts.empty===table&&a>0)data=[];
    return {data,count:opts.noCount===table?null:rows.length+(opts.drift===table&&a>0?1:0),error:null};
   }
  };return q;
 }};
 return {db,items,payments,calls};
}
test("print complete rows despite lower cap, active payments only",async()=>{const f=fixture(),r=await readPrintableInvoice(f.db,"inv");assert.equal(r.status,"ready");assert.deepEqual(r.items,f.items);assert.deepEqual(r.payments,f.payments.slice(1));assert.equal(r.companyName,"Fake seller")});
test("print truly empty verified ledger",async()=>{const f=fixture({items:0,payments:0}),r=await readPrintableInvoice(f.db,"inv");assert.equal(r.status,"ready");assert.deepEqual(r.items,[]);assert.deepEqual(r.payments,[])});
for(const options of [{fail:"invoice_line_items"},{fail:"invoice_payments"},{fail:"invoice_line_items",late:true},{throws:"invoice_payments"},{noCount:"invoice_line_items"},{duplicate:"invoice_line_items"},{drift:"invoice_line_items"},{empty:"invoice_line_items"},{foreign:"invoice_payments"},{sellerMissing:true},{sellerForeign:true},{sellerError:true},{headerError:"57014"},{invoice:{id:"other"}}]){
 test("print refuses incomplete verified copy "+JSON.stringify(options),async()=>{const f=fixture(options);assert.deepEqual(await readPrintableInvoice(f.db,"inv"),{status:"failed"})});
}
for(const [options,status] of [[{noUser:true},"signin"],[{missing:true},"missing"],[{headerError:"42P01"},"unavailable"]])test("print existing distinct state "+status,async()=>{const f=fixture(options),r=await readPrintableInvoice(f.db,"inv");assert.equal(r.status,status);assert.ok(f.calls.every(c=>!["invoice_line_items","invoice_payments"].includes(c.table)))});
const route=fs.readFileSync("app/api/invoices/send/route.js","utf8");
const helperSrc=route.slice(route.indexOf("function money("),route.indexOf("// Same Resend transport"));
const postSrc=route.slice(route.indexOf("export async function POST")).replace("export async","async");
async function runPost(options={}){
 const f=fixture(options),emails=[];
 const bindings={
  NextResponse:{json:(data,opts)=>({data,status:opts?.status??200})},checkRateLimit:()=>({ok:true}),clientIp:()=>"fake",
  createClient:()=>f.db,process:{env:{}},sb:()=>f.db,readInvoiceCustomerLedger,
  tryEmail:async payload=>{emails.push(payload);return {ok:true}},
 };
 const post=new Function(...Object.keys(bindings),helperSrc+postSrc+"\nreturn POST;")(...Object.values(bindings));
 const out=await post({headers:{get:()=>options.noToken?"":"Bearer fake"},json:async()=>({invoiceId:"inv",to:"fake@example.test"})});
 return {out,emails,calls:f.calls};
}
test("actual email handler emits full mocked document, omits voided payment, retains amounts",async()=>{const r=await runPost();assert.equal(r.out.status,200);assert.equal(r.emails.length,1);assert.match(r.emails[0].text,/Line 1002/);assert.match(r.emails[0].html,/Line 1002/);assert.match(r.emails[0].text,/Payment 54/);assert.ok(!r.emails[0].text.includes("Payment 0"));assert.match(r.emails[0].text,/Total: \$2500.00/);assert.match(r.emails[0].text,/Balance due: \$2446.00/)});
for(const opt of [{fail:"invoice_line_items"},{fail:"invoice_payments"},{fail:"invoice_line_items",late:true},{noCount:"invoice_payments"},{foreign:"invoice_line_items"},{duplicate:"invoice_line_items"},{drift:"invoice_line_items"},{invoice:{companies:null}},{headerError:"57014"}])test("actual email handler never calls transport on uncertain records "+JSON.stringify(opt),async()=>{const r=await runPost(opt);assert.equal(r.out.status,503);assert.deepEqual(r.emails,[]);assert.match(r.out.data.error,/No email was sent/)});
for(const [opt,status] of [[{noUser:true},401],[{noToken:true},401],[{role:"employee"},403],[{invoice:{status:"draft"}},400],[{invoice:{status:"void"}},400],[{missing:true},404]])test("existing email gate "+JSON.stringify(opt),async()=>{const r=await runPost(opt);assert.equal(r.out.status,status);assert.deepEqual(r.emails,[]);assert.ok(r.calls.every(c=>!["invoice_line_items","invoice_payments"].includes(c.table)))});
const page=fs.readFileSync("app/print/invoice/[id]/page.js","utf8");
const loaderSrc=page.slice(page.indexOf("  async function load()"),page.indexOf("  useEffect(() => {",page.indexOf("  async function load()")));
test("actual print loader does not publish pending or superseded results",async()=>{let resolve,n=0;const state={},events=[],readVersion={current:0};
 const readPrintableInvoice=()=>n++?Promise.resolve({status:"failed"}):new Promise(r=>resolve=r);
 const bindings={supabase:()=>({}),invoiceId:"inv",readPrintableInvoice,readVersion};
 for(const k of ["State","Invoice","Items","Payments","CompanyName"])bindings["set"+k]=v=>{state[k]=v;events.push([k,v])};
 const load=new Function(...Object.keys(bindings),loaderSrc+"\nreturn load;")(...Object.values(bindings));const first=load();assert.deepEqual(events,[["State","loading"]]);await load();resolve({status:"ready",invoice,items:[],payments:[],companyName:"Fake seller"});await first;assert.equal(state.State,"failed");assert.equal(state.Invoice,null)
});
test("print auto and manual controls only exposed after verified ready state",()=>{assert.match(page,/ScopedInvoicePrint key=\{params.id\}/);assert.match(page,/state === "ready" && !printedRef.current/);assert.match(page,/return \(\) => clearTimeout\(t\)/);assert.ok(page.indexOf('if (state === "failed")')<page.indexOf('onClick={() => window.print()}'));assert.match(page,/Retry invoice load/);assert.match(page,/setState\("ready"\)/)});
