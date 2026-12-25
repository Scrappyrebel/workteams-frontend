import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { readProfitabilityRows,readProfitabilityEntries,numericIfPresent } from "../lib/profitability-complete-read.mjs";
import { resolveEntryPayRate,MEMBER_PAY_RATE_COLUMNS } from "../lib/pay-rate.js";
const src=fs.readFileSync("app/app/[companyId]/profitability/page.js","utf8");
const body=src.slice(src.indexOf("  async function compute()"),src.indexOf("  useEffect(",src.indexOf("  async function compute()")));
function fixture(opts={}){
 const company_id="c1",n=opts.n??1103,location_id="l1";
 const data={
  locations:[{id:location_id,company_id,name:"Fake"}],
  bids:[{id:"b1",company_id,status:"accepted",location_id,pricing_mode:"line_items"},{id:"b2",company_id,status:"accepted",location_id:null,pricing_mode:"hourly",hours:2,hourly_rate:5}],
  bid_items:Array.from({length:n},(_,i)=>({id:"bi"+i,bid_id:"b1",quantity:2,unit_price:3})),
  revenue_entries:[{id:"r1",company_id,location_id,amount:20,entry_date:"2026-12-25",voided_at:null,void_reason:null},{id:"r2",company_id,location_id,amount:500,entry_date:"2026-12-25",voided_at:"2026-12-25T10:00:00Z",void_reason:"fake reason"},{id:"r3",company_id,location_id:null,amount:5,entry_date:"2026-12-25",voided_at:null,void_reason:null}],
  expense_entries:[{id:"e1",company_id,location_id,amount:8,entry_date:"2026-12-25",voided_at:null,void_reason:null}],
  time_entries:Array.from({length:n},(_,i)=>({id:"t"+i,company_id,location_id,member_id:"m1",clock_in:"2026-12-25T10:00:00Z",clock_out:"2026-12-25T11:00:00Z",clock_in_role:"cleaner",pay_rate_applied:null})),
  member_pay:[{member_id:"m1",company_id,cleaner_hourly_rate:10,manager_hourly_rate:20,hourly_rate:5}],
  invoices:Array.from({length:n},(_,i)=>({id:"i"+i,company_id,location_id,status:"issued",issue_date:"2026-12-25",total:10,amount_paid:3})),
 };
 if(opts.empty)for(const t of Object.keys(data))data[t]=[];
 if(opts.invalidLocation)data.bids[0].location_id="missing";
 if(opts.invalidAmount)data.revenue_entries[0].amount="nan";
 if(opts.legacy)data.revenue_entries=data.revenue_entries.filter(row=>!row.voided_at);
 let fail=opts.fail;
 const calls=[],state={},version={current:0},activeReadKey={current:"key"};
 const db={from(table){let fields,count,filters={},order=[],gte={};
  const q={select(f,o){fields=f;count=o?.count;return q},eq(k,v){filters[k]=v;return q},in(k,v){filters[k]=v;return q},not(k,op,v){assert.equal(k,"clock_out");assert.equal(op,"is");assert.equal(v,null);return q},order(k){order.push(k);return q},gte(k,v){gte[k]=v;return q},async range(a,b){
    calls.push({table,a,b,fields,filters,order,gte,count});
    assert.equal(count,"exact");assert.equal(order.at(-1),table==="member_pay"?"member_id":"id");
    if(table==="bid_items")assert.deepEqual(filters,{bid_id:["b1"]});else assert.equal(filters.company_id,company_id);
    if(table==="bids")assert.equal(filters.status,"accepted");
    if(table==="invoices")assert.deepEqual(filters.status,["issued","paid"]);
    if(opts.delay&&table==="locations")await opts.delay;
    if(fail===table&&(!opts.late||a>0))return {error:{code:"57014"},data:null,count:null};
    if(table===opts.thrown)throw Error("network");
    if((table==="revenue_entries"||table==="expense_entries")&&fields.includes("voided_at")&&(opts.legacy||opts.oneLegacy===table||opts.cache===table||opts.lateLegacy===table&&a>0))return {error:{code:opts.cache?"PGRST204":"42703",message:"column "+table+".voided_at does not exist"},data:null,count:null};
    const all=data[table];const rows=all.slice(a,Math.min(b+1,a+(opts.cap??31))).map(row=>({...row}));
    if(table===opts.foreign&&rows.length)rows[0].company_id="other";
    if(table===opts.duplicate&&a>0)rows[0]=all[0];
    if(table===opts.badBid&&rows.length)rows[0].bid_id="foreign";
    if(table===opts.emptyPage&&a>0)rows.splice(0);
    return {error:null,data:rows,count:table===opts.noCount?null:all.length+(table===opts.drift&&a>0?1:0)};
  }};return q}};
 const ctx={activeReadKey,readKey:"key",loading:false,checking:false,company:{id:company_id,timezone:"America/Chicago"},allowed:true,isManager:true,member:{id:"m1",role:"owner"},clockedIn:false,version,range:"90",RANGES:[{key:"90",days:90}],chicagoDaysAgo:()=>"2026-09-26",supabase:()=>db,readProfitabilityRows,readProfitabilityEntries,numericIfPresent,resolveEntryPayRate,MEMBER_PAY_RATE_COLUMNS,...opts.ctx};
 for(const name of ["Computing","ReadState","Locations","AuditReady","RevEntries","ExpEntries","InvRows","InvList","InvError","Rows"])ctx["set"+name]=v=>state[name]=v;
 const compute=new Function(...Object.keys(ctx),body+"\nreturn compute;")(...Object.values(ctx));
 return {compute,state,calls,version,activeReadKey,clearFail:()=>fail=null};
}
test("complete actual report beyond caps, allocation and original formulas",async()=>{const f=fixture();await f.compute();const r=f.state;assert.equal(r.ReadState.status,"ready");assert.equal(r.Rows[0].revenue,1103*6+20);assert.equal(r.Rows[0].labor,1103*10);assert.equal(r.Rows[0].expenses,8);assert.equal(r.Rows[1].revenue,15);assert.equal(r.InvRows[0].invoiced,1103*10);assert.equal(r.InvRows[0].paid,1103*3);assert.equal(r.RevEntries.length,3);assert.equal(r.AuditReady,true);assert.ok(f.calls.some(c=>c.table==="time_entries"&&c.a>1000));assert.ok(f.calls.some(c=>c.table==="revenue_entries"&&c.gte.entry_date==="2026-09-26"));assert.ok(f.calls.some(c=>c.table==="invoices"&&c.gte.issue_date==="2026-09-26"))});
test("actual empty confirmed report is ready",async()=>{const f=fixture({empty:true});await f.compute();assert.equal(f.state.ReadState.status,"ready");assert.deepEqual(f.state.Rows,[])});
for(const table of ["locations","bids","bid_items","revenue_entries","expense_entries","time_entries","member_pay","invoices"])test("failure cannot publish totals "+table,async()=>{const f=fixture({fail:table});await f.compute();assert.equal(f.state.ReadState.status,"failed");assert.equal(f.state.Rows,undefined);assert.equal(f.state.Locations,undefined);assert.equal(f.state.Computing,false);f.clearFail();await f.compute();assert.equal(f.state.ReadState.status,"ready")});
for(const opts of [{fail:"time_entries",late:true},{foreign:"revenue_entries"},{duplicate:"invoices"},{badBid:"bid_items"},{emptyPage:"time_entries"},{noCount:"member_pay"},{drift:"invoices"},{thrown:"locations"},{invalidLocation:true},{invalidAmount:true},{oneLegacy:"revenue_entries"},{cache:"revenue_entries"}])test("unverified report "+JSON.stringify(opts),async()=>{const f=fixture(opts);await f.compute();assert.equal(f.state.ReadState.status,"failed");assert.equal(f.state.Rows,undefined)});
test("confirmed missing audit columns on both existing tables keeps legacy display",async()=>{const f=fixture({legacy:true});await f.compute();assert.equal(f.state.ReadState.status,"ready");assert.equal(f.state.AuditReady,false);assert.equal(f.state.Rows[0].revenue,1103*6+20)});
test("stale scope does not repaint",async()=>{let release;const f=fixture({delay:new Promise(r=>release=r)});const pending=f.compute();f.version.current++;f.activeReadKey.current="new";release();await pending;assert.equal(f.state.Rows,undefined)});
test("existing owner/admin clock restriction guards reads",async()=>{for(const ctx of [{isManager:false},{allowed:false},{member:{id:"m1",role:"admin"},clockedIn:false}]){const f=fixture({ctx});await f.compute();assert.equal(f.calls.length,0)}});
test("actual page hides totals and writes/export on pending or failed",()=>{assert.match(src,/readState.key!==readKey \|\| computing/);assert.match(src,/readState.status==="failed"/);assert.match(src,/No totals or entry changes are available/);assert.match(src,/if\(readState.key!==readKey\|\|readState.status!=="ready"\|\|computing\)return/);assert.match(src,/version.current\+\+; activeReadKey.current=null/);assert.match(src,/resolveEntryPayRate\(e, payByMember\[e.member_id\]\)/)});
