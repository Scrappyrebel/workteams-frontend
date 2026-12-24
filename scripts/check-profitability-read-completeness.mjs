import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readSupplyRows } from "../lib/supply-register-read.mjs";
import { MEMBER_PAY_RATE_COLUMNS, resolveEntryPayRate } from "../lib/pay-rate.js";

const page=readFileSync("app/app/[companyId]/profitability/page.js","utf8");
const compute=page.slice(page.indexOf("  async function compute()"),page.indexOf("\n  useEffect(() =>",page.indexOf("  async function compute()")));
const helper=page.includes("function verifiedNumber(")?page.slice(page.indexOf("function verifiedNumber("),page.indexOf("function downloadCsv(")):page.slice(page.indexOf("function csvCell("),page.indexOf("function downloadCsv("));
const RANGES=[{key:"30",days:30},{key:"90",days:90},{key:"all",days:null}];
const LOC="loc_A";
const common={location_id:LOC, company_id:"A"};
const fixtures=()=>({
  locations:[{id:LOC,name:"Building A",company_id:"A"}],
  bids:[{id:"bid_h",...common,pricing_mode:"hourly",hours:"2",hourly_rate:"50",status:"accepted"},
    {id:"bid_sq",...common,pricing_mode:"sqft",square_footage:100,rate_per_sqft:0.5,status:"accepted"},
    {id:"bid_line",...common,pricing_mode:"line_items",status:"accepted"},
    {id:"bid_other",...common,company_id:"B",pricing_mode:"hourly",hours:5,hourly_rate:50,status:"accepted"}],
  bid_items:[{id:"i1",bid_id:"bid_line",quantity:2,unit_price:15}],
  revenue_entries:[{...common,id:"r1",amount:"20",entry_date:"2026-12-01",voided_at:null,void_reason:null},
    {...common,id:"r2",amount:"1000",entry_date:"2026-12-02",voided_at:"2026-12-03T12:00:00Z",void_reason:"Entered twice"}],
  expense_entries:[{...common,id:"e1",amount:5,entry_date:"2026-12-01",voided_at:null,void_reason:null}],
  time_entries:[{...common,id:"t1",member_id:"m1",clock_in_role:"cleaner",pay_rate_applied:20,
    clock_in:"2026-12-01T12:00:00Z",clock_out:"2026-12-01T14:00:00Z"}],
  member_pay:[{company_id:"A",member_id:"m1",cleaner_hourly_rate:30,manager_hourly_rate:40,hourly_rate:10}],
  invoices:[{...common,id:"inv1",invoice_number:12,status:"issued",issue_date:"2026-12-01",total:150,amount_paid:40}]
});
function harness(opts={}) {
  const data=opts.data??fixtures(), calls=[], state={}, updates=[];
  const activeScope={current:opts.scope??{key:"A/owner/90"}}, readVersion={current:0};
  const setters=["Computing","ReportError","ReportScope","Locations","AuditReady","RevEntries","ExpEntries","InvError","InvRows","InvList","Rows"];
  const sb={from(table){
    const filters=[], orders=[];let cols;
    const q={
      select(c,o){cols=c;this.count=o?.count;return this},
      eq(k,v){filters.push(r=>r[k]===v);return this},
      in(k,v){filters.push(r=>v.includes(r[k]));return this},
      not(k,op,v){filters.push(r=>r[k]!==v);return this},
      gte(k,v){filters.push(r=>r[k]>=v);return this},
      order(k,o={}){orders.push([k,o.ascending!==false]);return this},
      async range(a,b){return result(a,b)},
      then(resolve,reject){return result(0,(opts.cap??73)-1).then(resolve,reject)}
    };
    async function result(a,b){
      calls.push({table,cols,count:q.count,a,b,orders:[...orders]});
      await opts.delay?.(table,a,cols);
      if(opts.error?.(table,cols,a))return{error:{code:"42501",message:"fake failure"},data:null,count:null};
      let rows=(data[table]||[]).filter(r=>filters.every(f=>f(r)));
      for (const [k,asc] of [...orders].reverse()) rows.sort((x,y)=>String(x[k]).localeCompare(String(y[k]))*(asc?1:-1));
      const count=rows.length;
      rows=rows.slice(a,Math.min(b+1,a+(opts.cap??73))).map(r=>{
        const copy={};
        for(const c of cols.split(",").map(v=>v.trim())){
          const [alias,key]=c.includes(":")?c.split(":"):[c,c];
          if(Object.hasOwn(r,key))copy[alias]=r[key];
        }
        return copy;
      });
      return opts.alter?.({table,a,rows,count,cols})??{data:rows,count:q.count==="exact"?count:null,error:null};
    }
    return q;
  }};
  const scope=activeScope.current;
  const args={RANGES,range:opts.range??"90",scope,activeScope,readVersion,company:{id:"A",timezone:"America/Chicago"},
    supabase:()=>sb,readVerifiedRows:readSupplyRows,chicagoDaysAgo:()=>"2026-09-25",
    MEMBER_PAY_RATE_COLUMNS,resolveEntryPayRate,
    ...Object.fromEntries(setters.map(k=>["set"+k,v=>{state[k]=v;updates.push(k)}]))
  };
  const build=new Function(...Object.keys(args),helper+"\n"+compute+"\nreturn {compute,csvCell};");
  const result=build(...Object.values(args));
  return {...result,calls,state,updates,scope,activeScope,readVersion};
}
async function execute(opts={}){const h=harness(opts);await h.compute();return h}
const ready=h=>h.state.ReportScope===h.scope && h.state.ReportError===null && h.state.Computing===false;
const failed=h=>{assert.equal(h.state.ReportScope,null);assert.equal(h.state.ReportError,h.scope);assert(!h.updates.includes("Rows"));assert(!h.updates.includes("InvRows"));assert(!h.updates.includes("RevEntries"));};

