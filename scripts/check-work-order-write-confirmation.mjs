import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import {validateWorkOrderCreate,confirmedWorkOrder,validateWorkOrderComment,confirmedWorkOrderComment} from "../lib/work-order-write.mjs";
const root="app/app/[companyId]/work-orders/",list=fs.readFileSync(root+"page.js","utf8"),detail=fs.readFileSync(root+"[id]/page.js","utf8");
const company={id:"company"},member={id:"member",role:"admin"},locs=[{id:"site"}],members=[{id:"worker"}],form={title:"Fixture order",description:"Fixture details",location_id:"site",priority:"normal",assigned_to:"worker",due_date:"2026-12-26",agreed_price:"12.34"};
const helpers={validateWorkOrderCreate,confirmedWorkOrder,validateWorkOrderComment,confirmedWorkOrderComment};
const payload=validateWorkOrderCreate(form,company.id,locs,members);assert.equal(payload.agreed_price,12.34);assert.equal(validateWorkOrderCreate({...form,agreed_price:"0"},company.id,locs,members).agreed_price,0);assert.equal(validateWorkOrderCreate({...form,agreed_price:""},company.id,locs,members).agreed_price,null);
for(const bad of [{title:""},{title:"x".repeat(161)},{priority:"invalid"},{location_id:"foreign"},{assigned_to:"foreign"},{due_date:"2026-02-30"},{agreed_price:"12x"},{agreed_price:"-1"},{agreed_price:"0.001"}])assert.equal(validateWorkOrderCreate({...form,...bad},company.id,locs,members),null);
assert.ok(confirmedWorkOrder({id:"record",...payload},payload));assert.equal(confirmedWorkOrder({id:"record",...payload,company_id:"other"},payload),false);
const empty=validateWorkOrderCreate({...form,agreed_price:""},company.id,locs,members);const missing={id:"record",...empty};delete missing.agreed_price;assert.equal(confirmedWorkOrder(missing,empty),false);
console.log("PASS work order explicit money/date/vocab and loaded choice identity; receipt must match");
const listFn=list.slice(list.indexOf("async function save(e)"),list.indexOf("\n  if (loading || !company)",list.indexOf("async function save(e)")));
const commentFn=detail.slice(detail.indexOf("async function addComment(e)"),detail.indexOf("\n  async function deleteComment",detail.indexOf("async function addComment(e)")));
function harness(src,isComment,opts={}){
 const writes=[],alerts=[],notifications=[];let loadCount=0;let state=isComment?"Fixture note":form;let resultResolve;
 const request={current:1},pending={current:false};let saver=false;
 const reply=(payload)=>opts.unknown?{data:null,error:null}:opts.wrong?{data:{id:"record",...payload,company_id:"other"},error:null}:{data:{id:"record",...payload},error:null};
 let resolveWrite;const blocked=new Promise(r=>resolveWrite=r);
 const ctx={...helpers,company,member:{...member,role:opts.employee?"employee":"admin"},allowed:true,isManager:!opts.employee,readState:opts.failed?"failed":"ready",clockedIn:!opts.clockedOut,orderId:"order",order:{id:"order",company_id:company.id,assigned_to:opts.otherAssignee?"other":member.id},form:opts.bad?{...form,agreed_price:"junk"}:form,locations:locs,members,request,savePending:pending,commentPending:pending,newComment:opts.bad?"":state,emptyForm:{},setSaving:v=>{saver=v},setCommentSaving:v=>{saver=v},setForm:fn=>{state=fn(state)},setNewComment:fn=>{state=fn(state)},load:()=>{loadCount++;request.current++},alert:s=>alerts.push(s),requireClockedIn:v=>v,supabase:()=>({auth:{getSession:async()=>({data:{session:{access_token:"fixture"}}})},from(table){let payload;return {insert(p){payload=p;writes.push({table,p});return this},select(){return this},async single(){if(opts.delay)await blocked;if(opts.throw)throw Error("network");return reply(payload)}}}}),fetch:async(url,init)=>{notifications.push([url,JSON.parse(init.body)])}};
 const fn=vm.runInNewContext("("+src+")",ctx);return {fn:()=>fn({preventDefault(){}}),writes,alerts,notifications,pending,request,resolveWrite,state:()=>state,loadCount:()=>loadCount,saving:()=>saver,setState:v=>{state=v}};
}
let h=harness(listFn,false);await h.fn();assert.equal(h.writes.length,1);assert.equal(h.notifications.length,1);assert.deepEqual(h.notifications[0][1],{work_order_id:"record",event:"assigned"});assert.equal(h.loadCount(),1);
for(const x of [{unknown:true},{wrong:true},{throw:true}]){h=harness(listFn,false,x);await h.fn();assert.equal(h.writes.length,1);assert.equal(h.notifications.length,0);assert.equal(h.loadCount(),0);assert.equal(h.state(),form);assert.equal(h.saving(),false);assert.equal(h.alerts.length,1)}
for(const x of [{employee:true},{clockedOut:true},{failed:true},{bad:true}]){h=harness(listFn,false,x);await h.fn();assert.equal(h.writes.length,0)}
h=harness(listFn,false,{delay:true});const a=h.fn(),b=h.fn();assert.equal(h.writes.length,1);h.resolveWrite();await Promise.all([a,b]);assert.equal(h.loadCount(),1);
h=harness(listFn,false,{delay:true});const c=h.fn();h.request.current++;h.resolveWrite();await c;assert.equal(h.notifications.length,0);assert.equal(h.loadCount(),0);
h=harness(listFn,false,{delay:true});const d=h.fn();const changed={...form,title:"Another draft"};h.setState(changed);h.resolveWrite();await d;assert.equal(h.state(),changed);
console.log("PASS actual work order create handler: ready manager/clock gate, no double tap, ambiguous/stale receipts, preserved typing, existing notification only after confirmed save");
h=harness(commentFn,true,{employee:true});await h.fn();assert.equal(h.writes.length,1);assert.equal(h.writes[0].p.author_id,member.id);assert.equal(h.state(),"");
for(const x of [{employee:true,otherAssignee:true},{clockedOut:true},{failed:true},{bad:true}]){h=harness(commentFn,true,x);await h.fn();assert.equal(h.writes.length,0)}
for(const x of [{unknown:true},{wrong:true},{throw:true}]){h=harness(commentFn,true,x);await h.fn();assert.equal(h.writes.length,1);assert.equal(h.state(),"Fixture note");assert.equal(h.saving(),false);assert.equal(h.loadCount(),0)}
h=harness(commentFn,true,{delay:true});const z=h.fn(),w=h.fn();assert.equal(h.writes.length,1);h.setState("Another draft");h.resolveWrite();await Promise.all([z,w]);assert.equal(h.state(),"Another draft");
assert.equal(validateWorkOrderComment("","c","o","m"),null);assert.equal(confirmedWorkOrderComment({id:"r",company_id:"x"},validateWorkOrderComment("Body","c","o","m")),false);
console.log("PASS actual comment save, existing assigned worker/clock gate, verified same-company/order/author receipt, ambiguous failure and no duplicate");
console.log("3 work order write-integrity groups passed; status/event/delete routes untouched.");
