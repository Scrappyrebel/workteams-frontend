import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const source = readFileSync("components/SendToBooksButton.js","utf8");
const body=source.slice(source.indexOf("function CompanyBooksSend("),source.indexOf("  return (\n    <section"))
  .replace("  if (!companyId || !connected) return null;", "");
const make=new Function("useState","useRef","useLayoutEffect","useEffect","supabase","fetch","formatBooksSendResult",body+"return {connected,busy,message,send:connected?send:null};}\nreturn CompanyBooksSend;");
const session=(id="u1")=>({data:{session:{access_token:"fake-token",user:{id}}}});
const response=(value,ok=true)=>({ok,json:async()=>value});
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject};};
const settle=async()=>{for(let i=0;i<16;i++) await Promise.resolve();};
function harness({companyId="c1",pending=new Set(),getSession=async()=>session(),get=async()=>response({connected:true}),post=async()=>response({companyId})}={}) {
 const states=[],refs=[],layouts=[],effects=[],posts=[],gets=[],formatted=[];
 let stateAt=0,refAt=0,mounted=false,cleanup=[];
 const component=make((initial)=>{const i=stateAt++;if(!(i in states))states[i]=initial;return [states[i],x=>{states[i]=x;}];},
 initial=>{const i=refAt++;if(!(i in refs))refs[i]={current:initial};return refs[i];},
 f=>{if(!mounted)layouts.push(f);},f=>{if(!mounted)effects.push(f);},
 ()=>({auth:{getSession}}),async(url,opts)=>{if(opts.method==="POST"){posts.push({url,opts});return post(url,opts);}gets.push({url,opts});return get(url,opts);},
 (out,ok)=>{formatted.push({out,ok});return "receipt";});
 const render=()=>{stateAt=0;refAt=0;return component({companyId,pending});};
 function mount(){const view=render();mounted=true;for(const f of [...layouts,...effects]){const c=f();if(c)cleanup.push(c);}return view;}
 function unmount(){for(const c of cleanup)c();}
 return {mount,render,unmount,states,gets,posts,formatted,pending};
}
test("keyed company panel and persistent wrapper lock",()=>{
 assert.ok(source.includes("key={companyId}"));assert.ok(source.includes("const pending = useRef(new Set())"));assert.ok(source.includes("pending={pending.current}"));
});
test("verified current-company GET and exact authenticated POST payload",async()=>{
 const h=harness();assert.equal(h.mount().connected,null);await settle();const view=h.render();assert.ok(view.connected);
 await view.send();assert.equal(h.posts.length,1);assert.equal(h.gets[0].url,"/api/books/send?company_id=c1");
 assert.deepEqual(JSON.parse(h.posts[0].opts.body),{company_id:"c1"});
 assert.equal(h.posts[0].opts.headers.Authorization,"Bearer fake-token");assert.equal(h.formatted.length,1);
 assert.equal(h.render().busy,false);assert.equal(h.render().message,"receipt");assert.equal(h.pending.size,0);
});
for(const [label,get] of [
 ["false",async()=>response({connected:false})],["string truthy",async()=>response({connected:"true"})],
 ["non-success",async()=>response({connected:true},false)],["missing",async()=>response({})],["failure",async()=>{throw Error("network");}]
])test("unverified GET "+label+" hides send",async()=>{
 const h=harness({get});h.mount();await settle();assert.equal(h.render().connected,null);assert.equal(h.render().send,null);assert.equal(h.posts.length,0);
});
test("missing verified user identity hides send",async()=>{
 const h=harness({getSession:async()=>({data:{session:{access_token:"fake-token"}}})});h.mount();await settle();assert.equal(h.gets.length,0);assert.equal(h.render().connected,null);
});
test("late GET cannot update a company panel after unmount",async()=>{
 const d=deferred(),h=harness({get:()=>d.promise});h.mount();await settle();h.unmount();d.resolve(response({connected:true}));await settle();assert.equal(h.states[0],null);
});
test("failed next company verification cannot inherit earlier connection",async()=>{
 const a=harness();a.mount();await settle();assert.ok(a.render().connected);a.unmount();
 const b=harness({companyId:"c2",pending:a.pending,get:async()=>response({connected:true},false)});b.mount();await settle();assert.equal(b.render().connected,null);
});
test("rapid double tap only dispatches one request",async()=>{
 const d=deferred(),h=harness({post:()=>d.promise});h.mount();await settle();const v=h.render();
 const first=v.send();const second=v.send();await settle();assert.equal(h.posts.length,1);assert.equal(h.pending.size,1);await second;
 d.resolve(response({companyId:"c1"}));await first;assert.equal(h.pending.size,0);assert.equal(h.render().busy,false);
});
test("changing company while session check pending prevents old company send",async()=>{
 let calls=0;const d=deferred(),h=harness({getSession:()=>++calls===1?Promise.resolve(session()):d.promise});h.mount();await settle();const first=h.render().send();
 h.unmount();d.resolve(session());await first;assert.equal(h.posts.length,0);assert.equal(h.pending.size,0);
});
test("returning to same company while old send pending retains immediate lock",async()=>{
 const pending=new Set(),d=deferred(),a=harness({pending,post:()=>d.promise});a.mount();await settle();const first=a.render().send();await settle();a.unmount();
 const b=harness({pending});b.mount();await settle();await b.render().send();assert.equal(b.posts.length,0);assert.match(b.render().message,/already pending/);
 d.resolve(response({companyId:"c1"}));await first;assert.equal(a.formatted.length,0);assert.equal(pending.size,0);
});
test("late receipt cannot repaint another selected company",async()=>{
 const d=deferred(),a=harness({post:()=>d.promise});a.mount();await settle();const first=a.render().send();await settle();a.unmount();
 const b=harness({companyId:"c2",pending:a.pending});b.mount();await settle();d.resolve(response({companyId:"c1"}));await first;
 assert.equal(a.formatted.length,0);assert.equal(b.render().message,"");assert.equal(b.posts.length,0);
});
test("changed login before POST prevents send",async()=>{
 let calls=0;const h=harness({getSession:async()=>session(++calls===1?"u1":"u2")});h.mount();await settle();await h.render().send();
 assert.equal(h.posts.length,0);assert.equal(h.render().connected,null);assert.equal(h.pending.size,0);
});
test("changed login after POST hides receipt",async()=>{
 let calls=0;const h=harness({getSession:async()=>session(++calls<=2?"u1":"u2")});h.mount();await settle();await h.render().send();
 assert.equal(h.posts.length,1);assert.equal(h.formatted.length,0);assert.equal(h.render().connected,null);assert.equal(h.pending.size,0);
});
test("successful HTTP response for wrong company is not confirmed",async()=>{
 const h=harness({post:async()=>response({companyId:"c2"})});h.mount();await settle();await h.render().send();assert.equal(h.formatted.length,0);assert.match(h.render().message,/could not be confirmed for this company/);
});
test("network exception keeps uncertainty and never retries automatically",async()=>{
 const h=harness({post:async()=>{throw Error("lost response");}});h.mount();await settle();await h.render().send();assert.equal(h.posts.length,1);assert.match(h.render().message,/Check Ridgefront Accounting before trying again/);assert.equal(h.pending.size,0);
});
test("malformed success is not confirmed",async()=>{
 const h=harness({post:async()=>response(null)});h.mount();await settle();await h.render().send();assert.equal(h.formatted.length,0);assert.match(h.render().message,/could not be confirmed/);
});
