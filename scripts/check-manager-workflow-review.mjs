// Synthetic manager workflow checkpoint: the real app does NOT automatically
// convert a schedule or contract into an invoice. This fixture models the
// manager's explicit manual handoff using actual candidate helpers/sender.
// No network, real user, clock action, provider or database is involved.
import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {findScheduleConflicts,summarizeWeekCoverage} from "../lib/schedule-conflicts.mjs";
import {readAcceptedBidPrefill} from "../lib/accepted-bid-contract-prefill.mjs";
import {validatedContractDraftFields} from "../lib/contract-draft-validation.mjs";
import {verifiedInvoiceDraft,verifiedInvoiceDraftItem} from "../lib/invoice-draft-validation.mjs";
import {parseBooksReceipt,formatBooksSendResult} from "../lib/books/books-receipt.mjs";

const company="sample-company",location="sample-site",member="sample-worker";
const today=new Date().toISOString().slice(0,10);
const tomorrow=new Date(Date.parse(today+"T00:00:00Z")+86400000).toISOString().slice(0,10);
const shift=(id,day,start,end)=>({id,member_id:member,shift_date:day,start_time:start,end_time:end});
const bid={id:"sample-bid",company_id:company,status:"accepted",client_name:"Sample business",location_id:location,
 description:"Routine cleaning",pricing_mode:"line_items",frequency:"2x-week"};
