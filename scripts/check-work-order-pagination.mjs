import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";
import { readWorkOrderList } from "../lib/work-order-read.mjs";
import { countWorkOrdersByStatus, countOverdueWorkOrders, searchWorkOrders } from "../lib/work-order-list.mjs";

const path = "app/app/[companyId]/work-orders/page.js";
const source = readFileSync(path, "utf8");
const body = source.split("  async function load() {")[1].split("\n  useEffect(")[0];
const rows = Array.from({length:1201}, (_, i) => ({
  id:"order-"+String(i).padStart(4,"0"), company_id:"c1", assigned_to:i%2?"m1":"m2",
  status:i===1200?"open":"completed", title:i===1200?"Older unresolved repair":"Repair",
  due_date:"2026-12-01", created_at:"2026-12-02",
}));
const members = Array.from({length:1201}, (_,i)=>({id:"m"+(i+1),company_id:"c1",display_name:"Member "+(i+1)}));
const locations = Array.from({length:1202}, (_,i)=>({id:"l"+i,company_id:"c1",name:"Site "+i}));
const dataset = {
  work_orders:[...rows,{id:"other",company_id:"c2",assigned_to:"m1",status:"open"}],
  team_directory:[...members,{id:"other-member",company_id:"c2",display_name:"Other"}],
  locations:[...locations,{id:"other-location",company_id:"c2",name:"Other"}]
};
function harness({manager=true, member="m1", cap=1000, fault=()=>null, data=dataset}={}) {
  const calls=[], state={}, request={current:0};
  const sb={from(table) {
    const c={table, filters:[], orders:[], options:{}, start:0, end:Infinity};
    const q={
      select(fields,options={}){c.fields=fields;c.options=options;return q;},
      eq(key,value){c.filters.push([key,value]);return q;},
      in(key,value){c.filters.push([key,value]);return q;},
      order(key,opts){c.orders.push([key,opts]);return q;},
      range(start,end){c.start=start;c.end=end;return q;},
      then(resolve,reject){return Promise.resolve().then(()=>{
        calls.push({...c});
        const filtered=(data[table]||[]).filter(r=>c.filters.every(([key,v])=>Array.isArray(v)?v.includes(r[key]):r[key]===v));
        const page=filtered.slice(c.start,Math.min(c.end+1,c.start+cap));
        const result={data:page,count:c.options.count==="exact"?filtered.length:null,error:null};
        return fault(c,result)||result;
      }).then(resolve,reject);}
    };return q;
  }};
  const context={request,company:{id:"c1"},member:{id:member},isManager:manager,supabase:()=>sb,readWorkOrderList};
  for(const key of ["Orders","Locations","Members","ReadState"])context["set"+key]=v=>state[key]=v;
  return {load:vm.runInNewContext("(async function load() {"+body+")",context),calls,state,request};
}
test("actual list load retrieves older open order and complete manager selectors despite server cap",async()=>{
  const h=harness();await h.load();
  assert.equal(h.state.ReadState,"ready");
  assert.equal(h.state.Orders.length,1201);
  assert.equal(h.state.Locations.length,1202);
  assert.equal(h.state.Members.length,1201);
  assert.equal(countWorkOrdersByStatus(h.state.Orders).open,1);
  assert.equal(countOverdueWorkOrders(h.state.Orders,"2026-12-24"),1);
  assert.equal(searchWorkOrders(h.state.Orders,"older unresolved").length,1);
  assert.ok(h.calls.every(c=>c.options.count==="exact" && c.filters.some(([k,v])=>k==="company_id"&&v==="c1")));
  assert.ok(h.calls.filter(c=>c.table==="work_orders").every(c=>c.orders.at(-1)[0]==="id"));
});
test("smaller provider page size still completes without skipping rows",async()=>{
  const h=harness({cap:37});await h.load();
  assert.equal(h.state.Orders.length,1201);assert.equal(new Set(h.state.Orders.map(r=>r.id)).size,1201);
});
test("employee remains restricted to their own orders and no manager selectors",async()=>{
  const h=harness({manager:false,cap:83});await h.load();
  assert.equal(h.state.ReadState,"ready");assert.equal(h.state.Orders.length,600);
  assert.ok(h.state.Orders.every(r=>r.assigned_to==="m1"&&r.assignee_name==="Member 1"));
  assert.ok(h.calls.filter(c=>c.table==="work_orders").every(c=>c.filters.some(([k,v])=>k==="assigned_to"&&v==="m1")));
  assert.equal(h.state.Locations.length,0);assert.equal(h.state.Members.length,0);
  assert.ok(!h.calls.some(c=>c.table==="locations"));
});
for(const [label,fault] of [
  ["later page denial",(c,r)=>c.table==="work_orders"&&c.start>0?{error:{message:"denied"}}:null],
  ["later page empty",(c,r)=>c.table==="work_orders"&&c.start>0?{...r,data:[]}:null],
  ["count changed",(c,r)=>c.table==="work_orders"&&c.start>0?{...r,count:r.count+1}:null],
  ["duplicate row",(c,r)=>c.table==="work_orders"&&c.start>0?{...r,data:[rows[0],...r.data.slice(1)]}:null],
  ["missing exact count",(c,r)=>c.table==="work_orders"?{...r,count:null}:null],
  ["supporting records fail",(c,r)=>c.table==="locations"&&c.start>0?{error:{message:"offline"}}:null],
]){
  test(label+" prevents false complete list and permits retry",async()=>{
    let failing=true;const h=harness({fault:(c,r)=>failing?fault(c,r):null});await h.load();
    assert.equal(h.state.ReadState,"failed");assert.equal(h.state.Orders,undefined);
    failing=false;await h.load();assert.equal(h.state.ReadState,"ready");assert.equal(h.state.Orders.length,1201);
  });
}
test("genuine empty order list remains ready",async()=>{
  const h=harness({data:{work_orders:[],locations:[],team_directory:[]}});await h.load();
  assert.equal(h.state.ReadState,"ready");assert.equal(h.state.Orders.length,0);
});
test("invalidated pending view never paints results",async()=>{
  const h=harness();const pending=h.load();h.request.current++;await pending;
  assert.equal(h.state.ReadState,"loading");assert.equal(h.state.Orders,undefined);
});
