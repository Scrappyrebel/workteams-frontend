import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {readInvoiceDetail} from "../lib/invoice-detail-read.mjs";
const base={id:"inv",company_id:"fake",client_name:"Fake client",client_contact:"fake@example.test"};
function fixture(opts={}){
 const rows={
  invoice_line_items:Array.from({length:opts.items??1005},(_,i)=>({id:"item"+i,company_id:"fake",invoice_id:"inv"})),
  invoice_payments:Array.from({length:opts.payments??54},(_,i)=>({id:"p"+i,company_id:"fake",invoice_id:"inv",voided_at:i===3?"2026-12-25":null})),
  locations:Array.from({length:opts.locations??35},(_,i)=>({id:"loc"+i,company_id:"fake"}))
 };
 const calls=[];
 const sb={from(table){let where=[],orders=[];
  const query={select(fields,options){if(table!=="invoices")assert.equal(options.count,"exact");return query},eq(k,v){where.push([k,v]);return query},order(k){orders.push(k);return query},
   async maybeSingle(){
    assert.equal(table,"invoices");assert.deepEqual(where,[["id","inv"],["company_id","fake"]]);
    if(opts.headerThrows)throw Error("network");
    if(opts.headerError)return {data:null,error:{code:opts.headerError}};
    if(opts.missing)return {data:null,error:null};
    return {data:opts.wrongId?{...base,id:"other"}:opts.wrongCompany?{...base,company_id:"other"}:base,error:null};
   },
   async range(a,b){
    assert.ok(where.some(x=>x[0]==="company_id"&&x[1]==="fake"));if(table!=="locations")assert.ok(where.some(x=>x[0]==="invoice_id"&&x[1]==="inv"));
    assert.equal(orders.at(-1),"id");calls.push({table,a,b});
    if(opts.fail===table&&(!opts.late||a>0))return {error:{message:"bad"},data:null,count:null};
    if(opts.throws===table)throw Error("network");
    const originals=rows[table];
    let data=originals.slice(a,Math.min(b+1,a+(opts.cap??47))).map(x=>({...x}));
    if(opts.foreign===table&&data.length)data[0].company_id="other";
    if(opts.wrongChild===table&&data.length)data[0].invoice_id="other";
    if(opts.dup===table&&a>0&&data.length)data[0]=originals[0];
    if(opts.empty===table&&a>0)data=[];
    return {error:null,data,count:opts.missingCount===table?null:originals.length+(opts.drift===table&&a>0?1:0)};
   }};return query;
 }};
 return {sb,rows,calls};
}
test("complete related ledger under reduced provider cap",async()=>{const f=fixture(),r=await readInvoiceDetail(f.sb,"fake","inv");assert.equal(r.status,"ready");assert.deepEqual(r.invoice,base);assert.deepEqual(r.items,f.rows.invoice_line_items);assert.deepEqual(r.payments,f.rows.invoice_payments);assert.deepEqual(r.locations,f.rows.locations);assert.ok(f.calls.some(c=>c.table==="invoice_line_items"&&c.a>0))});
test("genuine empty ledger and locations are distinct from failure",async()=>{const f=fixture({items:0,payments:0,locations:0}),r=await readInvoiceDetail(f.sb,"fake","inv");assert.equal(r.status,"ready");assert.deepEqual(r.items,[]);assert.deepEqual(r.payments,[]);assert.deepEqual(r.locations,[])});
for(const options of [{fail:"invoice_line_items"},{fail:"invoice_payments"},{fail:"locations"},{fail:"invoice_line_items",late:true},{throws:"invoice_payments"},{foreign:"invoice_payments"},{foreign:"locations"},{wrongChild:"invoice_line_items"},{dup:"invoice_line_items"},{empty:"invoice_line_items"},{drift:"invoice_line_items"},{missingCount:"invoice_payments"},{headerThrows:true},{headerError:"42501"},{headerError:"57014"},{wrongCompany:true},{wrongId:true}]){
 test("refuse partial or uncertain data "+JSON.stringify(options),async()=>{const f=fixture(options),r=await readInvoiceDetail(f.sb,"fake","inv");assert.deepEqual(r,{status:"failed"})});
}
for(const code of ["42P01","PGRST205"])test("confirmed unavailable table "+code,async()=>{const f=fixture({headerError:code}),r=await readInvoiceDetail(f.sb,"fake","inv");assert.deepEqual(r,{status:"unavailable"});assert.deepEqual(f.calls,[])});
test("successful zero header is not found",async()=>{const f=fixture({missing:true});assert.deepEqual(await readInvoiceDetail(f.sb,"fake","inv"),{status:"not_found"});assert.deepEqual(f.calls,[])});
const page=fs.readFileSync("app/app/[companyId]/invoices/[id]/page.js","utf8");
const src=page.slice(page.indexOf("  async function load()"),page.indexOf("  useEffect(() => {",page.indexOf("  async function load()")));
function makeController(reader){
 const state={},events=[],loadVersion={current:0};
 const names=["Invoice","Header","Items","Payments","Locations","ReadState","EmailTo"];
 const bindings={company:{id:"fake"},isManager:true,invoiceId:"inv",supabase:()=>({}),readInvoiceDetail:reader,loadVersion};
 for(const name of names)bindings["set"+name]=v=>{state[name]=v;events.push([name,v])};
 const load=new Function(...Object.keys(bindings),src+"\nreturn load;")(...Object.values(bindings));return{load,state,events,loadVersion};
}
const ready={status:"ready",invoice:base,items:[{id:"a"}],payments:[{id:"b"}],locations:[{id:"c"}]};
test("actual loader never publishes invoice before related read settles",async()=>{let finish;const c=makeController(()=>new Promise(r=>finish=r));const task=c.load();assert.deepEqual(c.events,[["ReadState","loading"]]);finish(ready);await task;assert.equal(c.state.ReadState,"ready");assert.deepEqual(c.state.Items,ready.items);assert.deepEqual(c.state.Payments,ready.payments)});
test("actual retry hides a previously successful invoice when read fails",async()=>{let n=0;const c=makeController(async()=>n++?{status:"failed"}:ready);await c.load();await c.load();assert.equal(c.state.ReadState,"failed");assert.equal(c.state.Invoice,null);assert.deepEqual(c.state.Items,[]);assert.deepEqual(c.state.Payments,[])});
test("late stale load cannot overwrite later ready result",async()=>{let first,n=0;const c=makeController(()=>n++?Promise.resolve({...ready,invoice:{...base,client_name:"newer"}}):new Promise(r=>first=r));const old=c.load();await c.load();first({status:"failed"});await old;assert.equal(c.state.ReadState,"ready");assert.equal(c.state.Invoice.client_name,"newer")});
test("cancelled load cannot publish after scope disposal",async()=>{let finish;const c=makeController(()=>new Promise(r=>finish=r));const task=c.load();c.loadVersion.current++;finish(ready);await task;assert.deepEqual(c.events,[["ReadState","loading"]])});
test("actual component scopes state and gates all invoice actions on ready read",()=>{assert.match(page,/CompanyInvoiceDetail key=\{JSON.stringify\(\[company\?\.id, member\?\.id, member\?\.role, params.id\]\)\}/);assert.match(page,/readState !== "ready" \|\| !invoice \|\| !header/);assert.match(page,/Retry invoice load/);assert.match(page,/return \(\) => \{ loadVersion.current\+\+; \}/);assert.ok(page.indexOf('if (readState !== "ready"')<page.indexOf('onClick={sendInvoice}'));assert.ok(page.indexOf('if (readState !== "ready"')<page.indexOf('onSubmit={recordPayment}'))});
