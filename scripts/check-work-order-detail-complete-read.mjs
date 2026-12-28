import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import { readSupplyRows } from "../lib/supply-register-read.mjs";
const src=fs.readFileSync("app/app/[companyId]/work-orders/[id]/page.js","utf8");
const code=src.slice(src.indexOf("async function load()"),src.indexOf("  useEffect(",src.indexOf("async function load()")));
function fixture({n=0,nstaff=0,cap=1000,manager=true,fail="",late=false,drift=false,noCount=false,duplicate=false,empty=false,throws=false,missing=false,foreign=false,gap=null,optionalUnavailable=false}={}){
 const company={id:"fixture-company"},member={id:"fixture-member"},orderId="fixture-order";
 const order={id:orderId,company_id:company.id,assigned_to:foreign?"other":member.id,title:"Fixture"};
 const comments=Array.from({length:n},(_,i)=>({id:"comment-"+i,body:"Update "+i}));
 const staff=Array.from({length:nstaff},(_,i)=>({id:"staff-"+i,display_name:"Employee "+i}));
 const calls=[];let state,shown=null,updates=[],members=[],ev=[],eventOk=null,actorNames={},redirect=false;const request={current:0};
 function table(name){
  let exact=false,filters={},orders=[];
  const q={select(cols,opt){if(name==="work_order_comments")assert.ok(cols.includes("company_members!work_order_comments_author_id_fkey(name:display_name)"));exact=opt?.count==="exact";return q},eq(k,v){filters[k]=v;return q},order(k){orders.push(k);return q},
   maybeSingle:async()=>{assert.equal(name,"work_orders");assert.deepEqual(filters,{id:orderId,company_id:company.id});if(gap)await gap.promise;return {data:missing?null:order,error:fail==="work_orders"?{}:null}},
   range:async(a,b)=>{
    assert.ok(exact);assert.equal(orders.at(-1),"id");
    const all=name==="work_order_comments"?comments:staff;
    if(name==="work_order_comments")assert.deepEqual(filters,{work_order_id:orderId});
    else {assert.equal(name,"team_directory");assert.ok(manager);assert.deepEqual(filters,{company_id:company.id});}
    calls.push([name,a,b]);
    if(throws)throw Error("fixture error");
    if(fail===name&&(!late||a>0))return {data:null,error:{message:"fixture failure"},count:all.length};
    let data=all.slice(a,Math.min(b+1,a+cap));
    if(a>0&&duplicate)data=[all[0],...data.slice(1)];
    if(a>0&&empty)data=[];
    return {data,count:noCount?null:all.length+(drift&&a>0?1:0),error:null};
   },
   then(resolve,reject){
    let all=name==="work_order_comments"?comments:filters.id?[{id:member.id,display_name:"Assigned"}]:staff;
    return Promise.resolve({data:fail===name?null:all.slice(0,cap),error:fail===name?{}:null}).then(resolve,reject);
   }
  };return q;
 }
 const ctx={company,member,orderId,request,isManager:manager,supabase:()=>({from:table}),readSupplyRows,router:{replace(){redirect=true}},
   loadWorkOrderEvents:async()=>({ok:!optionalUnavailable,events:[]}),setReadState:v=>state=v,setOrder:v=>shown=v,setComments:v=>updates=v,
   setMembers:v=>members=v,setAssigneeName(){},setEvents:v=>ev=v,setEventsOk:v=>eventOk=v,setActorNames:v=>actorNames=v};
 vm.runInNewContext(code,ctx);
 return {ctx,request,calls,get result(){return {state,shown,updates,members,ev,eventOk,actorNames,redirect}}};
}
let count=0;
async function check(opts,ready=true){
 const f=fixture(opts);await f.ctx.load();const x=f.result;
 assert.equal(x.state,ready?"ready":"failed");
 if(ready){
  assert.equal(x.shown.title,"Fixture");
  assert.equal(x.updates.length,opts.n||0);
  assert.equal(x.members.length,opts.manager===false?0:opts.nstaff||0);
  assert.equal(x.eventOk,!opts.optionalUnavailable);
 }else{assert.equal(x.shown,null);assert.equal(x.updates.length,0);assert.equal(x.members.length,0);}
 count++;
}
await check({n:1300,nstaff:1301,cap:67});await check({});await check({manager:false,n:1300,nstaff:1301,cap:67});
await check({optionalUnavailable:true,n:301,nstaff:301,cap:67});
for(const flag of ["drift","noCount","duplicate","empty","throws"])await check({n:301,nstaff:301,cap:67,[flag]:true},false);
for(const fail of ["work_orders","work_order_comments","team_directory"])await check({n:301,nstaff:301,fail},false);
for(const fail of ["work_order_comments","team_directory"])await check({n:301,nstaff:301,cap:67,fail,late:true},false);
for(const opts of [{missing:true},{foreign:true,manager:false}]){
 const f=fixture(opts);await f.ctx.load();assert.equal(f.result.redirect,true);assert.equal(f.result.shown,null);assert.deepEqual(f.calls,[]);count++;
}
let release;const gap={promise:new Promise(r=>release=r)};
const stale=fixture({n:5,gap});const pending=stale.ctx.load();stale.request.current++;release();await pending;assert.equal(stale.result.shown,null);assert.equal(stale.calls.length,0);count++;
assert.ok(src.includes('if (readState === "failed")'));
assert.ok(src.includes('if (!isManager && data.assigned_to !== member.id)'));
assert.ok(src.includes('loadWorkOrderEvents(sb, orderId)'));
console.log("Work-order detail complete-read fixtures passed:",count);
