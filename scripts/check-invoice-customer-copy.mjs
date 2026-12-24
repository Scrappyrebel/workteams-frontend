import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import * as evidence from "../lib/invoice-read-evidence.mjs";
let copy;
try {copy=await import("../lib/invoice-customer-copy.mjs");} catch {}
const route=readFileSync("app/api/invoices/send/route.js","utf8");
const print=readFileSync("app/print/invoice/[id]/page.js","utf8");
const invoice={id:"inv",company_id:"co",location_id:"site",invoice_number:1,client_name:"Example client",client_contact:"client@example.invalid",status:"issued",issue_date:"2026-12-01",due_date:null,updated_at:"2026-12-01T12:00:00Z",subtotal:"100.00",tax_rate:"0.000",tax_amount:"0.00",total:"100.00",amount_paid:"30.00"};
const line={id:"line",company_id:"co",invoice_id:"inv",quantity:"2.000",unit_price:"50.00",amount:"100.00",description:"Cleaning"};
const pay={id:"pay",company_id:"co",invoice_id:"inv",amount:"30.00",payment_date:"2026-12-02",voided_at:null};
const co={id:"co",name:"Example company"};
const site={id:"site",company_id:"co",name:"Example site",address:"Example address"};
function fixture(options={}){
  const current={...invoice,...options.invoice};
  const data={invoices:[current],invoice_line_items:options.items??[line],invoice_payments:options.payments??[pay],companies:options.company===undefined?[co]:options.company,locations:options.locations===undefined?[site]:options.locations,company_members:[{role:"owner"}]};
  const calls=[];let invReads=options.initialRead?1:0;
  const sb={from(table){
    const filters=[];
    const q={select(cols,opts){calls.push(["select",table,cols,opts?.count]);return q;},eq(k,v){filters.push([k,v]);return q;},order(){return q;},then(resolve,reject){return this.range(0,999).then(resolve,reject)},
      async maybeSingle(){
        calls.push(["single",table,filters]);
        if(options.error===table)return {data:null,error:{message:"read failed"}};
        if(table==="invoices"&&++invReads>1&&options.latest)return {data:{...current,...options.latest},error:null};
        return {data:data[table]?.[0]??null,error:null};
      },
      async range(start,end){
        calls.push(["range",table,filters,start,end]);
        if(options.error===table || (options.secondPageError===table && start>0))return {data:null,error:{message:"read failed"}};
        const rows=data[table];return {data:rows.slice(start,end+1),count:options.wrongCount===table?rows.length+1:rows.length,error:null};
      }
    };return q;
  }};
  return {sb,calls,current};
}
async function read(opts={}){assert(copy);const f=fixture({...opts,initialRead:true});return {copy:await copy.readInvoiceCustomerCopy(f.sb,f.current,{includeAddress:true}),calls:f.calls};}
async function send(opts={}){
  const f=fixture(opts),sent=[];
  const routeBody=route.replace(/^import .*;\n/gm,"").replace("export async function POST","async function POST");
  const args={
    NextResponse:{json:(body,options)=>({body,status:options?.status??200})}, createClient:(_u,_k,options)=>options?{auth:{getUser:async()=>({data:{user:{id:"user"}}})}}:f.sb,
    checkRateLimit:()=>({ok:true}),clientIp:()=>"test",process:{env:{RESEND_API_KEY:"unit-test-only",RESEND_FROM_DOMAIN:"example.invalid"}},
    fetch:async(_url,options)=>{sent.push(JSON.parse(options.body));return {ok:true};},
    readInvoiceCustomerCopy:copy?.readInvoiceCustomerCopy,customerCopyStatus:copy?.customerCopyStatus,money:copy?.copyMoney,formatInvoiceCents:evidence.formatInvoiceCents,
  };
  const post=new Function(...Object.keys(args),routeBody+"\nreturn POST;")(...Object.values(args));
  const result=await post({headers:{get:()=>"Bearer unit-test-only"},json:async()=>({invoiceId:"inv",to:"client@example.invalid"})});
  return {result,sent,calls:f.calls};
}
test("valid invoice ledger customer copy reconciles and retains only active payments",async()=>{
 const {copy:out,calls}=await read({payments:[pay,{...pay,id:"old",voided_at:"2026-12-03T12:00:00Z"}]});
 assert.equal(out.state,"ready");assert.equal(out.payments.length,1);assert.equal(out.companyName,co.name);assert.equal(out.location.address,site.address);
 for(const table of ["invoice_line_items","invoice_payments"]){
   const q=calls.find(c=>c[0]==="range"&&c[1]===table);assert.deepEqual(q[2],[["company_id","co"],["invoice_id","inv"]]);
 }
});
test("failed child or seller/location query cannot produce a customer copy",async()=>{
 for(const error of ["invoice_line_items","invoice_payments","companies","locations","invoices"]) assert.equal((await read({error})).copy.state,"unverified");
});
test("missing seller or linked location cannot look like a legitimate empty field",async()=>{
 for(const opts of [{company:[]},{company:[{...co,name:""}]},{locations:[]},{locations:[{...site,company_id:"other"}]}]) assert.equal((await read(opts)).copy.state,"unverified");
 assert.equal((await read({invoice:{location_id:null},locations:[]})).copy.state,"ready");
});
test("unknown rows or malformed amounts cannot become zero",async()=>{
 for(const opts of [{payments:[]},{payments:[{...pay,amount:"NaN"}]},{items:[]},{items:[{...line,amount:"99.99"}]},{wrongCount:"invoice_payments"},{invoice:{total:null}},{invoice:{status:"other"}}]) assert.equal((await read(opts)).copy.state,"unverified");
});
test("complete pagination, stable counts, and no duplicate records required",async()=>{
 const items=Array.from({length:251},(_,i)=>({...line,id:"line-"+i,quantity:"1",unit_price:"1.00",amount:"1.00"}));
 const opts={items,invoice:{subtotal:"251.00",total:"251.00"}};
 assert.equal((await read(opts)).copy.items.length,251);
 assert.equal((await read({...opts,secondPageError:"invoice_line_items"})).copy.state,"unverified");
 assert.equal((await read({...opts,items:[...items.slice(0,-1),items[0]]})).copy.state,"unverified");
});
test("header changes before rendering invalidate even a complete child read",async()=>{
 for(const latest of [{amount_paid:"40.00"},{updated_at:"2026-12-03T12:00:00Z"},{notes:"New payment instructions"}])assert.equal((await read({latest})).copy.state,"unverified");
});
test("status text distinguishes draft, void, paid and zero-total issued",()=>{
 assert(copy);assert.deepEqual(copy.customerCopyStatus({...invoice,status:"draft"}),{label:"Draft — not payable",balance:null,subject:"draft"});
 assert.equal(copy.customerCopyStatus({...invoice,status:"void"}).balance,null);
 assert.equal(copy.customerCopyStatus({...invoice,status:"paid",amount_paid:100}).subject,"paid in full");
 assert.equal(copy.customerCopyStatus({...invoice,total:0,amount_paid:0}).subject,"no balance due");
 assert.equal(copy.customerCopyStatus(invoice).balance,7000);assert.equal(copy.copyMoney("0.01"),"$0.01");
});
test("actual email route refuses failed child reads and mismatched ledger without calling provider",async()=>{
 for(const opts of [{error:"invoice_payments"},{error:"invoice_line_items"},{wrongCount:"invoice_line_items"},{payments:[]},{latest:{updated_at:"2026-12-03T12:00:00Z"}}]){
   const out=await send(opts);assert.equal(out.result.status,409);assert.equal(out.sent.length,0);
 }
});
test("actual email route formats reconciled recorded amount and retains valid issued payment details",async()=>{
 const out=await send();assert.equal(out.result.body.emailed,true);assert.equal(out.sent.length,1);
 assert(out.calls.some(c=>c[0]==="select"&&c[1]==="locations"&&c[2]==="id,company_id,name"));assert.match(out.sent[0].subject,/balance due \$70\.00/);assert.match(out.sent[0].text,/Total paid: \$30\.00/);assert.match(out.sent[0].html,/Balance due: \$70\.00/);
});
test("zero-total issued email never claims paid in full; draft and void cannot be sent",async()=>{
 const out=await send({invoice:{subtotal:0,total:0,amount_paid:0},items:[],payments:[]});
 assert.equal(out.sent.length,1);assert.match(out.sent[0].subject,/no balance due/);assert.doesNotMatch(out.sent[0].subject,/paid in full/);
 for(const status of ["draft","void"])assert.equal((await send({invoice:{status}})).sent.length,0);
});
test("actual print entrypoint only prepares customer copy after evidence; void or draft balance isn't payable",()=>{
 assert.match(print,/await readInvoiceCustomerCopy\(sb,data,\{includeAddress:true\}\)/);
 assert.match(print,/if\(copy\.state!=="ready"\)\{setState\("unavailable"\);return;\}/);
 assert.match(print,/key=\{params\.id\}/);
 assert.match(print,/return \(\)=>\{cancelled=true;\}/);
 assert.match(print,/state === "ready" && !printedRef\.current/);
 assert.match(print,/balance===null \? <strong>\{statusLabel\}/);
 assert.doesNotMatch(print,/Number\(invoice\.amount_paid\) \|\| 0/);
});

