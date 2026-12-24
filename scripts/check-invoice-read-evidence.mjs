import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readInvoiceDetail } from "../lib/invoice-detail-read.mjs";
import { readInvoiceLocations } from "../lib/invoice-location-read.mjs";
import { readSupplyRows } from "../lib/supply-register-read.mjs";

let evidence;
try { evidence = await import("../lib/invoice-read-evidence.mjs"); } catch {}
const listPage=readFileSync("app/app/[companyId]/invoices/page.js","utf8");
const detailPage=readFileSync("app/app/[companyId]/invoices/[id]/page.js","utf8");
const base={id:"inv",company_id:"co",status:"issued",issue_date:"2026-12-01",due_date:null,updated_at:"2026-12-01T12:00:00Z",subtotal:"100.00",tax_rate:"0.000",tax_amount:"0.00",total:"100.00",amount_paid:"30.00"};
const line={id:"line",company_id:"co",invoice_id:"inv",quantity:"2.000",unit_price:"50.00",amount:"100.00"};
const pay={id:"pay",company_id:"co",invoice_id:"inv",amount:"30.00",payment_date:"2026-12-02",voided_at:null};
function fixture(options={}){
  const data={invoices:[{...base,...options.invoice}],invoice_line_items:options.items??[line],invoice_payments:options.payments??[pay],locations:[],location_private:[]};
  const calls=[];let invoiceReads=0;
  const sb={from(table){
    const q={select(_cols,opts){this.exact=opts?.count;return q},eq(){return q},order(){return q},
      async maybeSingle(){calls.push(table);invoiceReads++;
        return {data: invoiceReads>1&&options.latest?{...data.invoices[0],...options.latest}:{...data.invoices[0]},error:null};},
      async range(start,end){calls.push(table);return {data:data[table].slice(start,end+1),count:data[table].length,error:null};}
    };return q;
  }};
  return {sb,calls};
}
async function detail(opts={}) {
  const f=fixture(opts);
  return {result:await readInvoiceDetail(f.sb,"co","inv"),calls:f.calls};
}
async function listLoad(options={}){
  const f=fixture(options),state={};
  const readVersion={current:0},activeCompany={current:"co"},company={id:"co"};
  const start=listPage.indexOf("  async function load()");
  const body=listPage.slice(start,listPage.indexOf("\n  useEffect(() =>",start));
  const helpers=listPage.slice(listPage.indexOf("function missingInvoiceRegister"),listPage.indexOf("export default function"));
  const args={readVerifiedRows:readSupplyRows,readInvoiceLocations,invoiceRegisterVerified:evidence?.invoiceRegisterVerified,
    activeCompany,readVersion,company,isManager:true,supabase:()=>f.sb,setReadState:v=>state.readState=v,
    setVerifiedCompanyId:v=>state.verifiedCompanyId=v,setLocationsUnavailable:v=>state.locationsUnavailable=v,
    setInvoices:v=>state.invoices=v,setLocations:v=>state.locations=v,setForm:()=>{}};
  await new Function(...Object.keys(args),helpers+"\n"+body+"\nreturn load();")(...Object.values(args));
  return state;
}

