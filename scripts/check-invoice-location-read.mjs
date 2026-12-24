import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readInvoiceDetail } from "../lib/invoice-detail-read.mjs";
import { readSupplyRows } from "../lib/supply-register-read.mjs";
import { invoiceRegisterVerified } from "../lib/invoice-read-evidence.mjs";
let readInvoiceLocations;
try { ({readInvoiceLocations}=await import("../lib/invoice-location-read.mjs")); } catch {}
const listPage=readFileSync("app/app/[companyId]/invoices/page.js","utf8");
const detailPage=readFileSync("app/app/[companyId]/invoices/[id]/page.js","utf8");
const company="co-a",site="loc-a",inv="inv-a";
const fixtures=(status="draft")=>({
  invoices:[{id:inv,company_id:company,location_id:site,status,issue_date:"2026-12-01",due_date:null,updated_at:"2026-12-01T12:00:00Z",subtotal:100,tax_rate:0,tax_amount:0,total:100,amount_paid:0}],
  invoice_line_items:[{id:"item-a",company_id:company,invoice_id:inv,quantity:1,unit_price:100,amount:100}],
  invoice_payments:[],
  locations:[{id:site,company_id:company,name:"Fake site",client_name:"Fake client"}],
  location_private:[{location_id:site,company_id:company,client_phone:"FAKE PHONE",notes:"FAKE PRIVATE NOTE"}]
});
function mock(opts={}){
  const data=opts.data??fixtures(opts.status),calls=[];
  const sb={from(table){
    let cols,exact;const filters=[],orders=[];
    const query={
      select(c,o){cols=c;exact=o?.count==="exact";return this},
      eq(k,v){filters.push(r=>r[k]===v);return this},
      order(k,o={}){orders.push([k,o.ascending!==false]);return this},
      async range(a,b){return result(a,b)},
      async maybeSingle(){const r=await result(0,1);return {...r,data:r.data?.[0]??null}}
    };
    async function result(a,b) {
      calls.push({table,cols,exact,a,b});
      // Exact post-migration 023 shape: public phone column no longer exists.
      if(table==="locations"&&cols.includes("client_phone"))
        return {data:null,count:null,error:{code:"42703",message:"column locations.client_phone does not exist"}};
      if(opts.error?.(table,a))return {data:null,count:null,error:{code:"42501",message:"fake permission denied"}};
      let rows=(data[table]||[]).filter(r=>filters.every(f=>f(r)));
      for(const [k,asc] of [...orders].reverse())rows.sort((x,y)=>String(x[k]).localeCompare(String(y[k]))*(asc?1:-1));
      const count=rows.length;
      rows=rows.slice(a,Math.min(b+1,a+(opts.cap??73))).map(r=>{
        if(cols==="*")return {...r};
        const copy={};
        for(const c of cols.split(",").map(v=>v.trim())){
          const [alias,key]=c.includes(":")?c.split(":"):[c,c];if(Object.hasOwn(r,key))copy[alias]=r[key];
        }
        return copy;
      });
      return opts.alter?.({table,a,rows,count,cols})??{data:rows,count:exact?count:null,error:null};
    }
    return query;
  }};
  return {sb,calls};
}
async function listLoad(opts={}){
  const m=mock(opts),state={form:{location_id:opts.selected??site,client_name:"Typed"}};
  const readVersion={current:0},activeCompany={current:company};
  const helpers=listPage.slice(listPage.indexOf("function missingInvoiceRegister"),listPage.indexOf("export default function"));
  const start=listPage.indexOf("  async function load()");
  const body=listPage.slice(start,listPage.indexOf("\n  useEffect(() =>",start));
  const args={readVerifiedRows:readSupplyRows,readInvoiceLocations,invoiceRegisterVerified,company:{id:company},isManager:opts.manager!==false,
    activeCompany,readVersion,supabase:()=>m.sb,
    setReadState:v=>state.readState=v,setVerifiedCompanyId:v=>state.verifiedCompanyId=v,
    setLocationsUnavailable:v=>state.locationsUnavailable=v,setInvoices:v=>state.invoices=v,
    setLocations:v=>state.locations=v,setForm:f=>state.form=f(state.form)};
  await new Function(...Object.keys(args),helpers+"\n"+body+"\nreturn load();")(...Object.values(args));
  return {...m,state};
}
test("actual draft detail loads under migration 023 and retrieves only private phone",async()=>{
  const m=mock(),r=await readInvoiceDetail(m.sb,company,inv);
  assert.equal(r.state,"ready");assert.equal(r.locations[0].client_phone,"FAKE PHONE");
  assert(!JSON.stringify(r).includes("FAKE PRIVATE NOTE"));
  assert(m.calls.some(c=>c.table==="location_private"&&!c.cols.includes("notes")));
});
test("actual issued detail needs only public site label; no private phone read",async()=>{
  const m=mock({status:"issued"}),r=await readInvoiceDetail(m.sb,company,inv);
  assert.equal(r.state,"ready");assert.equal(r.locations[0].name,"Fake site");
  assert(!m.calls.some(c=>c.table==="location_private"));assert(!Object.hasOwn(r.locations[0],"client_phone"));
});
test("actual invoice list picker works after public phone column removed",async()=>{
  const {state,calls}=await listLoad();
  assert.equal(state.readState,"ready");assert.equal(state.locationsUnavailable,false);
  assert.equal(state.locations[0].client_phone,"FAKE PHONE");
  assert(calls.every(c=>c.table!=="locations"||!c.cols.includes("client_phone")));
});
test("failed private lookup blocks draft detail; list keeps manual entry and clears hidden site id",async()=>{
  const m=mock({error:t=>t==="location_private"}),r=await readInvoiceDetail(m.sb,company,inv);
  assert.equal(r.state,"failed");
  const {state}=await listLoad({error:t=>t==="location_private"});
  assert.equal(state.readState,"ready");assert.equal(state.locationsUnavailable,true);
  assert.equal(state.form.location_id,"");assert.equal(state.form.client_name,"Typed");
  assert.equal(state.locations.length,0);
});
test("verified missing optional contact remains blank without borrowing another site's phone",async()=>{
  assert(readInvoiceLocations);
  const data=fixtures();data.locations.push({id:"loc-b",company_id:company,name:"No contact",client_name:null});
  const m=mock({data}),res=await readInvoiceLocations(m.sb,company);
  assert.equal(res.error,null);assert.equal(res.data.find(s=>s.id==="loc-b").client_phone,"");
  assert.equal(res.data.find(s=>s.id===site).client_phone,"FAKE PHONE");
});
test("more than 1000 location and contact rows verified despite server row cap",async()=>{
  assert(readInvoiceLocations);
  const data=fixtures();data.locations=Array.from({length:1010},(_,i)=>({id:"loc"+i,company_id:company,name:"Site "+i}));
  data.location_private=data.locations.map((l,i)=>({location_id:l.id,company_id:company,client_phone:"FAKE "+i}));
  const m=mock({data}),r=await readInvoiceLocations(m.sb,company);
  assert.equal(r.error,null);assert.equal(r.data.length,1010);assert.equal(r.data.find(s=>s.id==="loc1009").client_phone,"FAKE 1009");
});
test("foreign location/contact, orphan or missing contact data never joins to invoice picker",async()=>{
  assert(readInvoiceLocations);
  for(const kind of ["foreign","orphan","mismatch","missing"]){
    const m=mock({alter:({table,rows,count})=>table==="location_private"?{data:rows.map(r=>kind==="foreign"?{...r,company_id:"co-b"}:kind==="orphan"?{...r,id:"orphan",location_id:"orphan"}:kind==="mismatch"?{...r,id:"wrong"}:{...r,client_phone:undefined}),count,error:null}:undefined});
    assert((await readInvoiceLocations(m.sb,company)).error,kind);
  }
  const h=mock({alter:({table,rows,count})=>table==="locations"?{data:rows.map(r=>({...r,company_id:"co-b"})),count,error:null}:undefined});
  assert((await readInvoiceLocations(h.sb,company)).error);
});
test("duplicate/private partial reads fail closed",async()=>{
  assert(readInvoiceLocations);
  for(const kind of ["duplicate","truncated"]){
    const m=mock({alter:({table,rows,count,a})=>table==="location_private"?{data:a>0?[]:kind==="duplicate"?[rows[0],rows[0]]:rows,count:count+1,error:null}:undefined});
    assert((await readInvoiceLocations(m.sb,company)).error,kind);
  }
});
test("invoice register requires exact company scope and never reads as non-manager",async()=>{
  const denied=await listLoad({manager:false});assert.equal(denied.calls.length,0);
  const wrong=await listLoad({alter:({table,rows,count})=>table==="invoices"?{data:rows.map(r=>({...r,company_id:"co-b"})),count,error:null}:undefined});
  assert.equal(wrong.state.readState,"failed");assert.equal(wrong.state.invoices.length,0);
});
test("same-company viewer/role changes remount list/detail; no new write or send path",()=>{
  assert(listPage.includes("<InvoicesContent key={key} />"));
  assert(detailPage.includes("<InvoiceDetailContent key={key} />"));
  assert(listPage.includes("member?.user_id, member?.role")&&detailPage.includes("member?.user_id, member?.role"));
  assert(listPage.includes("!locations.some(l => l.id === form.location_id)"));
  assert.equal((detailPage.match(/\.from\("invoice_payments"\)\s*\.insert/g)||[]).length,1);
  assert.equal((detailPage.match(/fetch\("\/api\/invoices\/send"/g)||[]).length,1);
});
