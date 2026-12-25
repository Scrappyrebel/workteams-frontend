import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { readWorkOrderList } from "../lib/work-order-read.mjs";
import { readSupplyRows } from "../lib/supply-register-read.mjs";

const root = "app/app/[companyId]/work-orders/";
const sources = [root + "page.js", root + "[id]/page.js"].map(p => readFileSync(p, "utf8"));
const setters = ["Orders","Locations","Members","Order","Comments","AssigneeName","Events","EventsOk","ActorNames","ReadState"];
function harness(detail, results, {manager = true, member = "m1"} = {}) {
  const calls = [], redirects = [], state = {};
  const request = {current: 0};
  const queue = [...results];
  const context = { readWorkOrderList, readSupplyRows, request, company: {id:"c1"}, member:{id:member}, isManager:manager, orderId:"o1",
    router:{replace:path=>redirects.push(path)}, loadWorkOrderEvents:async()=>({ok:false,events:[]}),
    supabase:()=>({from(table){
      const call = {table,filters:[]}; calls.push(call);
      const q = {select(){return q},order(){return q},eq(...args){call.filters.push(args);return q},in(...args){call.filters.push(args);return q},maybeSingle(){return q},range(){return q},
        then(resolve,reject){return Promise.resolve().then(()=>{if(!queue.length)throw Error("Unexpected query");const value=queue.shift();if(value instanceof Error)throw value;return value;}).then(resolve,reject)}};
      return q;
    }})
  };
  for (const key of setters) context["set"+key]=value=>{state[key]=value;};
  const body=sources[Number(detail)].split("  async function load() {")[1].split("\n  useEffect(")[0];
  const load=vm.runInNewContext("(async function load() {"+body+")",context);
  return {load,state,calls,redirects,request};
}
const ok = data=>({data,error:null,count:Array.isArray(data)?data.length:null});
const fail = {data:null,error:{message:"network"}};
for(const detail of [false,true]){
  test((detail?"detail":"list")+" failed or rejected read is recoverable",async()=>{
    for(const error of [fail,new Error("offline")]){
      const h=harness(detail,[error, ... (detail ? [ok({id:"o1",assigned_to:null}),ok([]),ok([])] : [ok([]),ok([]),ok([])])]);
      await h.load(); assert.equal(h.state.ReadState,"failed");assert.equal(h.redirects.length,0);
      await h.load(); assert.equal(h.state.ReadState,"ready");
    }
  });
  test((detail?"detail":"list")+" supporting read failure never publishes an empty success",async()=>{
    const h=harness(detail,detail?[ok({id:"o1",assigned_to:null}),fail]:[ok([{id:"o1",assigned_to:"m1"}]),fail]);
    await h.load();assert.equal(h.state.ReadState,"failed");assert.equal(h.state[detail?"Order":"Orders"],undefined);
  });
  test((detail?"detail":"list")+" invalidated request cannot publish or redirect",async()=>{
    const h=harness(detail,detail?[ok(null)]:[ok([]),ok([]),ok([])]);
    const pending=h.load();h.request.current++;await pending;
    assert.equal(h.state.ReadState,"loading");assert.equal(h.redirects.length,0);
    assert.equal(h.state[detail?"Order":"Orders"],undefined);
  });
}
test("employee query keeps company and assignee scope",async()=>{
  const h=harness(false,[ok([{id:"o1",assigned_to:"m1"}]),ok([])],{manager:false});
  await h.load();
  assert.deepEqual(h.calls[0].filters,[["company_id","c1"],["assigned_to","m1"]]);
  assert.equal(h.state.Orders[0].assignee_name,"Assigned team member");
  assert.equal(h.calls.length,2);
});
test("detail missing or other employee assignment still redirects",async()=>{
  for(const row of [null,{id:"o1",assigned_to:"m2"}]){
    const h=harness(true,[ok(row)],{manager:false});
    await h.load();assert.deepEqual(h.redirects,["/app/c1/work-orders"]);
    assert.equal(h.state.Order,undefined);assert.equal(h.calls.length,1);
  }
});
test("both routes key state to scope and expose a retry",()=>{
  for(const source of sources){
    assert.match(source,/key=\{JSON\.stringify\(\[/);
    assert.match(source,/role="alert"[^>]*>[^<]*<button type="button" onClick=\{load\}>Retry/);
    assert.match(source,/return \(\) => \{ request\.current\+\+; \};/);
  }
});