test("same known financial definitions: all-time accepted bids, nonvoid manual entries, snapshot labor, separate invoice",async()=>{
  const h=await execute();assert.equal(h.state.Rows[0].revenue,200);assert.equal(h.state.Rows[0].cost,45);
  assert.equal(h.state.Rows[0].profit,155);assert.equal(h.state.InvRows[0].invoiced,150);assert.equal(h.state.InvRows[0].paid,40);
  assert(ready(h));assert.equal(h.state.RevEntries[1]?.voided_at??h.state.RevEntries[0]?.voided_at,"2026-12-03T12:00:00Z");
});
test("server cap 73 over 1010 revenue entries cannot silently understate profit",async()=>{
  const data=fixtures(); data.revenue_entries=Array.from({length:1010},(_,i)=>({...common,id:"r"+String(i).padStart(4,"0"),amount:1,entry_date:"2026-12-01",voided_at:null,void_reason:null}));
  const h=await execute({data});assert.equal(h.state.Rows[0].revenue,1190);assert.equal(h.state.RevEntries.length,1010);assert(ready(h));
});
test("all source queries require exact count and stable order",async()=>{
  const h=await execute();assert(ready(h));assert(h.calls.every(c=>c.count==="exact"&&c.orders.length>0));
  assert(h.calls.some(c=>c.table==="member_pay"&&c.cols.includes("id:member_id")));
});
test("accepted line-item bid batches are bounded and fully counted",async()=>{
  const data=fixtures();data.bids=Array.from({length:121},(_,i)=>({...common,id:"b"+i,pricing_mode:"line_items",status:"accepted"}));
  data.bid_items=data.bids.flatMap(b=>Array.from({length:3},(_,j)=>({id:b.id+"_"+j,bid_id:b.id,quantity:1,unit_price:2})));
  const h=await execute({data});assert(ready(h));assert.equal(h.state.Rows[0].revenue,746);
  assert(h.calls.filter(c=>c.table==="bid_items").length>3);
});
test("every required read failure blocks figures/CSV instead of displaying plausible zero",async()=>{
  for(const table of Object.keys(fixtures())) failed(await execute({error:t=>t===table}));
});
test("missing void metadata cannot revive prior void or allow edits",async()=>{
  const data=fixtures();delete data.revenue_entries[1].voided_at;
  failed(await execute({data}));
  failed(await execute({error:(t,c)=>t==="revenue_entries"&&c.includes("voided_at")}));
});
test("pagination count drift, duplicate and interrupted empty page fail closed",async()=>{
  const data=fixtures();data.revenue_entries=Array.from({length:160},(_,i)=>({...common,id:"r"+i,amount:1,entry_date:"2026-12-01",voided_at:null,void_reason:null}));
  for(const kind of ["count","duplicate","empty"]){
    const h=await execute({data,alter:({table,a,rows,count})=>table==="revenue_entries"&&a>0?
      {data:kind==="empty"?[]:kind==="duplicate"?[rows[0],rows[0]]:rows,count:kind==="count"?count+1:count,error:null}:undefined});
    failed(h);
  }
});
test("unexpected cross-company source rows never publish a report",async()=>{
  for(const table of ["locations","bids","revenue_entries","expense_entries","time_entries","member_pay","invoices"]){
    const h=await execute({alter:({table:t,rows,count})=>t===table?{data:rows.map(r=>({...r,company_id:"B"})),count,error:null}:undefined});
    failed(h);
  }
});
test("failed void audit cannot report voided revenue as real money",async()=>{
  const h=await execute({error:(t,c)=>t==="revenue_entries"&&c.includes("voided_at")});
  if(h.state.Rows) assert.equal(h.state.Rows[0].revenue,200,"voided record must not count");
  else failed(h);
});
test("foreign or reused bid items are rejected before any totals publish",async()=>{
  const h=await execute({alter:({table,rows,count})=>table==="bid_items"?{data:rows.map(r=>({...r,bid_id:"not_requested"})),count,error:null}:undefined});
  failed(h);
});
test("missing mapped location cannot silently drop money",async()=>{
  for (const table of ["bids","revenue_entries","expense_entries","time_entries","invoices"]){
    const data=fixtures();data[table][0].location_id="missing_location";failed(await execute({data}));
  }
});
test("unallocated legitimate money remains distinct and counted",async()=>{
  const data=fixtures();data.bids[0].location_id=null;data.revenue_entries[0].location_id=null;
  data.expense_entries[0].location_id=null;data.time_entries[0].location_id=null;data.invoices[0].location_id=null;
  const h=await execute({data});assert(ready(h));const u=h.state.Rows.find(r=>r.id==="__unallocated");
  assert.equal(u.revenue,120);assert.equal(u.cost,45);assert.equal(h.state.InvRows[0].id,"__unallocated");
});
test("missing, malformed, overflow amount and unsupported bid modes are not fake zero",async()=>{
  for(const v of [null,"", "12zz", "Infinity",1e50]){
    const data=fixtures();data.revenue_entries[0].amount=v;failed(await execute({data}));
  }
  const data=fixtures();data.bids[0].pricing_mode="unknown";failed(await execute({data}));
});
test("same pay-rate chain retained; valid zero accepted; absent or malformed rate unknown",async()=>{
  for(const [snapshot,cleaner,legacy,expected] of [[null,30,10,60],[null,null,10,20],[0,30,10,0]]){
    const data=fixtures();data.time_entries[0].pay_rate_applied=snapshot;data.member_pay[0].cleaner_hourly_rate=cleaner;data.member_pay[0].hourly_rate=legacy;
    const h=await execute({data});assert.equal(h.state.Rows[0].labor,expected);assert(ready(h));
  }
  for(const snapshot of [null,"bad",-1]){
    const data=fixtures();data.time_entries[0].pay_rate_applied=snapshot;data.member_pay=[];failed(await execute({data}));
  }
});
test("malformed closed labor interval fails instead of misleading cost",async()=>{
  for(const end of ["invalid","2026-12-01T11:00:00Z"]){
    const data=fixtures();data.time_entries[0].clock_out=end;failed(await execute({data}));
  }
});
test("scope change while read pending drops all late results",async()=>{
  let resume;const waiting=new Promise(r=>{resume=r});let entered;
  const started=new Promise(r=>{entered=r});
  const h=harness({delay:async(t)=>{if(t==="locations"){entered();await waiting}}});
  const pending=h.compute();await started;h.activeScope.current={key:"B/owner/90"};resume();await pending;
  assert(!h.updates.includes("Rows"));assert(!h.updates.includes("RevEntries"));assert(!h.updates.includes("InvRows"));
});
test("new same-scope request wins even if older query resolves last",async()=>{
  let resume;const waiting=new Promise(r=>{resume=r});let entered,first=true;
  const started=new Promise(r=>{entered=r});
  const h=harness({delay:async(t)=>{if(t==="locations"&&first){first=false;entered();await waiting}}});
  const pending=h.compute();await started;await h.compute();assert(ready(h));
  resume();await pending;assert.equal(h.updates.filter(k=>k==="Rows").length,1);
});
test("bookkeeper CSV formula injection fenced, signed numeric money unchanged; report scope gates render/export",()=>{
  const h=harness();assert.equal(h.csvCell("=2+2"),"'=2+2");assert.equal(h.csvCell("-12.40"),"-12.40");
  assert.equal(h.csvCell("Normal, Inc."),'"Normal, Inc."');
  assert(page.includes("reportScope === scope")&&page.includes("if (!reportReady || activeScope.current !== scope) return;"));
  assert(page.includes("No totals or CSV are shown.")&&page.includes("Retry report"));
});