test("valid stored ledger detail loads, header is re-read in the same scope",async()=>{
  const r=await detail();assert.equal(r.result.state,"ready");
  assert.equal(r.calls.filter(x=>x==="invoices").length,2);
});
test("list refuses malformed or missing money instead of rendering zero",async()=>{
  for(const value of [null,"", "NaN","12abc","1.001",Infinity,-1]){
    const r=await listLoad({invoice:{amount_paid:value}});
    assert.equal(r.readState,"failed",String(value));assert.deepEqual(r.invoices,[]);
  }
});
test("list refuses inconsistent stored status/amount or impossible date",async()=>{
  for(const invoice of [{status:"unknown"},{status:"paid",amount_paid:30},{status:"draft",amount_paid:30},{amount_paid:101},{amount_paid:100},
    {due_date:"2026-02-31"},{issue_date:null},{due_date:"nonsense"}]){
    assert.equal((await listLoad({invoice})).readState,"failed",JSON.stringify(invoice));
  }
});
test("known legitimate status and amounts remain visible",async()=>{
  for(const invoice of [{status:"draft",total:0,amount_paid:0},{status:"issued",total:0,amount_paid:0},{status:"paid",total:100,amount_paid:100},{status:"void",total:100,amount_paid:30},{total:"30.00",amount_paid:"0.00",due_date:"2028-02-29"}]){
    const r=await listLoad({invoice});assert.equal(r.readState,"ready");
  }
});
test("detail refuses child/header active ledger mismatch, not a plausible total",async()=>{
  for(const payments of [[],[{...pay,amount:29}], [{...pay,amount:31}], [{...pay,voided_at:"2026-12-05T12:00:00Z"}]]){
    assert.equal((await detail({payments})).result.state,"failed");
  }
});
test("detail refuses absent or invalid payment void state, invalid money and date",async()=>{
  for(const p of [{...pay,voided_at:undefined},{...pay,voided_at:""},{...pay,amount:"NaN"},{...pay,payment_date:"2026-02-30"},{...pay,amount:"30.001"},{...pay,amount:0}]){
    assert.equal((await detail({payments:[p]})).result.state,"failed");
  }
});
test("voided original payments remain retained and excluded from active sum",async()=>{
  const result=await detail({payments:[pay,{...pay,id:"void",amount:"20.50",voided_at:"2026-12-05T12:00:00Z"}]});
  assert.equal(result.result.state,"ready");assert.equal(result.result.payments.length,2);
  assert(evidence?.invoiceDetailVerified(base,[line],[pay,{...pay,id:"void",amount:"20.50",voided_at:"2026-12-05T12:00:00Z"}]));
});
test("detail refuses bad subtotal, tax, quantity, stored line amount, total or unknown status",async()=>{
  for(const opts of [
    {invoice:{subtotal:99}},{invoice:{tax_amount:1}},{invoice:{tax_rate:"NaN"}},
    {invoice:{total:101}},{invoice:{updated_at:null}},{items:[]},
    {items:[{...line,quantity:0}]},{items:[{...line,unit_price:"NaN"}]},
    {items:[{...line,amount:"100.01"}]},{invoice:{status:"other"}}
  ]) assert.equal((await detail(opts)).result.state,"failed",JSON.stringify(opts));
});
test("exact decimal half-up line and tax rounding retain valid fractional quantity",async()=>{
  assert(evidence);
  const invoice={...base,status:"draft",amount_paid:"0.00",subtotal:"1.01",tax_rate:"7.250",tax_amount:"0.07",total:"1.08"};
  const item={...line,quantity:"1.005",unit_price:"1.00",amount:"1.01"};
  assert(evidence.invoiceDetailVerified(invoice,[item],[]));
  assert.equal((await detail({invoice,items:[item],payments:[]})).result.state,"ready");
  assert(!evidence.invoiceDetailVerified(invoice,[{...item,amount:"1.00"}],[]));
});
test("changed header during child reads cannot expose contradictory detail",async()=>{
  for(const latest of [{updated_at:"2026-12-02T12:00:00Z"},{client_name:"changed"},{amount_paid:"40.00"}]){
    assert.equal((await detail({latest})).result.state,"failed");
  }
});
test("integer cents handle 0.10 plus 0.20, large verified totals, malformed precision/overflow",()=>{
  assert(evidence);
  const {invoiceCents,formatInvoiceCents,sumInvoiceCents,invoiceBalanceCents}=evidence;
  assert.equal(sumInvoiceCents(["0.10","0.20"],invoiceCents),30);
  assert.equal(formatInvoiceCents(30),"0.30");
  assert.equal(formatInvoiceCents(Number.MAX_SAFE_INTEGER),"90071992547409.91");
  assert.equal(invoiceBalanceCents({total:"100.10",amount_paid:"100.09"}),1);
  for (const v of [null,"",true,"NaN","Infinity","1.001","1e5","10000000000.00",-1])
    assert.throws(()=>invoiceCents(v));
  assert.throws(()=>sumInvoiceCents([Number.MAX_SAFE_INTEGER,1],x=>x));
});
test("actual list derived balance, aging and CSV use cents; no coercion to zero",()=>{
  assert(evidence);
  const start=listPage.indexOf("function balanceOf"), end=listPage.indexOf("// Only an explicit missing invoices relation");
  const helper=new Function("invoiceBalanceCents","validInvoiceDate",listPage.slice(start,end)+"\nreturn {balanceOf,daysPastDue};")(evidence.invoiceBalanceCents,evidence.validInvoiceDate);
  assert.equal(helper.balanceOf({total:"0.30",amount_paid:"0.29"}),1);
  assert.equal(helper.daysPastDue("2026-12-01","2026-12-24"),23);
  assert.throws(()=>helper.daysPastDue("2026-02-31","2026-12-24"));
  assert(listPage.includes("sumInvoiceCents(open, balanceOf)")&&listPage.includes("formatInvoiceCents(shownOutstanding)"));
  assert(detailPage.includes("invoiceBalanceCents(invoice) / 100"));
});
