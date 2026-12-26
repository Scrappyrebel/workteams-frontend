import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseBooksReceipt } from "../lib/books/books-receipt.mjs";
const sender=readFileSync("lib/books/send-to-books.js","utf8");
const today=new Date().toISOString().slice(0,10);
const p=(i,invoice="i1")=>({id:"p"+String(i).padStart(5,"0"),company_id:"c1",invoice_id:invoice,amount:"1.20",payment_date:today,method:null,reference:null,note:null,voided_at:null});
const inv=(id="i1")=>({id,company_id:"c1",invoice_number:1,client_name:"Synthetic client",status:"paid",voided_at:null});
function harness(payments=[p(1)], invoices=[inv()], alter=()=>{}) {
 const calls=[],queries=[];
 const sb={from(table){const record={table,filters:[],order:[]};queries.push(record);const q={
   select(cols,opts){record.columns=cols;record.count=opts?.count;return q;},
   eq(...a){record.filters.push(["eq",...a]);return q;},
   is(...a){record.filters.push(["is",...a]);return q;},
   gte(...a){record.filters.push(["gte",...a]);return q;},
   lte(...a){record.filters.push(["lte",...a]);return q;},
   order(...a){record.order.push(a);return q;},
   range(lo,hi){record.range=[lo,hi];const result={data:payments.slice(lo,hi+1),count:payments.length};return Promise.resolve(alter(record,result)||result);},
   in(col,ids){record.ids=ids;const data=invoices.filter(row=>ids.includes(row.id));const result={data,count:data.length};return Promise.resolve(alter(record,result)||result);}
 };return q;}};
 const fetch=async(url,opts)=>{const body=JSON.parse(opts.body);calls.push(body);return {ok:true,json:async()=>({saved:body.rows.length,updated:0,skipped:[]})};};
 const process={env:{SUPABASE_SERVICE_ROLE_KEY:"synthetic",RIDGEFRONT_BOOKS_KEY:"synthetic",RIDGEFRONT_BOOKS_COMPANIES:"c1"}};
 const make=new Function("createClient","fetch","process","parseBooksReceipt",sender.replace(/^import .*\n/gm,"").replaceAll("export ","")+";return sendCompanyToBooks;");
 return {send:make(()=>sb,fetch,process,parseBooksReceipt),calls,queries};
}
const untouched=async(h)=>{const r=await h.send("c1");assert.ok(r.error);assert.equal(h.calls.length,0);assert.equal(r.paymentsSent,0);assert.equal(r.unconfirmed,0);};
test("counted empty read is complete: no invoice reads and no send",async()=>{
 const h=harness([],[]),r=await h.send("c1");assert.equal(r.error,undefined);assert.equal(r.paymentsFound,0);assert.equal(h.calls.length,0);assert.equal(h.queries.length,1);
});
test("full read preserves query scope, exact ordering and original money payload",async()=>{
 const h=harness(),r=await h.send("c1");assert.equal(r.error,undefined);assert.equal(r.saved,1);
 assert.equal(h.queries[0].count,"exact");assert.equal(h.queries[1].count,"exact");
 assert.deepEqual(h.queries[0].filters.slice(0,2),[["eq","company_id","c1"],["is","voided_at",null]]);
 assert.deepEqual(h.queries[0].order.map(x=>x[0]),["payment_date","id"]);
 assert.deepEqual(h.queries[1].filters,[["eq","company_id","c1"]]);assert.deepEqual(h.queries[1].ids,["i1"]);
 assert.deepEqual(h.calls[0],{source_app:"workteams",source_company_id:"c1",kind:"money",rows:[{date:today,type:"income",category:"Customer payments",description:"Invoice payment - Synthetic client 1",amount:1.2,source_id:"p00001",invoice_source_id:"i1"}]});
});
test("more than 1000 payments and 75 parents finish all reads before any sends",async()=>{
 const n=1202,parents=Array.from({length:77},(_,i)=>inv("i"+i));
 const payments=Array.from({length:n},(_,i)=>p(i,"i"+(i%77)));
 const h=harness(payments,parents),r=await h.send("c1");
 assert.equal(r.error,undefined);assert.equal(r.paymentsFound,n);assert.equal(r.saved,n);assert.equal(h.calls.length,3);
 assert.equal(h.queries.filter(q=>q.table==="invoice_payments").length,2);assert.equal(h.queries.filter(q=>q.table==="invoices").length,2);
});
test("void parents are excluded and valid remaining payments retain payload",async()=>{
 const h=harness([p(1,"i1"),p(2,"i2"),p(3,"i3")],[inv("i1"),{...inv("i2"),status:"void"},{...inv("i3"),voided_at:new Date().toISOString()}]);
 const r=await h.send("c1");assert.equal(r.error,undefined);assert.equal(r.heldBack,2);assert.equal(r.saved,1);assert.equal(h.calls[0].rows.length,1);
});
for(const [label,alter] of [
 ["missing payment count",(q,r)=>q.table==="invoice_payments"?{...r,count:null}:r],
 ["provider cap on first payment page",(q,r)=>q.table==="invoice_payments"?{...r,data:r.data.slice(0,0)}:r],
 ["payment read failure",(q,r)=>q.table==="invoice_payments"?{...r,error:{message:"failed"}}:r],
 ["null payment response",(q,r)=>q.table==="invoice_payments"?{...r,data:null}:r],
 ["wrong company payment",(q,r)=>q.table==="invoice_payments"?{...r,data:[{...r.data[0],company_id:"c2"}]}:r],
 ["missing invoice id",(q,r)=>q.table==="invoice_payments"?{...r,data:[{...r.data[0],invoice_id:null}]}:r],
 ["unexpected void payment",(q,r)=>q.table==="invoice_payments"?{...r,data:[{...r.data[0],voided_at:today}]}:r],
 ["out-of-window payment",(q,r)=>q.table==="invoice_payments"?{...r,data:[{...r.data[0],payment_date:"1900-01-01"}]}:r],
 ["malformed amount",(q,r)=>q.table==="invoice_payments"?{...r,data:[{...r.data[0],amount:"1e999"}]}:r],
 ["missing invoice count",(q,r)=>q.table==="invoices"?{...r,count:null}:r],
 ["capped invoice read",(q,r)=>q.table==="invoices"?{...r,data:[]}:r],
 ["missing invoice exact row",(q,r)=>q.table==="invoices"?{...r,data:[],count:0}:r],
 ["wrong company invoice",(q,r)=>q.table==="invoices"?{...r,data:[{...r.data[0],company_id:"c2"}]}:r],
 ["wrong invoice id",(q,r)=>q.table==="invoices"?{...r,data:[{...r.data[0],id:"unexpected"}]}:r],
 ["unknown invoice status",(q,r)=>q.table==="invoices"?{...r,data:[{...r.data[0],status:"unknown"}]}:r],
 ["missing void field",(q,r)=>q.table==="invoices"?{...r,data:[{...r.data[0],voided_at:undefined}]}:r],
 ["invoice read failure",(q,r)=>q.table==="invoices"?{...r,error:{message:"failed"}}:r],
])test(label+" prevents ALL sends",()=>untouched(harness(undefined,undefined,alter)));
test("duplicate or disordered payment rows prevent all sends",async()=>{
 await untouched(harness([p(1),p(1)]));await untouched(harness([p(2),p(1)]));
});
test("count changes on second page prevent any send",async()=>{
 await untouched(harness(Array.from({length:1002},(_,i)=>p(i)),undefined,(q,r)=>q.range?.[0]===1000?{...r,count:r.count+1}:r));
});
test("duplicate invoice parent response prevents any send",async()=>{
 await untouched(harness([p(1,"i1"),p(2,"i2")],[inv("i1"),inv("i2")],(q,r)=>q.table==="invoices"?{...r,data:[r.data[0],r.data[0]]}:r));
});
test("missing invoice in later parent chunk prevents even the first send",async()=>{
 const invoices=Array.from({length:77},(_,i)=>inv("i"+i));
 await untouched(harness(invoices.map((x,i)=>p(i,x.id)),invoices,(q,r)=>q.table==="invoices"&&q.ids.length===2?{...r,data:r.data.slice(0,1)}:r));
});