const bidLines=[{id:"line-a",bid_id:bid.id,quantity:2,unit_price:50.25},{id:"line-b",bid_id:bid.id,quantity:1,unit_price:20}];
const sender=readFileSync("lib/books/send-to-books.js","utf8");
function bidDb({foreign=false,truncated=false}={}) {
 return {from(table){const filters={};let count,order;
 const q={select(fields,op){count=op?.count;return q},eq(k,v){filters[k]=v;return q},order(k){order=k;return q},
 async maybeSingle(){assert.equal(table,"bids");assert.deepEqual(filters,{company_id:company,id:bid.id,status:"accepted"});
 return {data:foreign?{...bid,company_id:"different-business"}:bid};},
 async range(lo,hi){assert.equal(table,"bid_items");assert.deepEqual(filters,{bid_id:bid.id});assert.equal(count,"exact");assert.equal(order,"id");
 return {data:truncated&&lo>0?[]:bidLines.slice(lo,Math.min(lo+1,hi+1)),count:bidLines.length};}};return q;}};
}
async function managerInputs() {
 const first=shift("s1",today,"22:00","01:00"),second=shift("s2",tomorrow,"01:00","04:00");
 assert.equal(findScheduleConflicts([second],[first]).length,0);
 assert.equal(findScheduleConflicts([shift("overlap",tomorrow,"00:30","02:00")],[first]).length,1);
 assert.deepEqual(summarizeWeekCoverage([first,second]),{total:2,assigned:2,open:0,people:1,hours:6});
 const accepted=await readAcceptedBidPrefill(bidDb(),company,bid.id);
 assert.equal(accepted.price_per_visit,"120.5");assert.equal(accepted.visits_per_week,"2");
 const contract=validatedContractDraftFields({...accepted,start_date:today});
 assert.equal(contract.pricePerVisit,120.5);assert.equal(contract.visitsPerWeek,2);
 // A manager intentionally enters two performed visits; this is not
 // inferred from scheduled hours or any actual clock record.
 const invoice=verifiedInvoiceDraft({client_name:accepted.client_name,location_id:location,issue_date:today,tax_rate:"0"},
 [{id:location}],today);
 const item=verifiedInvoiceDraftItem({description:accepted.scope,quantity:"2",unit_price:String(contract.pricePerVisit)});
 assert.equal(item.quantity*item.unit_price,241);
 return {invoice,item};
}
function fakeBooks({invoice,item},kind="saved"){
 const parent={id:"sample-invoice",company_id:company,invoice_number:1,client_name:invoice.client_name,status:"paid",voided_at:null};
 const payment={id:"sample-payment",company_id:company,invoice_id:parent.id,amount:item.quantity*item.unit_price,payment_date:today,
 method:null,reference:null,note:null,voided_at:null};
 const requests=[];const sb={from(table){let filters={},count;
 const q={select(_,opts){count=opts?.count;return q},eq(k,v){filters[k]=v;return q},is(){return q},gte(){return q},lte(){return q},order(){return q},
 range(){assert.equal(table,"invoice_payments");assert.equal(filters.company_id,company);assert.equal(count,"exact");return Promise.resolve({data:[payment],count:1});},
 in(k,ids){assert.equal(table,"invoices");assert.equal(filters.company_id,company);assert.deepEqual(ids,[parent.id]);assert.equal(count,"exact");
 return Promise.resolve(kind==="missing-parent"?{data:[],count:0}:{data:[kind==="foreign-parent"?{...parent,company_id:"other"}:parent],count:1});}};
 return q;}};
 const fakeFetch=async(_url,opts)=>{const body=JSON.parse(opts.body);requests.push(body);
 assert.equal(body.source_company_id,company);assert.equal(body.source_app,"workteams");
 assert.equal(body.rows.length,1);assert.equal(body.rows[0].amount,241);assert.equal(body.rows[0].source_id,payment.id);
 assert.equal(body.rows[0].invoice_source_id,parent.id);
 return {ok:true,json:async()=>kind==="closed-period"?{saved:0,updated:0,skipped:[{source_id:payment.id,reason:"That row is inside a closed period."}]}:
 kind==="duplicate"?{saved:0,updated:0,skipped:[{source_id:payment.id,reason:"Already in the books."}]}:
 kind==="missing-receipt"?{}:{saved:1,updated:0,skipped:[]}};
 };
 const make=new Function("createClient","fetch","process","parseBooksReceipt",sender.replace(/^import .*\n/gm,"").replaceAll("export ","")+";return sendCompanyToBooks;");
 const run=make(()=>sb,fakeFetch,{env:{SUPABASE_SERVICE_ROLE_KEY:"synthetic",RIDGEFRONT_BOOKS_KEY:"synthetic"}},parseBooksReceipt);
 return {requests,run:()=>run(company)};
}
test("sample business: manager schedule review, accepted bid, contract, manual invoice and payment receipt agree",async()=>{
 const x=await managerInputs();const f=fakeBooks(x);const r=await f.run();
 assert.equal(r.saved,1);assert.equal(r.paymentsSent,1);assert.equal(f.requests[0].rows[0].amount,241);
 assert.match(formatBooksSendResult(r),/1 saved/);
});
test("incomplete or foreign accepted bid interrupts the manager handoff",async()=>{
 await assert.rejects(readAcceptedBidPrefill(bidDb({foreign:true}),company,bid.id));
 await assert.rejects(readAcceptedBidPrefill(bidDb({truncated:true}),company,bid.id));
});
test("missing or foreign invoice parent sends no payments",async()=>{
 for(const kind of ["missing-parent","foreign-parent"]){const f=fakeBooks(await managerInputs(),kind);const r=await f.run();assert.ok(r.error);assert.equal(f.requests.length,0);}
});
test("closed accounting period is review, not already-booked",async()=>{
 const f=fakeBooks(await managerInputs(),"closed-period");const r=await f.run();assert.equal(r.saved,0);assert.equal(r.alreadyBooked,0);assert.equal(r.requiresReview,1);
 assert.match(formatBooksSendResult(r),/1 skipped for other reasons/);
});
test("exact duplicate source is reported separately; missing receipt never counts as saved",async()=>{
 const x=await managerInputs(),d=fakeBooks(x,"duplicate"),u=fakeBooks(x,"missing-receipt");
 const dr=await d.run(),ur=await u.run();assert.equal(dr.alreadyBooked,1);assert.equal(dr.saved,0);assert.equal(ur.unconfirmed,1);assert.equal(ur.saved,0);
 assert.match(formatBooksSendResult(ur),/Check Accounting before trying again/);
});