async function printLoad(opts={}){
 const f=fixture(opts),state={};
 let done;
 const effect=print.slice(print.indexOf("  useEffect(() => {"),print.indexOf("\n  useEffect(() => {",print.indexOf("  useEffect(() => {")+10));
 const args={useEffect:(fn)=>{done=fn();},supabase:()=>({...f.sb,auth:{getUser:async()=>({data:{user:{id:"user"}}})}}),
   invoiceId:"inv",readInvoiceCustomerCopy:copy?.readInvoiceCustomerCopy,
   setState:v=>state.state=v,setInvoice:v=>state.invoice=v,setItems:v=>state.items=v,setPayments:v=>state.payments=v,setCompanyName:v=>state.companyName=v,setLocation:v=>state.location=v};
 new Function(...Object.keys(args),effect)(...Object.values(args));
 if(opts.cancel && typeof done==="function")done();
 await new Promise(resolve=>setImmediate(resolve));
 return state;
}
test("actual print load holds customer data until all recorded amounts reconcile",async()=>{
 const good=await printLoad();assert.equal(good.state,"ready");assert.equal(good.items.length,1);
 for(const opts of [{error:"invoice_line_items"},{payments:[]},{wrongCount:"invoice_payments"},{latest:{amount_paid:"31.00"}}]){
   const bad=await printLoad(opts);assert.equal(bad.state,"unavailable");assert.equal(bad.invoice,undefined);
 }
});
test("actual print load ignores completion after cancellation",async()=>{
 const out=await printLoad({cancel:true});assert.equal(out.state,undefined);assert.equal(out.invoice,undefined);
});
