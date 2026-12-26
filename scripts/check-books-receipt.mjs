import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseBooksReceipt, formatBooksSendResult } from "../lib/books/books-receipt.mjs";
const sender=readFileSync("lib/books/send-to-books.js","utf8");
const ui=readFileSync("components/SendToBooksButton.js","utf8");
const rows=[{source_id:"p1"},{source_id:"p2"},{source_id:"p3"}];
const receipt={saved:1,updated:0,skipped:[{source_id:"p1",reason:"Already in the books."},{source_id:"p2",reason:"That row is inside a closed period."}]};
test("exact duplicate and closed period refusal are distinguished",()=>{
 assert.deepEqual(parseBooksReceipt(receipt,rows),{saved:1,updated:0,skipped:2,alreadyBooked:1,requiresReview:1});
});
test("invoice-level paid match never claims exact payment is already present",()=>{
 const r=parseBooksReceipt({saved:2,updated:0,skipped:[{source_id:"p1",reason:"Linked to an invoice already paid in the books — not booked twice."}]},rows);
 assert.equal(r.alreadyBooked,0);assert.equal(r.requiresReview,1);
});
for(const [label,value] of [
 ["null",null],["error with 200",{...receipt,error:"failure"}],["no counts",{}],["string count",{...receipt,saved:"1"}],
 ["negative",{...receipt,saved:-1}],["fraction",{...receipt,saved:1.5}],["unexpected update",{...receipt,updated:1}],
 ["short receipt",{...receipt,saved:0}],["overcount",{...receipt,saved:2}],["skips as number",{...receipt,skipped:2}],
 ["foreign ID",{...receipt,skipped:[receipt.skipped[0],{source_id:"other",reason:"Already in the books."}]}],
 ["duplicate ID",{...receipt,skipped:[receipt.skipped[0],receipt.skipped[0]]}],
 ["missing reason",{...receipt,skipped:[receipt.skipped[0],{source_id:"p2"}]}],
 ["blank reason",{...receipt,skipped:[receipt.skipped[0],{source_id:"p2",reason:" "}]}]
]) test("rejects anomalous receipt "+label,()=>assert.throws(()=>parseBooksReceipt(value,rows),/complete payment receipt/));
test("duplicate IDs in sent batch cannot be confirmed",()=>assert.throws(()=>parseBooksReceipt({saved:2,updated:0,skipped:[]},[rows[0],rows[0]])));
test("valid all-saved response is accepted",()=>assert.equal(parseBooksReceipt({saved:3,updated:0,skipped:[]},rows).saved,3));
const summary={saved:1,updated:0,skipped:2,alreadyBooked:1,requiresReview:1,paymentsPrepared:3,paymentsSent:3,unconfirmed:0,heldBack:1};
test("UI distinguishes saved, exact previously booked, review and held at source",()=>{
 const out=formatBooksSendResult(summary);
 assert.match(out,/1 saved, 1 confirmed already in the books, 1 skipped for other reasons/);assert.match(out,/1 excluded at source/);
});
test("partial result clearly reports uncertain and unsent payments",()=>{
 const out=formatBooksSendResult({...summary,paymentsPrepared:8,unconfirmed:2,error:"network"});
 assert.match(out,/could not be fully confirmed/);assert.match(out,/2 payment\(s\) unconfirmed; 3 not sent/);assert.match(out,/Check Accounting before trying again/);
});
test("malformed/unsuccessful response is never success",()=>{
 for(const out of [null,{}, {...summary,alreadyBooked:3},{...summary,paymentsPrepared:2},{...summary,paymentsSent:4}])
   assert.match(formatBooksSendResult(out),/could not be confirmed/);
 assert.match(formatBooksSendResult(summary,false),/could not be confirmed/);
});
function fakeSender(n, respond) {
 const payments=Array.from({length:n},(_,i)=>({id:"p"+String(i).padStart(n>10?String(n).length:1,"0"),company_id:"c1",invoice_id:"i1",amount:1,payment_date:new Date().toISOString().slice(0,10),method:null,reference:null,note:null,voided_at:null}));
 const invoice={id:"i1",company_id:"c1",invoice_number:1,client_name:"Fake customer",status:"paid",voided_at:null};
 const sb={from(table){const q={select(){return q;},eq(){return q;},is(){return q;},gte(){return q;},lte(){return q;},order(){return q;},range(lo,hi){return Promise.resolve({data:payments.slice(lo,hi+1),count:payments.length});},in(){return Promise.resolve({data:[invoice],count:1});}};return q;}};
 const calls=[];
 const fetch=async(url,opts)=>{const body=JSON.parse(opts.body);calls.push(body);return respond(body.rows,calls.length);};
 const process={env:{SUPABASE_SERVICE_ROLE_KEY:"synthetic",RIDGEFRONT_BOOKS_KEY:"synthetic",RIDGEFRONT_BOOKS_COMPANIES:"c1"}};
 const make=new Function("createClient","fetch","process","parseBooksReceipt",sender.replace(/^import .*\n/gm,"").replaceAll("export ","")+";return {sendCompanyToBooks,sendAllConfiguredToBooks};");
 const f=make(()=>sb,fetch,process,parseBooksReceipt);
 return {calls,...f};
}
test("sender consumes exact Accounting receipt; unchanged money payload",async()=>{
 const m=fakeSender(3,async()=>({ok:true,json:async()=>receipt}));const r=await m.sendCompanyToBooks("c1");
 assert.equal(r.paymentsSent,3);assert.equal(r.paymentsPrepared,3);assert.equal(r.requiresReview,1);assert.equal(r.alreadyBooked,1);assert.equal(r.unconfirmed,0);
 assert.equal(m.calls[0].kind,"money");assert.equal(m.calls[0].source_app,"workteams");assert.equal(m.calls[0].source_company_id,"c1");
 assert.deepEqual(m.calls[0].rows.map(x=>[x.source_id,x.invoice_source_id,x.amount]),[["p0","i1",1],["p1","i1",1],["p2","i1",1]]);
});
test("first batch confirmed, next invalid receipt is uncertain and remaining chunk not sent",async()=>{
 const m=fakeSender(1200,async(rows,i)=>({ok:true,json:async()=>i===1?{saved:rows.length,updated:0,skipped:[]}:{saved:0,updated:0,skipped:[]}}));
 const r=await m.sendCompanyToBooks("c1");assert.equal(m.calls.length,2);assert.equal(r.saved,500);assert.equal(r.paymentsPrepared,1200);assert.equal(r.paymentsSent,500);assert.equal(r.unconfirmed,500);assert.ok(r.error);
});
test("transport failure is not counted as confirmed and never retried within call",async()=>{
 const m=fakeSender(3,async()=>{throw Error("lost response");});const r=await m.sendCompanyToBooks("c1");
 assert.equal(m.calls.length,1);assert.equal(r.paymentsPrepared,3);assert.equal(r.paymentsSent,0);assert.equal(r.unconfirmed,3);assert.ok(r.error);
});
test("cron aggregate keeps review and confirmation counters",async()=>{
 const m=fakeSender(3,async()=>({ok:true,json:async()=>receipt}));const r=await m.sendAllConfiguredToBooks();
 assert.equal(r.totals.requiresReview,1);assert.equal(r.totals.alreadyBooked,1);assert.equal(r.totals.paymentsSent,3);
});
test("manual UI uses receipt validation, no blanket duplicate or retry promise",()=>{
 assert.ok(ui.includes("formatBooksSendResult(out, res.ok)"));
 assert.ok(!ui.includes("already there and skipped"));assert.ok(!ui.includes("never doubled"));
});
